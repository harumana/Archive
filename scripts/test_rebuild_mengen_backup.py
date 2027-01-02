#!/usr/bin/env python3
"""멘겐 백업 목록 재생성 테스트.

실행: python3 scripts/test_rebuild_mengen_backup.py
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import rebuild_mengen_backup as mb  # noqa: E402


class RebuildMengenBackupTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.data = Path(self._tmp.name)
        (self.data / 'summaries').mkdir()
        (self.data / 'channels').mkdir()

    def tearDown(self):
        self._tmp.cleanup()

    def summary(self, vid, doc):
        (self.data / 'summaries' / f'{vid}.json').write_text(
            json.dumps(doc, ensure_ascii=False), encoding='utf-8')

    def channel(self, cid, items):
        (self.data / 'channels' / f'{cid}.json').write_text(
            json.dumps({'id': cid, 'items': items}, ensure_ascii=False), encoding='utf-8')

    def test_replay_url_of_accepts_both_headings(self):
        self.assertEqual(mb.replay_url_of('[멘겐 재생] https://www.dailymotion.com/video/x\n본문'),
                         'https://www.dailymotion.com/video/x')
        self.assertEqual(mb.replay_url_of('\n\n[다시 보기] https://drive.google.com/file/d/abc\n본문'),
                         'https://drive.google.com/file/d/abc')

    def test_replay_url_of_rejects_plain_or_insecure(self):
        self.assertEqual(mb.replay_url_of('요약 본문만 있음'), '')
        self.assertEqual(mb.replay_url_of('[멘겐 재생] http://example.com/x'), '')
        self.assertEqual(mb.replay_url_of('본문 첫 줄\n[멘겐 재생] https://example.com/x'), '')

    def test_only_replay_summaries_included_newest_first(self):
        self.channel('reo', [
            {'id': 'AAAAAAAAAA1', 'ch': 'reo', 'date': '2026-12-25', 'time': '21:03', 'duration': '1:18:47'},
            {'id': 'AAAAAAAAAA2', 'ch': 'reo', 'date': '2026-11-30', 'time': '23:33', 'duration': '1:12:22'},
        ])
        self.summary('AAAAAAAAAA1', {'ch': 'reo', 'date': '2026-12-25', 'koTitle': '[멘겐] 노래',
                                     'updatedAt': '2026-12-29T10:00:00+09:00',
                                     'text': '[멘겐 재생] https://www.dailymotion.com/video/a\n[한줄 요약] x'})
        self.summary('AAAAAAAAAA2', {'ch': 'reo', 'date': '2026-11-30', 'koTitle': '[멘겐] 잡담',
                                     'text': '요약만 있음'})
        doc = mb.build_doc(self.data)
        self.assertEqual([r['id'] for r in doc['items']], ['AAAAAAAAAA1'])
        row = doc['items'][0]
        self.assertEqual(row['title'], '[멘겐] 노래')
        self.assertEqual(row['date'], '2026-12-25')
        self.assertEqual(row['time'], '21:03')
        self.assertEqual(row['duration'], '1:18:47')
        self.assertEqual(row['url'], 'https://www.dailymotion.com/video/a')
        self.assertEqual(row['updatedAt'], '2026-12-29T10:00:00+09:00')

    def test_order_prefers_item_time_and_falls_back_to_summary_date(self):
        self.channel('taiga', [{'id': 'BBBBBBBBBB1', 'ch': 'taiga', 'date': '2026-12-01'}])
        self.summary('BBBBBBBBBB1', {'ch': 'taiga', 'date': '2026-11-30', 'title': '일본어 제목',
                                     'text': '[다시 보기] https://drive.google.com/x\n본문'})
        self.summary('BBBBBBBBBB2', {'ch': 'taiga', 'date': '2026-12-02', 'koTitle': '제목2',
                                     'text': '[멘겐 재생] https://www.dailymotion.com/video/b\n본문'})
        doc = mb.build_doc(self.data)
        self.assertEqual([r['id'] for r in doc['items']], ['BBBBBBBBBB2', 'BBBBBBBBBB1'])
        self.assertEqual(doc['items'][1]['date'], '2026-12-01')
        self.assertEqual(doc['items'][1]['title'], '일본어 제목')
        self.assertEqual(doc['items'][1]['updatedAt'], '')

    def test_rebuild_is_idempotent_and_deterministic(self):
        self.summary('CCCCCCCCCC1', {'ch': 'haru', 'date': '2026-12-28', 'koTitle': 'a',
                                     'text': '[멘겐 재생] https://www.dailymotion.com/video/c\n본문'})
        self.assertTrue(mb.rebuild(self.data))
        first = (self.data / mb.OUT_NAME).read_text(encoding='utf-8')
        self.assertFalse(mb.rebuild(self.data))
        self.assertEqual((self.data / mb.OUT_NAME).read_text(encoding='utf-8'), first)
        self.assertEqual(json.loads(first)['items'][0]['id'], 'CCCCCCCCCC1')

    def test_check_does_not_write(self):
        self.summary('DDDDDDDDDD1', {'ch': 'mana', 'date': '2026-10-31', 'koTitle': 'b',
                                     'text': '[멘겐 재생] https://www.dailymotion.com/video/d\n본문'})
        self.assertEqual(mb.main(['--data-dir', str(self.data), '--check']), 1)
        self.assertFalse((self.data / mb.OUT_NAME).exists())
        mb.rebuild(self.data)
        self.assertEqual(mb.main(['--data-dir', str(self.data), '--check']), 0)


if __name__ == '__main__':
    unittest.main(verbosity=2)
