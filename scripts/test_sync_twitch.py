#!/usr/bin/env python3
"""트위치 수집 테스트 — GraphQL 파싱 · 생방/VOD 합치기 · KST 변환 · 실패 시 기존 파일 유지.

실행: python3 scripts/test_sync_twitch.py
"""
import importlib.util
import json
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import collector_guard  # noqa: E402,F401  (sync-twitch 가 쓰는 모듈)

spec = importlib.util.spec_from_file_location('sync_twitch', HERE / 'sync-twitch.py')
tw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tw)

LOGIN = 'shiroisumya_2434'
LIVE_PREVIEW = f'https://static-cdn.jtvnw.net/previews-ttv/live_user_{LOGIN}-640x360.jpg'
VOD_THUMB = 'https://static-cdn.jtvnw.net/cf_vods/d2nvs31859zcd8/abc/123456_640x360.jpg'
PROCESSING = 'https://vod-secure.twitch.tv/_404/404_processing_640x360.png'


def vod_thumb(stream_id='316893667313'):
    """트위치가 처리한 VOD 썸네일 — 경로에 생방 스트림 ID 가 들어간다."""
    return ('https://static-cdn.jtvnw.net/cf_vods/d3vd9lfkzbru3h/e1233a858d4fa0abd54f_'
            f'shiroisumya_2434_{stream_id}_1798296651//thumb/thumb0-640x360.jpg')

LIVE_TITLE = '【 VCR STORY / 日目 】なんか、いろんあことがありました。【城瀬いすみ / すぷれあ / にじさんじ】'
VOD_TITLE = '夏の歌枠'


def gql_payload(stream=None, vods=None, user_id='1621790373', login=LOGIN, wrap_list=True):
    user = {
        'id': user_id,
        'login': login,
        'displayName': login,
        'stream': stream,
        'videos': {'edges': [{'node': v} for v in (vods or [])]},
    }
    payload = {'data': {'user': user}}
    return [payload] if wrap_list else payload


def stream_node(stream_id='316893667313', title=LIVE_TITLE, created='2026-12-25T10:41:38Z',
                preview=LIVE_PREVIEW, viewers=140):
    return {
        'id': stream_id, 'title': title, 'createdAt': created,
        'previewImageURL': preview, 'viewersCount': viewers,
        'game': {'name': 'Grand Theft Auto V'},
    }


def vod_node(video_id='2968356574', title=VOD_TITLE, created='2026-12-25T10:41:47Z',
             length=8718, thumb=PROCESSING):
    return {
        'id': video_id, 'title': title, 'createdAt': created, 'lengthSeconds': length,
        'previewThumbnailURL': thumb, 'game': {'name': 'Grand Theft Auto V'},
    }


