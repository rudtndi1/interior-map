"""자재 카드 이미지: 공고문 PDF 쪽에서 이미지 후보를 만들고 선택한 이미지를 카드에 저장한다."""
import json
import time
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

if __package__:
    from . import material_io
    from .materials import db, material_by_id
else:
    import material_io
    from materials import db, material_by_id

router = APIRouter(prefix='/api', tags=['material-cards'])
SCHEMA = '''CREATE TABLE IF NOT EXISTS material_card_choices (
    material_id INTEGER PRIMARY KEY REFERENCES materials(id) ON DELETE CASCADE,
    image TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);'''


def init_card_images():
    with db() as conn:
        conn.executescript(SCHEMA)


def _cards_root():
    return material_io.UPLOADS / 'cards'


def _candidates_dir(source_id, page):
    return _cards_root() / 'candidates' / str(source_id) / str(page)


def _pdf_page(material_id):
    with db() as conn:
        material = material_by_id(conn, material_id)
        row = None
        if material.get('source_id') and material.get('source_page'):
            row = conn.execute('SELECT * FROM material_sources WHERE id=?', (material['source_id'],)).fetchone()
        source = dict(row) if row else None
    if not source or source['kind'] != 'managed' or not material.get('source_page'):
        raise HTTPException(422, '공고문 PDF에서 추출한 자재만 쪽 이미지를 만들 수 있습니다.')
    try:
        pdf_file = material_io.managed_file(source['value'])
    except HTTPException:
        raise HTTPException(404, '연결된 공고문 PDF를 찾지 못했습니다.')
    return source, int(material['source_page']), pdf_file


def _generate_page_candidates(source_id, page, pdf_file):
    folder = _candidates_dir(source_id, page)
    meta_file = folder / 'meta.json'
    if meta_file.is_file():
        try:
            saved = json.loads(meta_file.read_text(encoding='utf-8'))
            if isinstance(saved, list) and all(isinstance(item, dict) and (folder / item['name']).is_file() for item in saved):
                return saved
        except (OSError, ValueError, KeyError):
            pass
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw

    pdf = pdfium.PdfDocument(str(pdf_file))
    try:
        if page < 1 or page > len(pdf):
            raise HTTPException(422, '공고문 쪽 번호가 PDF 범위를 벗어났습니다.')
        page_obj = pdf[page - 1]
        folder.mkdir(parents=True, exist_ok=True)
        found = []
        for obj in page_obj.get_objects(filter=(raw.FPDF_PAGEOBJ_IMAGE,)):
            try:
                bitmap = obj.get_bitmap(render=True)
                picture = bitmap.to_pil().convert('RGB')
            except Exception:
                continue
            if picture.width < 180 or picture.height < 180:
                continue
            found.append((picture.width * picture.height, picture))
        found.sort(key=lambda pair: pair[0], reverse=True)
        items = []
        for index, (_, picture) in enumerate(found[:3]):
            picture.thumbnail((1600, 1600))
            name = f'img-{index}.png'
            picture.save(folder / name, format='PNG', optimize=True)
            items.append({'name': name, 'width': picture.width, 'height': picture.height})
        width = max(page_obj.get_width(), 1)
        scale = min(2.0, 1600 / width)
        rendered = page_obj.render(scale=scale).to_pil().convert('RGB')
        rendered.save(folder / 'page.png', format='PNG', optimize=True)
        items.append({'name': 'page.png', 'width': rendered.width, 'height': rendered.height})
    finally:
        try:
            pdf.close()
        except Exception:
            pass
    meta_file.write_text(json.dumps(items, ensure_ascii=False), encoding='utf-8')
    return items


@router.get('/material-cards/{material_id}/image')
def card_image(material_id: int):
    with db() as conn:
        material_by_id(conn, material_id)
        row = conn.execute('SELECT image FROM material_card_choices WHERE material_id=?', (material_id,)).fetchone()
    image = row['image'] if row else None
    if image and not (material_io.UPLOADS / image).is_file():
        image = None
    return {'path': image}


@router.get('/material-cards/{material_id}/candidates')
def card_candidates(material_id: int):
    try:
        source, page, pdf_file = _pdf_page(material_id)
    except HTTPException as exc:
        return {'page': None, 'candidates': [], 'message': str(exc.detail)}
    try:
        items = _generate_page_candidates(source['id'], page, pdf_file)
    except HTTPException:
        raise
    except Exception:
        return {'page': page, 'candidates': [], 'message': 'PDF 쪽 이미지를 만들지 못했습니다.'}
    return {
        'page': page,
        'candidates': [{
            'name': item['name'],
            'path': f"cards/candidates/{source['id']}/{page}/{item['name']}",
            'width': item['width'], 'height': item['height'],
        } for item in items],
        'message': '',
    }


class CardImageInput(BaseModel):
    candidate: str = Field(..., min_length=1, max_length=100)


@router.put('/material-cards/{material_id}/image')
def choose_card_image(material_id: int, body: CardImageInput):
    with db() as conn:
        material_by_id(conn, material_id)
    name = body.candidate
    if '/' in name or '\\' in name or name in ('.', '..'):
        raise HTTPException(422, '이미지 후보 이름이 올바르지 않습니다.')
    source, page, pdf_file = _pdf_page(material_id)
    items = _generate_page_candidates(source['id'], page, pdf_file)
    if name not in {item['name'] for item in items}:
        raise HTTPException(404, '선택한 이미지 후보가 없습니다. 후보를 다시 불러와 주세요.')
    saved_dir = _cards_root() / 'saved'
    saved_dir.mkdir(parents=True, exist_ok=True)
    relative = f'cards/saved/{material_id}-{int(time.time() * 1000)}.png'
    target = material_io.UPLOADS / relative
    target.write_bytes((_candidates_dir(source['id'], page) / name).read_bytes())
    with db() as conn:
        old = conn.execute('SELECT image FROM material_card_choices WHERE material_id=?', (material_id,)).fetchone()
        conn.execute('''INSERT INTO material_card_choices(material_id, image) VALUES (?, ?)
            ON CONFLICT(material_id) DO UPDATE SET image=excluded.image, updated_at=CURRENT_TIMESTAMP''',
                     (material_id, relative))
    if old and old['image'] and old['image'] != relative and old['image'].startswith('cards/saved/'):
        try:
            (material_io.UPLOADS / old['image']).unlink(missing_ok=True)
        except OSError:
            pass
    return {'path': relative}


@router.delete('/material-cards/{material_id}/image')
def clear_card_image(material_id: int):
    with db() as conn:
        material_by_id(conn, material_id)
        old = conn.execute('SELECT image FROM material_card_choices WHERE material_id=?', (material_id,)).fetchone()
        conn.execute('DELETE FROM material_card_choices WHERE material_id=?', (material_id,))
    if old and old['image'] and old['image'].startswith('cards/saved/'):
        try:
            (material_io.UPLOADS / old['image']).unlink(missing_ok=True)
        except OSError:
            pass
    return {'path': None}
