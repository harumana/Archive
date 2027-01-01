#!/usr/bin/env python3
"""fetch_setlists 쇼츠·클립 판별 테스트 — isShort 우선, 길이(65초 이하) 폴백.

실행: python3 scripts/test_fetch_setlists.py
"""
import sys
import unittest
from datetime import datetime, timedelta, timezone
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
        self.assertTrue(fetch_setlists.is_manual_fixed('EdmDEnkkJRQ'))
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



class ChapterNoiseAndMergeGuardTest(unittest.TestCase):
    """토크 챕터 제거·겹침/역전 가드 — 1j-Kh4XsdpE·교차 병합 사고 재발 방지."""

    def test_nested_talk_chapters_dropped_real_songs_kept(self):
        rows = [
            {'title': '晩餐歌 / Bansanka', 'orig': 'tuki.', 'start': 118, 'end': 604, 'm': [1]},
            {'title': 'メンバー紹介', 'orig': '', 'start': 378, 'end': 510, 'm': [1]},
            {'title': 'この中で初めましての人は?', 'orig': '', 'start': 1519, 'end': 1592, 'm': [1]},
            {'title': 'ボクノート / Boku Note', 'orig': 'スキマスイッチ', 'start': 1137, 'end': 1889, 'm': [1]},
            {'title': 'Cパート', 'orig': '', 'start': 2127, 'end': None, 'm': [1]},
        ]
        out = fetch_setlists.guard_rows(rows, video_duration=2216)
        self.assertEqual([r['title'] for r in out], ['晩餐歌 / Bansanka', 'ボクノート / Boku Note'])

    def test_orig_empty_chapter_noise_patterns_dropped(self):
        rows = [
            {'title': '花に亡霊', 'orig': 'ヨルシカ', 'start': 600, 'end': 900, 'm': [1]},
            {'title': 'リハの話', 'orig': '', 'start': 950, 'end': 1000, 'm': [1]},
            {'title': 'RhyZyGyのピアノとヴァイオリン', 'orig': '', 'start': 1100, 'end': 1200, 'm': [1]},
            {'title': 'ドラムに変更', 'orig': '', 'start': 1250, 'end': 1300, 'm': [1]},
            {'title': '歌唱終了', 'orig': '', 'start': 1400, 'end': 1450, 'm': [1]},
        ]
        out = fetch_setlists.guard_rows(rows)
        self.assertEqual([r['title'] for r in out], ['花に亡霊'])

    def test_real_song_with_orig_is_never_dropped_as_noise(self):
        # '愛の挨拶'(Salut d'amour)·'季節と私の話' 같은 진짜 곡은 orig 가 비어 있어도 보존
        rows = [
            {'title': '愛の挨拶 Salut d\'amour', 'orig': '', 'start': 0, 'end': 156, 'm': [30]},
            {'title': '季節と私の話', 'orig': 'めいちゃん', 'start': 2830, 'end': 3076, 'm': [8]},
        ]
        out = fetch_setlists.guard_rows(rows)
        self.assertEqual(len(out), 2)

    def test_end_le_start_and_overlap_guard(self):
        rows = [
            {'title': 'A', 'orig': 'x', 'start': 100, 'end': 90, 'm': [1]},
            {'title': 'B', 'orig': 'y', 'start': 200, 'end': 500, 'm': [1]},
            {'title': 'C', 'orig': 'z', 'start': 300, 'end': 400, 'm': [1]},
        ]
        out = fetch_setlists.guard_rows(rows)
        self.assertIsNone(out[0]['end'])          # end <= start → 비움
        self.assertEqual(out[1]['end'], 300)      # 다음 곡 start 로 겹침 정리
        self.assertEqual(out[2]['end'], 400)

    def test_same_start_duplicate_without_end_dropped(self):
        rows = [
            {'title': '王様だーれだっ', 'orig': 'ASOBI同盟', 'start': 1859, 'end': 2066, 'm': [1]},
            {'title': '幽霊東京', 'orig': 'Ayase', 'start': 2186, 'end': 2392, 'm': [1]},
            {'title': '幽霊東京', 'orig': 'Ayase', 'start': 2186, 'end': None, 'm': [1]},
        ]
        out = fetch_setlists.guard_rows(rows)
        self.assertEqual(len(out), 2)
        self.assertEqual([r['start'] for r in out], [1859, 2186])
        self.assertEqual(out[1]['end'], 2392)

    def test_start_past_duration_dropped(self):
        rows = [
            {'title': 'BLOODY STREAM', 'orig': 'Coda', 'start': 5287, 'end': None, 'm': [18]},
            {'title': 'CITRUS', 'orig': 'Da-iCE', 'start': 5897, 'end': None, 'm': [18]},
        ]
        out = fetch_setlists.guard_rows(rows, video_duration=5636)
        self.assertEqual([r['title'] for r in out], ['BLOODY STREAM'])

    def test_track_prefix_strip_and_numeric_song_name_kept(self):
        self.assertEqual(fetch_setlists.strip_track_prefix('44. 気まぐれロマンティック'), '気まぐれロマンティック')
        self.assertEqual(fetch_setlists.strip_track_prefix('1.想像フォレスト/じん'), '想像フォレスト/じん')
        self.assertEqual(fetch_setlists.strip_track_prefix('8.32'), '8.32')
        self.assertEqual(fetch_setlists.strip_track_prefix('366日'), '366日')

    def test_combine_sources_guards_overlap_and_chapters(self):
        sources = [
            ('holodex', [
                {'title': '晩餐歌', 'orig': 'tuki.', 'start': 118, 'end': 604},
                {'title': '花に亡霊', 'orig': 'ヨルシカ', 'start': 603, 'end': 1137},
            ]),
            ('comment', [
                {'title': 'メンバー紹介', 'orig': '', 'start': 378, 'end': None},
                {'title': '花に亡霊', 'orig': 'ヨルシカ', 'start': 605, 'end': None},
            ]),
        ]
        out = fetch_setlists.combine_sources(sources, [1], '', set(), ['a'], {})
        self.assertEqual([r['title'] for r in out], ['晩餐歌', '花に亡霊'])


