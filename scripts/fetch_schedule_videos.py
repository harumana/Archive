#!/usr/bin/env python3
"""일정(schedules.json)에 걸린 유튜브 영상의 생방 상태·길이를 채운다.

방송 탭 상단 LIVE 줄은 일정에 유튜브 링크가 걸린 외부 채널 생방·녹화 공개도
보여 준다. 그 판정에 쓰는 값을 여기서 미리 받아 둔다.

- 대상: data/schedules.json 중 날짜가 오늘(어제 자정 넘김 포함) 이후이고
  유튜브 영상 ID(11자)를 가진 항목 — `videoId` 또는 유튜브 `url`/`videoUrl`.
- 값: `isLive`(지금 실제 생방/프리미어인지) · `durationSec`(영상 길이, 초).
  생방 중에는 YouTube가 길이를 `P0D`(0)로 주므로, 이미 적힌 durationSec는
  지우지 않고 0보다 큰 실제 길이가 오면 그 값으로 바꾼다.
- 슬롯 대조: 일정에 유튜브 링크가 다른 날의 참고 영상(예: 내일 방송 예고에
  오늘 아침 방송 링크)을 가리키는 경우가 많아, 영상 시작 시각이 일정 시각
  ±6시간 안(시간 미정이면 같은 날)일 때만 그 일정의 영상으로 본다.

조회 경로: 워커 `/video?ids=…`(YouTube Data API, 1회 1 unit) → 실패하면
Holodex `/videos/{id}`(HOLODEX_API_KEY 가 있을 때) → 그래도 없으면 watch 페이지.

- 지난 일정 정리: 날짜가 지난(date < 오늘 KST) 일정 중 실제 방송이 이미 올라온 항목은
  data/schedules.json 에서 지운다 — 일정에 걸린 제목 키워드가
  실제 제목과 달라 웹앱이 숨기지 못한 예고 카드가 영원히 남지 않게(예: 12/25 마나
  크리스마스 방송이「クリパ」로 올라온 경우). 같은 날 · 같은 채널에 실제 방송이 있고
  시각 ±90분 · 영상 ID · 제목 키워드 중 하나면 채워진 것으로 본다. 시간 미정(미정·밤)
  예고는 지난 날짜면 그날 그 채널 방송이 하나라도 잡혔을 때 실현된 것으로 본다.
  · 시작된 적 없는 빈 예약 라이브 대기실(제목 '…のライブ配信' 끝 + duration 빈칸 + 쇼츠 아님)은
    실제 방송이 아니므로 이 채움 판정에서 빼다.
  · 일정에 걸린 영상이 빈 대기실로 확인됐고(워커/Holodex 상태가 upcoming 인데
    scheduledStartTime·actualStartTime 없음, 길이 0) 일정 시각 + 3시간이 지났으면 그 일정도
    data/schedules.json 에서 지운다(prune_ghost_schedules — 방송이 시작되지 않은 채 남는 예고 방지).

사용법
  python3 scripts/fetch_schedule_videos.py [--dry-run] [--verbose]
"""
import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
SCHEDULES = DATA / 'schedules.json'
CHANNELS_DIR = DATA / 'channels'

WORKER = 'https://archive-yt-proxy.hrmnt8687.workers.dev'
HOLODEX = 'https://holodex.net/api/v2'
VIDEO_ID_RE = re.compile(r'^[A-Za-z0-9_-]{11}$')
YT_URL_RE = re.compile(r'^https?://(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be)/', re.I)
DATE_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
TIME_RE = re.compile(r'^(\d{1,2}):(\d{2})$')
LENGTH_RE = re.compile(r'"lengthSeconds"\s*:\s*"?(\d+)"?')

SLOT_SLACK_MS = 6 * 3600 * 1000
WORKER_BATCH = 50

