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


if __name__ == '__main__':
    unittest.main()
