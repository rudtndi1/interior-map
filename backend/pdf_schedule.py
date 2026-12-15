"""마감자재리스트 PDF 가져오기.

PDF 표(구분·사양·모델·NO·이미지·비고)를 읽어 자재로 저장한다.
사람의 승인 없이 저장하되, 확실하지 않은 행은 '추정'으로 표시한다.
검색 결과와 PDF 내용은 AI로 보내지 않는다.
"""
import hashlib
import html
import ipaddress
import re
import socket
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

if __package__:
    from . import material_io
    from .materials import db, get_source, insert_material, material_by_id, project_key
else:
    import material_io
    from materials import db, get_source, insert_material, material_by_id, project_key

router = APIRouter(prefix='/api', tags=['pdf-schedule'])
MAX_BYTES = 25 * 1024 * 1024
MAX_PAGES = 40
MAX_ROWS = 1200
ROOM_WORDS = ('욕실', '주방', '거실', '안방', '침실', '현관', '발코니', '다용도실',
              '드레스룸', '복도', '파우더', '팬트리', '알파룸', '공통', '실외기실', '하향식피난구')
CATEGORY_WORDS = ('창호', '벽지', '도장', '마루', '타일', '인조석', '수납가구', '주방가구',
                  '욕실장', '샤워부스', '가전기기', '도어', '필름', '벽', '천장', '바닥', '상판', '가구')
OPTION_WORDS = ('유상옵션', '유상 옵션', '옵션 선택 시', '선택 시')
STATUS_LABELS = {'normal': '정상', 'spec': '사양만', 'estimated': '추정'}


def _clean(value):
    return ' '.join(str(value or '').replace('\xa0', ' ').split())


def _lines(value):
    return [line.strip() for line in str(value or '').replace('\xa0', ' ').splitlines() if line.strip()]


def _room_of(*values):
    for value in values:
        text = _clean(value)
        if not text:
            continue
        for word in ROOM_WORDS:
            if word in text:
                match = re.search(re.escape(word) + r'\s*\d*', text)
                return _clean(match.group(0)) if match else word
    return ''


def _category_of(*values):
    for value in values:
        text = _clean(value)
        if not text:
            continue
        for word in CATEGORY_WORDS:
            if word in text:
                return word
    return ''


def _option_of(text):
    clean = _clean(text)
    if '유상옵션' in clean or '유상 옵션' in clean:
        return '유상옵션'
    if '옵션 선택 시' in clean or '선택 시' in clean:
        return '옵션 선택 시'
    return ''


def _type_of(text):
    clean = _clean(text)
    # 예: (해당타입 : 106A) · (해당타입 : 92C/112A) · 해당타입 84B/B1/E
    match = re.search(r'해당\s*타입\s*[:：]?\s*([0-9A-Za-z]+(?:\s*[,/]\s*[0-9A-Za-z]+)*)', clean)
    if not match:
        return '공통'
    value = re.sub(r'\s+', ' ', match.group(1)).strip(' ,/')
    return value[:100] or '공통'


def _parse_model(value):
    """모델명과 괄호 안 제조사를 나눈다. 모델 코드가 없으면 사양으로 본다."""
    text = _clean(value)
    if not text or text in ('-', '–'):
        return '', '', ''
    groups = re.findall(r'\(([^()]*)\)', text)
    brand = ''
    for group in reversed(groups):
        candidate = _clean(group)
        if not candidate or re.search(r'\d+\s*[xX×*]\s*\d+', candidate):
            continue
        if candidate in ('일반형', '고급형', '메인', '포인트', '색상/프레임 택1', '색상 택1'):
            continue
        if len(candidate) <= 40:
            brand = candidate
            break
    product = _clean(re.sub(r'\([^()]*\)', ' ', text))
    if not product or product in ('-', '–'):
        return '', '', text
    # 모델 코드는 보통 숫자를 포함한다. '지정 알루미늄 마감' 같은 문장은 사양이다.
    if not re.search(r'\d', product) or product.startswith('지정 ') and product.endswith('마감'):
        return '', '', text
    return product[:200], brand[:150], ''


def _is_room_value(value):
    text = _clean(value)
    if not text:
        return False
    hits = [word for word in ROOM_WORDS if word in text]
    if len(hits) >= 2 or text in ('공통',):
        return True
    return bool(re.fullmatch(r'(?:욕실|침실)\s*\d*\s*(?:[/,]\s*\d+)*', text))