class ParseTest(unittest.TestCase):
    def test_live_with_its_archive_vod_is_one_item(self):
        parsed = tw.parse_gql(gql_payload(stream_node(), [vod_node()]))
        self.assertEqual(parsed['login'], LOGIN)
        entries = tw.build_items(parsed)
        self.assertEqual(len(entries), 1)
        e = entries[0]
        self.assertEqual(e['id'], 'tw_2968356574')
        self.assertTrue(e['isLive'])
        # 방송 중 제목은 생방 제목, 썸네일은 처리 전 VOD 대신 생방 미리보기.
        self.assertEqual(e['title'], LIVE_TITLE)
        self.assertEqual(e['thumb'], LIVE_PREVIEW)
        self.assertEqual(e['duration'], '')
        # 방송 중에는 채널 페이지로 간다.
        self.assertEqual(e['url'], f'https://www.twitch.tv/{LOGIN}')

    def test_created_at_is_converted_to_kst(self):
        parsed = tw.parse_gql(gql_payload(stream_node(), [vod_node()]))
        e = tw.build_items(parsed)[0]
        self.assertEqual((e['created_at'].strftime('%Y-%m-%d'), e['created_at'].strftime('%H:%M')),
                         ('2026-12-25', '19:41'))
        self.assertEqual(e['created_at'].isoformat(), '2026-12-25T19:41:47+09:00')

    def test_kst_midnight_rollover(self):
        parsed = tw.parse_gql(gql_payload(None, [vod_node(created='2026-12-25T15:30:00Z')]))
        e = tw.build_items(parsed)[0]
        self.assertEqual((e['created_at'].strftime('%Y-%m-%d'), e['created_at'].strftime('%H:%M')),
                         ('2026-12-26', '00:30'))

    def test_finished_vod_gets_duration_and_vod_thumb(self):
        parsed = tw.parse_gql(gql_payload(None, [vod_node(thumb=VOD_THUMB)]))
        e = tw.build_items(parsed)[0]
        self.assertFalse(e['isLive'])
        self.assertEqual(e['duration'], '2:25:18')
        self.assertEqual(e['thumb'], VOD_THUMB)
        self.assertEqual(e['title'], VOD_TITLE)
        self.assertEqual(e['url'], 'https://www.twitch.tv/videos/2968356574')

    def test_processing_thumbnail_is_not_used(self):
        parsed = tw.parse_gql(gql_payload(None, [vod_node(thumb=PROCESSING)]))
        e = tw.build_items(parsed)[0]
        self.assertEqual(e['thumb'], '')
        item = tw.to_item(e)
        self.assertNotIn('thumb', item)

    def test_duration_formats(self):
        self.assertEqual(tw.format_duration(8718), '2:25:18')
        self.assertEqual(tw.format_duration(125), '2:05')
        self.assertEqual(tw.format_duration(0), '')
        self.assertEqual(tw.format_duration(None), '')

    def test_live_without_vod_gets_live_id(self):
        parsed = tw.parse_gql(gql_payload(stream_node(), []))
        entries = tw.build_items(parsed)
        self.assertEqual(len(entries), 1)
        e = entries[0]
        self.assertEqual(e['id'], 'tw_live_316893667313')
        self.assertEqual(e['url'], f'https://www.twitch.tv/{LOGIN}')
        self.assertTrue(e['isLive'])
        self.assertEqual(e['thumb'], LIVE_PREVIEW)
        self.assertEqual((e['created_at'].strftime('%Y-%m-%d'), e['created_at'].strftime('%H:%M')),
                         ('2026-12-25', '19:41'))

    def test_stream_does_not_match_a_distant_vod(self):
        parsed = tw.parse_gql(gql_payload(
            stream_node(), [vod_node(created='2026-12-25T10:00:00Z', thumb=VOD_THUMB)]))
        entries = tw.build_items(parsed)
        self.assertEqual({e['id'] for e in entries},
                         {'tw_live_316893667313', 'tw_2968356574'})
        by_id = {e['id']: e for e in entries}
        self.assertTrue(by_id['tw_live_316893667313']['isLive'])
        self.assertFalse(by_id['tw_2968356574']['isLive'])
        self.assertEqual(by_id['tw_2968356574']['duration'], '2:25:18')

    def test_unknown_user_or_error_returns_none(self):
        self.assertIsNone(tw.parse_gql({'data': {'user': None}}))
        self.assertIsNone(tw.parse_gql([]))
        self.assertIsNone(tw.parse_gql({'errors': [{'message': 'boom'}]}))
        self.assertIsNone(tw.parse_gql(None))

    def test_single_object_payload_is_accepted(self):
        parsed = tw.parse_gql(gql_payload(stream_node(), [vod_node()], wrap_list=False))
        self.assertEqual(len(tw.build_items(parsed)), 1)

    def test_html_entities_and_whitespace_in_title_are_cleaned(self):
        parsed = tw.parse_gql(gql_payload(None, [vod_node(title='  A &amp; B\n  C  ')]))
        self.assertEqual(tw.build_items(parsed)[0]['title'], 'A & B C')


class ItemSchemaTest(unittest.TestCase):
    def test_to_item_matches_twitcasting_shape(self):
        parsed = tw.parse_gql(gql_payload(stream_node(), [vod_node()]))
        it = tw.to_item(tw.build_items(parsed)[0])
        self.assertEqual(it['id'], 'tw_2968356574')
        self.assertEqual(it['ch'], 'isumi')
        self.assertEqual(it['date'], '2026-12-25')
        self.assertEqual(it['time'], '19:41')
        self.assertEqual(it['pub'], '2026-12-25T19:41:47+09:00')
        self.assertEqual(it['url'], f'https://www.twitch.tv/{LOGIN}')
        self.assertEqual(it['manualUrl'], it['url'])
        self.assertTrue(it['manual'])
        self.assertEqual(it['kind'], 'stream')
        self.assertEqual(it['status'], 'raw')
        self.assertEqual(it['src'], 'twitch')
        self.assertTrue(it['isLive'])
        self.assertEqual(it['thumb'], LIVE_PREVIEW)
        self.assertEqual(it['duration'], '')