class KaidaMusicSourceTest(unittest.TestCase):
    """kaida-music(かいだのおんがくしつ) 교차검증 병합 — 누락 곡 추가·빈 end 보완만."""

    def _sl(self):
        return {
            'members': ['緋八マナ', '甲斐田晴'],
            'videos': {
                'AAAAAAAAAAA': [
                    {'title': 'Mela!', 'orig': '緑黄色社会', 'start': 550, 'end': None,
                     'singers': '甲斐田晴', 'm': [1]},
                    {'title': 'Pretender', 'orig': 'Official髭男dism', 'start': 1119, 'end': 1618,
                     'singers': '甲斐田晴', 'm': [1]},
                ],
            },
            'meta': {'AAAAAAAAAAA': {'d': '2026-12-12', 't': 'test'}},
        }

    def test_priority_and_sync_interval(self):
        self.assertEqual(fetch_setlists.source_rank('kaida-music'),
                         fetch_setlists.source_rank('かいだのおんがくしつ'))
        self.assertLess(fetch_setlists.source_rank('kaida-music'), fetch_setlists.source_rank('holodex'))
        self.assertTrue(fetch_setlists.kaida_sync_due({}))
        sl = {'kaidaSyncedAt': '2026-12-27T00:00:00+09:00'}
        from datetime import datetime, timezone, timedelta
        kst = timezone(timedelta(hours=9))
        self.assertFalse(fetch_setlists.kaida_sync_due(sl, datetime(2026, 12, 27, 6, 0, tzinfo=kst)))
        self.assertTrue(fetch_setlists.kaida_sync_due(sl, datetime(2026, 12, 27, 13, 0, tzinfo=kst)))

    def test_merge_adds_missing_and_fills_empty_end_only(self):
        sl = self._sl()
        data = {'tracks': [
            {'videoId': 'AAAAAAAAAAA', 'title': 'Mela!', 'artist': '緑黄色社会',
             'startSeconds': 552, 'endSeconds': 846, 'isValidTrack': True},
            {'videoId': 'AAAAAAAAAAA', 'title': 'ぼくのヒーロー', 'artist': '甲斐田晴',
             'startSeconds': 1621, 'endSeconds': 1885, 'isValidTrack': True},
            {'videoId': 'AAAAAAAAAAA', 'title': 'Pretender', 'artist': 'Official髭男dism',
             'startSeconds': 1119, 'endSeconds': 1428, 'isValidTrack': True},
        ], 'videos': {}}
        added, filled, skipped, touched = fetch_setlists.merge_kaida_source(sl, data)
        self.assertEqual(added, 1)
        self.assertEqual(filled, 1)
        rows = sl['videos']['AAAAAAAAAAA']
        self.assertEqual([r['title'] for r in rows], ['Mela!', 'Pretender', 'ぼくのヒーロー'])
        self.assertEqual(rows[0]['end'], 846)          # 빈 end 보완
        self.assertEqual(rows[1]['end'], 1618)         # 기존 end 는 덮어쓰지 않는다
        self.assertEqual(rows[2]['orig'], '甲斐田晴')

    def test_merge_skips_far_start_and_tiny_fragment(self):
        sl = self._sl()
        data = {'tracks': [
            # 같은 제목인데 시작이 500초 어긋남 — 교차 병합 의심, 추가하지 않음
            {'videoId': 'AAAAAAAAAAA', 'title': 'Mela!', 'artist': '緑黄色社会',
             'startSeconds': 1050, 'endSeconds': 1200, 'isValidTrack': True},
            # 15초 미만 조각은 버린다
            {'videoId': 'AAAAAAAAAAA', 'title': 'ひとりごつ', 'artist': 'ハチワレ',
             'startSeconds': 205, 'endSeconds': 216, 'isValidTrack': True},
        ], 'videos': {}}
        added, filled, skipped, touched = fetch_setlists.merge_kaida_source(sl, data)
        self.assertEqual(added, 0)
        self.assertEqual(skipped, 1)
        self.assertEqual(len(sl['videos']['AAAAAAAAAAA']), 2)

    def test_merge_keeps_existing_on_ambiguous_duplicate_title(self):
        sl = self._sl()
        data = {'tracks': [
            {'videoId': 'AAAAAAAAAAA', 'title': 'Mela!', 'artist': '緑黄色社会',
             'startSeconds': 552, 'endSeconds': 846, 'isValidTrack': True},
            {'videoId': 'AAAAAAAAAAA', 'title': 'Mela!', 'artist': '緑黄色社会',
             'startSeconds': 900, 'endSeconds': 1000, 'isValidTrack': True},
        ], 'videos': {}}
        added, filled, skipped, touched = fetch_setlists.merge_kaida_source(sl, data)
        self.assertEqual(added, 0)
        self.assertIsNone(sl['videos']['AAAAAAAAAAA'][0]['end'])   # 모호한 중복이면 보완 안 함


    def test_merge_matches_title_with_artist_slash_suffix(self):
        sl = self._sl()
        sl['videos']['AAAAAAAAAAA'][0]['title'] = 'Mela! / 緑黄色社会'
        data = {'tracks': [
            {'videoId': 'AAAAAAAAAAA', 'title': 'Mela!', 'artist': '緑黄色社会',
             'startSeconds': 550, 'endSeconds': 846, 'isValidTrack': True},
        ], 'videos': {}}
        added, filled, skipped, touched = fetch_setlists.merge_kaida_source(sl, data)
        self.assertEqual(added, 0)
        self.assertEqual(filled, 1)
        self.assertEqual(len(sl['videos']['AAAAAAAAAAA']), 2)


