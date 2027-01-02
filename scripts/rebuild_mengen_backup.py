#!/usr/bin/env python3
"""멘겐 백업 목록 재생성 — data/summaries/*.json → data/mengen-backup.json.

보관함의 `멘겐 백업` 폴더는 요약이 있는 멘겐 방송 전부(153건)가 아니라, 요약 맨 위에
`[멘겐 재생] <url>` 또는 `[다시 보기] <url>` 재생 줄이 붙어 실제로 영상 백업까지 끝난
방송만 담는다. 앱의 `extractReplayUrl`(services/summaries.js)과 같은 규칙으로 요약을
훑어 백업 완료 건의 재생 주소와 표시용 정보를 한 파일로 모은다.

- 요약 파일(data/summaries)은 읽기만 한다.
- 날짜·시각·길이는 채널·게스트 색인의 항목 값(앱의 방송 목록과 같은 값)을 쓰고,
  없으면 요약의 date 를 쓴다. 제목은 요약의 koTitle(번역 제목)을 쓴다.
- `updatedAt`은 요약 파일의 `updatedAt`(요약에 `[멘겐 재생]` 링크가 붙은/갱신된 시각)을 그대로 싣는다.
- 출력은 결정적이다(같은 입력 → 같은 바이트). 바뀐 게 없으면 파일을 쓰지 않는다.

사용
  python3 scripts/rebuild_mengen_backup.py
  python3 scripts/rebuild_mengen_backup.py --data-dir data --check
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

DEFAULT_DATA = Path(__file__).resolve().parent.parent / 'data'
OUT_NAME = 'mengen-backup.json'
VIDEO_ID_RE = re.compile(r'^[A-Za-z0-9_-]{11}$')
REPLAY_LINE_RE = re.compile(r'^\s*\[\s*(?:멘겐\s*재생|다시\s*보기)\s*\]\s*(\S+)\s*$')


def replay_url_of(text: str) -> str:
    """요약 본문 첫 줄의 `[멘겐 재생]`·`[다시 보기]` https 주소 (없으면 '')."""
    src = str(text or '').replace('\r\n', '\n').replace('\r', '\n')
    lines = src.split('\n')
    head = 0
    while head < len(lines) and not lines[head].strip():
        head += 1
    if head >= len(lines):
        return ''
    m = REPLAY_LINE_RE.match(lines[head])
    if not m:
        return ''
    url = m.group(1)
    parsed = urlparse(url)
    if parsed.scheme != 'https' or not parsed.netloc:
        return ''
    return url


def load_item_index(data_dir: Path) -> dict[str, dict]:
    """data/channels/*.json · data/guests/*.json 의 영상 항목을 id 로 찾기."""
    out: dict[str, dict] = {}
    for sub in ('channels', 'guests'):
        folder = data_dir / sub
        if not folder.is_dir():
            continue
        for path in sorted(folder.glob('*.json')):
            try:
                doc = json.loads(path.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                continue
            rows = doc.get('items') if isinstance(doc, dict) else None
            for it in rows or []:
                if isinstance(it, dict) and it.get('id') and it['id'] not in out:
                    out[it['id']] = it
    return out


def list_replay_rows(data_dir: Path) -> list[dict]:
    """요약을 훑어 재생 줄이 있는 방송의 행 목록(최신순)."""
    data_dir = Path(data_dir)
    summary_dir = data_dir / 'summaries'
    if not summary_dir.is_dir():
        return []
    items = load_item_index(data_dir)
    rows: list[dict] = []
    for path in sorted(summary_dir.glob('*.json')):
        if path.name == 'index.json' or not VIDEO_ID_RE.fullmatch(path.stem):
            continue
        try:
            doc = json.loads(path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
        if not isinstance(doc, dict):
            continue
        url = replay_url_of(doc.get('text', ''))
        if not url:
            continue
        it = items.get(path.stem, {})
        rows.append({
            'id': path.stem,
            'ch': str(doc.get('ch') or it.get('ch') or ''),
            'date': str(it.get('date') or doc.get('date') or ''),
            'time': str(it.get('time') or ''),
            'duration': str(it.get('duration') or ''),
            'title': str(doc.get('koTitle') or doc.get('title') or it.get('title') or '').strip(),
            'url': url,
            'updatedAt': str(doc.get('updatedAt') or '').strip(),
        })
    rows.sort(key=lambda r: (r['date'], r['time'], r['id']), reverse=True)
    return rows


def build_doc(data_dir: Path) -> dict:
    return {'version': 1, 'items': list_replay_rows(data_dir)}


def render_doc(doc: dict) -> str:
    """한 줄에 한 항목씩 — 바뀐 영상만 골라 보이게."""
    items = doc.get('items') or []
    lines = ['{', '  "version": 1,', '  "items": [']
    for i, row in enumerate(items):
        tail = ',' if i < len(items) - 1 else ''
        lines.append('    ' + json.dumps(row, ensure_ascii=False) + tail)
    lines.extend(['  ]', '}', ''])
    return '\n'.join(lines)


def rebuild(data_dir: Path, *, check: bool = False) -> bool:
    data_dir = Path(data_dir)
    out_path = data_dir / OUT_NAME
    new_content = render_doc(build_doc(data_dir))
    old_content = out_path.read_text(encoding='utf-8') if out_path.exists() else None
    changed = old_content != new_content
    if changed and not check:
        out_path.write_text(new_content, encoding='utf-8')
    return changed


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='data/mengen-backup.json 재생성')
    parser.add_argument('--data-dir', default=str(DEFAULT_DATA), help='data 디렉터리 (기본: data)')
    parser.add_argument('--check', action='store_true', help='파일을 쓰지 않고 최신 여부만 확인')
    args = parser.parse_args(argv)

    data_dir = Path(args.data_dir)
    if not (data_dir / 'summaries').is_dir():
        print(f'요약 디렉터리를 찾을 수 없습니다: {data_dir / "summaries"}', file=sys.stderr)
        return 2

    rows = list_replay_rows(data_dir)
    changed = rebuild(data_dir, check=args.check)
    state = '변경 있음' if changed else '변경 없음'
    if args.check:
        print(f'멘겐 백업 목록: {len(rows)}건 — {state}')
        return 1 if changed else 0
    print(f'멘겐 백업 목록: {len(rows)}건 — {"갱신함" if changed else "그대로"}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
