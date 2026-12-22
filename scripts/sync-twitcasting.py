#!/usr/bin/env python3
"""트위캐스 공개 페이지에서 시로세 이스미 방송을 data/channels/isumi.json 에 합친다.

유튜브 채널이 멈춘 동안 이스미가 트위캐스(twitcasting.tv/shiro_isumyan)에서 하는
방송을 기존 10분 자동 수집 워크플로에서 함께 모은다. API 토큰 없이 공개 아카이브
페이지(`/show/`) HTML만 읽는다.

- `movie/<id>` 카드마다 `id: "tc_<movie_id>"` 항목을 만들거나 같은 id 의 기존 항목에
  제목·날짜·시각(`YYYY-MM-DD`, `HH:MM`)·`isLive` 를 맞춘다.
- 카드에 `data-status="live"` 배지가 있으면 `isLive: true`, 없으면 `false` — 방송이
  끝나면 다음 수집에서 `isLive` 가 내려간다.
- `data-can-play="false"`(비공개) 카드는 건너뛴다. 같은 id 가 페이지의 여러 구역
  (Latest · Popular 등)에 겹쳐 나와도 한 번만 남긴다.
- 페이지 조회·파싱 실패, 카드 0건, 기존 파일을 읽지 못한 경우에는 isumi.json 을
  건드리지 않고 경고만 남긴 채 0으로 끝난다(non-fatal).
- 바뀐 항목이 있으면 collector_guard 로 저장하고 data/manifest.json 의 isumi 건수·
  total·updated 와 data/channels.json 의 updated 도 맞춘다.

사용법
  python3 scripts/sync-twitcasting.py [--dry-run] [--verbose]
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
from email.utils import parsedate_to_datetime
from pathlib import Path

from collector_guard import save_guarded

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'

CHANNEL_ID = 'isumi'
TC_USER = 'shiro_isumyan'
SHOW_URL = f'https://twitcasting.tv/{TC_USER}/show/'
MOVIE_URL = f'https://twitcasting.tv/{TC_USER}/movie/{{}}'
USER_AGENT = 'Mozilla/5.0 (compatible; archive-twitcasting/1.0)'

# <a class="tw-movie-thumbnail2" href="..."> ... </a> 카드 하나
CARD_RE = re.compile(
    r'<a\b[^>]*\bclass="[^"]*\btw-movie-thumbnail2\b[^"]*"[^>]*>(.*?)</a>',
    re.S,
)
HREF_RE = re.compile(r'\bhref="([^"]*?/movie/(\d+))"')
TIME_RE = re.compile(r'<time\b[^>]*\bdatetime="([^"]+)"[^>]*>', re.S)
TITLE_TEXT_RE = re.compile(
    r'<span\b[^>]*\bclass="[^"]*\btw-movie-thumbnail2-title-text\b[^"]*"[^>]*>(.*?)</span>',
    re.S,
)
LABEL_RE = re.compile(
    r'<span\b[^>]*\bclass="[^"]*\btw-movie-thumbnail2-label\b[^"]*"[^>]*>(.*?)</span>',
    re.S,
)
DURATION_RE = re.compile(
    r'<span\b[^>]*\bclass="[^"]*\btw-movie-thumbnail2-duration\b[^"]*"[^>]*>(.*?)</span>',
    re.S,
)
TAG_RE = re.compile(r'<[^>]+>')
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
        print(f'::warning title=트위캐스 수집::{message}')
        summary = os.environ.get('GITHUB_STEP_SUMMARY')
        if summary:
            try:
                with open(summary, 'a', encoding='utf-8') as f:
                    f.write(f'- ⚠️ {message}\n')
            except OSError:
                pass
    else:
        print(f'[트위캐스 수집 경고] {message}', file=sys.stderr)


def fetch_show_html(url=SHOW_URL, timeout=25):
    req = urllib.request.Request(
        url,
        headers={
            'User-Agent': USER_AGENT,
            'Accept': 'text/html,application/xhtml+xml',
            'Accept-Language': 'ja,en;q=0.8',
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as res:
        raw = res.read()
    return raw.decode('utf-8', 'replace')


def _clean_text(fragment):
    text = TAG_RE.sub('', fragment or '')
    text = html.unescape(text).replace('\xa0', ' ')
    return SPACE_RE.sub(' ', text).strip()


def _parse_datetime(block):
    m = TIME_RE.search(block)
    if m:
        try:
            dt = parsedate_to_datetime(m.group(1))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=KST)
            return dt.astimezone(KST)
        except (TypeError, ValueError):
            pass
    # 시간 태그가 없으면 썸네일 img title="YYYY/MM/DD HH:MM:SS" (JST)로 대신한다.
    m = re.search(r'title="(\d{4}/\d{2}/\d{2} \d{2}:\d{2}:\d{2})"', block)
    if m:
        try:
            return datetime.strptime(m.group(1), '%Y/%m/%d %H:%M:%S').replace(tzinfo=KST)
        except ValueError:
            pass
    return None


def parse_show_html(page):
    """공개 아카이브 HTML에서 방송 카드 목록을 뽑는다. 같은 movie id 는 한 번만."""
    movies = {}
    order = []
    for m in CARD_RE.finditer(page or ''):
        block = m.group(0)
        hm = HREF_RE.search(block)
        if not hm:
            continue
        if 'data-can-play="false"' in block:
            continue
        mid = hm.group(2)
        dt = _parse_datetime(block)
        title_m = TITLE_TEXT_RE.search(block)
        label_m = LABEL_RE.search(block)
        title_text = _clean_text(title_m.group(1)) if title_m else ''
        label = _clean_text(label_m.group(1)) if label_m else ''
        title = SPACE_RE.sub(' ', f'{title_text} {label}').strip()
        dur_m = DURATION_RE.search(block)
        duration = _clean_text(dur_m.group(1)) if dur_m else ''
        is_live = bool(re.search(r'data-status="live"', block))
        if not title or dt is None:
            continue
        movie = {
            'movie_id': mid,
            'title': title,
            'date': dt.strftime('%Y-%m-%d'),
            'time': dt.strftime('%H:%M'),
            'pub': dt.isoformat(),
            'isLive': is_live,
            'duration': duration,
        }
        if mid in movies:
            # Latest · Popular 등에 같은 방송이 또 나오면 LIVE 정보가 있는 쪽을 남긴다.
            prev = movies[mid]
            if movie['isLive'] and not prev['isLive']:
                movies[mid] = movie
            elif movie['duration'] and not prev['duration']:
                prev['duration'] = movie['duration']
            continue
        movies[mid] = movie
        order.append(mid)
    return [movies[mid] for mid in order]


def to_item(movie):
    url = MOVIE_URL.format(movie['movie_id'])
    return {
        'id': f"tc_{movie['movie_id']}",
        'ch': CHANNEL_ID,
        'date': movie['date'],
        'time': movie['time'],
        'pub': movie['pub'],
        'title': movie['title'],
        'url': url,
        'manual': True,
        'manualUrl': url,
        'kind': 'stream',
        'duration': movie.get('duration') or '',
        'status': 'raw',
        'src': 'twitcasting',
        'isLive': bool(movie['isLive']),
    }


def sort_items(items):
    return sorted(items, key=lambda it: (it.get('date') or '', it.get('time') or it.get('pub') or '',
                                         it.get('id') or ''), reverse=True)


def merge_movies(existing_items, movies):
    """기존 항목(유튜브 포함)은 그대로 두고 트위캐스 항목만 id 기준 upsert."""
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

    added = 0
    updated = 0
    for movie in movies:
        item = to_item(movie)
        iid = item['id']
        old = by_id.get(iid)
        if old is None:
            out.append(item)
            by_id[iid] = item
            seen.add(iid)
            added += 1
            continue
        merged = dict(old)
        changed = False
        for key, value in item.items():
            # 방송 중에는 카드에 길이가 없으니 이미 받아 둔 길이를 지우지 않는다.
            if key == 'duration' and not value and old.get('duration'):
                continue
            if merged.get(key) != value:
                merged[key] = value
                changed = True
        if changed:
            # 유지한 참조를 교체해 다음 비교·저장에 반영한다.
            for i, it in enumerate(out):
                if it is old:
                    out[i] = merged
                    break
            by_id[iid] = merged
            updated += 1

    # 끝나서 아카이브에서 사라진(또는 비공개로 바뀐) 트위캐스 항목은 LIVE 표시를 내린다.
    parsed_ids = {f"tc_{m['movie_id']}" for m in movies}
    for i, it in enumerate(out):
        if not isinstance(it, dict):
            continue
        iid = it.get('id') or ''
        if not str(iid).startswith('tc_') or iid in parsed_ids or not it.get('isLive'):
            continue
        merged = dict(it)
        merged['isLive'] = False
        out[i] = merged
        by_id[iid] = merged
        updated += 1

    return sort_items(out), added, updated


def manifest_needs_sync(channel_count):
    manifest = load_json(DATA / 'manifest.json')
    if not isinstance(manifest, dict):
        return False
    channels = manifest.get('channels')
    if not isinstance(channels, dict):
        return False
    entry = channels.get(CHANNEL_ID)
    return not (isinstance(entry, dict) and entry.get('count') == channel_count)


def update_manifest(channel_name, channel_count):
    manifest_path = DATA / 'manifest.json'
    manifest = load_json(manifest_path)
    if not isinstance(manifest, dict):
        return
    now = now_kst().isoformat()
    channels = manifest.get('channels')
    if isinstance(channels, dict):
        entry = channels.get(CHANNEL_ID)
        if not isinstance(entry, dict):
            entry = {'name': channel_name, 'count': 0}
            channels[CHANNEL_ID] = entry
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


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--verbose', action='store_true')
    args = ap.parse_args(argv)

    try:
        page = fetch_show_html()
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError) as e:
        warn(f'공개 페이지 조회 실패 — 기존 파일 유지: {e}')
        return 0

    movies = parse_show_html(page)
    if not movies:
        warn('공개 페이지에서 방송 카드를 찾지 못함 — 기존 파일 유지')
        return 0

    path = DATA / 'channels' / f'{CHANNEL_ID}.json'
    doc = load_json(path)
    if not isinstance(doc, dict) or not isinstance(doc.get('items'), list):
        warn('기존 isumi.json 을 읽지 못함 — 건너뜀')
        return 0
    existing = doc['items']
    before = json.dumps(existing, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    items, added, updated = merge_movies(existing, movies)
    after = json.dumps(items, ensure_ascii=False, separators=(',', ':'), sort_keys=True)

    if args.verbose:
        for m in movies:
            live = 'LIVE' if m['isLive'] else 'VOD '
            print(f"  {live} tc_{m['movie_id']} {m['date']} {m['time']} {m['title'][:60]}")
        print(f'트위캐스 {len(movies)}건 확인 — 신규 {added} · 갱신 {updated} · 전체 {len(items)}건')

    if before == after:
        print('트위캐스 변경 없음.')
        if not args.dry_run and manifest_needs_sync(len(items)):
            try:
                update_manifest(_channel_name(), len(items))
                print(f'manifest isumi 건수 {len(items)}건으로 맞춤.')
            except OSError as e:
                warn(f'manifest 갱신 실패 — 다음 수집에서 다시 맞춰짐: {e}')
        return 0

    if args.dry_run:
        print('--dry-run: 파일을 쓰지 않았습니다.')
        return 0

    doc = {'id': CHANNEL_ID, 'items': items}
    if not save_guarded(path, doc, channel_id=CHANNEL_ID,
                        write=lambda p, o: save_json(p, o, compact=True)):
        return 0

    try:
        update_manifest(_channel_name(), len(items))
    except OSError as e:
        warn(f'manifest 갱신 실패 — 다음 수집에서 다시 맞춰짐: {e}')

    print(f'트위캐스 반영: 신규 {added} · 갱신 {updated} · isumi {len(items)}건')
    return 0


def _channel_name():
    meta = load_json(DATA / 'channels.json') or {}
    for c in meta.get('channels', []) if isinstance(meta, dict) else []:
        if isinstance(c, dict) and c.get('id') == CHANNEL_ID:
            return c.get('name') or CHANNEL_ID
    return CHANNEL_ID


if __name__ == '__main__':
    sys.exit(main())
