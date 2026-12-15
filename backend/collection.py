"""Daily ApplyHome snapshot, independent address cache and redacted diagnostics."""
import html
import ipaddress
import json
import os
import re
import socket
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
if __package__:
    from .collector_utils import ROOT, KST, FetchProblem, secrets, collect_pages, coords, number, project_id, clean_project
else:
    from collector_utils import ROOT, KST, FetchProblem, secrets, collect_pages, coords, number, project_id, clean_project
router = APIRouter(prefix='/api')
DB = os.environ.get('IMAP_DB_PATH', str(ROOT / 'data/app.db'))
lock = threading.Lock()
scheduler_started = False

def conn():
    c = sqlite3.connect(DB, timeout=20)
    c.row_factory = sqlite3.Row
    return c

def init():
    with conn() as c:
        c.executescript('''CREATE TABLE IF NOT EXISTS public_projects(id TEXT PRIMARY KEY,address TEXT,payload TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS address_coords(address TEXT PRIMARY KEY,lat REAL,lng REAL,checked TEXT);
          CREATE TABLE IF NOT EXISTS collector_state(k TEXT PRIMARY KEY,v TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS project_images(project_id TEXT PRIMARY KEY,path TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT '');''')
        c.execute("PRAGMA journal_mode=WAL")

def state(k, v):
    with conn() as c:
        c.execute('INSERT OR REPLACE INTO collector_state VALUES (?,?)', (k, str(v)))

def now():
    return datetime.now(KST).isoformat(timespec='seconds')

@router.get('/projects')
def projects():
    if __package__:
        from .grading import all_grades
    else:
        from grading import all_grades
    with conn() as c:
        rows = c.execute('SELECT p.payload,a.lat,a.lng,i.path AS image_path FROM public_projects p '
                         'LEFT JOIN address_coords a ON a.address=p.address '
                         'LEFT JOIN project_images i ON i.project_id=p.id')
        docs = [dict(json.loads(r['payload']), lat=r['lat'], lng=r['lng'], image=r['image_path'] or '') for r in rows]
    grades = all_grades(docs)
    for doc in docs:
        info = grades.get(doc.get('id')) or {}
        doc['grade'] = info.get('grade', '미지정')
        doc['price_per_pyeong'] = info.get('price_per_pyeong')
        doc['grade_basis'] = info.get('basis', '')
    return docs

@router.get('/sync/status')
def status():
    with conn() as c:
        s = dict(c.execute('SELECT k,v FROM collector_state').fetchall())
        count = c.execute('SELECT COUNT(*) FROM public_projects').fetchone()[0]
        mapped = c.execute('SELECT COUNT(*) FROM public_projects p JOIN address_coords a ON a.address=p.address WHERE a.lat IS NOT NULL').fetchone()[0]
    return dict(running=lock.locked(), lastAttempt=s.get('lastAttempt', ''), lastSuccess=s.get('lastSuccess',''),
                message=s.get('message','첫 수집을 준비하고 있습니다.'), dataSuccess=s.get('dataSuccess',''),
                counts=dict(projects=count, models=int(s.get('models', '0')), coords=mapped))

