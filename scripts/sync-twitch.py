#!/usr/bin/env python3
"""트위치 채널(시로세 이스미 shiroisumya_2434)의 생방·VOD를 data/channels/isumi.json 에 합친다.

시로세 이스미가 트위치에서 하는 방송을 기존 10분 자동 수집 워크플로에서 함께 모은다.
토큰 없이 트위치 공개 GraphQL(`https://gql.twitch.tv/gql`, 공개 웹 클라이언트 ID)만 읽는다.

- `data/channels.json` 에서 `twitch` 필드가 있는 채널을 찾아 그 login 을 수집한다.
- `stream` 이 있으면 지금 생방 중이다. 같은 시각에 시작한 아카이브 VOD
  (`videos(type: ARCHIVE)`)가 함께 있으면 그 VOD 항목(`tw_<video_id>`)을
  `isLive: true` 로 올리고, VOD 가 아직 없으면 `tw_live_<stream_id>` 항목을 만든다.
- VOD 항목은 `id: "tw_<video_id>"`, `url: https://www.twitch.tv/videos/<id>`,
  제목·시작 시각(KST `YYYY-MM-DD`, `HH:MM`)·길이(`H:MM:SS`)를 채운다. 방송이 끝나면
  다음 수집에서 같은 항목의 `isLive` 가 내려가고 길이가 찍힌다.
- 썸네일은 트위치 CDN 미리보기 URL 을 `thumb` 에 넣는다(생방 중에는
  `previewImageURL`, 끝나면 처리된 VOD `previewThumbnailURL`). 처리 중(404) 주소는
  쓰지 않는다.
- 나머지 필드(`manual`, `manualUrl`, `kind: "stream"`, `status: "raw"`,
  `src: "twitch"`, `isLive`)는 트위캐스 항목과 같은 모양이라 앱의 달력·목록·LIVE 바가
  그대로 읽는다.
- 조회·파싱 실패, user 없음, 기존 파일을 읽지 못한 경우에는 isumi.json 을 건드리지
  않고 경고만 남긴 채 0으로 끝난다(non-fatal).
- 생방 자리표시자(`tw_live_<stream_id>`)는 같은 방송의 정식 VOD 카드(`tw_<video_id>`)가
  있으면 남기지 않는다 — VOD 썸네일 주소 안의 스트림 ID 가 같거나 시작 시각이
  `LIVE_VOD_MATCH_SECONDS` 안이면 같은 방송으로 본다. 자리표시자에 남긴 사용자 메모
  (`summary`·`memo` 등)는 VOD 카드로 옮긴다.
- 바뀐 항목이 있으면 collector_guard 로 저장하고 data/manifest.json 의 채널 건수·
  total·updated 와 data/channels.json 의 updated 도 맞춘다.

사용법
  python3 scripts/sync-twitch.py [--dry-run] [--verbose]
"""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from collector_guard import save_guarded

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'

CHANNEL_ID = 'isumi'
TWITCH_LOGIN = 'shiroisumya_2434'
GQL_URL = 'https://gql.twitch.tv/gql'
CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko'
USER_AGENT = 'Mozilla/5.0 (compatible; archive-twitch/1.0)'

# 최근 아카이브 VOD 이 개수
VOD_COUNT = 10
# 생방과 그 아카이브 VOD 는 보통 몇 초 차이로 만들어진다 — 이 안이면 같은 방송으로 본다.
LIVE_VOD_MATCH_SECONDS = 600

GQL_QUERY = (
    'query ArchiveTwitch($login: String!, $first: Int!) {'
    ' user(login: $login) {'
    '  id login displayName'
    '  stream { id title createdAt previewImageURL(width: 640, height: 360)'
    '   viewersCount game { name } }'
    '  videos(first: $first, type: ARCHIVE) { edges { node {'
    '   id title createdAt lengthSeconds'
    '   previewThumbnailURL(width: 640, height: 360) game { name }'
    '  } } }'
    ' }'
    '}'
)

SPACE_RE = re.compile(r'\s+')


def now_kst():
    return datetime.now(KST).replace(microsecond=0)


