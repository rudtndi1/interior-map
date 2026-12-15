"""Material records. Include router in the main app and call init_materials at startup.
Back up these tables in dependency order: material_grades, material_sources,
materials, material_reviews, material_basket, material_draft. For a row backup,
omit example materials (example=1); negative example IDs are seeded automatically.
Restore explicit IDs and preserve source/material foreign keys. For a complete
snapshot use SQLite's online backup API against DB_PATH.
"""
import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import date
from typing import Literal
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
if __package__:
    from .material_io import extract_candidates, managed_file, managed_files, pdf_pages, source_url, xlsx
else:
    from material_io import extract_candidates, managed_file, managed_files, pdf_pages, source_url, xlsx
DB_PATH = os.environ.get('IMAP_DB_PATH', '/workspace/data/app.db')
router = APIRouter(prefix='/api', tags=['materials'])
MATERIAL_KEYS = ('unit_type', 'room', 'item', 'brand', 'product', 'spec', 'option', 'source', 'verified_date')
TABLES = ('material_grades', 'material_sources', 'materials', 'material_pdf_rows', 'material_pdf_exclusions',
          'material_reviews', 'material_basket', 'material_draft')
SCHEMA = '''
CREATE TABLE IF NOT EXISTS material_grades (project_id TEXT PRIMARY KEY, grade TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS material_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, title TEXT NOT NULL,
    kind TEXT NOT NULL, value TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS materials (
    id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL,
    unit_type TEXT NOT NULL, room TEXT NOT NULL, item TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '', product TEXT NOT NULL DEFAULT '', spec TEXT NOT NULL DEFAULT '',
    option TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', verified_date TEXT NOT NULL DEFAULT '',
    example INTEGER NOT NULL DEFAULT 0,
    source_id INTEGER REFERENCES material_sources(id) ON DELETE RESTRICT, source_page INTEGER,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS material_pdf_rows (
    material_id INTEGER PRIMARY KEY REFERENCES materials(id) ON DELETE CASCADE,
    row_key TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '', source_url TEXT NOT NULL DEFAULT '',
    image_status TEXT NOT NULL DEFAULT '', manual INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS material_pdf_exclusions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_id INTEGER NOT NULL REFERENCES material_sources(id) ON DELETE CASCADE,
    row_key TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(source_id, row_key)
);
CREATE TABLE IF NOT EXISTS material_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT, source_id INTEGER NOT NULL REFERENCES material_sources(id) ON DELETE CASCADE,
    page INTEGER NOT NULL, raw_line TEXT NOT NULL, excerpt TEXT NOT NULL,
    room_guess TEXT NOT NULL DEFAULT '', item_guess TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending', material_id INTEGER REFERENCES materials(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS material_basket (
    material_id INTEGER PRIMARY KEY REFERENCES materials(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS material_draft (
    id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS material_project_lookup ON materials(project_id);
CREATE INDEX IF NOT EXISTS material_source_lookup ON material_sources(project_id);
CREATE INDEX IF NOT EXISTS material_review_lookup ON material_reviews(source_id, status);
CREATE INDEX IF NOT EXISTS material_pdf_row_lookup ON material_pdf_rows(row_key);
CREATE INDEX IF NOT EXISTS material_pdf_exclusion_lookup ON material_pdf_exclusions(source_id, row_key);
'''
EXAMPLES = (
    (-1, 'demo-id-1', '84A', '거실', '바닥재', '', '우드톤 강마루', '폭 165 mm', '기본 마감'),
    (-2, 'demo-id-1', '84A', '주방', '상판', '', '엔지니어드 스톤', '', '기본 마감'),
    (-3, 'demo-id-1', '84B', '욕실', '타일', '', '무광 포세린 타일', '600 × 600 mm', ''),
    (-4, 'demo-id-2', '84A', '거실', '바닥재', '', '밝은 오크톤 마루', '', '선택 옵션'),
    (-5, 'demo-id-2', '84A', '주방', '상판', '', '인조 대리석', '', ''),
    (-6, 'demo-id-3', '59A', '거실', '바닥재', '', '웜 그레이 타일', '600 × 600 mm', ''),
    (-7, 'demo-id-3', '59A', '욕실', '타일', '', '라이트 그레이 타일', '300 × 600 mm', '기본 마감'),
    (-8, 'demo-id-4', '84A', '주방', '상판', '', '밝은 무광 상판', '', ''),
    (-9, 'demo-id-5', '84A', '욕실', '타일', '', '베이지 포세린 타일', '', ''),
    (-10, 'demo-id-6', '84A', '현관', '타일', '', '차콜 톤 타일', '', ''),
)
@contextmanager
def db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    connection = sqlite3.connect(DB_PATH, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute('PRAGMA foreign_keys = ON')
    try:
        with connection:
            yield connection
    finally:
        connection.close()
def init_materials():
    with db() as conn:
        conn.executescript(SCHEMA)
        # An explicit reset must override the suggested grade shown on example projects.
        conn.execute("UPDATE material_grades SET grade='미지정' WHERE grade=''")
        conn.executemany('''INSERT OR IGNORE INTO materials
            (id, project_id, unit_type, room, item, brand, product, spec, option, source, example)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '화면 사용법 안내용 예시 · 원문 없음', 1)''', EXAMPLES)
        # 한 번만: 자동 등록된 자재의 원문 문장을 상품명에서 옵션(원문)으로 옮긴다.
        if conn.execute('PRAGMA user_version').fetchone()[0] < 1:
            conn.execute("UPDATE materials SET option=product, product='' WHERE example=0 AND source_id IS NOT NULL AND brand='' AND spec='' AND option='' AND product!=''")
            conn.execute('PRAGMA user_version = 1')
        # 추출 후보는 수동 승인을 기다리지 않고 바로 자재 카드로 등록한다.
        rows = conn.execute(REVIEW_SELECT + " WHERE r.status='pending' ORDER BY r.id").fetchall()
        for row in rows:
            auto_approve_review(conn, row)
@router.on_event('startup')
def startup():
    init_materials()
def project_key(value):
    value = value.strip()
    if not value or len(value) > 150 or any(ord(c) < 32 for c in value):
        raise HTTPException(422, '단지 식별자가 올바르지 않습니다.')
    return value
class MaterialInput(BaseModel):
    unit_type: str = Field(..., min_length=1, max_length=100)
    room: str = Field(..., min_length=1, max_length=100)
    item: str = Field(..., min_length=1, max_length=150)
    brand: str = Field('', max_length=150)
    product: str = Field('', max_length=200)
    spec: str = Field('', max_length=500)
    option: str = Field('', max_length=500)
    source: str = Field('', max_length=1000)
    verified_date: str = Field('', max_length=10)
    source_id: int | None = Field(None, gt=0)
class SourceInput(BaseModel):
    project_id: str = Field(..., min_length=1, max_length=150)
    title: str = Field(..., min_length=1, max_length=200)
    kind: Literal['managed', 'url', 'text']
    value: str = Field(..., min_length=1, max_length=50_000)
class DraftInput(BaseModel):
    title: str = Field('마감재 검토용 초안', max_length=200)
    recommendation_ids: list[int] = Field(default_factory=list)
    alternative_ids: list[int] = Field(default_factory=list)
    recommendation: str = Field('', max_length=6000)
    alternative: str = Field('', max_length=6000)
    rationale: str = Field('', max_length=6000)
    checks: str = Field('', max_length=6000)
class ExportInput(BaseModel):
    ids: list[int] = Field(default_factory=list)
    project_names: dict[str, str] = Field(default_factory=dict)
def data_of(model):
    return model.model_dump() if hasattr(model, 'model_dump') else model.dict()
def cleaned(value):
    data = {key: getattr(value, key).strip() for key in MATERIAL_KEYS}
    if any(not data[key] for key in ('unit_type', 'room', 'item')):
        raise HTTPException(422, '타입, 공간, 품목을 입력하세요.')
    if data['verified_date']:
        try:
            if date.fromisoformat(data['verified_date']).isoformat() != data['verified_date']:
                raise ValueError()
        except ValueError:
            raise HTTPException(422, '확인일을 YYYY-MM-DD 형식으로 입력하세요.')
    return data
def material_by_id(conn, material_id):
    row = conn.execute('SELECT * FROM materials WHERE id = ?', (material_id,)).fetchone()
    if not row:
        raise HTTPException(404, '해당 자재 기록이 없습니다.')
    return dict(row)
def get_source(conn, source_id):
    row = conn.execute('SELECT * FROM material_sources WHERE id = ?', (source_id,)).fetchone()
    if not row:
        raise HTTPException(404, '해당 근거 자료가 없습니다.')
    return dict(row)
def source_for(conn, project_id, source_id):
    if source_id is None:
        return None
    source = get_source(conn, source_id)
    if source['project_id'] != project_id:
        raise HTTPException(422, '이 단지에 등록된 근거 자료를 선택하세요.')
    return source
def insert_material(conn, project_id, data, source_id=None, source_page=None):
    result = conn.execute('''INSERT INTO materials
        (project_id, unit_type, room, item, brand, product, spec, option, source, verified_date, source_id, source_page)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)''',
        (project_id, *(data[key] for key in MATERIAL_KEYS), source_id, source_page))
    return material_by_id(conn, result.lastrowid)
@router.get('/materials')
def materials(project_id: str | None = None):
    condition, params = (' WHERE m.project_id = ?', (project_key(project_id),)) if project_id is not None else ('', ())
    query = ('SELECT m.*, s.kind AS source_kind, s.value AS source_value, '
             'p.note, p.image, p.status, p.source_url, p.image_status, p.manual, p.row_key '
             'FROM materials m LEFT JOIN material_sources s ON s.id = m.source_id '
             'LEFT JOIN material_pdf_rows p ON p.material_id = m.id' + condition +
             ' ORDER BY m.example, m.updated_at DESC, ABS(m.id)')
    with db() as conn:
        return [dict(r) for r in conn.execute(query, params)]
@router.post('/materials', status_code=201)
def create_material(value: MaterialInput, project_id: str = Query(..., min_length=1, max_length=150)):
    key, data = project_key(project_id), cleaned(value)
    with db() as conn:
        source = source_for(conn, key, value.source_id)
        if source and not data['source']:
            data['source'] = source['title']
        return insert_material(conn, key, data, value.source_id)
@router.put('/materials/{material_id}')
def update_material(material_id: int, value: MaterialInput):
    data = cleaned(value)
    with db() as conn:
        old = material_by_id(conn, material_id)
        if old['example']:
            raise HTTPException(409, '예시는 수정하지 않습니다. 새 기록을 추가하세요.')
        source = source_for(conn, old['project_id'], value.source_id)
        if source and not data['source']:
            data['source'] = source['title']
        source_page = old['source_page'] if old['source_id'] == value.source_id else None
        conn.execute('''UPDATE materials SET unit_type=?, room=?, item=?, brand=?, product=?, spec=?, option=?,
                        source=?, verified_date=?, source_id=?, source_page=?, updated_at=CURRENT_TIMESTAMP WHERE id=?''',
                     (*(data[key] for key in MATERIAL_KEYS), value.source_id, source_page, material_id))
        # PDF에서 가져온 행을 직접 고치면 재수집 때 덮어쓰지 않는다.
        conn.execute('UPDATE material_pdf_rows SET manual=1 WHERE material_id=?', (material_id,))
        return material_by_id(conn, material_id)
@router.get('/material-sources/managed')
def available_sources():
    return managed_files()
@router.get('/material-sources')
def list_sources(project_id: str = Query(..., min_length=1, max_length=150)):
    with db() as conn:
        return [dict(row) for row in conn.execute('''SELECT s.*, (SELECT count(*) FROM material_reviews r
            WHERE r.source_id=s.id AND r.status='pending') AS pending_count
            FROM material_sources s WHERE s.project_id=? ORDER BY s.id DESC''', (project_key(project_id),))]
@router.post('/material-sources', status_code=201)
def add_source(value: SourceInput):
    key, title, content = project_key(value.project_id), value.title.strip(), value.value.strip()
    if not title or not content:
        raise HTTPException(422, '문서 이름과 자료를 입력하세요.')
    if value.kind == 'managed':
        managed_file(content)
    elif value.kind == 'url':
        source_url(content)
    with db() as conn:
        cursor = conn.execute('INSERT INTO material_sources(project_id, title, kind, value) VALUES (?, ?, ?, ?)',
                              (key, title, value.kind, content))
        return get_source(conn, cursor.lastrowid)


def local_pdf_pages(name):
    """Use an available local reader; never fetch a PDF or send it off-server."""
    try:
        return pdf_pages(name)
    except HTTPException as exc:
        if exc.status_code != 503:
            raise

    path = managed_file(name)
    try:
        if path.stat().st_size > 20 * 1024 * 1024:
            raise HTTPException(422, '20MB를 넘는 PDF는 필요한 부분의 원문을 복사해 등록해 주세요.')
    except OSError:
        raise HTTPException(422, '등록한 PDF 파일을 읽을 수 없습니다.') from None

    try:
        from pypdf import PdfReader
    except ImportError:
        try:
            from PyPDF2 import PdfReader
        except ImportError:
            raise HTTPException(503, '이 환경에서는 PDF에서 텍스트를 추출할 수 없습니다. 첨부·출처에서 ‘원문 붙여넣기’를 선택하거나 자재를 직접 기록해 주세요.') from None

    try:
        pages, remaining = [], 500_000
        with path.open('rb') as document:
            reader = PdfReader(document, strict=False)
            if reader.is_encrypted:
                raise HTTPException(422, '암호가 설정된 PDF는 읽을 수 없습니다. 암호를 해제한 파일이나 복사한 원문을 등록해 주세요.')
            for number, page in enumerate(reader.pages[:50], start=1):
                text = (page.extract_text() or '')[:remaining]
                pages.append((number, text))
                remaining -= len(text)
                if remaining <= 0:
                    break
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(422, 'PDF를 읽지 못했습니다. 파일 형식을 확인하거나 필요한 부분의 원문을 복사해 등록해 주세요.') from None
    if not any(text.strip() for _, text in pages):
        raise HTTPException(422, 'PDF의 처음 50쪽에서 텍스트를 찾지 못했습니다. 스캔 이미지라면 원문을 보며 자재를 직접 기록해 주세요.')
    return pages


@router.post('/material-sources/{source_id}/extract')
def extract_source(source_id: int):
    with db() as conn:
        source = get_source(conn, source_id)
        total = conn.execute('SELECT count(*) FROM material_reviews WHERE source_id=?', (source_id,)).fetchone()[0]
    if total:
        return {'count': total, 'existing': True}
    if source['kind'] == 'url':
        raise HTTPException(422, '외부 URL을 읽지 않습니다. 필요한 원문을 복사해 등록하세요.')
    pages = local_pdf_pages(source['value']) if source['kind'] == 'managed' else [(0, source['value'])]
    candidates = list(extract_candidates(pages))
    if not candidates:
        raise HTTPException(422, '마감재 키워드가 있는 줄을 찾지 못했습니다. 자료를 출처로 선택해 직접 기록할 수 있습니다.')
    with db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        total = conn.execute('SELECT count(*) FROM material_reviews WHERE source_id=?', (source_id,)).fetchone()[0]
        if total:
            return {'count': total, 'existing': True}
        conn.executemany('INSERT INTO material_reviews(source_id, page, raw_line, excerpt, room_guess, item_guess) '
                         'VALUES (?, ?, ?, ?, ?, ?)', ((source_id, *row) for row in candidates))
        rows = conn.execute(REVIEW_SELECT + " WHERE r.source_id=? AND r.status='pending' ORDER BY r.id", (source_id,)).fetchall()
        for row in rows:
            auto_approve_review(conn, row)
    return {'count': len(candidates), 'existing': False, 'materials': len(rows)}
def auto_approve_review(conn, row):
    data = {
        'unit_type': '공통', 'room': row['room_guess'] or '공통', 'item': row['item_guess'] or '자재',
        'brand': '', 'product': '', 'spec': '', 'option': row['raw_line'][:500],
        'source': row['source_title'] + (f" · {row['page']}쪽" if row['page'] else ''), 'verified_date': '',
    }
    material = insert_material(conn, row['project_id'], data, row['source_id'], row['page'] or None)
    conn.execute("UPDATE material_reviews SET status='approved', material_id=? WHERE id=?", (material['id'], row['id']))
    return material
REVIEW_SELECT = '''SELECT r.*, s.project_id, s.title AS source_title, s.kind AS source_kind,
    CASE WHEN s.kind='text' THEN '' ELSE s.value END AS source_value
    FROM material_reviews r JOIN material_sources s ON s.id=r.source_id'''
@router.get('/material-reviews')
def reviews(status: Literal['pending', 'approved', 'excluded'] = 'pending'):
    with db() as conn:
        return [dict(row) for row in conn.execute(REVIEW_SELECT + ' WHERE r.status=? ORDER BY r.id DESC', (status,))]
def pending_review(conn, review_id):
    row = conn.execute(REVIEW_SELECT + ' WHERE r.id=?', (review_id,)).fetchone()
    if not row:
        raise HTTPException(404, '해당 추출 후보가 없습니다.')
    if row['status'] != 'pending':
        raise HTTPException(409, '이미 검토를 마친 후보입니다. 목록을 새로고침하세요.')
    return row
@router.post('/material-reviews/{review_id}/approve', status_code=201)
def approve_review(review_id: int, value: MaterialInput):
    data = cleaned(value)
    with db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        row = pending_review(conn, review_id)
        if not data['source']:
            data['source'] = row['source_title'] + (f" · {row['page']}쪽" if row['page'] else '')
        material = insert_material(conn, row['project_id'], data, row['source_id'], row['page'] or None)
        conn.execute("UPDATE material_reviews SET status='approved', material_id=? WHERE id=?", (material['id'], review_id))
        return material
@router.post('/material-reviews/{review_id}/exclude')
def exclude_review(review_id: int):
    with db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        pending_review(conn, review_id)
        conn.execute("UPDATE material_reviews SET status='excluded' WHERE id=?", (review_id,))
    return {'ok': True}
@router.get('/material-basket')
def basket():
    with db() as conn:
        return [row[0] for row in conn.execute('SELECT material_id FROM material_basket ORDER BY created_at, material_id')]
@router.put('/material-basket/{material_id}')
def add_to_basket(material_id: int):
    with db() as conn:
        material_by_id(conn, material_id)
        conn.execute('INSERT OR IGNORE INTO material_basket(material_id) VALUES (?)', (material_id,))
    return {'ok': True}
@router.delete('/material-basket/{material_id}')
def remove_from_basket(material_id: int):
    with db() as conn:
        conn.execute('DELETE FROM material_basket WHERE material_id=?', (material_id,))
    return {'ok': True}
def get_draft(conn):
    row = conn.execute('SELECT payload FROM material_draft WHERE id=1').fetchone()
    return json.loads(row['payload']) if row else data_of(DraftInput())
@router.get('/material-draft')
def read_draft():
    with db() as conn:
        return get_draft(conn)
@router.put('/material-draft')
def save_draft(value: DraftInput):
    data = data_of(value)
    data['recommendation_ids'] = list(dict.fromkeys(data['recommendation_ids']))
    data['alternative_ids'] = list(dict.fromkeys(data['alternative_ids']))
    ids = [*data['recommendation_ids'], *data['alternative_ids']]
    if len(ids) > 80 or len(set(ids)) != len(ids):
        raise HTTPException(422, '추천안·대안에 중복 없이 최대 80개의 자재를 선택하세요.')
    with db() as conn:
        for material_id in ids:
            row = material_by_id(conn, material_id)
            if row['example'] or row['project_id'].startswith('demo-id-'):
                raise HTTPException(422, '예시 자재는 검토용 초안에 추가할 수 없습니다.')
        conn.execute('INSERT INTO material_draft(id, payload) VALUES (1, ?) '
                     'ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, updated_at=CURRENT_TIMESTAMP',
                     (json.dumps(data, ensure_ascii=False),))
    return data
def export_row(conn, material, names):
    source_id = material['source_id']
    reference = get_source(conn, source_id) if source_id else None
    if reference and reference['kind'] != 'text':
        ref_location = reference['value']
    elif reference:
        ref_location = reference['title'] + ' (등록 원문)'
    else:
        ref_location = '미확인'
    return [names.get(material['project_id']) or material['project_id'],
            '예시' if material['example'] or material['project_id'].startswith('demo-id-') else '기록',
            *(material[key] or '미확인' for key in MATERIAL_KEYS), ref_location, material['source_page'] or '—']
EXPORT_HEADERS = ['단지', '기록 구분', '타입', '공간', '품목', '브랜드', '상품명', '규격', '옵션', '출처', '확인일', '등록 문서', '원문 페이지']
@router.post('/material-export')
def export_materials(value: ExportInput):
    ids = list(dict.fromkeys(value.ids))
    if not ids or len(ids) > 500:
        raise HTTPException(422, '엑셀에 담을 자재를 1~500개 선택하세요.')
    with db() as conn:
        rows = [export_row(conn, material_by_id(conn, item), value.project_names) for item in ids]
    return xlsx('마감재 비교', [EXPORT_HEADERS, *rows], 'material-references')
@router.post('/material-draft/export')
def export_draft(value: ExportInput):
    with db() as conn:
        draft = get_draft(conn)
        rows = [['검토용 초안', draft['title'] or '마감재 검토용 초안'], ['추천안', draft['recommendation'] or '미작성'],
                ['대안', draft['alternative'] or ('미작성' if draft['alternative_ids'] else '선택된 대안 없음')],
                ['선정 근거', draft['rationale'] or '미작성'], ['확인할 사항', draft['checks'] or '미작성'], [],
                ['구분', *EXPORT_HEADERS]]
        for key, label in [('recommendation_ids', '추천안'), ('alternative_ids', '대안')]:
            for item in draft[key]:
                rows.append([label, *export_row(conn, material_by_id(conn, item), value.project_names)])
    return xlsx('검토용 초안', rows, 'material-draft')
