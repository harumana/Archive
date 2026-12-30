#!/usr/bin/env python3
"""fetch_holodex 제목 기반 게스트 후보(3-0) 테스트.

실행: python3 scripts/test_fetch_holodex.py
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import fetch_holodex  # noqa: E402


class TitleNamePidsTest(unittest.TestCase):
    def test_finds_guest_named_only_in_title(self):
        title = '【 ゆのっち寿司 】今宵、創作寿司の夢を見る【 篠宮ゆの / 蝸堂みかる / 夜牛詩乃 / 城瀬いすみ / にじさんじ 】'
        self.assertEqual(fetch_holodex.detect_title_name_pids(title), {'yuno', 'isumi'})

    def test_unit_name_does_not_expand_to_members(self):
        title = '【 まじ毎日スイカゲーム 】8月中にダブルスイカを作りたい男、28日目【 篠宮ゆの / すぷれあ / にじさんじ 】'
        self.assertEqual(fetch_holodex.detect_title_name_pids(title), {'yuno'})

    def test_finds_other_liver_in_collab_title(self):
        title = '【 対談コラボ】さみぃさみぃセケンテイ【にじさんじ／佐伯イッテツ/緋八マナ】'
        self.assertEqual(fetch_holodex.detect_title_name_pids(title), {'mana'})

    def test_empty_title(self):
        self.assertEqual(fetch_holodex.detect_title_name_pids(''), set())


class ChoirCoverExemptTest(unittest.TestCase):
    def test_choir_and_cover_titles_are_exempt(self):
        for title in (
            '【合唱cover】 シルエット 【にじさんじJP+EN28名】',
            '【歌ってみた】ココロオドル/nobodyknows+【叢雲カゲツ/佐伯イッテツ/宇佐美リト/にじさんじ】',
            '✦Bad ∞ End ∞ Night / 歌ってみた【にじさんじ8名cover】',
            'NØVA / Ur Style cover 【NIJISANJI EN】',
            '夢幻 / MY FIRST STORY × HYDE【加賀美ハヤト × 葛葉 Cover】',
            '【Kanaria×葛葉】アイデンティティ【セルフカバー】',
            '合唱曲メドレー / covered by にじさんじ',
            'Chorus cover song 【にじさんじ】',
            '【歌ってみた】予告【甲斐田晴/にじさんじ】',
        ):
            self.assertTrue(fetch_holodex.is_choir_or_cover(title), title)

    def test_game_and_event_collabs_are_not_exempt(self):
        for title in (
            '【マリオカート8DX】みんなで大会【にじさんじ】',
            '【AmongUs】インポスターだらけの10人コラボ',
            '【VCR】大規模サーバー合宿',
            '【大会】にじさんじ最強決定戦',
            '【歌枠】みんなで歌う会',
        ):
            self.assertFalse(fetch_holodex.is_choir_or_cover(title), title)

    def test_reaction_teaser_clip_compilation_are_not_exempt(self):
        for title in (
            '【渡会雲雀×セラフ・ダズルガーデン/リアクション】ありがとう！本家ファン歴10年が「閃光」カバーを初見リアクション【にじさんじ/リアクション動画】',
            '【cover】ティザー公開【にじさんじ】',
            '合唱 cover 予告編',
            '歌ってみた Trailer',
            '歌ってみた 切り抜き まとめ',
            '【歌ってみた】ハイライト集【にじさんじ】',
            '#shorts 团体合唱 cover',
            '【歌ってみた】Clip',
        ):
            self.assertFalse(fetch_holodex.is_choir_or_cover(title), title)


class OwnBroadcastItemTest(unittest.TestCase):
    """self_dt(본인 방송 동시 시점) 판단 — 쇼츠뿐 아니라 클립(切り抜き)도 뺀다 (v2.3.12)."""

    def test_kanai_2024_clip_is_not_own_broadcast(self):
        # 2024-06-14 17:00 카나에 채널의 22:25 切り抜き — 이 클립이 ±2시간 경계에 걸려
        # dtto. 律可杯(j7qv4yS1nr8) 시점을 막고 있었다.
        it = {'id': '4iGs1Gw7jFo', 'date': '2024-06-14', 'time': '17:00',
              'title': 'AIを尋問するゲームでAIを洗脳し始める叶【にじさんじ/叶/切り抜き/ドキドキAI尋問ゲーム】',
              'duration': '22:25', 'isShort': None, 'ytType': None}
        self.assertFalse(fetch_holodex.is_own_broadcast_item(it))

    def test_kanae_2024_gta_highlights_are_not_own_broadcast(self):
        # 2024-06-17 17:00 の 0:38/0:51/0:41 짧은 클립과 13:00 의 1:12:59 切り抜き
        for it in (
            {'title': '【#にじGTA】事故ダウンで号泣してしまう樋口院長', 'duration': '0:38'},
            {'title': '【#にじGTA】神の力によってサルに襲われるレオス', 'duration': '0:51'},
            {'title': '【#にじGTA】 2日目｜にじさんじGTA 叶視点【にじさんじ/叶/切り抜き】', 'duration': '1:12:59'},
        ):
            self.assertFalse(fetch_holodex.is_own_broadcast_item(it), it['title'])

    def test_shorts_are_not_own_broadcast(self):
        self.assertFalse(fetch_holodex.is_own_broadcast_item(
            {'title': '【踊ってみた】', 'duration': '0:16', 'isShort': True, 'ytType': 'short'}))
        self.assertFalse(fetch_holodex.is_own_broadcast_item(
            {'title': '새 쇼츠', 'duration': 30, 'ytType': 'short'}))
        self.assertFalse(fetch_holodex.is_own_broadcast_item(
            {'title': '【#にじGTA】人質の声量がヤバすぎた', 'duration': '0:58'}))

    def test_real_broadcast_is_own_broadcast(self):
        self.assertTrue(fetch_holodex.is_own_broadcast_item(
            {'title': '연말 호바세', 'duration': '2:31:56', 'ytType': 'live'}))
        # Holodex 응답은 duration 이 초(숫자)
        self.assertTrue(fetch_holodex.is_own_broadcast_item(
            {'title': 'スト6 | 律可杯本番', 'duration': 23511, 'type': 'stream'}))
        # 예정 대기실(duration 0)은 방송 시각으로 남긴다
        self.assertTrue(fetch_holodex.is_own_broadcast_item(
            {'title': '예정 방송', 'duration': 0, 'type': 'stream'}))


if __name__ == '__main__':
    unittest.main()
