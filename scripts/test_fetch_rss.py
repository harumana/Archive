#!/usr/bin/env python3
"""fetch_rss 길이 채우기 테스트 — watch lengthSeconds · /shorts/ 판별 · isShort 기록 · 예정 시각 파싱.

실행: python3 scripts/test_fetch_rss.py
"""
import json
import sys
import tempfile
import unittest
from datetime import timedelta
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

    def test_ended_broadcast_start_timestamp(self):
        html = ('<script>{"liveBroadcastDetails":{"isLiveNow":false,'
                '"startTimestamp":"2026-12-24T22:10:12+00:00",'
                '"endTimestamp":"2026-12-24T23:52:42+00:00"},"lengthSeconds":"6157"}</script>')
        nd, nt, dur = fetch_rss.parse_watch_meta(html)
        self.assertEqual((nd, nt), ('2026-12-25', '07:10'))
        self.assertEqual(dur, '1:42:37')

    def test_escaped_start_timestamp(self):
        html = ('<script>var x = "{\\"liveBroadcastDetails\\":{\\"isLiveNow\\":false,'
                '\\"startTimestamp\\":\\"2026-12-23T14:04:31+00:00\\"}}";</script>')
        nd, nt, dur = fetch_rss.parse_watch_meta(html)
        self.assertEqual((nd, nt), ('2026-12-23', '23:04'))

    def test_meta_start_date(self):
        html = '<meta itemprop="startDate" content="2026-12-24T22:10:12+00:00">'
        self.assertEqual(fetch_rss.parse_watch_meta(html)[:2], ('2026-12-25', '07:10'))

    def test_publish_and_upload_date_are_not_start_time(self):
        # 생방 다시보기의 uploadDate 는 끝나고 올라온 시각, 일반 영상은 방송이 아니다 → time 을 비운다
        html = ('<script>{"publishDate":"2026-12-24T15:57:44-08:00",'
                '"uploadDate":"2026-12-24T15:57:44-08:00","lengthSeconds":"173"}</script>')
        nd, nt, dur = fetch_rss.parse_watch_meta(html)
        self.assertEqual((nd, nt, dur), ('', '', '2:53'))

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


class ShortsMetaTest(unittest.TestCase):
    def test_shorts_page_is_short_with_length(self):
        with mock.patch.object(fetch_rss, '_fetch_page', return_value=('https://www.youtube.com/shorts/vid1', SHORT_HTML)):
            self.assertEqual(fetch_rss.fetch_shorts_meta('vid1'), (True, '0:31'))

    def test_shorts_without_length_is_short_with_sentinel(self):
        with mock.patch.object(fetch_rss, '_fetch_page', return_value=('https://www.youtube.com/shorts/vid1', '<html></html>')):
            self.assertEqual(fetch_rss.fetch_shorts_meta('vid1'), (True, '0:59'))

    def test_redirect_to_watch_is_not_short(self):
        with mock.patch.object(fetch_rss, '_fetch_page', return_value=('https://www.youtube.com/watch?v=vid2', SHORT_HTML)):
            self.assertEqual(fetch_rss.fetch_shorts_meta('vid2'), (False, ''))

    def test_error_is_not_short(self):
        with mock.patch.object(fetch_rss, '_fetch_page', side_effect=OSError('boom')):
            self.assertEqual(fetch_rss.fetch_shorts_meta('vid3'), (False, ''))


