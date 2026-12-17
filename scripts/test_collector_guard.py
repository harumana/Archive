#!/usr/bin/env python3
"""수집기 가드 테스트 — 정상 통과 / 빈 데이터·급감·스키마 위반 차단.

실행: python3 scripts/test_collector_guard.py
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import collector_guard as guard  # noqa: E402


def item(n, title='방송', date='2026-12-17'):
    return {'id': f'vid{n:08d}', 'title': f'{title} {n}', 'date': date}


def items(n, **kw):
    return [item(i, **kw) for i in range(n)]


class SchemaTest(unittest.TestCase):
    def test_valid_items_pass(self):
        self.assertEqual(guard.item_problems(items(3)), [])

    def test_not_a_list(self):
        self.assertTrue(guard.item_problems(None))
        self.assertTrue(guard.item_problems({'id': 'x'}))

    def test_missing_fields(self):
        for field in ('id', 'title', 'date'):
            bad = items(2)
            del bad[1][field]
            problems = guard.item_problems(bad)
            self.assertTrue(problems, field)
            self.assertIn(field, problems[0])

    def test_blank_field_counts_as_missing(self):
        bad = items(2)
        bad[0]['title'] = '   '
        self.assertTrue(guard.item_problems(bad))

    def test_date_format(self):
        self.assertTrue(guard.item_problems(items(1, date='12/17')))
        self.assertTrue(guard.item_problems(items(1, date='2026-12-17T21:00:00+09:00')))

    def test_non_dict_item(self):
        self.assertTrue(guard.item_problems([item(0), 'nope']))


class ShrinkTest(unittest.TestCase):
    def test_no_baseline(self):
        # 기존 4건 이하는 급감 판정 대상이 아니다
        self.assertIsNone(guard.shrink_reason(items(4), items(0)))
        self.assertIsNone(guard.shrink_reason(None, items(0)))

    def test_growth_and_small_drop_pass(self):
        self.assertIsNone(guard.shrink_reason(items(100), items(100)))
        self.assertIsNone(guard.shrink_reason(items(100), items(150)))
        self.assertIsNone(guard.shrink_reason(items(100), items(50)))

    def test_zero_blocks(self):
        self.assertIsNotNone(guard.shrink_reason(items(50), items(0)))

    def test_over_half_drop_blocks(self):
        self.assertIsNotNone(guard.shrink_reason(items(100), items(49)))
        self.assertIn('51%', guard.shrink_reason(items(100), items(49)))


class CheckWriteTest(unittest.TestCase):
    def test_normal_pass(self):
        self.assertEqual(guard.check_write(items(100), items(120)), [])

    def test_empty_blocks(self):
        reasons = guard.check_write(items(50), [])
        self.assertTrue(any('빈 결과' in r for r in reasons))
        self.assertTrue(any('0건' in r for r in reasons))

    def test_empty_allowed_when_asked(self):
        self.assertEqual(guard.check_write(items(50), [], allow_empty=True, allow_shrink=True), [])

    def test_shrink_allowance(self):
        self.assertEqual(guard.check_write(items(100), items(10), allow_shrink=True, allow_empty=True), [])

    def test_schema_blocks_even_with_shrink_allowed(self):
        bad = items(100)
        del bad[0]['date']
        self.assertTrue(guard.check_write(items(100), bad, allow_shrink=True, allow_empty=True))


class SaveGuardedTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / 'channels' / 'mana.json'

    def tearDown(self):
        self.tmp.cleanup()

    def write_initial(self, n):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps({'id': 'mana', 'items': items(n)}, ensure_ascii=False),
                             encoding='utf-8')

    def doc(self, n):
        return {'id': 'mana', 'items': items(n)}

    def test_writes_normal_result(self):
        self.write_initial(100)
        self.assertTrue(guard.save_guarded(self.path, self.doc(101), channel_id='mana'))
        on_disk = json.loads(self.path.read_text(encoding='utf-8'))
        self.assertEqual(len(on_disk['items']), 101)

    def test_keeps_file_on_empty_result(self):
        self.write_initial(100)
        self.assertFalse(guard.save_guarded(self.path, self.doc(0), channel_id='mana'))
        on_disk = json.loads(self.path.read_text(encoding='utf-8'))
        self.assertEqual(len(on_disk['items']), 100)   # 원본 그대로

    def test_keeps_file_on_sudden_drop(self):
        self.write_initial(100)
        self.assertFalse(guard.save_guarded(self.path, self.doc(12), channel_id='mana'))
        on_disk = json.loads(self.path.read_text(encoding='utf-8'))
        self.assertEqual(len(on_disk['items']), 100)

    def test_keeps_file_on_schema_violation(self):
        self.write_initial(100)
        bad = self.doc(100)
        bad['items'][3]['title'] = ''
        self.assertFalse(guard.save_guarded(self.path, bad, channel_id='mana'))
        on_disk = json.loads(self.path.read_text(encoding='utf-8'))
        self.assertTrue(all(it['title'] for it in on_disk['items']))

    def test_new_file_may_start_empty_or_small(self):
        self.assertTrue(guard.save_guarded(self.path, self.doc(2), channel_id='newbie'))
        self.assertTrue(self.path.exists())

    def test_force_allows_rebuild(self):
        self.write_initial(100)
        self.assertTrue(guard.save_guarded(self.path, self.doc(12), channel_id='mana',
                                           allow_shrink=True, allow_empty=True))
        self.assertEqual(len(json.loads(self.path.read_text(encoding='utf-8'))['items']), 12)

    def test_custom_writer_used(self):
        self.write_initial(100)
        seen = []
        guard.save_guarded(self.path, self.doc(100), channel_id='mana',
                           write=lambda p, o: seen.append((p, len(o['items']))))
        self.assertEqual(seen, [(self.path, 100)])

    def test_corrupt_existing_file_is_replaced(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text('{not json', encoding='utf-8')
        self.assertTrue(guard.save_guarded(self.path, self.doc(3), channel_id='mana'))
        self.assertEqual(len(json.loads(self.path.read_text(encoding='utf-8'))['items']), 3)


if __name__ == '__main__':
    unittest.main(verbosity=2)
