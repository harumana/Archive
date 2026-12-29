#!/usr/bin/env python3
"""유튜브 RSS로 새 영상을 data/ 에 추가한다 (크레딧 0원, GitHub Actions에서 매일 실행).

- data/channels.json 의 모든 채널 ytChannelId 를 읽는다 (채널을 추가하면 자동 포함).
  · 니지산지 공식 채널(UCX7YkU9nEeaoZbkVLVajcMg)은 '최애 키워드'에 걸린 영상만 data/channels/collab.json 에 넣는다.
- 날짜는 KST(+09:00) 기준. RSS의 published 시각은 편성 시각과 어긋나는 경우가 많아(방송 종료 후 공개 등)
  pub 에 원본 시각만 남기고, 표시용 time 은 watch 페이지의 방송 시작 시각(예정 대기소의
  scheduledStartTime · 끝난 생방의 liveBroadcastDetails.startTimestamp)으로 채운다.
  생방이 아닌 쇼츠·커버·클립은 시작 시각이 없으므로 time 을 빈칸으로 둔다(pub 의 시각을 쓰지 않는다).
  duration 은 RSS 에 없어 watch 페이지의 lengthSeconds 로 채우고, 비어 있으면
  /shorts/{id}(200 이면 쇼츠)로 판별해 채운다.
  쇼츠로 판별된 항목에는 `"isShort": True` 를 남긴다(일반 영상·생방에는 키를 넣지 않는다).
- 멤버십 전용 재생목록(UUMO<채널ID>)과 공식 유형 재생목록(UUSH 쇼츠 · UULV 라이브 아카이브 · UULF 일반 영상)을
  같이 읽는다. UUMO 에서 온 항목에는 `"mengen": True`, UUSH/UULV/UULF 로 분류된 항목에는
  `"ytType": "short" | "live" | "video"` 를 남긴다(없는 재생목록·실패는 건너뛰고, 유형은 필요할 때만 읽는다).
- 빈 예약 라이브 대기실 — 제목이 '…のライブ配信' 으로 끝나고 duration 이 비어 있으며 쇼츠가 아닌 항목 —
  은 watch 페이지(ytInitialPlayerResponse)로 실제 상태를 확인해 판정한다.
  · LIVE_STREAM_OFFLINE 이고 예정 시각(scheduledStartTime)·시작 시각(startTimestamp)이 없으며 길이 0 이면
    실제 예정 시각이 없는 방치·임시 빈 대기실이라 당일이라도 넣지 않고, 저장된 것도 뺀다.
  · scheduledStartTime 이 있는 정상 예정 대기실은 남긴다(schedules.json 이 그 영상을 유효한 일정으로
    가리키면 일정 시각까지 유지). 예정 시각 + 3시간이 지나도 LIVE_STREAM_OFFLINE·길이 0 이면 정리한다.
  · 확인 실패(네트워크 오류·HTTP 503 등)면 보수적으로 기존 2일 유예(EMPTY_WAITING_ROOM_GRACE_DAYS)만 적용한다.
- 새 영상이 있으면 data/manifest.json 의 updated 를 갱신하고, 게스트 인덱스(data/guests/*.json)와
  채널별 건수도 다시 계산한다.

사용법
  python3 scripts/fetch_rss.py [--dry-run] [--channel mana] [--verbose]
"""
import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

from collector_guard import load_items, save_guarded

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'

RSS_URL = 'https://www.youtube.com/feeds/videos.xml?channel_id={}'
PLAYLIST_RSS_URL = 'https://www.youtube.com/feeds/videos.xml?playlist_id={}'
# YouTube 숨은 재생목록 — 채널 ID 앞 'UC' 자리를 바꿔 쓴다. 각각 최신 15건을 돌려준다.
#   UUMO = 멤버십 전용 전체, UUSH = 쇼츠만, UULV = 라이브 아카이브만, UULF = 일반 영상만(비쇼츠·비라이브)
MEMBERS_PLAYLIST_PREFIX = 'UUMO'
TYPE_PLAYLISTS = (('UUSH', 'short'), ('UULV', 'live'), ('UULF', 'video'))
SHORTS_URL = 'https://www.youtube.com/shorts/{}'
LENGTH_RE = re.compile(r'"lengthSeconds"\s*:\s*"?(\d+)"?')
OFFICIAL_CHANNEL = 'UCX7YkU9nEeaoZbkVLVajcMg'
OFFICIAL_CATEGORY = 'collab'

# 아카이브에 넣지 않는 영상 id — 방송이 아니라 상품 PV 등.
# NoLjyoSx780: 「ChroNoiR 6th Anniversary」グッズ告知PV (2024-07-08) — 굿즈 PV 라 제외(v2.3.10).
EXCLUDED_VIDEO_IDS = {'NoLjyoSx780'}

