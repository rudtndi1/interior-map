"""Opt-in live smoke check of server-managed originals (not client uploads).

Run `python tests/managed_restart_check.py prepare`, restart the app, then run
`python tests/managed_restart_check.py verify`. Uses one example project only.
Existing user records/files are never removed or overwritten.
"""
import hashlib
import json
import struct
import sys
import uuid
import zlib
from pathlib import Path
from urllib.parse import quote, urljoin
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from backend.material_io import UPLOADS, xlsx
from test_workspace import sample_pdf

API = 'http://127.0.0.1:8000/api/'
PROJECT = 'demo-id-1'
MANIFEST = ROOT / 'data' / 'managed_restart_check.json'

def get_json(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = Request(API + path, data=data, headers={'Content-Type': 'application/json'})
    with urlopen(req, timeout=15) as response:
        return json.load(response)

def sample_image():
    def chunk(tag, raw):
        return struct.pack('>I', len(raw)) + tag + raw + struct.pack('>I', zlib.crc32(tag + raw))
    size = 32
    rows = b''.join(b'\x00' + b'\xae\x91\x6e' * size for _ in range(size))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>2I5B', size, size, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))

def prepare():
    if MANIFEST.exists():
        raise SystemExit('이미 준비한 점검 자료가 있습니다. verify로 확인하세요.')
    folder = UPLOADS / ('example-check-' + uuid.uuid4().hex[:12])
    folder.mkdir(parents=True, exist_ok=False)
    records = []
    samples = {
        '예시-원문.pdf': sample_pdf(),
        '예시-색상.png': sample_image(),
        '예시-목록.xlsx': xlsx('검증용 예시', [['구분', '확인 내용'], ['예시', '첨부 보존 확인']], 'check').body,
    }
    for name, binary in samples.items():
        path = folder / name
        with path.open('xb') as f:
            f.write(binary)
        key = path.relative_to(UPLOADS).as_posix()
        row = get_json('material-sources', {'project_id': PROJECT, 'kind': 'managed', 'title': name, 'value': key})
        records.append({'id': row['id'], 'value': key, 'sha256': hashlib.sha256(binary).hexdigest()})
    with MANIFEST.open('x') as f:
        json.dump(records, f)
    verify()

def verify():
    records = json.loads(MANIFEST.read_text())
    rows = {r['id']: r for r in get_json('material-sources?project_id=' + PROJECT)}
    with urlopen('http://127.0.0.1:5173/', timeout=15) as page:
        frontend = page.geturl().rstrip('/') + '/'
    for rec in records:
        row = rows[rec['id']]
        assert row['project_id'] == PROJECT and row['value'] == rec['value'] and row['kind'] == 'managed'
        url = urljoin(frontend, 'uploads/' + quote(row['value']))
        with urlopen(url, timeout=15) as response:
            binary = response.read()
        actual = hashlib.sha256(binary).hexdigest()
        assert actual == rec['sha256'], '다운로드 파일이 원본과 다릅니다.'
        print(Path(row['value']).suffix, 'source', row['id'], 'bytes', len(binary), 'SHA-256 일치', actual)

if __name__ == '__main__':
    if sys.argv[1:] == ['prepare']:
        prepare()
    elif sys.argv[1:] == ['verify']:
        verify()
    else:
        raise SystemExit('prepare 또는 verify를 선택하세요.')