class FetchWatchMetaExTest(unittest.TestCase):
    def test_watch_length_found_is_not_short(self):
        with mock.patch.object(fetch_rss, '_fetch_page', return_value=('https://www.youtube.com/watch?v=vid1', WATCH_HTML)) as fp:
            self.assertEqual(fetch_rss.fetch_watch_meta_ex('vid1'), (None, None, '12:34', False))
            self.assertEqual(fp.call_count, 1)

    def test_empty_watch_falls_back_to_short(self):
        def fake(url, timeout=8):
            if '/shorts/' in url:
                return ('https://www.youtube.com/shorts/Ni52US1n96o', SHORT_HTML)
            return ('https://www.youtube.com/watch?v=Ni52US1n96o', WATCH_NO_DUR)
        with mock.patch.object(fetch_rss, '_fetch_page', side_effect=fake):
            self.assertEqual(fetch_rss.fetch_watch_meta_ex('Ni52US1n96o'), (None, None, '0:31', True))

    def test_watch_error_falls_back_to_short(self):
        def fake(url, timeout=8):
            if '/shorts/' in url:
                return ('https://www.youtube.com/shorts/x', SHORT_HTML)
            raise OSError('timeout')
        with mock.patch.object(fetch_rss, '_fetch_page', side_effect=fake):
            self.assertEqual(fetch_rss.fetch_watch_meta_ex('x'), (None, None, '0:31', True))

    def test_normal_video_without_duration_is_not_short(self):
        def fake(url, timeout=8):
            if '/shorts/' in url:
                return ('https://www.youtube.com/watch?v=liv1', '<html></html>')
            return ('https://www.youtube.com/watch?v=liv1', WATCH_NO_DUR)
        with mock.patch.object(fetch_rss, '_fetch_page', side_effect=fake):
            self.assertEqual(fetch_rss.fetch_watch_meta_ex('liv1'), (None, None, '', False))


FEED_XML = '''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>shortvid01</yt:videoId><title>쇼츠 2:50 테스트</title><published>2026-12-21T01:00:00+00:00</published></entry>
  <entry><yt:videoId>shortfall1</yt:videoId><title>쇼츠 길이 없음</title><published>2026-12-21T00:30:00+00:00</published></entry>
  <entry><yt:videoId>normalvid1</yt:videoId><title>일반 방송</title><published>2026-12-20T12:00:00+00:00</published></entry>
  <entry><yt:videoId>oldshort01</yt:videoId><title>기존 쇼츠</title><published>2026-12-21T00:00:00+00:00</published></entry>
</feed>'''
EMPTY_FEED = b'<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"></feed>'


class IsShortFieldTest(unittest.TestCase):
    """쇼츠로 판별된 항목에만 `isShort: True` 를 기록하고 일반 영상에는 키를 넣지 않는다."""

    def test_main_writes_isShort_only_for_shorts(self):
        today = fetch_rss.now_kst().strftime('%Y-%m-%d')
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            (data / 'channels').mkdir(parents=True)
            (data / 'channels.json').write_text(json.dumps({
                'updated': '2026-12-21T00:00:00+09:00',
                'channels': [{'id': 'mana', 'name': '마나', 'ytChannelId': 'UCmana'}],
            }, ensure_ascii=False), encoding='utf-8')
            (data / 'channels' / 'mana.json').write_text(json.dumps({
                'id': 'mana',
                'items': [{'id': 'oldshort01', 'ch': 'mana', 'date': today, 'time': '', 'pub': '',
                           'title': '기존 쇼츠', 'duration': '', 'status': 'raw', 'src': 'rss'}],
            }, ensure_ascii=False), encoding='utf-8')

            def fake_meta(vid):
                return {
                    'shortvid01': (None, None, '2:50', True),   # 65초 초과 실길이여도 isShort
                    'shortfall1': (None, None, '0:59', True),   # 길이 못 읽음 → 0:59 폴백
                    'normalvid1': (None, None, '12:34', False),
                    'oldshort01': (None, None, '0:31', True),
                }[vid]

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=FEED_XML.encode('utf-8')), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_meta_ex', side_effect=fake_meta), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            by_id = {it['id']: it for it in doc['items']}
            self.assertIs(by_id['shortvid01'].get('isShort'), True)
            self.assertEqual(by_id['shortvid01']['duration'], '2:50')
            self.assertIs(by_id['shortfall1'].get('isShort'), True)
            self.assertEqual(by_id['shortfall1']['duration'], '0:59')
            self.assertIs(by_id['oldshort01'].get('isShort'), True)
            self.assertEqual(by_id['oldshort01']['duration'], '0:31')
            self.assertNotIn('isShort', by_id['normalvid1'])
            self.assertEqual(by_id['normalvid1']['duration'], '12:34')


