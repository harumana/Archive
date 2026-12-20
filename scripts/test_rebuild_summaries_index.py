#!/usr/bin/env python3
"""방송 요약 인덱스 재생성 테스트.

실행: python3 scripts/test_rebuild_summaries_index.py
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import rebuild_summaries_index as idx  # noqa: E402


class RebuildIndexTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def touch(self, name):
        (self.dir / name).write_text('{}', encoding='utf-8')

    def test_lists_sorted_video_ids(self):
        self.touch('bbbBBBBBBBB.json')
        self.touch('AAAaa11111_.json')
        self.touch('cccCCCCCCCC.json')
        self.touch('index.json')
        self.touch('notes.txt')
        self.touch('short.json')
        ids, skipped = idx.list_summary_ids(self.dir)
        self.assertEqual(ids, ['AAAaa11111_.json'[:-5], 'bbbBBBBBBBB', 'cccCCCCCCCC'])
        self.assertEqual(skipped, ['short.json'])

    def test_rebuild_writes_compact_sorted_index(self):
        self.touch('bbbBBBBBBBB.json')
        self.touch('AAAaa11111_.json')
        changed = idx.rebuild(self.dir)
        self.assertTrue(changed)
        raw = (self.dir / 'index.json').read_text(encoding='utf-8')
        self.assertEqual(raw, '["AAAaa11111_","bbbBBBBBBBB"]\n')
        self.assertEqual(json.loads(raw), ['AAAaa11111_', 'bbbBBBBBBBB'])

    def test_rebuild_is_idempotent(self):
        self.touch('AAAaa11111_.json')
        self.assertTrue(idx.rebuild(self.dir))
        self.assertFalse(idx.rebuild(self.dir))

    def test_rebuild_tracks_additions(self):
        self.touch('AAAaa11111_.json')
        idx.rebuild(self.dir)
        self.touch('bbbBBBBBBBB.json')
        self.assertTrue(idx.rebuild(self.dir))
        self.assertEqual(json.loads((self.dir / 'index.json').read_text(encoding='utf-8')),
                         ['AAAaa11111_', 'bbbBBBBBBBB'])

    def test_check_does_not_write(self):
        self.touch('AAAaa11111_.json')
        self.assertTrue(idx.rebuild(self.dir, check=True))
        self.assertFalse((self.dir / 'index.json').exists())

    def test_cli_check_exit_codes(self):
        self.touch('AAAaa11111_.json')
        self.assertEqual(idx.main(['--dir', str(self.dir), '--check']), 1)
        self.assertTrue(idx.rebuild(self.dir))
        self.assertEqual(idx.main(['--dir', str(self.dir), '--check']), 0)


if __name__ == '__main__':
    unittest.main(verbosity=2)
