#!/usr/bin/env python3
"""Holodex collabs API 로 '등록되지 않은 외부 채널'에 출연한 게스트 방송을 모아 data/channels/collab.json 에 병합한다.

── 안전 원칙 (기존 캘린더를 절대 건드리지 않는다) ─────────────────────────
1. 기존 채널 파일(data/channels/*.json)은 '읽기'만 한다. 쓰기는 collab.json 하나뿐이다.
2. channels.json 에 등록된 채널(개인·유닛 17개)과 니지산지 공식 채널의 영상은
   fetch_rss.py 가 이미 다루므로 절대 넣지 않는다. → 외부(미등록) 채널만 대상.
3. 다음은 넣지 않는다.
   · type 이 'stream'·'placeholder' 가 아닌 것 (클립 등)
   · status 'missing'/'placeholder', 또는 시작 시각이 없거나 이미 지난 'upcoming' (유령 대기실)
   · **예고(placeholder)** 중 시작이 3시간 넘게 지난 것 — 유튜브 대기실이 열리기 전 홀로덱스가
     대신 들고 있는 예고 카드다. 미래·시작 3시간 이내만 달력에 올리고, 넣었던 예고는
     시작 3시간이 지나거나 홀로덱스가 더 이상 주지 않으면 다음 실행에서 자동으로 지운다.
     같은 방송의 실제 대기실(stream)이 열리면 예고 대신 실제 영상을 남긴다.
   · **오프라인 현장 행사 예고**(placeholderType 'event' — 카드게임 발표회·전시 같은 현장 일정,
     예: 레오 2027-01-16 카드게임 START CEREMONY) — 방송이 아니므로 넣지 않는다.
     달력에 이미 들어 있던 행사 예고도 다음 실행에서 지운다. 방송 예고(scheduled-yt-stream·
     external-stream 등)만 남긴다.
   · 2026년 이전, 지난 60일보다 오래된 과거, 45일보다 먼 미래
   · 쇼츠(#shorts, 65초 이하 영상)
   · 방송이 아니라 잘라낸 하이라이트·편집본: 15분 미만이면서 커버곡·MV·오리지널 곡이 아닌 영상,
     그리고 제목이 모음집·편집본(まとめ·NG集·総集編·ハイライト 등)이면서 30분 미만인 영상
   · 참가자 12명 이상 대규모 합방(단순 태그 걸린 단체 방송) — 단 합창·노래 커버는 예외
   · 같은 합방(같은 날·같은 참가자·45분 이내)의 다른 시점(POV)들 → 대표 1건만
4. 그 라이버가 같은 시각(±2시간)에 자기 채널 방송을 이미 켜고 있으면, 그 합방의 외부 시점은
   넣지 않는다 (마나가 직접 켠 파스모포비아에 다른 사람 시점 4개가 겹쳐 들어오는 것 방지).
   여러 명이 걸린 항목이면 자기 방송을 켠 사람만 guests 에서 빼고 남은 사람으로 넣는다.
   이미 collab.json 에 들어 있는 항목도 매 실행 다시 봐서(3-3) 본인 방송과 겹치는 게스트는
   빼고, 게스트가 모두 빠지면 항목을 지운다(공식 채널 영상·합창/커버·수동 항목은 예외).
4-1. 니지산지 공식 채널(OFFICIAL_CHANNELS)의 방송은 통째로 버리지 않는다. 개인 라이버가
   12명 미만으로 출연한 공식 특방·게스트 방송이면 위 안전 필터를 똑같이 거쳐 collab 에 넣는다.
   출연자는 Holodex mentions 를 우선 쓰고, 없으면 제목의 라이버·유닛 이름으로 찾는다.
   이미 data/channels/*.json 에 들어 있는 영상 ID 는 다시 넣지 않는다.
4-2. 공식 채널의 데뷔·특방·티저·PV 영상은 15분 미만이라도 남긴다(축하·신보·데뷔 PV 는 원래 짧다).
   단 #shorts 세로 쇼츠·12명 이상 대규모 합방(합창·노래 커버는 예외)은 그대로 제외한다.
   이런 영상은 mentions 의 유닛 채널이 하나뿐이면 그 유닛 달력(data/channels/{unit}.json)에 넣는다.
   (앱이 유닛 달력을 소속 라이버 달력에 합쳐 보여주므로 라이버 달력에도 같이 뜬다.)
5. 이미 collab.json 에 있는 항목의 koTitle·summary·bullets·quotes·status 등은 절대 덮지 않고,
   같은 영상일 때 guests 만 병합한다. 손으로 채운 값은 그대로 남는다.
6. **등록된 채널끼리의 게스트 출연** — 우리 개인·유닛 채널(data/channels/*.json)에 올라온 영상은
   collab.json 에 또 넣지 않는다(그 채널 파일에 이미 있다). 대신 그 채널 항목의 guests 에
   '게스트로 참여한 다른 개인 라이버'만 적어 두고, rebuild_indexes 가 guests/{pid}.json 에
   그 항목을 통째로 담게 한다. → 누나가 그 채널(isumi 등)을 꺼 두고 mana 만 켜도,
   앱이 guests/mana.json 만 읽어서 마나 달력에 그 게스트 방송을 띄운다.
   · 출연 확인: Holodex collabs 의 mentions, 없으면 제목의 라이버·유닛 이름
   · 자기 채널(host == 본인) 제외, 유닛 채널의 자기 유닛 동료는 게스트로 보지 않음
   · 기존 안전 필터를 그대로 적용: 12명 이상 대규모 합방 제외(합창·노래 커버는 예외), 쇼츠·15분 미만 비음악 클립 제외,
     본인 채널 ±2시간 동시 방송 제외(단 커버곡·MV 발매는 동시 방송이 아니므로 예외)
   · 이미 그 채널 파일(수집된 항목)에 들어 있는 영상만 연결한다(새 항목은 만들지 않음).
     지난 방송(past)뿐 아니라 예정(upcoming)·생방(live)도 시작 전부터 바로 연결한다.
     단 과거 날짜인데 upcoming 으로 남은 유령 대기실은 제외하고, 예정·생방은 아직 duration 이
     0·None 이라 '15분 미만 클립'으로 오인하지 않는다(제목의 #shorts 만 제외).

사용법
  HOLODEX_API_KEY=... python3 scripts/fetch_holodex.py [--dry-run] [--verbose] [--no-cache]
  HOLODEX_API_KEY=... python3 scripts/fetch_holodex.py --backfill   # 과거 전체 기간 1회 백필

--backfill 은 평상시(60일) 동작을 바꾸지 않는다. 켠 실행에서만
  · /channels/{yt}/collabs 를 offset 페이지네이션으로 목록이 빈 페이지가 올 때까지 끝까지 조회하고
  · 과거 하한(PAST_DAYS)을 없애고 MIN_YEAR 를 2018년(니지산지 데뷔)으로 낮춘다.
안전 필터·본인 방송 동시 시점 차단·기존 항목 보존 규칙은 백필에서도 그대로다.
"""
import argparse
import bisect
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, OrderedDict
from datetime import datetime, timedelta, timezone
from pathlib import Path

from collector_guard import load_items, save_guarded

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
CACHE = DATA / 'holodex_cache.json'

API = 'https://holodex.net/api/v2'
OFFICIAL_CHANNEL = 'UCX7YkU9nEeaoZbkVLVajcMg'   # 니지산지 공식 (OFFICIAL_CHANNELS 의 대표 id)
OFFICIAL_CATEGORY = 'collab'

PERSONAL_IDS = []   # data/channels.json 에서 동적으로 채운다 (personal_channel_ids)
INCOMPLETE = []     # --backfill 중 페이지 조회가 실패해 잘린 (ytChannelId, offset)

PAST_DAYS = 60          # 지난 60일까지만 (평상시)
OFFICIAL_PAST_DAYS = 60  # 공식 채널 훑기도 평상시엔 60일까지만
FUTURE_DAYS = 45        # 예정 방송은 45일 앞까지만
PLACEHOLDER_GRACE_HOURS = 3  # 예고(placeholder)는 시작 3시간까지만 남긴다 — 그 뒤엔 유령 일정
MIN_YEAR = 2026         # 2026년 이전은 무조건 제외 (평상시)
BACKFILL_MIN_YEAR = 2018        # --backfill: 니지산지 데뷔(2018)부터
BACKFILL_MAX_PER_CHANNEL = 20000  # --backfill: 채널당 collabs 안전 상한 (실제로는 빈 페이지에서 끝난다)
BACKFILL_PAGE = 1000             # --backfill: 페이지 크기 (API가 1000까지 받는다)
MAX_PARTICIPANTS = 12   # 이 수 이상이면 대규모 합방으로 보고 제외 (합창·노래 커버는 예외)
# 본인 방송과 같은 시각에 다른 등록 채널에 함께 출연한 POV — 규칙상 빠지지만 사용자가
# 그 시점도 자기 달력에 보고 싶다고 지정한 영상(영상 id → [pid]). 3-1 단계에서
# '본인 방송과 동시 시점' 제외만 건너뛰고, 나머지 안전 필터·기존 항목 보존은 그대로다.
# (2026-12-30 12/13 하루×마나 포털2 강제 링크 제거 — 현재 지정된 강제 링크 없음)
FORCE_GUEST_LINKS = {}
CLIP_MAX_SEC = 900      # 15분 미만 + 노래·MV 아님 → 잘라낸 하이라이트 클립으로 본다
COMPILATION_MAX_SEC = 1800  # 모음집·편집본(まとめ·NG集 등)은 30분 미만일 때만 클립으로 본다
OFFICIAL_MAX_VIDEOS = 6000  # 공식 채널 훑기 안전 상한

# 니지산지 공식 채널 — 여기 영상은 '개인 라이버 12명 미만 출연'일 때만 collab 에 넣는다.
# (등록 채널·유닛 채널 자체의 영상은 fetch_rss.py 담당이라 여기서도 건드리지 않는다.)
OFFICIAL_CHANNELS = {
    'UCX7YkU9nEeaoZbkVLVajcMg': 'にじさんじ',
    'UC-JSeFfovhNsEhftt1WHMvg': 'NIJISANJI EN',
}
# 공식 채널 영상의 chName(clean_channel_name 결과) — 이미 들어 있는 collab 항목을 다시
# 거를 때 공식 영상(출연 mentions 가 사실인 특방·티저·MV)은 4-3 단계와 같이 건드리지 않는다.
OFFICIAL_CHANNEL_NAMES = {'にじさんじ', 'にじさんじ公式', 'NIJISANJI EN Official'}

