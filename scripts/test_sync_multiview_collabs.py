#!/usr/bin/env python3
"""범용 멀티뷰 합방 자동 수집 테스트 — 매칭 규칙 · 오탐 가드 · duration 빈칸 워커 보완 ·
기존 묶음 보존/중복 방지 · 상태 파일 · 실데이터(2027-01-01 볼택션 4시점).

실행: python3 scripts/test_sync_multiview_collabs.py
"""
import copy
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import sync_multiview_collabs as m  # noqa: E402


# ── 합성 라이버·유닛 사전 ──────────────────────────────────────────────
def make_livers():
    def lv(key, ja, ko, en, yt, units=None, aliases=None, ko_short=None):
        d = {'key': key, 'ja': ja, 'ko': ko, 'en': en, 'yt': yt, 'units': units or [], 'aliases': aliases or []}
        if ko_short:
            d['koShort'] = ko_short
        return d

    livers = [
        lv('alpha', '天音アルファ', '아마네 알파', 'Amane Alpha', 'YT_ALPHA', ['u4']),
        lv('beta', '星川ベータ', '호시카와 베타', 'Hoshikawa Beta', 'YT_BETA', ['u4']),
        lv('gamma', '月城ガンマ', '츠키시로 감마', 'Tsukishiro Gamma', 'YT_GAMMA', ['u4']),
        lv('delta', '風見デルタ', '카자미 델타', 'Kazami Delta', 'YT_DELTA', ['u4']),
        lv('eps', '花園イプシロン', '하나조노 입실론', 'Hanazono Epsilon', 'YT_EPS', ['u4']),
        lv('zeta', '白鳥ゼータ', '시라토리 제타', 'Shiratori Zeta', 'YT_ZETA', []),
        lv('eta', '黒川イータ', '쿠로카와 이타', 'Kurokawa Eta', 'YT_ETA', []),
        lv('theta', '蒼井シータ', '아오이 시타', 'Aoi Theta', 'YT_THETA', ['u5']),
        lv('iota', '金森イオタ', '카나모리 이오타', 'Kanamori Iota', 'YT_IOTA', ['u5']),
        lv('kappa', '銀河カッパ', '긴가 카파', 'Ginga Kappa', 'YT_KAPPA', []),
        lv('lam', '一条ライ', '이치조 라이', 'Ichijo Rai', 'YT_LAM', []),
        lv('mu', '三角ミュー', '미카도 뮤', 'Mikado Mu', 'YT_MU', []),
    ]
    units = [
        {'key': 'u4', 'ja': 'U4', 'ko': '유포', 'en': 'U4', 'members': ['alpha', 'beta', 'gamma', 'delta'], 'yt': 'YT_U4'},
        {'key': 'u5', 'ja': 'U5', 'ko': '유파이브', 'en': 'U5', 'members': ['theta', 'iota', 'kappa', 'lam', 'mu'], 'yt': 'YT_U5'},
    ]
    return livers, units


def livers_runtime():
    livers, units = make_livers()
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / 'livers.json'
        p.write_text(json.dumps({'livers': livers, 'units': units}, ensure_ascii=False), encoding='utf-8')
        return m.load_livers(p)


def presets_runtime(ch_ids=('alpha', 'beta', 'gamma', 'delta', 'zeta', 'u4chan')):
    """프리셋 channels.json 메타 — 개인 라이버 6 + 유닛 채널 1."""
    yt_of = {'alpha': 'YT_ALPHA', 'beta': 'YT_BETA', 'gamma': 'YT_GAMMA', 'delta': 'YT_DELTA',
             'zeta': 'YT_ZETA', 'u4chan': 'YT_U4'}
    chans = [{'id': cid, 'name': cid, 'ytChannelId': yt_of[cid]} for cid in ch_ids]
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / 'channels.json'
        p.write_text(json.dumps({'channels': chans}), encoding='utf-8')
        return m.load_channels_meta(p)


def rec(runtime, vid, liver_key, title, start, dur=3600, ch=None, mentions=(), simulcasts=(), topic=''):
    lv = runtime['by_key'][liver_key]
    r = m.make_record(vid, title, lv['yt'], liver_key, ch or liver_key, start, dur, runtime,
                      mentions=mentions, simulcasts=simulcasts, topic=topic)
    r['chName'] = lv['en']
    return r


T0 = 1798776000  # 2027-01-01 13:00 KST 부근


# ── 1) 정적 가드 ────────────────────────────────────────────────────────
class StaticGuardTest(unittest.TestCase):
    def test_pass_normal_stream(self):
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': '【Minecraft】ソロ耐久'}), 'solo')
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': '【Minecraft】ハードコア耐久'}), '')

    def test_shorts_clip_video(self):
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': 'x', 'isShort': True}), 'short')
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': 'x', 'ytType': 'short'}), 'yt_short')
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': 'x', 'ytType': 'clip'}), 'yt_clip')
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': 'x', 'ytType': 'video'}), 'yt_video')
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': '【歌枠】#shorts'}), 'nonlive')

    def test_mv_cover(self):
        for t in ('【MV】新曲', '歌ってみた テスト', 'COVER / 歌', '【雑談】ティザー公開', '告知PV'):
            self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': t}), 'nonlive', t)

    def test_nijimenma_excluded(self):
        for t in ('【#にじメンマイクラ】建築をがんばりたい', 'にじメンマイクラ 3日目', 'ニジメンマイクラ !!', '니지멘마 마크'):
            self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': t}), 'nijimenma', t)
        # 라멘 게임은 멘마 제외가 아니다
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': '【メンマが美味しい】ラーメン屋'}), '')

    def test_mengen_excluded(self):
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': '【雑談】講義', 'mengen': True}), 'mengen')
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': '【メン限】雑談'}), 'mengen')
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': '【メンバーシップ限定】話す'}), 'mengen')

    def test_block_vcr_valorant_among(self):
        for t in ('【VCR STORY】たのしい', 'VALORANT ランク', 'Among Us 4人'):
            self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': t}), 'block', t)

    def test_solo_excluded(self):
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': '【雑談】ソロ配信'}), 'solo')
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': '솔로 게임'}), 'solo')
        # ソロモン(게임명) 은 솔로 표기가 아니다
        self.assertEqual(m.static_guard({'id': 'AAAAAAAAAAA', 'title': '【ソロモンの鍵】クリアする'}), '')

    def test_bad_id(self):
        self.assertEqual(m.static_guard({'id': 'short', 'title': 'ok'}), 'bad_id')


# ── 2) 앵커 선별 ────────────────────────────────────────────────────────
class SelectAnchorsTest(unittest.TestCase):
    def setUp(self):
        self.livers = livers_runtime()
        self.presets = presets_runtime()
        self.docs = {
            'alpha': [
                {'id': 'ANCHOR00001', 'ch': 'alpha', 'date': '2027-01-01', 'time': '13:00', 'title': '【Minecraft】U4でハードコア', 'duration': ''},
                {'id': 'ANCHOR00002', 'ch': 'alpha', 'date': '2027-01-01', 'time': '01:00', 'title': '【雑談】#shorts', 'duration': '0:30', 'isShort': True},
                {'id': 'ANCHOR00003', 'ch': 'alpha', 'date': '2027-01-01', 'time': '02:00', 'title': '【#にじメンマイクラ】建築', 'duration': '3:00:00'},
                {'id': 'ANCHOR00004', 'ch': 'alpha', 'date': '2026-12-20', 'time': '20:00', 'title': '【Minecraft】ふるい配信', 'duration': '2:00:00'},
            ],
            'u4chan': [
                {'id': 'ANCHOR00005', 'ch': 'u4chan', 'date': '2027-01-01', 'time': '13:00', 'title': '【U4】유닛 공식 방송', 'duration': '1:00:00'},
            ],
            'collab': [
                {'id': 'ANCHOR00006', 'ch': 'collab', 'date': '2027-01-01', 'time': '13:00', 'title': '타 채널 콜라보', 'duration': '1:00:00'},
            ],
        }

    def test_select_recent_and_guard(self):
        anchors = m.select_anchors(self.docs, self.presets, self.livers, '2027-01-01', '2027-01-02')
        ids = [a['id'] for a in anchors]
        self.assertEqual(ids, ['ANCHOR00001'])  # 최근·가드 통과·개인 라이버만 (유닛·공식·collab 제외)

    def test_select_days_window(self):
        anchors = m.select_anchors(self.docs, self.presets, self.livers, '2026-12-18', '2027-01-02')
        self.assertEqual(sorted(a['id'] for a in anchors), ['ANCHOR00001', 'ANCHOR00004'])

    def test_anchor_id_override(self):
        anchors = m.select_anchors(self.docs, self.presets, self.livers, '0000', '9999', anchor_ids={'ANCHOR00004'})
        self.assertEqual([a['id'] for a in anchors], ['ANCHOR00004'])
        # 지정해도 정적 가드는 그대로
        anchors2 = m.select_anchors(self.docs, self.presets, self.livers, '0000', '9999', anchor_ids={'ANCHOR00003'})
        self.assertEqual(anchors2, [])


