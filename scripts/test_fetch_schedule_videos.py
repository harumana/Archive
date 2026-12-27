#!/usr/bin/env python3
"""일정 영상 상태 갱신 테스트 — 영상 ID 추출 · 슬롯 대조 · isLive/durationSec 갱신.

실행: python3 scripts/test_fetch_schedule_videos.py
"""
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import fetch_schedule_videos as fsv  # noqa: E402


def kst_ms(y, mo, d, h, mi, s=0):
    return int(datetime(y, mo, d, h, mi, s, tzinfo=timezone(timedelta(hours=9))).timestamp() * 1000)


NOW = kst_ms(2026, 12, 20, 22, 54)
REO = {
    'id': 'sched_20261220_2230_reo_mc1242',
    'ch': 'yt_UCcYrL_GQe8X8K2ARhw_Syww',
    'targets': ['reo', 'yt_UCcYrL_GQe8X8K2ARhw_Syww'],
    'date': '2026-12-20', 'time': '22:30',
    'url': 'https://www.youtube.com/watch?v=VMwvWlmcRKY',
    'videoId': 'VMwvWlmcRKY', 'durationSec': 7590, 'isLive': True,
}
LIVE_STATUS = {
    'VMwvWlmcRKY': {'id': 'VMwvWlmcRKY', 'status': 'live', 'liveStatus': 'live',
                    'start': '2026-12-20T13:31:13Z', 'actualStartTime': '2026-12-20T13:31:13Z',
                    'durationSec': 0},
}
ENDED_STATUS = {
    'VMwvWlmcRKY': {'id': 'VMwvWlmcRKY', 'status': 'past', 'liveStatus': 'none',
                    'start': '2026-12-20T13:31:13Z', 'actualEndTime': '2026-12-20T15:37:00Z',
                    'durationSec': 7592},
}


class VideoIdTest(unittest.TestCase):
    def test_urls(self):
        self.assertEqual(fsv.youtube_video_id('https://www.youtube.com/watch?v=VMwvWlmcRKY'), 'VMwvWlmcRKY')
        self.assertEqual(fsv.youtube_video_id('https://www.youtube.com/live/VMwvWlmcRKY?si=x'), 'VMwvWlmcRKY')
        self.assertEqual(fsv.youtube_video_id('https://youtu.be/VMwvWlmcRKY'), 'VMwvWlmcRKY')
        self.assertEqual(fsv.youtube_video_id('https://www.youtube.com/shorts/VMwvWlmcRKY'), 'VMwvWlmcRKY')
        self.assertEqual(fsv.youtube_video_id('VMwvWlmcRKY'), 'VMwvWlmcRKY')
        self.assertEqual(fsv.youtube_video_id('https://x.com/a/status/1'), '')
        self.assertEqual(fsv.youtube_video_id('https://www.youtube.com/watch?v=short'), '')
        self.assertEqual(fsv.youtube_video_id(''), '')

    def test_schedule_video_id(self):
        self.assertEqual(fsv.schedule_video_id(REO), 'VMwvWlmcRKY')
        self.assertEqual(fsv.schedule_video_id({'url': 'https://www.youtube.com/watch?v=lAwzNYq4T9w'}), 'lAwzNYq4T9w')
        self.assertEqual(fsv.schedule_video_id({'url': 'https://x.com/a/status/1',
                                                'videoUrl': 'https://youtu.be/VMwvWlmcRKY'}), 'VMwvWlmcRKY')
        self.assertEqual(fsv.schedule_video_id({'url': 'https://x.com/a/status/1'}), '')


class SlotTest(unittest.TestCase):
    def test_schedule_start_kst(self):
        self.assertEqual(fsv.schedule_start_ms(REO), kst_ms(2026, 12, 20, 22, 30))
        self.assertIsNone(fsv.schedule_start_ms({'date': '2026-12-20', 'time': '미정'}))

    def test_matches_slot(self):
        self.assertTrue(fsv.matches_slot(REO, fsv.parse_ms('2026-12-20T13:31:13Z')))
        self.assertFalse(fsv.matches_slot(REO, fsv.parse_ms('2026-12-19T11:52:23Z')))
        self.assertFalse(fsv.matches_slot(REO, kst_ms(2026, 12, 20, 7, 0)))
        undated = {'date': '2026-12-21', 'time': '미정'}
        self.assertFalse(fsv.matches_slot(undated, kst_ms(2026, 12, 20, 7, 1, 45)))
        self.assertTrue(fsv.matches_slot(undated, kst_ms(2026, 12, 21, 0, 5)))