# 제목에서 출연자를 찾는 이름표 (Holodex mentions 가 비어 있는 공식 영상용)
TITLE_NAME_KEYWORDS = {
    'mana': ['緋八マナ', 'ヒバチマナ', '緋八'],
    'haru': ['甲斐田晴', '甲斐田', 'カイダハル'],
    'taiga': ['神永タイガ', '神永', 'カミナガタイガ'],
    'sunny': ['Sonny Brisko', 'サニー・ブリスコ', 'サニー'],
    'kanae': ['叶と', '叶が', '叶の', '叶を', '叶に', '叶×', '【叶', '叶・', '叶（', 'カナエ'],
    'kanato': ['風楽奏斗', '風楽', '奏斗'],
    'seraph': ['セラフ・ダズルガーデン', 'セラフ', 'ダズルガーデン'],
    'facs': ['FAC2RS', 'ファクターズ'],
    'isumi': ['城瀬いすみ', 'いすみ'],
    'ryuichiro': ['山田龍一郎', '山田龍', '龍一郎'],
    'reo': ['皇れお', '皇レオ'],
    'yuno': ['篠宮ゆの', '篠宮'],
    'kuzuha': ['葛葉'],
    'sakakiness': ['榊ネス'],
}

# 유닛 채널 → 소속 개인 라이버 (app.js 의 UNIT_MEMBERS 와 같은 구성)
# channels.json 의 unit 글자가 유닛 이름과 다르게 적힌 경우(예: kanae '게이머즈 · 학생회')를 메우는 표.
UNIT_MEMBER_IDS = {
    'oriens': ['mana'],
    'rofmao': ['haru'],
    'vdlz': ['haru'],
    'rhyzygy': ['taiga', 'ryuichiro'],
    'chronoir': ['kanae', 'kuzuha'],
    'seitokai': ['kanae'],
    'voltaction': ['kanato', 'seraph'],
    'splare': ['isumi', 'reo', 'yuno'],
}

# 유닛 이름 → 소속 개인 라이버 (channels.json 의 unit 표기 기준)
UNIT_TITLE_ALIASES = {
    'RhyZyGy': ['リジジー'],
    'Oriens': ['オリエンス'],
    'Speciale': ['スペシャレ'],
    'ChroNoiR': ['クロノワール', 'クロノワ'],
    'VOLTACTION': ['ボルタクション'],
    'ROF-MAO': ['ロフマオ'],
    'Noctyx': ['ノクティクス'],
    'すぷれあ': [],
}

# 노래·MV 로 보는 제목 키워드 — 15분 미만이어도 지우지 않는다
SONG_PATTERNS = [
    r'歌ってみた', r'歌って踊ってみた', r'踊ってみた', r'歌みた', r'演奏してみた',
    r'オリジナル曲', r'オリジナルソング', r'オリジナルダンス', r'オリジナル楽曲',
    r'セルフカバー', r'カバー',
    r'music video', r'(?<![a-z])cover(?!age)', r'(?<![a-z])mv(?![a-z])',
    r'(?<![a-z])songs?(?![a-z])', r'original\s+(?:song|music|dance)',
    r'feat\.', r'virtual\s*to\s*live', r'\(live ver', r'\(original\)',
]

# 제목에 곡·커버 표시가 따로 없는 노래 영상 (참여자 본인 채널에 올라온 곡)
SONG_TITLE_HINTS = [
    'ヨツバフォエバ', 'リロービート', 'blood and snow', 'arc goes on',
    'magnet -recall-', 'もぎれビーム', 'mogire beam',
]

# 모음집·편집본으로 보는 제목 키워드
COMPILATION_PATTERNS = [
    r'まとめ', r'NG集', r'総集編', r'面白シーン集', r'ハイライト', r'ダイジェスト',
    r'詰め合わせ', r'compilation', r'(?<![a-z])highlights?(?![a-z])', r'名場面',
]

# 공식 채널의 기획·데뷔·티저 영상 (짧아도 클립으로 보지 않는다)
OFFICIAL_PLAN_PATTERNS = [
    r'PV', r'ティザー', r'デビュー', r'初配信', r'特番', r'お披露目', r'告知',
    r'新衣装', r'同時視聴', r'新曲', r'リリース',
]
OFFICIAL_PLAN_RE = re.compile('|'.join(OFFICIAL_PLAN_PATTERNS))

# 대규모 합방 인원 제한 예외 — 합창·노래 커버 (리액션·티저·클립·모음집 제외)
CHOIR_COVER_PATTERNS = [
    r'合唱', r'chorus',
    r'歌ってみた', r'歌みた', r'歌って踊ってみた', r'セルフカバー', r'カバー',
    r'(?<![a-z])covers?(?![a-z])', r'covered\s+by',
]
CHOIR_COVER_EXCLUDE_PATTERNS = [
    r'リアクション', r'reaction', r'ティザー', r'teaser', r'予告編',
    r'(?<![a-z])trailers?(?![a-z])',
    r'切り抜き', r'切り抜', r'(?<![a-z])clips?(?![a-z])', r'#shorts',
    r'まとめ', r'ハイライト', r'ダイジェスト', r'compilation',
]
CHOIR_COVER_RE = re.compile('|'.join(CHOIR_COVER_PATTERNS), re.I)
CHOIR_COVER_EXCLUDE_RE = re.compile('|'.join(CHOIR_COVER_EXCLUDE_PATTERNS), re.I)

SONG_RE = re.compile('|'.join(SONG_PATTERNS), re.I)
COMPILATION_RE = re.compile('|'.join(COMPILATION_PATTERNS), re.I)
SESSION_GAP_MIN = 45    # 같은 참가자 세션을 이 간격 안에서 하나로 본다
MIN_RPS_INTERVAL = 0.45  # 초당 요청 간격

_last_call = [0.0]


def now_kst():
    return datetime.now(KST).replace(microsecond=0)


