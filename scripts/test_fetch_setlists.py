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


if __name__ == '__main__':
    unittest.main()