def _infer_item(space, item, sub):
    space, item, sub = _clean(space), _clean(item), _clean(sub)
    space_room, item_room, sub_room = _room_of(space), _room_of(item), _room_of(sub)
    space_cat, item_cat = _category_of(space), _category_of(item)
    note = []
    if space_cat and not space_room:
        if item and not _is_room_value(item) and item not in ('-', '–'):
            result_item = item
            room = item_room or sub_room or '공통'
            note.append(space_cat)
        else:
            result_item = space_cat
            room = item_room or sub_room or '공통'
            if item and item != space_cat and not item_room:
                note.append(item)
        if sub and sub != result_item:
            note.append(sub)
        return result_item, room, note, False
    if space_room:
        room = space_room
        result_item = item_cat or item or sub or '자재'
        if item and item != result_item:
            note.append(item)
        if sub and sub != result_item:
            note.append(sub)
        return result_item, room, note, False
    if item_cat:
        return item_cat, space_room or sub_room or '공통', [space] if space else [], False
    if item:
        return item, space_room or sub_room or '공통', [sub] if sub else [], False
    if space:
        return space, '공통', [], True
    return '자재', '공통', [], True


def _row_from_cells(cells, columns, carry, header_ok=True):
    spec_col, model_col, note_col, no_col = columns['spec'], columns['model'], columns['note'], columns['no']
    values = [_clean(cell) for cell in cells]
    if spec_col is None or spec_col >= len(values):
        return None
    if no_col is not None and no_col < len(values) and values[no_col]:
        carry['no'] = values[no_col]
    for index in range(min(spec_col, 3)):
        if index < len(values) and values[index]:
            carry[('space', 'item', 'sub')[index]] = values[index]
    # 새 품목이 시작되면 이전 품목의 하위 구분을 물려받지 않는다.
    if len(values) > 1 and values[1] and (len(values) < 3 or not values[2]):
        carry['sub'] = ''
    spec_text = values[spec_col] if spec_col < len(values) else ''
    model_text = values[model_col] if model_col is not None and model_col < len(values) else ''
    note_text = values[note_col] if note_col is not None and note_col < len(values) else ''
    if not spec_text and not model_text and not note_text:
        return None
    product, brand, spec_only = _parse_model(model_text)
    note_parts = []
    if spec_only:
        if spec_text:
            note_parts.append(spec_text)
        spec = spec_only
    else:
        spec = spec_text
    item, room, extra_note, uncertain = _infer_item(carry.get('space', ''), carry.get('item', ''), carry.get('sub', ''))
    note_parts.extend(extra_note)
    if carry.get('no'):
        note_parts.append(f"NO {carry['no']}")
    if note_text:
        note_parts.append(note_text)
    all_text = ' '.join(values)
    option = _option_of(all_text)
    unit_type = _type_of(all_text)
    note = _clean(' · '.join(dict.fromkeys(part for part in note_parts if part)))[:500]
    if product and brand:
        status = 'normal'
    elif not product and (spec or note):
        status = 'spec'
    else:
        status = 'estimated'
    if uncertain or not header_ok:
        status = 'estimated'
    return {
        'unit_type': unit_type, 'room': room, 'item': item, 'brand': brand,
        'product': product, 'spec': spec[:500], 'option': option, 'note': note,
        'status': status, 'raw': ' | '.join(value for value in values if value)[:1000],
        'cells': values,
    }


def _header_columns(row):
    texts = [_clean(cell) for cell in row]
    def find(*words):
        for index, text in enumerate(texts):
            if any(word.lower() in text.lower() for word in words):
                return index
        return None
    spec = find('사양')
    model = find('모델')
    if spec is None or model is None or not any('구분' in text for text in texts):
        return None
    no = None
    for index, text in enumerate(texts):
        if re.search(r'\bno\b|번호', text, re.I) and '모델' not in text:
            no = index
            break
    return {
        'spec': spec, 'model': model, 'note': find('비고'),
        'image': find('이미지'), 'no': no,
    }


