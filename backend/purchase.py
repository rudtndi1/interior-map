"""구매 정보: 카카오 장소 검색 후보, 업체 확정(같은 제조사 자재에 자동 적용), 직접 입력, 구매요청 엑셀."""
import json
import urllib.error
import urllib.parse
import urllib.request
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

if __package__:
    from .collector_utils import secrets
    from .material_io import xlsx
    from .materials import db
else:
    from collector_utils import secrets
    from material_io import xlsx
    from materials import db

router = APIRouter(prefix='/api', tags=['purchase'])
CATEGORIES = ('본사', '공장', '대리점', '납품업체')
UNKNOWN_BRANDS = {'', '미확인', '미지정', '-', '없음', 'unknown', 'n/a', 'none'}
SCHEMA = '''
CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, brand_key TEXT NOT NULL, brand TEXT NOT NULL,
    name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '', homepage TEXT NOT NULL DEFAULT '',
    lat REAL, lng REAL, place_url TEXT NOT NULL DEFAULT '',
    confirmed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS purchase_search (
    brand_key TEXT PRIMARY KEY, query TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS purchase_info (
    material_id INTEGER PRIMARY KEY REFERENCES materials(id) ON DELETE CASCADE,
    manager TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL DEFAULT '', unit_price TEXT NOT NULL DEFAULT '',
    moq TEXT NOT NULL DEFAULT '', lead_time TEXT NOT NULL DEFAULT '', payment TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS purchase_requests (
    material_id INTEGER PRIMARY KEY REFERENCES materials(id) ON DELETE CASCADE,
    quantity TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS supplier_brand_lookup ON suppliers(brand_key);
'''


def init_purchase():
    with db() as conn:
        conn.executescript(SCHEMA)


def brand_key(value):
    clean = ' '.join(str(value or '').split()).strip()
    if not clean or clean.lower() in UNKNOWN_BRANDS:
        return ''
    return clean.casefold()


def suggested_category(name):
    clean = str(name or '')
    if '공장' in clean or '제조' in clean:
        return '공장'
    if '본사' in clean or '본점' in clean:
        return '본사'
    if '대리점' in clean:
        return '대리점'
    return '납품업체'


def _search_kakao(query):
    key = secrets().get('KAKAO_REST_KEY', '').strip()
    if not key:
        raise HTTPException(503, '카카오 REST 키가 설정되지 않아 업체를 검색할 수 없습니다.')
    params = urllib.parse.urlencode({'query': query, 'size': 8})
    req = urllib.request.Request('https://dapi.kakao.com/v2/local/search/keyword.json?' + params,
                                 headers={'Authorization': 'KakaoAK ' + key})
    try:
        with urllib.request.urlopen(req, timeout=8) as res:
            documents = json.load(res).get('documents', [])
    except urllib.error.HTTPError as exc:
        code = exc.code
        exc.close()
        raise HTTPException(502, f'카카오 장소 검색에 실패했습니다. (HTTP {code})')
    except (OSError, ValueError):
        raise HTTPException(502, '카카오 장소 검색에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.')
    found = []
    for doc in documents if isinstance(documents, list) else []:
        name = str(doc.get('place_name') or '').strip()
        address = str(doc.get('road_address_name') or doc.get('address_name') or '').strip()
        if not name or not address:
            continue
        try:
            lat = float(doc.get('y')) if doc.get('y') else None
            lng = float(doc.get('x')) if doc.get('x') else None
        except (TypeError, ValueError):
            lat = lng = None
        found.append({
            'name': name[:200], 'address': address[:300],
            'phone': str(doc.get('phone') or '').strip()[:60], 'homepage': '',
            'lat': lat, 'lng': lng, 'place_url': str(doc.get('place_url') or '')[:500],
        })
    return found[:8]


def _supplier(row):
    item = dict(row)
    item['confirmed'] = bool(item.get('confirmed'))
    item['suggested_category'] = suggested_category(item.get('name'))
    return item


def _material_row(conn, material_id):
    row = conn.execute('SELECT * FROM materials WHERE id=?', (material_id,)).fetchone()
    if not row:
        raise HTTPException(404, '해당 자재 기록이 없습니다.')
    return row


def _info(conn, material_id):
    row = conn.execute('SELECT * FROM purchase_info WHERE material_id=?', (material_id,)).fetchone()
    return {k: (row[k] if row else '') for k in ('manager', 'contact', 'unit_price', 'moq', 'lead_time', 'payment')}


