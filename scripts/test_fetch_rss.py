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
                    'shortvid01': (None, None, '2:50', True, None),   # 65초 초과 실길이여도 isShort
                    'shortfall1': (None, None, '0:59', True, None),   # 길이 못 읽음 → 0:59 폴백
                    'normalvid1': (None, None, '12:34', False, None),
                    'oldshort01': (None, None, '0:31', True, None),
                }[vid]

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=FEED_XML.encode('utf-8')), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=fake_meta), \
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
                    'recentvid1': (d3, '20:05', '1:23:45', False, None),
                    'stalevid01': (d20, '20:05', '0:30:00', False, None),
                }[vid]

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=fake_meta), \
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
                return {'notimevid1': (d2, '07:10', '1:42:36', False, None),
                        'oldnovid01': (d2, '20:00', '2:53', False, None)}[vid]

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=fake_meta), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            by_id = {it['id']: it for it in doc['items']}
            self.assertEqual(by_id['notimevid1']['time'], '07:10')
            self.assertEqual(by_id['notimevid1']['duration'], '1:42:36')
            self.assertEqual(calls, ['notimevid1'])
            self.assertEqual(by_id['oldnovid01']['time'], '')


class ParseWatchRoomTest(unittest.TestCase):
    """ytInitialPlayerResponse 로 빈 예약 라이브 대기실 상태를 읽는다.

    실제 watch 페이지 구조(2026-12-27 확인):
    · 방치된 빈 대기실 — LIVE_STREAM_OFFLINE, offlineSlate 에 scheduledStartTime 없음,
      liveBroadcastDetails 에 startTimestamp 없음, lengthSeconds 0
    · 정상 예정 대기실 — LIVE_STREAM_OFFLINE, offlineSlate.scheduledStartTime 있음,
      liveBroadcastDetails.startTimestamp 있음, lengthSeconds 0
    """

    ABANDONED_HTML = (
        '<html><script>var ytInitialPlayerResponse = {"playabilityStatus":{"status":"LIVE_STREAM_OFFLINE",'
        '"reason":"잠시 후 실시간 이벤트가 시작됩니다.","liveStreamability":{"liveStreamabilityRenderer":'
        '{"videoId":"n0wrF4Qybr0","offlineSlate":{"liveStreamOfflineSlateRenderer":{"mainText":'
        '{"runs":[{"text":"실시간 스트리밍: 오프라인 상태"}]}}}}}},"videoDetails":{"videoId":"n0wrF4Qybr0",'
        '"lengthSeconds":"0","isLiveContent":true},"microformat":{"playerMicroformatRenderer":'
        '{"liveBroadcastDetails":{"isLiveNow":false}}}};</script></html>'
    )
    SCHEDULED_HTML = (
        '<html><script>var ytInitialPlayerResponse = {"playabilityStatus":{"status":"LIVE_STREAM_OFFLINE",'
        '"liveStreamability":{"liveStreamabilityRenderer":{"videoId":"HBLuL8XS-8U","offlineSlate":'
        '{"liveStreamOfflineSlateRenderer":{"scheduledStartTime":"1798714800","mainText":'
        '{"runs":[{"text":"실시간 스트리밍 시작"}]}}}}}},"videoDetails":{"lengthSeconds":"0",'
        '"isLiveContent":true},"microformat":{"playerMicroformatRenderer":{"liveBroadcastDetails":'
        '{"isLiveNow":false,"startTimestamp":"2026-12-31T11:00:00+00:00"}}}};</script></html>'
    )
    LIVE_HTML = (
        '<html><script>var ytInitialPlayerResponse = {"playabilityStatus":{"status":"OK"},'
        '"videoDetails":{"lengthSeconds":"0","isLiveContent":true},"microformat":{"playerMicroformatRenderer":'
        '{"liveBroadcastDetails":{"isLiveNow":true,"startTimestamp":"2026-12-27T05:00:00+00:00"}}}};</script></html>'
    )

    def test_abandoned_waiting_room_has_no_scheduled_time(self):
        room = fetch_rss.parse_watch_room(self.ABANDONED_HTML)
        self.assertEqual(room['status'], 'LIVE_STREAM_OFFLINE')
        self.assertEqual(room['length_seconds'], 0)
        self.assertIsNone(room['scheduled_start'])
        self.assertIsNone(room['start_timestamp'])
        self.assertFalse(room['is_live_now'])

    def test_scheduled_waiting_room_has_scheduled_time(self):
        room = fetch_rss.parse_watch_room(self.SCHEDULED_HTML)
        self.assertEqual(room['status'], 'LIVE_STREAM_OFFLINE')
        self.assertEqual(room['scheduled_start'], 1798714800)   # 2026-12-31 20:00 KST
        self.assertEqual(room['start_timestamp'], 1798714800)
        self.assertEqual(room['length_seconds'], 0)

    def test_live_video_is_ok(self):
        room = fetch_rss.parse_watch_room(self.LIVE_HTML)
        self.assertEqual(room['status'], 'OK')
        self.assertTrue(room['is_live_now'])

    def test_missing_player_response_is_none(self):
        self.assertIsNone(fetch_rss.parse_watch_room('<html><title>YouTube</title></html>'))
        self.assertIsNone(fetch_rss.parse_watch_room(''))
        # 플레이어 응답은 있는데 상태가 없으면 확인 실패로 본다
        self.assertIsNone(fetch_rss.parse_watch_room('<script>var ytInitialPlayerResponse = {"videoDetails":{}};</script>'))


