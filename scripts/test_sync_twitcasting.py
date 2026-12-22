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
         live=False, can_play=True, duration='', thumb_src='https://example.test/x.jpg',
         thumb_attr='src'):
    status = ('<div class="tw-movie-thumbnail2-badges"><span class="tw-movie-thumbnail2-badge" '
              'data-status="live">LIVE</span></div>') if live else \
             '<div class="tw-movie-thumbnail2-badges"></div>'
    dur = f'<span class="tw-movie-thumbnail2-duration">{duration}</span>' if duration else ''
    if thumb_src is None:
        img = ''
    elif thumb_attr == 'data-src':
        img = (f'<img class="tw-movie-thumbnail2-image" src="data:image/gif;base64,R0lGOD" '
               f'data-src="{thumb_src}" title="2026/12/22 23:29:17">')
    else:
        img = (f'<img class="tw-movie-thumbnail2-image" src="{thumb_src}" '
               f'title="2026/12/22 23:29:17">')
    return (
        f'<a class="tw-movie-thumbnail2" href="/shiro_isumyan/movie/{movie_id}">'
        f'<div class="tw-movie-thumbnail2-image-wrapper" data-can-play="{str(can_play).lower()}">'
        f'{img}'
        f'{dur}{status}</div>'
        f'<div class="tw-movie-thumbnail2-meta">'
        f'<span class="tw-movie-thumbnail2-title"><span class="tw-movie-thumbnail2-title-text">{title_text}</span></span>'
        f'<span class="tw-movie-thumbnail2-label">{label}</span>'
        f'<time class="tw-movie-thumbnail2-date" datetime="{dt_attr}">2026/12/22 23:29:17</time>'
        f'</div></a>'
    )


# 이미지 시그니처만 맞춘 가짜 바이트(검증 크기 512B 이상).
JPEG_BYTES = b'\xff\xd8\xff\xe0' + b'0' * 600
PNG_BYTES = b'\x89PNG\r\n\x1a\n' + b'0' * 600
WEBP_BYTES = b'RIFF\x00\x00\x00\x00WEBP' + b'0' * 600
HTML_BYTES = b'<!DOCTYPE html><html><body>error</body></html>' + b' ' * 600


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

    def test_card_thumbnail_url_extracted(self):
        m = tw.parse_show_html(LIVE_CARD)[0]
        self.assertEqual(m['thumb_url'], 'https://example.test/x.jpg')

    def test_lazy_data_src_is_used_when_src_is_placeholder(self):
        html = card('837869981', '夏の歌枠', thumb_src='https://image.test/t-2.jpg', thumb_attr='data-src')
        self.assertEqual(tw.parse_show_html(html)[0]['thumb_url'], 'https://image.test/t-2.jpg')

    def test_card_without_image_has_empty_thumb_url(self):
        html = card('837869981', '夏の歌枠', thumb_src=None)
        m = tw.parse_show_html(html)[0]
        self.assertEqual(m['thumb_url'], '')
        self.assertEqual(tw.extract_thumb_url('<a class="tw-movie-thumbnail2"></a>'), '')

    def test_duplicate_movie_keeps_thumbnail_url(self):
        without_thumb = card('844387098', '誕生日カウントダウンをする不憫な男&nbsp;', '笑顔。',
                             live=True, thumb_src=None)
        movies = tw.parse_show_html(without_thumb + LIVE_CARD)
        self.assertEqual(movies[0]['thumb_url'], 'https://example.test/x.jpg')

    def test_parse_og_image_prefers_og_over_twitter(self):
        page = ('<meta name="twitter:image" content="https://twitcasting.tv/shiro_isumyan/twimage/1">'
                '<meta property="og:image" content="https://imagegw03.twitcasting.tv/x/abc-2.jpg"/>')
        self.assertEqual(tw.parse_og_image(page),
                         'https://imagegw03.twitcasting.tv/x/abc-2.jpg')
        self.assertEqual(tw.parse_og_image(
            '<meta name="twitter:image" content="https://twitcasting.tv/twimage/1">'),
            'https://twitcasting.tv/twimage/1')
        self.assertEqual(tw.parse_og_image(''), '')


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
        # thumb 는 실제 이미지를 받았을 때만 붙고, thumb_url 은 항목 스키마에 넣지 않는다.
        self.assertNotIn('thumb', it)
        self.assertNotIn('thumb_url', it)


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

    def test_existing_thumb_field_is_preserved(self):
        old = dict(self.live_item, thumb='./data/assets/thumbs/tc_844387098.jpg')
        movies = tw.parse_show_html(LIVE_CARD)
        items, added, updated = tw.merge_movies([old], movies)
        self.assertEqual((added, updated), (0, 0))
        self.assertEqual(items[0]['thumb'], './data/assets/thumbs/tc_844387098.jpg')


class ThumbnailTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.data = Path(self.tmp.name) / 'data'
        (self.data / 'channels').mkdir(parents=True)
        self.patch_data = mock.patch.object(tw, 'DATA', self.data)
        self.patch_data.start()
        self.warn_patch = mock.patch.object(tw, 'warn')
        self.warn = self.warn_patch.start()
        self.movies = tw.parse_show_html(LIVE_CARD)
        self.items = [tw.to_item(m) for m in self.movies]
        self.thumbs = self.data / 'assets' / 'thumbs'

    def tearDown(self):
        self.warn_patch.stop()
        self.patch_data.stop()
        self.tmp.cleanup()

    def test_candidates_prefer_full_size_over_small_card_thumb(self):
        self.assertEqual(
            tw.thumbnail_candidates('https://imagegw03.twitcasting.tv/x/3254531a-2-s.jpg'),
            ['https://imagegw03.twitcasting.tv/x/3254531a-2.jpg',
             'https://imagegw03.twitcasting.tv/x/3254531a-2-s.jpg'])
        self.assertEqual(tw.thumbnail_candidates('https://example.test/x.jpg'),
                         ['https://example.test/x.jpg'])
        self.assertEqual(tw.thumbnail_candidates(''), [])
        self.assertEqual(tw.thumbnail_candidates('https://twitcasting.tv/img/noimage.png'), [])
        self.assertEqual(tw.thumbnail_candidates('data:image/gif;base64,AAAA'), [])

    def test_validate_thumbnail_checks_magic_type_and_size(self):
        self.assertEqual(tw.validate_thumbnail(JPEG_BYTES, 'image/jpeg'), ('jpg', ''))
        self.assertEqual(tw.validate_thumbnail(PNG_BYTES, 'image/png'), ('png', ''))
        self.assertEqual(tw.validate_thumbnail(WEBP_BYTES, 'image/webp'), ('webp', ''))
        self.assertEqual(tw.validate_thumbnail(JPEG_BYTES, 'application/octet-stream')[0], 'jpg')
        self.assertIsNone(tw.validate_thumbnail(b'', 'image/jpeg')[0])
        self.assertIsNone(tw.validate_thumbnail(b'\xff\xd8\xff\xe0abc', 'image/jpeg')[0])
        self.assertIsNone(tw.validate_thumbnail(HTML_BYTES, 'text/html')[0])
        kind, reason = tw.validate_thumbnail(HTML_BYTES, '')
        self.assertIsNone(kind)
        self.assertIn('HTML', reason)
        self.assertIsNone(tw.validate_thumbnail(JPEG_BYTES + b'0' * tw.THUMB_MAX_BYTES,
                                                'image/jpeg')[0])

    def test_existing_thumb_field_skips_download(self):
        items = [dict(self.items[0], thumb='./data/assets/thumbs/tc_844387098.jpg')]
        with mock.patch.object(tw, 'fetch_thumb_bytes') as fetch, \
             mock.patch.object(tw, 'fetch_movie_og_image') as og:
            out, stats = tw.prepare_thumbnails(items, self.movies)
        fetch.assert_not_called()
        og.assert_not_called()
        self.assertEqual(out[0]['thumb'], './data/assets/thumbs/tc_844387098.jpg')
        self.assertEqual((stats['skipped'], stats['downloaded'], stats['adopted']), (1, 0, 0))
        self.assertFalse(self.thumbs.exists())

    def test_existing_local_file_is_adopted_and_never_overwritten(self):
        self.thumbs.mkdir(parents=True)
        manual = self.thumbs / 'tc_844387098.jpg'
        manual.write_bytes(b'MANUAL-THUMB')
        with mock.patch.object(tw, 'fetch_thumb_bytes') as fetch, \
             mock.patch.object(tw, 'fetch_movie_og_image') as og:
            out, stats = tw.prepare_thumbnails(self.items, self.movies)
        fetch.assert_not_called()
        og.assert_not_called()
        self.assertEqual(manual.read_bytes(), b'MANUAL-THUMB')
        self.assertEqual(out[0]['thumb'], './data/assets/thumbs/tc_844387098.jpg')
        self.assertEqual((stats['adopted'], stats['downloaded']), (1, 0))

    def test_downloads_image_saves_file_and_sets_thumb(self):
        calls = []

        def fake(url, timeout=tw.THUMB_TIMEOUT):
            calls.append(url)
            return JPEG_BYTES, 'image/jpeg'

        with mock.patch.object(tw, 'fetch_thumb_bytes', side_effect=fake):
            out, stats = tw.prepare_thumbnails(self.items, self.movies)
        self.assertEqual(calls, ['https://example.test/x.jpg'])
        self.assertEqual(stats['downloaded'], 1)
        self.assertEqual(out[0]['thumb'], './data/assets/thumbs/tc_844387098.jpg')
        saved = self.thumbs / 'tc_844387098.jpg'
        self.assertTrue(saved.is_file())
        self.assertEqual(saved.read_bytes(), JPEG_BYTES)
        self.warn.assert_not_called()

    def test_small_card_thumb_falls_back_to_original_url(self):
        html = card('837869981', '夏の歌枠', thumb_src='https://image.test/abc-2-s.jpg')
        movies = tw.parse_show_html(html)
        items = [tw.to_item(movies[0])]
        calls = []

        def fake(url, timeout=tw.THUMB_TIMEOUT):
            calls.append(url)
            if url == 'https://image.test/abc-2.jpg':
                raise urllib.error.HTTPError(url, 404, 'Not Found', {}, None)
            return JPEG_BYTES, 'image/jpeg'

        with mock.patch.object(tw, 'fetch_thumb_bytes', side_effect=fake):
            out, stats = tw.prepare_thumbnails(items, movies)
        self.assertEqual(calls, ['https://image.test/abc-2.jpg', 'https://image.test/abc-2-s.jpg'])
        self.assertEqual(stats['downloaded'], 1)
        self.assertEqual(out[0]['thumb'], './data/assets/thumbs/tc_837869981.jpg')
        self.assertTrue((self.thumbs / 'tc_837869981.jpg').is_file())

    def test_html_response_is_rejected_non_fatally(self):
        before = dict(self.items[0])
        with mock.patch.object(tw, 'fetch_thumb_bytes', return_value=(HTML_BYTES, 'text/html')):
            out, stats = tw.prepare_thumbnails(self.items, self.movies)
        self.assertEqual(stats['downloaded'], 0)
        self.assertEqual(stats['failed'], 1)
        self.assertEqual(out[0], before)
        self.assertNotIn('thumb', out[0])
        self.assertFalse((self.thumbs / 'tc_844387098.jpg').exists())
        self.warn.assert_called_once()

    def test_download_error_is_non_fatal(self):
        before = dict(self.items[0])
        with mock.patch.object(tw, 'fetch_thumb_bytes',
                               side_effect=urllib.error.URLError('down')):
            out, stats = tw.prepare_thumbnails(self.items, self.movies)
        self.assertEqual((stats['downloaded'], stats['failed']), (0, 1))
        self.assertEqual(out[0], before)
        self.warn.assert_called_once()

    def test_missing_card_thumb_falls_back_to_movie_page_og_image(self):
        html = card('837869981', '夏の歌枠', thumb_src=None)
        movies = tw.parse_show_html(html)
        items = [tw.to_item(movies[0])]
        with mock.patch.object(tw, 'fetch_movie_og_image',
                               return_value='https://image.test/og-full.jpg') as og, \
             mock.patch.object(tw, 'fetch_thumb_bytes',
                               return_value=(PNG_BYTES, 'image/png')) as fetch:
            out, stats = tw.prepare_thumbnails(items, movies)
        og.assert_called_once()
        self.assertEqual(og.call_args[0][0], '837869981')
        fetch.assert_called_once_with('https://image.test/og-full.jpg')
        self.assertEqual(stats['downloaded'], 1)
        self.assertTrue((self.thumbs / 'tc_837869981.png').is_file())
        self.assertEqual(out[0]['thumb'], './data/assets/thumbs/tc_837869981.png')

    def test_dry_run_does_not_download_or_write(self):
        with mock.patch.object(tw, 'fetch_thumb_bytes') as fetch:
            out, stats = tw.prepare_thumbnails(self.items, self.movies, dry_run=True)
        fetch.assert_not_called()
        self.assertEqual(stats['downloaded'], 0)
        self.assertNotIn('thumb', out[0])
        self.assertFalse(self.thumbs.exists())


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
        self.warn_patch = mock.patch.object(tw, 'warn')
        self.warn = self.warn_patch.start()
        # 기본은 썸네일 네트워크 실패 — 실제 요청 없이 non-fatal 경로를 탄다.
        self.thumb_patch = mock.patch.object(
            tw, 'fetch_thumb_bytes', side_effect=urllib.error.URLError('no thumb net'))
        self.thumb_fetch = self.thumb_patch.start()

    def tearDown(self):
        self.thumb_patch.stop()
        self.warn_patch.stop()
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
        self.assertFalse((self.data / 'assets').exists())

    def test_main_saves_new_thumbnail_and_keeps_manual_one_untouched(self):
        thumbs = self.data / 'assets' / 'thumbs'
        thumbs.mkdir(parents=True)
        manual = thumbs / 'tc_844387098.jpg'
        manual.write_bytes(b'MANUAL-THUMB')
        ended = card('844387098', '誕生日カウントダウンをする不憫な男&nbsp;', '笑顔。',
                     live=False, duration='2:10:00')
        page = ended + VOD_CARD
        calls = []

        def fake(url, timeout=tw.THUMB_TIMEOUT):
            calls.append(url)
            return JPEG_BYTES, 'image/jpeg'

        self.thumb_fetch.side_effect = fake
        with mock.patch.object(tw, 'fetch_show_html', return_value=page):
            self.assertEqual(tw.main([]), 0)
            saved = json.loads((self.data / 'channels' / 'isumi.json').read_text(encoding='utf-8'))
            by_id = {it['id']: it for it in saved['items']}
            # 손으로 넣은 썸네일 파일은 그대로, 항목에는 파일 경로만 연결된다.
            self.assertEqual(manual.read_bytes(), b'MANUAL-THUMB')
            self.assertEqual(by_id['tc_844387098']['thumb'],
                             './data/assets/thumbs/tc_844387098.jpg')
            # 새 방송은 썸네일을 받아 저장한다.
            self.assertEqual(by_id['tc_837869981']['thumb'],
                             './data/assets/thumbs/tc_837869981.jpg')
            self.assertEqual((thumbs / 'tc_837869981.jpg').read_bytes(), JPEG_BYTES)
            self.assertEqual(calls, ['https://example.test/x.jpg'])
            # 같은 결과로 다시 돌면 새로 받지 않고 파일·JSON 그대로.
            snap = self.snapshot()
            self.assertEqual(tw.main([]), 0)
            self.assertEqual(self.snapshot(), snap)
            self.assertEqual(calls, ['https://example.test/x.jpg'])

    def test_thumbnail_failure_still_upserts_item_without_thumb(self):
        with mock.patch.object(tw, 'fetch_show_html', return_value=VOD_CARD):
            self.assertEqual(tw.main([]), 0)
        saved = json.loads((self.data / 'channels' / 'isumi.json').read_text(encoding='utf-8'))
        by_id = {it['id']: it for it in saved['items']}
        self.assertIn('tc_837869981', by_id)
        self.assertNotIn('thumb', by_id['tc_837869981'])
        self.assertFalse((self.data / 'assets' / 'thumbs').exists())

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
