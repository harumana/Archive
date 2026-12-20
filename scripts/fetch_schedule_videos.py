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

WORKER = 'https://archive-yt-proxy.hrmnt8687.workers.dev'
HOLODEX = 'https://holodex.net/api/v2'
VIDEO_ID_RE = re.compile(r'^[A-Za-z0-9_-]{11}$')
YT_URL_RE = re.compile(r'^https?://(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be)/', re.I)
DATE_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
TIME_RE = re.compile(r'^(\d{1,2}):(\d{2})$')
LENGTH_RE = re.compile(r'"lengthSeconds"\s*:\s*"?(\d+)"?')

SLOT_SLACK_MS = 6 * 3600 * 1000
WORKER_BATCH = 50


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
    ids = fetchable_video_ids(schedules, now_ms)
    if not ids:
        print('일정에 걸린 유튜브 영상이 없습니다.')
        return 0

    statuses = collect_video_status(ids, verbose=verbose)
    changed = update_schedules(schedules, statuses, now_ms=now_ms, verbose=verbose)
    if not changed:
        print('일정 영상 상태 변경 없음.')
        return 0
    if dry_run:
        print('--dry-run: 파일을 쓰지 않았습니다.')
        return 0
    with open(SCHEDULES, 'w', encoding='utf-8') as f:
        json.dump(schedules, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(f'일정 영상 상태 갱신: 영상 {len(statuses)}/{len(ids)}건 조회')
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--verbose', action='store_true')
    args = ap.parse_args()
    return update_file(dry_run=args.dry_run, verbose=args.verbose)


if __name__ == '__main__':
    sys.exit(main())