class ClassifyWaitingRoomTest(unittest.TestCase):
    """실제 상태 분류 — 예정 대기실 / 방치(예정 시각 없음) / 예정 시각 지난 버려진 예약 / 일반 영상 / 불명."""

    def setUp(self):
        self.now = fetch_rss.datetime(2026, 12, 27, 14, 0, tzinfo=fetch_rss.KST)
        self.now_epoch = int(self.now.timestamp())

    def room(self, **kw):
        base = {'status': 'LIVE_STREAM_OFFLINE', 'length_seconds': 0,
                'scheduled_start': None, 'start_timestamp': None, 'is_live_now': False}
        base.update(kw)
        return base

    def test_abandoned_without_any_time(self):
        self.assertEqual(fetch_rss.classify_waiting_room(self.room(), self.now), 'abandoned')

    def test_scheduled_in_future_is_scheduled(self):
        r = self.room(scheduled_start=self.now_epoch + 3600, start_timestamp=self.now_epoch + 3600)
        self.assertEqual(fetch_rss.classify_waiting_room(r, self.now), 'scheduled')

    def test_scheduled_within_grace_after_slot_is_scheduled(self):
        # 예정 시각이 2시간 전이어도 3시간 유예 안이면 아직 기다린다
        r = self.room(scheduled_start=self.now_epoch - 2 * 3600)
        self.assertEqual(fetch_rss.classify_waiting_room(r, self.now), 'scheduled')

    def test_scheduled_past_grace_still_offline_is_expired(self):
        r = self.room(scheduled_start=self.now_epoch - 4 * 3600)
        self.assertEqual(fetch_rss.classify_waiting_room(r, self.now), 'expired')

    def test_scheduled_past_grace_with_duration_is_live(self):
        r = self.room(scheduled_start=self.now_epoch - 4 * 3600, length_seconds=3600)
        self.assertEqual(fetch_rss.classify_waiting_room(r, self.now), 'live')

    def test_ok_status_is_not_empty_room(self):
        self.assertEqual(fetch_rss.classify_waiting_room(self.room(status='OK'), self.now), 'live')

    def test_unknown_cases(self):
        self.assertEqual(fetch_rss.classify_waiting_room(None, self.now), 'unknown')
        self.assertEqual(fetch_rss.classify_waiting_room(self.room(status='UNPLAYABLE'), self.now), 'unknown')
        self.assertEqual(fetch_rss.classify_waiting_room(self.room(length_seconds=None), self.now), 'unknown')


