#!/usr/bin/env python3
"""fetch_setlists 쇼츠·클립 판별 테스트 — isShort 우선, 길이(65초 이하) 폴백.

실행: python3 scripts/test_fetch_setlists.py
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import fetch_setlists  # noqa: E402


class IsShortOrClipTest(unittest.TestCase):
    def test_isShort_true_wins_over_long_duration(self):
        # 2:50 쇼츠(#ろふまお) — 길이만 보면 일반 영상으로 오인하던 항목
        self.assertTrue(fetch_setlists.is_short_or_clip(
            {'duration': '2:50', 'isShort': True, 'title': 'POP制作🛍️ROF-MAOがおすすめグッズを紹介！ #ろふまお #ROFMAO'}))

    def test_isShort_true_without_duration(self):
        self.assertTrue(fetch_setlists.is_short_or_clip({'isShort': True}))

    def test_legacy_short_duration_still_works(self):
        self.assertTrue(fetch_setlists.is_short_or_clip({'duration': '0:59', 'title': 'x'}))
        self.assertTrue(fetch_setlists.is_short_or_clip({'duration': '1:05'}))

    def test_normal_video_is_not_short(self):
        self.assertFalse(fetch_setlists.is_short_or_clip({'duration': '12:34', 'title': '歌枠'}))
        self.assertFalse(fetch_setlists.is_short_or_clip({'title': 'no duration'}))

    def test_isShort_must_be_strict_true(self):
        self.assertFalse(fetch_setlists.is_short_or_clip({'isShort': 'true', 'duration': '12:34'}))
        self.assertFalse(fetch_setlists.is_short_or_clip({'isShort': False, 'duration': '12:34'}))

    def test_long_short_duration_is_false_without_field(self):
        # 백필 전에는 65초 초과 쇼츠를 길이로는 알 수 없다 — 필드가 우선이어야 하는 이유
        self.assertFalse(fetch_setlists.is_short_or_clip({'duration': '2:50'}))


class DedupeAndCanonicalTitleTest(unittest.TestCase):
    def test_same_start_spelling_variants_merge_rich_row_wins(self):
        rows = [
            {'title': '丸の内サディスティック', 'orig': '椎名林檎', 'start': 100, 'end': 400,
             'singers': '緋八マナ', 'm': [7]},
            {'title': '丸ノ内サディスティック', 'orig': '椎名林檎', 'start': 100, 'end': None,
             'singers': '', 'm': [7, 8]},
        ]
        out = fetch_setlists.merge_dup_rows(rows)
        self.assertEqual(len(out), 1)
        r = out[0]
        self.assertEqual(r['title'], '丸の内サディスティック')
        self.assertEqual(r['start'], 100)
        self.assertEqual(r['end'], 400)
        self.assertEqual(r['singers'], '緋八マナ')
        self.assertEqual(r['m'], [7, 8])
        self.assertEqual(r['orig'], '椎名林檎')

    def test_near_start_within_2s_voice_mark_variant_merges(self):
        rows = [
            {'title': 'ベテルギウス', 'orig': '優里', 'start': 2524, 'end': 2805,
             'singers': '緋八マナ, 渚トラウト', 'm': [7, 8]},
            {'title': 'ペテルギウス', 'orig': '優里', 'start': 2524, 'end': None,
             'singers': '緋八マナ, 渚トラウト', 'm': [7, 8]},
        ]
        out = fetch_setlists.merge_dup_rows(rows)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]['title'], 'ベテルギウス')
        self.assertEqual(out[0]['end'], 2805)

    def test_near_start_10s_exact_title_merges(self):
        rows = [
            {'title': 'ジャックポッドサッドガール', 'orig': 'syudou', 'start': 663, 'end': 847,
             'm': [11]},
            {'title': 'ジャックポッドサッドガール', 'orig': 'syudou feat. 初音ミク', 'start': 665,
             'end': None, 'm': [11]},
        ]
        out = fetch_setlists.merge_dup_rows(rows)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]['start'], 663)
        self.assertEqual(out[0]['end'], 847)

    def test_same_start_different_songs_not_merged(self):
        rows = [
            {'title': '幽霊東京', 'orig': 'Ayase', 'start': 2179, 'end': 2392, 'm': [1]},
            {'title': '王様だーれだっ', 'orig': 'ASOBI同盟', 'start': 2179, 'end': None, 'm': [1]},
        ]
        out = fetch_setlists.merge_dup_rows(rows)
        self.assertEqual(len(out), 2)

    def test_same_start_similar_kanji_different_songs_not_merged(self):
        rows = [
            {'title': '怪物', 'orig': 'YOASOBI', 'start': 3390, 'end': None, 'm': [20]},
            {'title': '怪獣', 'orig': 'サカナクション', 'start': 3390, 'end': None, 'm': [20]},
        ]
        out = fetch_setlists.merge_dup_rows(rows)
        self.assertEqual(len(out), 2)

    def test_version_variant_not_merged(self):
        rows = [
            {'title': 'すきっ！', 'orig': '超ときめき♡宣伝部', 'start': 6036, 'end': 6356,
             'singers': '早乙女ベリー', 'm': [10]},
            {'title': 'すきっ！〜超ver〜', 'orig': '超ときめき♡宣伝部', 'start': 6036, 'end': None,
             'singers': '早乙女ベリー', 'm': [10]},
        ]
        out = fetch_setlists.merge_dup_rows(rows)
        self.assertEqual(len(out), 2)

    def test_medley_row_not_merged_into_sub_song(self):
        rows = [
            {'title': 'あったかいんだからぁ♪ / Attakaindakaraa → Little Wish 〜lyrical step〜',
             'orig': 'クマムシ / 田村ゆかり', 'start': 7963, 'end': 7997, 'm': [13]},
            {'title': 'Little Wish ~lyrical step~', 'orig': '田村ゆかり', 'start': 7970,
             'end': 7997, 'm': [13]},
        ]
        out = fetch_setlists.merge_dup_rows(rows)
        self.assertEqual(len(out), 2)

    def test_decorated_numbered_title_canonical_display_wins(self):
        rows = [
            {'title': '♡ 1. ぱぺっとかふぇ', 'orig': 'Puppet Cafe', 'start': 277, 'end': 507, 'm': [8]},
            {'title': 'ぱぺっとかふぇ / Puppet Cafe', 'orig': 'Maria Marionette', 'start': 277,
             'end': 505, 'm': [8]},
        ]
        out = fetch_setlists.merge_dup_rows(rows)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]['title'], 'ぱぺっとかふぇ / Puppet Cafe')

    def test_display_title_canonical_and_homonym_safe(self):
        self.assertEqual(fetch_setlists.display_title('God Knows…'), 'God knows...')
        self.assertEqual(fetch_setlists.display_title('Virtual to Live'), 'Virtual to LIVE')
        self.assertEqual(fetch_setlists.display_title('Virtual to LIVE('), 'Virtual to LIVE')
        self.assertEqual(fetch_setlists.display_title('ルカルカ☆ナイトフィーバー'), 'ルカルカ★ナイトフィーバー')
        self.assertEqual(fetch_setlists.display_title('secret base ～君がくれたもの～'),
                         'secret base 〜君がくれたもの〜')
        # 같은 정규화 키라도 다른 곡은 통일하지 않는다
        self.assertEqual(fetch_setlists.display_title('ハイドアンドシーク'), 'ハイドアンドシーク')
        self.assertEqual(fetch_setlists.display_title('ハイド・アンド・シーク'), 'ハイド・アンド・シーク')
        self.assertEqual(fetch_setlists.display_title('クリスマスイブ'), 'クリスマスイブ')
        self.assertEqual(fetch_setlists.display_title('クリスマス・イブ'), 'クリスマス・イブ')
        self.assertEqual(fetch_setlists.display_title('RAIN'), 'RAIN')
        self.assertEqual(fetch_setlists.display_title('Rain'), 'Rain')

    def test_manual_fix_video_is_protected(self):
        self.assertTrue(fetch_setlists.is_manual_fixed('I8WpTr4ic-Q'))
        self.assertFalse(fetch_setlists.is_manual_fixed('other_vid'))
        sl = {'videos': {'I8WpTr4ic-Q': [
            {'title': '怪物', 'orig': 'YOASOBI', 'start': 133, 'end': 339,
             'singers': '伊波ライ, 緋八マナ, 倉持めると, 珠乃井ナナ', 'm': [1, 7, 54, 55]},
        ]}, 'meta': {}}
        fetch_setlists.finalize_data(sl)
        # 수동 교정 영상은 행 수·내용이 그대로 유지된다
        self.assertEqual(len(sl['videos']['I8WpTr4ic-Q']), 1)
        self.assertEqual(sl['videos']['I8WpTr4ic-Q'][0]['singers'],
                         '伊波ライ, 緋八マナ, 倉持めると, 珠乃井ナナ')

    def test_source_priority_mechatu_first_and_gap_fill_only(self):
        self.assertLess(fetch_setlists.source_rank('mechatu-ne-archive'),
                        fetch_setlists.source_rank('2434song.com'))
        self.assertLess(fetch_setlists.source_rank('2434song.com'),
                        fetch_setlists.source_rank('seto.li'))
        primary = [
            {'title': '丸の内サディスティック', 'orig': '椎名林檎', 'start': 100, 'end': None,
             'singers': '緋八マナ', 'm': [7]},
        ]
        secondary = [
            # 같은 곡 — 보조 소스는 빈 필드(end)만 채우고 제목·가수는 덮어쓰지 않는다
            {'title': '丸ノ内サディスティック', 'orig': '椎名林檎', 'start': 101, 'end': 400,
             'singers': '다른사람', 'm': [7]},
            # 기준 소스에 없는 곡 — 보조 소스에서 더한다
            {'title': '鬼ノ宴', 'orig': '友成空', 'start': 900, 'end': 1200,
             'singers': '長尾景', 'm': [25]},
        ]
        out = fetch_setlists.merge_external_source_rows(primary, secondary)
        self.assertEqual(len(out), 2)
        self.assertEqual(out[0]['title'], '丸の内サディスティック')
        self.assertEqual(out[0]['singers'], '緋八マナ')
        self.assertEqual(out[0]['end'], 400)
        self.assertEqual(out[1]['title'], '鬼ノ宴')


if __name__ == '__main__':
    unittest.main()