# 시작된 적 없는 빈 예약 라이브 대기실: 유튜브가 생방 예약 시 기본 제목 '…のライブ配信' 으로 만드는
# 자리표시자. 방송이 실제로 시작돼 다시보기가 남으면 duration 이 채워지고, 시작 시각이 예정 시각보다
# 미래면 date 가 미래다. 두 조건을 모두 벗어나 게시일(예정일) 기준 이 기간이 지나도 비어 있으면 정리한다.
EMPTY_WAITING_ROOM_SUFFIX = 'のライブ配信'
EMPTY_WAITING_ROOM_GRACE_DAYS = 2
# 예정 시각(scheduledStartTime)이 있는 예약 대기실이 이만큼 지나도 LIVE_STREAM_OFFLINE·길이 0 이면
# 버려진 예약으로 본다 — scripts/fetch_holodex.py 의 '지난 대기실'(upcoming 인데 시작 3시간 지남)과 같은 기준.
WAITING_ROOM_OFFLINE_GRACE_HOURS = 3
LIVE_STREAM_OFFLINE = 'LIVE_STREAM_OFFLINE'

# 개인 라이버 목록은 data/channels.json 에서 동적으로 읽는다 (personal_channel_ids).
# 니지산지 공식 채널 키워드 표는 라이버별 수기 목록이라 그대로 둔다.

# 니지산지 공식 채널에서 '최애' 관련 영상만 골라내는 키워드 (한글·일본어·영문 표기)
OSHI_KEYWORDS = {
    'mana': ['緋八マナ', 'ヒバチマナ', '히바치 마나'],
    'haru': ['甲斐田晴', '甲斐田', 'カイダハル', '카이다 하루'],
    'taiga': ['神永タイガ', '神永', 'カミナガタイガ', '카미나가 타이가'],
    'sunny': ['Sonny Brisko', 'サニー・ブリスコ', 'サニー', '써니 브리스코'],
    # '叶' 단독은 오탐이 많아 이름 뒤 조사·괄호가 붙은 형태만 본다
    'kanae': ['叶と', '叶が', '叶の', '叶を', '叶に', '【叶', '叶・', '叶（', 'カナエ', '카나에'],
    'kanato': ['風楽奏斗', '風楽', '奏斗', '카나토', '후우라 카나토'],
    'seraph': ['セラフ・ダズルガーデン', 'セラフ', 'ダズルガーデン', '세라프'],
    'facs': ['FAC2RS', 'ファクターズ', '팍투르즈'],
    'isumi': ['城瀬いすみ', 'いすみ', '시로세 이스미'],
    'ryuichiro': ['山田龍一郎', '山田龍', '龍一郎', '야마다 류이치로'],
    'reo': ['皇れお', '皇レオ', '스메라기 레오'],
    'yuno': ['篠宮ゆの', '篠宮', '시노미야 유노'],
    'kuzuha': ['葛葉', '쿠즈하'],
    'sakakiness': ['榊ネス', '사카키 네스'],
}

# 유닛 이름 → 소속 라이버 (channels.json 의 unit 표기에서 만들고, 가타카나 별칭만 여기서 보탠다)
UNIT_TITLE_ALIASES = {
    'RhyZyGy': ['リジジー'],
    'Oriens': ['オリエンス'],
    'Speciale': ['スペシャレ'],
    'ChroNoiR': ['クロノワール', 'クロノワ'],
    'VOLTACTION': ['ボルタクション'],
    'ROF-MAO': ['ロフマオ'],
    'Noctyx': ['ノクティクス'],
}

ATOM = '{http://www.w3.org/2005/Atom}'
YT = '{http://www.youtube.com/xml/schemas/2015}'


def now_kst():
    return datetime.now(KST).replace(microsecond=0)