class FetchableIdsTest(unittest.TestCase):
    def test_yesterday_is_fetched_to_clear_live(self):
        now = kst_ms(2026, 12, 21, 4, 0)
        yesterday = dict(REO)
        today = {'id': 't', 'date': '2026-12-21', 'time': '19:00',
                 'url': 'https://www.youtube.com/watch?v=lAwzNYq4T9w'}
        older = {'id': 'o', 'date': '2026-12-19', 'time': '19:00',
                 'url': 'https://www.youtube.com/watch?v=ZZZZZZZZZZZ'}
        undated = {'id': 'u', 'time': '19:00', 'url': 'https://www.youtube.com/watch?v=YYYYYYYYYYY'}
        ids = fsv.fetchable_video_ids([yesterday, today, older, undated], now)
        self.assertEqual(ids, ['VMwvWlmcRKY', 'lAwzNYq4T9w'])


class UpdateSchedulesTest(unittest.TestCase):
    def test_live_keeps_duration(self):
        sc = [dict(REO)]
        changed = fsv.update_schedules(sc, LIVE_STATUS, now_ms=NOW)
        self.assertFalse(changed)
        self.assertTrue(sc[0]['isLive'])
        self.assertEqual(sc[0]['durationSec'], 7590)

    def test_ended_fills_actual_duration_and_clears_live(self):
        sc = [dict(REO)]
        later = kst_ms(2026, 12, 21, 0, 40)
        changed = fsv.update_schedules(sc, ENDED_STATUS, now_ms=later)
        self.assertTrue(changed)
        self.assertFalse(sc[0]['isLive'])
        self.assertEqual(sc[0]['durationSec'], 7592)

    def test_live_without_duration_does_not_write_zero(self):
        sc = [dict(REO)]
        del sc[0]['durationSec']
        fsv.update_schedules(sc, LIVE_STATUS, now_ms=NOW)
        self.assertNotIn('durationSec', sc[0])
        self.assertTrue(sc[0]['isLive'])

    def test_reference_video_from_another_day_is_not_this_slot(self):
        ref = {'id': 'sched_20261221_mana_stream_resume', 'date': '2026-12-21', 'time': '미정',
               'url': 'https://www.youtube.com/watch?v=smp72NYFX4c', 'isLive': True, 'durationSec': 999}
        sc = [ref]
        st = {'smp72NYFX4c': {'id': 'smp72NYFX4c', 'status': 'past', 'start': '2026-12-19T22:01:45Z', 'durationSec': 7511}}
        fsv.update_schedules(sc, st, now_ms=NOW)
        self.assertFalse(ref['isLive'])
        self.assertEqual(ref['durationSec'], 999)   # 참고 영상 길이로 덮지 않는다

    def test_past_schedule_clears_live(self):
        old = dict(REO, date='2026-12-18')
        sc = [old]
        fsv.update_schedules(sc, LIVE_STATUS, now_ms=NOW)
        self.assertFalse(old['isLive'])

    def test_undated_same_day_live(self):
        sc = [{'id': 'x', 'date': '2026-12-20', 'time': '미정', 'url': 'https://www.youtube.com/watch?v=lAwzNYq4T9w'}]
        st = {'lAwzNYq4T9w': {'id': 'lAwzNYq4T9w', 'status': 'live', 'start': '2026-12-20T13:00:00Z', 'durationSec': 0}}
        fsv.update_schedules(sc, st, now_ms=NOW)
        self.assertTrue(sc[0]['isLive'])

    def test_no_video_url_untouched(self):
        sc = [{'id': 'x', 'date': '2026-12-20', 'time': '22:30', 'url': 'https://x.com/a/status/1'}]
        self.assertFalse(fsv.update_schedules(sc, LIVE_STATUS, now_ms=NOW))
        self.assertNotIn('isLive', sc[0])