# 시작된 적 없는 빈 예약 라이브 대기실: 유튜브가 생방 예약을 기본 제목 '…のライブ配信' 으로 만들어
# 두고 방송을 시작하지 않은 자리표시자 (fetch_rss.py EMPTY_WAITING_ROOM_SUFFIX 와 같은 규칙).
EMPTY_WAITING_ROOM_SUFFIX = 'のライブ配信'
# 빈 대기실로 확인된 영상에 걸린 일정은 일정 시각 + 이 시간이 지나면 버려진 예약으로 보고 지운다
# — fetch_rss.py 의 WAITING_ROOM_OFFLINE_GRACE_HOURS, fetch_holodex.py 의 '지난 대기실' 3시간과 같은 기준.
GHOST_SCHEDULE_GRACE_HOURS = 3


def now_kst():
    return datetime.now(KST).replace(microsecond=0)


def kst_date_of(ms):
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).astimezone(KST).strftime('%Y-%m-%d')


def parse_ms(value):
    if value is None or value == '':
        return None
    if isinstance(value, (int, float)):
        return int(value)
    s = str(value).strip()
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace('Z', '+00:00'))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return int(dt.timestamp() * 1000)


def youtube_video_id(raw):
    s = str(raw or '').strip()
    if not s:
        return ''
    if VIDEO_ID_RE.match(s):
        return s
    if not YT_URL_RE.match(s):
        return ''
    try:
        u = urllib.parse.urlparse(s)
    except ValueError:
        return ''
    host = (u.hostname or '').lower()
    if host.startswith('www.'):
        host = host[4:]
    parts = [p for p in (u.path or '').split('/') if p]
    vid = ''
    if host == 'youtu.be':
        vid = parts[0] if parts else ''
    elif parts:
        if parts[0] == 'watch':
            q = urllib.parse.parse_qs(u.query)
            vid = (q.get('v') or [''])[0]
        elif parts[0] in ('live', 'shorts', 'embed', 'v'):
            vid = parts[1] if len(parts) > 1 else ''
    vid = re.sub(r'[^A-Za-z0-9_-]', '', vid)
    return vid if VIDEO_ID_RE.match(vid) else ''


def schedule_video_id(sc):
    if not isinstance(sc, dict):
        return ''
    direct = str(sc.get('videoId') or '').strip()
    if VIDEO_ID_RE.match(direct):
        return direct
    vid = youtube_video_id(sc.get('videoUrl'))
    if vid:
        return vid
    return youtube_video_id(sc.get('url'))


def schedule_start_ms(sc):
    date = str(sc.get('date') or '')
    if not DATE_RE.match(date):
        return None
    m = TIME_RE.match(str(sc.get('time') or '').strip())
    if not m:
        return None
    h, mi = int(m.group(1)), int(m.group(2))
    if h > 24 or mi > 59:
        return None
    y, mo, d = (int(x) for x in date.split('-'))
    try:
        dt = datetime(y, mo, d, tzinfo=KST) + timedelta(hours=h, minutes=mi)
    except ValueError:
        return None
    return int(dt.timestamp() * 1000)


def matches_slot(sc, video_start_ms):
    """링크된 영상의 시작이 이 일정 슬롯의 것인가 (다른 날 참고 영상 거르기)."""
    if video_start_ms is None:
        return True
    date = str(sc.get('date') or '')
    if not DATE_RE.match(date):
        return False
    s = schedule_start_ms(sc)
    if s is not None:
        return abs(video_start_ms - s) <= SLOT_SLACK_MS
    return kst_date_of(video_start_ms) == date


def _get_json(url, headers=None, timeout=25):
    req = urllib.request.Request(url, headers=headers or {'Accept': 'application/json',
                                                          'User-Agent': 'Mozilla/5.0 (compatible; archive-schedule/1.0)'})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.load(res)