class WaitingRoomVerdictTest(unittest.TestCase):
    """판정 — 방치·버려진 예약은 바로 빼고, 정상 예약·일정 연결은 남기고, 확인 실패면 2일 유예 폴백."""

    def setUp(self):
        self.now = fetch_rss.datetime(2026, 12, 27, 14, 0, tzinfo=fetch_rss.KST)
        self.now_epoch = int(self.now.timestamp())
        self.item = {'date': '2026-12-27', 'title': 'SKI:PHIX のライブ配信', 'duration': ''}

    def test_abandoned_removed_same_day(self):
        room = {'status': 'LIVE_STREAM_OFFLINE', 'length_seconds': 0, 'scheduled_start': None,
                'start_timestamp': None, 'is_live_now': False}
        self.assertEqual(fetch_rss.waiting_room_verdict(self.item, room, self.now), 'remove')

    def test_scheduled_kept(self):
        room = {'status': 'LIVE_STREAM_OFFLINE', 'length_seconds': 0,
                'scheduled_start': self.now_epoch + 600, 'start_timestamp': self.now_epoch + 600,
                'is_live_now': False}
        self.assertEqual(fetch_rss.waiting_room_verdict(self.item, room, self.now), 'keep')

    def test_expired_removed(self):
        room = {'status': 'LIVE_STREAM_OFFLINE', 'length_seconds': 0,
                'scheduled_start': self.now_epoch - 5 * 3600, 'start_timestamp': self.now_epoch - 5 * 3600,
                'is_live_now': False}
        self.assertEqual(fetch_rss.waiting_room_verdict(self.item, room, self.now), 'remove')

    def test_abandoned_kept_while_linked_schedule_open(self):
        room = {'status': 'LIVE_STREAM_OFFLINE', 'length_seconds': 0, 'scheduled_start': None,
                'start_timestamp': None, 'is_live_now': False}
        open_sc = {'id': 's', 'date': '2026-12-28', 'time': '20:00', 'videoId': 'GSxaTwgGo-Y'}
        self.assertEqual(fetch_rss.waiting_room_verdict(self.item, room, self.now, [open_sc]), 'keep')
        # 일정 시각(+3시간)이 지났으면 연결이 있어도 뺀다
        closed_sc = {'id': 's', 'date': '2026-12-27', 'time': '10:00', 'videoId': 'GSxaTwgGo-Y'}
        self.assertEqual(fetch_rss.waiting_room_verdict(self.item, room, self.now, [closed_sc]), 'remove')

    def test_unknown_falls_back_to_two_day_grace(self):
        recent = {'date': '2026-12-26', 'title': 'SKI:PHIX のライブ配信', 'duration': ''}
        stale = {'date': '2026-12-24', 'title': 'SKI:PHIX のライブ配信', 'duration': ''}
        self.assertEqual(fetch_rss.waiting_room_verdict(recent, None, self.now), 'keep')
        self.assertEqual(fetch_rss.waiting_room_verdict(stale, None, self.now), 'remove')

    def test_schedule_links_maps_video_ids(self):
        schedules = [
            {'id': 'a', 'date': '2026-12-31', 'time': '20:00', 'videoId': 'HBLuL8XS-8U'},
            {'id': 'b', 'date': '2026-12-28', 'url': 'https://www.youtube.com/watch?v=VMwvWlmcRKY'},
            {'id': 'c', 'date': '2026-12-28', 'url': 'https://x.com/a/status/1'},
        ]
        links = fetch_rss.schedule_links(schedules)
        self.assertEqual([sc['id'] for sc in links['HBLuL8XS-8U']], ['a'])
        self.assertEqual([sc['id'] for sc in links['VMwvWlmcRKY']], ['b'])
        self.assertEqual(len(links), 2)

    def test_schedule_still_open(self):
        self.assertTrue(fetch_rss.schedule_still_open({'date': '2026-12-27', 'time': '20:00'}, self.now))
        self.assertTrue(fetch_rss.schedule_still_open({'date': '2026-12-28', 'time': '미정'}, self.now))
        # 시간 미정은 그날 끝 + 3시간까지 — 오늘 14시엔 아직 유효
        self.assertTrue(fetch_rss.schedule_still_open({'date': '2026-12-27', 'time': '미정'}, self.now))
        self.assertFalse(fetch_rss.schedule_still_open({'date': '2026-12-27', 'time': '10:00'}, self.now))
        self.assertFalse(fetch_rss.schedule_still_open({'date': '2026-12-26', 'time': '미정'}, self.now))
        self.assertFalse(fetch_rss.schedule_still_open({'date': 'not-a-date'}, self.now))