def load_json(path):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def save_json(path, obj, compact=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        if compact:
            json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
        else:
            json.dump(obj, f, ensure_ascii=False, indent=1)


def warn(message):
    if os.environ.get('GITHUB_ACTIONS') == 'true':
        print(f'::warning title=트위치 수집::{message}')
        summary = os.environ.get('GITHUB_STEP_SUMMARY')
        if summary:
            try:
                with open(summary, 'a', encoding='utf-8') as f:
                    f.write(f'- ⚠️ {message}\n')
            except OSError:
                pass
    else:
        print(f'[트위치 수집 경고] {message}', file=sys.stderr)


def fetch_gql(login=TWITCH_LOGIN, timeout=25):
    """트위치 공개 GraphQL 에서 user(login) 의 생방·VOD 를 읽는다."""
    body = json.dumps({
        'operationName': 'ArchiveTwitch',
        'variables': {'login': login, 'first': VOD_COUNT},
        'query': GQL_QUERY,
    }, ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(
        GQL_URL,
        data=body,
        headers={
            'Client-ID': CLIENT_ID,
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'Accept-Language': 'ja,en;q=0.8',
            'User-Agent': USER_AGENT,
            'Origin': 'https://www.twitch.tv',
            'Referer': 'https://www.twitch.tv/',
        },
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=timeout) as res:
        raw = res.read()
    return json.loads(raw.decode('utf-8', 'replace'))


def _clean_text(value):
    text = html.unescape(str(value or '')).replace('\xa0', ' ')
    return SPACE_RE.sub(' ', text).strip()


def parse_iso_kst(value):
    """ISO 시각(UTC `Z`)을 KST datetime 으로. 못 읽으면 None."""
    s = str(value or '').strip()
    if not s:
        return None
    if s.endswith('Z') or s.endswith('z'):
        s = s[:-1] + '+00:00'
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(KST)


def is_placeholder_thumb(url):
    u = str(url or '').strip().lower()
    if not u.startswith(('http://', 'https://')):
        return True
    return ('_404/' in u or '404_processing' in u or '404_thumbnail' in u
            or 'no_image' in u or 'noimage' in u)


def _thumb_url(value):
    url = str(value or '').strip()
    return '' if is_placeholder_thumb(url) else url


def _to_int(value):
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return 0


def format_duration(seconds):
    """초 → 앱 표시와 같은 `h:mm:ss` (한 시간 미만은 `m:ss`)."""
    sec = _to_int(seconds)
    if sec <= 0:
        return ''
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    if h:
        return f'{h}:{m:02d}:{s:02d}'
    return f'{m}:{s:02d}'


def parse_gql(payload):
    """GraphQL 응답 → {user, stream, vods}. 응답에 user 가 없으면 None."""
    if isinstance(payload, list):
        payload = payload[0] if payload else None
    if not isinstance(payload, dict):
        return None
    data = payload.get('data')
    if not isinstance(data, dict):
        return None
    user = data.get('user')
    if not isinstance(user, dict):
        return None

    stream = None
    raw_stream = user.get('stream')
    if isinstance(raw_stream, dict) and raw_stream.get('id'):
        dt = parse_iso_kst(raw_stream.get('createdAt'))
        title = _clean_text(raw_stream.get('title'))
        if dt is not None and title:
            game = raw_stream.get('game')
            stream = {
                'stream_id': str(raw_stream['id']),
                'title': title,
                'created_at': dt,
                'preview_url': _thumb_url(raw_stream.get('previewImageURL')),
                'viewers': _to_int(raw_stream.get('viewersCount')),
                'game': _clean_text(game.get('name')) if isinstance(game, dict) else '',
            }

    vods = []
    seen = set()
    videos = user.get('videos')
    edges = videos.get('edges') if isinstance(videos, dict) else None
    for edge in edges if isinstance(edges, list) else []:
        node = edge.get('node') if isinstance(edge, dict) else None
        if not isinstance(node, dict) or not node.get('id'):
            continue
        vid = str(node['id'])
        if vid in seen:
            continue
        dt = parse_iso_kst(node.get('createdAt'))
        title = _clean_text(node.get('title'))
        if dt is None or not title:
            continue
        seen.add(vid)
        game = node.get('game')
        vods.append({
            'video_id': vid,
            'title': title,
            'created_at': dt,
            'length_seconds': _to_int(node.get('lengthSeconds')),
            'preview_url': _thumb_url(node.get('previewThumbnailURL')),
            'game': _clean_text(game.get('name')) if isinstance(game, dict) else '',
        })

    return {
        'id': str(user.get('id') or ''),
        'login': str(user.get('login') or ''),
        'display_name': str(user.get('displayName') or ''),
        'stream': stream,
        'vods': vods,
    }


def _match_live_vod(stream, vods):
    """생방과 같은 시각에 만들어진 아카이브 VOD — 있으면 그 VOD 가 이 생방의 항목이 된다."""
    best = None
    best_gap = None
    for v in vods:
        gap = abs((v['created_at'] - stream['created_at']).total_seconds())
        if gap <= LIVE_VOD_MATCH_SECONDS and (best_gap is None or gap < best_gap):
            best, best_gap = v, gap
    return best


def build_items(parsed):
    """파싱 결과 → 수집 항목 목록(아직 isumi.json 모양은 아님)."""
    login = parsed.get('login') or TWITCH_LOGIN
    channel_url = f'https://www.twitch.tv/{login}'
    stream = parsed.get('stream')
    vods = list(parsed.get('vods') or [])
    matched = _match_live_vod(stream, vods) if stream else None

    entries = []
    for v in vods:
        live = v is matched
        title = stream['title'] if (live and stream.get('title')) else v['title']
        thumb = v.get('preview_url') or ''
        if live and not thumb:
            # 방송 중에는 VOD 썸네일이 아직 처리 전(404)이라 생방 미리보기로 대신한다.
            thumb = stream.get('preview_url') or ''
        entries.append({
            'id': f"tw_{v['video_id']}",
            'title': title,
            'created_at': v['created_at'],
            'duration': '' if live else format_duration(v.get('length_seconds')),
            # 방송 중에는 채널 페이지로, 끝나면 VOD 페이지로 간다.
            'url': channel_url if live else f"https://www.twitch.tv/videos/{v['video_id']}",
            'isLive': live,
            'thumb': thumb,
        })

    if stream and matched is None:
        entries.append({
            'id': f"tw_live_{stream['stream_id']}",
            'title': stream['title'],
            'created_at': stream['created_at'],
            'duration': '',
            'url': channel_url,
            'isLive': True,
            'thumb': stream.get('preview_url') or '',
        })
    return entries


def to_item(entry, channel_id=CHANNEL_ID):
    dt = entry['created_at']
    url = entry['url']
    item = {
        'id': entry['id'],
        'ch': channel_id,
        'date': dt.strftime('%Y-%m-%d'),
        'time': dt.strftime('%H:%M'),
        'pub': dt.replace(microsecond=0).isoformat(),
        'title': entry['title'],
        'url': url,
        'manual': True,
        'manualUrl': url,
        'kind': 'stream',
        'duration': entry.get('duration') or '',
        'status': 'raw',
        'src': 'twitch',
        'isLive': bool(entry['isLive']),
    }
    if entry.get('thumb'):
        item['thumb'] = entry['thumb']
    return item


def is_twitch_id(iid):
    return str(iid or '').startswith('tw_')


def _pub_epoch(item):
    try:
        dt = datetime.fromisoformat(str(item.get('pub') or ''))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=KST)
    return dt.timestamp()


def sort_items(items):
    return sorted(items, key=lambda it: (it.get('date') or '', it.get('time') or it.get('pub') or '',
                                         it.get('id') or ''), reverse=True)


# 트위치 항목의 기본 필드 — 이 밖의 필드(summary·memo 등)는 사용자가 남긴 것이다.
TWITCH_CORE_FIELDS = frozenset({
    'id', 'ch', 'date', 'time', 'pub', 'title', 'url', 'manual', 'manualUrl',
    'kind', 'duration', 'status', 'src', 'isLive', 'thumb',
})
LIVE_ID_PREFIX = 'tw_live_'


def _live_stream_id(item):
    """`tw_live_<stream_id>` 항목이면 그 stream_id, 아니면 ''. """
    iid = str(item.get('id') or '')
    if not iid.startswith(LIVE_ID_PREFIX):
        return ''
    sid = iid[len(LIVE_ID_PREFIX):]
    return sid if sid.isdigit() else ''


def _is_vod_id(iid):
    """정식 VOD 카드의 id(`tw_<video_id>`)인가 — 생방 자리표시자(`tw_live_…`)는 아니다."""
    s = str(iid or '')
    return s.startswith('tw_') and not s.startswith(LIVE_ID_PREFIX)


def _thumb_has_stream_id(thumb, stream_id):
    """VOD 썸네일 주소에 스트림 ID 가 숫자 경계 그대로 들어 있나.

    트위치 처리된 VOD 썸네일은 `…_<login>_<stream_id>_<epoch>/thumb/…` 모양이라
    생방 자리표시자(`tw_live_<stream_id>`)와 같은 방송인지 이걸로도 알 수 있다.
    """
    if not stream_id:
        return False
    url = str(thumb or '')
    if not url:
        return False
    return re.search(rf'(?<!\d){re.escape(stream_id)}(?!\d)', url) is not None


def _is_live_vod_pair(placeholder, vod):
    """남아 있는 `tw_live_<stream_id>` 와 같은 방송을 가리키는 정식 VOD 카드인가."""
    if not isinstance(vod, dict) or not _is_vod_id(vod.get('id')):
        return False
    if vod.get('ch') != placeholder.get('ch'):
        return False
    if _thumb_has_stream_id(vod.get('thumb'), _live_stream_id(placeholder)):
        return True
    live_pub = _pub_epoch(placeholder)
    vod_pub = _pub_epoch(vod)
    return (live_pub is not None and vod_pub is not None
            and abs(live_pub - vod_pub) <= LIVE_VOD_MATCH_SECONDS)


def _find_live_placeholder(out, item, incoming_ids):
    """방송 시작 직후 VOD 없이 만든 `tw_live_…` 항목 중 이 VOD 와 같은 방송인 것."""
    target = _pub_epoch(item)
    if target is None:
        return None
    for it in out:
        if not isinstance(it, dict):
            continue
        iid = it.get('id') or ''
        if not str(iid).startswith('tw_live_') or iid in incoming_ids:
            continue
        if it.get('ch') != item.get('ch'):
            continue
        pub = _pub_epoch(it)
        if pub is None or abs(pub - target) > LIVE_VOD_MATCH_SECONDS:
            continue
        return it
    return None


def merge_items(existing_items, incoming_items):
    """기존 항목(유튜브·트위캐스 포함)은 그대로 두고 트위치 항목만 id 기준 upsert."""
    out = []
    seen = set()
    by_id = {}
    for it in existing_items:
        if not isinstance(it, dict):
            continue
        iid = it.get('id')
        if iid and iid in seen:
            continue
        if iid:
            seen.add(iid)
        by_id[iid] = it
        out.append(it)

    incoming_ids = {it['id'] for it in incoming_items}
    added = 0
    updated = 0

    def replace(old, merged):
        for i, it in enumerate(out):
            if it is old:
                out[i] = merged
                break
        if old.get('id') and old.get('id') != merged.get('id'):
            by_id.pop(old.get('id'), None)
        by_id[merged.get('id')] = merged

    for item in incoming_items:
        iid = item['id']
        old = by_id.get(iid)
        if old is None:
            vods_only = iid.startswith('tw_') and not iid.startswith('tw_live_')
            placeholder = _find_live_placeholder(out, item, incoming_ids) if vods_only else None
            if placeholder is not None:
                # 같은 방송이 VOD 항목으로 이어진다 — 달력에 두 줄이 생기지 않게 그 자리에서 바꾼다.
                merged = dict(placeholder)
                merged.update(item)
                replace(placeholder, merged)
                updated += 1
                continue
            out.append(item)
            by_id[iid] = item
            seen.add(iid)
            added += 1
            continue
        merged = dict(old)
        changed = False
        for key, value in item.items():
            # 방송 중에는 길이를 비워 보내니 이미 찍어 둔 길이를 지우지 않는다.
            if key == 'duration' and not value and old.get('duration'):
                continue
            if merged.get(key) != value:
                merged[key] = value
                changed = True
        if changed:
            replace(old, merged)
            updated += 1

    # 마지막 정리 — 정식 VOD 카드(`tw_<video_id>`)가 있는데 같은 방송의 생방 자리표시자
    # (`tw_live_<stream_id>`)가 남아 있으면 지운다. `_find_live_placeholder` 는 새 VOD 가
    # 들어올 때(old is None)만 돌아서, VOD 와 자리표시자가 같은 실행에 함께 들어오거나
    # 이미 둘 다 파일에 있던 뒤에는 같은 방송이 두 줄로 남았다.
    drop = set()
    for i, it in enumerate(out):
        if not isinstance(it, dict) or not _live_stream_id(it):
            continue
        iid = it.get('id') or ''
        if iid in incoming_ids:
            # 이번 응답에 생방으로 들어온 자리표시자는 이번 생방의 현재 상태다.
            continue
        vod = next((v for v in out if v is not it and _is_live_vod_pair(it, v)), None)
        if vod is None:
            continue
        merged = dict(vod)
        changed = False
        for key, value in it.items():
            # 자리표시자에 남긴 사용자 메모(summary·memo 등)는 VOD 카드로 옮긴다.
            if key in TWITCH_CORE_FIELDS or not value:
                continue
            if merged.get(key) in (None, '', [], {}):
                merged[key] = value
                changed = True
        if changed:
            replace(vod, merged)
        by_id.pop(iid, None)
        drop.add(i)
        updated += 1
    if drop:
        out = [it for i, it in enumerate(out) if i not in drop]

    # 끝나서 응답에서 사라진(또는 VOD 로 이어진) 트위치 항목은 LIVE 표시를 내린다.
    for i, it in enumerate(out):
        if not isinstance(it, dict):
            continue
        iid = it.get('id') or ''
        if not is_twitch_id(iid) or iid in incoming_ids or not it.get('isLive'):
            continue
        merged = dict(it)
        merged['isLive'] = False
        out[i] = merged
        by_id[iid] = merged
        updated += 1

    return sort_items(out), added, updated


def manifest_needs_sync(channel_id, channel_count):
    manifest = load_json(DATA / 'manifest.json')
    if not isinstance(manifest, dict):
        return False
    channels = manifest.get('channels')
    if not isinstance(channels, dict):
        return False
    entry = channels.get(channel_id)
    return not (isinstance(entry, dict) and entry.get('count') == channel_count)


def update_manifest(channel_id, channel_count):
    manifest_path = DATA / 'manifest.json'
    manifest = load_json(manifest_path)
    if not isinstance(manifest, dict):
        return
    now = now_kst().isoformat()
    channels = manifest.get('channels')
    if isinstance(channels, dict):
        entry = channels.get(channel_id)
        if not isinstance(entry, dict):
            entry = {'name': channel_name(channel_id), 'count': 0}
            channels[channel_id] = entry
        prev = int(entry.get('count') or 0)
        entry['count'] = channel_count
        if isinstance(manifest.get('total'), int):
            manifest['total'] = manifest['total'] - prev + channel_count
        else:
            manifest['total'] = sum(int(v.get('count') or 0) for v in channels.values()
                                    if isinstance(v, dict))
    manifest['updated'] = now
    manifest['generated'] = now
    save_json(manifest_path, manifest)

    meta_path = DATA / 'channels.json'
    meta = load_json(meta_path)
    if isinstance(meta, dict):
        meta['updated'] = now
        save_json(meta_path, meta)


def channel_name(channel_id):
    meta = load_json(DATA / 'channels.json') or {}
    channels = meta.get('channels') if isinstance(meta, dict) else None
    for c in channels if isinstance(channels, list) else []:
        if isinstance(c, dict) and c.get('id') == channel_id:
            return c.get('name') or channel_id
    return channel_id


def load_targets():
    """data/channels.json 에서 `twitch` 필드가 있는 채널 → [(channel_id, login)]."""
    meta = load_json(DATA / 'channels.json') or {}
    channels = meta.get('channels') if isinstance(meta, dict) else None
    out = []
    seen = set()
    for c in channels if isinstance(channels, list) else []:
        if not isinstance(c, dict) or not c.get('id'):
            continue
        raw = c.get('twitch')
        logins = [raw] if isinstance(raw, str) else (list(raw) if isinstance(raw, list) else [])
        for login in logins:
            login = str(login or '').strip()
            if not login:
                continue
            key = (str(c['id']), login)
            if key in seen:
                continue
            seen.add(key)
            out.append(key)
    return out or [(CHANNEL_ID, TWITCH_LOGIN)]


def sync_target(channel_id, login, *, dry_run=False, verbose=False):
    try:
        payload = fetch_gql(login)
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError, ValueError) as e:
        warn(f'{login} 트위치 조회 실패 — 기존 파일 유지: {e}')
        return 0

    parsed = parse_gql(payload)
    if parsed is None:
        warn(f'{login} 트위치 응답에 사용자 정보가 없음 — 기존 파일 유지')
        return 0

    entries = build_items(parsed)
    path = DATA / 'channels' / f'{channel_id}.json'
    doc = load_json(path)
    if not isinstance(doc, dict) or not isinstance(doc.get('items'), list):
        warn(f'기존 {channel_id}.json 을 읽지 못함 — 건너뜀')
        return 0
    existing = doc['items']
    has_live = any(isinstance(it, dict) and is_twitch_id(it.get('id')) and it.get('isLive')
                   for it in existing)
    if not entries and has_live:
        warn(f'{login} 응답에 생방·VOD 가 하나도 없음 — 기존 파일 유지')
        return 0

    incoming = [to_item(e, channel_id) for e in entries]
    before = json.dumps(existing, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    items, added, updated = merge_items(existing, incoming)
    after = json.dumps(items, ensure_ascii=False, separators=(',', ':'), sort_keys=True)

    if verbose:
        for e in entries:
            live = 'LIVE' if e['isLive'] else 'VOD '
            dt = e['created_at']
            print(f"  {live} {e['id']} {dt.strftime('%Y-%m-%d')} {dt.strftime('%H:%M')} {e['title'][:60]}")
        print(f'트위치 {login}: {len(entries)}건 확인 — 신규 {added} · 갱신 {updated} · '
              f'{channel_id} 전체 {len(items)}건')

    if before == after:
        print(f'트위치 변경 없음 ({login}).')
        if not dry_run and manifest_needs_sync(channel_id, len(items)):
            try:
                update_manifest(channel_id, len(items))
                print(f'manifest {channel_id} 건수 {len(items)}건으로 맞춤.')
            except OSError as e:
                warn(f'manifest 갱신 실패 — 다음 수집에서 다시 맞춰짐: {e}')
        return 0

    if dry_run:
        print('--dry-run: 파일을 쓰지 않았습니다.')
        return 0

    doc = {'id': channel_id, 'items': items}
    if not save_guarded(path, doc, channel_id=channel_id,
                        write=lambda p, o: save_json(p, o, compact=True)):
        return 0

    try:
        update_manifest(channel_id, len(items))
    except OSError as e:
        warn(f'manifest 갱신 실패 — 다음 수집에서 다시 맞춰짐: {e}')

    print(f'트위치 반영 ({login}): 신규 {added} · 갱신 {updated} · {channel_id} {len(items)}건')
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--verbose', action='store_true')
    args = ap.parse_args(argv)

    for channel_id, login in load_targets():
        sync_target(channel_id, login, dry_run=args.dry_run, verbose=args.verbose)
    return 0


if __name__ == '__main__':
    sys.exit(main())