class PrunePastSchedulesTest(unittest.TestCase):
    """지난 예고 정리 — 실제 방송이 올라왔는데 키워드가 달라 못 숨기던 카드 제거."""

    def setUp(self):
        self.channels = {'mana': [
            {'id': 'IPewBMjGiK0', 'ch': 'mana', 'date': '2026-12-25', 'time': '22:02',
             'title': '【クリパ】しようやお前ら集合な🎄🎅🏻【にじさんじ/緋八マナ】'},
            {'id': 'w--zCML1-8o', 'ch': 'usamirito', 'date': '2026-12-27', 'time': '02:30',
             'title': '【雑談ラジオ】#にじ24ラジオ でリトとマナはべしゃりたい with 緋八マナ',
             'guests': ['mana']},
        ]}
        self.xmas = {
            'id': 'sched_20261225_mana_xmas', 'ch': 'mana', 'targets': ['mana'],
            'date': '2026-12-25', 'time': '미정', 'title': '크리스마스 방송 (22~23시쯤 시작 예정)',
            'matchKeywords': ['クリスマス', '雑談', '크리스마스'],
        }

    def test_undated_past_schedule_removed_when_stream_exists(self):
        kept, removed = fsv.prune_past_schedules([dict(self.xmas)], self.channels, '2026-12-26')
        self.assertEqual(kept, [])
        self.assertEqual([r['id'] for r in removed], ['sched_20261225_mana_xmas'])

    def test_undated_past_schedule_kept_without_stream(self):
        sc = dict(self.xmas, date='2026-12-24')
        kept, removed = fsv.prune_past_schedules([sc], self.channels, '2026-12-26')
        self.assertEqual(len(kept), 1)
        self.assertEqual(removed, [])

    def test_today_and_future_never_pruned(self):
        today = dict(self.xmas, date='2026-12-27', ch='usamirito', targets=['usamirito'])
        future = dict(self.xmas, date='2026-12-28')
        kept, removed = fsv.prune_past_schedules([today, future], self.channels, '2026-12-27')
        self.assertEqual(len(kept), 2)
        self.assertEqual(removed, [])

    def test_no_time_match_event_kept(self):
        sc = dict(self.xmas, noTimeMatch=True)
        kept, removed = fsv.prune_past_schedules([sc], self.channels, '2026-12-26')
        self.assertEqual(len(kept), 1)
        self.assertEqual(removed, [])

    def test_matched_by_time_and_video_id(self):
        by_time = {'id': 'a', 'ch': 'mana', 'date': '2026-12-25', 'time': '21:30', 'title': '雑談'}
        by_vid = {'id': 'b', 'ch': 'mana', 'date': '2026-12-25', 'time': '미정',
                  'title': '예고', 'videoId': 'IPewBMjGiK0'}
        kept, removed = fsv.prune_past_schedules([by_time, by_vid], self.channels, '2026-12-26')
        self.assertEqual(removed, [by_time, by_vid])
        self.assertEqual(kept, [])

    def test_other_channel_does_not_cover(self):
        sc = dict(self.xmas, ch='taiga', targets=['taiga'])
        kept, removed = fsv.prune_past_schedules([sc], self.channels, '2026-12-26')
        self.assertEqual(len(kept), 1)
        self.assertEqual(removed, [])

    def test_guest_stream_covers_host_schedule(self):
        # 12/27 02:30 라디오 — 호스트는 우사미 리토 채널에 올라왔고 마나는 게스트
        sc = {'id': 'sched_20261227_0230_mana', 'ch': 'mana', 'targets': ['mana'],
              'date': '2026-12-27', 'time': '02:30', 'title': '24시간 라디오 릴레이',
              'matchKeywords': ['ラジオ']}
        kept, removed = fsv.prune_past_schedules([sc], self.channels, '2026-12-28')
        self.assertEqual([r['id'] for r in removed], ['sched_20261227_0230_mana'])
        self.assertEqual(kept, [])