# ── 3) duration 빈칸 워커 보완 ──────────────────────────────────────────
class WorkerFillTest(unittest.TestCase):
    def setUp(self):
        self.livers = livers_runtime()
        self.presets = presets_runtime()
        self.anchor = {'id': 'ANCHOR00001', 'title': '【Minecraft】U4でハードコア', 'ch': 'alpha', 'yt': 'YT_ALPHA',
                       'liver_key': 'alpha', 'date': '2027-01-01', 'time': '13:00', 'archive': {'duration': ''}}
        self.other = {'id': 'ANCHOR00004', 'title': '旧配信', 'ch': 'beta', 'yt': 'YT_BETA', 'liver_key': 'beta',
                      'date': '2026-12-20', 'time': '20:00', 'archive': {'duration': '2:00:00'}}

    def test_blank_duration_anchor_passes_via_worker_past(self):
        info = {'ANCHOR00001': {'status': 'past', 'durationSec': 28297, 'actualStartTime': '2027-01-01T04:03:00Z', 'title': 't', 'chName': 'c'}}
        kept, skipped = m.apply_worker_info([self.anchor], info)
        self.assertEqual([a['id'] for a in kept], ['ANCHOR00001'])
        self.assertEqual(kept[0]['start'], 1798776180)
        self.assertEqual(kept[0]['dur'], 28297)
        self.assertTrue(kept[0]['actual'])
        self.assertEqual(skipped, [])

    def test_live_or_upcoming_anchor_skipped(self):
        info = {'ANCHOR00001': {'status': 'live', 'durationSec': 0}, 'ANCHOR00004': {'status': 'upcoming', 'durationSec': 0}}
        kept, skipped = m.apply_worker_info([self.anchor, self.other], info)
        self.assertEqual(kept, [])
        self.assertEqual(skipped, [('ANCHOR00001', 'not_ended:live'), ('ANCHOR00004', 'not_ended:upcoming')])

    def test_short_duration_skipped(self):
        info = {'ANCHOR00001': {'status': 'past', 'durationSec': 599, 'actualStartTime': '2027-01-01T04:03:00Z'}}
        kept, skipped = m.apply_worker_info([self.anchor], info)
        self.assertEqual(kept, [])
        self.assertEqual(skipped, [('ANCHOR00001', 'short:599')])

    def test_worker_missing_falls_back_to_archive_duration(self):
        # 워커 응답에 없는 영상: 아카이브 duration 이 10분 이상이고 과거면 통과(추정 시각)
        kept, skipped = m.apply_worker_info([self.other], {})
        self.assertEqual([a['id'] for a in kept], ['ANCHOR00004'])
        self.assertFalse(kept[0]['actual'])
        self.assertEqual(kept[0]['dur'], 7200)
        # 빈 duration 인데 워커 응답도 없으면 제외
        kept2, skipped2 = m.apply_worker_info([self.anchor], {})
        self.assertEqual(kept2, [])
        self.assertEqual(skipped2, [('ANCHOR00001', 'no_duration')])

    def test_anchor_at_600_sec_passes(self):
        info = {'ANCHOR00001': {'status': 'past', 'durationSec': 600, 'actualStartTime': '2027-01-01T04:03:00Z'}}
        kept, _ = m.apply_worker_info([self.anchor], info)
        self.assertEqual(len(kept), 1)


# ── 4) 매칭 규칙 ────────────────────────────────────────────────────────
class MatchRuleTest(unittest.TestCase):
    def setUp(self):
        self.livers = livers_runtime()

    def test_simulcast_strong(self):
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', '【雑談】なにか', T0, simulcasts={'BBBBBBBBBBB'})
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', '【雑談】べつのはなし', T0 + 300)
        sig = m.match_pair(a, b, self.livers)
        self.assertIsNotNone(sig)
        self.assertTrue(sig['simulcast'])

    def test_mutual_mention_strong(self):
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', '【雑談】あそぶ', T0, mentions={'YT_ETA'})
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', '【雑談】いっしょ', T0 + 120, mentions={'YT_ZETA'})
        sig = m.match_pair(a, b, self.livers)
        self.assertIsNotNone(sig)
        self.assertTrue(sig['mutual_mention'])

    def test_mutual_title_strong(self):
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', '【雑談】黒川イータと話す', T0)
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', '【雑談】白鳥ゼータと話す', T0 + 180)
        sig = m.match_pair(a, b, self.livers)
        self.assertIsNotNone(sig)
        self.assertTrue(sig['mutual_title'])

    def test_oneway_mention_plus_shared_series_same_end(self):
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', '【Minecraft】耐久', T0, mentions={'YT_ETA'}, topic='minecraft')
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', '【Minecraft】建築', T0 + 240, dur=3660, topic='minecraft')
        sig = m.match_pair(a, b, self.livers)
        self.assertIsNotNone(sig)
        self.assertTrue(sig['oneway_mention'])
        self.assertTrue(sig['shared_series'])

    def test_same_game_same_time_solo_rejected(self):
        # 같은 게임·같은 시각뿐 — 개인 연결이 없으니 절대 잇지 않는다
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', '【Minecraft】まったり建築', T0, topic='minecraft')
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', '【Minecraft】整地する', T0 + 60, topic='minecraft')
        self.assertIsNone(m.match_pair(a, b, self.livers))

    def test_tournament_different_team_rejected(self):
        # 36인 대회 다른 팀 — 같은 해시태그·같은 시리즈·같은 세션이어도 개인 연결이 없으면 오탐 금지
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', '【#にじ大運動会】チームA 中継', T0, topic='nijitai')
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', '【#にじ大運動会】チームB 中継', T0 + 30, topic='nijitai')
        a['hashtags'] = {'にじ大運動会'.lower()}
        b['hashtags'] = {'にじ大運動会'.lower()}
        self.assertIsNone(m.match_pair(a, b, self.livers))

    def test_unit_name_both_titles_same_end_strong(self):
        a = rec(self.livers, 'AAAAAAAAAAA', 'alpha', '【Minecraft】U4でハードコア耐久', T0, dur=3600, topic='minecraft')
        b = rec(self.livers, 'BBBBBBBBBBB', 'beta', '【Minecraft】U4でリベンジ', T0 + 48, dur=3610, topic='minecraft')
        sig = m.match_pair(a, b, self.livers)
        self.assertIsNotNone(sig)
        self.assertEqual(sig['unit'], 'u4')

    def test_unit_name_but_end_far_rejected(self):
        # 유닛 이름이 둘 다 있어도 종료 시각이 30분 넘게 다르면 같은 세션이 아니다
        a = rec(self.livers, 'AAAAAAAAAAA', 'alpha', '【Minecraft】U4で耐久', T0, dur=3600, topic='minecraft')
        b = rec(self.livers, 'BBBBBBBBBBB', 'beta', '【Minecraft】U4で雑談', T0 + 60, dur=7000, topic='minecraft')
        self.assertIsNone(m.match_pair(a, b, self.livers))

    def test_outside_30min_window_rejected(self):
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', '【Minecraft】x', T0, mentions={'YT_ETA'}, topic='minecraft')
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', '【Minecraft】y', T0 + 1801, mentions={'YT_ZETA'}, topic='minecraft')
        self.assertIsNone(m.match_pair(a, b, self.livers))

    def test_mutual_mention_still_needs_window(self):
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', 'x', T0, mentions={'YT_ETA'})
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', 'y', T0 + 1900, mentions={'YT_ZETA'})
        self.assertIsNone(m.match_pair(a, b, self.livers))

    def test_five_member_unit_not_unit_tie(self):
        # 5인 유닛(U5)은 유닛 이름이 둘 다 있어도 강한 연결로 쓰지 않는다
        a = rec(self.livers, 'AAAAAAAAAAA', 'theta', '【雑談】U5でわいわい', T0)
        b = rec(self.livers, 'BBBBBBBBBBB', 'iota', '【雑談】U5ではなす', T0 + 60)
        sig = m.match_pair(a, b, self.livers)
        self.assertIsNone(sig)

    def test_short_kana_name_no_false_positive(self):
        # '라이' 같은 짧은 가나는 ライブ·ライバー 안에서 잡히면 안 된다
        tokens = self.livers['tokens']['lam']  # 一条ライ — 별칭에 '라이' 포함 가정 없음
        self.assertIn('一条ライ', tokens)
        self.assertTrue(m.name_in_text(['라이'], 'w/라이와 잡담'))
        self.assertTrue(m.name_in_text(['ライ'], 'w/ライと雑談'))
        self.assertFalse(m.name_in_text(['라이'], 'ライブ配信はじめます'))
        self.assertFalse(m.name_in_text(['라이'], 'ライバー100人'))

    def test_ascii_name_word_boundary(self):
        self.assertTrue(m.name_in_text(['Alpha'], 'collab with Alpha!'))
        self.assertFalse(m.name_in_text(['Alpha'], 'Alphabet song'))
        self.assertTrue(m.name_in_text(['Rai'], '【Minecraft】w/ Rai'))

    def test_junk_hashtag_not_context(self):
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', '【雑談】#にじさんじ でなにか', T0, mentions={'YT_ETA'}, dur=3600)
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', '【雑談】#にじさんじ のおしゃべり', T0 + 60, dur=3700)
        self.assertEqual(a['hashtags'], set())
        self.assertEqual(b['hashtags'], set())
        # 개인 연결은 있지만 맥락(시리즈·해시태그·합방 표기·유닛)이 없어 약한 연결만으로는 안 잇는다
        self.assertIsNone(m.match_pair(a, b, self.livers))