def fetch_worker_videos(ids, timeout=25):
    """워커 /video?ids=… → {id: {status, start, durationSec, ...}}"""
    out = {}
    ids = [i for i in ids if VIDEO_ID_RE.match(i)]
    for i in range(0, len(ids), WORKER_BATCH):
        batch = ids[i:i + WORKER_BATCH]
        url = f'{WORKER}/video?ids=' + urllib.parse.quote(','.join(batch), safe=',')
        data = _get_json(url, timeout=timeout)
        if not isinstance(data, dict) or not data.get('ok'):
            raise ValueError('worker /video 응답 오류')
        for v in data.get('videos') or []:
            if isinstance(v, dict) and v.get('id'):
                out[v['id']] = v
    return out


def fetch_holodex_videos(ids, timeout=20):
    """Holodex /videos/{id} 폴백 — 키가 있을 때만. 응답이 없으면 빈 dict."""
    key = os.environ.get('HOLODEX_API_KEY')
    if not key:
        return {}
    out = {}
    for vid in ids:
        try:
            d = _get_json(f'{HOLODEX}/videos/{urllib.parse.quote(vid)}',
                          headers={'X-APIKEY': key, 'Accept': 'application/json'}, timeout=timeout)
        except Exception:
            continue
        if not isinstance(d, dict):
            continue
        status = str(d.get('status') or '')
        if status == 'live':
            hx_status = 'live'
        elif status == 'upcoming':
            hx_status = 'upcoming'
        else:
            hx_status = 'past'
        out[vid] = {
            'id': vid,
            'title': d.get('title') or '',
            'status': hx_status,
            'liveStatus': 'live' if hx_status == 'live' else ('upcoming' if hx_status == 'upcoming' else 'none'),
            'start': d.get('start_actual') or d.get('start_scheduled') or '',
            'actualStartTime': d.get('start_actual') or '',
            'scheduledStartTime': d.get('start_scheduled') or '',
            'durationSec': int(d.get('duration') or 0),
        }
    return out