def _table_rows(page):
    for table in page.find_tables():
        data = table.extract()
        if not data:
            continue
        header_index = None
        columns = None
        for index, row in enumerate(data[:6]):
            columns = _header_columns(row)
            if columns:
                header_index = index
                break
        if header_index is None or columns is None:
            continue
        carry = {'space': '', 'item': '', 'sub': '', 'no': ''}
        for index in range(header_index + 1, len(data)):
            row = _row_from_cells(data[index], columns, carry)
            if not row:
                continue
            row['page_row'] = index
            row['bbox'] = table.rows[index].bbox if index < len(table.rows) else None
            row['image_cell'] = None
            if columns['image'] is not None and header_index < len(table.rows):
                cells = table.rows[header_index].cells
                if columns['image'] < len(cells):
                    row['image_cell'] = cells[columns['image']]
            yield row


def _fallback_rows(page):
    """표를 찾지 못한 페이지는 줄 단위로 읽고 모두 '추정'으로 표시한다."""
    text = page.extract_text() or ''
    rows = []
    for line in text.splitlines():
        clean = _clean(line)
        if len(clean) < 5 or len(clean) > 300:
            continue
        room = _room_of(clean)
        category = _category_of(clean)
        if not room and not category:
            continue
        rows.append({
            'unit_type': '공통', 'room': room or '공통', 'item': category or '자재',
            'brand': '', 'product': '', 'spec': clean[:500], 'option': _option_of(clean),
            'note': '', 'status': 'estimated', 'raw': clean, 'cells': [clean],
            'page_row': len(rows), 'bbox': None, 'image_cell': None,
        })
        if len(rows) >= 40:
            break
    return rows


def _page_picture(page):
    """페이지 전체를 한 번만 렌더링해 행 이미지를 잘라낸다."""
    try:
        scale = min(1.5, 1600 / max(page.width, 1))
        return page.to_image(resolution=72 * scale).original.convert('RGB'), scale
    except Exception:
        return None, 1.0


def _image_for(page, row, source_id, picture=None, scale=1.0):
    bbox, image_cell = row.get('bbox'), row.get('image_cell')
    if not bbox:
        return '', 'none'
    found = []
    for image in page.images:
        width, height = image['x1'] - image['x0'], image['bottom'] - image['top']
        if width < 40 or height < 40:
            continue
        center_x = (image['x0'] + image['x1']) / 2
        center_y = (image['top'] + image['bottom']) / 2
        if not (bbox[1] <= center_y <= bbox[3]):
            continue
        if image_cell and not (image_cell[0] <= center_x <= image_cell[2]):
            continue
        found.append((width * height, image))
    if not found:
        return '', 'none'
    found.sort(key=lambda item: item[0], reverse=True)
    image = found[0][1]
    box = (max(0, image['x0']), max(0, image['top']),
           min(page.width, image['x1']), min(page.height, image['bottom']))
    if box[2] - box[0] < 40 or box[3] - box[1] < 40:
        return '', 'none'
    relative = f"pdf/{source_id}/{row['page']}/{row['row_key']}.png"
    target = material_io.UPLOADS / relative
    status = 'linked' if len(found) == 1 else 'candidate'
    if target.is_file():
        return relative, status
    try:
        if picture is not None:
            width, height = picture.size
            crop_box = (int(box[0] * scale), int(box[1] * scale), int(box[2] * scale), int(box[3] * scale))
            crop_box = (max(0, crop_box[0]), max(0, crop_box[1]), min(width, crop_box[2]), min(height, crop_box[3]))
            cropped = picture.crop(crop_box)
        else:
            cropped = page.crop(box, strict=False).to_image(resolution=100).original.convert('RGB')
        cropped.thumbnail((1200, 1200))
        target.parent.mkdir(parents=True, exist_ok=True)
        cropped.save(target, format='PNG', optimize=True)
    except Exception:
        return '', 'none'
    return relative, status


