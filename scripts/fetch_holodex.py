#!/usr/bin/env python3
"""Holodex collabs API 로 '등록되지 않은 외부 채널'에 출연한 게스트 방송을 모아 data/channels/collab.json 에 병합한다.

── 안전 원칙 (기존 캘린더를 절대 건드리지 않는다) ─────────────────────────
1. 기존 채널 파일(data/channels/*.json)은 '읽기'만 한다. 쓰기는 collab.json 하나뿐이다.
2. channels.json 에 등록된 채널(개인·유닛 17개)과 니지산지 공식 채널의 영상은
   fetch_rss.py 가 이미 다루므로 절대 넣지 않는다. → 외부(미등록) 채널만 대상.
3. 다음은 넣지 않는다.
   · type != 'stream' (클립·placeholder 등)
   · status 'missing'/'placeholder', 또는 시작 시각이 없거나 이미 지난 'upcoming' (유령 대기실)
   · 2026년 이전, 지난 60일보다 오래된 과거, 45일보다 먼 미래
   · 쇼츠(#shorts, 65초 이하 영상)
   · 참가자 10명 이상 대규모 합방(단순 태그 걸린 단체 방송)
   · 같은 합방(같은 날·같은 참가자·45분 이내)의 다른 시점(POV)들 → 대표 1건만
4. 그 라이버가 같은 시각(±2시간)에 자기 채널 방송을 이미 켜고 있으면, 그 합방의 외부 시점은
   넣지 않는다 (마나가 직접 켠 파스모포비아에 다른 사람 시점 4개가 겹쳐 들어오는 것 방지).
   여러 명이 걸린 항목이면 자기 방송을 켠 사람만 guests 에서 빼고 남은 사람으로 넣는다.
5. 이미 collab.json 에 있는 항목의 koTitle·summary·bullets·quotes·status 등은 절대 덮지 않고,
   같은 영상일 때 guests 만 병합한다. 손으로 채운 값은 그대로 남는다.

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

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
CACHE = DATA / 'holodex_cache.json'

API = 'https://holodex.net/api/v2'
OFFICIAL_CHANNEL = 'UCX7YkU9nEeaoZbkVLVajcMg'   # 니지산지 공식 (fetch_rss.py 담당)
OFFICIAL_CATEGORY = 'collab'

PERSONAL_IDS = []   # data/channels.json 에서 동적으로 채운다 (personal_channel_ids)
INCOMPLETE = []     # --backfill 중 페이지 조회가 실패해 잘린 (ytChannelId, offset)

PAST_DAYS = 60          # 지난 60일까지만 (평상시)
FUTURE_DAYS = 45        # 예정 방송은 45일 앞까지만
MIN_YEAR = 2026         # 2026년 이전은 무조건 제외 (평상시)
BACKFILL_MIN_YEAR = 2018        # --backfill: 니지산지 데뷔(2018)부터
BACKFILL_MAX_PER_CHANNEL = 20000  # --backfill: 채널당 collabs 안전 상한 (실제로는 빈 페이지에서 끝난다)
BACKFILL_PAGE = 1000             # --backfill: 페이지 크기 (API가 1000까지 받는다)
MAX_PARTICIPANTS = 10   # 이 수 이상이면 대규모 합방으로 보고 제외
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


def is_clip_title(title):
    """잘라낸 클립·모음 영상인가 (길이와 상관없이 방송이 아님)."""
    low = str(title or '').lower()
    return any(w in low for w in ('切り抜き', '切り抜', 'clips', '#clip'))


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


def personal_channel_ids(channels):
    """channels.json 에서 '개인 라이버' 채널을 동적으로 고른다.

    - collab(공식·타 채널 합방)과 ytChannelId 없는 채널은 뺀다.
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
    ap.add_argument('--prune', action='store_true', help='이미 있는 Holodex 항목 중 본인 방송과 겹치는 시점을 제거')
    ap.add_argument('--backfill', action='store_true',
                    help='과거 전체 기간 백필 — collabs 페이지네이션(끝까지) + 2018년부터')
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

    collab_path = DATA / 'channels' / (OFFICIAL_CATEGORY + '.json')
    collab_doc = load_json(collab_path) or {'id': OFFICIAL_CATEGORY, 'items': []}
    existing_items = list(collab_doc.get('items') or [])
    existing_by_id = {it['id']: it for it in existing_items if it.get('id')}
    print(f'collab.json 현재 {len(existing_items)}건')

    now = now_kst()
    past_cut = (now - timedelta(days=past_days)) if past_days else None
    future_cut = now + timedelta(days=FUTURE_DAYS)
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

    def self_on_air(pid, start):
        """그 시각(±2시간, 또는 시각 없는 같은 날짜)에 본인 채널 방송이 있었나.

        로컬 data/channels/{pid}.json 의 날짜가 틀리거나 비어 있어도 놓치지 않도록
        Holodex 본인 채널 최근 방송(/channels/{yt}/videos)의 실제 시작 시각도 함께 본다.
        """
        if start.strftime('%Y-%m-%d') in self_dates.get(pid, set()):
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
    fetch_errors = []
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
            ch = v.get('channel') or {}
            vid = v['id']
            if ch.get('id') in registered or ch.get('id') == OFFICIAL_CHANNEL:
                continue                       # 등록 채널·공식 채널은 fetch_rss.py 담당
            slot = candidates.get(vid)
            if slot is None:
                candidates[vid] = {'v': v, 'pids': {pid}}
            else:
                slot['pids'].add(pid)
    print(f'외부 채널 후보 영상 {len(candidates)}건 (등록 채널 제외)')

    # ── 2) 영상 상세(참가자 mentions · 시작 시각 · 길이) ──────────────
    cache = {} if args.no_cache else (load_json(CACHE, {}) or {})
    details = {}
    api_calls = 0
    for vid, slot in candidates.items():
        d = cache.get(vid)
        if not isinstance(d, dict) or 'm' not in d:
            d = None
        # 대기실→본방송처럼 상태가 바뀌었을 수 있으니 예정·라이뷔 캐시는 지난 뒤 다시 조회한다
        if d and str(d.get('st') or '').lower() in ('upcoming', 'live'):
            s = parse_dt(d.get('s'))
            if s and s < now - timedelta(hours=1):
                d = None
        if d is None:
            # 1순위: collabs 목록 응답(include=mentions)에 들어 있는 참가자·길이·시각그대로
            v = slot['v']
            m = v.get('mentions')
            if isinstance(m, list):
                details[vid] = {
                    's': v.get('available_at') or v.get('published_at') or '',
                    'm': [x.get('id') for x in m if isinstance(x, dict) and x.get('id')],
                    'd': v.get('duration') or 0,
                    'st': v.get('status') or '',
                    'a': v.get('available_at') or '',
                }
                continue
            api_calls += 1
            if args.backfill and api_calls % 200 == 0:
                print(f'  · 상세 조회 {api_calls}/{len(candidates)} …', flush=True)
            raw = api_get(f'/videos/{vid}')
            if not raw:
                details[vid] = None
                continue
            d = {
                's': raw.get('start_scheduled') or raw.get('start_actual') or raw.get('available_at') or '',
                'm': [m.get('id') for m in (raw.get('mentions') or []) if isinstance(m, dict) and m.get('id')],
                'd': raw.get('duration') or 0,
                'st': raw.get('status') or '',
                'a': raw.get('start_actual') or '',
            }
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
        if v.get('type') != 'stream':
            skip['stream 아님'] += 1
            continue
        status = (d.get('st') or v.get('status') or '').lower()
        if status in ('missing', 'placeholder'):
            skip['유령·빈 방송'] += 1
            continue
        start = parse_dt(d.get('s')) or parse_dt(v.get('available_at')) or parse_dt(v.get('published_at'))
        if not start:
            skip['시작 시각 없음'] += 1
            continue
        bf = bool(slot['pids'] & backfill_pids)      # 신규 채널·백필 대상이 걸린 영상이면 과거 전체 허용
        if start.year < (BACKFILL_MIN_YEAR if bf else min_year):
            skip[f'{BACKFILL_MIN_YEAR if bf else min_year}년 이전'] += 1
            continue
        if status == 'upcoming' and start < now - timedelta(hours=3):
            skip['지난 대기실'] += 1
            continue
        if start > future_cut or (past_cut and start < past_cut and not bf):
            skip['기간 밖'] += 1
            continue
        dur = d.get('d')
        if is_short(v.get('title'), dur):
            skip['쇼츠'] += 1
            continue
        if is_clip_title(v.get('title')):
            skip['클립(잘라내기)'] += 1
            continue
        if dur and int(dur) <= 120:
            skip['짧은 영상(클립)'] += 1
            continue
        if not dur and status == 'past':
            skip['길이 없음(과거)'] += 1
            continue
        parts = {v.get('channel', {}).get('id')} | set(d.get('m') or [])
        parts.discard(None)
        if len(parts) >= MAX_PARTICIPANTS:
            skip['대규모 합방'] += 1
            continue
        guests = [p for p in PERSONAL_IDS if yt_by_pid.get(p) in parts]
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
        })
    print(f'필터 통과 {len(kept)}건 / 제외 {sum(skip.values())}건 :: '
          + ', '.join(f'{k} {n}' for k, n in skip.most_common()))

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
    merged = []
    for group in sessions:
        rep = sorted(group, key=lambda x: (x['start'], -(int(x['dur'] or 0)), x['id']))[0]
        # 합쳐진 세션은 참가한 개인 라이버를 모두 모은다
        union_guests = [p for p in PERSONAL_IDS if any(p in x['guests'] for x in group)]
        # 4-1) 이 영상이 이미 collab.json 에 있으면 guests 만 병합 (다른 필드는 보존)
        hit = None
        for it in group:
            if it['id'] in existing_by_id:
                hit = it
                break
        if hit:
            cur = existing_by_id[hit['id']]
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
        dup = False
        for slot in existing_slots:
            if slot['date'] != rep['start'].strftime('%Y-%m-%d') or slot['min'] is None:
                continue
            if abs(slot['min'] - (rep['start'].hour * 60 + rep['start'].minute)) > SESSION_GAP_MIN:
                continue
            if slot['guests'] and not (slot['guests'] & set(rep['guests'])):
                continue
            dup = True
            break
        if dup:
            skip['기존 항목과 중복'] += len(group)
            continue
        # 4-3) 본인 채널에서 같은 시각대에 방송 중이면 그 사람은 외부 시점을 넣지 않는다
        guests = [p for p in union_guests if not self_on_air(p, rep['start'])]
        dropped = [p for p in union_guests if p not in guests]
        if dropped:
            skip['본인 방송과 동시 시점'] += len(dropped)
            if args.verbose:
                print(f"  − 본인 방송 중이라 제외: {','.join(dropped)} @ {rep['start']:%m-%d %H:%M} {rep['chName']}")
        if not guests:
            continue

        item = {
            'id': rep['id'],
            'ch': OFFICIAL_CATEGORY,
            'chName': rep['chName'],
            'guests': guests,
            'date': rep['start'].strftime('%Y-%m-%d'),
            'time': rep['start'].strftime('%H:%M'),
            'title': rep['title'],
            'duration': fmt_duration(rep['dur']),
            'status': 'raw',
            'src': 'holodex',
        }
        if rep['pub']:
            item['pub'] = rep['pub'].isoformat()
        added.append(item)
        skip['합방 POV 접음'] += len(group) - 1

    print(f'새로 추가 {len(added)}건 / guests 병합 {len(merged)}건')
    print('제외 집계 :: ' + ', '.join(f'{k} {n}' for k, n in skip.most_common()))

    # 4-4) --prune: 이미 들어 있던 Holodex 항목 중 본인 방송과 겹치는 시점은 정리한다
    removed = []
    trimmed = 0
    if args.prune:
        kept_existing = []
        for it in existing_items:
            if it.get('src') != 'holodex' or not isinstance(it.get('guests'), list):
                kept_existing.append(it)
                continue
            if is_clip_title(it.get('title')):
                removed.append(it)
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
                removed.append(it)
                continue
            if keep != it['guests']:
                it['guests'] = keep
                trimmed += 1
            kept_existing.append(it)
        if removed:
            print(f'\n--prune: 제거 {len(removed)}건 (본인 방송 동시 시점·클립 영상)')
            for it in removed:
                print(f"  − {it['date']} {it.get('time') or '     '} [{','.join(it['guests'])}] {it.get('chName', '')} | {it['title'][:70]}")
        existing_items = kept_existing
        existing_by_id = {it['id']: it for it in existing_items if it.get('id')}

    if args.verbose or added:
        ordered = sorted(added, key=lambda x: (x['date'], x['time']), reverse=True)
        show = ordered if len(ordered) <= 150 else ordered[:120]
        print(f'\n── 새로 추가되는 항목 {"전체" if show is ordered else f"최신 120건 / 전체 {len(ordered)}건"} ──')
        for it in show:
            print(f"  {it['date']} {it['time']}  [{','.join(it['guests'])}]  {it['chName']} | {it['title'][:80]}")
        if show is not ordered:
            print(f"  … 외 {len(ordered) - len(show)}건 (오래된 순)")

    if args.dry_run:
        if args.backfill:
            # 긴 백필을 두 번 조회하지 않도록, 확인용 실행에서도 API 응답 캐시만은 저장한다
            save_json(CACHE, {vid: details[vid] for vid in candidates if details.get(vid)}, compact=True)
        print('\n--dry-run: 데이터는 쓰지 않았습니다.')
        return 0

    if not added and not merged and not removed and not trimmed:
        print('변경 없음.')
        missing_idx = [p for p in PERSONAL_IDS if not (DATA / 'guests' / (p + '.json')).exists()]
        if args.rebuild or missing_idx:
            rebuild_indexes(channels, existing_items)
        # 그래도 캐시는 최신 후보로 정리해 둔다
        new_cache = {vid: details[vid] for vid in candidates if details.get(vid)}
        save_json(CACHE, new_cache, compact=True)
        return 0

    # ── 5) collab.json 쓰기 (기존 항목 보존, 새 항목만 더함) ──────────
    items = existing_items + added
    items = sort_items(items)
    save_json(collab_path, {'id': OFFICIAL_CATEGORY, 'items': items}, compact=True)

    # ── 6) guests 인덱스 · manifest 재계산 ─────────────────────────────
    rebuild_indexes(channels, items)
    save_json(CACHE, {vid: details[vid] for vid in candidates if details.get(vid)}, compact=True)

    if fetch_errors:
        print(f'! collabs 조회 실패: {fetch_errors}', file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())