class DurationRefillWindowTest(unittest.TestCase):
    """공개 예정 대기소에서 duration 이 빈칸으로 잡힌 항목은 날짜가 지나도 최근 14일 안이면
    다음 RSS 실행 때 watch 페이지를 다시 읽어 duration·date·time 을 채운다.
    14일이 지난 항목은 매번 다시 긁지 않는다."""

    def test_refills_within_14_days_only(self):
        now = fetch_rss.now_kst()
        d3 = (now - timedelta(days=3)).strftime('%Y-%m-%d')
        d20 = (now - timedelta(days=20)).strftime('%Y-%m-%d')
        feed = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>recentvid1</yt:videoId><title>지난 대기소</title><published>2026-12-21T01:00:00+00:00</published></entry>
  <entry><yt:videoId>stalevid01</yt:videoId><title>오래된 대기소</title><published>2026-12-01T01:00:00+00:00</published></entry>
</feed>''').encode('utf-8')
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            (data / 'channels').mkdir(parents=True)
            (data / 'channels.json').write_text(json.dumps({
                'updated': '2026-12-21T00:00:00+09:00',
                'channels': [{'id': 'mana', 'name': '마나', 'ytChannelId': 'UCmana'}],
            }, ensure_ascii=False), encoding='utf-8')
            (data / 'channels' / 'mana.json').write_text(json.dumps({
                'id': 'mana',
                'items': [
                    {'id': 'recentvid1', 'ch': 'mana', 'date': d3, 'time': '19:00', 'pub': '',
                     'title': '지난 대기소', 'duration': '', 'status': 'raw', 'src': 'rss'},
                    {'id': 'stalevid01', 'ch': 'mana', 'date': d20, 'time': '19:00', 'pub': '',
                     'title': '오래된 대기소', 'duration': '', 'status': 'raw', 'src': 'rss'},
                ],
            }, ensure_ascii=False), encoding='utf-8')

            def fake_meta(vid):
                return {
                    'recentvid1': (d3, '20:05', '1:23:45', False),
                    'stalevid01': (d20, '20:05', '0:30:00', False),
                }[vid]

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_meta_ex', side_effect=fake_meta), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            by_id = {it['id']: it for it in doc['items']}
            self.assertEqual(by_id['recentvid1']['duration'], '1:23:45')
            self.assertEqual(by_id['recentvid1']['time'], '20:05')
            self.assertEqual(by_id['stalevid01']['duration'], '')
            self.assertEqual(by_id['stalevid01']['time'], '19:00')

    def test_refills_empty_time_when_duration_present(self):
        """duration 은 있지만 time 만 빈칸인 최근 항목(생방 다시보기 시작 시각 누락)도 다시 읽어 채운다.
        단 pub 이 하루 넘은 항목은 매 실행마다 다시 긁지 않는다."""
        now = fetch_rss.now_kst()
        d2 = (now - timedelta(days=2)).strftime('%Y-%m-%d')
        recent_pub = (now - timedelta(hours=3)).replace(microsecond=0).isoformat()
        old_pub = (now - timedelta(days=3)).replace(microsecond=0).isoformat()
        feed = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>notimevid1</yt:videoId><title>시각 누락 생방</title><published>2026-12-21T01:00:00+00:00</published></entry>
  <entry><yt:videoId>oldnovid01</yt:videoId><title>오래된 일반 영상</title><published>2026-12-01T01:00:00+00:00</published></entry>
</feed>''').encode('utf-8')
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            (data / 'channels').mkdir(parents=True)
            (data / 'channels.json').write_text(json.dumps({
                'updated': '2026-12-21T00:00:00+09:00',
                'channels': [{'id': 'mana', 'name': '마나', 'ytChannelId': 'UCmana'}],
            }, ensure_ascii=False), encoding='utf-8')
            (data / 'channels' / 'mana.json').write_text(json.dumps({
                'id': 'mana',
                'items': [
                    {'id': 'notimevid1', 'ch': 'mana', 'date': d2, 'time': '', 'pub': recent_pub,
                     'title': '시각 누락 생방', 'duration': '1:42:36', 'status': 'raw', 'src': 'rss'},
                    {'id': 'oldnovid01', 'ch': 'mana', 'date': d2, 'time': '', 'pub': old_pub,
                     'title': '오래된 일반 영상', 'duration': '2:53', 'status': 'raw', 'src': 'rss'},
                ],
            }, ensure_ascii=False), encoding='utf-8')

            calls = []

            def fake_meta(vid):
                calls.append(vid)
                return {'notimevid1': (d2, '07:10', '1:42:36', False),
                        'oldnovid01': (d2, '20:00', '2:53', False)}[vid]

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_meta_ex', side_effect=fake_meta), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            by_id = {it['id']: it for it in doc['items']}
            self.assertEqual(by_id['notimevid1']['time'], '07:10')
            self.assertEqual(by_id['notimevid1']['duration'], '1:42:36')
            self.assertEqual(calls, ['notimevid1'])
            self.assertEqual(by_id['oldnovid01']['time'], '')


