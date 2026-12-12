#!/usr/bin/env python3
"""Subs 공용 시트(쭈 님·즨 님 구독 현황)를 읽어 data/channels.json 에 없는 개인 라이버를 core:false 로 등록한다.

· 시트: Google Apps Script 웹앱 `?action=subs` → {"ok":true,"subs":[{who,channels[],customChannels[],updatedAt}]}
  - channels: 앱 기본 채널 id 목록(mana·taiga …) — 이미 channels.json 에 있으므로 참고만 한다.
  - customChannels: {id, channelId, name, handle, color, isUnit} — 사용자가 직접 추가한 채널.
· 새로 넣는 대상: customChannels 중 isUnit 이 아니고, 그 ytChannelId 가 아직 channels.json 에 없는 것.
· 기존 항목은 절대 고치지 않는다(이름·색·core 값 그대로). 새 항목만 뒤에 붙인다.
· 시트를 못 읽으면 아무것도 바꾸지 않고 0 으로 끝난다(자동수집 워크플로가 멈추지 않게).

사용법
  python3 scripts/sync_subs_channels.py [--dry-run] [--verbose]
"""
import argparse
import json
import os
import re
import sys
import urllib.request
from datetime import datetime, timezone, timedelta

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHANNELS_JSON = os.path.join(BASE, 'data', 'channels.json')
SUBS_URL = ('https://script.google.com/macros/s/'
            'AKfycbz7O2IU-3v-fSvmzrHx7Tq9nNaBNDNmHxIDOLUmsR7tc6l6wfR7b9GgGfkYdeTw-p8/'
            'exec?action=subs')
KST = timezone(timedelta(hours=9))


def now_kst():
    return datetime.now(KST).replace(microsecond=0)


def fetch_subs(timeout=25):
    req = urllib.request.Request(SUBS_URL, headers={'User-Agent': 'archive-subs/1.0'})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read().decode('utf-8'))


def slugify(text):
    s = re.sub(r'[^0-9a-zA-Z_-]+', '', str(text or '').replace('@', ''))
    return s[:24].lower()


def make_id(custom, taken):
    """커샌 채널 → channels.json 에 넣을 id. 핸들 → channelId 순으로 쓰고 겹치면 뒤에 숫자."""
    cands = []
    h = slugify(custom.get('handle'))
    if h:
        cands.append(h)
    cid = slugify(custom.get('id') or '')
    if cid:
        cands.append(cid)
    yt = str(custom.get('channelId') or '')
    if yt:
        cands.append('yt_' + yt.replace('-', '')[:20].lower())
    for base in cands or ['ch']:
        cand = base
        n = 2
        while cand in taken:
            cand = f'{base}{n}'
            n += 1
        return cand
    return 'ch'


def short_name(name):
    """'山田龍一郎 / Yamada Ryuichiro【にじさんじ】' → '山田龍一郎'"""
    s = str(name or '').split('/')[0]
    s = re.sub(r'【[^】]*】', '', s)
    return s.strip() or str(name or '').strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--verbose', action='store_true')
    args = ap.parse_args()

    try:
        subs = fetch_subs()
    except Exception as e:
        print(f'[sync_subs] 시트를 읽지 못했습니다 (그대로 둡니다): {e}', file=sys.stderr)
        return 0
    if not isinstance(subs, dict) or not subs.get('ok'):
        print('[sync_subs] 시트 응답이 올바르지 않습니다 — 아무것도 바꾸지 않습니다.', file=sys.stderr)
        return 1

    rows = subs.get('subs') or []
    if not rows:
        print('[sync_subs] 시트에 구독 행이 없습니다 — 그대로 둡니다.')
        return 0

    meta = json.load(open(CHANNELS_JSON, encoding='utf-8'))
    channels = meta.get('channels') or []
    known_yt = {c.get('ytChannelId') for c in channels if c.get('ytChannelId')}
    taken_ids = {c.get('id') for c in channels if c.get('id')}

    wanted = []        # 시트에 있는 커스텀 채널 (사람별)
    for row in rows:
        who = row.get('who') or '?'
        custom = row.get('customChannels') or []
        if args.verbose:
            print(f"  · {who}: 기본 {len(row.get('channels') or [])}개 · 커스텀 {len(custom)}개")
        for c in custom:
            if not isinstance(c, dict):
                continue
            if c.get('isUnit'):
                continue
            yt = str(c.get('channelId') or '').strip()
            if not yt:
                continue
            wanted.append((who, c, yt))

    added = []
    for who, c, yt in wanted:
        if yt in known_yt:
            continue                      # 이미 등록된 채널
        new_id = make_id(c, taken_ids)
        ja = short_name(c.get('name'))
        item = {
            'id': new_id,
            'name': str(c.get('name') or ja).strip(),
            'ja': ja,
            'emoji': '📺',
            'color': str(c.get('color') or '').strip() or None,
            'unit': '',
            'ytChannelId': yt,
            'core': False,
            'avatar': '',
            'from': f'subs:{who}',
        }
        item = {k: v for k, v in item.items() if v is not None}
        channels.append(item)
        taken_ids.add(new_id)
        known_yt.add(yt)
        added.append(item)
        print(f'  + {new_id} ({ja}) ← {who} {yt}')

    if not added:
        print('[sync_subs] 새로 등록할 개인 라이버가 없습니다.')
        return 0

    meta['channels'] = channels
    meta['updated'] = now_kst().isoformat()
    print(f"[sync_subs] {len(added)}명 추가 → channels.json 총 {len(channels)}개")
    if args.dry_run:
        print('--dry-run: 저장하지 않았습니다.')
        return 0
    with open(CHANNELS_JSON, 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    print('[sync_subs] 저장 완료')
    return 0


if __name__ == '__main__':
    sys.exit(main())
