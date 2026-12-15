"""Local document inspection and dependency-free spreadsheet output."""
import re
import shutil
import subprocess
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile
from fastapi import HTTPException, Response
UPLOADS = Path(__file__).resolve().parents[1] / 'public' / 'uploads'
EXTENSIONS = {'.pdf': 'PDF', '.png': '이미지', '.jpg': '이미지', '.jpeg': '이미지',
              '.webp': '이미지', '.gif': '이미지', '.avif': '이미지',
              '.xlsx': '엑셀', '.xls': '엑셀', '.csv': '엑셀'}
def managed_file(name):
    path = Path(name)
    base = UPLOADS.resolve()
    if not name or path.is_absolute() or '..' in path.parts or '\\' in name or '\x00' in name:
        raise HTTPException(400, '등록 자료 경로가 올바르지 않습니다.')
    try:
        file = (base / path).resolve()
        if file.is_relative_to(base) and file.is_file() and file.suffix.lower() in EXTENSIONS:
            return file
    except (OSError, RuntimeError):
        pass
    raise HTTPException(404, '등록 폴더에서 이 자료를 찾지 못했습니다.')
def managed_files():
    if not UPLOADS.is_dir():
        return []
    items = []
    for path in sorted(UPLOADS.rglob('*')):
        if len(items) >= 500:
            break
        name = path.relative_to(UPLOADS).as_posix()
        if name.startswith('cards/') or path.suffix.lower() not in EXTENSIONS or any(part.startswith('.') for part in Path(name).parts):
            continue
        try:
            file = managed_file(name)
            items.append({'path': name, 'format': EXTENSIONS[file.suffix.lower()], 'size': file.stat().st_size})
        except (HTTPException, OSError):
            continue
    return items
def source_url(value):
    try:
        parts = urlsplit(value)
        if (parts.scheme in ('https', 'http') and parts.hostname and not parts.username
                and not parts.password and not any(c.isspace() or ord(c) < 32 for c in value)):
            _ = parts.port
            return value
    except ValueError:
        pass
    raise HTTPException(422, 'http:// 또는 https:// 문서 주소를 입력하세요.')
def pdf_pages(name):
    path = managed_file(name)
    if path.suffix.lower() != '.pdf':
        raise HTTPException(422, 'PDF 자료만 자동 텍스트 추출을 지원합니다.')
    tool = shutil.which('pdftotext')
    if not tool:
        import json
        node = shutil.which('node')
        if not node:
            raise HTTPException(503, '문서 추출기를 실행할 수 없습니다. 원문을 복사해 등록해 주세요.')
        try:
            runner = Path(__file__).resolve().with_name('pdf_extract.mjs')
            result = subprocess.run([node, '--max-old-space-size=256', str(runner), str(path)],
                                    capture_output=True, timeout=25, check=True)
            # PDF rendering dependencies may emit a platform warning before output.
            pages = json.loads(result.stdout.decode('utf-8').splitlines()[-1])
            if not any(text.strip() for _, text in pages):
                raise ValueError()
            return pages
        except (OSError, IndexError, ValueError, subprocess.SubprocessError):
            raise HTTPException(422, 'PDF에서 텍스트를 읽지 못했습니다. 스캔본이나 암호 문서는 원문을 확인해 직접 입력하세요.')
    if path.stat().st_size > 20 * 1024 * 1024:
        raise HTTPException(422, '20MB를 넘는 PDF는 원문을 복사해 필요한 부분만 등록해 주세요.')
    try:
        result = subprocess.run([tool, '-enc', 'UTF-8', '-layout', '-l', '50', str(path), '-'],
                                capture_output=True, check=True, timeout=15)
    except (OSError, subprocess.SubprocessError):
        raise HTTPException(422, 'PDF를 읽지 못했습니다. 암호나 파일 형식을 확인하거나 원문을 복사해 등록해 주세요.')
    text = result.stdout.decode('utf-8', errors='replace')[:500_000]
    if not text.strip():
        raise HTTPException(422, '텍스트를 찾지 못했습니다. 이미지 PDF는 원문을 확인해 직접 기록해 주세요.')
    return list(enumerate(text.split('\f'), start=1))
ROOMS = ('거실', '주방', '욕실', '안방', '침실', '현관', '발코니', '다용도실', '드레스룸', '복도')
ITEMS = ('강마루', '벽지', '타일', '상판', '수전', '도기', '싱크볼', '조명', '창호', '바닥재',
         '마루', '시트지', '도어', '세면기', '도장', '필름', '벽 마감', '천장재', '주방가구')
def extract_candidates(pages):
    """Discover review suggestions without inventing manufacturer or model metadata."""
    seen = set()
    for number, text in pages:
        lines = text.splitlines()
        for index, line in enumerate(lines):
            clean = ' '.join(line.split())
            if not clean or clean in seen:
                continue
            item = next((word for word in ITEMS if word in clean), '')
            if not item:
                continue
            excerpt = '\n'.join(lines[max(0, index - 2):index + 3]).strip()[:2500]
            room = next((word for word in ROOMS if word in clean), '')
            seen.add(clean)
            yield number, clean[:600], excerpt, room, item
            if len(seen) >= 80:
                return
def cell_name(index):
    result = ''
    while index:
        index, remainder = divmod(index - 1, 26)
        result = chr(65 + remainder) + result
    return result
def xlsx(title, rows, filename):
    sheet_ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    rel_ns = 'http://schemas.openxmlformats.org/package/2006/relationships'
    doc_ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    ct_ns = 'http://schemas.openxmlformats.org/package/2006/content-types'
    widths = []
    grid = []
    for index, row in enumerate(rows, 1):
        cols = []
        for column, value in enumerate(row, 1):
            clean = re.sub(r'[^\x09\x0a\x0d\x20-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]', '', str(value if value is not None else ''))[:32767]
            if len(widths) < column:
                widths.append(12)
            widths[column - 1] = max(widths[column - 1], min(55, max((len(s) for s in clean.splitlines()), default=0) + 4))
            cols.append(f'<c r="{cell_name(column)}{index}" t="inlineStr"><is><t xml:space="preserve">{escape(clean)}</t></is></c>')
        grid.append(f'<row r="{index}">{"".join(cols)}</row>')
    columns = ''.join(f'<col min="{i}" max="{i}" width="{width}" customWidth="1"/>' for i, width in enumerate(widths, 1))
    sheet_name = escape(title[:31], {'"': '&quot;'})
    payload = BytesIO()
    with ZipFile(payload, 'w', ZIP_DEFLATED) as archive:
        archive.writestr('[Content_Types].xml', f'<Types xmlns="{ct_ns}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
        archive.writestr('_rels/.rels', f'<Relationships xmlns="{rel_ns}"><Relationship Id="rId1" Type="{doc_ns}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        archive.writestr('xl/_rels/workbook.xml.rels', f'<Relationships xmlns="{rel_ns}"><Relationship Id="rId1" Type="{doc_ns}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
        archive.writestr('xl/workbook.xml', f'<workbook xmlns="{sheet_ns}" xmlns:r="{doc_ns}"><sheets><sheet name="{sheet_name}" sheetId="1" r:id="rId1"/></sheets></workbook>')
        archive.writestr('xl/worksheets/sheet1.xml', f'<worksheet xmlns="{sheet_ns}"><cols>{columns}</cols><sheetData>{"".join(grid)}</sheetData></worksheet>')
    return Response(payload.getvalue(), media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    headers={'Content-Disposition': f'attachment; filename="{filename}.xlsx"'})
