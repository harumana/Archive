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
- 시작된 적 없는 빈 예약 라이브 대기실 — 제목이 '…のライブ配信' 으로 끝나고 duration 이 비어 있으며
  게시일(예정일) 기준 2일 이상 지난 항목 — 은 새로 넣지도 않고, 저장된 것도 정리한다.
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
SHORTS_URL = 'https://www.youtube.com/shorts/{}'
LENGTH_RE = re.compile(r'"lengthSeconds"\s*:\s*"?(\d+)"?')
OFFICIAL_CHANNEL = 'UCX7YkU9nEeaoZbkVLVajcMg'
OFFICIAL_CATEGORY = 'collab'

# 시작된 적 없는 빈 예약 라이브 대기실: 유튜브가 생방 예약 시 기본 제목 '…のライブ配信' 으로 만드는
# 자리표시자. 방송이 실제로 시작돼 다시보기가 남으면 duration 이 채워지고, 시작 시각이 예정 시각보다
# 미래면 date 가 미래다. 두 조건을 모두 벗어나 게시일(예정일) 기준 이 기간이 지나도 비어 있으면 정리한다.
EMPTY_WAITING_ROOM_SUFFIX = 'のライブ配信'
EMPTY_WAITING_ROOM_GRACE_DAYS = 2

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


def is_empty_live_waiting_room(item, now=None):
    """시작된 적 없는 빈 예약 라이브 대기실인지 판단한다.

    제목이 '…のライブ配信' 으로 끝나고, duration 이 비어 있으며, 쇼츠가 아니고,
    게시일(없으면 pub) 기준 EMPTY_WAITING_ROOM_GRACE_DAYS 일 이상 지났으면 True.
    date 가 미래인 예정 대기소나 날짜를 읽을 수 없는 항목은 False 로 남겨 건드리지 않는다.
    """
    if not isinstance(item, dict):
        return False
    title = str(item.get('title') or '').rstrip()
    if not title.endswith(EMPTY_WAITING_ROOM_SUFFIX):
        return False
    if item.get('duration'):
        return False
    if item.get('isShort'):
        return False
    ref = str(item.get('date') or (item.get('pub') or '')[:10] or '')[:10]
    try:
        ref_dt = datetime.strptime(ref, '%Y-%m-%d').replace(tzinfo=KST)
    except ValueError:
        return False
    now = now or now_kst()
    return ref_dt <= now - timedelta(days=EMPTY_WAITING_ROOM_GRACE_DAYS)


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


def fetch_watch_meta_ex(vid):
    """watch 페이지에서 예정 방송의 최신 시작 시각(KST)과 영상 길이를, 쇼츠 판별 결과(is_short)와
    함께 조회한다. 길이가 비어 있으면 /shorts/{vid} 로 쇼츠인지 확인해 duration 을 채운다."""
    nd = nt = dur = ''
    try:
        _, html = _fetch_page(f'https://www.youtube.com/watch?v={vid}')
        nd, nt, dur = parse_watch_meta(html)
    except Exception:
        pass
    is_short = False
    if not dur:
        is_short, dur = fetch_shorts_meta(vid)
    return (nd or None), (nt or None), dur, is_short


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
    for c in channels:
        doc = load_json(DATA / 'channels' / (c['id'] + '.json')) or {}
        items_list = list(doc.get('items') or [])
        store[c['id']] = items_list
        for it in items_list:
            if it.get('id'):
                existing_by_id[it['id']] = it
    known_ids = set(existing_by_id.keys())
    # 이미 저장된 빈 예약 라이브 대기실은 여기서 뺀다. 같은 id 가 피드에 남아 있으면
    # 아래 신규 항목 판정에서 다시 걸러져 들어오지 않는다.
    now = now_kst()
    removed = []
    for cid in list(store):
        kept = []
        for it in store[cid]:
            if is_empty_live_waiting_room(it, now):
                removed.append(it)
                existing_by_id.pop(it.get('id'), None)
                known_ids.discard(it.get('id'))
            else:
                kept.append(it)
        store[cid] = kept
    # 공개 예정 대기소로 먼저 잡혀 duration 이 빈칸인 항목은 날짜가 지나도 최근 14일 안이면
    # 다음 RSS 실행에서 watch 페이지를 다시 읽어 실제 duration·date·time 을 채운다.
    dur_window_from = (now_kst() - timedelta(days=14)).strftime('%Y-%m-%d')
    # duration 은 이미 있는데 time 만 빈칸으로 남은 항목(생방 다시보기인데 시작 시각을 못 읽었던 등)도
    # 다시 읽는다. 다만 시작 시각이 아예 없는 일반 영상·쇼츠가 대부분이라 pub 이 하루 안인 것만
    # 다시 읽어, 영원히 빈칸인 항목을 매 실행마다 긁지 않는다.
    time_retry_from = (now_kst() - timedelta(days=1)).strftime('%Y-%m-%d')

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
    updated_existing = []
    skipped_empty = []
    errors = []
    for cid, yt in targets:
        try:
            xml_bytes = fetch_feed(yt)
            entries = parse_entries(xml_bytes)
        except (urllib.error.URLError, urllib.error.HTTPError, ET.ParseError, TimeoutError) as e:
            errors.append(f'{cid}({yt}): {e}')
            if args.verbose:
                print(f'  ! {cid} 실패: {e}')
            continue

        # 멤버십 전용 재생목록(UUMO...)도 함께 확인 (채널에 따라 기본 피드에서 빠지는 경우 보완)
        if cid != OFFICIAL_CATEGORY and yt.startswith('UC'):
            try:
                mo_bytes = fetch_playlist_feed('UUMO' + yt[2:])
                entries.extend(parse_entries(mo_bytes))
            except (urllib.error.URLError, urllib.error.HTTPError, ET.ParseError, TimeoutError):
                pass

        n = 0
        for ent in entries:
            if ent['id'] in known_ids:
                old = existing_by_id.get(ent['id'])
                recent = bool(old) and (old.get('date') or '') >= dur_window_from
                wants_duration = recent and not old.get('duration')
                wants_time = (recent and not old.get('time') and not old.get('isShort')
                              and (old.get('pub') or '')[:10] >= time_retry_from)
                if wants_duration or wants_time:
                    changed = False
                    if ent['title'] and old.get('title') != ent['title']:
                        old['title'] = ent['title']
                        changed = True
                    nd, nt, dur, is_short = fetch_watch_meta_ex(ent['id'])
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
            nd, nt, dur, is_short = fetch_watch_meta_ex(ent['id'])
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
            if is_short:
                item['isShort'] = True
            if is_empty_live_waiting_room(item, now):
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

    if not added and not updated_existing and not removed:
        print('새 영상 없음. 변경하지 않습니다.')
        if errors:
            print('실패한 채널: ' + '; '.join(errors), file=sys.stderr)
        return 0 if len(errors) < len(targets) else 1

    # 정렬
    for cid in list(store):
        store[cid] = sort_items(store[cid])

    if removed:
        print(f'빈 라이브 대기실 {len(removed)}건 제거')
        for it in removed:
            print(f"    {it.get('date')} [{it.get('ch')}] {it.get('title')}")
    if skipped_empty:
        print(f'빈 라이브 대기실 {len(skipped_empty)}건 건너뜀')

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