def load_json(path, default=None):
    if not path.exists():
        return default
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def save_json(path, obj, compact=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        if compact:
            json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
        else:
            json.dump(obj, f, ensure_ascii=False, indent=1)


def is_event_placeholder(v):
    """오프라인 현장 행사 예고인지 (type 'placeholder' + placeholderType 'event').

    홀로덱스는 방송 예고(scheduled-yt-stream·external-stream 등)뿐 아니라 오프라인 행사 일정도
    placeholder 로 준다. 행사는 방송이 아니라 달력에 올릴 것이 아니므로 event 만 걸러낸다.
    """
    if not isinstance(v, dict):
        return False
    if str(v.get('type') or '').strip().lower() != 'placeholder':
        return False
    return str(v.get('placeholderType') or '').strip().lower() == 'event'


def parse_dt(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(str(s).replace('Z', '+00:00')).astimezone(KST)
    except ValueError:
        return None


def api_get(path, params=None):
    """Holodex GET. 429 는 백오프 후 재시도. 실패하면 None."""
    key = os.environ.get('HOLODEX_API_KEY', '')
    url = API + path
    if params:
        url += '?' + urllib.parse.urlencode(params)
    for attempt in range(4):
        wait = MIN_RPS_INTERVAL - (time.time() - _last_call[0])
        if wait > 0:
            time.sleep(wait)
        _last_call[0] = time.time()
        req = urllib.request.Request(url, headers={
            'X-APIKEY': key,
            'User-Agent': 'archive-holodex/1.0',
            'Accept': 'application/json',
        })
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                return json.loads(res.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(10 + attempt * 10)
                continue
            if e.code in (404, 400):
                return None
            if attempt == 3:
                print(f'  ! HTTP {e.code} {path}', file=sys.stderr)
                return None
            time.sleep(2)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            if attempt == 3:
                print(f'  ! 요청 실패 {path}: {e}', file=sys.stderr)
                return None
            time.sleep(2)
    return None


def fetch_official_videos(yt_channel_id, since, backfill=False):
    """공식 채널의 지난 방송 목록 (include=mentions 로 출연자까지 함께).

    since 가 있으면 그 날짜보다 오래된 영상이 나오는 페이지에서 멈춘다.
    """
    rows, off = [], 0
    while off < OFFICIAL_MAX_VIDEOS:
        page = api_get(f'/channels/{yt_channel_id}/videos',
                       {'limit': 50, 'offset': off, 'type': 'stream', 'include': 'mentions'})
        if page is None:
            if off == 0:
                print(f'  ! 공식 채널 {yt_channel_id} 조회 실패 — 이번에는 건너뜀', file=sys.stderr)
            break
        if not page:
            break
        rows.extend(page)
        if len(page) < 50:
            break
        if not backfill and since:
            oldest = None
            for v in page:
                st = parse_dt(v.get('available_at') or v.get('published_at'))
                if st and (oldest is None or st < oldest):
                    oldest = st
            if oldest and oldest < since:
                break
        off += 50
    return rows


def fetch_collabs(yt_channel_id, backfill=False):
    """한 라이버의 collabs 목록. 평상시는 1페이지, --backfill 은 offset 페이지네이션으로 끝까지.

    include=mentions 로 참가자 목록까지 같이 받는다 — 이러면 영상별 /videos 상세 조회를
    거의 하지 않아도 된다(참가자·길이·시작 시각이 목록 응답에 그대로 들어 있다).
    한 페이지라도 실패하면 조용히 잘리지 않도록 재시도하고, 끝내 실패하면 incomplete 에 남긴다.
    """
    if not backfill:
        return api_get(f'/channels/{yt_channel_id}/collabs', {'limit': 50, 'include': 'mentions'})
    rows, off = [], 0
    while off < BACKFILL_MAX_PER_CHANNEL:
        page = None
        for attempt in range(4):
            page = api_get(f'/channels/{yt_channel_id}/collabs',
                           {'limit': BACKFILL_PAGE, 'offset': off, 'include': 'mentions'})
            if page is not None:
                break
            print(f'  ! collabs offset {off} 재시도 {attempt + 1}/4', file=sys.stderr, flush=True)
            time.sleep(5 + attempt * 5)
        if page is None:
            INCOMPLETE.append((yt_channel_id, off))
            print(f'  ! {yt_channel_id} collabs offset {off} 조회 실패 — 이 채널은 {len(rows)}건에서 멈춤',
                  file=sys.stderr, flush=True)
            return rows or None
        if not page:
            break
        rows.extend(page)
        if len(page) < BACKFILL_PAGE:
            break
        off += BACKFILL_PAGE
    return rows


def fmt_duration(sec):
    """초 → 기존 데이터와 같은 표기 (m:ss / h:mm:ss)."""
    try:
        sec = int(sec)
    except (TypeError, ValueError):
        return ''
    if sec <= 0:
        return ''
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    if h:
        return f'{h}:{m:02d}:{s:02d}'
    return f'{m}:{s:02d}'


def clean_channel_name(name):
    s = str(name or '').split('/')[0]
    s = re.sub(r'【[^】]*】', '', s)
    s = re.sub(r'[\[［][^\]］]*[\]］]', '', s)
    s = re.sub(r'[（(]\s*[)）]', '', s)
    return s.strip(' -·|')


def _title_tokens(text):
    """제목 비교용 낱말 묶음 — 주소·기호를 빼고 2글자 이상만."""
    s = re.sub(r'https?://\S+', ' ', str(text or '').lower())
    return set(re.findall(r'[0-9a-z\u3040-\u30ff\u3400-\u9fff]{2,}', s))


def similar_title(a, b):
    """예고와 실제 대기실이 같은 방송인지 볼 때 쓰는 느슨한 제목 비교."""
    ta, tb = _title_tokens(a), _title_tokens(b)
    if not ta or not tb:
        return False
    return len(ta & tb) >= max(2, min(len(ta), len(tb)) // 3)


def is_clip_title(title):
    """잘라낸 클립·모음 영상인가 (길이와 상관없이 방송이 아님)."""
    low = str(title or '').lower()
    return any(w in low for w in ('切り抜き', '切り抜', 'clips', '#clip'))


def parse_duration(text):
    """'m:ss' / 'h:mm:ss' → 초. 비었거나 이상하면 0."""
    s = str(text or '').strip()
    if not s or ':' not in s:
        return 0
    try:
        total = 0
        for part in s.split(':'):
            total = total * 60 + int(part)
        return total
    except ValueError:
        return 0


def is_song_or_mv(title):
    """커버곡·MV·오리지널 곡인가 (짧아도 남긴다)."""
    low = str(title or '').lower()
    return bool(SONG_RE.search(low)) or any(h in low for h in SONG_TITLE_HINTS)


def is_choir_or_cover(title):
    """합창·노래 커버인가 — 대규모 합방 인원 제한(MAX_PARTICIPANTS) 예외.

    합창·歌ってみた·cover·カバー·chorus 처럼 노래 영상으로 뚜렷한 제목만 예외로 본다.
    리액션·티저·클립·모음집 제목에 커버 표시가 섞여 있으면 노래 영상이 아니므로 제외한다.
    """
    t = str(title or '')
    if not t or CHOIR_COVER_EXCLUDE_RE.search(t):
        return False
    return bool(CHOIR_COVER_RE.search(t))


def is_compilation(title):
    """모음집·편집본 제목인가."""
    return bool(COMPILATION_RE.search(str(title or '')))


def is_official_plan(title, desc=''):
    """공식 채널의 데뷔·특방·티저·PV 영상인가 (짧아도 남기는 대상)."""
    return bool(OFFICIAL_PLAN_RE.search(str(title or ''))) or bool(OFFICIAL_PLAN_RE.search(str(desc or '')))


def is_short_clip(title, dur_sec):
    """방송이 아니라 잘라낸 하이라이트·편집본인가 (커버곡·MV 는 예외).

    · 15분 미만 + 노래·MV 아님 → 클립
    · 모음집·편집본 제목 + 30분 미만 → 클립
    길이를 모르면 모음집 제목일 때만 클립으로 본다.
    """
    if is_song_or_mv(title):
        return False
    try:
        d = int(dur_sec or 0)
    except (TypeError, ValueError):
        d = 0
    if is_compilation(title) and (d <= 0 or d < COMPILATION_MAX_SEC):
        return True
    return 0 < d < CLIP_MAX_SEC


def is_short(title, dur_sec):
    low = str(title or '').lower()
    if '#shorts' in low or '#short ' in low or 'shorts' in low:
        return True
    if dur_sec is not None and 0 < int(dur_sec) <= 65:
        return True
    # 짧은 클립·하이라이트 (방송이 아니라 잘라낸 영상)
    if dur_sec and 0 < int(dur_sec) <= 120 and ('切り抜き' in low or '切り抜' in low or 'clip' in low):
        return True
    return False


def is_own_broadcast_item(it):
    """본인 채널 항목이 '실제 방송'인가 — 쇼츠·클립은 방송 시각으로 치지 않는다.

    self_dt(본인 방송 동시 시점) 판단에서 쇼츠(isShort·ytType short·#shorts·65초 이하)와
    클립(제목 切り抜き·짧은 클립)을 빼는 기준. 로컬 채널 JSON 은 duration 이 'm:ss' 문자열,
    Holodex 응답은 초(숫자)라 둘 다 받는다.
    """
    if not isinstance(it, dict):
        return False
    if it.get('isShort') or it.get('ytType') == 'short':
        return False
    title = it.get('title') or ''
    if is_clip_title(title):
        return False
    d = it.get('duration')
    secs = int(d) if isinstance(d, (int, float)) else parse_duration(d)
    return not is_short(title, secs)


def sort_items(items):
    return sorted(items, key=lambda it: (it.get('date') or '', it.get('time') or it.get('pub') or '',
                                         it.get('id') or ''), reverse=True)


def minutes_of(t):
    if not t or ':' not in str(t):
        return None
    try:
        h, m = str(t).split(':')[:2]
        return int(h) * 60 + int(m)
    except ValueError:
        return None


def _norm_name(s):
    return re.sub(r'[\s·・|,]+', '', str(s or '')).lower()


def unit_members(channels):
    """channels.json 의 unit 표기로 '유닛 이름 → 소속 개인 라이버 pid' 표를 만든다."""
    personal = set(personal_channel_ids(channels))
    members = {}
    for c in channels:
        cid = c.get('id')
        if cid not in personal:
            continue
        for token in re.split(r'[·・|,]', str(c.get('unit') or '')):
            token = token.strip()
            if token:
                members.setdefault(token, []).append(cid)
    return members


def detect_title_name_pids(title):
    """제목에 개인 이름이 직접 적힌 라이버 pid 집합 (유닛 이름 전개 없음).

    Holodex mentions·collabs 에 게스트가 안 잡힌 등록 채널 방송을 제목만으로 찾을 때 쓴다.
    detect_guest_pids 처럼 유닛 이름까지 펼치면 제목 크레딧의 유닛 표기만으로 동료 전원이
    게스트로 잘못 붙으므로, 여기서는 개인 이름표(TITLE_NAME_KEYWORDS)만 본다.
    """
    low = str(title or '').lower()
    return {pid for pid, words in TITLE_NAME_KEYWORDS.items()
            if any(w.lower() in low for w in words)}


def detect_guest_pids(title, members, desc=''):
    """제목·설명에 나온 라이버·유닛 이름으로 출연자 pid 를 찾는다 (mentions 가 없을 때)."""
    low = str(title or '').lower()
    hits = set()
    for pid, words in TITLE_NAME_KEYWORDS.items():
        if any(w.lower() in low for w in words):
            hits.add(pid)
    for unit, pids in members.items():
        words = [unit] + UNIT_TITLE_ALIASES.get(unit, [])
        if any(w and w.lower() in low for w in words):
            hits.update(pids)
    if hits or not desc:
        return hits
    # 제목에 이름이 없으면 설명(出演 목록·프로필 링크)에서 찾는다
    dlow = str(desc).lower()
    for pid, words in TITLE_NAME_KEYWORDS.items():
        if any(w.lower() in dlow for w in words):
            hits.add(pid)
    for unit, pids in members.items():
        words = [unit] + UNIT_TITLE_ALIASES.get(unit, [])
        if any(w and w.lower() in dlow for w in words):
            hits.update(pids)
    return hits


def unit_channels(channels, personal_ids):
    """(개인 라이버 pid → 그 라이버가 속한 유닛 채널 id 목록, 유닛 채널 yt id → 채널 id) 표."""
    unit_chs = [c for c in channels
                if c.get('ytChannelId') and c['id'] not in personal_ids and c['id'] != OFFICIAL_CATEGORY]
    token_to_ch = {}
    for u in unit_chs:
        for tok in (u.get('unit'), u.get('name'), u.get('ja')):
            if tok:
                token_to_ch.setdefault(_norm_name(tok), u['id'])
    by_pid = {}
    for c in channels:
        if c['id'] not in personal_ids:
            continue
        ids = []
        for tok in re.split(r'[·・|,]', str(c.get('unit') or '')):
            cid = token_to_ch.get(_norm_name(tok))
            if cid and cid not in ids:
                ids.append(cid)
        by_pid[c['id']] = ids
    return by_pid, {u['ytChannelId']: u['id'] for u in unit_chs}


def personal_channel_ids(channels):
    """channels.json 에서 '개인 라이버' 채널을 동적으로 고른다.

    - collab(공식·타 채널 콜라보)과 ytChannelId 없는 채널은 뺀다.
    - 유닛 채널(isUnit, 또는 자기 이름이 곧 유닛 이름인 채널: VOLTACTION·ChroNoiR·3SKM 등)은 뺀다.
    """
    out = []
    for c in channels:
        cid = c.get('id')
        if not cid or cid == OFFICIAL_CATEGORY or not c.get('ytChannelId'):
            continue
        if c.get('isUnit'):
            continue
        unit_tokens = {_norm_name(t) for t in re.split(r'[·・|,]', str(c.get('unit') or '')) if t.strip()}
        own_names = {_norm_name(c.get('name')), _norm_name(c.get('ja'))}
        if unit_tokens & own_names:
            continue
        out.append(cid)
    return out


def rebuild_indexes(channels, collab_items):
    """guests/{pid}.json 인덱스와 manifest 를 다시 만든다 (fetch_rss.py 와 같은 규칙)."""
    store = {}
    for c in channels:
        cid = c['id']
        if cid == OFFICIAL_CATEGORY:
            continue
        doc = load_json(DATA / 'channels' / (cid + '.json')) or {}
        store[cid] = list(doc.get('items') or [])
    store[OFFICIAL_CATEGORY] = collab_items
    all_items = [it for lst in store.values() for it in lst]
    guest_counts = {}
    for pid in PERSONAL_IDS:
        picked = sort_items([it for it in all_items
                             if it.get('ch') != pid
                             and isinstance(it.get('guests'), list) and pid in it['guests']])
        # 수동 게스트 항목의 참여 시작 지점 링크(guestUrls)는 사람마다 다르다
        picked = [{**it, 'url': it['guestUrls'][pid]}
                  if isinstance(it.get('guestUrls'), dict) and it['guestUrls'].get(pid) else it
                  for it in picked]
        save_json(DATA / 'guests' / (pid + '.json'), {'id': pid, 'items': picked}, compact=True)
        guest_counts[pid] = len(picked)

    stamp = now_kst().isoformat()
    manifest = {
        'updated': stamp,
        'generated': stamp,
        'total': len(all_items),
        'channels': {c['id']: {'name': c['name'], 'count': len(store.get(c['id'], []))} for c in channels},
        'guests': guest_counts,
    }
    save_json(DATA / 'manifest.json', manifest)
    print(f"manifest 갱신: total {manifest['total']} / guests " +
          ', '.join(f'{k} {v}' for k, v in guest_counts.items()))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--verbose', action='store_true')
    ap.add_argument('--no-cache', action='store_true', help='영상 상세 캐시를 쓰지 않고 전부 새로 조회')
    ap.add_argument('--rebuild', action='store_true', help='추가 없이 guests 인덱스·manifest 만 다시 만든다')
    ap.add_argument('--prune', action='store_true',
                    help='이미 있는 Holodex 항목 중 짧은 클립·편집본, 본인 방송과 겹치는 시점을 제거')
    ap.add_argument('--backfill', action='store_true',
                    help='과거 전체 기간 백필 — collabs 페이지네이션(끝까지) + 2018년부터')
    ap.add_argument('--official-since', default=None,
                    help='공식 채널만 이 날짜(YYYY-MM-DD)부터 훑는다 (개인 채널은 평상시 기간 그대로)')
    args = ap.parse_args()

    min_year = BACKFILL_MIN_YEAR if args.backfill else MIN_YEAR
    past_days = None if args.backfill else PAST_DAYS

    if not os.environ.get('HOLODEX_API_KEY'):
        print('[holodex] HOLODEX_API_KEY 가 없습니다 — 아무것도 바꾸지 않고 종료합니다.')
        return 0

    meta = load_json(DATA / 'channels.json')
    if not meta:
        print('data/channels.json 이 없습니다.', file=sys.stderr)
        return 1
    channels = meta.get('channels', [])
    global PERSONAL_IDS
    PERSONAL_IDS = personal_channel_ids(channels)
    print(f'개인 라이버 {len(PERSONAL_IDS)}명: ' + ', '.join(PERSONAL_IDS))

    # 신규로 channels.json 에 추가된 개인 라이버(guests/{pid}.json 이 아직 없는 사람)는
    # 그 채널만 첫 1회 전체 기간 백필한다. 인덱스 파일이 생기면 다음부터는 평상시 60일 모드.
    new_pids = {p for p in PERSONAL_IDS if not (DATA / 'guests' / (p + '.json')).exists()}
    backfill_pids = set(PERSONAL_IDS) if args.backfill else new_pids
    if new_pids and not args.backfill:
        print(f'신규 라이버 첫 1회 전체 기간 백필: {", ".join(sorted(new_pids))}')
    yt_by_pid = {}
    registered = {}   # ytChannelId -> 채널 id
    for c in channels:
        yt = c.get('ytChannelId')
        if yt:
            registered[yt] = c['id']
            if c['id'] in PERSONAL_IDS:
                yt_by_pid[c['id']] = yt
    missing = [p for p in PERSONAL_IDS if p not in yt_by_pid]
    if missing:
        print(f'! ytChannelId 없는 개인 라이버: {missing}', file=sys.stderr)
    members_by_unit = unit_members(channels)
    pid_unit_channels, yt_to_unit = unit_channels(channels, set(PERSONAL_IDS))
    # unit 글자가 유닛 이름과 다른 경우까지 채워 넣는다 (유닛 동료를 게스트로 세지 않게)
    for unit_id, pids in UNIT_MEMBER_IDS.items():
        if unit_id not in registered.values():
            continue
        for p in pids:
            lst = pid_unit_channels.setdefault(p, [])
            if unit_id not in lst:
                lst.append(unit_id)

    collab_path = DATA / 'channels' / (OFFICIAL_CATEGORY + '.json')
    collab_doc = load_json(collab_path) or {'id': OFFICIAL_CATEGORY, 'items': []}
    existing_items = list(collab_doc.get('items') or [])
    existing_by_id = {it['id']: it for it in existing_items if it.get('id')}
    print(f'collab.json 현재 {len(existing_items)}건')

    # 이미 채널 파일에 들어 있는 영상 ID (공식 채널 훑기에서 중복 제외)
    known_channel_ids = set()
    unit_docs = {}          # 유닛 채널 id -> 기존 항목
    host_docs = {}          # 등록 채널 id -> 그 채널 파일 문서 (등록 채널끼리 게스트 연결용)
    host_items = {}         # 등록 채널 id -> {영상 id: 항목}
    for c in channels:
        if c['id'] == OFFICIAL_CATEGORY:
            continue
        doc = load_json(DATA / 'channels' / (c['id'] + '.json')) or {'id': c['id'], 'items': []}
        its = list(doc.get('items') or [])
        for it in its:
            if it.get('id'):
                known_channel_ids.add(it['id'])
        host_docs[c['id']] = doc
        host_items[c['id']] = {it['id']: it for it in its if it.get('id')}
        if c['id'] not in PERSONAL_IDS:
            unit_docs[c['id']] = its
    known_ids = set(existing_by_id) | known_channel_ids

    now = now_kst()
    past_cut = (now - timedelta(days=past_days)) if past_days else None
    future_cut = now + timedelta(days=FUTURE_DAYS)
    official_cut = None
    if not args.backfill:
        official_cut = now - timedelta(days=OFFICIAL_PAST_DAYS)
        if args.official_since:
            try:
                official_cut = min(
                    official_cut,
                    datetime.strptime(args.official_since, '%Y-%m-%d').replace(tzinfo=KST))
            except ValueError:
                print(f'! --official-since 날짜 형식이 올바르지 않습니다: {args.official_since}', file=sys.stderr)
                return 1
        print(f'[official] 공식 채널 {official_cut:%Y-%m-%d} 이후 영상까지 훑기')
    if args.backfill:
        print(f"[backfill] 과거 전체 기간 · {min_year}년~현재 · collabs 목록 끝까지(안전 상한 {BACKFILL_MAX_PER_CHANNEL}건)")

    # 각 개인 라이버의 '본인 채널 방송' 시각 — 같은 시각대면 외부 시점은 넣지 않는다
    self_dt = {}
    self_dates = {}
    for pid in PERSONAL_IDS:
        doc = load_json(DATA / 'channels' / (pid + '.json')) or {}
        dts, dates = [], set()
        for it in (doc.get('items') or []):
            d = it.get('date') or ''
            if not d:
                continue
            # 쇼츠·클립은 방송이 아니다 — 같은 날 쇼츠(시각 없음 포함)나 切り抜き이 '본인 방송과
            # 동시 시점'으로 게스트 연결을 막지 않게 뺀다 (12/30 마나×하루 호바세 쇼츠,
            # 2024-06-14/17 카나에 본인 채널의 切り抜き·짧은 클립 2건)
            if not is_own_broadcast_item(it):
                continue
            mm = minutes_of(it.get('time'))
            if mm is None:
                dates.add(d)
                continue
            try:
                dts.append(datetime.strptime(d, '%Y-%m-%d').replace(tzinfo=KST) + timedelta(minutes=mm))
            except ValueError:
                dates.add(d)
        self_dt[pid] = sorted(dts)
        self_dates[pid] = dates

    def self_on_air(pid, start, exact=False):
        """그 시각(±2시간, 또는 시각 없는 같은 날짜)에 본인 채널 방송이 있었나.

        로컬 data/channels/{pid}.json 의 날짜가 틀리거나 비어 있어도 놓치지 않도록
        Holodex 본인 채널 최근 방송(/channels/{yt}/videos)의 실제 시작 시각도 함께 본다.
        exact=True 면 '시각 미상 + 같은 날짜'만으로는 막지 않고 실제 시각 ±2시간만 본다
        (예정·생방 시점을 연결할 때, 그날 올라온 쇼츠·내일 방송처럼 날짜만 같은 항목 때문에
        정작 그 시각엔 본인 방송이 없는데도 막히는 것을 막기 위해서).
        """
        if not exact and start.strftime('%Y-%m-%d') in self_dates.get(pid, set()):
            return True
        arr = self_dt.get(pid) or []
        limit = timedelta(hours=2)
        i = bisect.bisect_left(arr, start)
        for j in (i - 1, i):
            if 0 <= j < len(arr) and abs(arr[j] - start) <= limit:
                return True
        return False

    # ── 1) 각 개인 라이버의 collabs 수집 ──────────────────────────────
    # 본인 채널 최근 방송 시각도 Holodex 에서 함께 받아 둔다 (로컬 JSON 날짜 오차 방지)
    for pid in PERSONAL_IDS:
        yt = yt_by_pid.get(pid)
        if not yt:
            continue
        own = api_get(f'/channels/{yt}/videos', {'limit': 50})
        n = 0
        appended = []
        for v in (own or []):
            # 쇼츠·클립은 방송이 아니다 — 짧은 영상·切り抜き이 ±2시간 '본인 방송'으로 잡히지 않게 뺀다
            if not is_own_broadcast_item(v):
                continue
            st = parse_dt(v.get('start_scheduled') or v.get('available_at') or v.get('published_at'))
            if st:
                appended.append(st)
                n += 1
        if appended:
            # self_on_air 의 bisect 가 정확하려면 목록이 정렬돼 있어야 한다(추가분만 다시 섞는다)
            self_dt[pid] = sorted(set(self_dt.get(pid) or []) | set(appended))
        if args.verbose:
            print(f'  · {pid} 본인 채널 최근 방송 {n}건 (Holodex)')

    candidates = OrderedDict()   # video id -> {'v': 원본, 'pids': set()}
    kw_guests = {}               # video id -> 제목으로 찾은 출연자 yt id (공식 영상용)
    reg_guest = OrderedDict()    # video id -> {'host': 채널 id, 'row': 원본, 'pids': set(), 'ment': set()}
    fetch_errors = []
    ph_seen = set()      # 이번 실행에서 홀로덱스가 아직 주고 있는 예고(placeholder) id
    event_ph_ids = set()  # 오프라인 현장 행사 예고(event) id — 달력에서 지울 대상
    for pid in PERSONAL_IDS:
        yt = yt_by_pid.get(pid)
        if not yt:
            continue
        rows = fetch_collabs(yt, backfill=(pid in backfill_pids))
        if rows is None:
            fetch_errors.append(pid)
            print(f'  ! {pid} collabs 조회 실패', file=sys.stderr)
            continue
        if args.verbose or args.backfill or pid in new_pids:
            capped = (pid in backfill_pids and len(rows) >= BACKFILL_MAX_PER_CHANNEL)
            print(f'  · {pid}: {len(rows)}건' + (' (상한 도달 — 그 이전 과거는 잘림)' if capped else ''))
        for v in rows:
            if not isinstance(v, dict) or not v.get('id'):
                continue
            if v.get('type') == 'placeholder':
                if is_event_placeholder(v):
                    event_ph_ids.add(v['id'])   # 오프라인 현장 행사 — 달력에 올리지 않고 기존 항목도 지운다
                else:
                    ph_seen.add(v['id'])   # 필터에서 빠져도 '아직 살아 있는 예고'로 기록
            ch = v.get('channel') or {}
            vid = v['id']
            if ch.get('id') in registered or vid in known_channel_ids:
                # 등록 채널·유닛 채널 영상은 collab 에 넣지 않는다(fetch_rss.py 담당).
                # 다만 '다른 등록 채널에 게스트로 나온' 건이면 모아 두었다가 그 채널 항목의
                # guests 에만 이어 준다(아래 3-1).
                host = registered.get(ch.get('id'))
                if host and host != pid:
                    ment = {m.get('id') for m in (v.get('mentions') or [])
                            if isinstance(m, dict) and m.get('id')}
                    rec = reg_guest.get(vid)
                    if rec is None:
                        rec = reg_guest[vid] = {'host': host, 'row': v, 'pids': set(), 'ment': set()}
                    rec['pids'].add(pid)
                    rec['ment'] |= ment
                continue
            if ch.get('id') in OFFICIAL_CHANNELS and not (v.get('mentions') or []):
                pids = detect_guest_pids(v.get('title'), members_by_unit)
                if not pids:
                    continue                   # 공식 영상은 출연자를 알 수 있을 때만 후보로 올린다
                kw_guests[vid] = [yt_by_pid[p] for p in pids if yt_by_pid.get(p)]
            slot = candidates.get(vid)
            if slot is None:
                candidates[vid] = {'v': v, 'pids': {pid}}
            else:
                slot['pids'].add(pid)
    print(f'외부 채널 후보 영상 {len(candidates)}건 (등록 채널 제외)')

    # ── 1-1) 니지산지 공식 채널 특방·게스트 방송 훑기 ─────────────────
    # 개인 채널 collabs 만 보면 Holodex mentions 가 비어 있는 공식 영상을 놓친다.
    # 제목에 라이버·유닛 이름이 있는 공식 방송만 후보로 올리고, 나머지 안전 필터는 그대로 거친다.
    official_seen = 0
    for official_yt in OFFICIAL_CHANNELS:
        rows = fetch_official_videos(official_yt, official_cut, backfill=args.backfill)
        if not rows:
            continue
        official_seen += len(rows)
        for v in rows:
            if not isinstance(v, dict) or not v.get('id'):
                continue
            vid = v['id']
            if is_event_placeholder(v):
                event_ph_ids.add(vid)   # 공식 채널 쪽으로 들어온 행사 예고도 기존 달력에서 지운다
                continue
            if vid in known_ids or vid in candidates:
                continue
            if (v.get('channel') or {}).get('id') not in OFFICIAL_CHANNELS:
                continue
            ment = [m.get('id') for m in (v.get('mentions') or []) if isinstance(m, dict) and m.get('id')]
            ours = [p for p in PERSONAL_IDS if yt_by_pid.get(p) in ment]
            units_hit = [yt_to_unit[x] for x in ment if x in yt_to_unit]
            if len(ours) >= MAX_PARTICIPANTS and not is_choir_or_cover(v.get('title')):
                continue
            if not ment:
                # 출연자 정보가 없으면 제목·(나중에)설명으로 찾는다
                pids = detect_guest_pids(v.get('title'), members_by_unit)
                if not pids and not is_official_plan(v.get('title')):
                    continue
                if pids:
                    kw_guests[vid] = [yt_by_pid[p] for p in pids if yt_by_pid.get(p)]
            elif not ours and not units_hit:
                continue                       # 우리 라이버·유닛이 안 나오는 공식 영상은 건너뛴다
            candidates[vid] = {'v': v, 'pids': set()}
    print(f'공식 채널 훑기 {official_seen}건 → 후보 추가 (누적 후보 {len(candidates)}건)')

    # ── 2) 영상 상세(참가자 mentions · 시작 시각 · 길이) ──────────────
    cache = {} if args.no_cache else (load_json(CACHE, {}) or {})
    details = {}
    api_calls = 0
    for vid, slot in candidates.items():
        d = cache.get(vid)
        if not isinstance(d, dict) or 'm' not in d:
            d = None
        # 대기실→본방송처럼 상태가 바뀌었을 수 있으니 예정·라이브 캐시는 지난 뒤 다시 조회한다
        # missing/placeholder 도 최근 14일 이내 건이면 다시 조회해 본방송 전환을 놓치지 않는다
        st_cached = str(d.get('st') or '').lower() if d else ''
        if d and st_cached in ('upcoming', 'live'):
            s = parse_dt(d.get('s'))
            if s and s < now - timedelta(hours=1):
                d = None
        elif d and st_cached in ('missing', 'placeholder'):
            s = parse_dt(d.get('s'))
            if not s or s > now - timedelta(days=14):
                d = None
        if d is None:
            # 1순위: collabs·videos 목록 응답(include=mentions)에 들어 있는 참가자·길이·시각 그대로
            # 단 목록 응답 자체가 missing/placeholder 면 /videos/{vid} 단건 조회로 재확인한다
            v = slot['v']
            m = v.get('mentions')
            v_st = str(v.get('status') or '').lower()
            if isinstance(m, list) and v_st not in ('missing', 'placeholder'):
                ment = [x.get('id') for x in m if isinstance(x, dict) and x.get('id')]
                d = {
                    's': v.get('available_at') or v.get('published_at') or '',
                    'm': ment,
                    'd': v.get('duration') or 0,
                    'st': v.get('status') or '',
                    'a': v.get('available_at') or '',
                }
                if (v.get('channel') or {}).get('id') in OFFICIAL_CHANNELS:
                    d['p'] = 1 if is_official_plan(v.get('title')) else 0
                    d['u'] = [yt_to_unit.get(x) for x in ment if x in yt_to_unit]
                    pids = detect_guest_pids(v.get('title'), members_by_unit)
                    if pids:
                        d['k'] = sorted(pids)
                details[vid] = d
                continue
            api_calls += 1
            if args.backfill and api_calls % 200 == 0:
                print(f'  · 상세 조회 {api_calls}/{len(candidates)} …', flush=True)
            raw = api_get(f'/videos/{vid}')
            if not raw:
                details[vid] = None
                continue
            official = (raw.get('channel') or {}).get('id') in OFFICIAL_CHANNELS
            ment = [m.get('id') for m in (raw.get('mentions') or []) if isinstance(m, dict) and m.get('id')]
            d = {
                's': raw.get('start_scheduled') or raw.get('start_actual') or raw.get('available_at') or '',
                'm': ment,
                'd': raw.get('duration') or 0,
                'st': raw.get('status') or '',
                'a': raw.get('start_actual') or '',
            }
            if official:
                # 공식 영상: 기획·데뷔 PV 인지, mentions 의 유닛 채널, 설명란에서 찾은 출연자
                desc = raw.get('description') or ''
                d['p'] = 1 if is_official_plan(raw.get('title'), desc) else 0
                d['u'] = [yt_to_unit.get(x) for x in ment if x in yt_to_unit]
                kw_pids = detect_guest_pids(raw.get('title'), members_by_unit, desc)
                if kw_pids:
                    d['k'] = sorted(kw_pids)
        details[vid] = d
    if args.verbose or api_calls:
        print(f'영상 상세 조회 {api_calls}건 (캐시 {len(candidates) - api_calls}건)')

    # ── 3) 엄격한 필터 ────────────────────────────────────────────────
    skip = Counter()
    kept = []
    for vid, slot in candidates.items():
        v = slot['v']
        d = details.get(vid)
        if not d:
            skip['상세 조회 실패'] += 1
            continue
        vtype = v.get('type')
        is_ph = vtype == 'placeholder'      # 아직 유튜브 대기실이 없는 예고 카드
        if vtype not in ('stream', 'placeholder'):
            skip['stream 아님'] += 1
            continue
        if is_event_placeholder(v):
            # 오프라인 현장 행사(placeholderType 'event')는 방송이 아니다 — 방송 예고만 남긴다
            skip['오프라인 행사(event)'] += 1
            continue
        status = (d.get('st') or v.get('status') or '').lower()
        if status in ('missing', 'placeholder'):
            skip['유령·빈 방송'] += 1
            continue
        start = parse_dt(d.get('s')) or parse_dt(v.get('available_at')) or parse_dt(v.get('published_at'))
        if not start:
            skip['시작 시각 없음'] += 1
            continue
        if is_ph and start < now - timedelta(hours=PLACEHOLDER_GRACE_HOURS):
            skip['지난 예고'] += 1
            continue
        bf = bool(slot['pids'] & backfill_pids)      # 신규 채널·백필 대상이 걸린 영상이면 과거 전체 허용
        official = (v.get('channel') or {}).get('id') in OFFICIAL_CHANNELS
        if official:
            # 공식 채널만 따로 기간을 둘 수 있다 (--official-since)
            ylimit = BACKFILL_MIN_YEAR
            cut = official_cut
        else:
            ylimit = BACKFILL_MIN_YEAR if bf else min_year
            cut = past_cut if not bf else None
        if start.year < ylimit:
            skip[f'{ylimit}년 이전'] += 1
            continue
        if status == 'upcoming' and start < now - timedelta(hours=3):
            skip['지난 대기실'] += 1
            continue
        if start > future_cut or (cut and start < cut):
            skip['기간 밖'] += 1
            continue
        dur = d.get('d')
        plan = bool(official and (d.get('p') or is_official_plan(v.get('title'))))
        # 공식 채널의 짧은 쇼츠·홍보 영상이라도 우리 라이버가 직접 걸린 영상이면 달력에 남긴다
        # (예: cYP5lxMEKQ0 「Twinkle Gifts ~ウィンターデート2025~」 #緋八マナ)
        ours_ment = {yt_by_pid[p] for p in PERSONAL_IDS if yt_by_pid.get(p)}
        allow_short = bool(official and dur and 0 < int(dur) <= 65
                           and (set(d.get('m') or []) | set(kw_guests.get(vid) or [])) & ours_ment
                           and not is_clip_title(v.get('title')))
        if is_clip_title(v.get('title')):
            skip['클립(잘라내기)'] += 1
            continue
        if plan:
            # 공식 데뷔·특방·티저·PV 는 짧아도 남긴다. 단 #shorts 세로 쇼츠는 그대로 제외
            if '#shorts' in str(v.get('title') or '').lower():
                skip['쇼츠'] += 1
                continue
        elif not allow_short:
            if is_short(v.get('title'), dur):
                skip['쇼츠'] += 1
                continue
            if is_short_clip(v.get('title'), dur):
                skip['짧은 클립·편집본'] += 1
                continue
        if not dur and status == 'past':
            skip['길이 없음(과거)'] += 1
            continue
        parts = ({v.get('channel', {}).get('id')}
                 | set(d.get('m') or [])
                 | set(kw_guests.get(vid) or []))
        parts.discard(None)
        if len(parts) >= MAX_PARTICIPANTS and not is_choir_or_cover(v.get('title')):
            skip['대규모 합방'] += 1
            continue
        guests = [p for p in PERSONAL_IDS if yt_by_pid.get(p) in parts]
        for p in (d.get('k') or []):
            if p in PERSONAL_IDS and p not in guests:
                guests.append(p)
        if not guests:
            skip['개인 라이버 없음'] += 1
            continue
        kept.append({
            'id': vid,
            'title': v.get('title') or '',
            'start': start,
            'status': status,
            'dur': dur,
            'parts': frozenset(parts),
            'guests': guests,
            'chId': v.get('channel', {}).get('id'),
            'chName': clean_channel_name(v.get('channel', {}).get('name')),
            'pub': parse_dt(v.get('published_at')),
            'official': official,
            'units': [u for u in (d.get('u') or []) if u],
            'ph': is_ph,
            'thumb': v.get('thumbnail') or '',
            'url': v.get('link') or '',
            'phType': v.get('placeholderType') or '',
        })
    print(f'필터 통과 {len(kept)}건 / 제외 {sum(skip.values())}건 :: '
          + ', '.join(f'{k} {n}' for k, n in skip.most_common()))

    # ── 3-0) 제목에 다른 등록 라이버 이름이 직접 적힌 본인 채널 방송 ───────────
    # Holodex mentions·collabs 에 게스트가 안 잡히면(예: 城瀬いすみ 가 제목에만 있고
    # 설명·mentions 에는 없는 예정 방송) 그 영상은 reg_guest 에 아예 안 들어와 3-1 이
    # 놓친다. 채널 항목 제목의 개인 이름표만으로 후보를 보태고, 나머지 안전 필터
    # (기간·클립·쇼츠·본인 방송 동시 시점)는 3-1 그대로 거친다.
    for host in PERSONAL_IDS:
        for vid, item in (host_items.get(host) or {}).items():
            if not item.get('date') or not item.get('time'):
                continue
            title = item.get('title') or ''
            pids = {p for p in detect_title_name_pids(title)
                    if p != host and p in PERSONAL_IDS and p in yt_by_pid}
            if not pids:
                continue
            rec = reg_guest.get(vid)
            if rec is None:
                start = parse_dt(f"{item['date']}T{item['time']}:00+09:00")
                if not start:
                    continue
                bf = host in backfill_pids
                if (start.year < (BACKFILL_MIN_YEAR if bf else min_year)
                        or start > future_cut or (past_cut and not bf and start < past_cut)):
                    continue
                rec = reg_guest[vid] = {
                    'host': host,
                    'row': {'id': vid, 'title': title, 'type': 'stream',
                            'status': 'upcoming' if start > now else 'past',
                            'available_at': start.isoformat(),
                            'channel': {'id': yt_by_pid.get(host)}},
                    'pids': set(), 'ment': set(),
                }
            rec['pids'] |= pids

    # ── 3-1) 등록 채널끼리의 게스트 출연 → 그 채널 항목의 guests 에만 연결 ─────
    # collab.json 에는 넣지 않는다(중복). 채널 파일의 항목에 guests 만 적으면
    # rebuild_indexes 가 guests/{pid}.json 에 그 항목을 통째로 담아 주고, 앱은
    # 게스트 파일만 읽어서 그 채널을 꺼 둔 상태에서도 라이버 달력에 띄운다.
    reg_touched = {}      # host 채널 id -> [영상 id]
    reg_skip = Counter()
    reg_guest_rows = []   # (vid, host, [pid]) — 보고용
    reg_dropped = []      # (vid, host, [pid]) — 본인 방송과 시각이 겹쳐 뺀 중복 guests
    for vid, rec in reg_guest.items():
        host = rec['host']
        v = rec['row']
        item = (host_items.get(host) or {}).get(vid)
        if item is None:
            reg_skip['채널 데이터에 없음'] += 1
            continue
        start = parse_dt(v.get('available_at') or v.get('published_at') or '')
        status = str(v.get('status') or '').lower()
        if status not in ('past', 'live', 'upcoming'):
            # 채널 파일의 status 는 시청 상태(done/raw/pending)라 쓸 수 없다 — 시작 시각으로 판단
            status = 'upcoming' if (start and start > now) else 'past'
        if not start:
            reg_skip['시작 시각 없음'] += 1
            continue
        if status == 'upcoming' and start < now - timedelta(hours=3):
            # 과거 날짜인데 upcoming 으로 남은 유령 대기실 — 예정 방송으로 연결하면 안 된다
            reg_skip['지난 대기실'] += 1
            continue
        # 신규 라이버 첫 1회 백필(backfill_pids)에 걸린 영상이면 이 구간도 과거 전체를 허용한다
        # (앞의 후보 필터와 같은 기준 — 평상시 실행에는 영향 없다).
        bf = bool(rec['pids'] & backfill_pids)
        if start.year < (BACKFILL_MIN_YEAR if bf else min_year) or start > future_cut or (past_cut and not bf and start < past_cut):
            reg_skip['기간 밖'] += 1
            continue
        title = v.get('title') or item.get('title') or ''
        if v.get('type') not in (None, 'stream'):
            reg_skip['stream 아님'] += 1
            continue
        dur = v.get('duration') or parse_duration(item.get('duration'))
        if is_clip_title(title):
            reg_skip['클립(잘라내기)'] += 1
            continue
        if status == 'past':
            if is_short(title, dur) or is_short_clip(title, dur):
                reg_skip['쇼츠·짧은 클립'] += 1
                continue
        elif is_short(title, None):
            # 예정·생방은 아직 duration 이 0·None 이라 '15분 미만 클립'으로 오인하면 안 된다
            # (제목에 #shorts 가 있는 것만 제외)
            reg_skip['쇼츠'] += 1
            continue
        parts = set(rec['ment'])
        parts.add((v.get('channel') or {}).get('id'))
        parts.discard(None)
        if len(parts) >= MAX_PARTICIPANTS and not is_choir_or_cover(title):
            reg_skip['대규모 합방'] += 1
            continue
        song = is_song_or_mv(title)
        guests = []
        same_time_blocked = set()   # 지금은 본인 방송과 시각이 겹쳐 게스트로 못 남기는 pid
        for pid in sorted(rec['pids']):
            yt = yt_by_pid.get(pid)
            if not yt:
                continue
            # 유닛 채널에 나온 그 유닛 멤버는 게스트가 아니다 (유닛 달력이 이미 그 라이버 달력에 합쳐진다)
            if host in pid_unit_channels.get(pid, []):
                reg_skip['유닛 동료'] += 1
                continue
            forced = pid in FORCE_GUEST_LINKS.get(vid, ())
            if not forced and not (yt in rec['ment'] or pid in detect_guest_pids(title, members_by_unit)):
                reg_skip['출연 확인 안 됨'] += 1
                continue
            # 커버곡·MV 는 '동시 방송'이 아니라 발매다 — 그 시각에 본인 방송이 있어도 남긴다
            if not song and not forced and self_on_air(pid, start, exact=(status in ('upcoming', 'live'))):
                reg_skip['본인 방송과 동시 시점'] += 1
                # 기존 guests 를 뺄 때는 날짜만 같은 항목(시각 없는 쇼츠)까지 보지 않고
                # 실제 본인 방송 시각이 ±2시간 안에 겹칠 때만 뺀다(오탐 방지).
                if self_on_air(pid, start, exact=True):
                    same_time_blocked.add(pid)
                continue
            guests.append(pid)
        cur = item.get('guests') if isinstance(item.get('guests'), list) else []
        # 대기실이 먼저 열린 채로 게스트가 먼저 기록된 뒤 본인이 같은 시각에 방송을 켜면,
        # 3-1 은 guests 를 더하기만 해서 지우지 못했다. 지금 규칙(본인 방송 동시 시점 제외)으로
        # 다시 걸리는 기존 guests 는 그 채널 파일에서 뺀다.
        drop = [p for p in cur if p in same_time_blocked]
        keep_cur = [p for p in cur if p not in same_time_blocked]
        add = [p for p in guests if p not in keep_cur]
        if not drop and not guests:
            continue
        if not drop and not add:
            reg_skip['이미 연결됨'] += 1
            continue
        new_guests = keep_cur + add
        if args.dry_run:
            reg_touched.setdefault(host, []).append(vid)
            if add:
                reg_guest_rows.append((vid, host, new_guests))
            if drop:
                reg_dropped.append((vid, host, drop))
            continue
        if new_guests:
            item['guests'] = new_guests
        else:
            item.pop('guests', None)
        doc = host_docs[host]
        doc['items'] = sort_items(doc.get('items') or [])
        reg_touched.setdefault(host, []).append(vid)
        if add:
            reg_guest_rows.append((vid, host, item['guests']))
        if drop:
            reg_dropped.append((vid, host, drop))
    if reg_guest_rows or reg_dropped or reg_skip:
        print(f'등록 채널 간 게스트 연결 {len(reg_guest_rows)}건'
              + (f' · 중복 해제 {len(reg_dropped)}건' if reg_dropped else '')
              + ' :: ' + ', '.join(f'{k} {n}' for k, n in reg_skip.most_common()))
    if args.verbose and reg_guest_rows:
        for vid, host, pids in sorted(reg_guest_rows, key=lambda r: r[0]):
            print(f"  + [{host}] [{','.join(pids)}] {vid} {(host_items.get(host, {}).get(vid) or {}).get('title', '')[:70]}")
    if args.verbose and reg_dropped:
        for vid, host, pids in sorted(reg_dropped, key=lambda r: r[0]):
            print(f"  − [{host}] [{','.join(pids)}] {vid} {(host_items.get(host, {}).get(vid) or {}).get('title', '')[:70]}")

    # ── 4) 같은 합방(같은 날·같은 참가자·45분 이내) → 대표 1건 ─────────
    by_session = {}
    for it in kept:
        key = (it['start'].strftime('%Y-%m-%d'), it['parts'])
        by_session.setdefault(key, []).append(it)
    sessions = []
    for key, group in by_session.items():
        group.sort(key=lambda x: x['start'])
        cur = [group[0]]
        for it in group[1:]:
            if (it['start'] - cur[-1]['start']).total_seconds() <= SESSION_GAP_MIN * 60:
                cur.append(it)
            else:
                sessions.append(cur)
                cur = [it]
        sessions.append(cur)
    print(f'합방 세션 {len(sessions)}개 (POV 중복 {len(kept) - len(sessions)}건 접음)')

    # 4-0) 시작이 30분 안이고 같은 라이버가 걸린 세션은 같은 합방으로 보고 하나로 묶는다
    #      (TEAM KUZUHA 연습처럼 여러 채널이 동시에 켠 경우 대표 1건만 남김)
    sessions.sort(key=lambda g: min(x['start'] for x in g))
    merged_sessions = []
    for group in sessions:
        rep_start = min(x['start'] for x in group)
        group_guests = {p for x in group for p in x['guests']}
        prev = merged_sessions[-1] if merged_sessions else None
        if prev:
            prev_start = min(x['start'] for x in prev)
            prev_guests = {p for x in prev for p in x['guests']}
            if (rep_start - prev_start) <= timedelta(minutes=30) and (group_guests & prev_guests):
                prev.extend(group)
                continue
        merged_sessions.append(list(group))
    if len(merged_sessions) < len(sessions):
        print(f'동시 방송 세션 묶음 {len(sessions) - len(merged_sessions)}건 접음 → {len(merged_sessions)}세션')
    sessions = merged_sessions

    # 이미 collab.json 에 있는 세션/항목
    # ── 3-2) 예고(placeholder) 정리 ───────
    # 홀로덱스 예고는 유튜브 대기실이 열리기 전까지 대신 들고 있는 카드다. 시작 3시간이 지났거나
    # 홀로덱스가 더 이상 주지 않는(취소·실제 대기실로 바뀐) 예고는 매 실행마다 지운다.
    ph_removed = []
    if any(it.get('ph') for it in existing_items):
        # 같은 시간대의 '실제 영상' 목록 — 실제 대기실이 열렸으면 그 예고는 지운다
        real_slots = []

        def _add_real_slot(it):
            mm = minutes_of(it.get('time'))
            if not it.get('date') or mm is None:
                return
            real_slots.append((it.get('date'), mm, set(it.get('guests') or []),
                               str(it.get('title') or ''), str(it.get('chName') or '')))

        for it in existing_items:
            if not it.get('ph'):
                _add_real_slot(it)
        for its in host_items.values():
            for it in its.values():
                _add_real_slot(it)

        def _real_twin(date, min_of_day, guests, title, ch_name):
            for d, m, g, t, cn in real_slots:
                if d != date or abs(m - min_of_day) > 60:
                    continue
                if not (g & guests):
                    continue
                if cn and ch_name and cn == ch_name:
                    return True
                if similar_title(title, t):
                    return True
            return False

        kept_ph = []
        for it in existing_items:
            if not it.get('ph'):
                kept_ph.append(it)
                continue
            if it.get('id') in event_ph_ids or str(it.get('phType') or '').strip().lower() == 'event':
                ph_removed.append((it, '오프라인 행사(event)'))
                continue
            mm = minutes_of(it.get('time'))
            st = None
            if it.get('date') and mm is not None:
                try:
                    st = datetime.strptime(it['date'], '%Y-%m-%d').replace(
                        hour=mm // 60, minute=mm % 60, tzinfo=KST)
                except ValueError:
                    st = None
            if st and st < now - timedelta(hours=PLACEHOLDER_GRACE_HOURS):
                ph_removed.append((it, '지난 예고'))
                continue
            if st and st > future_cut:
                ph_removed.append((it, '기간 밖'))
                continue
            if not args.backfill and not fetch_errors and it.get('id') not in ph_seen:
                ph_removed.append((it, '홀로덱스에서 사라짐'))
                continue
            if st and _real_twin(it.get('date'), mm, set(it.get('guests') or []),
                                 str(it.get('title') or ''), str(it.get('chName') or '')):
                ph_removed.append((it, '실제 대기실 열림'))
                continue
            kept_ph.append(it)
        if ph_removed:
            existing_items = kept_ph
            existing_by_id = {it['id']: it for it in existing_items if it.get('id')}
            print(f'예고 정리 {len(ph_removed)}건 :: ' +
                  ', '.join(f'{k} {n}' for k, n in Counter(w for _, w in ph_removed).most_common()))
            for it, why in ph_removed:
                print(f"  − [{why}] {it.get('date')} {it.get('time') or '     '} "
                      f"[{','.join(it.get('guests') or [])}] {it.get('chName', '')} | {str(it.get('title', ''))[:70]}")

    # ── 3-3) 기존 collab 항목도 본인 방송과 시각이 겹치는 게스트는 뺀다 ─────
    # 3-1 은 등록 채널 파일의 guests 만 다시 봤다. collab.json 에 이미 들어 있는 항목은
    # 다시 거르지 않아, 본인 방송이 ±2시간 안에 이미 있는데도 guests 에 남아 guests/*.json
    # 에 계속 실리던 것(12/15 OUTLIER 겐즈키 시점 PkiPT5YAObM 등)을 추가할 때(4-3)와 같은
    # 기준으로 정리한다. 게스트가 모두 빠지면 항목 자체를 뺀다.
    # · 공식 채널 영상·합창/커버(발매 영상)·수동 항목(guestUrls 등 손으로 채운 값)은 예외
    collab_pruned = []    # (item, [pid]) — 게스트가 다 빠져 항목 자체를 뺀 것
    collab_trimmed = []   # (item, [pid]) — guests 에서 일부만 뺀 것
    kept_collab = []
    for it in existing_items:
        guests = it.get('guests')
        if (it.get('ch') != OFFICIAL_CATEGORY or it.get('ph')
                or not isinstance(guests, list) or not guests
                or it.get('src') == 'manual' or it.get('guestUrls')
                or str(it.get('chName') or '') in OFFICIAL_CHANNEL_NAMES
                or is_choir_or_cover(it.get('title'))):
            kept_collab.append(it)
            continue
        mm = minutes_of(it.get('time'))
        st = None
        if it.get('date') and mm is not None:
            try:
                st = datetime.strptime(it['date'], '%Y-%m-%d').replace(
                    hour=mm // 60, minute=mm % 60, tzinfo=KST)
            except ValueError:
                st = None
        if not st:
            kept_collab.append(it)
            continue
        keep = [p for p in guests if not self_on_air(p, st, exact=True)]
        if keep == guests:
            kept_collab.append(it)
            continue
        drop = [p for p in guests if p not in keep]
        if keep:
            collab_trimmed.append((it, drop))
            if not args.dry_run:
                it['guests'] = keep
            kept_collab.append(it)
        else:
            collab_pruned.append((it, drop))
    if collab_pruned or collab_trimmed:
        existing_items = kept_collab
        existing_by_id = {it['id']: it for it in existing_items if it.get('id')}
        print(f'collab 시점 정리: 본인 방송과 겹쳐 항목 제거 {len(collab_pruned)}건 · '
              f'게스트 제외 {len(collab_trimmed)}건')
        for it, drop in sorted(collab_pruned, key=lambda x: (x[0].get('date') or '', x[0].get('time') or '')):
            print(f"  − [항목 제거] {it.get('date')} {it.get('time') or '     '} "
                  f"[{','.join(drop)}] {it.get('chName', '')} | {str(it.get('title', ''))[:70]}")
        for it, drop in sorted(collab_trimmed, key=lambda x: (x[0].get('date') or '', x[0].get('time') or '')):
            print(f"  − [게스트 제외] {it.get('date')} {it.get('time') or '     '} "
                  f"[{','.join(drop)}] {it.get('chName', '')} | {str(it.get('title', ''))[:70]}")

    existing_slots = []
    for it in existing_items:
        mm = minutes_of(it.get('time'))
        existing_slots.append({
            'id': it.get('id'),
            'item': it,
            'date': it.get('date') or '',
            'min': mm,
            'guests': set(it.get('guests') or []),
        })

    added = []
    unit_added = {}   # 유닛 채널 id -> [item]  (공식 채널의 유닛 특방·데뷔·티저 영상)
    merged = []
    refreshed = []    # 예고 항목의 예정 시각만 새로 맞췄을 때
    # 같은 날 같은 제목의 공식 영상이 두 번 올라온 경우(아카이브 재업로드 등)는 한 번만 넣는다
    added_titles = {(it.get('date'), str(it.get('title') or '').strip()) for it in existing_items if it.get('id')}
    unit_slots = []
    for cid, its in unit_docs.items():
        for it in its:
            unit_slots.append({'ch': cid, 'date': it.get('date') or '', 'min': minutes_of(it.get('time')),
                               'guests': set(it.get('guests') or [])})
    for group in sessions:
        # 같은 방송의 예고(placeholder)와 실제 대기실이 같이 잡히면 실제 대기실을 대표로 쓴다
        real = [x for x in group if not x['ph']]
        rep = sorted(real or group, key=lambda x: (x['start'], -(int(x['dur'] or 0)), x['id']))[0]
        # 합쳐진 세션은 참가한 개인 라이버를 모두 모은다
        union_guests = [p for p in PERSONAL_IDS if any(p in x['guests'] for x in group)]
        # 4-1) 이 영상이 이미 collab.json 에 있으면 guests 만 병합 (다른 필드는 보존)
        hit = None
        for it in (group if rep['ph'] else real):
            if it['id'] in existing_by_id:
                hit = it
                break
        if hit:
            cur = existing_by_id[hit['id']]
            if cur.get('ph'):
                # 예고가 아직 달력에 있으면 예정 시각·링크·썸네일만 최신으로 맞춘다
                new_date = hit['start'].strftime('%Y-%m-%d')
                new_time = hit['start'].strftime('%H:%M')
                if (cur.get('date'), cur.get('time')) != (new_date, new_time) and not args.dry_run:
                    cur['date'], cur['time'] = new_date, new_time
                    refreshed.append((cur, f'{new_date} {new_time}'))
                if not args.dry_run:
                    if hit.get('url') and cur.get('url') != hit['url']:
                        cur['url'] = hit['url']
                    if hit.get('thumb') and cur.get('thumb') != hit['thumb']:
                        cur['thumb'] = hit['thumb']
                    if hit.get('title') and cur.get('title') != hit['title']:
                        cur['title'] = hit['title']
            guests = list(cur.get('guests') or [])
            before = len(guests)
            for pid in PERSONAL_IDS:
                if pid in union_guests and pid not in guests and not self_on_air(pid, hit['start']):
                    guests.append(pid)
            if len(guests) != before and not args.dry_run:
                cur['guests'] = guests
            if len(guests) != before:
                merged.append((cur.get('id'), cur.get('title', ''), len(guests) - before))
            skip['이미 있음'] += len(group) - 1
            continue
        # 4-2) 같은 날 45분 안에 같은 라이버가 걸린 기존 항목이 있으면 중복으로 보고 건너뜀
        #      단 그 기존 항목이 예고(placeholder)이고 지금 실제 대기실이 왔으면 예고를 지우고 실제 영상을 넣는다
        dup = False
        dup_slot = None
        for slot in existing_slots:
            if slot['date'] != rep['start'].strftime('%Y-%m-%d') or slot['min'] is None:
                continue
            if abs(slot['min'] - (rep['start'].hour * 60 + rep['start'].minute)) > SESSION_GAP_MIN:
                continue
            if slot['guests'] and not (slot['guests'] & set(rep['guests'])):
                continue
            dup = True
            dup_slot = slot
            break
        if dup:
            old = dup_slot['item'] if dup_slot else None
            if old is not None and old.get('ph') and not rep['ph']:
                existing_items = [x for x in existing_items if x is not old]
                existing_by_id.pop(old.get('id'), None)
                existing_slots = [s for s in existing_slots if s is not dup_slot]
                ph_removed.append((old, '실제 대기실 열림'))
                print(f"  − [예고→실제] {old.get('date')} {old.get('time') or ''} "
                      f"{str(old.get('title', ''))[:60]} → {rep['id']}")
            else:
                skip['기존 항목과 중복'] += len(group)
                continue
        # 4-3) 본인 채널에서 같은 시각대에 방송 중이면 그 사람은 외부 시점을 넣지 않는다
        #      (공식 채널 특방·티저는 mentions 가 사실이므로 본인 방송 여부로 빼지 않는다.
        #       합창·노래 커버는 '동시 방송'이 아니라 발매 영상이라 그 시각에 본인 방송이 있어도 남긴다)
        if rep['official'] or is_choir_or_cover(rep.get('title')):
            guests = list(union_guests)
            dropped = []
        else:
            guests = [p for p in union_guests if not self_on_air(p, rep['start'], exact=rep['ph'])]
            dropped = [p for p in union_guests if p not in guests]
        if dropped:
            skip['본인 방송과 동시 시점'] += len(dropped)
            if args.verbose:
                print(f"  − 본인 방송 중이라 제외: {','.join(dropped)} @ {rep['start']:%m-%d %H:%M} {rep['chName']}")
        if not guests:
            continue
        title_key = (rep['start'].strftime('%Y-%m-%d'), (rep['title'] or '').strip())
        if (rep['official'] or rep['ph']) and title_key in added_titles:
            skip['같은 제목 중복'] += len(group)
            continue
        added_titles.add(title_key)

        item = {
            'id': rep['id'],
            'ch': OFFICIAL_CATEGORY,
            'chName': rep['chName'],
            'guests': guests,
            'date': rep['start'].strftime('%Y-%m-%d'),
            'time': rep['start'].strftime('%H:%M'),
            'title': rep['title'],
            # 예고는 아직 영상이 없다 — 길이를 비워 두어야 앱이 '예정'으로 보여준다
            'duration': '' if rep['ph'] else fmt_duration(rep['dur']),
            'status': 'raw',
            'src': 'holodex',
        }
        if rep['ph']:
            item['ph'] = True
            if rep.get('thumb'):
                item['thumb'] = rep['thumb']       # 홀로덱스가 준 예고 썸네일(트위터·공식 페이지)
            if rep.get('url'):
                item['url'] = rep['url']           # 예고 출처 링크 — 앱이 영상 대신 이 링크를 연다
            if rep.get('phType'):
                item['phType'] = rep['phType']
        if rep['pub']:
            item['pub'] = rep['pub'].isoformat()
        # 공식 채널 영상이 유닛 하나에만 걸리면 그 유닛 달력에 넣는다
        # (앱이 유닛 달력을 소속 라이버 달력에 합쳐 보여줌) — 아니면 collab
        # 예고는 collab.json 에만 둔다(정리·중복 확인을 한 곳에서 하려고)
        target = OFFICIAL_CATEGORY
        if rep['official'] and not rep['ph']:
            units = set(rep['units'])
            if len(units) == 1:
                target = units.pop()
            elif not units:
                per = {u for p in guests for u in pid_unit_channels.get(p, [])}
                if len(per) == 1 and len(guests) > 1:
                    target = per.pop()
        if target != OFFICIAL_CATEGORY:
            # 그 유닛 달력에 같은 날 같은 라이버 항목이 이미 있으면 중복으로 보고 건너뛴다
            dup = False
            for slot in unit_slots:
                if slot['ch'] != target or slot['date'] != rep['start'].strftime('%Y-%m-%d'):
                    continue
                if slot['min'] is None or abs(slot['min'] - (rep['start'].hour * 60 + rep['start'].minute)) > SESSION_GAP_MIN:
                    continue
                if slot['guests'] and not (slot['guests'] & set(guests)):
                    continue
                dup = True
                break
            if dup:
                skip['기존 항목과 중복'] += len(group)
                continue
        if target != OFFICIAL_CATEGORY:
            item['ch'] = target
            unit_added.setdefault(target, []).append(item)
        else:
            added.append(item)
        skip['합방 POV 접음'] += len(group) - 1

    print(f'새로 추가 {len(added)}건 / 유닛 달력 {sum(len(v) for v in unit_added.values())}건 / '
          f'guests 병합 {len(merged)}건')
    print('제외 집계 :: ' + ', '.join(f'{k} {n}' for k, n in skip.most_common()))
    ph_added = [it for it in added if it.get('ph')]
    if ph_added:
        print(f'예고(placeholder) 추가 {len(ph_added)}건')
        for it in sorted(ph_added, key=lambda x: (x['date'], x['time'])):
            print(f"  + {it['date']} {it['time']} [{','.join(it['guests'])}] {it['chName']} | {it['title'][:70]}")
    if refreshed:
        print(f'예고 시각 갱신 {len(refreshed)}건' +
              ('' if args.verbose else ' :: ' + ', '.join(t for _, t in refreshed)))

    # 4-4) --prune: 이미 들어 있던 Holodex 항목 중 클립·편집본, 본인 방송과 겹치는 시점은 정리한다
    removed = []
    trimmed = 0
    if args.prune:
        kept_existing = []
        reason_counts = Counter()
        for it in existing_items:
            if it.get('src') != 'holodex' or not isinstance(it.get('guests'), list):
                kept_existing.append(it)
                continue
            if it.get('ph'):
                kept_existing.append(it)   # 예고는 3-2 에서 따로 정리한다
                continue
            if is_clip_title(it.get('title')) or is_short_clip(it.get('title'), parse_duration(it.get('duration'))):
                reason_counts['짧은 클립·편집본'] += 1
                removed.append((it, '짧은 클립·편집본'))
                continue
            mm = minutes_of(it.get('time'))
            if not it.get('date') or mm is None:
                kept_existing.append(it)
                continue
            try:
                st = datetime.strptime(it['date'], '%Y-%m-%d').replace(
                    hour=mm // 60, minute=mm % 60, tzinfo=KST)
            except ValueError:
                kept_existing.append(it)
                continue
            keep = [p for p in it['guests'] if not self_on_air(p, st)]
            if not keep:
                reason_counts['본인 방송 동시 시점'] += 1
                removed.append((it, '본인 방송 동시 시점'))
                continue
            if keep != it['guests']:
                it['guests'] = keep
                trimmed += 1
            kept_existing.append(it)
        if removed:
            print(f'\n--prune: 제거 {len(removed)}건 (' +
                  ', '.join(f'{k} {v}' for k, v in reason_counts.most_common()) + ')')
            for it, why in removed:
                print(f"  − [{why}] {it['date']} {it.get('time') or '     '} "
                      f"[{','.join(it['guests'])}] {it.get('chName', '')} | {it['title'][:70]}")
        existing_items = kept_existing
        existing_by_id = {it['id']: it for it in existing_items if it.get('id')}

    if args.verbose or added or unit_added:
        shown = list(added) + [it for its in unit_added.values() for it in its]
        ordered = sorted(shown, key=lambda x: (x['date'], x['time']), reverse=True)
        show = ordered if len(ordered) <= 150 else ordered[:120]
        print(f'\n── 새로 추가되는 항목 {"전체" if show is ordered else f"최신 120건 / 전체 {len(ordered)}건"} ──')
        for it in show:
            print(f"  {it['date']} {it['time']}  [{it['ch']}] [{','.join(it['guests'])}]  {it['chName']} | {it['title'][:80]}")
        if show is not ordered:
            print(f"  … 외 {len(ordered) - len(show)}건 (오래된 순)")

    if args.dry_run:
        if args.backfill:
            # 긴 백필을 두 번 조회하지 않도록, 확인용 실행에서도 API 응답 캐시만은 저장한다
            save_json(CACHE, {vid: details[vid] for vid in candidates if details.get(vid)}, compact=True)
        print('\n--dry-run: 데이터는 쓰지 않았습니다.')
        return 0

    if (not added and not merged and not removed and not trimmed and not unit_added
            and not reg_touched and not ph_removed and not refreshed
            and not collab_pruned and not collab_trimmed):
        print('변경 없음.')
        missing_idx = [p for p in PERSONAL_IDS if not (DATA / 'guests' / (p + '.json')).exists()]
        if args.rebuild or missing_idx:
            rebuild_indexes(channels, existing_items)
        # 그래도 캐시는 최신 후보로 정리해 둔다
        new_cache = {vid: details[vid] for vid in candidates if details.get(vid)}
        save_json(CACHE, new_cache, compact=True)
        return 0

    # ── 4-5) 등록 채널 파일 쓰기 (guests 만 더한 항목) ─────────────────
    for host in reg_touched:
        if save_guarded(DATA / 'channels' / (host + '.json'), host_docs[host], channel_id=host,
                        write=lambda p, o: save_json(p, o, compact=True)):
            print(f"  · {host} 달력에 게스트 출연 {len(reg_touched[host])}건 연결")

    # ── 5) collab.json 쓰기 (기존 항목 보존, 새 항목만 더함) ──────────
    items = existing_items + added
    items = sort_items(items)
    if not save_guarded(collab_path, {'id': OFFICIAL_CATEGORY, 'items': items},
                        channel_id=OFFICIAL_CATEGORY, write=lambda p, o: save_json(p, o, compact=True)):
        # 가드가 막았으면 디스크에 있는 기존 내용을 기준으로 인덱스를 다시 만든다
        items = load_items(collab_path) or []

    # ── 5-1) 유닛 달력 쓰기 (공식 채널의 유닛 특방·데뷔·티저 영상) ──────
    for cid, its in unit_added.items():
        cur = list(unit_docs.get(cid) or [])
        have = {it['id'] for it in cur if it.get('id')}
        new = [it for it in its if it['id'] not in have]
        if not new:
            continue
        if not save_guarded(DATA / 'channels' / (cid + '.json'),
                            {'id': cid, 'items': sort_items(cur + new)}, channel_id=cid,
                            write=lambda p, o: save_json(p, o, compact=True)):
            continue
        print(f"  · 유닛 달력 {cid} 에 {len(new)}건 추가")

    # ── 6) guests 인덱스 · manifest 재계산 ─────────────────────────────
    rebuild_indexes(channels, items)
    save_json(CACHE, {vid: details[vid] for vid in candidates if details.get(vid)}, compact=True)

    if fetch_errors:
        print(f'! collabs 조회 실패: {fetch_errors}', file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())