class EmptyLiveWaitingRoomTest(unittest.TestCase):
    """시작된 적 없는 빈 예약 라이브 대기실 — '…のライブ配信' + duration 빈칸 + 2일 이상 지남 — 을
    거르고 저장된 것도 정리한다."""

    def setUp(self):
        self.now = fetch_rss.datetime(2026, 12, 27, 14, 0, tzinfo=fetch_rss.KST)

    def test_detects_stale_waiting_room(self):
        for item in [
            {'date': '2026-12-24', 'pub': '2026-12-24T12:28:23+09:00', 'title': 'Speciale【にじさんじ】 のライブ配信', 'duration': ''},
            {'date': '2025-04-04', 'time': '17:25', 'title': '七次元生徒会 のライブ配信', 'duration': ''},
            {'date': '2026-10-18', 'title': 'RhyZyGy のライブ配信', 'duration': '', 'isShort': False},
        ]:
            self.assertTrue(fetch_rss.is_empty_live_waiting_room(item, self.now), item['title'])

    def test_keeps_recent_or_unusual_items(self):
        cases = [
            # 오늘(또는 어제) 만든 대기소 — 아직 방송 전일 수 있다
            {'date': '2026-12-26', 'title': 'SKI:PHIX のライブ配信', 'duration': ''},
            {'date': '2026-12-27', 'title': 'SKI:PHIX のライブ配信', 'duration': ''},
            # 예정 시각이 미래인 대기소
            {'date': '2026-12-31', 'title': 'Speciale のライブ配信', 'duration': ''},
            # 길이가 채워진 생방·다시보기 (제목만 기본값이던 방송)
            {'date': '2026-12-24', 'title': 'Speciale のライブ配信', 'duration': '1:02:00'},
            # 쇼츠
            {'date': '2026-12-24', 'title': 'Speciale のライブ配信', 'duration': '', 'isShort': True},
            # 제목이 기본 'のライブ配信' 이 아닌 일반 영상·생방
            {'date': '2026-12-24', 'title': '【朝活雑談】ライブ配信', 'duration': ''},
            {'date': '2026-12-24', 'title': '【3D】クリスマスパーティー', 'duration': ''},
            # 날짜를 읽을 수 없으면 건드리지 않는다
            {'date': '', 'title': 'RhyZyGy のライブ配信', 'duration': ''},
            {'date': 'not-a-date', 'title': 'RhyZyGy のライブ配信', 'duration': ''},
        ]
        for item in cases:
            self.assertFalse(fetch_rss.is_empty_live_waiting_room(item, self.now), item)

    def test_uses_pub_when_date_missing(self):
        item = {'pub': '2026-12-20T21:00:00+09:00', 'title': 'SKI:PHIX のライブ配信', 'duration': ''}
        self.assertTrue(fetch_rss.is_empty_live_waiting_room(item, self.now))

    def test_main_prunes_stored_and_skips_new_stale_waiting_room(self):
        d3 = (self.now - timedelta(days=3)).strftime('%Y-%m-%d')
        yesterday = (self.now - timedelta(days=1)).strftime('%Y-%m-%d')
        feed = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>oldwait001</yt:videoId><title>Speciale のライブ配信</title><published>2026-12-24T03:28:23+00:00</published></entry>
  <entry><yt:videoId>newwait001</yt:videoId><title>SKI:PHIX のライブ配信</title><published>2026-12-26T03:00:00+00:00</published></entry>
  <entry><yt:videoId>normalvid9</yt:videoId><title>일반 방송</title><published>2026-12-25T03:00:00+00:00</published></entry>
