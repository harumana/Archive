#!/usr/bin/env python3
"""트위캐스 수집 테스트 — 카드 파싱 · id 기준 upsert · 실패 시 기존 파일 유지.

실행: python3 scripts/test_sync_twitcasting.py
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

import collector_guard  # noqa: E402,F401  (sync-twitcasting 이 쓰는 모듈)

spec = importlib.util.spec_from_file_location('sync_twitcasting', HERE / 'sync-twitcasting.py')
tw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tw)


def card(movie_id, title_text, label='', dt_attr='Tue, 22 Dec 2026 23:29:17 +0900',
         live=False, can_play=True, duration=''):
    status = ('<div class="tw-movie-thumbnail2-badges"><span class="tw-movie-thumbnail2-badge" '
              'data-status="live">LIVE</span></div>') if live else \
             '<div class="tw-movie-thumbnail2-badges"></div>'
    dur = f'<span class="tw-movie-thumbnail2-duration">{duration}</span>' if duration else ''
    return (
        f'<a class="tw-movie-thumbnail2" href="/shiro_isumyan/movie/{movie_id}">'
        f'<div class="tw-movie-thumbnail2-image-wrapper" data-can-play="{str(can_play).lower()}">'
        f'<img class="tw-movie-thumbnail2-image" src="https://example.test/x.jpg" title="2026/12/22 23:29:17">'
        f'{dur}{status}</div>'
        f'<div class="tw-movie-thumbnail2-meta">'
        f'<span class="tw-movie-thumbnail2-title"><span class="tw-movie-thumbnail2-title-text">{title_text}</span></span>'
        f'<span class="tw-movie-thumbnail2-label">{label}</span>'
        f'<time class="tw-movie-thumbnail2-date" datetime="{dt_attr}">2026/12/22 23:29:17</time>'
        f'</div></a>'
    )


LIVE_CARD = card('844387098', '誕生日カウントダウンをする不憫な男&nbsp;', '笑顔。', live=True)
VOD_CARD = card('837869981', '夏の歌枠', '', dt_attr='Wed, 08 Jul 2026 22:30:15 +0900',
                duration='1:56:17')
PRIVATE_CARD = card('844346553', '비공개 방송', '', live=False, can_play=False)


class ParseTest(unittest.TestCase):
    def test_live_card(self):
        movies = tw.parse_show_html(LIVE_CARD)
        self.assertEqual(len(movies), 1)
        m = movies[0]
        self.assertEqual(m['movie_id'], '844387098')
        self.assertEqual(m['title'], '誕生日カウントダウンをする不憫な男 笑顔。')
        self.assertEqual((m['date'], m['time']), ('2026-12-22', '23:29'))
        self.assertEqual(m['pub'], '2026-12-22T23:29:17+09:00')
        self.assertTrue(m['isLive'])
        self.assertEqual(m['duration'], '')

    def test_vod_card_has_no_live_and_keeps_duration(self):
        m = tw.parse_show_html(VOD_CARD)[0]
        self.assertFalse(m['isLive'])
        self.assertEqual(m['duration'], '1:56:17')
        self.assertEqual((m['date'], m['time']), ('2026-07-08', '22:30'))

    def test_private_card_is_skipped(self):
        self.assertEqual(tw.parse_show_html(PRIVATE_CARD), [])

    def test_duplicate_movie_keeps_live_marker(self):
        page = VOD_CARD.replace('837869981', '844387098') + LIVE_CARD
        movies = tw.parse_show_html(page)
        self.assertEqual(len(movies), 1)
        self.assertTrue(movies[0]['isLive'])

    def test_empty_or_broken_page_returns_no_movies(self):
        self.assertEqual(tw.parse_show_html(''), [])
        self.assertEqual(tw.parse_show_html('<html><body>maintenance</body></html>'), [])


class ItemSchemaTest(unittest.TestCase):
    def test_to_item_schema(self):
        m = tw.parse_show_html(LIVE_CARD)[0]
        it = tw.to_item(m)
        self.assertEqual(it['id'], 'tc_844387098')
        self.assertEqual(it['ch'], 'isumi')
        self.assertEqual(it['url'], 'https://twitcasting.tv/shiro_isumyan/movie/844387098')
        self.assertEqual(it['manualUrl'], it['url'])
        self.assertTrue(it['manual'])
        self.assertEqual(it['src'], 'twitcasting')
        self.assertEqual(it['kind'], 'stream')
        self.assertEqual(it['status'], 'raw')
        self.assertTrue(it['isLive'])


class MergeTest(unittest.TestCase):
    def setUp(self):
        self.youtube = {
            'id': 'IbEbHAD01YQ', 'ch': 'isumi', 'date': '2026-12-21', 'time': '01:17',
            'title': '유튜브 방송', 'status': 'raw', 'src': 'rss',
        }
        self.live_item = tw.to_item(tw.parse_show_html(LIVE_CARD)[0])
        self.live_item['summary'] = '사용자가 남긴 메모'  # 기존 항목의 다른 필드는 유지

    def test_same_id_updates_in_place_without_duplicate(self):
        ended = tw.parse_show_html(card(
            '844387098', '誕生日カウントダウンをする不憫な男&nbsp;', '笑顔。',
            dt_attr='Tue, 22 Dec 2026 23:29:17 +0900', live=False, duration='2:10:00'))[0]
        items, added, updated = tw.merge_movies([self.youtube, self.live_item], [ended])
        self.assertEqual((added, updated), (0, 1))
        self.assertEqual(len(items), 2)
        self.assertEqual(len({it['id'] for it in items}), len(items))
        tc = [it for it in items if it['id'] == 'tc_844387098'][0]
        self.assertFalse(tc['isLive'])
        self.assertEqual(tc['duration'], '2:10:00')
        self.assertEqual(tc['summary'], '사용자가 남긴 메모')
        self.assertEqual(items[[it['id'] for it in items].index('IbEbHAD01YQ')], self.youtube)

    def test_new_movie_is_added(self):
        movies = tw.parse_show_html(LIVE_CARD + VOD_CARD)
        items, added, updated = tw.merge_movies([self.youtube], movies)
        self.assertEqual((added, updated), (2, 0))
        self.assertEqual(len(items), 3)
        self.assertEqual({it['id'] for it in items},
                         {'IbEbHAD01YQ', 'tc_844387098', 'tc_837869981'})

    def test_live_item_absent_from_page_is_turned_off(self):
        items, added, updated = tw.merge_movies([self.youtube, self.live_item], [])
        self.assertEqual((added, updated), (0, 1))
        tc = [it for it in items if it['id'] == 'tc_844387098'][0]
        self.assertFalse(tc['isLive'])

    def test_live_duration_not_cleared(self):
        old = dict(self.live_item, duration='2:10:00')
        movies = tw.parse_show_html(LIVE_CARD)
        items, _, _ = tw.merge_movies([old], movies)
        self.assertEqual(items[0]['duration'], '2:10:00')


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
                tw.to_item(tw.parse_show_html(LIVE_CARD)[0]),
            ],
        }
        (self.data / 'channels' / 'isumi.json').write_text(
            json.dumps(self.channel, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        (self.data / 'channels.json').write_text(json.dumps({
            'updated': '2026-12-22T23:00:00+09:00',
            'channels': [{'id': 'isumi', 'name': '시로세 이스미'}],
        }, ensure_ascii=False), encoding='utf-8')
        (self.data / 'manifest.json').write_text(json.dumps({
            'updated': '2026-12-22T23:00:00+09:00',
            'generated': '2026-12-22T23:00:00+09:00',
            'total': 2,
            'channels': {'isumi': {'name': '시로세 이스미', 'count': 2}},
            'guests': {},
        }, ensure_ascii=False), encoding='utf-8')
        self.patcher = mock.patch.object(tw, 'DATA', self.data)
        self.patcher.start()

    def tearDown(self):
        self.patcher.stop()
        self.tmp.cleanup()

    def snapshot(self):
        return ((self.data / 'channels' / 'isumi.json').read_text(encoding='utf-8'),
                (self.data / 'manifest.json').read_text(encoding='utf-8'))

    def test_fetch_failure_keeps_files_and_exits_zero(self):
        before = self.snapshot()
        with mock.patch.object(tw, 'fetch_show_html', side_effect=urllib.error.URLError('down')):
            self.assertEqual(tw.main([]), 0)
        self.assertEqual(self.snapshot(), before)

    def test_parse_failure_keeps_files_and_exits_zero(self):
        before = self.snapshot()
        with mock.patch.object(tw, 'fetch_show_html', return_value='<html></html>'):
            self.assertEqual(tw.main([]), 0)
        self.assertEqual(self.snapshot(), before)

    def test_success_updates_channel_and_manifest_idempotently(self):
        ended = card('844387098', '誕生日カウントダウンをする不憫な男&nbsp;', '笑顔。',
                     live=False, duration='2:10:00')
        page = ended + VOD_CARD
        with mock.patch.object(tw, 'fetch_show_html', return_value=page):
            self.assertEqual(tw.main([]), 0)
            saved = json.loads((self.data / 'channels' / 'isumi.json').read_text(encoding='utf-8'))
            ids = [it['id'] for it in saved['items']]
            self.assertEqual(len(ids), len(set(ids)))
            self.assertEqual(set(ids), {'IbEbHAD01YQ', 'tc_844387098', 'tc_837869981'})
            tc = [it for it in saved['items'] if it['id'] == 'tc_844387098'][0]
            self.assertFalse(tc['isLive'])
            self.assertEqual(tc['duration'], '2:10:00')
            manifest = json.loads((self.data / 'manifest.json').read_text(encoding='utf-8'))
            self.assertEqual(manifest['channels']['isumi']['count'], 3)
            self.assertEqual(manifest['total'], 3)
            # 같은 결과로 다시 돌면 파일이 그대로다(반복 실행에도 중복·변경 없음).
            snap = self.snapshot()
            self.assertEqual(tw.main([]), 0)
            self.assertEqual(self.snapshot(), snap)

    def test_dry_run_writes_nothing(self):
        before = self.snapshot()
        with mock.patch.object(tw, 'fetch_show_html', return_value=VOD_CARD):
            self.assertEqual(tw.main(['--dry-run']), 0)
        self.assertEqual(self.snapshot(), before)

    def test_stale_manifest_count_is_fixed_even_without_item_changes(self):
        manifest = json.loads((self.data / 'manifest.json').read_text(encoding='utf-8'))
        manifest['channels']['isumi']['count'] = 1  # isumi.json 은 2건인데 1건으로 남음
        manifest['total'] = 1
        (self.data / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False),
                                                 encoding='utf-8')
        with mock.patch.object(tw, 'fetch_show_html', return_value=LIVE_CARD):
            self.assertEqual(tw.main([]), 0)
        fixed = json.loads((self.data / 'manifest.json').read_text(encoding='utf-8'))
        self.assertEqual(fixed['channels']['isumi']['count'], 2)
        self.assertEqual(fixed['total'], 2)


if __name__ == '__main__':
    unittest.main()