class EmptyWaitingRoomScheduleTest(unittest.TestCase):
    """빈 예약 라이브 대기실과 일정의 연동 — 빈 대기실은 실제 방송으로 치지 않고,
    빈 대기실이 걸린 지난 일정은 일정 시각(+3시간)이 지나면 지운다."""

    GHOST = {'id': 'GSxaTwgGo-Y', 'status': 'upcoming', 'liveStatus': 'upcoming',
             'scheduledStartTime': '', 'actualStartTime': '', 'start': '', 'durationSec': 0,
             'durationIso': 'P0D'}
    SCHEDULED = {'id': 'HBLuL8XS-8U', 'status': 'upcoming', 'liveStatus': 'upcoming',
                 'scheduledStartTime': '2026-12-31T11:00:00Z', 'start': '2026-12-31T11:00:00Z',
                 'actualStartTime': '', 'durationSec': 0}

    def test_is_empty_waiting_room_item(self):
        self.assertTrue(fsv.is_empty_waiting_room_item({'title': 'Speciale のライブ配信', 'duration': ''}))
        self.assertTrue(fsv.is_empty_waiting_room_item({'title': 'SKI:PHIX のライブ配信', 'duration': '', 'isShort': False}))
        # 길이가 있거나 쇼츠면 빈 대기실이 아니다
        self.assertFalse(fsv.is_empty_waiting_room_item({'title': 'Speciale のライブ配信', 'duration': '1:02:00'}))
        self.assertFalse(fsv.is_empty_waiting_room_item({'title': 'Speciale のライブ配信', 'duration': '', 'isShort': True}))
        # 기본 제목이 아닌 방송
        self.assertFalse(fsv.is_empty_waiting_room_item({'title': '【雑談】ライブ配信', 'duration': ''}))
        self.assertFalse(fsv.is_empty_waiting_room_item(None))

    def test_is_ghost_waiting_status(self):
        self.assertTrue(fsv.is_ghost_waiting_status(self.GHOST))
        # 예정 시각(scheduledStartTime)이 있는 정상 예약 대기실
        self.assertFalse(fsv.is_ghost_waiting_status(self.SCHEDULED))
        # 생방·지난 영상
        self.assertFalse(fsv.is_ghost_waiting_status(dict(self.GHOST, liveStatus='live')))
        self.assertFalse(fsv.is_ghost_waiting_status(dict(self.GHOST, liveStatus='none', durationSec=3600)))
        # 실제 시작 시각이 있는 영상
        self.assertFalse(fsv.is_ghost_waiting_status(dict(self.GHOST, actualStartTime='2026-12-22T12:00:00Z')))
        # watch 페이지 폴백 상태(liveStatus 없음)는 판단하지 않는다
        self.assertFalse(fsv.is_ghost_waiting_status({'id': 'x', 'status': 'past', 'durationSec': 0}))
        self.assertFalse(fsv.is_ghost_waiting_status(None))

    def test_empty_waiting_room_item_does_not_cover_past_schedule(self):
        """지난 일정과 같은 날·같은 채널·시각의 빈 대기실이 있어도 실제 방송으로 보지 않는다."""
        sc = {'id': 'sched_x', 'ch': 'mana', 'targets': ['mana'], 'date': '2026-12-24', 'time': '20:00', 'title': '예고'}
        empty_room = {'id': '6-rKEvWjM0Q', 'ch': 'mana', 'date': '2026-12-24', 'time': '20:00',
                      'title': 'Speciale のライブ配信', 'duration': ''}
        kept, removed = fsv.prune_past_schedules([sc], {'mana': [empty_room]}, '2026-12-27')
        self.assertEqual(removed, [])
        self.assertEqual(len(kept), 1)
        # 같은 자리에 길이가 있는 실제 방송이 올라왔으면 그대로 지운다
        real = dict(empty_room, title='【雑談】', duration='1:02:00')
        kept2, removed2 = fsv.prune_past_schedules([sc], {'mana': [real]}, '2026-12-27')
        self.assertEqual([r['id'] for r in removed2], ['sched_x'])
        self.assertEqual(kept2, [])

    def test_prune_ghost_schedules(self):
        now = kst_ms(2026, 12, 27, 14, 0)
        # 일정 시각(오늘 10:00) + 3시간 = 13:00 이 지났으니 빈 대기실이 걸린 일정은 지운다
        past_today = {'id': 'sched_a', 'ch': 'skiphix', 'date': '2026-12-27', 'time': '10:00',
                      'url': 'https://www.youtube.com/watch?v=GSxaTwgGo-Y'}
        # 아직 일정 시각(+3시간) 전
        future = {'id': 'sched_b', 'ch': 'skiphix', 'date': '2026-12-27', 'time': '20:00',
                  'url': 'https://www.youtube.com/watch?v=GSxaTwgGo-Y'}
        # 예정 시각이 있는 정상 예약 대기실이 걸린 일정
        normal = {'id': 'sched_c', 'ch': 'kanae', 'date': '2026-12-27', 'time': '10:00', 'videoId': 'HBLuL8XS-8U'}
        # 상태를 모르는 영상이 걸린 일정
        unknown = {'id': 'sched_d', 'ch': 'mana', 'date': '2026-12-27', 'time': '10:00', 'videoId': 'aaaaaaaaaaa'}
        statuses = {'GSxaTwgGo-Y': self.GHOST, 'HBLuL8XS-8U': self.SCHEDULED}
        kept, removed = fsv.prune_ghost_schedules([past_today, future, normal, unknown], statuses, now_ms=now)
        self.assertEqual([r['id'] for r in removed], ['sched_a'])
        self.assertEqual([k['id'] for k in kept], ['sched_b', 'sched_c', 'sched_d'])

    def test_prune_ghost_schedules_undated_slot_uses_end_of_day(self):
        now = kst_ms(2026, 12, 27, 14, 0)
        sc = {'id': 'sched_u', 'ch': 'skiphix', 'date': '2026-12-27', 'time': '미정',
              'url': 'https://www.youtube.com/watch?v=GSxaTwgGo-Y'}
        kept, removed = fsv.prune_ghost_schedules([sc], {'GSxaTwgGo-Y': self.GHOST}, now_ms=now)
        self.assertEqual(removed, [])
        self.assertEqual(len(kept), 1)
        # 그날 끝(+3시간)이 지난 다음 날 새벽이면 지운다
        later = kst_ms(2026, 12, 28, 4, 0)
        kept2, removed2 = fsv.prune_ghost_schedules([sc], {'GSxaTwgGo-Y': self.GHOST}, now_ms=later)
        self.assertEqual([r['id'] for r in removed2], ['sched_u'])

    def test_update_file_prunes_ghost_schedule(self):
        now = datetime(2026, 12, 27, 14, 0, tzinfo=timezone(timedelta(hours=9)))
        with tempfile.TemporaryDirectory() as tmp:
            sched_path = Path(tmp) / 'schedules.json'
            scheds = [
                {'id': 'sched_ghost', 'ch': 'skiphix', 'date': '2026-12-27', 'time': '10:00',
                 'title': '빈 대기실 일정', 'url': 'https://www.youtube.com/watch?v=GSxaTwgGo-Y'},
                {'id': 'sched_keep', 'ch': 'mana', 'date': '2026-12-28', 'time': '20:00', 'title': '남는 일정'},
            ]
            sched_path.write_text(json.dumps(scheds, ensure_ascii=False), encoding='utf-8')
            with mock.patch.object(fsv, 'SCHEDULES', sched_path), \
                 mock.patch.object(fsv, 'collect_video_status', return_value={'GSxaTwgGo-Y': self.GHOST}), \
                 mock.patch.object(fsv, 'load_channel_items', return_value={}), \
                 mock.patch.object(fsv, 'now_kst', return_value=now):
                self.assertEqual(fsv.update_file(), 0)
            left = json.loads(sched_path.read_text(encoding='utf-8'))
            self.assertEqual([s['id'] for s in left], ['sched_keep'])


if __name__ == '__main__':
    unittest.main()
