#!/usr/bin/env python3
"""broadcast-guide/data.js → 웹앱용 정적 데이터로 분리.

생성물
  data/channels.json          채널 메타(id, name, ja, emoji, color, unit, ytChannelId, avatar, core)
  data/channels/{id}.json     채널별 방송 배열(item 객체 그대로)
  data/guests/{id}.json       개인 채널별 '게스트로 등장한 다른 채널 방송' 배열
  data/manifest.json          마지막 갱신 시각 + 채널별 요약

사용법
  python3 scripts/build_data.py --src ../broadcast-guide
"""
import argparse
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

from collector_guard import save_guarded

KST = timezone(timedelta(hours=9))

PERSONAL_IDS = ['mana', 'haru', 'taiga', 'sunny', 'kanae', 'kanato', 'seraph', 'facs']
CORE_IDS = ['mana', 'haru', 'taiga', 'sunny', 'kanae']

COLLAB_META = {
    'id': 'collab', 'name': '공식·타 채널 콜라보', 'ja': '公式・他チャンネル',
    'emoji': '🤝', 'color': '#a78bfa', 'unit': '외부 출연',
    'ytChannelId': None, 'core': False, 'virtual': True,
}


def load_guide_data(path):
    with open(path, encoding='utf-8') as f:
        raw = f.read()
    start = raw.index('{')
    body = raw[start:].strip()
    if body.endswith(';'):
        body = body[:-1]
    return json.loads(body)


def load_ids_map(path):
    if not os.path.exists(path):
        return {}
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def sort_items(items):
    return sorted(items, key=lambda it: (it.get('date') or '', it.get('time') or '', it.get('id') or ''),
                  reverse=True)


def write_compact(path, obj):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default='../broadcast-guide')
    ap.add_argument('--out', default='data')
    ap.add_argument('--force', action='store_true',
                    help='가드를 무시하고 전량 재생성 (급감·빈 결과도 저장)')
    args = ap.parse_args()

    src = args.src
    data = load_guide_data(os.path.join(src, 'data.js'))
    ids_map = load_ids_map(os.path.join(src, '_ids_map.json'))

    updated_raw = data.get('updated') or ''
    now_kst = datetime.now(KST).replace(microsecond=0)
    if re.match(r'^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$', updated_raw):
        updated = updated_raw.replace(' ', 'T') + ':00+09:00'
    else:
        updated = now_kst.isoformat()

    out_data = os.path.join(args.out)
    # 기존 channels.json 의 avatar(유튜브 프사 URL)는 원본 data.js 에 없으므로 재생성해도 유지한다
    prev_avatars = {}
    prev_path = os.path.join(out_data, 'channels.json')
    if os.path.exists(prev_path):
        try:
            with open(prev_path, encoding='utf-8') as f:
                for c in (json.load(f).get('channels') or []):
                    if c.get('id') and c.get('avatar'):
                        prev_avatars[c['id']] = c['avatar']
        except Exception:
            pass

    channels = []
    for ch in data.get('channels', []):
        cid = ch['id']
        channels.append({
            'id': cid,
            'name': ch.get('name', ''),
            'ja': ch.get('ja', ''),
            'emoji': ch.get('emoji', ''),
            'color': ch.get('color', '#64C8F0'),
            'unit': ch.get('unit', ''),
            'ytChannelId': ids_map.get(cid) or None,
            'core': cid in CORE_IDS,
        })
    if 'collab' not in {c['id'] for c in channels}:
        channels.append(dict(COLLAB_META))
    else:  # 원본에 collab 메타가 있으면 ytChannelId/core만 보정
        for c in channels:
            if c['id'] == 'collab':
                c['ytChannelId'] = c.get('ytChannelId') or None
                c['core'] = False
                c['virtual'] = True

    for c in channels:   # 프사 URL 복원 (원본 data.js 에는 없다)
        av = prev_avatars.get(c['id'])
        if av:
            c['avatar'] = av

    known_ids = {c['id'] for c in channels}

    by_ch = {}
    for it in data.get('items', []):
        by_ch.setdefault(it.get('ch') or 'collab', []).append(it)
    # 알 수 없는 채널은 collab으로 흡수해 데이터 유실 방지
    for cid in list(by_ch):
        if cid not in known_ids:
            by_ch.setdefault('collab', []).extend(by_ch.pop(cid))

    for sub in ('channels', 'guests'):
        os.makedirs(os.path.join(out_data, sub), exist_ok=True)

    # channels.json
    channels_path = os.path.join(out_data, 'channels.json')
    with open(channels_path, 'w', encoding='utf-8') as f:
        json.dump({'updated': updated, 'channels': channels}, f, ensure_ascii=False, indent=1)

    # 채널별 파일
    manifest_channels = {}
    total = 0
    written_ids = {}
    blocked = []
    for ch in channels:
        cid = ch['id']
        items = sort_items(by_ch.get(cid, []))
        path = os.path.join(out_data, 'channels', cid + '.json')
        ok = save_guarded(path, {'id': cid, 'items': items}, channel_id=cid,
                          allow_shrink=args.force, allow_empty=args.force,
                          write=write_compact)
        if not ok:
            blocked.append(cid)
            continue
        total += len(items)
        manifest_channels[cid] = {'name': ch['name'], 'count': len(items)}
        for it in items:
            written_ids[it['id']] = cid
    if blocked:
        print(f'가드로 저장을 건너뛴 채널 {len(blocked)}개: ' + ', '.join(blocked), file=sys.stderr)

    # 게스트 인덱스 (다른 채널 방송에 게스트로 나온 건)
    guest_counts = {}
    for pid in PERSONAL_IDS:
        picked = [it for it in data.get('items', [])
                  if it.get('ch') != pid and isinstance(it.get('guests'), list) and pid in it['guests']]
        picked = sort_items(picked)
        with open(os.path.join(out_data, 'guests', pid + '.json'), 'w', encoding='utf-8') as f:
            json.dump({'id': pid, 'items': picked}, f, ensure_ascii=False, separators=(',', ':'))
        guest_counts[pid] = len(picked)

    # manifest.json
    manifest = {
        'updated': updated,
        'generated': now_kst.isoformat(),
        'total': total,
        'channels': manifest_channels,
        'guests': guest_counts,
    }
    with open(os.path.join(out_data, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)

    print(f"channels: {len(channels)}  items: {total}")
    for cid, info in manifest_channels.items():
        size = os.path.getsize(os.path.join(out_data, 'channels', cid + '.json'))
        print(f"  {cid:12s} {info['count']:5d}건  {size/1024:7.1f}KB  guests {guest_counts.get(cid, 0)}")
    print('manifest:', os.path.getsize(os.path.join(out_data, 'manifest.json')), 'bytes')


if __name__ == '__main__':
    main()