class Song2434SourceTest(unittest.TestCase):
    """2434song.com 표 파싱·안전 병합 — start 만 제공, 기존 제목·orig·end 불변."""

    HTML = '''<table>
    <thead><tr><th>配信枠</th><th>歌唱曲／アーティスト</th><th>コラボライバー</th><th>備考</th></tr></thead>
    <tbody>
    <tr><td rowspan="4"><a href="https://www.youtube.com/live/AAAAAAAAAAA"><img src="a.jpg"></a><br>2026.01.02</td>
        <td><strong><a href="https://www.youtube.com/live/AAAAAAAAAAA?si=x&amp;t=120">晩餐歌</a></strong><br>　／tuki.</td><td></td><td></td></tr>
    <tr><td><a href="https://www.youtube.com/live/AAAAAAAAAAA?si=y&amp;t=400"><strong>新曲</strong></a><br>　／시나리오</td><td></td><td></td></tr>
    <tr><td>リンクのない曲<br>　／誰か</td><td></td><td></td></tr>
    <tr><td><a href="https://www.youtube.com/live/AAAAAAAAAAA?si=z&amp;t=660"></a><a href="https://www.youtube.com/live/AAAAAAAAAAA?si=w&amp;t=700"><strong>Arc goes on</strong></a><br>　／にじさんじ</td><td></td><td></td></tr>
    <tr><td><img src="b.jpg"><br>2026.01.03</td><td><a href="https://www.youtube.com/live/BBBBBBBBBBB?t=95"><strong>WanteD! WanteD!</strong></a><br>　／Mrs. GREEN APPLE</td><td></td><td></td></tr>
    </tbody></table>'''

    def test_parse_table_rowspan_start_only_and_missing_t_skipped(self):
        parsed = fetch_setlists.parse_song2434_html(self.HTML)
        self.assertEqual(set(parsed), {'AAAAAAAAAAA', 'BBBBBBBBBBB'})
        a = parsed['AAAAAAAAAAA']
        self.assertEqual(a['d'], '2026-01-02')
        self.assertEqual([(r['title'], r['orig'], r['start']) for r in a['rows']],
                         [('晩餐歌', 'tuki.', 120),
                          ('新曲', '시나리오', 400),
                          ('Arc goes on', 'にじさんじ', 700)])
        # 配信枠 칸에 링크가 없으면 곡 링크의 영상 ID 를 쓰고 날짜만 표에서 읽는다
        b = parsed['BBBBBBBBBBB']
        self.assertEqual(b['d'], '2026-01-03')
        self.assertEqual(b['rows'],
                         [{'title': 'WanteD! WanteD!', 'orig': 'Mrs. GREEN APPLE', 'start': 95}])
        # start 는 있지만 end 는 제공하지 않는다
        self.assertEqual([r for r in a['rows'] if 'end' in r], [])

    def _sl(self):
        return {
            'members': ['緋八マナ', '甲斐田晴'],
            'videos': {
                'AAAAAAAAAAA': [
                    {'title': '晩餐歌 / Bansanka', 'orig': 'tuki.', 'start': 118, 'end': 604,
                     'm': [1], 'singers': '甲斐田晴'},
                    {'title': '別の曲', 'orig': '가수', 'start': 1000, 'end': 1200, 'm': [1]},
                ],
                'CCCCCCCCCCC': [
                    {'title': '既存曲', 'orig': '작곡', 'start': 200, 'end': 500, 'm': [1]},
                ],
                'I8WpTr4ic-Q': [
                    {'title': '怪物', 'orig': 'YOASOBI', 'start': 133, 'end': 339, 'm': [1]},
                ],
            },
            'meta': {},
        }

    def test_merge_adds_missing_and_never_overwrites_existing(self):
        sl = self._sl()
        parsed = {
            'AAAAAAAAAAA': {'d': '2026-01-02', 'rows': [
                {'title': '晩餐歌', 'orig': '다른작곡', 'start': 120},      # ±15초 중복 — 제목·orig·end 불변
                {'title': '新曲', 'orig': '시나리오', 'start': 700},      # 없는 곡 — 추가
                {'title': '晩餐歌', 'orig': 'tuki.', 'start': 200},       # 같은 제목인데 80초 어긋남 — 스킵
                {'title': '挿入曲', 'orig': '누군가', 'start': 500},      # 기존 곡(118~604) 구간 안 — 스킵
            ]},
            'BBBBBBBBBBB': {'d': '2026-01-03', 'rows': [
                {'title': 'WanteD! WanteD!', 'orig': 'Mrs. GREEN APPLE', 'start': 95},
            ]},
            'CCCCCCCCCCC': {'d': '2026-01-04', 'rows': [
                {'title': 'ぶつかる曲', 'orig': 'x', 'start': 210},       # 다른 제목이 15초 이내 — 스킵
                {'title': 'メンバー紹介', 'orig': '', 'start': 900},      # 토크 챕터 잡음 — 스킵
                {'title': '続きの曲', 'orig': 'y', 'start': 1200},        # 추가
            ]},
            'I8WpTr4ic-Q': {'d': '2026-03-19', 'rows': [
                {'title': '新しい曲', 'orig': 'z', 'start': 1000},        # 수동 교정 영상 — 건드리지 않음
            ]},
        }
        vmeta = {'BBBBBBBBBBB': {'t': '유튜브 제목', 'd': '2026-01-03'}}
        added_v, added_s, filled, skipped, touched = fetch_setlists.merge_song2434_source(
            sl, '緋八マナ', parsed, vmeta)

        self.assertEqual(added_v, 1)
        self.assertEqual(added_s, 3)          # 新曲 + 続きの曲 + WanteD! WanteD!
        self.assertEqual(filled, 0)
        self.assertEqual(skipped, 5)          # far + nested + near(다른 제목) + noise + manual
        rows = sl['videos']['AAAAAAAAAAA']
        self.assertEqual([r['title'] for r in rows], ['晩餐歌 / Bansanka', '新曲', '別の曲'])
        self.assertEqual(rows[0]['orig'], 'tuki.')
        self.assertEqual(rows[0]['end'], 604)
        self.assertEqual(rows[0]['start'], 118)
        self.assertEqual(rows[1], {'start': 700, 'end': None, 'orig': '시나리오',
                                   'title': '新曲', 'm': [0]})
        self.assertEqual([r['title'] for r in sl['videos']['CCCCCCCCCCC']], ['既存曲', '続きの曲'])
        self.assertEqual(sl['videos']['CCCCCCCCCCC'][0]['end'], 500)
        self.assertEqual(sl['videos']['BBBBBBBBBBB'][0]['m'], [0])
        self.assertEqual(sl['meta']['BBBBBBBBBBB'], {'d': '2026-01-03', 't': '유튜브 제목'})
        # 수동 교정 영상은 그대로
        self.assertEqual([r['title'] for r in sl['videos']['I8WpTr4ic-Q']], ['怪物'])
        self.assertIn('BBBBBBBBBBB', touched)

        # 다시 돌려도 중복이 생기지 않는다
        again = fetch_setlists.merge_song2434_source(sl, '緋八マナ', parsed, vmeta)
        self.assertEqual(again[:2], (0, 0))

    def test_empty_orig_or_m_is_filled_only_when_blank(self):
        sl = {
            'members': ['緋八マナ', '甲斐田晴'],
            'videos': {'AAAAAAAAAAA': [
                {'title': '晩餐歌', 'orig': '', 'start': 120, 'end': 350, 'm': []},
                {'title': '新曲', 'orig': '원래', 'start': 400, 'end': 500, 'm': [1]},
            ]},
            'meta': {},
        }
        parsed = {'AAAAAAAAAAA': {'d': '2026-01-02', 'rows': [
            {'title': '晩餐歌', 'orig': 'tuki.', 'start': 118},
            {'title': '新曲', 'orig': '다른작곡', 'start': 402},
        ]}}
        av, asg, filled, skipped, touched = fetch_setlists.merge_song2434_source(
            sl, '緋八マナ', parsed)
        self.assertEqual((av, asg), (0, 0))
        self.assertEqual(filled, 1)
        rows = sl['videos']['AAAAAAAAAAA']
        self.assertEqual(rows[0]['orig'], 'tuki.')
        self.assertEqual(rows[0]['m'], [0])
        self.assertEqual(rows[0]['end'], 350)
        self.assertEqual(rows[1]['orig'], '원래')      # 기존 orig 는 덮어쓰지 않는다

    def test_manual_fixed_edm_video_is_not_re_polluted_by_2434song(self):
        sl = {'members': ['緋八マナ', '皇れお'], 'videos': {'EdmDEnkkJRQ': [
            {'title': 'AIZO', 'orig': 'King Gnu', 'start': 0, 'end': None,
             'singers': '星導ショウ, 宇佐美リト', 'm': [0, 4]},
        ]}, 'meta': {}}
        parsed = {'EdmDEnkkJRQ': {'d': '2026-07-26', 'rows': [
            {'title': 'HOT LIMIT', 'orig': 'T.M.Revolution', 'start': 119},
            {'title': '怪獣の花唄', 'orig': 'Vaundy', 'start': 503},
        ]}}
        av, asg, filled, skipped, touched = fetch_setlists.merge_song2434_source(
            sl, '皇れお', parsed)
        self.assertEqual((av, asg, filled, touched), (0, 0, 0, []))
        self.assertEqual(skipped, 2)
        self.assertEqual([r['title'] for r in sl['videos']['EdmDEnkkJRQ']], ['AIZO'])

    def test_sync_due_throttle_sources_and_all_or_partial_fetch(self):
        self.assertEqual(set(fetch_setlists.SONG2434_SOURCES),
                         {'hibachi', 'sumeragi', 'hanakagouta', 'shirose'})
        self.assertEqual(fetch_setlists.SONG2434_SOURCES['hibachi']['url'],
                         'https://2434song.com/uta/hibachiuta/')
        self.assertEqual(fetch_setlists.SONG2434_SOURCES['sumeragi']['url'],
                         'https://2434song.com/uta/sumeragiuta/')
        self.assertEqual(fetch_setlists.SONG2434_SOURCES['hanakagouta']['url'],
                         'https://2434song.com/uta/hanakagouta/')
        self.assertEqual(fetch_setlists.SONG2434_SOURCES['shirose']['url'],
                         'https://2434song.com/uta/shiroseuta/')
        self.assertTrue(fetch_setlists.song2434_sync_due({}))
        sl = {'song2434SyncedAt': '2026-12-27T00:00:00+09:00'}
        kst = timezone(timedelta(hours=9))
        self.assertFalse(fetch_setlists.song2434_sync_due(sl, datetime(2026, 12, 27, 6, 0, tzinfo=kst)))
        self.assertTrue(fetch_setlists.song2434_sync_due(sl, datetime(2026, 12, 27, 12, 0, tzinfo=kst)))
        # 한 페이지라도 실패하면 ok_all=False — main() 이 동기화 시각을 남기지 않는다
        def partial(url):
            return self.HTML if 'hibachiuta' in url else None
        ok, av, asg, filled, skipped, touched = fetch_setlists.sync_song2434(
            {'members': ['緋八マナ', '甲斐田晴'], 'videos': {}, 'meta': {}}, {}, partial)
        self.assertFalse(ok)
        self.assertEqual((av, asg), (2, 4))
        ok2, *_ = fetch_setlists.sync_song2434(
            {'members': ['緋八マナ', '甲斐田晴'], 'videos': {}, 'meta': {}}, {},
            lambda url: self.HTML)
        self.assertTrue(ok2)


if __name__ == '__main__':
    unittest.main()