class EmptyLiveWaitingRoomTest(unittest.TestCase):
    """빈 예약 라이브 대기실 — '…のライブ配信' + duration 빈칸 — 을 실제 상태로 거르고 저장된 것도 정리한다."""

    def setUp(self):
        self.now = fetch_rss.datetime(2026, 12, 27, 14, 0, tzinfo=fetch_rss.KST)
        self.now_epoch = int(self.now.timestamp())

    def abandoned(self):
        return {'status': 'LIVE_STREAM_OFFLINE', 'length_seconds': 0, 'scheduled_start': None,
                'start_timestamp': None, 'is_live_now': False}

    def scheduled(self, epoch):
        return {'status': 'LIVE_STREAM_OFFLINE', 'length_seconds': 0, 'scheduled_start': epoch,
                'start_timestamp': epoch, 'is_live_now': False}

    def test_detects_stale_waiting_room(self):
        for item in [
            {'date': '2026-12-24', 'pub': '2026-12-24T12:28:23+09:00', 'title': 'Speciale【にじさんじ】 のライブ配信', 'duration': ''},
            {'date': '2025-04-04', 'time': '17:25', 'title': '七次元生徒会 のライブ配信', 'duration': ''},
            {'date': '2026-10-18', 'title': 'RhyZyGy のライブ配信', 'duration': '', 'isShort': False},
        ]:
            self.assertTrue(fetch_rss.is_empty_live_waiting_room(item, self.now), item['title'])

    def test_keeps_recent_or_unusual_items(self):
        cases = [
            # 오늘(또는 어제) 만든 대기소 — 확인 실패 시엔 아직 방송 전일 수 있다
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

    def test_main_prunes_abandoned_immediately_and_keeps_scheduled(self):
        """저장된 빈 대기실은 실제 상태로 즉시 판정하고, 신규 항목도 당일이라도 바로 거른다."""
        d3 = (self.now - timedelta(days=3)).strftime('%Y-%m-%d')
        yesterday = (self.now - timedelta(days=1)).strftime('%Y-%m-%d')
        feed = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>oldwait0001</yt:videoId><title>Speciale のライブ配信</title><published>2026-12-24T03:28:23+00:00</published></entry>
  <entry><yt:videoId>newwait0001</yt:videoId><title>SKI:PHIX のライブ配信</title><published>2026-12-26T03:00:00+00:00</published></entry>
  <entry><yt:videoId>schedwait01</yt:videoId><title>Speciale のライブ配信</title><published>2026-12-25T03:00:00+00:00</published></entry>
  <entry><yt:videoId>normalvid01</yt:videoId><title>일반 방송</title><published>2026-12-25T03:00:00+00:00</published></entry>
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
                    {'id': 'oldwait0001', 'ch': 'mana', 'date': d3, 'time': '', 'pub': '2026-12-24T12:28:23+09:00',
                     'title': 'Speciale のライブ配信', 'duration': '', 'status': 'raw', 'src': 'rss'},
                    {'id': 'keepwait001', 'ch': 'mana', 'date': yesterday, 'time': '', 'pub': '',
                     'title': 'RhyZyGy のライブ配信', 'duration': '', 'status': 'raw', 'src': 'rss'},
                    {'id': 'todaylive01', 'ch': 'mana', 'date': d3, 'time': '20:00', 'pub': '',
                     'title': '오늘 생방', 'duration': '', 'status': 'raw', 'src': 'rss'},
                ],
            }, ensure_ascii=False), encoding='utf-8')

            def fake_watch(vid):
                return {
                    'oldwait0001': (None, None, '', False, self.abandoned()),
                    'newwait0001': (None, None, '', False, self.abandoned()),
                    'keepwait001': (None, None, '', False, None),   # 확인 실패 → 2일 유예 폴백
                    'schedwait01': (None, None, '', False, self.scheduled(self.now_epoch + 3600)),
                    'normalvid01': (None, None, '12:34', False, None),
                }[vid]

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'now_kst', return_value=self.now), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=fake_watch), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            by_id = {it['id']: it for it in doc['items']}
            # 저장돼 있던 빈 대기실(예정 시각 없음)은 빠지고, 피드에 다시 보여도 들어오지 않는다
            self.assertNotIn('oldwait0001', by_id)
            # 확인 실패한 어제 대기실·오늘 생방·일반 영상은 유지
            self.assertIn('keepwait001', by_id)
            self.assertIn('todaylive01', by_id)
            self.assertEqual(by_id['normalvid01']['duration'], '12:34')
            # 게시일이 어제(1일 전)여도 예정 시각 없는 신규 빈 대기실은 바로 거른다
            self.assertNotIn('newwait0001', by_id)
            # scheduledStartTime 이 있는 정상 예정 대기실은 남긴다
            self.assertIn('schedwait01', by_id)

            manifest = json.loads((data / 'manifest.json').read_text(encoding='utf-8'))
            self.assertEqual(manifest['total'], len(doc['items']))
            self.assertEqual(manifest['channels']['mana']['count'], len(doc['items']))

    def test_main_keeps_linked_schedule_and_prunes_expired(self):
        """schedules.json 이 가리키는 대기실은 일정 시각까지 유지하고, 예정 시각이 지난 오프라인 대기실은 정리한다."""
        d1 = (self.now - timedelta(days=1)).strftime('%Y-%m-%d')
        feed = EMPTY_FEED
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            (data / 'channels').mkdir(parents=True)
            (data / 'channels.json').write_text(json.dumps({
                'updated': '2026-12-21T00:00:00+09:00',
                'channels': [{'id': 'mana', 'name': '마나', 'ytChannelId': 'UCmana'}],
            }, ensure_ascii=False), encoding='utf-8')
            (data / 'schedules.json').write_text(json.dumps([
                {'id': 'sched_linked', 'ch': 'mana', 'date': '2026-12-28', 'time': '20:00',
                 'videoId': 'linkedwait1', 'title': '예정 방송'},
            ], ensure_ascii=False), encoding='utf-8')
            (data / 'channels' / 'mana.json').write_text(json.dumps({
                'id': 'mana',
                'items': [
                    {'id': 'linkedwait1', 'ch': 'mana', 'date': d1, 'time': '', 'pub': '',
                     'title': '마나 のライブ配信', 'duration': '', 'status': 'raw', 'src': 'rss'},
                    {'id': 'expired0001', 'ch': 'mana', 'date': d1, 'time': '10:00', 'pub': '',
                     'title': 'RhyZyGy のライブ配信', 'duration': '', 'status': 'raw', 'src': 'rss'},
                ],
            }, ensure_ascii=False), encoding='utf-8')

            def fake_watch(vid):
                return {
                    # 연결된 일정이 아직 유효(12-28)하므로 예정 시각 없는 대기실이어도 유지
                    'linkedwait1': (None, None, '', False, self.abandoned()),
                    # 예정 시각(오늘 10시) + 3시간이 지났는데도 오프라인·길이 0 → 버려진 예약
                    'expired0001': (None, None, '', False, self.scheduled(self.now_epoch - 5 * 3600)),
                }[vid]

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'now_kst', return_value=self.now), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=fake_watch), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            self.assertEqual([it['id'] for it in doc['items']], ['linkedwait1'])

    def test_main_keeps_waiting_room_that_filled_duration(self):
        """후보였던 대기실이 실제 생방으로 길이가 채워지면 평범한 항목으로 업데이트해 남긴다."""
        d2 = (self.now - timedelta(days=2)).strftime('%Y-%m-%d')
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
                    {'id': 'filledwait1', 'ch': 'mana', 'date': d2, 'time': '', 'pub': '',
                     'title': 'Speciale のライブ配信', 'duration': '', 'status': 'raw', 'src': 'rss'},
                ],
            }, ensure_ascii=False), encoding='utf-8')

            room_ok = {'status': 'OK', 'length_seconds': 3600, 'scheduled_start': None,
                       'start_timestamp': None, 'is_live_now': False}

            def fake_watch(vid):
                return (d2, '20:00', '1:00:00', False, room_ok)

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'now_kst', return_value=self.now), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=fake_watch), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            self.assertEqual(len(doc['items']), 1)
            self.assertEqual(doc['items'][0]['duration'], '1:00:00')
            self.assertEqual(doc['items'][0]['time'], '20:00')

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

            def fake_watch(vid):
                return (None, None, '', False, self.abandoned())

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'now_kst', return_value=self.now), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=fake_watch), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            self.assertEqual([it['id'] for it in doc['items']], ['stay000001'])