def _payload(conn, material_id):
    material = _material_row(conn, material_id)
    brand = ' '.join(str(material['brand'] or '').split())
    key = brand_key(brand)
    request_row = conn.execute('SELECT quantity, created_at FROM purchase_requests WHERE material_id=?',
                               (material_id,)).fetchone()
    result = {
        'material_id': material_id, 'brand': brand or '미확인', 'brand_known': bool(key),
        'confirmed': None, 'candidates': [], 'info': _info(conn, material_id),
        'request': dict(request_row) if request_row else None, 'search_error': '',
        'message': '',
    }
    if not key:
        result['message'] = '브랜드가 미확인이라 업체를 추측하지 않습니다. 브랜드를 먼저 확인해 주세요.'
        return result
    count = conn.execute('SELECT COUNT(*) AS n FROM suppliers WHERE brand_key=?', (key,)).fetchone()['n']
    if not count:
        try:
            found = _search_kakao(brand)
            error = ''
        except HTTPException as exc:
            found = []
            error = str(exc.detail)
        for item in found:
            conn.execute('''INSERT INTO suppliers
                (brand_key, brand, name, category, address, phone, homepage, lat, lng, place_url, confirmed)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)''',
                         (key, brand[:150], item['name'], '', item['address'], item['phone'], item['homepage'],
                          item['lat'], item['lng'], item['place_url']))
        conn.execute('INSERT OR REPLACE INTO purchase_search(brand_key, query, error) VALUES (?, ?, ?)',
                     (key, brand[:150], error))
        conn.commit()
    else:
        saved = conn.execute('SELECT error FROM purchase_search WHERE brand_key=?', (key,)).fetchone()
        result['search_error'] = saved['error'] if saved else ''
    rows = conn.execute('SELECT * FROM suppliers WHERE brand_key=? ORDER BY confirmed DESC, id', (key,)).fetchall()
    for row in rows:
        if row['confirmed']:
            result['confirmed'] = _supplier(row)
        else:
            result['candidates'].append(_supplier(row))
    if not result['confirmed'] and not result['candidates'] and not result['search_error']:
        result['search_error'] = '카카오 장소 검색에서 후보를 찾지 못했습니다. 브랜드·제조사명을 확인해 주세요.'
    return result


class ConfirmInput(BaseModel):
    supplier_id: int = Field(..., gt=0)
    category: str


class InfoInput(BaseModel):
    manager: str = Field('', max_length=100)
    contact: str = Field('', max_length=100)
    unit_price: str = Field('', max_length=100)
    moq: str = Field('', max_length=100)
    lead_time: str = Field('', max_length=100)
    payment: str = Field('', max_length=200)


class QuantityInput(BaseModel):
    quantity: str = Field('', max_length=50)


class ExportInput(BaseModel):
    project_names: dict[str, str] = Field(default_factory=dict)


@router.get('/purchase/{material_id}')
def purchase_detail(material_id: int):
    with db() as conn:
        return _payload(conn, material_id)


@router.post('/purchase/{material_id}/search')
def purchase_search(material_id: int):
    with db() as conn:
        material = _material_row(conn, material_id)
        brand = ' '.join(str(material['brand'] or '').split())
        key = brand_key(brand)
        if not key:
            raise HTTPException(422, '브랜드가 미확인이라 업체를 검색하지 않습니다.')
        try:
            found = _search_kakao(brand)
            error = ''
        except HTTPException as exc:
            found = []
            error = str(exc.detail)
        conn.execute('DELETE FROM suppliers WHERE brand_key=? AND confirmed=0', (key,))
        for item in found:
            conn.execute('''INSERT INTO suppliers
                (brand_key, brand, name, category, address, phone, homepage, lat, lng, place_url, confirmed)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)''',
                         (key, brand[:150], item['name'], '', item['address'], item['phone'], item['homepage'],
                          item['lat'], item['lng'], item['place_url']))
        conn.execute('INSERT OR REPLACE INTO purchase_search(brand_key, query, error) VALUES (?, ?, ?)',
                     (key, brand[:150], error))
        return _payload(conn, material_id)


@router.post('/purchase/{material_id}/confirm')
def purchase_confirm(material_id: int, body: ConfirmInput):
    if body.category not in CATEGORIES:
        raise HTTPException(422, '구분은 본사, 공장, 대리점, 납품업체 중에서 골라 주세요.')
    with db() as conn:
        material = _material_row(conn, material_id)
        key = brand_key(material['brand'])
        if not key:
            raise HTTPException(422, '브랜드가 미확인이라 업체를 확정할 수 없습니다.')
        row = conn.execute('SELECT * FROM suppliers WHERE id=? AND brand_key=?', (body.supplier_id, key)).fetchone()
        if not row:
            raise HTTPException(404, '선택한 업체 후보를 찾지 못했습니다.')
        conn.execute('UPDATE suppliers SET confirmed=0 WHERE brand_key=?', (key,))
        conn.execute('UPDATE suppliers SET confirmed=1, category=? WHERE brand_key=? AND (id=? OR (name=? AND address=?))',
                     (body.category, key, row['id'], row['name'], row['address']))
        return _payload(conn, material_id)