def refresh():
    try:
        keys = secrets()
        state('lastAttempt', now())
        state('message', '청약홈 분양 공고를 수집하고 있습니다.')
        notices = collect_pages('getAPTLttotPblancDetail', keys.get('DATA_GO_KR_KEY'))
        state('message', f'공고 {len(notices):,}건 조회 완료. 주택형과 분양가를 연결하고 있습니다.')
        units = collect_pages('getAPTLttotPblancMdl', keys.get('DATA_GO_KR_KEY'))
        models = {}
        for row in units:
            models.setdefault(project_id(row), []).append(dict(type=row.get('HOUSE_TY') or '미확인',
                amount=number(row.get('LTTOT_TOP_AMOUNT')), area=number(row.get('SUPLY_AR'))))
        records = [clean_project(n, models) for n in notices]
        if not records:
            raise FetchProblem('청약홈이 빈 목록을 반환해 마지막 정상 공고를 유지합니다.')
        attached = sum(len(p['models']) for p in records)
        with conn() as c:
            c.executemany('INSERT INTO public_projects VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET '
                          'address=excluded.address,payload=excluded.payload',
                          [(p['id'], p['address'], json.dumps(p, ensure_ascii=False)) for p in records])
        state('models', attached)
        state('dataSuccess', now())
        success = f'청약홈 공고 {len(records):,}건 · 연결한 주택형 {attached:,}건. 최고 분양가는 만원 단위입니다.'
        state('message', success + '\n카카오 주소 변환을 확인하고 있습니다.')
        try:
            with conn() as c:
                cached = {row[0] for row in c.execute('SELECT address FROM address_coords WHERE lat IS NOT NULL OR checked >= ?', (now()[:10],))}
            unmatched = 0
            for p in records:
                addr = p['address']
                if not addr or addr in cached:
                    continue
                lat, lng = coords(addr, keys.get('KAKAO_REST_KEY'))
                with conn() as c:
                    c.execute('INSERT OR REPLACE INTO address_coords VALUES(?,?,?,?)', (addr, lat, lng, now()))
                cached.add(addr)
                unmatched += int(lat is None)
                time.sleep(.04)
            state('lastSuccess', now())
            state('message', success + f'\n좌표 확인을 마쳤습니다. 이번 주소 미매칭 {unmatched}건은 목록에만 표시합니다.')
        except FetchProblem as problem:
            state('message', success + '\n' + str(problem) + '\n좌표가 없는 공고는 목록에서 확인할 수 있습니다.')
    except FetchProblem as problem:
        state('message', str(problem) + ' 마지막 정상 자료와 사용자 기록을 유지합니다.')
    except Exception:
        state('message', '수집 데이터 처리 중 문제가 발생했습니다. 기존 기록을 유지합니다. 다시 갱신해 주세요.')
    finally:
        lock.release()

@router.post('/sync')
def start_refresh():
    if lock.acquire(blocking=False):
        threading.Thread(target=refresh, daemon=True).start()
    return {'started': True, 'running': True}

def _ascii_url(value):
    try:
        parts = urllib.parse.urlsplit(value)
        host = parts.hostname or ''
        if any(ord(char) > 127 for char in host):
            host = host.encode('idna').decode('ascii')
            netloc = host + (f':{parts.port}' if parts.port else '')
            return urllib.parse.urlunsplit((parts.scheme, netloc, parts.path, parts.query, parts.fragment))
        return value
    except (ValueError, UnicodeError):
        return value