</feed>''').encode('utf-8')
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            (data / 'channels').mkdir(parents=True)
            (data / 'channels.json').write_text(json.dumps({
                'updated': '2026-12-21T00:00:00+09:00',
                'channels': [{'id': 'mana', 'name': '마나', 'ytChannelId': 'UCmana'}],
            }, ensure_ascii=False), encoding='utf-8')
            (data / 'channels' / 'mana.json').write_text(json.dumps({
                'id': 'mana',
                'items': [
                    {'id': 'oldwait001', 'ch': 'mana', 'date': d3, 'time': '', 'pub': '2026-12-24T12:28:23+09:00',
                     'title': 'Speciale のライブ配信', 'duration': '', 'status': 'raw', 'src': 'rss'},
                    {'id': 'keepwait01', 'ch': 'mana', 'date': yesterday, 'time': '', 'pub': '',
                     'title': 'RhyZyGy のライブ配信', 'duration': '', 'status': 'raw', 'src': 'rss'},
                    {'id': 'todaylive1', 'ch': 'mana', 'date': d3, 'time': '20:00', 'pub': '',
                     'title': '오늘 생방', 'duration': '', 'status': 'raw', 'src': 'rss'},
                ],
            }, ensure_ascii=False), encoding='utf-8')

            def fake_meta(vid):
                return {'oldwait001': (None, None, '', False),
                        'newwait001': (None, None, '', False),
                        'normalvid9': (None, None, '12:34', False)}[vid]

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'now_kst', return_value=self.now), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_meta_ex', side_effect=fake_meta), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            by_id = {it['id']: it for it in doc['items']}
            # 저장돼 있던 오래된 빈 대기실은 빠지고, 피드에 다시 보여도 들어오지 않는다
            self.assertNotIn('oldwait001', by_id)
            # 어제 만든 대기실·오늘 생방·일반 영상은 유지
            self.assertIn('keepwait01', by_id)
            self.assertIn('todaylive1', by_id)
            self.assertEqual(by_id['normalvid9']['duration'], '12:34')
            # 피드의 새 대기실은 게시일이 12-26 로 지난 1일 → 아직 유지
            self.assertIn('newwait001', by_id)

            manifest = json.loads((data / 'manifest.json').read_text(encoding='utf-8'))
            self.assertEqual(manifest['total'], len(doc['items']))
            self.assertEqual(manifest['channels']['mana']['count'], len(doc['items']))

    def test_main_prunes_even_without_other_changes(self):
        """새 영상이 없어도 저장된 빈 대기실만 보이면 정리하고 파일을 다시 쓴다."""
        old = (self.now - timedelta(days=30)).strftime('%Y-%m-%d')
        feed = EMPTY_FEED
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            (data / 'channels').mkdir(parents=True)
            (data / 'channels.json').write_text(json.dumps({
                'updated': '2026-12-21T00:00:00+09:00',
                'channels': [{'id': 'mana', 'name': '마나', 'ytChannelId': 'UCmana'}],
            }, ensure_ascii=False), encoding='utf-8')
            (data / 'channels' / 'mana.json').write_text(json.dumps({
                'id': 'mana',
                'items': [
                    {'id': 'stay000001', 'ch': 'mana', 'date': old, 'time': '', 'pub': '',
                     'title': '일반 방송', 'duration': '1:00', 'status': 'raw', 'src': 'rss'},
                    {'id': 'empty000001', 'ch': 'mana', 'date': old, 'time': '17:25', 'pub': '',
                     'title': '七次元生徒会 のライブ配信', 'duration': '', 'status': 'done'},
                ],
            }, ensure_ascii=False), encoding='utf-8')

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'now_kst', return_value=self.now), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            self.assertEqual([it['id'] for it in doc['items']], ['stay000001'])


if __name__ == '__main__':
    unittest.main()