def load_json(path):
    if not path.exists():
        return None
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def save_json(path, obj, compact=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        if compact:
            json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
        else:
            json.dump(obj, f, ensure_ascii=False, indent=1)


def fetch_feed(channel_id, timeout=25):
    req = urllib.request.Request(
        RSS_URL.format(channel_id),
        headers={
            'User-Agent': 'Mozilla/5.0 (compatible; archive-rss/1.0)',
            'Accept': 'application/atom+xml,application/xml,text/xml',
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return res.read()


def fetch_playlist_feed(playlist_id, timeout=25):
    req = urllib.request.Request(
        PLAYLIST_RSS_URL.format(playlist_id),
        headers={
            'User-Agent': 'Mozilla/5.0 (compatible; archive-rss/1.0)',
            'Accept': 'application/atom+xml,application/xml,text/xml',
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return res.read()


def fetch_yt_types(yt_channel_id):
    """UUSH·UULV·UULF 재생목록 RSS 로 videoId → 공식 유형('short'|'live'|'video') 표를 만든다.
    없는 재생목록·실패(404·503·오류)는 건너뛴다 — 못 붙인 항목은 앱의 기존 추정으로 남는다."""
    out = {}
    if not str(yt_channel_id or '').startswith('UC'):
        return out
    suffix = yt_channel_id[2:]
    for prefix, kind in TYPE_PLAYLISTS:
        try:
            xml_bytes = fetch_playlist_feed(prefix + suffix)
            entries = parse_entries(xml_bytes)
        except (urllib.error.URLError, urllib.error.HTTPError, ET.ParseError, TimeoutError, OSError):
            continue
        for ent in entries:
            out.setdefault(ent['id'], kind)
    return out


def parse_entries(xml_bytes):
    out = []
    root = ET.fromstring(xml_bytes)
    for entry in root.findall(ATOM + 'entry'):
        vid = entry.findtext(YT + 'videoId') or ''
        title = entry.findtext(ATOM + 'title') or ''
        published = entry.findtext(ATOM + 'published') or ''
        if not vid or not published:
            continue
        try:
            dt = datetime.fromisoformat(published.replace('Z', '+00:00')).astimezone(KST)
        except ValueError:
            continue
        out.append({'id': vid, 'title': title, 'dt': dt})
    return out


def unit_keyword_map(channels):
    """channels.json 의 unit 표기로 '유닛 이름(가타카나 별칭 포함) → 소속 개인 라이버 pid' 표를 만든다."""
    personal = set(personal_channel_ids(channels))
    members = {}
    for c in channels:
        cid = c.get('id')
        if cid not in personal:
            continue
        for token in re.split(r'[·・|,]', str(c.get('unit') or '')):
            token = token.strip()
            if token:
                members.setdefault(token, set()).add(cid)
    out = {}
    for unit, pids in members.items():
        for word in [unit] + UNIT_TITLE_ALIASES.get(unit, []):
            out.setdefault(word.lower(), set()).update(pids)
    return out


def detect_guests(title, unit_map=None):
    low = title.lower()
    hits = []
    for pid, words in OSHI_KEYWORDS.items():
        for w in words:
            if w.lower() in low:
                hits.append(pid)
                break
    for word, pids in (unit_map or {}).items():
        if word and word in low:
            for p in sorted(pids):
                if p not in hits:
                    hits.append(p)
    return hits


def iso_date(dt):
    return dt.strftime('%Y-%m-%d')


def iso_time(dt):
    return dt.strftime('%H:%M')


def fmt_duration(sec):
    """초 → 대시보드 데이터와 같은 표기 (m:ss / h:mm:ss)."""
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


def _fetch_page(url, timeout=8):
    req = urllib.request.Request(
        url,
        headers={'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'ja,en;q=0.9'},
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.geturl(), r.read().decode('utf-8', 'replace')


def _kst_of_epoch(sec):
    dt = datetime.fromtimestamp(int(sec), tz=timezone.utc).astimezone(KST)
    return dt.strftime('%Y-%m-%d'), dt.strftime('%H:%M')


def _kst_of_iso(value):
    try:
        dt = datetime.fromisoformat(str(value).strip().replace('Z', '+00:00'))
    except ValueError:
        return '', ''
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    dt = dt.astimezone(KST)
    return dt.strftime('%Y-%m-%d'), dt.strftime('%H:%M')


def parse_watch_meta(html):
    """watch 페이지 HTML 에서 방송 시작 시각(KST)과 영상 길이를 읽는다.

    시작 시각은 ① 예정 대기소의 `"scheduledStartTime":"<유닉스 초>"` ② 끝난 생방의
    `liveBroadcastDetails.startTimestamp`(JSON 이스케이프 `\"…\"` 포함) ③ `<meta itemprop="startDate">`
    · JSON-LD `"startDate"` 순서로 찾는다. `publishDate`·`uploadDate` 는 쓰지 않는다 — 생방
    다시보기는 끝나고 올라온 시각이고, 쇼츠·커버·클립은 방송 자체가 아니어서 방송 시작 시각이 아니다.
    (그런 영상은 time 을 빈칸으로 둔다.)
    """
    src = html or ''
    nd = nt = dur = ''
    m = re.search(r'"scheduledStartTime"\s*:\s*"(\d+)"', src)
    if m:
        nd, nt = _kst_of_epoch(m.group(1))
    if not nt:
        m = re.search(r'startTimestamp\\?"\s*:\s*\\?"([^"\\]+)', src)
        if m:
            nd, nt = _kst_of_iso(m.group(1))
    if not nt:
        m = (re.search(r'"startDate"\s*:\s*\\?"([^"\\]+)', src)
             or re.search(r'itemprop=["\']startDate["\'][^>]*?content=["\']([^"\']+)["\']', src))
        if m:
            nd, nt = _kst_of_iso(m.group(1))
    m3 = LENGTH_RE.search(src)
    if m3 and int(m3.group(1)) > 0:
        dur = fmt_duration(int(m3.group(1)))
    return nd, nt, dur


def _player_response(html):
    """watch 페이지 HTML 에 박혀 있는 ytInitialPlayerResponse JSON 을 꺼낸다 (없으면 None)."""
    src = html or ''
    dec = json.JSONDecoder()
    for m in re.finditer(r'ytInitialPlayerResponse[\'"]?\s*[=:]\s*', src):
        idx = m.end()
        if idx >= len(src) or src[idx] != '{':
            continue
        try:
            obj, _ = dec.raw_decode(src, idx)
        except ValueError:
            continue
        if isinstance(obj, dict):
            return obj
    return None


def _epoch_of_iso(value):
    try:
        dt = datetime.fromisoformat(str(value).strip().replace('Z', '+00:00'))
    except (TypeError, ValueError):
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return int(dt.timestamp())


def parse_watch_room(html):
    """watch 페이지의 ytInitialPlayerResponse 에서 예약 라이브 대기실 상태를 읽는다.

    - status: playabilityStatus.status — 'LIVE_STREAM_OFFLINE'(시작 전·오프라인), 'OK' 등
    - length_seconds: videoDetails.lengthSeconds (아직 시작 전인 대기실은 0)
    - scheduled_start: offlineSlate 의 scheduledStartTime(유닉스 초) — 예정 대기실에만 있다
    - start_timestamp: liveBroadcastDetails.startTimestamp (유닉스 초) — 끝난 생방·예정 방송의 시작 시각
    - is_live_now: liveBroadcastDetails.isLiveNow
    플레이어 응답이 없거나 상태를 못 읽으면 None (확인 실패).
    """
    obj = _player_response(html)
    if not isinstance(obj, dict):
        return None
    ps = obj.get('playabilityStatus') if isinstance(obj.get('playabilityStatus'), dict) else {}
    status = str(ps.get('status') or '')
    if not status:
        return None
    vd = obj.get('videoDetails') if isinstance(obj.get('videoDetails'), dict) else {}
    try:
        length = int(str(vd.get('lengthSeconds')).strip())
    except (TypeError, ValueError):
        length = None
    mf = obj.get('microformat') if isinstance(obj.get('microformat'), dict) else {}
    pm = mf.get('playerMicroformatRenderer') if isinstance(mf.get('playerMicroformatRenderer'), dict) else {}
    lbd = pm.get('liveBroadcastDetails') if isinstance(pm.get('liveBroadcastDetails'), dict) else {}
    start_ts = _epoch_of_iso(lbd.get('startTimestamp')) if lbd.get('startTimestamp') else None
    is_live_now = bool(lbd.get('isLiveNow'))
    ls = ps.get('liveStreamability') if isinstance(ps.get('liveStreamability'), dict) else {}
    lsr = ls.get('liveStreamabilityRenderer') if isinstance(ls.get('liveStreamabilityRenderer'), dict) else {}
    slate = lsr.get('offlineSlate') if isinstance(lsr.get('offlineSlate'), dict) else {}
    osr = slate.get('liveStreamOfflineSlateRenderer') if isinstance(slate.get('liveStreamOfflineSlateRenderer'), dict) else {}
    scheduled = None
    if osr.get('scheduledStartTime') not in (None, ''):
        try:
            scheduled = int(str(osr.get('scheduledStartTime')).strip())
        except ValueError:
            scheduled = None
    return {
        'status': status,
        'length_seconds': length,
        'scheduled_start': scheduled,
        'start_timestamp': start_ts,
        'is_live_now': is_live_now,
    }


def is_waiting_room_candidate(item):
    """빈 예약 라이브 대기실 후보 — 제목이 '…のライブ配信' 으로 끝나고 duration 이 비어 있으며 쇼츠가 아니다."""
    if not isinstance(item, dict):
        return False
    title = str(item.get('title') or '').rstrip()
    if not title.endswith(EMPTY_WAITING_ROOM_SUFFIX):
        return False
    if item.get('duration'):
        return False
    if item.get('isShort'):
        return False
    return True


def is_empty_live_waiting_room(item, now=None):
    """시작된 적 없는 빈 예약 라이브 대기실인지 (확인 실패 때 쓰는 2일 유예 폴백 판정).

    제목이 '…のライブ配信' 으로 끝나고, duration 이 비어 있으며, 쇼츠가 아니고,
    게시일(없으면 pub) 기준 EMPTY_WAITING_ROOM_GRACE_DAYS 일 이상 지났으면 True.
    date 가 미래인 예정 대기소나 날짜를 읽을 수 없는 항목은 False 로 남겨 건드리지 않는다.
    """
    if not is_waiting_room_candidate(item):
        return False
    ref = str(item.get('date') or (item.get('pub') or '')[:10] or '')[:10]
    try:
        ref_dt = datetime.strptime(ref, '%Y-%m-%d').replace(tzinfo=KST)
    except ValueError:
        return False
    now = now or now_kst()
    return ref_dt <= now - timedelta(days=EMPTY_WAITING_ROOM_GRACE_DAYS)


def classify_waiting_room(room, now=None):
    """parse_watch_room 결과를 예약 대기실 상태로 분류한다.

    - 'scheduled': scheduledStartTime(또는 startTimestamp)이 있고 아직 예정 시각 + 3시간 안 — 정상 예정 대기실
    - 'abandoned': LIVE_STREAM_OFFLINE 이나 예정 시각·시작 시각이 없고 길이도 0 — 방치·임시 빈 대기실
    - 'expired': 예정 시각 + 3시간이 지났는데도 LIVE_STREAM_OFFLINE·길이 0 — 버려진 예약
    - 'live': LIVE_STREAM_OFFLINE 이 아님 (생방·다시보기·일반 영상) 또는 길이가 채워짐 — 빈 대기실이 아니다
    - 'unknown': room 이 없거나(확인 실패) 판단 근거가 부족함
    """
    if not isinstance(room, dict):
        return 'unknown'
    status = str(room.get('status') or '')
    if status != LIVE_STREAM_OFFLINE:
        return 'live' if status == 'OK' else 'unknown'
    now_epoch = (now or now_kst()).timestamp()
    length = room.get('length_seconds')
    ref = room.get('scheduled_start') or room.get('start_timestamp')
    if ref is not None:
        try:
            ref = float(ref)
        except (TypeError, ValueError):
            return 'unknown'
        if now_epoch < ref + WAITING_ROOM_OFFLINE_GRACE_HOURS * 3600:
            return 'scheduled'
        if length == 0:
            return 'expired'
        return 'live' if length else 'unknown'
    if length == 0:
        return 'abandoned'
    return 'live' if length else 'unknown'


def schedule_links(schedules):
    """schedules.json 일정들이 링크한 유튜브 영상 id → [일정, …].
    fetch_schedule_videos.schedule_video_id 와 같은 규칙(videoId → videoUrl → url)으로 찾는다."""
    out = {}
    if not isinstance(schedules, list):
        return out
    try:
        from fetch_schedule_videos import schedule_video_id
    except Exception:
        return out
    for sc in schedules:
        vid = schedule_video_id(sc)
        if vid:
            out.setdefault(vid, []).append(sc)
    return out


def schedule_still_open(sc, now=None):
    """일정이 아직 그 예약 시각(+3시간) 안인가 — 연결된 대기실을 정상 예약으로 볼지 판정한다.
    date+time 이 있으면 그 시각 + 3시간까지, 시간이 미정이면 그날 끝 + 3시간까지 유효하다."""
    if not isinstance(sc, dict):
        return False
    try:
        day = datetime.strptime(str(sc.get('date') or '')[:10], '%Y-%m-%d').replace(tzinfo=KST)
    except ValueError:
        return False
    m = re.match(r'^(\d{1,2}):(\d{2})$', str(sc.get('time') or '').strip())
    if m and int(m.group(1)) <= 24 and int(m.group(2)) <= 59:
        start = day + timedelta(hours=int(m.group(1)), minutes=int(m.group(2)))
    else:
        start = day + timedelta(days=1)
    now = now or now_kst()
    return now < start + timedelta(hours=WAITING_ROOM_OFFLINE_GRACE_HOURS)


def waiting_room_verdict(item, room, now=None, linked_schedules=None):
    """빈 대기실 후보(item)를 실제 상태(room)로 판정한다 — 'keep' 또는 'remove'.

    - 정상 예정 대기실(scheduled)·일반 영상(live) → 'keep'
    - 예정 시각 없는 방치 대기실(abandoned)·예정 시각이 지난 버려진 예약(expired) → 'remove'
      · 단 abandoned 여도 schedules.json 이 그 영상을 아직 유효한 일정으로 가리키면 'keep'
    - 확인 실패·판단 불가(unknown) → 보수적으로 기존 2일 유예 폴백(is_empty_live_waiting_room)
    """
    now = now or now_kst()
    kind = classify_waiting_room(room, now)
    if kind in ('scheduled', 'live'):
        return 'keep'
    if kind == 'abandoned':
        for sc in linked_schedules or []:
            if schedule_still_open(sc, now):
                return 'keep'
        return 'remove'
    if kind == 'expired':
        return 'remove'
    return 'remove' if is_empty_live_waiting_room(item, now) else 'keep'


def fetch_shorts_meta(vid, timeout=8):
    """`/shorts/{vid}` 가 200 으로 남아 있으면 쇼츠다 — (is_short, duration) 을 돌려준다.
    그 페이지의 lengthSeconds 를 읽고, 길이를 못 읽으면 0:59(앱의 쇼츠 기준 65초 이하)로 채운다.
    일반 영상은 watch 로 303 이라 (False, '')."""
    try:
        url, html = _fetch_page(SHORTS_URL.format(vid), timeout=timeout)
    except Exception:
        return False, ''
    if '/shorts/' not in url:
        return False, ''
    m = LENGTH_RE.search(html or '')
    if m and int(m.group(1)) > 0:
        return True, fmt_duration(int(m.group(1)))
    return True, '0:59'


def fetch_shorts_duration(vid, timeout=8):
    """쇼츠면 그 길이(못 읽으면 0:59), 아니면 빈 값."""
    return fetch_shorts_meta(vid, timeout=timeout)[1]


def fetch_watch_info(vid):
    """watch 페이지에서 예정 방송의 최신 시작 시각(KST)·영상 길이·쇼츠 여부와 대기실 상태를 한 번에 조회한다.
    길이가 비어 있으면 /shorts/{vid} 로 쇼츠인지 확인해 duration 을 채운다.
    반환: (date, time, duration, is_short, room) — room 은 parse_watch_room 결과(확인 실패면 None)."""
    nd = nt = dur = ''
    room = None
    try:
        _, html = _fetch_page(f'https://www.youtube.com/watch?v={vid}')
        nd, nt, dur = parse_watch_meta(html)
        room = parse_watch_room(html)
    except Exception:
        pass
    is_short = False
    if not dur:
        is_short, dur = fetch_shorts_meta(vid)
    return (nd or None), (nt or None), dur, is_short, room


def fetch_watch_meta_ex(vid):
    """watch 페이지에서 예정 방송의 최신 시작 시각(KST)과 영상 길이를, 쇼츠 판별 결과(is_short)와
    함께 조회한다. 길이가 비어 있으면 /shorts/{vid} 로 쇼츠인지 확인해 duration 을 채운다."""
    nd, nt, dur, is_short, _ = fetch_watch_info(vid)
    return nd, nt, dur, is_short


def fetch_watch_meta(vid):
    """watch 페이지에서 예정 방송의 최신 시작 시각(KST)과 영상 길이를 조회한다.
    길이가 비어 있으면 /shorts/{vid} 로 쇼츠인지 확인해 duration 을 채운다."""
    nd, nt, dur, _ = fetch_watch_meta_ex(vid)
    return nd, nt, dur


def sort_items(items):
    return sorted(items, key=lambda it: (it.get('date') or '', it.get('time') or it.get('pub') or '',
                                         it.get('id') or ''), reverse=True)


def _norm_name(s):
    return re.sub(r'[\s·・|,]+', '', str(s or '')).lower()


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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--channel', action='append', default=None,
                    help='이 채널 id만 갱신 (여러 번 지정 가능)')
    ap.add_argument('--verbose', action='store_true')
    args = ap.parse_args()

    meta = load_json(DATA / 'channels.json')
    if not meta:
        print('data/channels.json 이 없습니다. 먼저 scripts/build_data.py 를 실행하세요.', file=sys.stderr)
        return 1
    channels = meta.get('channels', [])
    ch_meta = {c['id']: c for c in channels}
    unit_map = unit_keyword_map(channels)

    # 일정에 걸린 유튜브 영상의 생방 상태·길이 (schedules.json) — 새 RSS 영상이 없어도
    # 여기서 갱신해 둔다. 실패해도 RSS 수집은 그대로 진행한다.
    if not args.channel:
        try:
            from fetch_schedule_videos import update_file as update_schedule_videos
            update_schedule_videos(dry_run=args.dry_run, verbose=args.verbose)
        except Exception as e:
            print(f'일정 영상 상태 갱신 실패: {e}', file=sys.stderr)

    # 채널별 방송 로드
    store = {}
    existing_by_id = {}
    pruned_excluded = []
    for c in channels:
        doc = load_json(DATA / 'channels' / (c['id'] + '.json')) or {}
        items_list = list(doc.get('items') or [])
        if EXCLUDED_VIDEO_IDS:
            kept_list = []
            for it in items_list:
                if it.get('id') in EXCLUDED_VIDEO_IDS:
                    pruned_excluded.append(it)
                else:
                    kept_list.append(it)
            items_list = kept_list
        store[c['id']] = items_list
        for it in items_list:
            if it.get('id'):
                existing_by_id[it['id']] = it
    known_ids = set(existing_by_id.keys())

    # schedules.json 이 링크한 유튜브 영상 — 빈 대기실이어도 일정이 아직 유효하면 정상 예약으로 본다.
    linked_by_vid = schedule_links(load_json(DATA / 'schedules.json'))

    # 같은 영상의 watch 페이지를 한 실행 안에서 두 번 긁지 않도록 한 번 읽은 결과를 재사용한다.
    watch_cache = {}

    def watch_info(vid):
        if vid not in watch_cache:
            watch_cache[vid] = fetch_watch_info(vid)
        return watch_cache[vid]

    # 이미 저장된 빈 예약 라이브 대기실은 여기서 유튜브 실제 상태로 판정해 뺀다. 같은 id 가 피드에
    # 남아 있으면 아래 신규 항목 판정에서 다시 걸러져 들어오지 않는다.
    now = now_kst()
    removed = []
    updated_existing = []
    for cid in list(store):
        kept = []
        for it in store[cid]:
            if not is_waiting_room_candidate(it):
                kept.append(it)
                continue
            nd, nt, dur, is_short, room = watch_info(it.get('id') or '')
            changed = False
            if nd and it.get('date') != nd:
                it['date'] = nd
                changed = True
            if nt and it.get('time') != nt:
                it['time'] = nt
                changed = True
            if dur and not it.get('duration'):
                it['duration'] = dur
                changed = True
            if is_short and it.get('isShort') is not True:
                it['isShort'] = True
                changed = True
            if not is_waiting_room_candidate(it):
                # 길이가 채워졌다 — 이제 평범한 영상·다시보기다
                if changed:
                    updated_existing.append(it)
                kept.append(it)
                continue
            if waiting_room_verdict(it, room, now, linked_by_vid.get(it.get('id') or '')) == 'remove':
                removed.append(it)
                existing_by_id.pop(it.get('id'), None)
                known_ids.discard(it.get('id'))
            else:
                if changed:
                    updated_existing.append(it)
                kept.append(it)
        store[cid] = kept
    # 공개 예정 대기소로 먼저 잡혀 duration 이 빈칸인 항목은 날짜가 지나도 최근 14일 안이면
    # 다음 RSS 실행에서 watch 페이지를 다시 읽어 실제 duration·date·time 을 채운다.
    dur_window_from = (now_kst() - timedelta(days=14)).strftime('%Y-%m-%d')
    # duration 은 이미 있는데 time 만 빈칸으로 남은 항목(생방 다시보기인데 시작 시각을 못 읽었던 등)도
    # 다시 읽는다. 다만 시작 시각이 아예 없는 일반 영상·쇼츠가 대부분이라 pub 이 하루 안인 것만
    # 다시 읽어, 영원히 빈칸인 항목을 매 실행마다 긁지 않는다.
    time_retry_from = (now_kst() - timedelta(days=1)).strftime('%Y-%m-%d')
    # 공식 유형(ytType)이 아직 없는 기본 RSS 항목도 최근 14일 안이면 다시 확인한다 —
    # 오래된 미분류 항목 때문에 매 실행마다 UUSH·UULV·UULF 를 다시 읽지 않게.
    type_window_from = dur_window_from

    targets = []
    for c in channels:
        if args.channel and c['id'] not in args.channel:
            continue
        yt = c.get('ytChannelId')
        if yt:
            targets.append((c['id'], yt))
    if not args.channel:
        targets.append((OFFICIAL_CATEGORY, OFFICIAL_CHANNEL))

    added = []
    skipped_empty = []
    errors = []
    marked_mengen = []
    marked_type = []
    for cid, yt in targets:
        try:
            xml_bytes = fetch_feed(yt)
            feed_entries = parse_entries(xml_bytes)
            entries = list(feed_entries)
        except (urllib.error.URLError, urllib.error.HTTPError, ET.ParseError, TimeoutError) as e:
            errors.append(f'{cid}({yt}): {e}')
            if args.verbose:
                print(f'  ! {cid} 실패: {e}')
            continue

        # 멤버십 전용 재생목록(UUMO...)도 함께 확인 (채널에 따라 기본 피드에서 빠지는 경우 보완).
        # 이 재생목록의 영상은 전부 멤버십 전용이라 `mengen: True` 를 붙인다 — 예전에는 일반 RSS
        # 항목과 똑같이 넣어서 제목에 'メン限' 같은 키워드가 없으면 멘겐으로 잡히지 않았다.
        if cid != OFFICIAL_CATEGORY and yt.startswith('UC'):
            try:
                mo_bytes = fetch_playlist_feed(MEMBERS_PLAYLIST_PREFIX + yt[2:])
                for mo_ent in parse_entries(mo_bytes):
                    mo_ent['mengen'] = True
                    entries.append(mo_ent)
            except (urllib.error.URLError, urllib.error.HTTPError, ET.ParseError, TimeoutError):
                pass

        # 공식 유형(UUSH=쇼츠·UULV=라이브 아카이브·UULF=일반 영상) — 기본 RSS 항목 중 ytType 이 아직
        # 없는 것(새 영상 포함)이 있을 때만 세 재생목록을 읽는다. 백필 뒤에는 새 영상이 올라온 채널만
        # 3요청이 더 들고 평소 실행은 0요청이다.
        type_map = {}
        if cid != OFFICIAL_CATEGORY and yt.startswith('UC'):
            need_types = any(
                ent['id'] not in known_ids
                or (not existing_by_id[ent['id']].get('ytType')
                    and (existing_by_id[ent['id']].get('date') or '') >= type_window_from)
                for ent in feed_entries)
            if need_types:
                type_map = fetch_yt_types(yt)

        n = 0
        for ent in entries:
            if ent['id'] in EXCLUDED_VIDEO_IDS:
                continue
            yt_type = type_map.get(ent['id'], '')
            if ent['id'] in known_ids:
                old = existing_by_id.get(ent['id'])
                wants_type = bool(yt_type) and old.get('ytType') != yt_type
                wants_mengen = ent.get('mengen') is True and old.get('mengen') is not True
                recent = bool(old) and (old.get('date') or '') >= dur_window_from
                wants_duration = recent and not old.get('duration')
                wants_time = (recent and not old.get('time') and not old.get('isShort')
                              and (old.get('pub') or '')[:10] >= time_retry_from)
                if wants_mengen or wants_type or wants_duration or wants_time:
                    changed = False
                    if wants_mengen:
                        old['mengen'] = True
                        marked_mengen.append(old)
                        changed = True
                    if wants_type:
                        old['ytType'] = yt_type
                        marked_type.append(old)
                        changed = True
                    if wants_duration or wants_time:
                        if ent['title'] and old.get('title') != ent['title']:
                            old['title'] = ent['title']
                            changed = True
                        nd, nt, dur, is_short, _room = watch_info(ent['id'])
                        if nd and (old.get('date') != nd or (nt and old.get('time') != nt)):
                            old['date'] = nd
                            if nt:
                                old['time'] = nt
                            changed = True
                        if dur and not old.get('duration'):
                            old['duration'] = dur
                            changed = True
                        if is_short and old.get('isShort') is not True:
                            old['isShort'] = True
                            changed = True
                    if changed:
                        updated_existing.append(old)
                continue
            if cid == OFFICIAL_CATEGORY:
                guests = detect_guests(ent['title'], unit_map)
                if not guests:
                    continue
            else:
                guests = []
            nd, nt, dur, is_short, room = watch_info(ent['id'])
            if yt_type:
                # 공식 유형이 있으면 /shorts/ 추정보다 공식 분류를 따른다
                is_short = (yt_type == 'short')
            item = {
                'id': ent['id'],
                'ch': cid,
                'date': nd or iso_date(ent['dt']),
                'time': nt or '',
                'pub': ent['dt'].isoformat(),
                'title': ent['title'],
                'duration': dur,
                'status': 'raw',
                'src': 'rss',
            }
            if yt_type:
                item['ytType'] = yt_type
            if ent.get('mengen') is True:
                item['mengen'] = True
            if is_short:
                item['isShort'] = True
            if is_waiting_room_candidate(item) and \
                    waiting_room_verdict(item, room, now, linked_by_vid.get(item['id'])) == 'remove':
                skipped_empty.append(item)
                if args.verbose:
                    print(f"  - 빈 대기실 건너뜀: {ent['id']} {ent['title'][:50]}")
                continue
            if guests:
                item['guests'] = guests
            store.setdefault(cid, []).append(item)
            known_ids.add(ent['id'])
            added.append(item)
            n += 1
        if args.verbose:
            print(f'  · {cid}: RSS {len(entries)}건 중 신규 {n}건')

    if not added and not updated_existing and not removed and not pruned_excluded:
        print('새 영상 없음. 변경하지 않습니다.')
        if errors:
            print('실패한 채널: ' + '; '.join(errors), file=sys.stderr)
        return 0 if len(errors) < len(targets) else 1

    # 정렬
    for cid in list(store):
        store[cid] = sort_items(store[cid])

    if pruned_excluded:
        print(f'제외 목록 영상 {len(pruned_excluded)}건 제거')
        for it in pruned_excluded:
            print(f"    {it.get('date')} [{it.get('ch')}] {it.get('title')}")
    if removed:
        print(f'빈 라이브 대기실 {len(removed)}건 제거')
        for it in removed:
            print(f"    {it.get('date')} [{it.get('ch')}] {it.get('title')}")
    if skipped_empty:
        print(f'빈 라이브 대기실 {len(skipped_empty)}건 건너뜀')
    if marked_mengen:
        print(f'멘겐 플래그 {len(marked_mengen)}건 반영')
    if marked_type:
        print(f'공식 유형(ytType) {len(marked_type)}건 반영')

    updated = [it for it in added]
    print(f'신규 {len(updated)}건 추가')
    by_ch = {}
    for it in updated:
        by_ch[it['ch']] = by_ch.get(it['ch'], 0) + 1
    for cid, n in sorted(by_ch.items(), key=lambda kv: -kv[1]):
        label = ch_meta.get(cid, {}).get('name', cid)
        print(f'  {label}({cid}): {n}건')
    for it in sorted(updated, key=lambda x: (x['date'], x.get('pub') or ''), reverse=True)[:20]:
        print(f"    {it['date']} [{it['ch']}] {it['title'][:70]}")

    if args.dry_run:
        print('--dry-run: 파일을 쓰지 않았습니다.')
        return 0

    # 저장 직전 가드 — 스키마 위반이나 급감이면 그 채널 파일은 손대지 않는다
    blocked = []
    stored = {}
    for ch in channels:
        cid = ch['id']
        path = DATA / 'channels' / (cid + '.json')
        doc = {'id': cid, 'items': store.get(cid, [])}
        if save_guarded(path, doc, channel_id=cid, write=lambda p, o: save_json(p, o, compact=True)):
            stored[cid] = doc['items']
        else:
            blocked.append(cid)
            stored[cid] = load_items(path) or []
    if blocked:
        print(f'가드로 저장을 건너뛴 채널 {len(blocked)}개: ' + ', '.join(blocked), file=sys.stderr)

    # 게스트 인덱스 재계산 (가드로 건너뛴 채널은 디스크에 있는 내용 그대로)
    all_items = [it for items in stored.values() for it in items]
    guest_counts = {}
    personal_ids = personal_channel_ids(channels)
    for pid in personal_ids:
        picked = sort_items([it for it in all_items
                             if it.get('ch') != pid
                             and isinstance(it.get('guests'), list) and pid in it['guests']])
        # 수동 게스트 항목의 참여 시작 지점 링크(guestUrls)는 사람마다 다르다
        picked = [{**it, 'url': it['guestUrls'][pid]}
                  if isinstance(it.get('guestUrls'), dict) and it['guestUrls'].get(pid) else it
                  for it in picked]
        save_json(DATA / 'guests' / (pid + '.json'), {'id': pid, 'items': picked}, compact=True)
        guest_counts[pid] = len(picked)

    manifest = {
        'updated': now.isoformat(),
        'generated': now.isoformat(),
        'total': len(all_items),
        'channels': {c['id']: {'name': c['name'], 'count': len(stored.get(c['id'], []))} for c in channels},
        'guests': guest_counts,
    }
    save_json(DATA / 'manifest.json', manifest)
    meta['updated'] = now.isoformat()
    save_json(DATA / 'channels.json', meta)

    print(f"manifest updated: {manifest['updated']}  total: {manifest['total']}")
    if errors:
        print('실패한 채널: ' + '; '.join(errors), file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())
