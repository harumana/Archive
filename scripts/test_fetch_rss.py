#!/usr/bin/env python3
"""fetch_rss 길이 채우기 테스트 — watch lengthSeconds · /shorts/ 판별 · 예정 시각 파싱.

실행: python3 scripts/test_fetch_rss.py
"""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import fetch_rss  # noqa: E402

WATCH_HTML = '<html>{"videoDetails":{"lengthSeconds":"754"}}</html>'
SHORT_HTML = '<html>"lengthSeconds":"31","lengthSeconds":"32"</html>'
WATCH_NO_DUR = '<html><title> - YouTube</title></html>'


class FmtDurationTest(unittest.TestCase):
    def test_formats(self):
        self.assertEqual(fetch_rss.fmt_duration(31), '0:31')
        self.assertEqual(fetch_rss.fmt_duration(65), '1:05')
        self.assertEqual(fetch_rss.fmt_duration(754), '12:34')
        self.assertEqual(fetch_rss.fmt_duration(3600), '1:00:00')
        self.assertEqual(fetch_rss.fmt_duration(0), '')
        self.assertEqual(fetch_rss.fmt_duration(None), '')
        self.assertEqual(fetch_rss.fmt_duration('x'), '')


class ParseWatchMetaTest(unittest.TestCase):
    def test_length_seconds(self):
        nd, nt, dur = fetch_rss.parse_watch_meta(WATCH_HTML)
        self.assertEqual((nd, nt, dur), ('', '', '12:34'))

    def test_scheduled_epoch_kst(self):
        html = '<script>"scheduledStartTime":"1797500400","lengthSeconds":"60"</script>'
        nd, nt, dur = fetch_rss.parse_watch_meta(html)
        self.assertEqual((nd, nt), ('2026-12-17', '18:40'))
        self.assertEqual(dur, '1:00')

    def test_missing(self):
        self.assertEqual(fetch_rss.parse_watch_meta('<html></html>'), ('', '', ''))


class ShortsDurationTest(unittest.TestCase):
    def test_shorts_page_reads_length(self):
        with mock.patch.object(fetch_rss, '_fetch_page', return_value=('https://www.youtube.com/shorts/vid1', SHORT_HTML)):
            self.assertEqual(fetch_rss.fetch_shorts_duration('vid1'), '0:31')

    def test_shorts_without_length_gets_sentinel(self):
        with mock.patch.object(fetch_rss, '_fetch_page', return_value=('https://www.youtube.com/shorts/vid1', '<html></html>')):
            self.assertEqual(fetch_rss.fetch_shorts_duration('vid1'), '0:59')

    def test_redirect_to_watch_is_not_short(self):
        with mock.patch.object(fetch_rss, '_fetch_page', return_value=('https://www.youtube.com/watch?v=vid2', SHORT_HTML)):
            self.assertEqual(fetch_rss.fetch_shorts_duration('vid2'), '')

    def test_error_is_empty(self):
        with mock.patch.object(fetch_rss, '_fetch_page', side_effect=OSError('boom')):
            self.assertEqual(fetch_rss.fetch_shorts_duration('vid3'), '')


class FetchWatchMetaTest(unittest.TestCase):
    def test_watch_length_found_skips_shorts(self):
        with mock.patch.object(fetch_rss, '_fetch_page', return_value=('https://www.youtube.com/watch?v=vid1', WATCH_HTML)) as fp:
            self.assertEqual(fetch_rss.fetch_watch_meta('vid1'), (None, None, '12:34'))
            self.assertEqual(fp.call_count, 1)

    def test_empty_watch_falls_back_to_shorts(self):
        def fake(url, timeout=8):
            if '/shorts/' in url:
                return ('https://www.youtube.com/shorts/Ni52US1n96o', SHORT_HTML)
            return ('https://www.youtube.com/watch?v=Ni52US1n96o', WATCH_NO_DUR)
        with mock.patch.object(fetch_rss, '_fetch_page', side_effect=fake):
            self.assertEqual(fetch_rss.fetch_watch_meta('Ni52US1n96o'), (None, None, '0:31'))

    def test_watch_error_falls_back_to_shorts(self):
        def fake(url, timeout=8):
            if '/shorts/' in url:
                return ('https://www.youtube.com/shorts/x', SHORT_HTML)
            raise OSError('timeout')
        with mock.patch.object(fetch_rss, '_fetch_page', side_effect=fake):
            self.assertEqual(fetch_rss.fetch_watch_meta('x'), (None, None, '0:31'))


if __name__ == '__main__':
    unittest.main()