def _extract(path, source_id, source_url):
    try:
        import pdfplumber
    except ImportError:
        raise HTTPException(503, 'PDF 표를 읽으려면 pdfplumber가 필요합니다. 서버에 설치한 뒤 다시 시도해 주세요.') from None
    rows = []
    pages = 0
    try:
        with pdfplumber.open(str(path)) as pdf:
            pages = len(pdf.pages)
            for number, page in enumerate(pdf.pages[:MAX_PAGES], start=1):
                found = False
                picture, scale = _page_picture(page) if page.images else (None, 1.0)
                for row in _table_rows(page):
                    found = True
                    row['page'] = number
                    row['row_key'] = hashlib.sha1(
                        f"{source_id}|{number}|{row['page_row']}|{row['room']}|{row['item']}|{row['spec']}|{row['product']}|{row['brand']}|{row['note']}".encode('utf-8')
                    ).hexdigest()[:24]
                    row['image'], row['image_status'] = _image_for(page, row, source_id, picture, scale)
                    rows.append(row)
                    if len(rows) >= MAX_ROWS:
                        break
                if not found:
                    for row in _fallback_rows(page):
                        row['page'] = number
                        row['row_key'] = hashlib.sha1(
                            f"{source_id}|{number}|{row['page_row']}|{row['raw']}".encode('utf-8')
                        ).hexdigest()[:24]
                        row['image'], row['image_status'] = '', 'none'
                        rows.append(row)
                if len(rows) >= MAX_ROWS:
                    break
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(422, 'PDF 표를 읽지 못했습니다. 파일 형식과 암호 설정을 확인해 주세요.') from None
    if not rows:
        raise HTTPException(422, '표에서 자재 행을 찾지 못했습니다. 구분·사양·모델·비고 열이 있는 PDF인지 확인해 주세요.')
    return rows, pages


def _save(project_id, source, rows, source_url):
    counts = {'saved': 0, 'updated': 0, 'normal': 0, 'spec': 0, 'estimated': 0,
              'images': 0, 'manual_skipped': 0, 'excluded': 0}
    seen = set()
    with db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        for row in rows:
            key = row['row_key']
            seen.add(key)
            if conn.execute('SELECT 1 FROM material_pdf_exclusions WHERE source_id=? AND row_key=?',
                            (source['id'], key)).fetchone():
                counts['excluded'] += 1
                continue
            existing = conn.execute('''SELECT m.*, p.manual FROM materials m
                LEFT JOIN material_pdf_rows p ON p.material_id=m.id
                WHERE m.source_id=? AND p.row_key=?''', (source['id'], key)).fetchone()
            if existing and existing['manual']:
                counts['manual_skipped'] += 1
                continue
            data = {
                'unit_type': row['unit_type'] or '공통', 'room': row['room'] or '공통',
                'item': row['item'] or '자재', 'brand': row['brand'], 'product': row['product'],
                'spec': row['spec'], 'option': row['option'],
                'source': source['title'] + (f" · {row['page']}쪽" if row.get('page') else ''),
                'verified_date': date.today().isoformat(),
            }
            if existing:
                conn.execute('''UPDATE materials SET unit_type=?, room=?, item=?, brand=?, product=?,
                    spec=?, option=?, source=?, verified_date=?, source_page=?, updated_at=CURRENT_TIMESTAMP
                    WHERE id=?''', (data['unit_type'], data['room'], data['item'], data['brand'], data['product'],
                                    data['spec'], data['option'], data['source'], data['verified_date'],
                                    row.get('page'), existing['id']))
                material_id = existing['id']
                conn.execute('''UPDATE material_pdf_rows SET note=?, image=?, status=?,
                    source_url=CASE WHEN ?<>'' THEN ? ELSE source_url END,
                    image_status=? WHERE material_id=?''',
                             (row['note'], row['image'], row['status'], source_url, source_url,
                              row['image_status'], material_id))
                counts['updated'] += 1
            else:
                material = insert_material(conn, project_id, data, source['id'], row.get('page'))
                material_id = material['id']
                conn.execute('''INSERT INTO material_pdf_rows
                    (material_id, row_key, note, image, status, source_url, image_status, manual)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 0)''',
                             (material_id, key, row['note'], row['image'], row['status'], source_url, row['image_status']))
                counts['saved'] += 1
            counts[row['status']] = counts.get(row['status'], 0) + 1
            if row['image']:
                counts['images'] += 1
        # PDF에서 사라진 행은 정리한다. 직접 수정한 행은 남긴다.
        for item in conn.execute('''SELECT p.material_id, p.row_key FROM material_pdf_rows p
                JOIN materials m ON m.id=p.material_id WHERE m.source_id=? AND p.manual=0''', (source['id'],)).fetchall():
            if item['row_key'] not in seen:
                conn.execute('DELETE FROM materials WHERE id=?', (item['material_id'],))
    return counts


