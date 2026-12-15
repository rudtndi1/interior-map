"""Versioned local workspace backup. Only explicitly listed user tables are exported."""
import base64
import binascii
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel
if __package__:
    from .materials import db, TABLES, init_materials
    from .material_io import UPLOADS, EXTENSIONS, managed_file, source_url
else:
    from materials import db, TABLES, init_materials
    from material_io import UPLOADS, EXTENSIONS, managed_file, source_url
router = APIRouter(prefix='/api/workspace')
LIMIT = 24 * 1024 * 1024
FORMAT = 'spec-atlas.workspace.v1'

@router.get('/backup')
def backup():
    with db() as conn:
        conn.execute('BEGIN')
        tables = {name: [dict(row) for row in conn.execute('SELECT * FROM ' + name)] for name in TABLES}
    files, size = {}, 0
    for row in tables['material_sources']:
        if row['kind'] != 'managed' or row['value'] in files:
            continue
        file = managed_file(row['value'])
        size += file.stat().st_size
        if size > LIMIT:
            raise HTTPException(413, '연결된 첨부의 합계가 24MB를 넘습니다. 첨부 원본을 별도로 보관하세요.')
        files[row['value']] = base64.b64encode(file.read_bytes()).decode('ascii')
    result = dict(format=FORMAT, created_at=datetime.now(timezone.utc).isoformat(), tables=tables, files=files)
    return JSONResponse(result, headers={'Content-Disposition': 'attachment; filename="spec-atlas-backup.json"',
                                         'Cache-Control': 'no-store'})

class Restore(BaseModel):
    confirmed: bool = False
    archive: dict

@router.post('/restore')
def restore(value: Restore):
    if not value.confirmed:
        raise HTTPException(422, '기존 사용자 기록 교체에 동의한 뒤 복원하세요.')
    data = value.archive
    if data.get('format') != FORMAT or not isinstance(data.get('tables'), dict):
        raise HTTPException(422, '스펙 아틀라스에서 저장한 백업인지 확인하세요.')
    tables, files = data['tables'], data.get('files', {})
    expected = set(TABLES)
    # 이전 버전 백업에는 PDF 가져오기 표가 없다. 빈 표로 복원한다.
    optional = {'material_pdf_rows', 'material_pdf_exclusions'}
    if set(tables) not in (expected, expected - optional) or not isinstance(files, dict):
        raise HTTPException(422, '백업에 필요한 기록이 누락되었습니다.')
    for name in optional:
        tables.setdefault(name, [])
    if any(not isinstance(rows, list) for rows in tables.values()) or sum(map(len, tables.values())) > 100000:
        raise HTTPException(422, '백업 기록의 형식이나 개수가 올바르지 않습니다.')
    staged, created = {}, []
    size = 0
    try:
        for name, content in files.items():
            relative = Path(name)
            if (not name or relative.is_absolute() or any(p.startswith('.') for p in relative.parts)
                    or '\\' in name or relative.suffix.lower() not in EXTENSIONS):
                raise ValueError()
            target = (UPLOADS / relative).resolve()
            if not target.is_relative_to(UPLOADS.resolve()) or not isinstance(content, str) or len(content) > LIMIT*2:
                raise ValueError()
            binary = base64.b64decode(content, validate=True)
            size += len(binary)
            if size > LIMIT:
                raise ValueError()
            if target.exists() and target.read_bytes() != binary:
                raise HTTPException(409, '같은 이름의 다른 첨부가 있습니다. 기존 파일은 변경하지 않았습니다.')
            if not target.exists():
                staged[target] = binary
        for row in tables['material_sources']:
            if row['kind'] == 'managed' and row['value'] not in files:
                raise ValueError()
            if row['kind'] == 'url':
                source_url(row['value'])
            if row['kind'] not in ('managed', 'url', 'text'):
                raise ValueError()
        for row in tables['material_grades']:
            if row['grade'] not in ('저가', '중저가', '중가', '고가', '프리미엄', '미지정'):
                raise ValueError()
        for row in tables['material_draft']:
            if not isinstance(json.loads(row['payload']), dict):
                raise ValueError()
        with db() as conn:
            conn.execute('BEGIN IMMEDIATE')
            for table in reversed(TABLES):
                conn.execute('DELETE FROM ' + table)
            for table in TABLES:
                columns = [r['name'] for r in conn.execute('PRAGMA table_info(' + table + ')')]
                placeholders = ','.join('?' for _ in columns)
                for row in tables[table]:
                    if not isinstance(row, dict) or set(row) != set(columns):
                        raise ValueError()
                    conn.execute('INSERT INTO ' + table + '(' + ','.join(columns) + ') VALUES ('
                                 + placeholders + ')', [row[c] for c in columns])
            for path, binary in staged.items():
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open('xb') as f:
                    created.append(path)
                    f.write(binary)
        return {'ok': True, 'materials': len(tables['materials']), 'files': len(files)}
    except (ValueError, TypeError, KeyError, OSError, sqlite3.Error, binascii.Error):
        for path in created:
            path.unlink(missing_ok=True)
        raise HTTPException(422, '백업을 검증하지 못했습니다. 기존 기록은 그대로 유지됩니다.')
