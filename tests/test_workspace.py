import json
import tempfile
import unittest
import zipfile
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from fastapi import HTTPException
from backend import materials as m, material_io as io, backup, ai_draft as ai


def sample_pdf():
    """Small original PDF with a Unicode map for offline Korean text extraction tests."""
    text = '거실 바닥재 규격 미확인'
    cp = sorted(set(ord(ch) for ch in text))
    cmap = ('/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n'
            '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n'
            '/CMapName /TestUnicode def /CMapType 2 def\n1 begincodespacerange\n'
            '<0000> <FFFF>\nendcodespacerange\n' + str(len(cp)) + ' beginbfchar\n' +
            '\n'.join(f'<{c:04X}> <{c:04X}>' for c in cp) + '\nendbfchar\nendcmap\nend\nend').encode()
    stream = f'BT /F1 16 Tf 30 750 Td <{text.encode("utf-16be").hex()}> Tj ET'.encode()
    def obj_stream(data):
        return f'<< /Length {len(data)} >>\nstream\n'.encode() + data + b'\nendstream'
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
               b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>',
               b'<< /Type /Font /Subtype /Type0 /BaseFont /HYGoThic-Medium /Encoding /UniKS-UTF16-H /DescendantFonts [5 0 R] /ToUnicode 7 0 R >>',
               b'<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HYGoThic-Medium /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 2 >> /DW 1000 /FontDescriptor 8 0 R >>',
               obj_stream(stream), obj_stream(cmap),
               b'<< /Type /FontDescriptor /FontName /HYGoThic-Medium /Flags 4 /FontBBox [-6 -145 1003 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 80 >>']
    result = b'%PDF-1.4\n'; offsets = [0]
    for n, ob in enumerate(objects, 1):
        offsets.append(len(result)); result += str(n).encode() + b' 0 obj\n' + ob + b'\nendobj\n'
    offset = len(result)
    return result + f'xref\n0 {len(offsets)}\n0000000000 65535 f \n'.encode() + b''.join(
        f'{x:010} 00000 n \n'.encode() for x in offsets[1:]) + f'trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n{offset}\n%%EOF'.encode()


class ArchiveFlow(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        patches = [patch.object(m, 'DB_PATH', str(root / 'test.db')),
                   patch.object(io, 'UPLOADS', root), patch.object(backup, 'UPLOADS', root)]
        for p in patches:
            p.start(); self.addCleanup(p.stop)
        self.addCleanup(self.temp.cleanup)
        m.init_materials()
        self.pid = 'test-real-project'
        self.record = m.MaterialInput(unit_type='84A', room='거실', item='바닥재', source='점검용 원문')

    def test_pdf_review_approval_export_backup(self):
        (io.UPLOADS / 'test.pdf').write_bytes(sample_pdf())
        source = m.add_source(m.SourceInput(project_id=self.pid, title='점검용 원문', kind='managed', value='test.pdf'))
        extracted = m.extract_source(source['id'])
        self.assertEqual(extracted['count'], 1)
        self.assertEqual(m.materials(self.pid), [])
        candidate = m.reviews('pending')[0]
        self.assertEqual(candidate['page'], 1)
        self.assertIn('바닥재', candidate['raw_line'])
        record = m.approve_review(candidate['id'], self.record)
        self.assertEqual(m.reviews('pending'), [])
        self.assertEqual(len(m.materials(self.pid)), 1)
        with self.assertRaises(HTTPException):
            m.approve_review(candidate['id'], self.record)
        m.update_material(record['id'], self.record.model_copy(update={'spec': '확인한 규격'}))
        m.set_grade(self.pid, m.GradeInput(grade='중가'))
        m.add_to_basket(record['id'])
        self.assertIn(record['id'], m.basket())
        export = m.ExportInput(ids=[record['id']], project_names={self.pid: '분리 점검용 단지'})
        data = m.export_materials(export)
        with zipfile.ZipFile(BytesIO(data.body)) as archive:
            self.assertIn('확인한 규격', archive.read('xl/worksheets/sheet1.xml').decode())
        m.save_draft(m.DraftInput(recommendation_ids=[record['id']], title='검토용 초안'))
        self.assertTrue(zipfile.is_zipfile(BytesIO(m.export_draft(export).body)))
        snapshot = json.loads(backup.backup().body)
        self.assertIn('test.pdf', snapshot['files'])
        result = backup.restore(backup.Restore(archive=snapshot, confirmed=True))
        self.assertTrue(result['ok'])
        self.assertEqual(m.grades()[self.pid], '중가')
        self.assertEqual(m.materials(self.pid)[0]['spec'], '확인한 규격')
        snapshot['tables']['materials'][0]['unexpected'] = True
        with self.assertRaises(HTTPException):
            backup.restore(backup.Restore(archive=snapshot, confirmed=True))
        self.assertEqual(len(m.materials(self.pid)), 1)

    def test_manual_and_sensitive_data_boundaries(self):
        record = m.create_material(self.record.model_copy(update={'brand':'private contact','product':'private cost'}), self.pid)
        f = ai.preview(ai.PreviewRequest(candidate_ids=[record['id'], -1]))
        self.assertEqual(f['count'], 1)
        self.assertNotIn('private', json.dumps(f))
        with self.assertRaises(HTTPException):
            ai.generate(ai.GenerateRequest(candidate_ids=[record['id']], confirmed=False))
        with self.assertRaises(HTTPException):
            m.save_draft(m.DraftInput(recommendation_ids=[-1]))
        source = m.add_source(m.SourceInput(project_id=self.pid, title='등록 원문', kind='text', value='주방 상판 미확인'))
        m.extract_source(source['id']); candidate = m.reviews('pending')[0]
        m.exclude_review(candidate['id'])
        self.assertEqual(len(m.materials(self.pid)), 1)
        with self.assertRaises(HTTPException):
            m.create_material(self.record.model_copy(update={'verified_date':'2026-99-30'}), self.pid)

if __name__ == '__main__':
    unittest.main()
