"""Server-side credentials and public data adapter. Never log request URLs or response bodies."""
import json
import re
import socket
import sqlite3
import threading
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from datetime import datetime, timedelta, timezone
ROOT = Path(__file__).resolve().parents[1]
KST = timezone(timedelta(hours=9))
DB = ROOT / 'data/app.db'
lock = threading.Lock()

def conn():
    c = sqlite3.connect(str(DB), timeout=20)
    c.row_factory = sqlite3.Row
    return c

def now():
    return datetime.now(KST).isoformat(timespec='seconds')

def state(k, v):
    with conn() as c:
        c.execute('INSERT OR REPLACE INTO collector_state VALUES (?,?)', (k, str(v)))

def secrets():
    values = {}
    import os
    for name in ('DATA_GO_KR_KEY', 'KAKAO_REST_KEY', 'KAKAO_JS_KEY', 'AI_API_KEY', 'AI_API_ENDPOINT', 'AI_MODEL'):
        if os.environ.get(name):
            values[name] = os.environ[name]
    try:
        for line in (ROOT / '.env').read_text().splitlines():
            if '=' in line and not line.lstrip().startswith('#'):
                key, val = line.split('=', 1)
                values[key.strip()] = val.strip().strip('\"').strip("'")
    except OSError:
        pass
    return values

class FetchProblem(Exception):
    pass

def fetch_json(url, params, headers, name):
    try:
        request = Request(url + '?' + urlencode(params), headers=headers)
        with urlopen(request, timeout=12) as result:
            return json.load(result)
    except HTTPError as error:
        code = error.code
        cause = {401: '키 인증이 거부되었습니다.', 403: '사용 권한이 없습니다.',
                 429: '호출 한도를 초과했습니다.'}.get(code, '서비스 호출에 실패했습니다.')
        if name == '카카오' and code == 403:
            body = error.read(4096)
            if b'disabled OPEN_MAP_AND_LOCAL' in body:
                cause = '지도·로컬 서비스가 비활성화되어 있습니다. 카카오 개발자 콘솔에서 카카오맵 사용을 활성화하세요.'
        raise FetchProblem(f'{name} HTTP {code}: {cause}') from None
    except (OSError, URLError, socket.timeout):
        raise FetchProblem(f'{name}: 네트워크 연결 또는 응답 시간을 확인하세요.') from None
    except (ValueError, TypeError):
        raise FetchProblem(f'{name}: 응답 형식을 확인할 수 없습니다.') from None

def collect_pages(name, key):
    if not key:
        raise FetchProblem('청약홈 연결 키가 설정되지 않았습니다.')
    url = 'https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1/' + name
    page = 1
    rows = []
    while page <= 150:
        batch = fetch_json(url, {'serviceKey': key, 'page': page, 'perPage': 1000}, {}, '청약홈')
        data = batch.get('data')
        if not isinstance(data, list):
            raise FetchProblem('청약홈: 공고 응답 목록이 없습니다.')
        rows.extend(data)
        if len(rows) >= int(batch.get('totalCount', len(rows))) or len(data) < 1000:
            return rows
        page += 1
    raise FetchProblem('청약홈: 수집 범위가 예상을 초과해 마지막 정상 자료를 유지합니다.')

def coords(address, key):
    if not key:
        raise FetchProblem('카카오 REST 키가 설정되지 않았습니다.')
    data = fetch_json('https://dapi.kakao.com/v2/local/search/address.json', {'query': address, 'size': 1},
                      {'Authorization': 'KakaoAK ' + key}, '카카오')
    for item in data.get('documents', []):
        lat, lng = float(item['y']), float(item['x'])
        if 32 < lat < 39 and 124 < lng < 132:
            return lat, lng
    return None, None

def valid_coord(lat, lng):
    """Return True when the stored coordinate falls within the Korean peninsula bounding box."""
    try:
        return 32 < float(lat) < 39 and 124 < float(lng) < 132
    except (TypeError, ValueError):
        return False

def number(value):
    try:
        result = float(str(value).strip().replace(',', ''))
        return int(result) if result.is_integer() else result
    except (ValueError, TypeError):
        return None

def project_id(row):
    return str(row.get('HOUSE_MANAGE_NO', '')) + '-' + str(row.get('PBLANC_NO', ''))

def clean_project(row, models):
    address = row.get('HSSPLY_ADRES') or ''
    # Accept only recognizable city/county/district names, not block numbers or development names.
    districts = [word for word in re.findall(r'[가-힣]+', address) if re.fullmatch(r'[가-힣]{1,8}(?:구|군|시)', word)
                 and not word.endswith(('지구', '광역시', '특별시', '자치시'))]
    district = next((word for word in districts if word.endswith('구')), districts[0] if districts else '')
    return dict(id=project_id(row), name=row.get('HOUSE_NM') or '단지명 미확인', address=address,
                region=row.get('SUBSCRPT_AREA_CODE_NM') or '', district=district,
                grade='미지정', date=row.get('RCRIT_PBLANC_DE') or '', households=number(row.get('TOT_SUPLY_HSHLDCO')),
                builder=row.get('CNSTRCT_ENTRPS_NM') or '미확인', start=row.get('RCEPT_BGNDE') or '',
                end=row.get('RCEPT_ENDDE') or '', link=row.get('PBLANC_URL') or '',
                homepage=row.get('HMPG_ADRES') or '', sample=False,
                models=models.get(project_id(row), []))
