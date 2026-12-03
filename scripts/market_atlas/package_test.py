"""A corrupt update must never replace a working public snapshot."""
from pathlib import Path
import ast
import gzip
import hashlib
import json
import struct
import tempfile
import unittest
from package import make_staging_dir, package


class PackagingTests(unittest.TestCase):
    def test_staging_dir_preserves_parent_permissions(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            staged = make_staging_dir(base / 'nested', '.atlas-test-')
            self.assertTrue(staged.is_dir())
            self.assertEqual(staged.parent, base / 'nested')
            self.assertTrue(staged.name.startswith('.atlas-test-'))
        for name in ('package.py', 'export.py'):
            tree = ast.parse((Path(__file__).resolve().parent / name).read_text(encoding='utf-8'))
            calls = [
                n.func.attr if isinstance(n.func, ast.Attribute) else getattr(n.func, 'id', '')
                for n in ast.walk(tree) if isinstance(n, ast.Call)
            ]
            self.assertNotIn('mkdtemp', calls)

    def test_round_trip_and_failed_update_retains_previous_data(self):
        with tempfile.TemporaryDirectory() as directory:
            base=Path(directory)
            source=base/'source';source.mkdir()
            target=base/'public'
            raw=struct.pack('<18f',*range(18))
            (source/'2026-01.bin').write_bytes(raw)
            meta=dict(format=1,fields=list('abcdefghi'),stocks=[{'code':'000001.SZ'}],dates=['2026-01-05','2026-01-06'],
                chunks=[dict(file='2026-01.bin',start=0,count=2,sha256=hashlib.sha256(raw).hexdigest())])
            (source/'manifest.json').write_text(json.dumps(meta),encoding='utf-8')
            result=package(source,target)
            public=(target/'manifest.json').read_bytes()
            self.assertEqual(gzip.decompress((target/result['chunks'][0]['file']).read_bytes()),raw)
            (source/'2026-01.bin').write_bytes(b'corrupt')
            with self.assertRaises(ValueError):package(source,target)
            self.assertEqual((target/'manifest.json').read_bytes(),public)
            meta['chunks'][0]['file']='../outside.bin'
            (source/'manifest.json').write_text(json.dumps(meta),encoding='utf-8')
            with self.assertRaises(ValueError):package(source,target)
            self.assertEqual((target/'manifest.json').read_bytes(),public)


if __name__=='__main__':unittest.main()