def fetch_watch_videos(ids, timeout=10):
    """watch 페이지 HTML 폴백 — 예정 시작 시각과 lengthSeconds 만 읽는다."""
    out = {}
    for vid in ids:
        try:
            req = urllib.request.Request(f'https://www.youtube.com/watch?v={vid}',
                                         headers={'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'ja,en;q=0.9'})
            with urllib.request.urlopen(req, timeout=timeout) as res:
                html = res.read().decode('utf-8', 'replace')
        except Exception:
            continue
        start = ''
        m = re.search(r'"scheduledStartTime"\s*:\s*"?(\d+)"?', html)
        if m:
            start = datetime.fromtimestamp(int(m.group(1)), tz=timezone.utc).astimezone(timezone.utc).isoformat()
        m2 = re.search(r'"startTimestamp"\s*:\s*"([^"]+)"', html)
        if not start and m2:
            start = m2.group(1)
        m3 = LENGTH_RE.search(html)
        dur = int(m3.group(1)) if m3 and int(m3.group(1)) > 0 else 0
        if start or dur:
            out[vid] = {'id': vid, 'status': 'past' if dur else '', 'start': start, 'durationSec': dur}
    return out


def collect_video_status(ids, verbose=False):
    """영상 상태 모으기 — 워커 → Holodex → watch 페이지 순서."""
    ids = list(dict.fromkeys(i for i in ids if VIDEO_ID_RE.match(i)))
    if not ids:
        return {}
    got = {}
    try:
        got.update(fetch_worker_videos(ids))
    except Exception as e:
        if verbose:
            print(f'  ! 워커 /video 실패: {e}')
    missing = [i for i in ids if i not in got]
    if missing:
        got.update(fetch_holodex_videos(missing))
        missing = [i for i in ids if i not in got]
    if missing:
        got.update(fetch_watch_videos(missing))
    return got


def update_schedules(schedules, statuses, now_ms=None, verbose=False):
    """schedules 목록을 제자리에서 갱신한다. 바뀐 게 있으면 True."""
    if not isinstance(schedules, list):
        return False
    now_ms = int(now_ms if now_ms is not None else datetime.now(timezone.utc).timestamp() * 1000)
    today = kst_date_of(now_ms)
    yesterday = kst_date_of(now_ms - 24 * 3600 * 1000)
    changed = False
    for sc in schedules:
        if not isinstance(sc, dict):
            continue
        vid = schedule_video_id(sc)
        if not vid:
            continue
        date = str(sc.get('date') or '')
        if DATE_RE.match(date) and date < yesterday:
            if sc.get('isLive'):
                sc['isLive'] = False
                changed = True
            continue
        st = statuses.get(vid)
        if not st:
            continue
        start_ms = parse_ms(st.get('start') or st.get('actualStartTime') or st.get('scheduledStartTime'))
        if start_ms is not None:
            if not matches_slot(sc, start_ms):
                if sc.get('isLive'):
                    sc['isLive'] = False
                    changed = True
                continue
        else:
            # 시작 시각을 모르면 실제 생방이고 날짜가 오늘/어제일 때만 쓴다.
            if st.get('status') != 'live' or date not in (today, yesterday):
                continue
        is_live = st.get('status') == 'live'
        if sc.get('isLive') is not is_live:
            sc['isLive'] = is_live
            changed = True
        dur = int(st.get('durationSec') or 0)
        if dur > 0 and sc.get('durationSec') != dur:
            sc['durationSec'] = dur
            changed = True
        if verbose:
            print(f"  · {sc.get('id')}: live={is_live} durationSec={sc.get('durationSec') or 0} ({vid})")
    return changed


def fetchable_video_ids(schedules, now_ms=None):
    """상태를 조회할 영상 id — 날짜가 오늘·어제(자정 넘김 포함) 이상인 일정.

    어제 날짜는 생방이 자정을 넘겨 끝났을 때 isLive 를 내리는 데 쓴다.
    """
    now_ms = int(now_ms if now_ms is not None else datetime.now(timezone.utc).timestamp() * 1000)
    yesterday = kst_date_of(now_ms - 24 * 3600 * 1000)
    ids = []
    for sc in schedules or []:
        if not isinstance(sc, dict):
            continue
        date = str(sc.get('date') or '')
        if not DATE_RE.match(date) or date < yesterday:
            continue
        vid = schedule_video_id(sc)
        if vid:
            ids.append(vid)
    return list(dict.fromkeys(ids))


def _hhmm_min(t):
    """'HH:MM' → 자정부터의 분. '미정'·'밤' 같은 글자는 None."""
    m = TIME_RE.match(str(t or '').strip())
    if not m:
        return None
    h, mi = int(m.group(1)), int(m.group(2))
    if h > 24 or mi > 59:
        return None
    return h * 60 + mi


def load_channel_items():
    """data/channels/*.json → {채널 id: [방송 항목, …]}"""
    out = {}
    if not CHANNELS_DIR.exists():
        return out
    for p in sorted(CHANNELS_DIR.glob('*.json')):
        try:
            doc = json.loads(p.read_text(encoding='utf-8'))
        except Exception:
            continue
        items = doc.get('items') if isinstance(doc, dict) else doc
        if isinstance(items, list):
            out[p.stem] = [it for it in items if isinstance(it, dict)]
    return out


def is_empty_waiting_room_item(it):
    """시작된 적 없는 빈 예약 라이브 대기실 항목인가 — 제목 '…のライブ配信' 끝 + duration 빈칸 + 쇼츠 아님."""
    if not isinstance(it, dict):
        return False
    title = str(it.get('title') or '').rstrip()
    if not title.endswith(EMPTY_WAITING_ROOM_SUFFIX):
        return False
    if it.get('duration'):
        return False
    if it.get('isShort'):
        return False
    return True


def is_ghost_waiting_status(st):
    """워커/Holodex 상태가 '시작된 적 없는 빈 예약 라이브 대기실'을 가리키는가.

    liveStatus 가 upcoming 인데 scheduledStartTime·actualStartTime(·start)이 없고 길이가 0 이다.
    워커·Holodex 응답에만 있는 필드라, watch 페이지 폴백 상태(liveStatus 없음)는 False 로 둔다.
    """
    if not isinstance(st, dict):
        return False
    if str(st.get('liveStatus') or '') != 'upcoming':
        return False
    if st.get('scheduledStartTime') or st.get('actualStartTime') or st.get('start'):
        return False
    try:
        return int(st.get('durationSec') or 0) == 0
    except (TypeError, ValueError):
        return False


def schedule_covered_by_real(sc, date_items, past=False):
    """일정이 같은 날 실제 방송 항목으로 이미 채워졌는가.

    웹앱의 `scheduleMatchedByReal`(src/services/library.js)과 같은 규칙 —
    같은 날 · 같은 채널(또는 게스트) · (영상 ID 일치 | 시각 ±90분 | 제목 키워드 일치).
    past=True(지난 날짜)면 '시간 미정' 예고는 그날 그 채널 방송이 하나라도 잡혔을 때 실현된 것으로 본다.
    """
    if not isinstance(sc, dict):
        return False
    date = str(sc.get('date') or '')
    if not DATE_RE.match(date):
        return False
    chs = set()
    for key in ('ch', 'targets'):
        val = sc.get(key)
        if isinstance(val, str) and val:
            chs.add(val)
        elif isinstance(val, list):
            chs.update(x for x in val if isinstance(x, str) and x)
    if not chs:
        return False
    vid = schedule_video_id(sc)
    sc_min = None if sc.get('noTimeMatch') else _hhmm_min(sc.get('time'))
    kws = [str(k).lower() for k in (sc.get('matchKeywords') or []) if str(k).strip()]
    for v in date_items:
        if not isinstance(v, dict) or v.get('isCustom') or v.get('isSchedule'):
            continue
        if is_empty_waiting_room_item(v):
            # 빈 예약 라이브 대기실은 실제 방송이 아니다 — 일정이 채워졌다고 보지 않는다
            continue
        if str(v.get('date') or '') != date:
            continue
        if vid and v.get('id') == vid:
            return True
        guests = v.get('guests') if isinstance(v.get('guests'), list) else []
        if v.get('ch') not in chs and not any(g in chs for g in guests if isinstance(g, str)):
            continue
        v_min = _hhmm_min(v.get('time'))
        if sc_min is not None and v_min is not None and abs(v_min - sc_min) <= 90:
            return True
        if kws:
            title = str(v.get('title') or '').lower()
            if any(k in title for k in kws):
                return True
        if past and sc_min is None and not sc.get('noTimeMatch'):
            return True
    return False


def prune_past_schedules(schedules, channels, today):
    """지난 날짜(date < today KST) 일정 중 실제 방송이 올라와 채워진 항목을 지운다.

    아직 방송이 안 올라온 진짜 과거 미수집 일정과 오늘·미래 일정은 그대로 둔다.
    돌려주는 값: (남길 목록, 지운 목록)
    """
    if not isinstance(schedules, list):
        return schedules, []
    by_date = {}
    for items in (channels or {}).values():
        for v in items or []:
            if isinstance(v, dict):
                d = str(v.get('date') or '')
                if d:
                    by_date.setdefault(d, []).append(v)
    kept, removed = [], []
    for sc in schedules:
        date = str(sc.get('date') or '') if isinstance(sc, dict) else ''
        if DATE_RE.match(date) and date < today and schedule_covered_by_real(sc, by_date.get(date, []), past=True):
            removed.append(sc)
        else:
            kept.append(sc)
    return kept, removed


def _schedule_grace_deadline_ms(sc):
    """일정 예약 시각 + GHOST_SCHEDULE_GRACE_HOURS (ms). 시간 미정이면 그날 끝 + 같은 여유."""
    date = str(sc.get('date') or '') if isinstance(sc, dict) else ''
    if not DATE_RE.match(date):
        return None
    y, mo, d = (int(x) for x in date.split('-'))
    try:
        day = datetime(y, mo, d, tzinfo=KST)
    except ValueError:
        return None
    start = schedule_start_ms(sc)
    if start is None:
        start = int((day + timedelta(days=1)).timestamp() * 1000)
    return start + GHOST_SCHEDULE_GRACE_HOURS * 3600 * 1000


def prune_ghost_schedules(schedules, statuses, now_ms=None):
    """일정에 걸린 영상이 빈 예약 라이브 대기실로 확인됐고 일정 시각(+3시간)이 지났으면 그 일정을 뺀다.

    방송이 시작되지 않은 채 예고 카드만 남지 않게 한다. 상태를 모르는(워커·Holodex 응답이 아닌)
    일정과 아직 시각이 남은 일정은 그대로 둔다. 돌려주는 값: (남길 목록, 지운 목록)
    """
    if not isinstance(schedules, list):
        return schedules, []
    now_ms = int(now_ms if now_ms is not None else datetime.now(timezone.utc).timestamp() * 1000)
    kept, removed = [], []
    for sc in schedules:
        vid = schedule_video_id(sc)
        st = statuses.get(vid) if vid else None
        deadline = _schedule_grace_deadline_ms(sc) if vid else None
        if (isinstance(sc, dict) and is_ghost_waiting_status(st)
                and deadline is not None and now_ms >= deadline):
            removed.append(sc)
        else:
            kept.append(sc)
    return kept, removed


def update_file(dry_run=False, verbose=False):
    """data/schedules.json 의 오늘·미래 일정 영상을 갱신한다. fetch_rss.py 에서도 부른다."""
    if not SCHEDULES.exists():
        print('data/schedules.json 이 없습니다.', file=sys.stderr)
        return 1
    with open(SCHEDULES, encoding='utf-8') as f:
        schedules = json.load(f)
    if not isinstance(schedules, list):
        print('data/schedules.json 형식이 목록이 아닙니다.', file=sys.stderr)
        return 1

    now_ms = int(now_kst().timestamp() * 1000)
    now = now_kst()
    today = now.strftime('%Y-%m-%d')
    ids = fetchable_video_ids(schedules, now_ms)
    statuses = collect_video_status(ids, verbose=verbose) if ids else {}
    changed = update_schedules(schedules, statuses, now_ms=now_ms, verbose=verbose) if ids else False

    # 실제 방송이 올라온 지난 예고는 파일에서 정리한다 — 웹앱에서만 숨기던 예고 카드가
    # 제목 표현이 달라 못 숨겨질 때(12/25 마나 크리스마스 방송) 영원히 남는 것을 막는다.
    kept, removed = prune_past_schedules(schedules, load_channel_items(), today)
    if removed:
        schedules[:] = kept
        changed = True
        if verbose:
            for sc in removed:
                print(f"  - 지난 일정 정리(실제 방송 확인): {sc.get('date')} {sc.get('ch')} {sc.get('title')}")

    # 연결된 영상이 빈 예약 라이브 대기실로 확인됐고 일정 시각(+3시간)이 지난 일정도 정리한다.
    ghost_removed = []
    if statuses:
        kept_ghost, ghost_removed = prune_ghost_schedules(schedules, statuses, now_ms=now_ms)
        if ghost_removed:
            schedules[:] = kept_ghost
            changed = True
            if verbose:
                for sc in ghost_removed:
                    print(f"  - 빈 대기실 일정 정리: {sc.get('date')} {sc.get('ch')} {sc.get('title')}")

    if not changed:
        print('일정 영상 상태 변경 없음.' if ids else '일정에 걸린 유튜브 영상이 없습니다.')
        return 0
    if dry_run:
        print('--dry-run: 파일을 쓰지 않았습니다.')
        return 0
    with open(SCHEDULES, 'w', encoding='utf-8') as f:
        json.dump(schedules, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(f'일정 영상 상태 갱신: 영상 {len(statuses)}/{len(ids)}건 조회, 지난 일정 정리 {len(removed) + len(ghost_removed)}건')
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--verbose', action='store_true')
    args = ap.parse_args()
    return update_file(dry_run=args.dry_run, verbose=args.verbose)


if __name__ == '__main__':
    sys.exit(main())