class UumoMengenFlagTest(unittest.TestCase):
    """UUMO(멤버십 전용) 재생목록에서 온 영상은 새로 넣든 기존 항목이든 `mengen: True` 로 표시한다.

    예전에는 일반 RSS 항목과 똑같이 들어가서, 제목에 'メン限' 키워드가 없는 멤버십 영상
    (예: 叶 2nd LIVE ライバーカメラ同時視聴会)이 멘겐으로 잡히지 않았다.
    """

    UUMO_FEED = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>moExisting1</yt:videoId><title>「叶 2nd LIVE 孤独 -solitude-」ライバーカメラ同時視聴会【にじさんじ/叶】</title><published>2026-08-15T07:33:11+09:00</published></entry>
  <entry><yt:videoId>moNew000001</yt:videoId><title>メンバー総会 '26.11</title><published>2026-11-01T12:00:00+09:00</published></entry>
</feed>''').encode('utf-8')
    NORMAL_FEED = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>plainnew001</yt:videoId><title>일반 방송</title><published>2026-11-02T12:00:00+09:00</published></entry>
</feed>''').encode('utf-8')

    def _setup(self, tmp):
        data = Path(tmp) / 'data'
        (data / 'channels').mkdir(parents=True)
        (data / 'channels.json').write_text(json.dumps({
            'updated': '2026-12-21T00:00:00+09:00',
            'channels': [{'id': 'kanae', 'name': '카나에', 'ytChannelId': 'UCspv01oxUFf_MTSipURRhkA'}],
        }, ensure_ascii=False), encoding='utf-8')
        (data / 'channels' / 'kanae.json').write_text(json.dumps({
            'id': 'kanae',
            'items': [
                {'id': 'moExisting1', 'ch': 'kanae', 'date': '2026-08-16', 'time': '17:02',
                 'pub': '2026-08-15T07:33:11+09:00',
                 'title': '「叶 2nd LIVE 孤独 -solitude-」ライバーカメラ同時視聴会【にじさんじ/叶】',
                 'duration': '3:00:27', 'status': 'raw', 'src': 'rss'},
                {'id': 'plainvid001', 'ch': 'kanae', 'date': '2026-08-20', 'time': '20:00', 'pub': '',
                 'title': '일반 방송', 'duration': '1:00:00', 'status': 'raw', 'src': 'rss'},
            ],
        }, ensure_ascii=False), encoding='utf-8')
        return data

    def test_main_marks_existing_and_new_uumo_items_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = self._setup(tmp)

            def fake_watch(vid):
                return {
                    'moNew000001': ('2026-11-01', '21:00', '1:00:00', False, None),
                    'plainnew001': ('2026-11-02', '21:00', '1:00:00', False, None),
                }[vid]

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=self.NORMAL_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=self.UUMO_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=fake_watch), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'kanae']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'kanae.json').read_text(encoding='utf-8'))
            by_id = {it['id']: it for it in doc['items']}
            # 기존 UUMO 항목 — mengen 만 붙고 다른 필드는 그대로
            self.assertIs(by_id['moExisting1'].get('mengen'), True)
            self.assertEqual(by_id['moExisting1']['date'], '2026-08-16')
            self.assertEqual(by_id['moExisting1']['time'], '17:02')
            self.assertEqual(by_id['moExisting1']['duration'], '3:00:27')
            self.assertEqual(by_id['moExisting1']['src'], 'rss')
            # 새 UUMO 항목 — fetch_rss 형식 + mengen
            self.assertIs(by_id['moNew000001'].get('mengen'), True)
            self.assertEqual(by_id['moNew000001']['src'], 'rss')
            self.assertEqual(by_id['moNew000001']['date'], '2026-11-01')
            # 일반 RSS 항목은 mengen 없음
            self.assertNotIn('mengen', by_id['plainvid001'])
            self.assertNotIn('mengen', by_id['plainnew001'])
            # 날짜 내림차순 정렬 유지
            dates = [it['date'] for it in doc['items']]
            self.assertEqual(dates, sorted(dates, reverse=True))

    def test_only_flag_change_still_saves(self):
        """새 영상이 없어도 기존 UUMO 항목에 mengen 플래그만 붙여도 파일을 저장한다."""
        one = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>moExisting1</yt:videoId><title>「叶 2nd LIVE 孤独 -solitude-」ライバーカメラ同時視聴会【にじさんじ/叶】</title><published>2026-08-15T07:33:11+09:00</published></entry>