class MergeTest(unittest.TestCase):
    def setUp(self):
        self.youtube = {
            'id': 'IbEbHAD01YQ', 'ch': 'isumi', 'date': '2026-12-21', 'time': '01:17',
            'title': '유튜브 방송', 'status': 'raw', 'src': 'rss',
        }
        self.twitcast = {
            'id': 'tc_844387098', 'ch': 'isumi', 'date': '2026-12-22', 'time': '23:29',
            'title': '트위캐스 방송', 'manual': True,
            'manualUrl': 'https://twitcasting.tv/shiro_isumyan/movie/844387098',
            'src': 'twitcasting', 'isLive': False,
        }
        parsed = tw.parse_gql(gql_payload(stream_node(), [vod_node()]))
        self.live_item = tw.to_item(tw.build_items(parsed)[0])
        self.live_item['summary'] = '사용자가 남긴 메모'

    def test_new_items_are_added_without_touching_other_platforms(self):
        parsed = tw.parse_gql(gql_payload(None, [vod_node(thumb=VOD_THUMB)]))
        incoming = [tw.to_item(tw.build_items(parsed)[0])]
        items, added, updated = tw.merge_items([self.youtube, self.twitcast], incoming)
        self.assertEqual((added, updated), (1, 0))
        self.assertEqual(len(items), 3)
        self.assertEqual(len({it['id'] for it in items}), 3)
        by_id = {it['id']: it for it in items}
        self.assertEqual(by_id['IbEbHAD01YQ'], self.youtube)
        self.assertEqual(by_id['tc_844387098'], self.twitcast)

    def test_same_id_updates_in_place_and_keeps_extra_fields(self):
        parsed = tw.parse_gql(gql_payload(None, [vod_node(thumb=VOD_THUMB)]))
        incoming = [tw.to_item(tw.build_items(parsed)[0])]
        items, added, updated = tw.merge_items([self.youtube, self.live_item], incoming)
        self.assertEqual((added, updated), (0, 1))
        self.assertEqual(len(items), 2)
        item = [it for it in items if it['id'] == 'tw_2968356574'][0]
        self.assertFalse(item['isLive'])
        self.assertEqual(item['duration'], '2:25:18')
        self.assertEqual(item['thumb'], VOD_THUMB)
        self.assertEqual(item['summary'], '사용자가 남긴 메모')

    def test_second_run_is_idempotent(self):
        parsed = tw.parse_gql(gql_payload(stream_node(), [vod_node()]))
        incoming = [tw.to_item(tw.build_items(parsed)[0])]
        items, _, _ = tw.merge_items([self.youtube, self.live_item], incoming)
        again, added, updated = tw.merge_items(items, incoming)
        self.assertEqual((added, updated), (0, 0))
        self.assertEqual(again, items)

    def test_live_flag_drops_when_broadcast_disappears(self):
        items, added, updated = tw.merge_items([self.youtube, self.live_item], [])
        self.assertEqual((added, updated), (0, 1))
        item = [it for it in items if it['id'] == 'tw_2968356574'][0]
        self.assertFalse(item['isLive'])

    def test_live_duration_is_not_cleared(self):
        old = dict(self.live_item, duration='2:25:18')
        parsed = tw.parse_gql(gql_payload(stream_node(), [vod_node()]))
        incoming = [tw.to_item(tw.build_items(parsed)[0])]
        items, _, _ = tw.merge_items([old], incoming)
        self.assertEqual(items[0]['duration'], '2:25:18')

    def test_live_placeholder_is_continued_by_its_vod(self):
        parsed = tw.parse_gql(gql_payload(stream_node(), []))
        live_only = tw.to_item(tw.build_items(parsed)[0])
        live_only['summary'] = '메모'
        self.assertEqual(live_only['id'], 'tw_live_316893667313')
        parsed = tw.parse_gql(gql_payload(None, [vod_node(thumb=VOD_THUMB)]))
        incoming = [tw.to_item(tw.build_items(parsed)[0])]
        items, added, updated = tw.merge_items([self.youtube, live_only], incoming)
        self.assertEqual((added, updated), (0, 1))
        self.assertEqual(len(items), 2)
        twitch = [it for it in items if it['id'].startswith('tw_')]
        self.assertEqual(len(twitch), 1)
        self.assertEqual(twitch[0]['id'], 'tw_2968356574')
        self.assertFalse(twitch[0]['isLive'])
        self.assertEqual(twitch[0]['duration'], '2:25:18')
        self.assertEqual(twitch[0]['summary'], '메모')

    def _placeholder(self, stream_id='316893667313'):
        parsed = tw.parse_gql(gql_payload(stream_node(stream_id=stream_id), []))
        return tw.to_item(tw.build_items(parsed)[0])

    def _vod(self, created='2026-12-25T10:41:47Z', thumb=None):
        node = vod_node(created=created, thumb=thumb if thumb is not None else vod_thumb())
        parsed = tw.parse_gql(gql_payload(None, [node]))
        return tw.to_item(tw.build_items(parsed)[0])

    def test_leftover_live_placeholder_is_removed_when_vod_card_exists(self):
        # 12/26 방송 — VOD 카드(tw_2969331623)와 자리표시자(tw_live_316975097459)가
        # 파일에 둘 다 있던 상태에서 VOD 카드만 다시 들어와도 자리표시자를 지운다.
        placeholder = self._placeholder()
        vod = self._vod()
        items, added, updated = tw.merge_items([self.youtube, vod, placeholder], [vod])
        self.assertEqual((added, updated), (0, 1))
        self.assertEqual([it['id'] for it in items if it['id'].startswith('tw_')], ['tw_2968356574'])
        self.assertEqual(len(items), 2)

    def test_placeholder_removed_by_thumb_stream_id_even_when_pub_is_far(self):
        placeholder = self._placeholder()
        vod = self._vod(created='2026-12-25T12:00:00Z')   # 2시간 뒤 VOD — 시각은 멀어도 썸네일 스트림 ID 같음
        self.assertTrue(vod['thumb'].find('316893667313') >= 0)
        items, added, updated = tw.merge_items([placeholder, vod], [vod])
        self.assertEqual((added, updated), (0, 1))
        self.assertEqual([it['id'] for it in items], ['tw_2968356574'])

    def test_placeholder_removed_by_pub_proximity_without_stream_id_thumb(self):
        placeholder = self._placeholder()
        vod = self._vod(thumb=PROCESSING)   # 처리 중 썸네일은 비워 둔다 → 시각으로만 대응
        self.assertNotIn('thumb', vod)
        items, added, updated = tw.merge_items([placeholder, vod], [vod])
        self.assertEqual([it['id'] for it in items], ['tw_2968356574'])

    def test_placeholder_for_another_broadcast_is_kept(self):
        placeholder = self._placeholder()
        vod = self._vod(created='2026-12-25T11:01:47Z', thumb=vod_thumb('399999999999'))
        items, _, _ = tw.merge_items([placeholder, vod], [vod])
        self.assertEqual({it['id'] for it in items}, {'tw_live_316893667313', 'tw_2968356574'})

    def test_thumb_stream_id_needs_digit_boundary(self):
        placeholder = self._placeholder()
        # 다른 스트림 ID 안에 우연히 같은 숫자열이 들어 있어도 같은 방송으로 보지 않는다.
        vod = self._vod(created='2026-12-25T11:01:47Z', thumb=vod_thumb('1316893667313'))
        items, _, _ = tw.merge_items([placeholder, vod], [vod])
        self.assertEqual({it['id'] for it in items}, {'tw_live_316893667313', 'tw_2968356574'})

    def test_placeholder_memo_moves_to_vod_card_before_removal(self):
        placeholder = self._placeholder()
        placeholder['summary'] = '내 메모'
        vod = self._vod()
        items, _, _ = tw.merge_items([placeholder, vod], [vod])
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]['id'], 'tw_2968356574')
        self.assertEqual(items[0]['summary'], '내 메모')
        # VOD 카드에 이미 메모가 있으면 그걸 유지한다.
        placeholder2 = self._placeholder()
        placeholder2['summary'] = '자리표시자 메모'
        vod2 = dict(vod, summary='VOD 메모')
        items2, _, _ = tw.merge_items([placeholder2, vod2], [vod2])
        self.assertEqual(items2[0]['summary'], 'VOD 메모')

    def test_same_run_both_cards_then_next_run_removes_placeholder(self):
        placeholder = self._placeholder()   # 이번 생방(isLive)
        vod = self._vod()
        items, added, _ = tw.merge_items([], [vod, placeholder])
        # 같은 실행에 생방 자리표시자와 VOD 가 함께 들어오면 이번 생방 표시는 남긴다.
        self.assertEqual({it['id'] for it in items}, {'tw_live_316893667313', 'tw_2968356574'})
        # 다음 실행에서 생방이 끝나고 VOD 만 들어오면 자리표시자를 지운다.
        items, added, updated = tw.merge_items(items, [vod])
        self.assertEqual((added, updated), (0, 1))
        self.assertEqual([it['id'] for it in items], ['tw_2968356574'])
        again, added, updated = tw.merge_items(items, [vod])
        self.assertEqual((added, updated), (0, 0))
        self.assertEqual(again, items)


class MainSafetyTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.data = Path(self.tmp.name) / 'data'
        (self.data / 'channels').mkdir(parents=True)
        self.channel = {
            'id': 'isumi',
            'items': [
                {'id': 'IbEbHAD01YQ', 'ch': 'isumi', 'date': '2026-12-21', 'time': '01:17',
                 'title': '유튜브 방송', 'status': 'raw', 'src': 'rss'},
            ],
        }
        (self.data / 'channels' / 'isumi.json').write_text(
            json.dumps(self.channel, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        (self.data / 'channels.json').write_text(json.dumps({
            'updated': '2026-12-25T22:00:00+09:00',
            'channels': [{'id': 'isumi', 'name': '시로세 이스미', 'twitch': LOGIN}],
        }, ensure_ascii=False, indent=1), encoding='utf-8')
        (self.data / 'manifest.json').write_text(json.dumps({
            'updated': '2026-12-25T22:00:00+09:00',
            'generated': '2026-12-25T22:00:00+09:00',
            'total': 1,
            'channels': {'isumi': {'name': '시로세 이스미', 'count': 1}},
            'guests': {},
        }, ensure_ascii=False), encoding='utf-8')
        self.patcher = mock.patch.object(tw, 'DATA', self.data)
        self.patcher.start()
        self.warn_patch = mock.patch.object(tw, 'warn')
        self.warn = self.warn_patch.start()

    def tearDown(self):
        self.warn_patch.stop()
        self.patcher.stop()
        self.tmp.cleanup()

    def snapshot(self):
        return ((self.data / 'channels' / 'isumi.json').read_text(encoding='utf-8'),
                (self.data / 'manifest.json').read_text(encoding='utf-8'),
                (self.data / 'channels.json').read_text(encoding='utf-8'))

    def test_channels_json_twitch_field_selects_target(self):
        self.assertEqual(tw.load_targets(), [('isumi', LOGIN)])

    def test_missing_twitch_field_falls_back_to_default_login(self):
        (self.data / 'channels.json').write_text(json.dumps({
            'updated': '', 'channels': [{'id': 'isumi', 'name': '시로세 이스미'}],
        }, ensure_ascii=False), encoding='utf-8')
        self.assertEqual(tw.load_targets(), [('isumi', LOGIN)])

    def test_fetch_failure_keeps_files_and_exits_zero(self):
        before = self.snapshot()
        with mock.patch.object(tw, 'fetch_gql', side_effect=urllib.error.URLError('down')):
            self.assertEqual(tw.main([]), 0)
        self.assertEqual(self.snapshot(), before)
        self.warn.assert_called()

    def test_unknown_user_keeps_files(self):
        before = self.snapshot()
        with mock.patch.object(tw, 'fetch_gql', return_value={'data': {'user': None}}):
            self.assertEqual(tw.main([]), 0)
        self.assertEqual(self.snapshot(), before)

    def test_empty_response_does_not_drop_live_item(self):
        parsed = tw.parse_gql(gql_payload(stream_node(), []))
        live = tw.to_item(tw.build_items(parsed)[0])
        doc = {'id': 'isumi', 'items': self.channel['items'] + [live]}
        (self.data / 'channels' / 'isumi.json').write_text(
            json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        before = self.snapshot()
        with mock.patch.object(tw, 'fetch_gql', return_value=gql_payload(None, [])):
            self.assertEqual(tw.main([]), 0)
        self.assertEqual(self.snapshot(), before)

    def test_success_updates_channel_and_manifest_idempotently(self):
        payload = gql_payload(stream_node(), [vod_node()])
        with mock.patch.object(tw, 'fetch_gql', return_value=payload):
            self.assertEqual(tw.main([]), 0)
            saved = json.loads((self.data / 'channels' / 'isumi.json').read_text(encoding='utf-8'))
            ids = [it['id'] for it in saved['items']]
            self.assertEqual(len(ids), len(set(ids)))
            self.assertEqual(set(ids), {'IbEbHAD01YQ', 'tw_2968356574'})
            twitch = [it for it in saved['items'] if it['id'] == 'tw_2968356574'][0]
            self.assertTrue(twitch['isLive'])
            self.assertEqual(twitch['src'], 'twitch')
            self.assertEqual(twitch['date'], '2026-12-25')
            self.assertEqual(twitch['time'], '19:41')
            manifest = json.loads((self.data / 'manifest.json').read_text(encoding='utf-8'))
            self.assertEqual(manifest['channels']['isumi']['count'], 2)
            self.assertEqual(manifest['total'], 2)
            snap = self.snapshot()
            self.assertEqual(tw.main([]), 0)
            self.assertEqual(self.snapshot(), snap)

    def test_stream_end_turns_live_off_and_fills_duration(self):
        with mock.patch.object(tw, 'fetch_gql', return_value=gql_payload(stream_node(), [vod_node()])):
            self.assertEqual(tw.main([]), 0)
        ended = gql_payload(None, [vod_node(thumb=VOD_THUMB, length=9000, title=LIVE_TITLE)])
        with mock.patch.object(tw, 'fetch_gql', return_value=ended):
            self.assertEqual(tw.main([]), 0)
        saved = json.loads((self.data / 'channels' / 'isumi.json').read_text(encoding='utf-8'))
        twitch = [it for it in saved['items'] if it['id'] == 'tw_2968356574'][0]
        self.assertFalse(twitch['isLive'])
        self.assertEqual(twitch['duration'], '2:30:00')
        self.assertEqual(twitch['thumb'], VOD_THUMB)
        self.assertEqual(twitch['url'], 'https://www.twitch.tv/videos/2968356574')
        self.assertEqual(twitch['manualUrl'], 'https://www.twitch.tv/videos/2968356574')

    def test_dry_run_writes_nothing(self):
        before = self.snapshot()
        with mock.patch.object(tw, 'fetch_gql', return_value=gql_payload(stream_node(), [vod_node()])):
            self.assertEqual(tw.main(['--dry-run']), 0)
        self.assertEqual(self.snapshot(), before)

    def test_stale_manifest_count_is_fixed_even_without_item_changes(self):
        manifest = json.loads((self.data / 'manifest.json').read_text(encoding='utf-8'))
        manifest['channels']['isumi']['count'] = 0
        manifest['total'] = 0
        (self.data / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False),
                                                 encoding='utf-8')
        with mock.patch.object(tw, 'fetch_gql', return_value=gql_payload(None, [])):
            self.assertEqual(tw.main([]), 0)
        fixed = json.loads((self.data / 'manifest.json').read_text(encoding='utf-8'))
        self.assertEqual(fixed['channels']['isumi']['count'], 1)
        self.assertEqual(fixed['total'], 1)

    def test_existing_duplicate_live_placeholder_is_cleaned_on_next_sync(self):
        placeholder = tw.to_item(tw.build_items(tw.parse_gql(gql_payload(stream_node(), [])))[0])
        payload = gql_payload(None, [vod_node(thumb=vod_thumb(), title=LIVE_TITLE)])
        vod = tw.to_item(tw.build_items(tw.parse_gql(payload))[0])
        doc = {'id': 'isumi', 'items': self.channel['items'] + [vod, placeholder]}
        (self.data / 'channels' / 'isumi.json').write_text(
            json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        with mock.patch.object(tw, 'fetch_gql', return_value=payload):
            self.assertEqual(tw.main([]), 0)
        saved = json.loads((self.data / 'channels' / 'isumi.json').read_text(encoding='utf-8'))
        ids = [it['id'] for it in saved['items']]
        self.assertEqual(set(ids), {'IbEbHAD01YQ', 'tw_2968356574'})
        manifest = json.loads((self.data / 'manifest.json').read_text(encoding='utf-8'))
        self.assertEqual(manifest['channels']['isumi']['count'], 2)
        self.assertEqual(manifest['total'], 2)
        snap = self.snapshot()
        with mock.patch.object(tw, 'fetch_gql', return_value=payload):
            self.assertEqual(tw.main([]), 0)
        self.assertEqual(self.snapshot(), snap)


if __name__ == '__main__':
    unittest.main()
