#!/usr/bin/env python3
"""범용 멀티뷰 합방 자동 수집 (v2.4.5) — `data/multiview-extra.json` 에 자동 묶음 추가.

특정 멤버를 하드코딩하지 않는다. `data/channels/*.json`(누나·언니 프리셋 전원)의
최근 합방 후보 방송을 앵커로 잡고, Holodex 공개 API 로 같은 시간대(±30분)의
니지산지 개인 시점 방송을 조회해 같은 합방인 것만 2~4시점 묶음으로 병합한다.

흐름
  1. 앵커 — `data/channels/*.json`(collab 제외)에서 최근 N일(`--days`, 기본 7) 방송 중
     쇼츠·클립·MV/커버·멘겐·니지멘마·솔로·VCR/VALORANT/AmongUs 가 아닌 개인 라이버 채널의
     방송. `duration` 이 빈칸이어도 워커 `/video?ids=…` 로 actualStartTime·durationSec 를
     직접 조회해 이미 끝났고 10분 이상이면 통과한다(2027-01-01 볼택션 마크가 안 잡혔던
     원인 해결). 아직 생방·예정이거나 10분 미만이면 뺀다.
  2. 후보 — Holodex `/videos?org=Nijisanji&type=stream&include=mentions,simulcasts` 를
     앵커 주변 ±30분(겹치는 구간은 합쳐서) 조회한다. 응답의 channel.id 가
     `data/nijisanji-livers.json` 의 개인 라이버(yt)에 속해야 '개인 시점'이다 —
     유닛 공식 채널·공식 채널 방송은 시점이 아니다. 10분 미만·생방/예정·제외 표기도 뺀다.
  3. 같은 합방 판정 (`match_pair`) — 시작 시각 차 ≤30분이어야 하고,
       · 확정 신호 하나: Holodex simulcasts(같은 방송으로 묶인 시점) · 서로의 채널을
         언급(mentions 상호, 또는 서로 제목에 이름) · 같은 유닛 이름이 두 제목에 모두 있고
         같은 세션(시작 ±30분, 종료 ±30분)
       · 약한 신호는 '개인 연결'(한쪽이라도 상대 채널 언급/제목에 상대 이름, 또는 공유
         유닛 이름이 두 제목에) + '맥락'(같은 게임/시리즈 topic, 같은 해시태그, 두 제목 모두
         합방 표기 w/·with·コラボ·4人…) + 같은 세션(종료 시각도 ±30분)일 때만 인정.
     같은 게임·같은 시각만으로는 절대 잇지 않는다 — 36인 대회 다른 팀, 시간만 겹친 무관한
     솔로 방송 오탐을 막기 위해서다.
  4. 묶음 — 연결 요소(components)가 활성 앵커를 포함하고 서로 다른 개인 채널 2~4명이면
     묶음 하나로 만든다. 4명 초과·유닛 인원 4명 초과(participantEstimate>4)는 버린다.
     시작 시각 오름차순으로 videos 를 세우고, 아카이브에 없거나 duration 이 비어 쓸 수 없는
     시점만 items[] 에 넣는다(이미 쓸 수 있는 아카이브 항목은 건드리지 않는다).
  5. 병합 — 기존 검증된 묶음·항목·starts 는 절대 덮어쓰거나 지우지 않는다. 새 묶음/항목만
     id 기준 중복 없이 뒤에 추가한다. 이미 어떤 묶음에든 든 영상이 낀 새 묶음은 건너뛴다.
     자동 수집 상한은 4시점 그대로 — 손으로 검증해 넣은 5시점 묶음(v2.4.8 04.04 予選 등)은
     기존 묶음으로 그대로 보존된다(covered 에도 포함).

자동 수집 상태 — `data/multiview-collab-state.json` 의 checked{앵커 id: {on, result}}.
무인 실행(워크플로)에서 이미 묶음이 된 앵커와 그날 이미 확인한(묶음 없음) 앵커를 건너뛰어
매 10분 실행이 Holodex 를 다시 훑지 않게 한다. `--anchor-id` / `--recheck` 는 상태를 무시한다.

실패 안전 — HOLODEX_API_KEY 없음 · Holodex/워커 요청 실패 · 예외 시에는 아무 파일도 바꾸지
않고 경고만 남긴다(exit 0).

사용법
  HOLODEX_API_KEY=... python3 scripts/sync_multiview_collabs.py [--days 7] [--dry-run] [--verbose]
  python3 scripts/sync_multiview_collabs.py --anchor-id jCdR_uXwcDI,J2meC1Im6Ok --dry-run
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
CHANNELS_DIR = DATA / 'channels'
EXTRA_PATH = DATA / 'multiview-extra.json'
STATE_PATH = DATA / 'multiview-collab-state.json'
LIVERS_PATH = DATA / 'nijisanji-livers.json'
CHANNELS_META_PATH = DATA / 'channels.json'

WORKER = os.environ.get('ARCHIVE_WORKER_BASE', 'https://archive-yt-proxy.hrmnt8687.workers.dev').rstrip('/')
HOLODEX = os.environ.get('HOLODEX_API_BASE', 'https://holodex.net/api/v2').rstrip('/')

DEFAULT_DAYS = 7
WINDOW_SEC = 30 * 60           # 같은 세션으로 볼 시작·종료 시각 차 상한(±30분)
MAX_VIEWS = 4                  # 최대 4시점
MIN_DURATION_SEC = 600         # 10분 미만은 시점이 아니다
WORKER_BATCH = 50              # 워커 /video?ids= 한 번에 50개
HOLODEX_PAGE = 50
HOLODEX_MAX_PAGES = 40
HOLODEX_SLEEP = 1.0            # Holodex 요청 간 최소 간격(초)

ID_RE = re.compile(r'^[A-Za-z0-9_-]{11}$')

# 자동 수집으로 묶음이 새로 붙을 때 note 끝에 한 번만 덧붙인다.
AUTO_NOTE = ' auto:true 인 groups·items 는 scripts/sync_multiview_collabs.py 가 Holodex 로 자동 수집한 것(기존 실측 보강은 그대로 보존).'

# 아카이브 앱 `src/services/multiview.js` 의 제외 규칙과 같은 기준.
BLOCK_RE = re.compile(r'(?:^|[^A-Za-z])VCR(?![A-Za-z])|VALORANT|ヴァロラント|ヴァロ|발로란트|Among\s*Us|AmongUs|アモアス|어몽어스', re.I)
NONLIVE_RE = re.compile('|'.join([
    r'(?:^|[^A-Za-z])MV(?:[^A-Za-z]|$)',
    r'ミュージックビデオ', r'Music\s*Video', r'뮤직비디오', r'뮤비',
    r'歌ってみた', r'歌って見た', r'カバー', r'(?:^|[^A-Za-z])cover(?:[^A-Za-z]|$)', r'커버',
    r'踊ってみた', r'弾いてみた', r'演奏切り抜き', r'切り抜き', r'きりぬき', r'클립',
    r'(?:^|[^A-Za-z])shorts?(?:[^A-Za-z]|$)', r'ショート', r'쇼츠',
    r'質問箱', r'ティザー', r'teaser', r'티저', r'予告', r'예고', r'告知PV', r'告知動画', r'グッズ', r'굿즈',
    r'ボイス', r'보이스', r'試聴', r'ダイジェスト', r'ハイライト', r'トレーラー', r'trailer',
    r'プレミア', r'프리미어', r'premier', r'(?:^|[^A-Za-z])PV(?:[^A-Za-z]|$)',
]), re.I)
SOLO_RE = re.compile(r'ソロ(?!モン)|솔로')
NIJIMENMA_RE = re.compile(r'にじメンマ|ニジメンマ|니지\s*멘마')
MENGEN_RE = re.compile(r'メン限|メンバー限定|メンバーシップ限定|メンバーシップ|멘겐|멤버십\s*한정|멤버\s*한정|멤버한정')
COLLAB_RE = re.compile(
    r'コラボ|합방|콜라보|合流|協力|共演|ゲスト|guests?\b|視点|視點|w\s*/|with\b|一緒|いっしょ|みんなで|'
    r'四人|二人|三人|4人|2人|3人|同期|チーム|팀|対決|대결|同時視聴|동시시청|凸待ち|逆凸|顔合わせ', re.I)
HASHTAG_RE = re.compile(r'[#＃]([^\s#＃【】\[\]()（）{}「」『』,、。.!?！？]+)')
BRACKET_RE = re.compile(r'^\s*[【\[（(]([^】\]）)]+)[】\]）)]')

# 어느 방송에나 붙는 흔한 해시태그·시리즈 — 공유 신호로 세지 않는다 (앱 JUNK_HASHTAGS·JUNK_SERIES 미러).
JUNK_HASHTAGS = {re.sub(r'\s+', '', s) for s in (
    'にじさんじ', '니지산지', 'nijisanji', 'にじさんじライバー', 'ライバー', '버튜버', 'vtuber', 'vtube',
    'shorts', 'short', 'ショート', '切り抜き', 'おすすめ', '공식', '公式', 'official', '라이브', 'live',
    '雑談', 'ざつだん', '歌枠', '歌ってみた', '歌配信', 'ゲーム', 'ゲーム実況', '実況', 'コラボ', 'メン限',
    'メンバー限定', 'メンバーシップ', '同時視聴', '夜活', '凸待ち', '記念', '記念配信', '初配信',
)}
# 같은 게임·기획을 가리키지 않는 Holodex topic — 맥락 신호로 쓰지 않는다.
JUNK_TOPICS = {
    'freechat', 'chat', '雑談', 'singing', 'karaoke', 'drawing', 'asmr', 'other', 'irl', 'food',
    'cooking', 'drinking', 'reaction', 'watchalong', 'zatsudan', 'talk',
}
# 시리즈로 묶기에 너무 흔한 말.
JUNK_SERIES = {re.sub(r'\s+', '', s).lower() for s in (
    '雑談', 'ざつだん', '歌枠', '歌ってみた', '歌配信', 'ゲーム', 'ゲーム実況', '実況', 'コラボ', 'メン限',
    'メンバー限定', 'メンバーシップ', '同時視聴', '夜活', '凸待ち', '切り抜き', 'きりぬき', 'shorts', 'short',
    'ショート', '告知', 'お知らせ', 'おしらせ', '記念', '記念配信', '振り返り', '初配信', 'おはよう', '잡담',
    '노래', '커버', '멘겐', '멤버십', '기념', '생일', '誕生日', '연하장', '年賀状', 'アニメ', '애니', 'pv', '티저',
    '티저pv', '리액션', 'リアクション', '동시시청', '雑談配信', 'おしゃべり', 'ラジオ', 'レディオ', 'radio',
    '逆凸', '雑談ラジオ', '雑談枠', 'コラボ歌枠', '雑談回', 'コラボ回', '歌枠コラボ', '雑談コラボ', 'コラボ雑談',
    '歌枠配信', 'ラジオ配信', '同時視聴配信', '参加型', '視聴者参加型', 'リスナー参加型', '朝活', 'あさかつ',
    '아사카츠', '아침방송', '아사카츠아침방송', 'お披露目', 'おひろめ', '歌枠', '好きな曲', '歌',
)}

# 유닛 별칭 보충 — 제목에 쓰이는 줄임 이름 (앱 `UNIT_EXTRA_ALIASES` 미러).
UNIT_EXTRA_ALIASES = {
    'voltaction': ['ヴォルタ', 'ボルタ', 'ヴォルタクション', 'ボルタクション', 'VOLTA'],
    'vdlz': ['VΔLZ', 'VDLZ', 'ぶいでるた'],
    'splare': ['すぷれあ', 'スプレア'],
    'oriens': ['Oriens', 'オリエンス'],
    'rof_mao': ['ROF-MAO', 'ろふまお', 'ロフマオ'],
    'fac2rs': ['FAC2RS', 'ファクトゥールズ', '팍투르즈'],
    '3skm': ['3SKM'],
    'y4t4': ['Y4T4'],
    'rhyzygy': ['RhyZyGy'],
}


# ────────────────────────────────────────────────────────────── 공통 유틸

def now_kst():
    return datetime.now(KST).replace(microsecond=0)


def today_kst_str():
    return os.environ.get('ARCHIVE_TODAY') or now_kst().strftime('%Y-%m-%d')


def iso_to_sec(iso):
    s = str(iso or '').strip()
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace('Z', '+00:00'))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    sec = int(dt.timestamp())
    return sec if sec > 0 else None


def kst_date_of(sec):
    return datetime.fromtimestamp(int(sec), KST).strftime('%Y-%m-%d')


def kst_time_of(sec):
    return datetime.fromtimestamp(int(sec), KST).strftime('%H:%M')


def kst_sec_of(date, time):
    d = re.match(r'^(\d{4})-(\d{2})-(\d{2})$', str(date or ''))
    t = re.match(r'^(\d{1,2}):(\d{2})$', str(time or '').strip())
    if not d or not t:
        return None
    dt = datetime(int(d.group(1)), int(d.group(2)), int(d.group(3)), int(t.group(1)), int(t.group(2)), tzinfo=KST)
    return int(dt.timestamp())


def parse_duration(text):
    m = re.match(r'^(\d{1,3}):(\d{2})(?::(\d{2}))?$', str(text or '').strip())
    if not m:
        return None
    if m.group(3) is not None:
        return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3))
    return int(m.group(1)) * 60 + int(m.group(2))


def fmt_duration(sec):
    n = int(sec or 0)
    if n <= 0:
        return ''
    h, rem = divmod(n, 3600)
    m, s = divmod(rem, 60)
    if h:
        return f'{h}:{m:02d}:{s:02d}'
    return f'{m}:{s:02d}'


def duration_sec_of_item(it):
    """data/channels 항목의 durationSec 또는 duration 문자열 → 초(없으면 None)."""
    if not it:
        return None
    ds = it.get('durationSec')
    if isinstance(ds, (int, float)) and ds > 0:
        return int(ds)
    return parse_duration(it.get('duration'))


def norm_series(text):
    s = unicodedata.normalize('NFKC', str(text or '')).lower()
    return re.sub(r'[\s_\-・:：/／\\!?！？,.。·]+', '', s)


# ── 팀 태그 불일치 가드 (v2.4.7) — 앱 `src/services/multiview.js` 와 같은 규칙 ──────
# 다인원 대회·팀전에서 서로 다른 팀이 같은 해시태그(#にじイカ祭り2025 등)·같은 세션만으로 한 묶음에
# 섞이는 오탐을 막는다. 제목에 명시된 팀 태그(#○○WIN·○○WIN·チーム○○·TEAM ○○)가 서로 다르면
# 절대 잇지 않는다. 한쪽 제목에 다른 쪽 팀 태그 이름(カニハンWIN → カニハン)이 보이면 같은 팀으로 본다
# — セラフ의 「今年はカニハンコで優勝」 = マナ의 #カニハンWIN 팀.
TEAM_ASCII_RE = re.compile(r'^[a-z0-9]+$')
TEAM_GENERIC = {
    '練習', 'れんしゅう', '顔合わせ', '顔合', '顔あわせ', '対決', '対戦', '戦', 'の', 'みんな', 'メンバー',
    '集合', '集会', '対抗', '対抗戦', '合同', '合同練習', '打ち上げ', '結成', '紹介',
}
TEAM_HASH_RE = re.compile(r'[#＃]([^\s#＃【】\[\]()（）{}「」『』,、。.!?！？]+)')
TEAM_BARE_RE = re.compile(
    r'(?:^|[\s　、。,.!！?？|｜【\[（(「『~～・])([A-Za-z0-9ぁ-んァ-ヶー一-龠]{2,}?)(?:WIN|Win)'
    r'(?=$|[\s　、。,.!！?？】\]）)」』|｜])')
TEAM_LABEL_RE = re.compile(
    r'(?:^|[\s　、。,.!！?？|｜【\[（(「『】\]])(vs|VS|対)?\s*(?:チーム|TEAM|Team)\s*[：:・]?\s*'
    r'([A-Za-z0-9]{1,6}|[ァ-ヶー]{2,}|[一-龠]{2,})')


def norm_team_key(s):
    s = unicodedata.normalize('NFKC', str(s or '')).lower()
    return re.sub(r'[\s_\-・:：/／\\!?！？,.。·★☆♪\[\]【】()（）「」『』]', '', s)


def team_tag_keys(title):
    """제목에 명시된 팀 태그 키(정규화) — `#○○WIN`·`○○WIN`·`チーム○○`·`TEAM ○○`."""
    t = unicodedata.normalize('NFKC', str(title or ''))
    keys = set()
    if not t:
        return keys
    for m in TEAM_HASH_RE.finditer(t):
        h = m.group(1)
        if len(h) >= 4 and h.lower().endswith('win'):
            k = norm_team_key(h[:-3])
            if len(k) >= 2:
                keys.add(k)
    for m in TEAM_BARE_RE.finditer(t):
        k = norm_team_key(m.group(1))
        if len(k) >= 2:
            keys.add(k)
    for m in TEAM_LABEL_RE.finditer(t):
        if m.group(1):
            continue  # vsチーム7 같은 상대 팀 언급
        raw = m.group(2)
        if raw in TEAM_GENERIC:
            continue
        k = norm_team_key(raw)
        if len(k) >= 2 or re.fullmatch(r'[a-z0-9]', k):
            keys.add(k)
    return keys


def _title_has_team_base(text_lower, base):
    if not base:
        return False
    if not TEAM_ASCII_RE.match(base):
        return base in text_lower
    if len(base) < 3:
        return False
    for m in re.finditer(re.escape(base), text_lower):
        i, j = m.start(), m.end()
        before = text_lower[i - 1] if i > 0 else ''
        after = text_lower[j] if j < len(text_lower) else ''
        if not re.match(r'[a-z0-9]', before or '-') and not re.match(r'[a-z0-9]', after or '-'):
            return True
    return False


def team_keys_for(rec, bases=None):
    """이 시점이 속한 팀 키 집합 — 명시 태그 + (같은 후보군의 다른 팀 태그 이름이 제목에 보이면) 그 팀."""
    keys = set(rec.get('team_tags') if rec.get('team_tags') is not None else team_tag_keys(rec.get('title')))
    tl = unicodedata.normalize('NFKC', str(rec.get('title') or '')).lower()
    for b in (bases or ()):
        if len(b) >= 3 and _title_has_team_base(tl, b):
            keys.add(b)
    return keys


def team_tag_conflict(a, b, bases=None):
    """두 시점이 서로 다른 팀 태그를 달았나 — 양쪽 다 팀을 밝혔는데 겹치는 팀이 없으면 충돌."""
    ta = team_keys_for(a, bases)
    tb = team_keys_for(b, bases)
    if not ta or not tb:
        return False
    return not (ta & tb)


def norm_hashtag(tag):
    return norm_series(tag)


def hashtags_of_title(title):
    out = set()
    for m in HASHTAG_RE.finditer(str(title or '')):
        k = norm_hashtag(m.group(1))
        if len(k) >= 2 and k not in JUNK_HASHTAGS:
            out.add(k)
    return out


def series_key_of(topic_id, title):
    """Holodex topic_id 우선, 없으면 제목 첫 【…】 괄호. 흔한 말이면 빈 문자열."""
    t = norm_series(topic_id)
    if t and t not in JUNK_TOPICS and t not in JUNK_SERIES:
        return t
    m = BRACKET_RE.match(str(title or ''))
    if m:
        b = norm_series(m.group(1))
        if len(b) >= 2 and b not in JUNK_SERIES and b not in JUNK_TOPICS:
            return b
    return ''


# ────────────────────────────────────────────────────────────── 라이버·유닛 사전

def _add_token(out, x):
    s = str(x or '').strip()
    if len(s) >= 2:
        out.add(s)


def name_tokens_of_liver(liver):
    """제목에서 이 라이버를 가리킬 수 있는 이름 조각 (전체 이름·성/이름·별칭·영문)."""
    out = set()
    if not liver:
        return []
    for k in ('ja', 'ko', 'en'):
        _add_token(out, liver.get(k))
    for a in (liver.get('aliases') or []):
        _add_token(out, a)
    if liver.get('koShort'):
        _add_token(out, liver.get('koShort'))
    ja_core = re.sub(r'[（(].*$', '', str(liver.get('ja') or '')).strip()
    _add_token(out, ja_core)
    for part in re.split(r'[・\s]+', ja_core):
        _add_token(out, part)
    m = re.match(r'^([\u4e00-\u9fff]{2,})([\u3040-\u30ff]{2,})$', ja_core)
    if m:
        _add_token(out, m.group(1))
        _add_token(out, m.group(2))
    if re.fullmatch(r'[\u4e00-\u9fff]{4,}', ja_core):
        _add_token(out, ja_core[:2])
        _add_token(out, ja_core[-2:])
    for part in str(liver.get('en') or '').split():
        _add_token(out, part)
    for part in str(liver.get('ko') or '').split():
        _add_token(out, part)
    return sorted(out, key=len, reverse=True)


def _is_ascii_token(s):
    return bool(re.fullmatch(r'[0-9a-z][0-9a-z .\-]*', s))


def _is_kana_only(s):
    return bool(re.fullmatch(r'[\u3040-\u30ff]+', s))


def _is_katakana(ch):
    return bool(ch) and '\u30a0' <= ch <= '\u30ff'


def name_in_text(tokens, text):
    """제목에 이 라이버 이름(조각)이 나오나. 짧은 가나(ライ 등)는 앞뒤 글자 경계를 본다
    (ライブ·ライバー 오탐 방지)."""
    t = str(text or '')
    if not t:
        return False
    tl = t.lower()
    for tok in tokens or []:
        s = str(tok or '').strip().lower()
        if not s:
            continue
        if _is_ascii_token(s):
            if re.search(r'(?<![0-9a-z])' + re.escape(s) + r'(?![0-9a-z])', tl):
                return True
        elif _is_kana_only(s) and len(s) <= 2:
            # 짧은 가나(ライ·ネス 등) — 앞이나 뒤가 가나(가타카나)로 이어지면 다른 낱말의 일부다
            # (ライブ·ライバー·ネスト 오탐 방지). 조사(と·は)·구두점이 붙는 건 통과.
            for mt in re.finditer(re.escape(s), t):
                i, j = mt.start(), mt.end()
                if _is_katakana(t[i - 1] if i > 0 else '') or _is_katakana(t[j] if j < len(t) else ''):
                    continue
                return True
        elif s in tl:
            return True
    return False


def unit_names_of(unit):
    names = set()
    for k in ('ja', 'ko', 'en', 'key'):
        _add_token(names, unit.get(k))
    ja = str(unit.get('ja') or '')
    for part in re.split(r'[/／]', ja):
        _add_token(names, part.strip())
    for a in (unit.get('aliases') or []):
        _add_token(names, a)
    for a in UNIT_EXTRA_ALIASES.get(unit.get('key') or '', []):
        _add_token(names, a)
    return sorted(names, key=len, reverse=True)


def unit_in_text(unit, text):
    t = str(text or '')
    if not t:
        return False
    tl = t.lower()
    for nm in unit.get('_names') or unit_names_of(unit):
        s = str(nm).strip().lower()
        if not s:
            continue
        if _is_ascii_token(s):
            if re.search(r'(?<![0-9a-z])' + re.escape(s) + r'(?![0-9a-z])', tl):
                return True
        elif s in tl:
            return True
    return False


def units_mentioned_in(title, livers):
    out = []
    for u in livers['units_list']:
        if unit_in_text(u, title):
            out.append(u['key'])
    return out


def load_livers(path=None):
    path = Path(path) if path is not None else LIVERS_PATH
    doc = json.loads(Path(path).read_text(encoding='utf-8'))
    by_yt, by_key = {}, {}
    for lv in doc.get('livers') or []:
        if not lv.get('key'):
            continue
        if lv.get('yt'):
            by_yt[lv['yt']] = lv
        by_key[lv['key']] = lv
    units_list, units_by_key = [], {}
    for u in doc.get('units') or []:
        if not u.get('key'):
            continue
        u = dict(u)
        u['_names'] = unit_names_of(u)
        u['_size'] = len(u.get('members') or [])
        units_list.append(u)
        units_by_key[u['key']] = u
    tokens = {k: name_tokens_of_liver(lv) for k, lv in by_key.items()}
    return {'by_yt': by_yt, 'by_key': by_key, 'units_list': units_list, 'units_by_key': units_by_key, 'tokens': tokens}


def short_name_of_liver(liver):
    """짧은 표시 이름 — 사전 koShort → 한국어 이름의 이름 부분(마지막 낱말) → 한국어/일본어 이름."""
    if not liver:
        return ''
    if liver.get('koShort'):
        return str(liver['koShort']).strip()
    ko = str(liver.get('ko') or '').strip()
    parts = ko.split()
    if len(parts) >= 2:
        return parts[-1]
    return ko or str(liver.get('ja') or '').strip() or str(liver.get('key') or '')


# ────────────────────────────────────────────────────────────── 정적 가드

def static_guard(it):
    """시점 후보로 볼 수 없는 항목이면 사유 문자열, 통과면 ''."""
    vid = str(it.get('id') or '')
    if not ID_RE.match(vid):
        return 'bad_id'
    if it.get('isShort'):
        return 'short'
    yt = str(it.get('ytType') or '').strip().lower()
    if yt in ('short', 'clip', 'video'):
        return 'yt_' + yt
    if it.get('mengen') is True:
        return 'mengen'
    title = str(it.get('title') or '')
    if MENGEN_RE.search(title):
        return 'mengen'
    if NIJIMENMA_RE.search(title):
        return 'nijimenma'
    if BLOCK_RE.search(title):
        return 'block'
    if SOLO_RE.search(re.sub(r'\s+', '', title)):
        return 'solo'
    if NONLIVE_RE.search(title):
        return 'nonlive'
    return ''


# ────────────────────────────────────────────────────────────── 데이터 로드

def load_json(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def load_channels_meta(path=None):
    path = Path(path) if path is not None else CHANNELS_META_PATH
    doc = load_json(path)
    presets = [c for c in (doc.get('channels') or []) if c and c.get('id')]
    by_id = {c['id']: c for c in presets}
    by_yt = {c['ytChannelId']: c for c in presets if c.get('ytChannelId')}
    return {'presets': presets, 'by_id': by_id, 'by_yt': by_yt}


def load_channel_docs(channels_dir=None):
    """{채널 id: [항목…]} — data/channels/*.json (collab 포함)."""
    channels_dir = Path(channels_dir) if channels_dir is not None else CHANNELS_DIR
    docs = {}
    for p in sorted(Path(channels_dir).glob('*.json')):
        try:
            doc = load_json(p)
        except Exception:
            continue
        docs[doc.get('id') or p.stem] = doc.get('items') or []
    return docs


def archive_pool_of(channel_docs):
    """data/channels/*.json(collab 제외)의 영상 id → {'item', 'ch', 'doc'}."""
    pool = {}
    for doc_id, items in channel_docs.items():
        if doc_id == 'collab':
            continue
        for it in items:
            vid = str(it.get('id') or '')
            if not vid or vid in pool:
                continue
            ch = it.get('ch') or doc_id
            if ch == 'collab':
                continue
            pool[vid] = {'item': it, 'ch': ch, 'doc': doc_id}
    return pool


def load_extra(path=None):
    p = Path(path) if path is not None else EXTRA_PATH
    if not p.exists():
        return {'version': 1, 'generatedAt': today_kst_str(), 'starts': {}, 'channels': {}, 'items': [], 'groups': [], 'excluded': []}
    return load_json(p)


def load_state(path=None):
    p = Path(path) if path is not None else STATE_PATH
    if not p.exists():
        return {'version': 1, 'checked': {}}
    try:
        doc = load_json(p)
        if not isinstance(doc, dict) or not isinstance(doc.get('checked'), dict):
            return {'version': 1, 'checked': {}}
        return doc
    except Exception:
        return {'version': 1, 'checked': {}}


# ────────────────────────────────────────────────────────────── 앵커 선별

def select_anchors(channel_docs, presets, livers, date_from, date_to, anchor_ids=None):
    """data/channels/*.json 의 개인 라이버 채널 방송 중 기간 안(또는 지정 id)의 시점 후보."""
    out, seen = [], set()
    for doc_id, items in channel_docs.items():
        if doc_id == 'collab':
            continue
        preset = presets['by_id'].get(doc_id)
        if not preset:
            continue
        yt = preset.get('ytChannelId') or ''
        liver = livers['by_yt'].get(yt)
        if not liver:
            continue  # 유닛·공식 채널은 개인 시점이 아니다
        for it in items:
            vid = str(it.get('id') or '')
            if anchor_ids is not None:
                if vid not in anchor_ids:
                    continue
            else:
                d = str(it.get('date') or '')
                if not (date_from <= d <= date_to):
                    continue
            if vid in seen:
                continue
            if not it.get('date') or not it.get('time'):
                continue
            if static_guard(it):
                continue
            seen.add(vid)
            out.append({
                'id': vid, 'title': str(it.get('title') or ''), 'ch': it.get('ch') or doc_id,
                'yt': yt, 'liver_key': liver['key'], 'date': str(it.get('date') or ''),
                'time': str(it.get('time') or ''), 'archive': it,
            })
    return out


def apply_worker_info(anchors, worker_info):
    """워커 /video?ids= 응답으로 앵커의 실제 시작 시각·길이를 채우고, 끝난 10분 이상 방송만 남긴다."""
    kept, skipped = [], []
    for a in anchors:
        w = (worker_info or {}).get(a['id'])
        if w:
            status = str(w.get('status') or '')
            dur = int(w.get('durationSec') or 0)
            if status != 'past':
                skipped.append((a['id'], f'not_ended:{status or "?"}'))
                continue
            if dur < MIN_DURATION_SEC:
                skipped.append((a['id'], f'short:{dur}'))
                continue
            actual = iso_to_sec(w.get('actualStartTime') or '')
            start = actual or iso_to_sec(w.get('start') or '') or kst_sec_of(a['date'], a['time'])
            if not start:
                skipped.append((a['id'], 'no_start'))
                continue
            a['start'] = start
            a['dur'] = dur
            a['actual'] = bool(actual)
            a['yt_title'] = str(w.get('title') or '')
            a['yt_chName'] = str(w.get('chName') or '')
            kept.append(a)
            continue
        # 워커 응답에 없는 영상 — 아카이브 duration 이 10분 이상이고 시작 시각이 과거면 통과
        dsec = duration_sec_of_item(a.get('archive'))
        sec = kst_sec_of(a['date'], a['time'])
        if dsec is None or dsec < MIN_DURATION_SEC:
            skipped.append((a['id'], 'no_duration'))
            continue
        if sec is None or kst_date_of(sec) > today_kst_str() or (kst_date_of(sec) == today_kst_str() and sec > int(time.time())):
            skipped.append((a['id'], 'not_past'))
            continue
        a['start'] = sec
        a['dur'] = dsec
        a['actual'] = False
        a['yt_title'] = a['title']
        a['yt_chName'] = ''
        kept.append(a)
    return kept, skipped


# ────────────────────────────────────────────────────────────── 네트워크

class NetError(Exception):
    pass


def _http_json(url, headers=None, timeout=30, retries=3, backoff=3):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=headers or {})
            with urllib.request.urlopen(req, timeout=timeout) as res:
                return json.loads(res.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            last = e
            if e.code in (400, 404):
                return None
            if e.code == 429:
                time.sleep(10 + attempt * 10)
                continue
            time.sleep(backoff + attempt * backoff)
        except (urllib.error.URLError, TimeoutError, ValueError, json.JSONDecodeError) as e:
            last = e
            time.sleep(backoff + attempt * backoff)
    raise NetError(str(last))


def worker_video_info(ids, worker=WORKER):
    """워커 `/video?ids=…` → {id: {title, chId, chName, status, actualStartTime, durationSec, …}}.
    실패하면 NetError."""
    out = {}
    ids = [str(x) for x in ids if ID_RE.match(str(x or ''))]
    for i in range(0, len(ids), WORKER_BATCH):
        chunk = ids[i:i + WORKER_BATCH]
        url = f'{worker}/video?ids=' + ','.join(chunk)
        data = _http_json(url, headers={'Accept': 'application/json', 'User-Agent': 'archive-multiview-sync/1.0'})
        if not isinstance(data, dict) or not data.get('ok'):
            raise NetError('worker /video 응답 오류')
        for v in (data.get('videos') or []):
            if v and v.get('id'):
                out[str(v['id'])] = v
    return out


_holodex_last = [0.0]


def holodex_videos_in_window(from_sec, to_sec, key=None, sleep=HOLODEX_SLEEP):
    """Holodex `/videos?org=Nijisanji&type=stream&include=mentions,simulcasts` 를 [from, to] 구간에서
    offset 페이지네이션으로 모두 받는다. 실패하면 NetError."""
    key = key if key is not None else os.environ.get('HOLODEX_API_KEY', '')
    if not key:
        raise NetError('HOLODEX_API_KEY 없음')
    frm = datetime.fromtimestamp(int(from_sec), timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    to = datetime.fromtimestamp(int(to_sec), timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    rows, offset = [], 0
    for _ in range(HOLODEX_MAX_PAGES):
        wait = sleep - (time.time() - _holodex_last[0])
        if wait > 0:
            time.sleep(wait)
        _holodex_last[0] = time.time()
        params = {
            'org': 'Nijisanji', 'type': 'stream', 'from': frm, 'to': to,
            'limit': str(HOLODEX_PAGE), 'offset': str(offset), 'include': 'mentions,simulcasts',
        }
        url = f'{HOLODEX}/videos?' + urllib.parse.urlencode(params)
        page = _http_json(url, headers={
            'X-APIKEY': key, 'Accept': 'application/json', 'User-Agent': 'archive-multiview-sync/1.0',
        })
        if page is None:
            break
        if not isinstance(page, list):
            raise NetError('Holodex /videos 응답 형식 오류')
        rows.extend(page)
        if len(page) < HOLODEX_PAGE:
            break
        offset += HOLODEX_PAGE
    return rows


def merge_windows(starts, window=WINDOW_SEC):
    """앵커 시작 시각들 → 겹치는 [start-window, start+window] 구간을 하나로 합친 목록."""
    spans = sorted((int(s) - window, int(s) + window) for s in starts)
    out = []
    for lo, hi in spans:
        if out and lo <= out[-1][1]:
            if hi > out[-1][1]:
                out[-1][1] = hi
        else:
            out.append([lo, hi])
    return [(lo, hi) for lo, hi in out]


# ────────────────────────────────────────────────────────────── 기록·판정

def make_record(vid, title, yt, liver_key, ch, start, dur, livers, mentions=None, simulcasts=None, topic=''):
    liver = livers['by_key'].get(liver_key) or {}
    return {
        'id': str(vid), 'title': str(title or ''), 'yt': str(yt or ''), 'liver_key': str(liver_key or ''),
        'ch': str(ch or liver_key or ''), 'start': int(start), 'dur': int(dur or 0),
        'mentions': set(mentions or ()), 'simulcasts': set(simulcasts or ()),
        'series': series_key_of(topic, title), 'hashtags': hashtags_of_title(title),
        'team_tags': team_tag_keys(title),
        'tokens': livers['tokens'].get(liver_key) or name_tokens_of_liver(liver),
        'units': liver.get('units') or [],
    }


def record_from_holodex(item, livers, presets):
    """Holodex /videos 목록 항목 → 후보 시점 기록(개인 라이버·10분 이상·과거·가드 통과만)."""
    if not isinstance(item, dict):
        return None
    if str(item.get('type') or 'stream') != 'stream':
        return None
    vid = str(item.get('id') or '')
    if not ID_RE.match(vid):
        return None
    ch = item.get('channel') or {}
    yt = str(ch.get('id') or '')
    liver = livers['by_yt'].get(yt)
    if not liver:
        return None  # 유닛·공식 채널 등 개인 시점이 아님
    if str(item.get('status') or '') != 'past':
        return None
    dur = int(item.get('duration') or 0)
    if dur < MIN_DURATION_SEC:
        return None
    title = str(item.get('title') or '')
    if static_guard({'id': vid, 'title': title}):
        return None
    start = iso_to_sec(item.get('available_at') or item.get('start_actual') or '')
    if not start:
        return None
    preset = presets['by_yt'].get(yt)
    ch_id = preset['id'] if preset else liver['key']
    mentions = {str(m.get('id')) for m in (item.get('mentions') or []) if isinstance(m, dict) and m.get('id')}
    simulcasts = {str(s.get('id')) for s in (item.get('simulcasts') or []) if isinstance(s, dict) and s.get('id')}
    rec = make_record(vid, title, yt, liver['key'], ch_id, start, dur, livers,
                      mentions=mentions, simulcasts=simulcasts, topic=item.get('topic_id') or '')
    rec['chName'] = str(ch.get('name') or '')
    rec['hx_title'] = title
    return rec


def shared_unit_in_titles(a, b, livers):
    """두 시점이 같은 유닛(4인 이하)이고 두 제목 모두에 그 유닛 이름이 있나 → 유닛 key 또는 ''."""
    shared = set(a.get('units') or []) & set(b.get('units') or [])
    for u in sorted(shared):
        unit = livers['units_by_key'].get(u)
        if not unit:
            continue
        size = unit.get('_size') or len(unit.get('members') or [])
        if size < 2 or size > MAX_VIEWS:
            continue
        if unit_in_text(unit, a['title']) and unit_in_text(unit, b['title']):
            return u
    return ''


def match_pair(a, b, livers, window=WINDOW_SEC, max_views=MAX_VIEWS, team_bases=None):
    """a·b 가 같은 합방의 다른 시점인가 → 신호 dict(통과) 또는 None."""
    if not a or not b or a['id'] == b['id']:
        return None
    dt = abs(a['start'] - b['start'])
    if dt > window:
        return None
    # 서로 다른 팀 태그(#○○WIN · ○○WIN · チーム○○) — 같은 해시태그·같은 세션이어도 절대 잇지 않는다
    if team_tag_conflict(a, b, team_bases):
        return None
    dur_a, dur_b = int(a.get('dur') or 0), int(b.get('dur') or 0)
    end_diff = abs((a['start'] + dur_a) - (b['start'] + dur_b)) if (dur_a and dur_b) else None
    same_end = end_diff is not None and end_diff <= window

    simulcast = (b['id'] in a.get('simulcasts', ())) or (a['id'] in b.get('simulcasts', ()))
    m_ab = b.get('yt') in (a.get('mentions') or ())
    m_ba = a.get('yt') in (b.get('mentions') or ())
    mutual_mention = m_ab and m_ba
    oneway_mention = m_ab != m_ba

    t_ab = name_in_text(b.get('tokens') or (), a.get('title') or '')
    t_ba = name_in_text(a.get('tokens') or (), b.get('title') or '')
    mutual_title = t_ab and t_ba
    oneway_title = t_ab != t_ba

    shared_tag = bool((a.get('hashtags') or set()) & (b.get('hashtags') or set()))
    shared_series = bool(a.get('series') and a.get('series') == b.get('series'))
    collab_both = bool(COLLAB_RE.search(a.get('title') or '') and COLLAB_RE.search(b.get('title') or ''))
    unit_tie = shared_unit_in_titles(a, b, livers)

    personal = oneway_mention or oneway_title or bool(unit_tie)
    context = shared_series or shared_tag or collab_both or bool(unit_tie)
    strong = simulcast or mutual_mention or mutual_title or (bool(unit_tie) and same_end)
    accepted = strong or (personal and context and same_end)
    if not accepted:
        return None
    return {
        'simulcast': simulcast, 'mutual_mention': mutual_mention, 'oneway_mention': oneway_mention,
        'mutual_title': mutual_title, 'oneway_title': oneway_title, 'shared_tag': shared_tag,
        'shared_series': shared_series, 'collab_both': collab_both, 'unit': unit_tie,
        'same_end': same_end, 'start_diff': dt, 'end_diff': end_diff,
    }


class _UF:
    def __init__(self, keys):
        self.p = {k: k for k in keys}

    def find(self, x):
        while self.p[x] != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[rb] = ra


def connected_components(records, livers, window=WINDOW_SEC):
    """시작 ±window 안의 쌍만 match_pair 로 보고 연결 요소를 만든다."""
    recs = sorted(records.values(), key=lambda r: (r['start'], r['id']))
    uf = _UF([r['id'] for r in recs])
    edges = []
    # 이 후보군에서 쓰인 팀 태그 이름 — 제목에 그 이름이 보이면 같은 팀으로 본다
    team_bases = set()
    for r in recs:
        team_bases.update(r.get('team_tags') if r.get('team_tags') is not None else team_tag_keys(r.get('title')))
    bases = sorted(team_bases)
    for i in range(len(recs)):
        a = recs[i]
        for j in range(i + 1, len(recs)):
            b = recs[j]
            if b['start'] - a['start'] > window:
                break
            sig = match_pair(a, b, livers, window=window, team_bases=bases)
            if sig:
                uf.union(a['id'], b['id'])
                edges.append((a['id'], b['id'], sig))
    comps = {}
    for r in recs:
        comps.setdefault(uf.find(r['id']), []).append(r)
    return list(comps.values()), edges


# ────────────────────────────────────────────────────────────── 묶음·항목 만들기

def _archive_cell_usable(entry):
    """아카이브 채널 항목을 그대로 시점 셀로 쓸 수 있나 — 가드 통과 + 10분 이상 + 날짜/시각."""
    if not entry:
        return False
    it = entry['item']
    if not it.get('date') or not it.get('time'):
        return False
    if entry.get('ch') in ('collab', 'manual') or it.get('src') == 'manual':
        return False
    if static_guard(it):
        return False
    dsec = duration_sec_of_item(it)
    return dsec is not None and dsec >= MIN_DURATION_SEC


def build_extra_item(cell, ch_id, liver, ch_name=''):
    """보강 items[] 항목 — 기존 data/multiview-extra.json 항목과 같은 모양."""
    start = int(cell['start'])
    dur = int(cell.get('dur') or 0)
    return {
        'id': cell['id'],
        'title': cell['title'],
        'channel': cell['yt'],
        'channelName': ch_name or cell.get('chName') or '',
        'ch': ch_id,
        'chName': ch_name or cell.get('chName') or '',
        'liverNameKo': str(liver.get('ko') or ''),
        'liverNameJa': str(liver.get('ja') or ''),
        'date': kst_date_of(start),
        'time': kst_time_of(start),
        'actualStartSec': start,
        'duration': fmt_duration(dur),
        'durationSec': dur,
        'ytType': 'live',
        'src': 'mv_extra',
        'status': 'raw',
        'auto': True,
    }


def _existing_group_for(extra):
    by_vid = {}
    for g in extra.get('groups') or []:
        for vid in g.get('videos') or []:
            by_vid.setdefault(vid, g['id'])
    return by_vid


def make_group_id(date, base, taken_ids, vids):
    slug = re.sub(r'[^a-z0-9]+', '', str(base or '').lower()) or 'collab'
    gid = f'mv-{date}-{slug}'
    if gid not in taken_ids:
        return gid
    h = hashlib.md5(','.join(sorted(vids)).encode('utf-8')).hexdigest()[:4]
    gid2 = f'mv-{date}-{slug}-{h}'
    n = 2
    while gid2 in taken_ids:
        gid2 = f'mv-{date}-{slug}-{h}-{n}'
        n += 1
    return gid2


def build_group(comp, active_ids, livers, presets, archive_pool, existing_group_ids, verbose=False):
    """연결 요소 하나 → (group, items, starts, channels, state_by_anchor) 또는 (None, reason, state_by_anchor)."""
    anchors_in = {r['id'] for r in comp if r['id'] in active_ids}
    # 같은 채널 중복 → 앵커 우선, 아니면 가장 이른 시작
    by_ch = {}
    for r in sorted(comp, key=lambda x: (x['start'], x['id'])):
        if static_guard({'id': r['id'], 'title': r['title']}) or int(r.get('dur') or 0) < MIN_DURATION_SEC:
            continue
        cur = by_ch.get(r['ch'])
        if cur is None:
            by_ch[r['ch']] = r
        elif cur['id'] not in active_ids and r['id'] in active_ids:
            by_ch[r['ch']] = r
    cells = sorted(by_ch.values(), key=lambda x: (x['start'], x['id']))
    if len(cells) < 2:
        return None, 'single', {aid: 'none' for aid in anchors_in}
    if len(cells) > MAX_VIEWS:
        return None, 'too_many_views', {aid: 'excluded' for aid in anchors_in}

    # 참여 인원 추정 — 유닛 이름(멤버 수) 까지 (앱 participantEstimate 와 같은 상한)
    est = len(by_ch)
    for c in cells:
        for uk in units_mentioned_in(c['title'], livers):
            u = livers['units_by_key'].get(uk)
            if u:
                est = max(est, u.get('_size') or len(u.get('members') or []))
    if est > MAX_VIEWS:
        return None, 'unit_over_4', {aid: 'excluded' for aid in anchors_in}

    vids = [c['id'] for c in cells]

    min_start = min(c['start'] for c in cells)
    date = kst_date_of(min_start)
    time = kst_time_of(min_start)

    # 시리즈/topic — 가장 이른 셀 우선, 없으면 다수결
    series_votes = {}
    for c in cells:
        if c.get('series'):
            series_votes[c['series']] = series_votes.get(c['series'], 0) + 1
    series = max(series_votes.items(), key=lambda kv: (kv[1], -min(i for i, c in enumerate(cells) if c.get('series') == kv[0])))[0] if series_votes else ''

    # 유닛 태그 — 제목에 나온 유닛 중 상한 이하
    unit_keys = []
    for c in cells:
        for uk in units_mentioned_in(c['title'], livers):
            u = livers['units_by_key'].get(uk)
            if u and uk not in unit_keys and (u.get('_size') or 0) <= MAX_VIEWS:
                unit_keys.append(uk)
    tags = [f'{len(cells)}人']
    if series:
        tags.append(series)
    for uk in unit_keys:
        u = livers['units_by_key'][uk]
        label = re.split(r'[/／]', str(u.get('ja') or u.get('en') or uk))[0].strip() or uk
        if label not in tags:
            tags.append(label)

    gid = make_group_id(date, series or 'collab', existing_group_ids, vids)
    group = {
        'id': gid, 'category': f'auto_{len(cells)}in', 'date': date, 'time': time,
        'tags': tags, 'videos': vids, 'auto': True,
    }

    items, starts, channels = [], {}, {}
    for c in cells:
        entry = archive_pool.get(c['id'])
        liver = livers['by_key'].get(c['liver_key']) or {}
        if entry and _archive_cell_usable(entry):
            ch_use = entry['ch']
        elif entry:
            # 아카이브에 있지만 duration 이 비는 등 셀로 못 쓰는 항목 — ch 는 아카이브 채널 유지.
            # 앱은 base(아카이브) 위에 own(보강)을 얹어 duration·actualStartSec 을 채운다.
            ch_use = entry['ch']
            items.append(build_extra_item(c, ch_use, liver, c.get('chName') or ''))
        else:
            preset = presets['by_yt'].get(c['yt'])
            ch_use = preset['id'] if preset else c['liver_key']
            items.append(build_extra_item(c, ch_use, liver, c.get('chName') or ''))
        starts[c['id']] = int(c['start'])
        if ch_use not in presets['by_id'] and ch_use not in channels:
            channels[ch_use] = {'name': short_name_of_liver(liver), 'ja': str(liver.get('ja') or '')}
    # 앵커-채널이 아닌 시점이 아카이브 프리셋 채널이면 채널 표시는 앱이 안다 — channels 추가 안 함
    cell_ids = {c['id'] for c in cells}
    state_by_anchor = {aid: (gid if aid in cell_ids else 'none') for aid in anchors_in}
    return {'group': group, 'items': items, 'starts': starts, 'channels': channels}, 'ok', state_by_anchor


# ────────────────────────────────────────────────────────────── 병합 (순수 함수)

def merge_extra(extra, new_groups, new_items, new_starts, new_channels):
    """기존 보강 데이터를 보존한 채 새 묶음·항목·시작 시각·채널만 중복 없이 뒤에 붙인다."""
    out = json.loads(json.dumps(extra))  # deep copy
    out.setdefault('starts', {})
    out.setdefault('channels', {})
    out.setdefault('items', [])
    out.setdefault('groups', [])
    covered = set()
    taken_gids = set()
    for g in out['groups']:
        taken_gids.add(g.get('id'))
        for v in g.get('videos') or []:
            covered.add(v)
    added_groups, skipped_groups = [], []
    for g in new_groups:
        vids = list(g.get('videos') or [])
        if len(vids) < 2 or len(vids) > MAX_VIEWS:  # 자동 수집 상한 4 — 기존 5시점 검증 묶음은 위에서 그대로 복사된다
            continue
        if any(v in covered for v in vids):
            skipped_groups.append((g.get('id'), 'already_covered'))
            continue
        g2 = dict(g)
        if g2.get('id') in taken_gids or not g2.get('id'):
            g2['id'] = make_group_id(g2.get('date') or '', 'collab', taken_gids, vids)
        taken_gids.add(g2['id'])
        covered.update(vids)
        out['groups'].append(g2)
        added_groups.append(g2)

    item_ids = {it.get('id') for it in out['items'] if isinstance(it, dict)}
    added_items = []
    for it in new_items:
        vid = it.get('id')
        if not vid or vid in item_ids:
            continue
        out['items'].append(it)
        item_ids.add(vid)
        added_items.append(vid)

    added_starts = {}
    for vid, sec in (new_starts or {}).items():
        if vid and sec and vid not in out['starts']:
            out['starts'][vid] = int(sec)
            added_starts[vid] = int(sec)

    added_channels = {}
    for ch, info in (new_channels or {}).items():
        if ch and ch not in out['channels']:
            out['channels'][ch] = info
            added_channels[ch] = info

    return out, {
        'added_groups': added_groups, 'skipped_groups': skipped_groups,
        'added_items': added_items, 'added_starts': added_starts, 'added_channels': added_channels,
    }


# ────────────────────────────────────────────────────────────── 상태 파일

def state_skip(anchor_id, state, today, force=False):
    if force:
        return False
    rec = (state.get('checked') or {}).get(anchor_id)
    if not isinstance(rec, dict):
        return False
    result = str(rec.get('result') or 'none')
    if result != 'none':
        return True
    return rec.get('on') == today


def update_state(state, results, today):
    """results: {anchorId: result}. 바뀐 게 있으면 True."""
    changed = False
    checked = state.setdefault('checked', {})
    for aid, res in results.items():
        cur = checked.get(aid)
        if cur and cur.get('result') == res and cur.get('on') == today:
            continue
        checked[aid] = {'on': today, 'result': res}
        changed = True
    return changed


# ────────────────────────────────────────────────────────────── 실행

def collect(anchor_ids=None, days=DEFAULT_DAYS, today=None, force=False,
            dry_run=False, verbose=False, livers=None, presets=None, channel_docs=None,
            extra=None, state=None, worker_fn=worker_video_info, holodex_fn=holodex_videos_in_window):
    """전체 수집 파이프라인(네트워크 함수는 주입 가능). dict 결과를 돌려준다."""
    today = today or today_kst_str()
    livers = livers if livers is not None else load_livers()
    presets = presets if presets is not None else load_channels_meta()
    channel_docs = channel_docs if channel_docs is not None else load_channel_docs()
    extra = extra if extra is not None else load_extra()
    state = state if state is not None else load_state()
    archive_pool = archive_pool_of(channel_docs)

    if anchor_ids:
        d_to = '9999-12-31'
        d_from = '0000-01-01'
        anchors = select_anchors(channel_docs, presets, livers, d_from, d_to, anchor_ids=set(anchor_ids))
    else:
        d_to = today
        d_from = (datetime.strptime(today, '%Y-%m-%d') - timedelta(days=max(1, days) - 1)).strftime('%Y-%m-%d')
        anchors = select_anchors(channel_docs, presets, livers, d_from, d_to)

    force_eff = force or bool(anchor_ids)
    pending = [a for a in anchors if not state_skip(a['id'], state, today, force=force_eff)]
    result = {
        'today': today, 'anchor_candidates': len(anchors), 'pending': len(pending),
        'skipped_by_state': len(anchors) - len(pending), 'active': 0, 'skips': [],
        'groups': [], 'merged': None, 'state_changed': False, 'warnings': [], 'ok': True,
    }
    if not pending:
        if verbose:
            print(f'[multiview-collab] 확인할 새 앵커가 없습니다 (후보 {len(anchors)} · 상태로 건너뜀 {len(anchors) - len(pending)})')
        return result

    # 1) 워커로 실제 시작 시각·길이 확인 (duration 빈칸 보완)
    try:
        winfo = worker_fn([a['id'] for a in pending])
    except NetError as e:
        result['warnings'].append(f'워커 /video 실패 — 아무것도 바꾸지 않음: {e}')
        result['ok'] = False
        return result
    if winfo is None:
        result['warnings'].append('워커 /video 응답 없음 — 아무것도 바꾸지 않음')
        result['ok'] = False
        return result
    active, skipped = apply_worker_info(pending, winfo)
    result['active'] = len(active)
    result['skips'] = skipped
    if verbose:
        for vid, why in skipped:
            print(f'  · 앵커 제외 {vid}: {why}')
    if not active:
        return result

    # 2) Holodex 같은 시간대(±30분) 조회
    windows = merge_windows([a['start'] for a in active], WINDOW_SEC)
    hx_rows, seen_row = [], set()
    try:
        for lo, hi in windows:
            rows = holodex_fn(lo, hi)
            if rows is None:
                raise NetError('Holodex /videos 응답 없음')
            for r in rows:
                vid = str((r or {}).get('id') or '')
                if vid and vid not in seen_row:
                    seen_row.add(vid)
                    hx_rows.append(r)
    except NetError as e:
        result['warnings'].append(f'Holodex 조회 실패 — 아무것도 바꾸지 않음: {e}')
        result['ok'] = False
        return result
    if verbose:
        print(f'[multiview-collab] Holodex 창 {len(windows)}개 · 방송 {len(hx_rows)}건')

    # 3) 후보 기록 + 앵커 레코드
    records = {}
    for row in hx_rows:
        rec = record_from_holodex(row, livers, presets)
        if rec:
            records[rec['id']] = rec
    for a in active:
        rec = records.get(a['id'])
        if rec is None:
            liver = livers['by_key'].get(a['liver_key']) or {}
            rec = make_record(a['id'], a['title'], a['yt'], a['liver_key'], a['ch'], a['start'], a['dur'], livers)
            rec['chName'] = a.get('yt_chName') or ''
        else:
            rec['title'] = a['title']
            rec['ch'] = a['ch']
            rec['start'] = a['start']
            rec['dur'] = a['dur']
            rec['hashtags'] = hashtags_of_title(a['title'])
        rec['anchor'] = True
        records[a['id']] = rec

    # 4) 연결 요소 → 묶음
    comps, edges = connected_components(records, livers, WINDOW_SEC)
    active_ids = {a['id'] for a in active}
    existing_by_video = _existing_group_for(extra)
    taken_gids = {g.get('id') for g in (extra.get('groups') or [])}
    existing_chs = set((extra.get('channels') or {}).keys())

    new_groups, new_items, new_starts, new_channels = [], [], {}, {}
    state_results = {}
    for comp in comps:
        if not any(r['id'] in active_ids for r in comp):
            continue
        built, why, sres = build_group(comp, active_ids, livers, presets, archive_pool, taken_gids, verbose)
        # 이미 어떤 묶음에든 든 영상이 낀 경우 → 그 묶음을 그대로 인정하고 새로 만들지 않는다
        vids_comp = [r['id'] for r in comp if r['id'] in records]
        hit_gid = next((existing_by_video[v] for v in vids_comp if v in existing_by_video), None)
        if built and any(v in existing_by_video for v in built['group']['videos']):
            state_results.update({aid: (hit_gid or 'excluded') for aid in sres})
            continue
        if not built:
            state_results.update(sres)
            if verbose:
                for aid in sres:
                    print(f'  · 앵커 {aid}: 묶음 없음 ({why})')
            continue
        g = built['group']
        new_groups.append(g)
        taken_gids.add(g['id'])
        new_items.extend(built['items'])
        for vid, sec in built['starts'].items():
            new_starts.setdefault(vid, sec)
        for ch, info in built['channels'].items():
            if ch not in presets['by_id'] and ch not in existing_chs:
                new_channels.setdefault(ch, info)
        state_results.update(sres)
        result['groups'].append({
            'id': g['id'], 'date': g['date'], 'time': g['time'], 'videos': g['videos'], 'tags': g['tags'],
            'items': [it['id'] for it in built['items']],
        })

    # 5) 병합 + 상태 저장
    merged_doc, summary = merge_extra(extra, new_groups, new_items, new_starts, new_channels)
    result['merged'] = {
        'added_groups': [g['id'] for g in summary['added_groups']],
        'skipped_groups': summary['skipped_groups'],
        'added_items': summary['added_items'], 'added_starts': summary['added_starts'],
        'added_channels': list(summary['added_channels'].keys()),
    }
    if summary['added_groups']:
        merged_doc['generatedAt'] = today
        if 'sync_multiview_collabs.py' not in str(merged_doc.get('note') or ''):
            merged_doc['note'] = str(merged_doc.get('note') or '').rstrip() + AUTO_NOTE
    result['doc'] = merged_doc
    result['state_results'] = state_results

    if dry_run:
        return result

    if summary['added_groups'] or summary['added_items'] or summary['added_starts'] or summary['added_channels']:
        Path(EXTRA_PATH).write_text(json.dumps(merged_doc, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    st_changed = update_state(state, state_results, today)
    if st_changed:
        Path(STATE_PATH).write_text(json.dumps(state, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        result['state_changed'] = True
    return result


def parse_args(argv=None):
    ap = argparse.ArgumentParser(description='범용 멀티뷰 합방 자동 수집 (v2.4.5)')
    ap.add_argument('--days', type=int, default=DEFAULT_DAYS, help=f'최근 며칠 방송을 앵커로 볼지 (기본 {DEFAULT_DAYS})')
    ap.add_argument('--anchor-id', default='', help='이 영상 id(쉼표 구분)만 앵커로 확인 — 날짜 필터·상태 건너뛰기 무시')
    ap.add_argument('--dry-run', action='store_true', help='파일을 바꾸지 않고 결과만 출력')
    ap.add_argument('--recheck', action='store_true', help='상태 파일을 무시하고 다시 확인')
    ap.add_argument('--verbose', action='store_true')
    return ap.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    anchor_ids = [x.strip() for x in args.anchor_id.split(',') if x.strip()] if args.anchor_id else None
    if not os.environ.get('HOLODEX_API_KEY'):
        print('[multiview-collab] HOLODEX_API_KEY 가 없습니다 — 아무것도 바꾸지 않고 종료합니다.')
        return 0
    try:
        res = collect(anchor_ids=anchor_ids, days=args.days, force=args.recheck,
                      dry_run=args.dry_run, verbose=args.verbose)
    except Exception as e:  # 예상 밖 오류에도 파일은 그대로
        print(f'[multiview-collab] 오류 — 아무것도 바꾸지 않았습니다: {e}', file=sys.stderr)
        return 0
    for w in res.get('warnings') or []:
        print('[multiview-collab] 경고: ' + w, file=sys.stderr)
    print(f"[multiview-collab] 후보 앵커 {res['anchor_candidates']} · 확인 {res['active']} · 상태 건너뜀 {res['skipped_by_state']}"
          + (f" · 제외 {len(res.get('skips') or [])}" if res.get('skips') else ''))
    for g in res.get('groups') or []:
        print(f"  + 새 묶음 {g['id']} ({g['date']} {g['time']}) {len(g['videos'])}시점 — {', '.join(g['videos'])}")
    mg = res.get('merged')
    if mg is not None:
        print(f"  = 병합: 새 묶음 {len(mg['added_groups'])} · 새 항목 {len(mg['added_items'])} · 새 starts {len(mg['added_starts'])} · 새 채널 {len(mg['added_channels'])}"
              + (' · (드라이런 — 파일 미변경)' if args.dry_run else ''))
        for gid, why in mg.get('skipped_groups') or []:
            print(f'  · 건너뜀 {gid}: {why}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