def _store(project_id, data, filename, source_url=''):
    if len(data) > MAX_BYTES:
        raise HTTPException(413, 'PDF는 25MB까지 가져올 수 있습니다.')
    if not data.startswith(b'%PDF'):
        raise HTTPException(422, 'PDF 파일이 아닙니다. PDF 주소나 파일을 확인해 주세요.')
    digest = hashlib.sha256(data).hexdigest()[:16]
    name = re.sub(r'[^0-9A-Za-z가-힣._-]+', '_', filename or 'finish-schedule.pdf')[:100]
    if not name.lower().endswith('.pdf'):
        name += '.pdf'
    relative = f'pdf/{digest}.pdf'
    target = material_io.UPLOADS / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.is_file():
        target.write_bytes(data)
    with db() as conn:
        row = conn.execute('SELECT * FROM material_sources WHERE project_id=? AND kind=? AND value=?',
                           (project_id, 'managed', relative)).fetchone()
        if row:
            source = dict(row)
        else:
            cursor = conn.execute('INSERT INTO material_sources(project_id, title, kind, value) VALUES (?, ?, ?, ?)',
                                  (project_id, name[:200], 'managed', relative))
            source = get_source(conn, cursor.lastrowid)
    return source


def _validate_url(value):
    try:
        parts = urllib.parse.urlsplit(value)
        if parts.scheme not in ('http', 'https') or not parts.hostname or parts.username or parts.password:
            raise ValueError()
        if any(ord(char) < 32 for char in value):
            raise ValueError()
        host = parts.hostname
        addresses = socket.getaddrinfo(host, parts.port or (443 if parts.scheme == 'https' else 80), proto=socket.IPPROTO_TCP)
        for address in addresses:
            ip = ipaddress.ip_address(address[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                raise ValueError()
        return value
    except (ValueError, OSError):
        raise HTTPException(422, 'PDF 주소가 올바르지 않거나 접속할 수 없는 주소입니다.') from None


def _download(url):
    _validate_url(url)
    request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (compatible; SpecAtlas/1.0)'})
    try:
        with urllib.request.urlopen(request, timeout=25) as response:
            if response.status in (401, 403):
                raise HTTPException(422, '로그인이 필요하거나 접속이 막힌 PDF입니다. 우회하지 않습니다. PDF를 직접 내려받아 첨부해 주세요.')
            content_type = (response.headers.get('Content-Type') or '').lower()
            data = response.read(MAX_BYTES + 1)
            final_url = response.geturl()
    except HTTPException:
        raise
    except urllib.error.HTTPError as exc:
        code = exc.code
        exc.close()
        if code in (401, 403):
            raise HTTPException(422, '로그인이 필요하거나 접속이 막힌 PDF입니다. 우회하지 않습니다. PDF를 직접 내려받아 첨부해 주세요.') from None
        raise HTTPException(422, f'PDF 주소에 접속하지 못했습니다. (HTTP {code})') from None
    except (OSError, ValueError):
        raise HTTPException(422, 'PDF 주소에 접속하지 못했습니다. 잠시 후 다시 시도해 주세요.') from None
    if len(data) > MAX_BYTES:
        raise HTTPException(413, 'PDF는 25MB까지 가져올 수 있습니다.')
    if 'html' in content_type or not data.startswith(b'%PDF'):
        raise HTTPException(422, '주소가 PDF 파일을 가리키지 않습니다. 로그인 페이지나 문서 페이지라면 PDF를 직접 첨부해 주세요.')
    _validate_url(final_url)
    return data, final_url


def _filename_from_url(url):
    name = urllib.parse.unquote(Path(urllib.parse.urlsplit(url).path).name)
    return name or 'finish-schedule.pdf'


class ImportInput(BaseModel):
    project_id: str = Field(..., min_length=1, max_length=150)
    url: str = Field('', max_length=3000)
    source_id: int | None = Field(None, gt=0)


def _result(source, rows, pages, counts):
    preview = []
    for row in rows[:5]:
        preview.append({
            'page': row.get('page'), 'room': row['room'], 'item': row['item'],
            'spec': row['spec'], 'product': row['product'], 'brand': row['brand'],
            'option': row['option'], 'note': row['note'], 'status': row['status'],
            'status_label': STATUS_LABELS.get(row['status'], row['status']),
            'raw': row['raw'], 'image': row['image'], 'image_status': row['image_status'],
        })
    return {
        'ok': True, 'source_id': source['id'], 'source_title': source['title'],
        'pages': pages, 'saved': counts['saved'], 'updated': counts['updated'],
        'normal': counts.get('normal', 0), 'spec': counts.get('spec', 0),
        'estimated': counts.get('estimated', 0), 'images': counts.get('images', 0),
        'manual_skipped': counts.get('manual_skipped', 0), 'excluded': counts.get('excluded', 0),
        'preview': preview,
    }


@router.post('/pdf-schedule/import')
def import_pdf(value: ImportInput):
    key = project_key(value.project_id)
    if value.source_id is not None:
        with db() as conn:
            source = get_source(conn, value.source_id)
        if source['project_id'] != key or source['kind'] != 'managed':
            raise HTTPException(422, '이 단지에 등록된 PDF 자료를 선택해 주세요.')
        path = material_io.managed_file(source['value'])
        data = path.read_bytes()
        source_url = ''
        filename = source['title']
    elif value.url.strip():
        data, source_url = _download(value.url.strip())
        filename = _filename_from_url(source_url)
        source = _store(key, data, filename, source_url)
    else:
        raise HTTPException(422, 'PDF 주소를 입력하거나 PDF 파일을 첨부해 주세요.')
    rows, pages = _extract(material_io.managed_file(source['value']), source['id'], source_url)
    counts = _save(key, source, rows, source_url)
    return _result(source, rows, pages, counts)


@router.post('/pdf-schedule/upload')
async def upload_pdf(project_id: str = Form(...), file: UploadFile = File(...)):
    key = project_key(project_id)
    data = await file.read(MAX_BYTES + 1)
    source = _store(key, data, file.filename or 'finish-schedule.pdf')
    rows, pages = _extract(material_io.managed_file(source['value']), source['id'], '')
    counts = _save(key, source, rows, '')
    return _result(source, rows, pages, counts)


@router.get('/pdf-schedule/search')
def search_pdf(name: str = Query(..., min_length=1, max_length=150)):
    query = urllib.parse.quote_plus(f'{name.strip()} 마감자재리스트')
    request = urllib.request.Request('https://search.naver.com/search.naver?query=' + query,
                                     headers={'User-Agent': 'Mozilla/5.0 (compatible; SpecAtlas/1.0)'})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            page = response.read(2_000_000).decode('utf-8', 'replace')
    except (OSError, urllib.error.HTTPError):
        raise HTTPException(422, 'PDF 검색에 연결하지 못했습니다. 잠시 후 다시 시도하거나 PDF 주소를 직접 붙여넣어 주세요.') from None
    found = []
    seen = set()
    for match in re.findall(r'https?://[^"\'<>\s]+?\.pdf(?:\?[^"\'<>\s]*)?', page, re.I):
        url = html.unescape(match).rstrip('.,);')
        if url in seen:
            continue
        seen.add(url)
        try:
            _validate_url(url)
        except HTTPException:
            continue
        found.append({'title': _filename_from_url(url), 'url': url})
        if len(found) >= 10:
            break
    return {'query': f'{name.strip()} 마감자재리스트', 'results': found,
            'message': '' if found else 'PDF 링크를 찾지 못했습니다. PDF 주소를 직접 붙여넣거나 파일을 첨부해 주세요.'}


@router.delete('/pdf-schedule/materials/{material_id}')
def report_error(material_id: int):
    with db() as conn:
        material = material_by_id(conn, material_id)
        row = conn.execute('SELECT * FROM material_pdf_rows WHERE material_id=?', (material_id,)).fetchone()
        if not row:
            raise HTTPException(404, 'PDF에서 가져온 자재만 오류 신고할 수 있습니다.')
        if material['source_id'] and row['row_key']:
            conn.execute('INSERT OR IGNORE INTO material_pdf_exclusions(source_id, row_key) VALUES (?, ?)',
                         (material['source_id'], row['row_key']))
        conn.execute('DELETE FROM materials WHERE id=?', (material_id,))
    return {'ok': True, 'excluded': True}