@router.put('/purchase/{material_id}')
def purchase_info_save(material_id: int, body: InfoInput):
    with db() as conn:
        _material_row(conn, material_id)
        conn.execute('''INSERT INTO purchase_info(material_id, manager, contact, unit_price, moq, lead_time, payment)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(material_id) DO UPDATE SET manager=excluded.manager, contact=excluded.contact,
            unit_price=excluded.unit_price, moq=excluded.moq, lead_time=excluded.lead_time, payment=excluded.payment''',
                     (material_id, body.manager.strip(), body.contact.strip(), body.unit_price.strip(),
                      body.moq.strip(), body.lead_time.strip(), body.payment.strip()))
        return _payload(conn, material_id)


@router.put('/purchase-requests/{material_id}')
def purchase_request_save(material_id: int, body: QuantityInput):
    quantity = body.quantity.strip()
    if not quantity:
        raise HTTPException(422, '구매요청 수량을 입력해 주세요.')
    with db() as conn:
        _material_row(conn, material_id)
        conn.execute('''INSERT INTO purchase_requests(material_id, quantity) VALUES (?, ?)
            ON CONFLICT(material_id) DO UPDATE SET quantity=excluded.quantity, created_at=CURRENT_TIMESTAMP''',
                     (material_id, quantity))
    return {'material_id': material_id, 'quantity': quantity}


@router.delete('/purchase-requests/{material_id}')
def purchase_request_delete(material_id: int):
    with db() as conn:
        conn.execute('DELETE FROM purchase_requests WHERE material_id=?', (material_id,))
    return {'material_id': material_id, 'removed': True}


def _joined_requests(conn, material_id=None):
    sql = '''SELECT r.material_id, r.quantity, r.created_at, m.project_id, m.unit_type, m.room, m.item,
                    m.brand, m.product, m.spec, m.option,
                    i.manager, i.contact, i.unit_price, i.moq, i.lead_time, i.payment
             FROM purchase_requests r JOIN materials m ON m.id = r.material_id
             LEFT JOIN purchase_info i ON i.material_id = r.material_id'''
    params = ()
    if material_id is not None:
        sql += ' WHERE r.material_id = ?'
        params = (material_id,)
    sql += ' ORDER BY r.created_at DESC, r.material_id DESC'
    suppliers = {}
    for row in conn.execute('SELECT * FROM suppliers WHERE confirmed=1 ORDER BY id'):
        suppliers.setdefault(row['brand_key'], _supplier(row))
    rows = []
    for row in conn.execute(sql, params):
        item = dict(row)
        supplier = suppliers.get(brand_key(item['brand'])) or {}
        item.update({
            'supplier_name': supplier.get('name', ''), 'supplier_category': supplier.get('category', ''),
            'address': supplier.get('address', ''), 'phone': supplier.get('phone', ''),
            'homepage': supplier.get('homepage', ''), 'place_url': supplier.get('place_url', ''),
            'lat': supplier.get('lat'), 'lng': supplier.get('lng'),
        })
        rows.append(item)
    return rows


@router.get('/purchase-requests')
def purchase_requests():
    with db() as conn:
        return _joined_requests(conn)


@router.post('/purchase-requests/export')
def purchase_requests_export(body: ExportInput | None = None):
    names = body.project_names if body else {}
    with db() as conn:
        rows = _joined_requests(conn)
    header = ['단지', '주택형', '공간', '품목', '상품명', '규격', '수량', '브랜드',
              '업체명', '구분', '주소', '전화번호', '홈페이지', '담당자', '연락처', '단가',
              '최소주문수량', '납기', '결제조건']
    table = [header]
    for row in rows:
        project = names.get(row['project_id']) or row['project_id']
        table.append([
            project, row['unit_type'], row['room'], row['item'], row['product'], row['spec'], row['quantity'],
            row['brand'], row['supplier_name'] or '미확정', row['supplier_category'] or '',
            row['address'] or '', row['phone'] or '', row['homepage'] or '',
            row['manager'] or '', row['contact'] or '', row['unit_price'] or '',
            row['moq'] or '', row['lead_time'] or '', row['payment'] or '',
        ])
    return xlsx('구매요청', table, 'purchase-requests')
