#!/usr/bin/env python3
"""방송 요약 인덱스 재생성 — data/summaries/{videoId}.json → data/summaries/index.json.

`index.json` 은 앱이 부팅 때 한 번 읽는 영상 ID 배열이다(초록 점·`요약만` 필터용).
요약 파일이 추가·머지되면 이 스크립트가 `data/summaries/` 를 훑어 정렬된 ID 배열을
다시 만든다. 파일 내용이 그대로면 아무것도 쓰지 않는다.

사용
  python3 scripts/rebuild_summaries_index.py
  python3 scripts/rebuild_summaries_index.py --dir data/summaries --check
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

DEFAULT_DIR = Path(__file__).resolve().parent.parent / 'data' / 'summaries'
INDEX_NAME = 'index.json'
VIDEO_ID_RE = re.compile(r'^[A-Za-z0-9_-]{11}$')


def list_summary_ids(summary_dir: Path) -> tuple[list[str], list[str]]:
    """(정렬된 영상 ID 목록, 이름이 규칙과 달라 건너뛴 파일 목록)."""
    ids: list[str] = []
    skipped: list[str] = []
    for path in sorted(summary_dir.iterdir()):
        if not path.is_file():
            continue
        if path.name == INDEX_NAME:
            continue
        if path.suffix != '.json':
            continue
        if not VIDEO_ID_RE.fullmatch(path.stem):
            skipped.append(path.name)
            continue
        ids.append(path.stem)
    return sorted(ids), skipped


def render_index(ids: list[str]) -> str:
    """index.json 내용 — 앱이 읽는 압축 JSON 배열 한 줄 + 줄바꿈."""
    return json.dumps(ids, ensure_ascii=False, separators=(',', ':')) + '\n'


def rebuild(summary_dir: Path, *, check: bool = False) -> bool:
    """index.json 을 다시 만든다. 바뀐 게 있으면 True.

    check=True 면 파일을 쓰지 않고 바뀔지 여부만 돌려준다.
    """
    summary_dir = Path(summary_dir)
    index_path = summary_dir / INDEX_NAME
    ids, _skipped = list_summary_ids(summary_dir)
    new_content = render_index(ids)
    old_content = index_path.read_text(encoding='utf-8') if index_path.exists() else None
    changed = old_content != new_content
    if changed and not check:
        index_path.write_text(new_content, encoding='utf-8')
    return changed


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='data/summaries/index.json 재생성')
    parser.add_argument('--dir', default=str(DEFAULT_DIR), help='요약 파일 디렉터리 (기본: data/summaries)')
    parser.add_argument('--check', action='store_true', help='파일을 쓰지 않고 최신 여부만 확인')
    args = parser.parse_args(argv)

    summary_dir = Path(args.dir)
    if not summary_dir.is_dir():
        print(f'요약 디렉터리를 찾을 수 없습니다: {summary_dir}', file=sys.stderr)
        return 2

    ids, skipped = list_summary_ids(summary_dir)
    changed = rebuild(summary_dir, check=args.check)
    for name in skipped:
        print(f'[건너뜀] 영상 ID 규칙(11자 [A-Za-z0-9_-])과 다른 파일명: {name}', file=sys.stderr)

    state = '변경 있음' if changed else '변경 없음'
    if args.check:
        print(f'방송 요약 인덱스: {len(ids)}개 — {state}')
        return 1 if changed else 0

    written = '갱신함' if changed else '그대로'
    print(f'방송 요약 인덱스: {len(ids)}개 — {written}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