</feed>''').encode('utf-8')
        with tempfile.TemporaryDirectory() as tmp:
            data = self._setup(tmp)
            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=one), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=AssertionError('watch 를 부르면 안 된다')), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'kanae']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'kanae.json').read_text(encoding='utf-8'))
            by_id = {it['id']: it for it in doc['items']}
            self.assertIs(by_id['moExisting1'].get('mengen'), True)
            self.assertEqual(len(doc['items']), 2)

    def test_already_marked_item_is_left_alone(self):
        """이미 mengen: True 인 항목만 있으면 변경 없음으로 끝난다."""
        one = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>moMarked001</yt:videoId><title>メンバー総会</title><published>2026-08-15T07:33:11+09:00</published></entry>
</feed>''').encode('utf-8')
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            (data / 'channels').mkdir(parents=True)
            (data / 'channels.json').write_text(json.dumps({
                'updated': '2026-12-21T00:00:00+09:00',
                'channels': [{'id': 'kanae', 'name': '카나에', 'ytChannelId': 'UCspv01oxUFf_MTSipURRhkA'}],
            }, ensure_ascii=False), encoding='utf-8')
            before = (data / 'channels' / 'kanae.json')
            before.write_text(json.dumps({
                'id': 'kanae',
                'items': [
                    {'id': 'moMarked001', 'ch': 'kanae', 'date': '2024-05-01', 'time': '21:19', 'pub': '',
                     'title': 'メンバー総会', 'duration': '1:00:00', 'status': 'raw', 'src': 'rss',
                     'mengen': True},
                ],
            }, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
            raw_before = before.read_text(encoding='utf-8')
            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=one), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=AssertionError('watch 를 부르면 안 된다')), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'kanae']):
                self.assertEqual(fetch_rss.main(), 0)
            self.assertEqual(before.read_text(encoding='utf-8'), raw_before)


class YtTypePlaylistTest(unittest.TestCase):
    """YouTube 숨은 재생목록 UUSH(쇼츠)·UULV(라이브 아카이브)·UULF(일반 영상) 공식 유형.

    - 새 영상·최근 기본 RSS 항목 중 ytType 이 없는 채널만 세 재생목록을 읽는다(가벼운 동기화).
    - 공식 유형이 있으면 /shorts/ 추정보다 먼저 쇼츠(isShort)를 정한다.
    - 404·503 등 실패는 건너뛰고 기존 방식대로 남긴다.
    """

    UUSH_XML = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>newshort001</yt:videoId><title>공식 쇼츠</title><published>2026-12-27T01:00:00+00:00</published></entry>
</feed>''').encode('utf-8')
    UULV_XML = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>recvid00001</yt:videoId><title>기존 라이브</title><published>2026-12-26T12:00:00+00:00</published></entry>
</feed>''').encode('utf-8')
    UULF_XML = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>newvideo001</yt:videoId><title>일반 편집 영상</title><published>2026-12-27T02:00:00+00:00</published></entry>
  <entry><yt:videoId>shortasvid1</yt:videoId><title>쇼츠처럼 생긴 일반 영상</title><published>2026-12-27T03:00:00+00:00</published></entry>
