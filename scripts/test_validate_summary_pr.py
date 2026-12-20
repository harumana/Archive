#!/usr/bin/env python3
"""요약 PR 검수 스크립트 테스트.

실행: python3 scripts/test_validate_summary_pr.py
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import validate_summary_pr as v  # noqa: E402

VALID_TEXT = (
    '[한줄 요약]\n'
    '히바치 마나가 새벽 잡담에서 최근 산 그림과 좋아하는 간식을 이야기한 방송이다.\n\n'
    '[상세 내용]\n'
    '• 오프닝부터 커피를 마시며 잡담을 시작했다.\n'
    '• 마지막에는 다음 방송 예고를 남기고 끝냈다.'
)


def record(**overrides):
    doc = {
        'ch': 'mana',
        'date': '2026-12-20',
        'title': '【朝活雑談】ラーメン食べたい【にじさんじ/緋八マナ】',
        'koTitle': '【아침 잡담】라멘 먹고 싶다【니지산지/히바치 마나】',
        'text': VALID_TEXT,
        'updatedAt': '2026-12-20T09:00:00+09:00',
        'source': 'pickle',
    }
    doc.update(overrides)
    return doc


def codes(problems):
    return [code for code, _ in problems]


class FilenameTest(unittest.TestCase):
    def test_valid_id(self):
        self.assertTrue(v.is_valid_video_id('abcDEF_12-3'))
        self.assertFalse(v.is_valid_video_id('abcDEF_12-'))   # 10자
        self.assertFalse(v.is_valid_video_id('abcDEF_12-34'))  # 12자
        self.assertFalse(v.is_valid_video_id('abcDEF_12-3!'))
        self.assertFalse(v.is_valid_video_id(''))

    def test_bad_filename(self):
        raw = json.dumps(record(), ensure_ascii=False).encode('utf-8')
        self.assertIn('bad_filename', codes(v.validate_bytes('data/summaries/short.json', raw)))
        self.assertIn('bad_filename', codes(v.validate_bytes('data/summaries/abcdefghijk.txt', raw)))
        self.assertEqual(v.validate_bytes('data/summaries/abcdefghijk.json', raw), [])

    def test_title_may_contain_japanese(self):
        # title 원제목의 가나·한자·꺾쇠는 예외
        doc = record(title='【朝活】<ラーメン> 雑談', koTitle='한국어 제목')
        raw = json.dumps(doc, ensure_ascii=False).encode('utf-8')
        self.assertEqual(v.validate_bytes('data/summaries/abcdefghijk.json', raw), [])


class JsonTest(unittest.TestCase):
    def test_bad_json(self):
        self.assertIn('bad_json', codes(v.validate_bytes('abcdefghijk.json', b'{not json')))
        self.assertIn('bad_utf8', codes(v.validate_bytes('abcdefghijk.json', b'\xff\xfe{}')))
        self.assertIn('not_object', codes(v.validate_bytes('abcdefghijk.json', b'[]')))

    def test_missing_fields(self):
        for field in v.REQUIRED_FIELDS:
            doc = record()
            del doc[field]
            found = codes(v.validate_record(doc))
            self.assertIn(f'missing:{field}', found, field)

    def test_blank_fields(self):
        for field in v.REQUIRED_FIELDS:
            doc = record()
            doc[field] = '   '
            found = codes(v.validate_record(doc))
            self.assertIn(f'blank:{field}', found, field)

    def test_wrong_types(self):
        doc = record(text=123)
        self.assertIn('type:text', codes(v.validate_record(doc)))
        doc = record(bullets='문자열 하나')
        self.assertIn('type:bullets', codes(v.validate_record(doc)))
        doc = record(quotes=['좋은 말', 3])
        self.assertIn('type:quotes', codes(v.validate_record(doc)))

    def test_file_size_cap(self):
        raw = json.dumps(record(), ensure_ascii=False).encode('utf-8')
        found = codes(v.validate_bytes('abcdefghijk.json', raw, max_file_bytes=10))
        self.assertIn('too_large', found)


class ForbiddenCharTest(unittest.TestCase):
    def assert_forbidden(self, field, value, want_code):
        doc = record(**{field: value})
        found = codes(v.validate_record(doc))
        self.assertIn(f'{want_code}:{field}', found, (field, value))

    def test_hiragana(self):
        self.assert_forbidden('koTitle', '히라가나 ありがとう 제목', 'kana')
        self.assert_forbidden('text', VALID_TEXT + '\nありがとう', 'kana')

    def test_katakana(self):
        self.assert_forbidden('koTitle', '가타카나 ラーメン 제목', 'kana')
        self.assert_forbidden('bullets', ['첫 항목', 'コーヒー를 마셨다'], 'kana')
        # 장음 부호(ー)와 가운뎃점(・)도 가타카나 블록
        self.assert_forbidden('quotes', ['좋아 ー'], 'kana')

    def test_kanji(self):
        self.assert_forbidden('text', VALID_TEXT + '\n漢字', 'kanji')
        self.assert_forbidden('bullets', ['中身를 확인했다'], 'kanji')
        # 확장 A 한자(㐀 등)도 걸러낸다
        self.assert_forbidden('quotes', ['㐀'], 'kanji')

    def test_angle_brackets(self):
        self.assert_forbidden('text', VALID_TEXT + '\n<b>강조</b>', 'angle')
        self.assert_forbidden('koTitle', '제목 > 부제', 'angle')
        self.assert_forbidden('quotes', ['a < b'], 'angle')

    def test_clean_fields_pass(self):
        doc = record(
            bullets=['첫 번째 불릿', '두 번째 불릿'],
            quotes=['이건 한국어 인용이다', '두 번째 인용'],
        )
        self.assertEqual(v.validate_record(doc), [])


class TextLengthTest(unittest.TestCase):
    def test_short_text(self):
        doc = record(text='짧은 요약입니다.')
        self.assertIn('text_short', codes(v.validate_record(doc)))

    def test_min_length_boundary(self):
        doc = record(text='가' * (v.MIN_TEXT_LEN - 1))
        self.assertIn('text_short', codes(v.validate_record(doc)))
        doc = record(text='가' * v.MIN_TEXT_LEN)
        self.assertEqual(v.validate_record(doc), [])
        # 앞뒤 공백은 길이에서 뺀다
        doc = record(text=' ' + '가' * (v.MIN_TEXT_LEN - 1) + ' ')
        self.assertIn('text_short', codes(v.validate_record(doc)))


class ReviewChangesTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        (self.root / 'data' / 'summaries').mkdir(parents=True)

    def tearDown(self):
        self._tmp.cleanup()

    def write_summary(self, vid, doc=None):
        path = self.root / 'data' / 'summaries' / f'{vid}.json'
        path.write_text(json.dumps(doc or record(), ensure_ascii=False), encoding='utf-8')
        return f'data/summaries/{vid}.json'

    def test_valid_add_pass(self):
        f1 = self.write_summary('abcdefghijk')
        f2 = self.write_summary('ZYXWVUTS_12')
        changes = [v.Change('added', f1), v.Change('added', f2)]
        result = v.review_changes(changes, self.root)
        self.assertTrue(result.ok, result.problems)
        self.assertEqual(result.files_checked, 2)
        self.assertIn('검수 통과', v.format_report(result))

    def test_code_change_is_rejected(self):
        self.write_summary('abcdefghijk')
        changes = [
            v.Change('added', 'data/summaries/abcdefghijk.json'),
            v.Change('modified', 'src/app/boot.js'),
        ]
        result = v.review_changes(changes, self.root)
        self.assertFalse(result.ok)
        self.assertTrue(any(p.code == 'disallowed_path' and p.file == 'src/app/boot.js' for p in result.problems))

    def test_workflow_and_script_changes_rejected(self):
        for path in ('.github/workflows/auto-merge-summaries.yml', 'scripts/validate_summary_pr.py',
                     'data/channels/mana.json', 'data/summaries/sub/abcdefghijk.json'):
            result = v.review_changes([v.Change('modified', path)], self.root)
            self.assertFalse(result.ok, path)
            self.assertEqual(result.problems[0].code, 'disallowed_path', path)

    def test_index_json_change_rejected(self):
        result = v.review_changes([v.Change('modified', 'data/summaries/index.json')], self.root)
        self.assertFalse(result.ok)
        self.assertEqual(result.problems[0].code, 'disallowed_path')

    def test_removed_and_renamed_rejected(self):
        f1 = self.write_summary('abcdefghijk')
        result = v.review_changes([v.Change('removed', f1)], self.root)
        self.assertFalse(result.ok)
        self.assertEqual(result.problems[0].code, 'disallowed_status')

        result = v.review_changes([v.Change('renamed', f1, 'data/summaries/zyxwvutsrqp.json')], self.root)
        self.assertFalse(result.ok)
        self.assertEqual(result.problems[0].code, 'disallowed_status')

    def test_modified_existing_summary_rejected(self):
        # 수정(modified)은 기존 요약 덮어쓰기 방지 규칙으로 무조건 차단
        f1 = self.write_summary('abcdefghijk')
        result = v.review_changes([v.Change('modified', f1)], self.root)
        self.assertFalse(result.ok)
        self.assertEqual(result.problems[0].code, 'disallowed_status')
        self.assertIn('신규 추가만', result.problems[0].message)

    def test_file_already_on_main_rejected(self):
        # PR 기준으로는 added 여도 현재 main 에 파일이 있으면 덮어쓰기로 막는다
        f1 = self.write_summary('abcdefghijk')
        main_dir = Path(self._tmp.name) / 'main-tree'
        (main_dir / 'data' / 'summaries').mkdir(parents=True)
        (main_dir / f1).write_text('{}', encoding='utf-8')
        result = v.review_changes([v.Change('added', f1)], self.root, main_dir=main_dir)
        self.assertFalse(result.ok)
        self.assertEqual(result.problems[0].code, 'file_exists')
        self.assertEqual(result.files_checked, 0)

    def test_add_not_on_main_passes_with_main_dir(self):
        f1 = self.write_summary('abcdefghijk')
        main_dir = Path(self._tmp.name) / 'main-tree'
        (main_dir / 'data' / 'summaries').mkdir(parents=True)
        result = v.review_changes([v.Change('added', f1)], self.root, main_dir=main_dir)
        self.assertTrue(result.ok, result.problems)

    def test_bad_video_filename_rejected(self):
        path = self.root / 'data' / 'summaries' / 'badname.json'
        path.write_text(json.dumps(record(), ensure_ascii=False), encoding='utf-8')
        result = v.review_changes([v.Change('added', 'data/summaries/badname.json')], self.root)
        self.assertFalse(result.ok)
        self.assertEqual(result.problems[0].code, 'bad_filename')

    def test_missing_content_rejected(self):
        result = v.review_changes([v.Change('added', 'data/summaries/abcdefghijk.json')], self.root)
        self.assertFalse(result.ok)
        self.assertEqual(result.problems[0].code, 'missing_content')

    def test_content_problem_reported(self):
        f1 = self.write_summary('abcdefghijk', record(text=VALID_TEXT + '\nありがとう'))
        result = v.review_changes([v.Change('added', f1)], self.root)
        self.assertFalse(result.ok)
        self.assertEqual(result.problems[0].code, 'kana:text')

    def test_empty_changes_no_files(self):
        result = v.review_changes([], self.root)
        self.assertFalse(result.ok)
        self.assertEqual(result.problems[0].code, 'no_files')

    def test_manifest_roundtrip(self):
        f1 = self.write_summary('abcdefghijk')
        manifest = self.root / 'files.tsv'
        manifest.write_text(
            f'added\t{f1}\t\nadded\tsrc/app/boot.js\t\n',
            encoding='utf-8',
        )
        changes = v.read_manifest(manifest)
        self.assertEqual(len(changes), 2)
        self.assertEqual(changes[0], v.Change('added', f1, ''))
        result = v.review_changes(changes, self.root)
        self.assertFalse(result.ok)
        self.assertEqual([p.code for p in result.problems], ['disallowed_path'])


class ReportTest(unittest.TestCase):
    def test_report_caps_long_lists(self):
        problems = [v.Problem('data/summaries/abcdefghijk.json', 'kana:text', f'문제 {i}') for i in range(50)]
        report = v.format_report(v.ReviewResult(files_checked=1, problems=problems))
        self.assertIn('…외 20건', report)
        self.assertIn('고칠 곳 50건', report)


if __name__ == '__main__':
    unittest.main(verbosity=2)