def _safe_image_url(value):
    try:
        value = _ascii_url(value)
        parts = urllib.parse.urlsplit(value)
        if parts.scheme not in ('http', 'https') or not parts.hostname or parts.username or parts.password:
            return False
        for address in socket.getaddrinfo(parts.hostname, parts.port or (443 if parts.scheme == 'https' else 80), proto=socket.IPPROTO_TCP):
            ip = ipaddress.ip_address(address[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                return False
        return True
    except (OSError, ValueError):
        return False


def _fetch_homepage(url):
    if not _safe_image_url(url):
        raise FetchProblem('홈페이지 주소를 확인할 수 없습니다.')
    url = _ascii_url(url)
    request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (compatible; SpecAtlas/1.0)'})
    with urllib.request.urlopen(request, timeout=6) as response:
        if response.status >= 400:
            raise FetchProblem('홈페이지 응답 오류')
        content_type = (response.headers.get('Content-Type') or '').lower()
        raw = response.read(360_000)
        final_url = response.geturl()
    if 'html' not in content_type and b'<meta' not in raw.lower():
        raise FetchProblem('홈페이지 문서가 아닙니다.')
    charset = 'utf-8'
    match = re.search(r'charset=([\w-]+)', content_type)
    if match:
        charset = match.group(1)
    try:
        return raw.decode(charset, 'replace'), final_url
    except LookupError:
        return raw.decode('utf-8', 'replace'), final_url


def _image_score(url, context=''):
    text = (urllib.parse.urlsplit(url).path + ' ' + urllib.parse.urlsplit(url).query + ' ' + context).lower()
    score = 0
    for word in ('visual', 'main', 'hero', 'key', 'slide', 'swiper', 'render', 'aerial', 'bird',
                 'exterior', 'complex', 'apartment', 'residence', 'intro', 'modelhouse', '단지', '조감', '투시'):
        if word in text:
            score += 3
    for word in ('logo', 'icon', 'btn', 'arrow', 'sns', 'naver', 'kakao', 'footer', 'popup', 'notice',
                 'location', 'contact', 'qr', 'mark', 'sdi', 'family', 'allmenu', 'close', 'search', 'menu'):
        if word in text:
            score -= 6
    return score


def _image_candidates(text, base):
    found = {}
    def add(src, score, context=''):
        src = html.unescape(src or '').strip()
        if not src or src.startswith(('data:', 'javascript:', '#')):
            return
        path = src.lower().split('?')[0]
        if not path.endswith(('.jpg', '.jpeg', '.png', '.webp')):
            return
        url = urllib.parse.urljoin(base, src)
        if not _safe_image_url(url):
            return
        total = score + _image_score(url, context)
        if url not in found or total > found[url]:
            found[url] = total
    meta_patterns = [
        r'<meta[^>]+(?:property|name)=["\'](?:og:image|og:image:secure_url|twitter:image)["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\'](?:og:image|og:image:secure_url|twitter:image)["\']',
        r'<link[^>]+rel=["\']image_src["\'][^>]+href=["\']([^"\']+)["\']',
    ]
    for pattern in meta_patterns:
        for match in re.finditer(pattern, text, re.I):
            add(match.group(1), 2, 'og image')
    for tag in re.findall(r'<img\b[^>]*>', text, re.I):
        src = re.search(r'(?:data-src|data-original|src)=["\']([^"\']+)["\']', tag, re.I)
        alt = re.search(r'alt=["\']([^"\']*)["\']', tag, re.I)
        if src:
            add(src.group(1), 0, alt.group(1) if alt else '')
    for match in re.finditer(r'url\(["\']?([^"\')]+)["\']?\)', text, re.I):
        add(match.group(1), 0, '')
    return [url for url, _ in sorted(found.items(), key=lambda pair: pair[1], reverse=True)]


def _valid_photo(data):
    try:
        from PIL import Image, ImageStat
        from io import BytesIO
        picture = Image.open(BytesIO(data))
        width, height = picture.size
        if width < 800 or height < 350 or width / max(height, 1) > 4 or height / max(width, 1) > 3:
            return False
        gray = picture.convert('L').resize((64, 64))
        if ImageStat.Stat(gray).stddev[0] < 12:
            return False
    except ImportError:
        return True
    except Exception:
        return False
    return True


def _extract_og_image(text, base):
    candidates = _image_candidates(text, base)
    return candidates[0] if candidates else ''


def _download_project_image(url, referer, project_id):
    if not _safe_image_url(url):
        return ''
    url = _ascii_url(url)
    request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (compatible; SpecAtlas/1.0)', 'Referer': referer})
    try:
        with urllib.request.urlopen(request, timeout=8) as response:
            content_type = (response.headers.get('Content-Type') or '').lower()
            data = response.read(4 * 1024 * 1024 + 1)
    except (OSError, ValueError, urllib.error.HTTPError):
        return ''
    if len(data) > 4 * 1024 * 1024 or len(data) < 20_000 or not _valid_photo(data):
        return ''
    if data.startswith(b'\x89PNG'):
        ext = 'png'
    elif data.startswith(b'\xff\xd8'):
        ext = 'jpg'
    elif data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        ext = 'webp'
    elif data[:3] == b'GIF':
        ext = 'gif'
    else:
        return ''
    if 'image' not in content_type and 'octet-stream' not in content_type:
        return ''
    safe_id = re.sub(r'[^0-9A-Za-z_-]+', '_', project_id)[:100]
    relative = f'project-images/{safe_id}.{ext}'
    target = ROOT / 'public' / 'uploads' / relative
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    except OSError:
        return ''
    return relative


def resolve_project_image(project_id, homepage):
    if not homepage:
        return '', 'none'
    if not homepage.startswith(('http://', 'https://')):
        homepage = 'https://' + homepage
    try:
        text, final_url = _fetch_homepage(homepage)
    except (FetchProblem, OSError, ValueError, urllib.error.HTTPError):
        return '', 'error'
    for image_url in _image_candidates(text, final_url):
        name = urllib.parse.unquote(urllib.parse.urlsplit(image_url).path).lower()
        if any(word in name for word in ('logo', 'icon', 'map', 'location', 'plan', 'diagram', 'popup', 'notice', 'sns', 'qr')):
            continue
        path = _download_project_image(image_url, final_url, project_id)
        if path:
            return path, 'ok'
    return '', 'none'


def backfill_homepages():
    try:
        homes = {}
        for path in (ROOT / 'data' / 'homepages.json', ROOT / 'homepages.json'):
            try:
                homes.update(json.loads(path.read_text(encoding='utf-8')))
            except (OSError, ValueError):
                pass
        try:
            rows = collect_pages('getAPTLttotPblancDetail', secrets().get('DATA_GO_KR_KEY'))
            for row in rows:
                homes[project_id(row)] = (row.get('HMPG_ADRES') or '').strip()
        except Exception:
            pass
        if not homes:
            return
        with conn() as c:
            docs = c.execute('SELECT id,payload FROM public_projects').fetchall()
            for row in docs:
                payload = json.loads(row['payload'])
                if payload.get('homepage'):
                    continue
                value = homes.get(row['id'])
                if value is None:
                    continue
                payload['homepage'] = value
                c.execute('UPDATE public_projects SET payload=? WHERE id=?',
                          (json.dumps(payload, ensure_ascii=False), row['id']))
    except Exception:
        pass


@router.get('/project-image/{project_id}')
def project_image(project_id: str):
    if not re.fullmatch(r'[0-9A-Za-z_-]{1,120}', project_id):
        raise HTTPException(422, '단지 식별자가 올바르지 않습니다.')
    with conn() as c:
        row = c.execute('SELECT payload FROM public_projects WHERE id=?', (project_id,)).fetchone()
        if not row:
            raise HTTPException(404, '해당 단지가 없습니다.')
        cached = c.execute('SELECT path,status,updated_at FROM project_images WHERE project_id=?', (project_id,)).fetchone()
    if cached:
        if cached['status'] == 'ok' and cached['path'] and (ROOT / 'public' / 'uploads' / cached['path']).is_file():
            return {'path': cached['path'], 'status': 'ok'}
        if cached['status'] in ('none', 'error') and cached['updated_at'][:10] == now()[:10]:
            return {'path': '', 'status': cached['status']}
    payload = json.loads(row['payload'])
    homepage = (payload.get('homepage') or '').strip()
    if not homepage:
        return {'path': '', 'status': 'pending'}
    path, status = resolve_project_image(project_id, homepage)
    with conn() as c:
        c.execute('INSERT OR REPLACE INTO project_images(project_id,path,status,updated_at) VALUES (?,?,?,?)',
                  (project_id, path, status, now()))
    return {'path': path, 'status': status}


def schedule():
    # Once per KST day, and one catch-up attempt on startup if the previous run was partial.
    first = True
    while True:
        s = status()
        date = now()[:10]
        if not s['running'] and ((first and s['lastSuccess'][:10] != date) or s['lastAttempt'][:10] != date):
            start_refresh()
        first = False
        time.sleep(60)

def start_scheduler():
    global scheduler_started
    init()
    if not scheduler_started:
        scheduler_started = True
        threading.Thread(target=schedule, daemon=True).start()
        threading.Thread(target=backfill_homepages, daemon=True).start()

@router.get('/map/client-config')
def client_config():
    # Only the domain-restricted, public SDK credential ever leaves the server.
    return JSONResponse({'clientKey': secrets().get('KAKAO_JS_KEY','')}, headers={'Cache-Control':'no-store'})