</feed>''').encode('utf-8')

    def _write_data(self, data, items):
        (data / 'channels').mkdir(parents=True)
        (data / 'channels.json').write_text(json.dumps({
            'updated': '2026-12-21T00:00:00+09:00',
            'channels': [{'id': 'mana', 'name': '마나', 'ytChannelId': 'UCmana'}],
        }, ensure_ascii=False), encoding='utf-8')
        (data / 'channels' / 'mana.json').write_text(json.dumps(
            {'id': 'mana', 'items': items}, ensure_ascii=False), encoding='utf-8')

    def _type_feeds(self, calls):
        def fake(pid, timeout=25):
            calls.append(pid)
            if pid == 'UUSHmana':
                return self.UUSH_XML
            if pid == 'UULVmana':
                return self.UULV_XML
            if pid == 'UULFmana':
                return self.UULF_XML
            return EMPTY_FEED
        return fake

    def test_fetch_yt_types_maps_and_skips_failure(self):
        import urllib.error

        def fake(pid, timeout=25):
            if pid.startswith('UUSH'):
                return self.UUSH_XML
            if pid.startswith('UULV'):
                raise urllib.error.HTTPError(pid, 404, 'not found', None, None)
            if pid.startswith('UULF'):
                return self.UULF_XML
            raise AssertionError(pid)

        with mock.patch.object(fetch_rss, 'fetch_playlist_feed', side_effect=fake):
            types = fetch_rss.fetch_yt_types('UCspv01oxUFf_MTSipURRhkA')
        self.assertEqual(types, {'newshort001': 'short', 'newvideo001': 'video', 'shortasvid1': 'video'})
        with mock.patch.object(fetch_rss, 'fetch_playlist_feed', side_effect=fake):
            self.assertEqual(fetch_rss.fetch_yt_types('UUMOspv01oxUFf_MTSipURRhkA'), {})

    def test_existing_recent_item_gets_official_type_without_watch(self):
        today = fetch_rss.now_kst().strftime('%Y-%m-%d')
        feed = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>recvid00001</yt:videoId><title>기존 라이브</title><published>2026-12-26T12:00:00+00:00</published></entry>
</feed>''').encode('utf-8')
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            self._write_data(data, [
                {'id': 'recvid00001', 'ch': 'mana', 'date': today, 'time': '21:00',
                 'pub': today + 'T21:00:00+09:00', 'title': '기존 라이브', 'duration': '1:00:00',
                 'status': 'raw', 'src': 'rss'},
            ])
            calls = []
            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', side_effect=self._type_feeds(calls)), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=AssertionError('watch 를 부르면 안 된다')), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)
            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            it = doc['items'][0]
            self.assertEqual(it.get('ytType'), 'live')
            # 다른 필드는 그대로 — 추가 필드는 ytType 뿐
            self.assertEqual(sorted(it.keys()),
                             sorted(['id', 'ch', 'date', 'time', 'pub', 'title', 'duration', 'status', 'src', 'ytType']))
            self.assertEqual(calls, ['UUMOmana', 'UUSHmana', 'UULVmana', 'UULFmana'])

    def test_new_items_get_official_type_and_short_flag(self):
        feed = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>newshort001</yt:videoId><title>공식 쇼츠</title><published>2026-12-27T01:00:00+00:00</published></entry>
  <entry><yt:videoId>newvideo001</yt:videoId><title>일반 편집 영상</title><published>2026-12-27T02:00:00+00:00</published></entry>
  <entry><yt:videoId>shortasvid1</yt:videoId><title>쇼츠처럼 생긴 일반 영상</title><published>2026-12-27T03:00:00+00:00</published></entry>