# ── 5) 연결 요소·묶음 만들기 ────────────────────────────────────────────
class GroupBuildTest(unittest.TestCase):
    def setUp(self):
        self.livers = livers_runtime()
        # 프리셋 채널은 alpha·beta·zeta 뿐 — gamma·delta 는 자동 추가 채널(보강 channels{}) 로 들어온다
        self.presets = presets_runtime(('alpha', 'beta', 'zeta', 'u4chan'))
        self.pool = {
            'ANCHOR00001': {'item': {'id': 'ANCHOR00001', 'ch': 'alpha', 'date': '2027-01-01', 'time': '13:00',
                                     'title': '【Minecraft】U4でハードコア', 'duration': '', 'ytType': 'live'}, 'ch': 'alpha', 'doc': 'alpha'},
        }

    def test_four_views_from_simulcasts(self):
        recs = {
            'AAAAAAAAAAA': rec(self.livers, 'AAAAAAAAAAA', 'alpha', '【Minecraft】U4でハードコア耐久', T0, ch='alpha', simulcasts={'BBBBBBBBBBB', 'CCCCCCCCCCC', 'DDDDDDDDDDD'}, topic='minecraft'),
            'BBBBBBBBBBB': rec(self.livers, 'BBBBBBBBBBB', 'beta', '【Minecraft】U4でリベンジ', T0 + 43, topic='minecraft'),
            'CCCCCCCCCCC': rec(self.livers, 'CCCCCCCCCCC', 'gamma', '【Minecraft】U4 3日目', T0 + 48, topic='minecraft'),
            'DDDDDDDDDDD': rec(self.livers, 'DDDDDDDDDDD', 'delta', '【Minecraft】U4 with 耐久', T0 + 301, topic='minecraft'),
        }
        comps, edges = m.connected_components(recs, self.livers)
        self.assertEqual(len(comps), 1)
        self.assertEqual(len(comps[0]), 4)
        built, why, sres = m.build_group(comps[0], {'AAAAAAAAAAA'}, self.livers, self.presets, self.pool, set())
        self.assertEqual(why, 'ok')
        g = built['group']
        self.assertEqual(g['videos'], ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', 'DDDDDDDDDDD'])
        self.assertEqual(g['category'], 'auto_4in')
        self.assertTrue(g['auto'])
        self.assertEqual(g['id'], 'mv-2027-01-01-minecraft')
        self.assertEqual((g['date'], g['time']), ('2027-01-01', '13:00'))
        self.assertIn('4人', g['tags'])
        self.assertEqual(sres, {'AAAAAAAAAAA': g['id']})
        # 앵커(alpha)는 아카이브 항목의 duration 이 비어 쓸 수 없어 auto 항목으로 채운다 — ch 는 아카이브 ch 유지
        item_ids = [it['id'] for it in built['items']]
        self.assertEqual(item_ids, ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', 'DDDDDDDDDDD'])
        a_item = built['items'][0]
        self.assertEqual(a_item['ch'], 'alpha')
        self.assertEqual(a_item['durationSec'], 3600)
        self.assertEqual(a_item['time'], '13:00')
        self.assertEqual(a_item['src'], 'mv_extra')
        self.assertTrue(a_item['auto'])
        # 새 채널 표시 이름 — 짧은 이름은 사전 ko 마지막 낱말 (프리셋이 아닌 gamma·delta 만)
        self.assertEqual(built['channels']['gamma']['name'], '감마')
        self.assertEqual(built['channels']['delta']['name'], '델타')
        # 프리셋 채널(alpha·beta)은 channels 에 안 들어간다
        self.assertNotIn('alpha', built['channels'])
        self.assertNotIn('beta', built['channels'])
        self.assertEqual(built['starts']['AAAAAAAAAAA'], T0)

    def test_archive_usable_item_not_duplicated(self):
        # 아카이브 duration 이 채워져 있으면 항목을 새로 만들지 않는다
        pool = {'AAAAAAAAAAA': {'item': {'id': 'AAAAAAAAAAA', 'ch': 'alpha', 'date': '2027-01-01', 'time': '13:00',
                                         'title': '【Minecraft】U4でハードコア耐久', 'duration': '1:00:00', 'ytType': 'live'}, 'ch': 'alpha', 'doc': 'alpha'}}
        recs = {
            'AAAAAAAAAAA': rec(self.livers, 'AAAAAAAAAAA', 'alpha', '【Minecraft】U4でハードコア耐久', T0, ch='alpha', simulcasts={'BBBBBBBBBBB'}, topic='minecraft'),
            'BBBBBBBBBBB': rec(self.livers, 'BBBBBBBBBBB', 'beta', '【Minecraft】U4でリベンジ', T0 + 43, topic='minecraft'),
        }
        comps, _ = m.connected_components(recs, self.livers)
        built, why, _ = m.build_group(comps[0], {'AAAAAAAAAAA'}, self.livers, self.presets, pool, set())
        self.assertEqual(why, 'ok')
        self.assertEqual([it['id'] for it in built['items']], ['BBBBBBBBBBB'])
        self.assertEqual(built['starts']['AAAAAAAAAAA'], T0)

    def test_five_views_excluded(self):
        recs = {
            'AAAAAAAAAAA': rec(self.livers, 'AAAAAAAAAAA', 'alpha', '【Minecraft】U4 耐久', T0, topic='minecraft'),
            'BBBBBBBBBBB': rec(self.livers, 'BBBBBBBBBBB', 'beta', '【Minecraft】U4', T0 + 10, topic='minecraft'),
            'CCCCCCCCCCC': rec(self.livers, 'CCCCCCCCCCC', 'gamma', '【Minecraft】U4', T0 + 20, topic='minecraft'),
            'DDDDDDDDDDD': rec(self.livers, 'DDDDDDDDDDD', 'delta', '【Minecraft】U4', T0 + 30, topic='minecraft'),
            'EEEEEEEEEEE': rec(self.livers, 'EEEEEEEEEEE', 'zeta', '【Minecraft】U4', T0 + 40, topic='minecraft'),
        }
        for r in recs.values():
            r['simulcasts'] = {'AAAAAAAAAAA'} - {r['id']}
        comps, _ = m.connected_components(recs, self.livers)
        self.assertEqual(len(comps[0]), 5)
        built, why, sres = m.build_group(comps[0], {'AAAAAAAAAAA'}, self.livers, self.presets, self.pool, set())
        self.assertIsNone(built)
        self.assertEqual(why, 'too_many_views')
        self.assertEqual(sres['AAAAAAAAAAA'], 'excluded')

    def test_unit_over_four_excluded(self):
        # 제목에 5인 유닛 U5 가 보이면 participantEstimate>4 → 제외 (앱 extraGroupFor 와 같은 상한)
        a = rec(self.livers, 'AAAAAAAAAAA', 'theta', '【雑談】U5 集合', T0, topic='', simulcasts={'BBBBBBBBBBB'})
        b = rec(self.livers, 'BBBBBBBBBBB', 'iota', '【雑談】U5 わいわい', T0 + 30)
        comps, _ = m.connected_components({'AAAAAAAAAAA': a, 'BBBBBBBBBBB': b}, self.livers)
        built, why, sres = m.build_group(comps[0], {'AAAAAAAAAAA'}, self.livers, self.presets, self.pool, set())
        self.assertIsNone(built)
        self.assertEqual(why, 'unit_over_4')

    def test_same_channel_dedupe_prefers_anchor(self):
        a = rec(self.livers, 'AAAAAAAAAAA', 'alpha', '【Minecraft】U4 耐久', T0, ch='alpha', simulcasts={'BBBBBBBBBBB'}, topic='minecraft')
        a2 = rec(self.livers, 'ZZZZZZZZZZZ', 'alpha', '【Minecraft】U4 耐久 (재방송)', T0 + 50, ch='alpha', topic='minecraft')
        b = rec(self.livers, 'BBBBBBBBBBB', 'beta', '【Minecraft】U4', T0 + 10, topic='minecraft')
        comps, _ = m.connected_components({'AAAAAAAAAAA': a, 'ZZZZZZZZZZZ': a2, 'BBBBBBBBBBB': b}, self.livers)
        built, why, _ = m.build_group(comps[0], {'AAAAAAAAAAA'}, self.livers, self.presets, self.pool, set())
        self.assertEqual(why, 'ok')
        self.assertEqual(built['group']['videos'], ['AAAAAAAAAAA', 'BBBBBBBBBBB'])

    def test_group_id_collision_suffix(self):
        gid = m.make_group_id('2027-01-01', 'minecraft', {'mv-2027-01-01-minecraft'}, ['a', 'b'])
        self.assertTrue(gid.startswith('mv-2027-01-01-minecraft-'))
        self.assertNotEqual(gid, 'mv-2027-01-01-minecraft')


# ── 6) 병합 — 기존 보존 · 중복 방지 ────────────────────────────────────
class MergeTest(unittest.TestCase):
    def setUp(self):
        self.extra = {
            'version': 1, 'generatedAt': '2026-01-01', 'note': 'n', 'source': 's',
            'starts': {'OLDVIDEO001': 100, 'OLDVIDEO002': 101},
            'channels': {'old_ch': {'name': '옛', 'ja': '旧'}},
            'items': [{'id': 'OLDVIDEO002', 'ch': 'old_ch', 'duration': '1:00:00', 'src': 'mv_extra'}],
            'groups': [{'id': 'mv-2026-01-01-old', 'category': 'primary_4in', 'date': '2026-01-01', 'time': '20:00',
                        'tags': ['4人'], 'videos': ['OLDVIDEO001', 'OLDVIDEO002']}],
            'excluded': [{'id': 'x', 'reason': 'r'}],
        }

    def test_preserves_existing_and_appends_new(self):
        before = copy.deepcopy(self.extra)
        new_groups = [{'id': 'mv-2027-01-01-minecraft', 'category': 'auto_4in', 'date': '2027-01-01', 'time': '13:03',
                       'tags': ['4人'], 'videos': ['NEWVIDEO001', 'NEWVIDEO002'], 'auto': True}]
        new_items = [{'id': 'NEWVIDEO002', 'ch': 'new_ch', 'duration': '1:00:00', 'auto': True, 'src': 'mv_extra'}]
        new_starts = {'NEWVIDEO002': 200, 'OLDVIDEO001': 999}  # 기존 starts 는 덮어쓰지 않는다
        new_channels = {'new_ch': {'name': '새', 'ja': '新'}, 'old_ch': {'name': '덮어쓰기', 'ja': 'x'}}
        out, summ = m.merge_extra(self.extra, new_groups, new_items, new_starts, new_channels)
        # 원본 불변
        self.assertEqual(self.extra, before)
        # 기존 묶음·항목·starts·채널·excluded 그대로
        self.assertEqual(out['groups'][0], before['groups'][0])
        self.assertEqual(out['items'][0], before['items'][0])
        self.assertEqual(out['starts']['OLDVIDEO001'], 100)
        self.assertEqual(out['channels']['old_ch'], before['channels']['old_ch'])
        self.assertEqual(out['excluded'], before['excluded'])
        # 새 묶음·항목·starts·채널 추가
        self.assertEqual([g['id'] for g in out['groups']], ['mv-2026-01-01-old', 'mv-2027-01-01-minecraft'])
        self.assertEqual([it['id'] for it in out['items']], ['OLDVIDEO002', 'NEWVIDEO002'])
        self.assertEqual(out['starts']['NEWVIDEO002'], 200)
        self.assertEqual(out['channels']['new_ch']['name'], '새')
        self.assertEqual([g['id'] for g in summ['added_groups']], ['mv-2027-01-01-minecraft'])
        self.assertEqual(summ['added_items'], ['NEWVIDEO002'])
        self.assertEqual(summ['added_starts'], {'NEWVIDEO002': 200})
        self.assertEqual(list(summ['added_channels'].keys()), ['new_ch'])

    def test_duplicate_item_not_added_twice(self):
        out, summ = m.merge_extra(self.extra, [], [{'id': 'OLDVIDEO002', 'ch': 'x'}], {}, {})
        self.assertEqual(len(out['items']), 1)
        self.assertEqual(summ['added_items'], [])

    def test_overlapping_group_skipped(self):
        # 이미 어떤 묶음에든 든 영상이 낀 새 묶음은 건너뛴다
        new_groups = [
            {'id': 'mv-2027-01-01-dup', 'date': '2027-01-01', 'time': '10:00', 'videos': ['OLDVIDEO001', 'NEWVIDEO001'], 'auto': True},
            {'id': 'mv-2027-01-01-ok', 'date': '2027-01-01', 'time': '11:00', 'videos': ['NEWVIDEO001', 'NEWVIDEO002'], 'auto': True},
        ]
        out, summ = m.merge_extra(self.extra, new_groups, [], {}, {})
        self.assertEqual([g['id'] for g in out['groups']], ['mv-2026-01-01-old', 'mv-2027-01-01-ok'])
        self.assertEqual(summ['skipped_groups'], [('mv-2027-01-01-dup', 'already_covered')])

    def test_group_id_collision_in_merge(self):
        new_groups = [{'id': 'mv-2026-01-01-old', 'date': '2027-01-01', 'time': '11:00', 'videos': ['N1', 'N2'], 'auto': True}]
        out, summ = m.merge_extra(self.extra, new_groups, [], {}, {})
        self.assertEqual(out['groups'][0]['id'], 'mv-2026-01-01-old')
        self.assertNotEqual(out['groups'][1]['id'], 'mv-2026-01-01-old')
        self.assertEqual(len(out['groups']), 2)


# ── 7) collect() 통합 (네트워크 모킹) ──────────────────────────────────
def _hx_row(vid, yt, name, title, start_iso, dur, topic='', mentions=(), simulcasts=(), status='past', typ='stream'):
    return {
        'id': vid, 'title': title, 'type': typ, 'topic_id': topic, 'duration': dur, 'status': status,
        'available_at': start_iso,
        'channel': {'id': yt, 'name': name, 'org': 'Nijisanji', 'type': 'vtuber'},
        'mentions': [{'id': x, 'name': x, 'type': 'vtuber'} for x in mentions],
        'simulcasts': [{'id': x} for x in simulcasts],
    }


class CollectIntegrationTest(unittest.TestCase):
    def setUp(self):
        self.livers = livers_runtime()
        self.presets = presets_runtime(('alpha', 'beta', 'zeta', 'u4chan'))
        self.docs = {
            'alpha': [
                {'id': 'ANCHOR00001', 'ch': 'alpha', 'date': '2027-01-01', 'time': '13:00',
                 'title': '【Minecraft】U4でハードコア耐久', 'duration': ''},
                {'id': 'ANCHOR00099', 'ch': 'alpha', 'date': '2027-01-01', 'time': '09:00',
                 'title': '【雑談】朝のひとりごと', 'duration': '1:00:00'},
            ],
            'beta': [
                {'id': 'ANCHOR00002', 'ch': 'beta', 'date': '2027-01-01', 'time': '13:00',
                 'title': '【Minecraft】U4でリベンジ', 'duration': ''},
            ],
        }
        self.extra = {'version': 1, 'generatedAt': '2026-01-01', 'note': 'base', 'source': 's',
                      'starts': {'OLDVIDEO01': 1}, 'channels': {'zeta': {'name': '제타', 'ja': '白鳥ゼータ'}},
                      'items': [], 'groups': [], 'excluded': []}
        self.state = {'version': 1, 'checked': {}}
        self.worker_calls = []
        self.hx_calls = []

        def worker_fn(ids):
            self.worker_calls.append(list(ids))
            out = {}
            for vid in ids:
                if vid == 'ANCHOR00001':
                    out[vid] = {'id': vid, 'status': 'past', 'durationSec': 3600, 'actualStartTime': '2027-01-01T04:00:00Z', 'title': 't', 'chName': 'Alpha'}
                elif vid == 'ANCHOR00002':
                    out[vid] = {'id': vid, 'status': 'past', 'durationSec': 3610, 'actualStartTime': '2027-01-01T04:00:30Z', 'title': 't', 'chName': 'Beta'}
                elif vid == 'ANCHOR00099':
                    out[vid] = {'id': vid, 'status': 'past', 'durationSec': 3600, 'actualStartTime': '2027-01-01T00:00:00Z', 'title': 't', 'chName': 'Alpha'}
            return out

        def hx_fn(lo, hi):
            self.hx_calls.append((lo, hi))
            return [
                _hx_row('ANCHOR00001', 'YT_ALPHA', 'Alpha', '【Minecraft】U4でハードコア耐久', '2027-01-01T04:00:00Z', 3600, topic='minecraft',
                        mentions=('YT_BETA', 'YT_GAMMA', 'YT_U4'), simulcasts=('ANCHOR00002', 'GAMMA000001')),
                _hx_row('ANCHOR00002', 'YT_BETA', 'Beta', '【Minecraft】U4でリベンジ', '2027-01-01T04:00:30Z', 3610, topic='minecraft',
                        mentions=('YT_ALPHA', 'YT_GAMMA', 'YT_U4'), simulcasts=('ANCHOR00001', 'GAMMA000001')),
                _hx_row('GAMMA000001', 'YT_GAMMA', 'Gamma', '【Minecraft】U4 3日目', '2027-01-01T04:00:48Z', 2400, topic='minecraft',
                        mentions=('YT_ALPHA', 'YT_BETA', 'YT_U4'), simulcasts=('ANCHOR00001', 'ANCHOR00002')),
                # 시간만 겹친 무관한 솔로(같은 게임) — 개인 연결 없음 → 묶이면 안 된다
                _hx_row('ZETA0000001', 'YT_ZETA', 'Zeta', '【Minecraft】まったり建築', '2027-01-01T04:05:00Z', 3550, topic='minecraft'),
                # 10분 미만 클립 — 후보에서 빠진다
                _hx_row('CLIP0000001', 'YT_ETA', 'Eta', '【Minecraft】切り抜き', '2027-01-01T04:01:00Z', 120, topic='minecraft'),
                # 유닛 공식 채널 — 개인 시점이 아니다
                _hx_row('UNIT0000001', 'YT_U4', 'U4', '【Minecraft】U4公式', '2027-01-01T04:00:00Z', 3600, topic='minecraft'),
            ]

        self.worker_fn = worker_fn
        self.hx_fn = hx_fn

    def _run(self, tmp, **kw):
        extra_path = Path(tmp) / 'multiview-extra.json'
        state_path = Path(tmp) / 'multiview-collab-state.json'
        extra_path.write_text(json.dumps(self.extra, ensure_ascii=False), encoding='utf-8')
        state_path.write_text(json.dumps(self.state, ensure_ascii=False), encoding='utf-8')
        with mock.patch.object(m, 'EXTRA_PATH', extra_path), mock.patch.object(m, 'STATE_PATH', state_path):
            res = m.collect(today='2027-01-02', days=3, livers=self.livers, presets=self.presets,
                            channel_docs=self.docs, extra=copy.deepcopy(self.extra), state=copy.deepcopy(self.state),
                            worker_fn=self.worker_fn, holodex_fn=self.hx_fn, **kw)
        return res, extra_path, state_path

    def test_end_to_end_adds_group_and_writes_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            res, extra_path, state_path = self._run(tmp)
            self.assertTrue(res['ok'])
            self.assertEqual([g['id'] for g in res['groups']], ['mv-2027-01-01-minecraft'])
            doc = json.loads(extra_path.read_text(encoding='utf-8'))
            self.assertEqual(len(doc['groups']), 1)
            g = doc['groups'][0]
            self.assertEqual(g['videos'], ['ANCHOR00001', 'ANCHOR00002', 'GAMMA000001'])
            self.assertEqual(g['category'], 'auto_3in')
            # auto 항목은 3개(ANCHOR00001·ANCHOR00002 duration 빈칸 보완 + GAMMA000001 신규) — zeta/eta/unit 은 셀 아님
            self.assertEqual([it['id'] for it in doc['items']], ['ANCHOR00001', 'ANCHOR00002', 'GAMMA000001'])
            self.assertEqual(doc['items'][0]['ch'], 'alpha')
            self.assertEqual(doc['items'][0]['actualStartSec'], 1798776000)
            self.assertEqual(doc['starts']['GAMMA000001'], 1798776048)
            self.assertEqual(doc['starts']['OLDVIDEO01'], 1)       # 기존 starts 보존
            self.assertEqual(doc['channels']['zeta'], {'name': '제타', 'ja': '白鳥ゼータ'})  # 기존 채널 보존
            self.assertEqual(doc['channels']['gamma'], {'name': '감마', 'ja': '月城ガンマ'})  # 새 채널 자동 짧은 이름
            self.assertIn('sync_multiview_collabs.py', doc['note'])
            # 상태 — 4개 앵커 모두 기록(확인한 3 + 1/1 묶음 2 + 나머지 none)
            st = json.loads(state_path.read_text(encoding='utf-8'))
            self.assertEqual(st['checked']['ANCHOR00001'], {'on': '2027-01-02', 'result': 'mv-2027-01-01-minecraft'})
            self.assertEqual(st['checked']['ANCHOR00002'], {'on': '2027-01-02', 'result': 'mv-2027-01-01-minecraft'})
            self.assertEqual(st['checked']['ANCHOR00099'], {'on': '2027-01-02', 'result': 'none'})

    def test_second_run_skips_checked_anchors_no_holodex(self):
        with tempfile.TemporaryDirectory() as tmp:
            self._run(tmp)
            self.hx_calls.clear(); self.worker_calls.clear()
            extra_path = Path(tmp) / 'multiview-extra.json'
            state_path = Path(tmp) / 'multiview-collab-state.json'
            doc1 = json.loads(extra_path.read_text(encoding='utf-8'))
            st1 = json.loads(state_path.read_text(encoding='utf-8'))
            with mock.patch.object(m, 'EXTRA_PATH', extra_path), mock.patch.object(m, 'STATE_PATH', state_path):
                res2 = m.collect(today='2027-01-02', days=3, livers=self.livers, presets=self.presets,
                                 channel_docs=self.docs, extra=doc1, state=st1,
                                 worker_fn=self.worker_fn, holodex_fn=self.hx_fn)
            self.assertEqual(res2['pending'], 0)
            self.assertEqual(self.hx_calls, [])
            self.assertEqual(self.worker_calls, [])
            self.assertEqual(res2['groups'], [])
            self.assertEqual(json.loads(extra_path.read_text(encoding='utf-8')), doc1)

    def test_next_day_rechecks_none_but_not_grouped(self):
        with tempfile.TemporaryDirectory() as tmp:
            self._run(tmp)
            extra_path = Path(tmp) / 'multiview-extra.json'
            state_path = Path(tmp) / 'multiview-collab-state.json'
            doc1 = json.loads(extra_path.read_text(encoding='utf-8'))
            st1 = json.loads(state_path.read_text(encoding='utf-8'))
            self.hx_calls.clear(); self.worker_calls.clear()
            with mock.patch.object(m, 'EXTRA_PATH', extra_path), mock.patch.object(m, 'STATE_PATH', state_path):
                res2 = m.collect(today='2027-01-03', days=3, livers=self.livers, presets=self.presets,
                                 channel_docs=self.docs, extra=doc1, state=st1,
                                 worker_fn=self.worker_fn, holodex_fn=self.hx_fn)
            # 묶인 앵커(1·2)는 다시 안 보고, none 이었던 ANCHOR00099 만 그날 한 번 다시 본다
            self.assertEqual(self.worker_calls, [['ANCHOR00099']])
            self.assertEqual(res2['pending'], 1)

    def test_dry_run_does_not_touch_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            res, extra_path, state_path = self._run(tmp, dry_run=True)
            self.assertEqual([g['id'] for g in res['groups']], ['mv-2027-01-01-minecraft'])
            doc = json.loads(extra_path.read_text(encoding='utf-8'))
            self.assertEqual(doc, self.extra)
            st = json.loads(state_path.read_text(encoding='utf-8'))
            self.assertEqual(st, self.state)

    def test_anchor_id_forces_recheck(self):
        with tempfile.TemporaryDirectory() as tmp:
            extra_path = Path(tmp) / 'multiview-extra.json'
            state_path = Path(tmp) / 'multiview-collab-state.json'
            extra_path.write_text(json.dumps(self.extra, ensure_ascii=False), encoding='utf-8')
            state_path.write_text(json.dumps({'version': 1, 'checked': {'ANCHOR00001': {'on': '2027-01-02', 'result': 'none'}}}), encoding='utf-8')
            self.hx_calls.clear()
            with mock.patch.object(m, 'EXTRA_PATH', extra_path), mock.patch.object(m, 'STATE_PATH', state_path):
                res = m.collect(anchor_ids=['ANCHOR00001'], today='2027-01-02', livers=self.livers, presets=self.presets,
                                channel_docs=self.docs, extra=copy.deepcopy(self.extra), state=m.load_state(state_path),
                                worker_fn=self.worker_fn, holodex_fn=self.hx_fn, dry_run=True)
            self.assertEqual(res['pending'], 1)
            self.assertEqual(len(res['groups']), 1)

    def test_worker_failure_leaves_files_unchanged(self):
        with tempfile.TemporaryDirectory() as tmp:
            extra_path = Path(tmp) / 'multiview-extra.json'
            state_path = Path(tmp) / 'multiview-collab-state.json'
            extra_path.write_text(json.dumps(self.extra, ensure_ascii=False), encoding='utf-8')
            state_path.write_text(json.dumps(self.state), encoding='utf-8')

            def boom(ids):
                raise m.NetError('worker down')

            with mock.patch.object(m, 'EXTRA_PATH', extra_path), mock.patch.object(m, 'STATE_PATH', state_path):
                res = m.collect(today='2027-01-02', days=3, livers=self.livers, presets=self.presets,
                                channel_docs=self.docs, extra=copy.deepcopy(self.extra), state=copy.deepcopy(self.state),
                                worker_fn=boom, holodex_fn=self.hx_fn)
            self.assertFalse(res['ok'])
            self.assertTrue(any('워커' in w for w in res['warnings']))
            self.assertEqual(json.loads(extra_path.read_text(encoding='utf-8')), self.extra)
            self.assertEqual(json.loads(state_path.read_text(encoding='utf-8')), self.state)

    def test_holodex_failure_leaves_files_unchanged(self):
        with tempfile.TemporaryDirectory() as tmp:
            extra_path = Path(tmp) / 'multiview-extra.json'
            state_path = Path(tmp) / 'multiview-collab-state.json'
            extra_path.write_text(json.dumps(self.extra, ensure_ascii=False), encoding='utf-8')
            state_path.write_text(json.dumps(self.state), encoding='utf-8')

            def boom(lo, hi):
                raise m.NetError('holodex down')

            with mock.patch.object(m, 'EXTRA_PATH', extra_path), mock.patch.object(m, 'STATE_PATH', state_path):
                res = m.collect(today='2027-01-02', days=3, livers=self.livers, presets=self.presets,
                                channel_docs=self.docs, extra=copy.deepcopy(self.extra), state=copy.deepcopy(self.state),
                                worker_fn=self.worker_fn, holodex_fn=boom)
            self.assertFalse(res['ok'])
            self.assertTrue(any('Holodex' in w for w in res['warnings']))
            self.assertEqual(json.loads(extra_path.read_text(encoding='utf-8')), self.extra)
            self.assertEqual(json.loads(state_path.read_text(encoding='utf-8')), self.state)

    def test_already_covered_group_not_duplicated(self):
        extra = copy.deepcopy(self.extra)
        extra['groups'] = [{'id': 'mv-old', 'category': 'x', 'date': '2027-01-01', 'time': '13:00', 'tags': [], 'videos': ['ANCHOR00001', 'ANCHOR00002']}]
        with tempfile.TemporaryDirectory() as tmp:
            extra_path = Path(tmp) / 'multiview-extra.json'
            state_path = Path(tmp) / 'multiview-collab-state.json'
            extra_path.write_text(json.dumps(extra, ensure_ascii=False), encoding='utf-8')
            state_path.write_text(json.dumps(self.state), encoding='utf-8')
            with mock.patch.object(m, 'EXTRA_PATH', extra_path), mock.patch.object(m, 'STATE_PATH', state_path):
                res = m.collect(today='2027-01-02', days=3, livers=self.livers, presets=self.presets,
                                channel_docs=self.docs, extra=extra, state=copy.deepcopy(self.state),
                                worker_fn=self.worker_fn, holodex_fn=self.hx_fn)
            doc = json.loads(extra_path.read_text(encoding='utf-8'))
            self.assertEqual(len(doc['groups']), 1)
            self.assertEqual(res['groups'], [])  # 새 묶음 없음
            self.assertTrue(all(v == 'mv-old' for k, v in res['state_results'].items() if k in ('ANCHOR00001', 'ANCHOR00002')))


# ── 8) 보조 함수 ────────────────────────────────────────────────────────
class HelperTest(unittest.TestCase):
    def test_merge_windows(self):
        w = 1800
        spans = m.merge_windows([0, 100, 3600, 10000], window=w)
        self.assertEqual(spans, [(0 - w, 3600 + w), (10000 - w, 10000 + w)])
        # 경계가 정확히 맞닿으면(1800 == 1800) 하나로 합친다
        self.assertEqual(m.merge_windows([0, 3600], window=w), [(0 - w, 3600 + w)])

    def test_kst_and_duration_format(self):
        self.assertEqual(m.kst_date_of(1798776180), '2027-01-01')
        self.assertEqual(m.kst_time_of(1798776180), '13:03')
        self.assertEqual(m.fmt_duration(28297), '7:51:37')
        self.assertEqual(m.fmt_duration(4907), '1:21:47')
        self.assertEqual(m.parse_duration('7:51:37'), 28297)
        self.assertEqual(m.parse_duration('46:00'), 2760)
        self.assertIsNone(m.parse_duration(''))

    def test_short_name_rule(self):
        self.assertEqual(m.short_name_of_liver({'key': 'x', 'ko': '아마미야 코코로', 'ja': '天宮こころ'}), '코코로')
        self.assertEqual(m.short_name_of_liver({'key': 'x', 'ko': '이브라힘', 'ja': 'イブラヒム'}), '이브라힘')
        self.assertEqual(m.short_name_of_liver({'key': 'x', 'ko': '키타미 유세이', 'koShort': '키타미'}), '키타미')
        self.assertEqual(m.short_name_of_liver({'key': 'x', 'ko': '야마다 류이치로', 'ja': '山田龍一郎'}), '류이치로')

    def test_record_from_holodex_filters(self):
        livers = livers_runtime()
        presets = presets_runtime()
        row = _hx_row('VIDEO000001', 'YT_ALPHA', 'Alpha', '【Minecraft】テスト', '2027-01-01T04:00:00Z', 3600,
                      topic='minecraft', mentions=('YT_BETA',), simulcasts=('VIDEO000002',))
        r = m.record_from_holodex(row, livers, presets)
        self.assertEqual(r['id'], 'VIDEO000001')
        self.assertEqual(r['ch'], 'alpha')
        self.assertEqual(r['series'], 'minecraft')
        self.assertEqual(r['simulcasts'], {'VIDEO000002'})
        self.assertEqual(r['mentions'], {'YT_BETA'})
        # 유닛 채널은 개인 시점이 아니다
        self.assertIsNone(m.record_from_holodex(_hx_row('VIDEO000003', 'YT_U4', 'U4', 'x', '2027-01-01T04:00:00Z', 3600), livers, presets))
        # 생방·예정·10분 미만·가드 제외
        self.assertIsNone(m.record_from_holodex(_hx_row('VIDEO000004', 'YT_ALPHA', 'A', 'x', '2027-01-01T04:00:00Z', 3600, status='live'), livers, presets))
        self.assertIsNone(m.record_from_holodex(_hx_row('VIDEO000005', 'YT_ALPHA', 'A', 'x', '2027-01-01T04:00:00Z', 599), livers, presets))
        self.assertIsNone(m.record_from_holodex(_hx_row('VIDEO000006', 'YT_ALPHA', 'A', '【切り抜き】x', '2027-01-01T04:00:00Z', 3600), livers, presets))
        self.assertIsNone(m.record_from_holodex(_hx_row('VIDEO000007', 'YT_ALPHA', 'A', 'x', '2027-01-01T04:00:00Z', 3600, typ='clip'), livers, presets))


# ── 8-b) v2.4.7 팀 태그 불일치 가드 ─────────────────────────────────────
class TeamTagGuardTest(unittest.TestCase):
    def setUp(self):
        self.livers = livers_runtime()

    def test_team_tag_keys(self):
        self.assertIn('わんおぺ', m.team_tag_keys('【 #にじEX_OW 】 本番 #わんおぺWIN'))
        self.assertIn('d4p4', m.team_tag_keys('いよいよ本番！一矢報いる D4P4WIN  | #にじEX_OW'))
        self.assertIn('カニハン', m.team_tag_keys('【スプラ】 #カニハンWIN #にじイカ祭り2025'))
        self.assertIn('きるにぱ5', m.team_tag_keys('【#にじイカ祭り2025】#きるにぱ5WIN 大会DAY2'))
        self.assertIn('さんばが', m.team_tag_keys('【 APEX 】V最協本番、勝つ #さんばがWIN'))
        self.assertIn('かぷちーの', m.team_tag_keys('【 #V最協S4 】V最協本番！かぷちーのWIN！'))
        # 일반 단어(チーム練習) · 상대 팀(vsチーム7)은 팀 태그가 아니다
        self.assertNotIn('練習', m.team_tag_keys('【雀魂】チーム練習！～イエロートパーズ🎻～'))
        self.assertEqual(m.team_tag_keys('【スト6】vsチーム7, 8 それまでランクやら'), set())

    def test_different_win_tags_never_link(self):
        # 서로 언급(강한 신호)이 있어도 서로 다른 #○○WIN 팀이면 절대 잇지 않는다
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', '【#にじイカ祭り2025】#カニハンWIN 決勝', T0, mentions={'YT_ETA'})
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', '【#にじイカ祭り2025】#きるにぱ5WIN 決勝', T0 + 30, mentions={'YT_ZETA'})
        self.assertTrue(m.team_tag_conflict(a, b))
        self.assertIsNone(m.match_pair(a, b, self.livers))

    def test_same_win_tag_kept(self):
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', '【#にじイカ祭り2025】#カニハンWIN 決勝', T0, mentions={'YT_ETA'})
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', '【#にじイカ祭り2025】#カニハンWIN 決勝', T0 + 30, mentions={'YT_ZETA'})
        self.assertFalse(m.team_tag_conflict(a, b))
        self.assertIsNotNone(m.match_pair(a, b, self.livers))

    def test_team_name_in_title_makes_same_team(self):
        # セラフ(「カニハンコ」) = マナ(#カニハンWIN) 같은 팀 · ネス(#きるにぱ5WIN)는 다른 팀
        a = rec(self.livers, 'AAAAAAAAAAA', 'zeta', '【#にじイカ祭り2025】今年はカニハンコで優勝らしいですよ 黒川イータと', T0)
        b = rec(self.livers, 'BBBBBBBBBBB', 'eta', '【#にじイカ祭り2025】#カニハンWIN 決勝 白鳥ゼータと一条ライと', T0 + 65, dur=3600, topic='splatoon3')
        c = rec(self.livers, 'CCCCCCCCCCC', 'lam', '【#にじイカ祭り2025】#きるにぱ5WIN 大会DAY2 黒川イータと', T0 + 180, dur=3600, topic='splatoon3')
        # b-c 는 해시태그·상호 언급이 같아 원래라면 이어지지만 팀 태그 충돌로 끊긴다
        b_notag = dict(b); b_notag['team_tags'] = set()
        c_notag = dict(c); c_notag['team_tags'] = set()
        self.assertIsNotNone(m.match_pair(b_notag, c_notag, self.livers))
        self.assertIsNone(m.match_pair(b, c, self.livers))
        comps, _ = m.connected_components({'AAAAAAAAAAA': a, 'BBBBBBBBBBB': b, 'CCCCCCCCCCC': c}, self.livers)
        groups = sorted(sorted(r['id'] for r in comp) for comp in comps)
        self.assertEqual(groups, [['AAAAAAAAAAA', 'BBBBBBBBBBB'], ['CCCCCCCCCCC']])

    def test_real_20251214_splatoon_seraph_mana_only(self):
        """실제 제목으로 12.14 にじイカ祭り2025 — セラフ+マナ만 한 팀, ネス(#きるにぱ5WIN)는 다른 팀."""
        livers = m.load_livers()
        yt = {'seraph': 'UC5dJFf4m-mEcoyJRfhBljoA', 'mana': 'UCqXxS-9x9Ha_UiH6hG4kh5Q', 'sakakiness': 'UCyXBNgCulibV9pRm3ZKpmoQ'}
        # Holodex mentions(실측) — セラフ↔マナ 서로 언급(같은 팀), ネス는 다른 팀원만 언급
        rows = [
            ('PkM5dGARr5w', 'seraph', 1765694658, 6176, '【#にじイカ祭り2025】今年はカニハンコで優勝らしいですよ【セラフ・ダズルガーデン/にじさんじ】', {'UCqXxS-9x9Ha_UiH6hG4kh5Q'}),
            ('CUXivQ0OoLs', 'mana', 1765694723, 6603, '【スプラトゥーン3】決勝トーナメント！絶対優勝！ #カニハンWIN #にじイカ祭り2025　【にじさんじ / 緋八マナ】', {'UC5dJFf4m-mEcoyJRfhBljoA'}),
            ('UcQ8uDXqftc', 'sakakiness', 1765694854, 5338, '【#にじイカ祭り2025】#きるにぱ5WIN 大会DAY2 最後ににぱするのは俺たちだ！【榊ネス/にじさんじ】', {'UCother0001'}),
        ]
        recs = {vid: m.make_record(vid, title, yt[key], key, key, sec, dur, livers, mentions=men, topic='Splatoon') for vid, key, sec, dur, title, men in rows}
        bases = sorted({k for r in recs.values() for k in r['team_tags']})
        self.assertIn('カニハン', bases)
        self.assertIn('きるにぱ5', bases)
        self.assertFalse(m.team_tag_conflict(recs['PkM5dGARr5w'], recs['CUXivQ0OoLs'], bases))
        self.assertTrue(m.team_tag_conflict(recs['PkM5dGARr5w'], recs['UcQ8uDXqftc'], bases))
        self.assertTrue(m.team_tag_conflict(recs['CUXivQ0OoLs'], recs['UcQ8uDXqftc'], bases))
        comps, _ = m.connected_components(recs, livers)
        groups = sorted(sorted(r['id'] for r in comp) for comp in comps)
        self.assertEqual(groups, [['CUXivQ0OoLs', 'PkM5dGARr5w'], ['UcQ8uDXqftc']])


# ── 9) 실데이터 — 실측 보강 보존 + 2027-01-01 볼택션 4시점 ────────────────
ROOT = Path(__file__).resolve().parent.parent


class RealDataTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.extra = json.loads((ROOT / 'data' / 'multiview-extra.json').read_text(encoding='utf-8'))
        cls.meta = json.loads((ROOT / 'data' / 'channels.json').read_text(encoding='utf-8'))

    def test_manual_24_preserved(self):
        manual = [g for g in self.extra['groups'] if not g.get('auto')]
        # v2.4.3 실측 24묶음 + v2.4.7/v2.4.8 2026-04-04 검증 2묶음 + v2.4.9 26.11.26 ONELIFE 대형 1묶음 = 27
        self.assertEqual(len(manual), 27)
        self.assertEqual([g['id'] for g in manual[:24] if g['id'] in ('mv-2026-11-28-phasmophobia', 'mv-2026-12-25-phasmophobia', 'mv-2026-12-03-splatoon3-volta', 'mv-2020-05-09-apex-3in')],
                         ['mv-2026-11-28-phasmophobia', 'mv-2026-12-25-phasmophobia', 'mv-2026-12-03-splatoon3-volta', 'mv-2020-05-09-apex-3in'])
        self.assertEqual(sum(1 for g in manual if len(g['videos']) == 4), 17)
        self.assertEqual(sum(1 for g in manual if len(g['videos']) == 3), 8)
        # v2.4.8: 04.04 14:49 予選은 마나 통방송까지 5시점(검증 묶음 상한 5) — 자동 수집 상한은 4 그대로
        self.assertEqual(sum(1 for g in manual if len(g['videos']) == 5), 1)
        # v2.4.9: 26.11.26 #にじONELIFE — verified_large 11시점(목록 11명) · 세션 시작 startAt 1795690815
        large = [g for g in manual if len(g['videos']) > 5]
        self.assertEqual([g['id'] for g in large], ['mv-2026-11-26-nijionelife'])
        self.assertEqual(large[0]['category'], 'verified_large')
        self.assertEqual(len(large[0]['videos']), 11)
        self.assertEqual(large[0]['startAt'], 1795690815)
        self.assertEqual(manual[0]['id'], 'mv-2026-11-28-phasmophobia')
        self.assertEqual(manual[1]['id'], 'mv-2026-12-25-phasmophobia')
        self.assertEqual(manual[1]['videos'], ['_lWfZdrDgJ8', 'MdwJn-TKUBQ', 'Z9Warcmb3lo', 'FTk0jFUwbME'])
        self.assertEqual(len([it for it in self.extra['items'] if not it.get('auto')]), 48)
        self.assertEqual(self.extra['starts']['_lWfZdrDgJ8'], 1798196487)

    def test_20260404_louis_team_groups(self):
        """v2.4.8: 2026-04-04 好きだ！ルイス — 18:04 敗者復活 4시점(마나 통방송 포함) · 14:49 予選 5시점."""
        g3 = next((g for g in self.extra['groups'] if g['id'] == 'mv-2026-04-04-marioka-louis'), None)
        self.assertIsNotNone(g3)
        self.assertEqual(g3['videos'], ['7zzKjKXIoeE', 'VEYuBIgcgMI', 'Zxs88TzdfDg', '4cbzOL0iBgA'])
        self.assertEqual(g3['startAt'], 1775293449)
        g4 = next((g for g in self.extra['groups'] if g['id'] == 'mv-2026-04-04-marioka-yosen'), None)
        self.assertIsNotNone(g4)
        self.assertEqual(g4['videos'], ['nMlBSKvT238', '5Q-ngKmxyvs', 'Yd7Hn6q0gyQ', 'hgCAwkyhiXI', '4cbzOL0iBgA'])
        self.assertEqual(g4['startAt'], 1775281743)
        self.assertEqual([self.extra['starts'][v] for v in g3['videos']], [1775293449, 1775293633, 1775293801, 1775275282])
        self.assertEqual([self.extra['starts'][v] for v in g4['videos']], [1775281743, 1775281749, 1775281826, 1775281865, 1775275282])
        items = {it['id']: it for it in self.extra['items']}
        for vid, ch, sec, dur in [('VEYuBIgcgMI', 'luis_cammy', 1775293633, 5001),
                                  ('5Q-ngKmxyvs', 'luis_cammy', 1775281749, 6437),
                                  ('nMlBSKvT238', 'hanabatake_chaika', 1775281743, 16863)]:
            self.assertIn(vid, items)
            self.assertEqual(items[vid]['ch'], ch)
            self.assertEqual(items[vid]['actualStartSec'], sec)
            self.assertEqual(items[vid]['durationSec'], dur)
            self.assertNotEqual(items[vid]['ch'], 'collab')
        self.assertEqual(self.extra['channels']['luis_cammy'], {'name': '루이스', 'ja': 'ルイス・キャミー'})
        self.assertEqual(self.extra['channels']['hanabatake_chaika'], {'name': '차이카', 'ja': '花畑チャイカ'})

    def test_team_blocks_partition_other_teams(self):
        """v2.4.7: 검증된 팀 불일치 block 22개 — 다른 팀 시점은 같은 block의 다른 팀에 있다."""
        blocks = self.extra.get('blocks') or []
        self.assertEqual(len(blocks), 22)
        self.assertTrue(all(len(b.get('teams') or []) >= 2 for b in blocks))
        for b in blocks:
            flat = [v for t in b['teams'] for v in t]
            self.assertEqual(len(flat), len(set(flat)), b['id'])
        def team_of(gid, vid):
            b = next(x for x in blocks if x['id'] == gid)
            for i, t in enumerate(b['teams']):
                if vid in t:
                    return i
            return None
        # 12.14: 세라프+마나 한 팀 · 네스 다른 팀
        self.assertEqual(team_of('blk-2025-12-14-ikamatsuri2025', 'PkM5dGARr5w'), team_of('blk-2025-12-14-ikamatsuri2025', 'CUXivQ0OoLs'))
        self.assertNotEqual(team_of('blk-2025-12-14-ikamatsuri2025', 'PkM5dGARr5w'), team_of('blk-2025-12-14-ikamatsuri2025', 'UcQ8uDXqftc'))
        # 12.13: 세라프+마나 · 네스 · 하루 세 팀
        t13 = [team_of('blk-2025-12-13-ikamatsuri2025', v) for v in ('fTb5qs1N36Y', 'KEtnGVBgSwo', 'lFEMJbQal4A', 'TloK5Y1HumA')]
        self.assertEqual(t13[0], t13[1])
        self.assertEqual(len({t13[1], t13[2], t13[3]}), 3)
        # 이미 검증된 보강 묶음(multiview-extra groups)의 영상은 block 에 넣지 않는다
        grouped = {v for g in self.extra['groups'] for v in g['videos']}
        self.assertFalse(any(v in grouped for b in blocks for t in b['teams'] for v in t))

    def test_volta_20270101_4views(self):
        g = next((x for x in self.extra['groups'] if x['id'] == 'mv-2027-01-01-minecraft'), None)
        self.assertIsNotNone(g)
        self.assertEqual(g['videos'], ['jCdR_uXwcDI', 'J2meC1Im6Ok', 'DFcE6bHZNwg', 'dgEkOz4nw_Q'])
        self.assertEqual(g['category'], 'auto_4in')
        self.assertTrue(g['auto'])
        self.assertEqual(g['date'], '2027-01-01')
        self.assertTrue(all(v in self.extra['starts'] for v in g['videos']))
        self.assertEqual([self.extra['starts'][v] for v in g['videos']],
                         [1798776180, 1798776223, 1798776228, 1798776301])
        items = {it['id']: it for it in self.extra['items']}
        for vid in g['videos']:
            self.assertIn(vid, items)
            self.assertTrue(items[vid]['auto'])
            self.assertGreaterEqual(items[vid]['durationSec'], 600)
        self.assertEqual(items['jCdR_uXwcDI']['ch'], 'kanato')
        self.assertEqual(items['J2meC1Im6Ok']['ch'], 'seraph')
        self.assertEqual(items['DFcE6bHZNwg']['ch'], 'watarai_hibari')
        self.assertEqual(items['dgEkOz4nw_Q']['ch'], 'shikinagi_akira')
        # 1/1 4시점은 전부 실측 시작 시각(exact) — 앱 extraGroupFor 가 그대로 4시점으로 돌려준다
        from datetime import datetime, timedelta, timezone
        kst = timezone(timedelta(hours=9))
        d = {vid: datetime.fromtimestamp(self.extra['starts'][vid], kst).strftime('%Y-%m-%d %H:%M') for vid in g['videos']}
        self.assertEqual(d, {v: '2027-01-01 13:03' for v in g['videos'][:3]} | {g['videos'][3]: '2027-01-01 13:05'})

    def test_auto_channels_are_not_preset_ids(self):
        preset_ids = {c['id'] for c in self.meta['channels']}
        # 보강 channels{} 에는 프리셋 채널 id(kanato 등)가 들어가면 안 된다 — 앱이 보강 채널로 오인한다
        for ch in self.extra['channels']:
            self.assertNotIn(ch, preset_ids, ch)
        self.assertNotIn('kanato', self.extra['channels'])
        self.assertEqual(self.extra['channels']['watarai_hibari'], {'name': '히바리', 'ja': '渡会雲雀'})
        self.assertEqual(self.extra['channels']['amamiya_kokoro'], {'name': '코코로', 'ja': '天宮こころ'})

    def test_other_auto_groups_are_real_collabs(self):
        auto = {g['id']: g for g in self.extra['groups'] if g.get('auto')}
        self.assertEqual(sorted(auto), ['mv-2026-12-27-horseracing', 'mv-2026-12-30-repo', 'mv-2027-01-01-minecraft'])
        self.assertEqual(auto['mv-2026-12-30-repo']['videos'], ['NPIrpNYlX8s', 'r3UhDvqKNLs', 'kTdseqmKD6M', '3BAElgggvms'])
        self.assertEqual(len(auto['mv-2026-12-27-horseracing']['videos']), 3)
        # 12/30 은 아카이브에 이미 있던 4시점 — auto 항목을 새로 만들지 않는다
        item_ids = {it['id'] for it in self.extra['items']}
        self.assertFalse(any(v in item_ids for v in auto['mv-2026-12-30-repo']['videos']))
        # 모든 자동 묶음 2~4시점 · 영상 id 11자 · 기존 24묶음과 영상 겹침 없음
        manual_vids = set()
        for g in self.extra['groups']:
            if not g.get('auto'):
                manual_vids.update(g['videos'])
        for g in auto.values():
            self.assertTrue(2 <= len(g['videos']) <= 4)
            self.assertTrue(all(m.ID_RE.match(v) for v in g['videos']))
            self.assertEqual(len(set(g['videos'])), len(g['videos']))
            self.assertFalse(set(g['videos']) & manual_vids)

    def test_real_data_pipeline_detects_volta_group_offline(self):
        """실제 data/channels + Holodex 응답 캐시(만들어 둔 JSON)로 collect() 가 1/1 볼택션 4시점을 잡는다."""
        livers = m.load_livers()
        presets = m.load_channels_meta()
        docs = m.load_channel_docs()
        fx_rows = json.loads((Path(__file__).resolve().parent / 'fixtures' / 'holodex_2027-01-01_volta.json').read_text(encoding='utf-8'))
        worker = {vid: {'id': vid, 'status': 'past', 'durationSec': dur, 'actualStartTime': start, 'title': t, 'chName': n}
                  for vid, dur, start, t, n in [
                      ('jCdR_uXwcDI', 28297, '2027-01-01T04:03:00Z', 't', '風楽奏斗 / Fura Kanato'),
                      ('J2meC1Im6Ok', 28286, '2027-01-01T04:03:43Z', 't', 'セラフ・ダズルガーデン / Seraph Dazzlegarden'),
                      ('DFcE6bHZNwg', 28329, '2027-01-01T04:03:48Z', 't', '渡会雲雀 / Watarai Hibari'),
                      ('dgEkOz4nw_Q', 28242, '2027-01-01T04:05:01Z', 't', '四季凪アキラ / Shikinagi Akira'),
                  ]}
        extra = copy.deepcopy(self.extra)
        # 자동 묶음을 빼고 실측 24묶음만 있는 상태로 되돌려 자동 수집이 같은 결과를 내는지 본다
        extra['groups'] = [g for g in extra['groups'] if not g.get('auto')]
        auto_item_ids = {it['id'] for it in extra['items'] if it.get('auto')}
        extra['items'] = [it for it in extra['items'] if not it.get('auto')]
        auto_starts = ('jCdR_uXwcDI', 'J2meC1Im6Ok', 'DFcE6bHZNwg', 'dgEkOz4nw_Q')
        for v in auto_starts:
            extra['starts'].pop(v, None)
        extra['channels'].pop('amamiya_kokoro', None)
        extra['channels'].pop('takamiya_rion', None)
        see = {'hx': []}

        def hx_fn(lo, hi):
            see['hx'].append((lo, hi))
            return [r for r in fx_rows if lo <= m.iso_to_sec(r['available_at']) <= hi]

        with tempfile.TemporaryDirectory() as tmp:
            extra_path = Path(tmp) / 'multiview-extra.json'
            state_path = Path(tmp) / 'multiview-collab-state.json'
            extra_path.write_text(json.dumps(extra, ensure_ascii=False), encoding='utf-8')
            state_path.write_text(json.dumps({'version': 1, 'checked': {}}), encoding='utf-8')
            with mock.patch.object(m, 'EXTRA_PATH', extra_path), mock.patch.object(m, 'STATE_PATH', state_path):
                res = m.collect(anchor_ids=['jCdR_uXwcDI', 'J2meC1Im6Ok'], today='2027-01-02', livers=livers, presets=presets,
                                channel_docs=docs, extra=extra, state={'version': 1, 'checked': {}},
                                worker_fn=lambda ids: {k: v for k, v in worker.items() if k in ids}, holodex_fn=hx_fn)
            doc = json.loads(extra_path.read_text(encoding='utf-8'))
        g = next((x for x in doc['groups'] if x['id'] == 'mv-2027-01-01-minecraft'), None)
        self.assertIsNotNone(g)
        self.assertEqual(g['videos'], ['jCdR_uXwcDI', 'J2meC1Im6Ok', 'DFcE6bHZNwg', 'dgEkOz4nw_Q'])
        self.assertEqual([doc['starts'][v] for v in g['videos']], [1798776180, 1798776223, 1798776228, 1798776301])
        self.assertEqual(sorted(it['id'] for it in doc['items'] if it.get('auto')), sorted(auto_starts))
        self.assertEqual(len([x for x in doc['groups'] if not x.get('auto')]), 27)
        self.assertTrue(auto_item_ids)  # 픽스처 sanity
        self.assertTrue(see['hx'])


if __name__ == '__main__':
    unittest.main()
