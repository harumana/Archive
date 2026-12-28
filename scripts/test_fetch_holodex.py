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


if __name__ == '__main__':
    unittest.main()