</feed>''').encode('utf-8')
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            self._write_data(data, [
                {'id': 'stay0000001', 'ch': 'mana', 'date': '2026-01-01', 'time': '20:00', 'pub': '',
                 'title': '옛 방송', 'duration': '1:00:00', 'status': 'raw', 'src': 'rss'},
            ])
            calls = []

            def fake_watch(vid):
                return {
                    'newshort001': (None, None, '', False, None),
                    'newvideo001': (None, None, '12:34', False, None),
                    # /shorts/ 추정이 쇼츠라 해도 공식 UULF(일반 영상)가 우선한다
                    'shortasvid1': (None, None, '0:45', True, None),
                }[vid]

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', side_effect=self._type_feeds(calls)), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=fake_watch), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)
            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            by_id = {it['id']: it for it in doc['items']}
            self.assertEqual(by_id['newshort001'].get('ytType'), 'short')
            self.assertIs(by_id['newshort001'].get('isShort'), True)
            self.assertEqual(by_id['newvideo001'].get('ytType'), 'video')
            self.assertNotIn('isShort', by_id['newvideo001'])
            self.assertEqual(by_id['shortasvid1'].get('ytType'), 'video')
            self.assertNotIn('isShort', by_id['shortasvid1'])

    def test_no_type_requests_when_all_recent_items_typed(self):
        today = fetch_rss.now_kst().strftime('%Y-%m-%d')
        feed = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>typedvid001</yt:videoId><title>이미 유형 있음</title><published>2026-12-26T12:00:00+00:00</published></entry>
</feed>''').encode('utf-8')
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            self._write_data(data, [
                {'id': 'typedvid001', 'ch': 'mana', 'date': today, 'time': '21:00', 'pub': today + 'T21:00:00+09:00',
                 'title': '이미 유형 있음', 'duration': '1:00:00', 'status': 'raw', 'src': 'rss', 'ytType': 'live'},
            ])
            calls = []
            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', side_effect=self._type_feeds(calls)), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=AssertionError('watch 를 부르면 안 된다')), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)
            self.assertEqual(calls, ['UUMOmana'])

    def test_type_feed_failure_keeps_existing_fallback(self):
        import urllib.error
        today = fetch_rss.now_kst().strftime('%Y-%m-%d')
        feed = ('''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>recvid00001</yt:videoId><title>기존 라이브</title><published>2026-12-26T12:00:00+00:00</published></entry>
</feed>''').encode('utf-8')
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / 'data'
            self._write_data(data, [
                {'id': 'recvid00001', 'ch': 'mana', 'date': today, 'time': '21:00',
                 'pub': today + 'T21:00:00+09:00', 'title': '기존 라이브', 'duration': '1:00:00',
                 'status': 'raw', 'src': 'rss'},
            ])

            def fail(pid, timeout=25):
                raise urllib.error.HTTPError(pid, 503, 'unavailable', None, None)

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=feed), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', side_effect=fail), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=AssertionError('watch 를 부르면 안 된다')), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'mana']):
                self.assertEqual(fetch_rss.main(), 0)
            doc = json.loads((data / 'channels' / 'mana.json').read_text(encoding='utf-8'))
            self.assertNotIn('ytType', doc['items'][0])



class ExcludedVideoTest(unittest.TestCase):
    """제외 목록(EXCLUDED_VIDEO_IDS) 영상은 새로 넣지 않고, 이미 있으면 저장할 때 함께 뺀다."""

    EMPTY_FEED = '''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015"></feed>'''.encode('utf-8')
    FEED = '''<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
  <entry><yt:videoId>NoLjyoSx780</yt:videoId><title>「ChroNoiR 6th Anniversary」グッズ告知PV</title><published>2024-07-08T12:15:00+09:00</published></entry>
  <entry><yt:videoId>keepVid0001</yt:videoId><title>새 방송</title><published>2026-12-29T21:00:00+09:00</published></entry>
</feed>'''.encode('utf-8')

    def _setup(self, tmp):
        data = Path(tmp) / 'data'
        (data / 'channels').mkdir(parents=True)
        (data / 'channels.json').write_text(json.dumps({
            'updated': '2026-12-29T00:00:00+09:00',
            'channels': [{'id': 'chronoir', 'name': '크로노아', 'ytChannelId': 'UCz1w6ijPkbo1LdR5sxdWJqg'}],
        }, ensure_ascii=False), encoding='utf-8')
        (data / 'channels' / 'chronoir.json').write_text(json.dumps({
            'id': 'chronoir',
            'items': [
                {'id': 'NoLjyoSx780', 'ch': 'chronoir', 'date': '2024-07-08', 'time': '12:15',
                 'title': '「ChroNoiR 6th Anniversary」グッズ告知PV', 'duration': '0:31', 'status': 'done'},
                {'id': 'oldVid0001', 'ch': 'chronoir', 'date': '2024-07-01', 'time': '',
                 'title': '기존 방송', 'duration': '1:00:00', 'status': 'raw', 'src': 'rss'},
            ],
        }, ensure_ascii=False), encoding='utf-8')
        return data

    def test_excluded_id_removed_and_not_added(self):
        self.assertIn('NoLjyoSx780', fetch_rss.EXCLUDED_VIDEO_IDS)
        with tempfile.TemporaryDirectory() as tmp:
            data = self._setup(tmp)

            def fake_watch(vid):
                return ('2026-12-29', '21:00', '1:00:00', False, None)

            with mock.patch.object(fetch_rss, 'DATA', data), \
                 mock.patch.object(fetch_rss, 'fetch_feed', return_value=self.FEED), \
                 mock.patch.object(fetch_rss, 'fetch_playlist_feed', return_value=self.EMPTY_FEED), \
                 mock.patch.object(fetch_rss, 'fetch_watch_info', side_effect=fake_watch), \
                 mock.patch.object(sys, 'argv', ['fetch_rss.py', '--channel', 'chronoir']):
                self.assertEqual(fetch_rss.main(), 0)

            doc = json.loads((data / 'channels' / 'chronoir.json').read_text(encoding='utf-8'))
            ids = [it['id'] for it in doc['items']]
            self.assertNotIn('NoLjyoSx780', ids)
            self.assertIn('keepVid0001', ids)
            self.assertIn('oldVid0001', ids)


if __name__ == '__main__':
    unittest.main()
