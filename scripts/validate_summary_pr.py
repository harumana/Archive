#!/usr/bin/env python3
"""방송 요약 PR 검수 — data/summaries/{videoId}.json 규격 확인.

GitHub Actions(`auto-merge-summaries.yml`)가 나루·지은 님 쪽 등이 올린
요약 PR을 자동으로 검수할 때 쓰고, 로컬에서도 같은 규칙으로 확인할 수 있다.

검수 규칙
1. 변경 파일은 `data/summaries/{videoId}.json` 의 **신규 추가(`added`)만** 허용한다.
   이미 `main` 에 있는 요약 파일의 수정·덮어쓰기는 막는다. (`index.json`, 앱 코드,
   워크플로 등 다른 경로가 섞이면 자동 머지하지 않는다.)
2. 파일명 `{videoId}` 는 유튜브 영상 ID 11자(`[A-Za-z0-9_-]`)여야 한다.
3. UTF-8 유효한 JSON 객체이고 필수 필드
   `ch`, `date`, `title`, `koTitle`, `text`, `updatedAt` 가 비어 있지 않아야 한다.
4. `koTitle`·`text`·`bullets`·`quotes` 에는 히라가나·가타카나, 한자(CJK),
   꺾쇠괄호(`<` `>`)가 0건이어야 한다. (`title` 은 원제목이라 예외.)
5. `text` 는 공백을 뺀 길이가 50자 이상이어야 한다.

사용
  python3 scripts/validate_summary_pr.py data/summaries/abcdefghijk.json
  python3 scripts/validate_summary_pr.py --manifest files.tsv --root pr-tree --main-dir .

  files.tsv 는 `status<TAB>filename<TAB>previous_filename` 줄 목록이다.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

REQUIRED_FIELDS = ('ch', 'date', 'title', 'koTitle', 'text', 'updatedAt')
SCANNED_STR_FIELDS = ('koTitle', 'text')
SCANNED_LIST_FIELDS = ('bullets', 'quotes')

VIDEO_ID_RE = re.compile(r'^[A-Za-z0-9_-]{11}$')

# 히라가나·가타카나 블록 전체(장음 부호 ー U+30FC, 가운뎃점 ・ U+30FB 포함)
KANA_RE = re.compile(r'[\u3040-\u309F\u30A0-\u30FF]')
# CJK 통합 한자: 기본 영역 + 확장 A + 확장 B 이상
KANJI_RE = re.compile(r'[\u3400-\u4DBF\u4E00-\u9FFF\U00020000-\U0002FFFF]')
ANGLE_RE = re.compile(r'[<>]')

MIN_TEXT_LEN = 50
MAX_FILE_BYTES = 1024 * 1024

# GitHub `pulls/{n}/files` 의 status — 신규 추가만 허용한다(공용 요약 덮어쓰기 방지)
ALLOWED_STATUSES = ('added',)

MAX_REPORT_PROBLEMS = 30


@dataclass(frozen=True)
class Change:
    """PR 에서 바뀐 파일 한 건."""
    status: str
    filename: str
    previous_filename: str = ''


@dataclass(frozen=True)
class Problem:
    """검수에서 걸린 항목 한 건."""
    file: str
    code: str
    message: str


@dataclass
class ReviewResult:
    files_checked: int
    problems: list[Problem]

    @property
    def ok(self) -> bool:
        return not self.problems


def is_valid_video_id(video_id: str) -> bool:
    return bool(VIDEO_ID_RE.fullmatch(video_id or ''))


def _excerpt(text: str, match: re.Match, radius: int = 12) -> str:
    start = max(0, match.start() - radius)
    end = min(len(text), match.end() + radius)
    snippet = text[start:end].replace('\n', ' ').replace('`', "'")
    if start > 0:
        snippet = '…' + snippet
    if end < len(text):
        snippet = snippet + '…'
    return snippet


def _scan_forbidden(field: str, text: str) -> list[tuple[str, str]]:
    """필드 문자열에서 가나·한자·꺾쇠괄호를 찾는다."""
    problems: list[tuple[str, str]] = []
    labels = (
        ('kana', '일본어 가나', KANA_RE),
        ('kanji', '한자', KANJI_RE),
        ('angle', '꺾쇠괄호', ANGLE_RE),
    )
    for code, label, rx in labels:
        matches = list(rx.finditer(text))
        if not matches:
            continue
        example = _excerpt(text, matches[0])
        problems.append((f'{code}:{field}', f'`{field}` 에 {label}가 {len(matches)}건 있습니다 (예: `{example}`)'))
    return problems


def validate_record(data) -> list[tuple[str, str]]:
    """요약 JSON 객체 하나를 규칙으로 검사한다."""
    problems: list[tuple[str, str]] = []
    if not isinstance(data, dict):
        return [('not_object', 'JSON 최상위가 객체가 아닙니다')]

    for field in REQUIRED_FIELDS:
        if field not in data:
            problems.append((f'missing:{field}', f'필수 필드 `{field}` 가 없습니다'))
            continue
        value = data[field]
        if not isinstance(value, str):
            problems.append((f'type:{field}', f'`{field}` 는 문자열이어야 합니다'))
            continue
        if not value.strip():
            problems.append((f'blank:{field}', f'필수 필드 `{field}` 가 비어 있습니다'))

    text = data.get('text')
    if isinstance(text, str) and text.strip() and len(text.strip()) < MIN_TEXT_LEN:
        problems.append((
            'text_short',
            f'`text` 가 너무 짧습니다 ({len(text.strip())}자, 최소 {MIN_TEXT_LEN}자)',
        ))

    for field in SCANNED_STR_FIELDS:
        value = data.get(field)
        if isinstance(value, str):
            problems.extend(_scan_forbidden(field, value))

    for field in SCANNED_LIST_FIELDS:
        if field not in data:
            continue
        value = data[field]
        if not isinstance(value, list) or any(not isinstance(x, str) for x in value):
            problems.append((f'type:{field}', f'`{field}` 는 문자열 배열이어야 합니다'))
            continue
        problems.extend(_scan_forbidden(field, '\n'.join(value)))

    return problems


def validate_bytes(
    filename: str,
    raw: bytes,
    *,
    max_file_bytes: int | None = MAX_FILE_BYTES,
) -> list[tuple[str, str]]:
    """파일명과 JSON 내용을 한 번에 검사한다. (code, message) 목록 반환."""
    name = PurePosixPath(filename.replace('\\', '/')).name
    stem = name[:-5] if name.endswith('.json') else name
    if not name.endswith('.json') or not is_valid_video_id(stem):
        return [(
            'bad_filename',
            f'파일명이 유튜브 영상 ID(11자, `[A-Za-z0-9_-]`)가 아닙니다: `{name}`',
        )]

    if max_file_bytes is not None and len(raw) > max_file_bytes:
        return [(
            'too_large',
            f'파일이 너무 큽니다 ({len(raw):,}바이트, 최대 {max_file_bytes:,}바이트)',
        )]

    try:
        text = raw.decode('utf-8')
    except UnicodeDecodeError as exc:
        return [('bad_utf8', f'UTF-8로 읽을 수 없습니다: {exc}')]

    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        return [('bad_json', f'JSON으로 읽을 수 없습니다: {exc}')]

    return validate_record(data)


def path_problem(filename: str) -> str | None:
    """`data/summaries/*.json` (index.json 제외) 밖의 변경을 막는다."""
    if not filename:
        return '파일 경로가 비어 있습니다'
    if any(ord(c) < 32 or ord(c) == 127 for c in filename):
        return '파일 경로에 제어 문자가 있습니다'
    if filename == 'data/summaries/index.json':
        return '`data/summaries/index.json` 은 직접 바꿀 수 없습니다 (머지 뒤 자동 갱신)'
    prefix = 'data/summaries/'
    if not filename.startswith(prefix):
        return f'요약 파일이 아닌 경로가 섞여 있어 자동 머지하지 않습니다: `{filename}`'
    rest = filename[len(prefix):]
    if not rest or '/' in rest or '\\' in rest:
        return f'`data/summaries/` 바로 아래의 파일만 허용합니다: `{filename}`'
    if not rest.endswith('.json'):
        return f'`.json` 파일만 허용합니다: `{filename}`'
    return None


def review_changes(
    changes,
    root,
    *,
    main_dir=None,
    max_file_bytes: int | None = MAX_FILE_BYTES,
) -> ReviewResult:
    """PR 변경 목록 전체를 검수한다.

    main_dir 를 주면 그 디렉터리(현재 main 체크아웃)에 이미 있는 파일도 막는다
    — 베이스가 뒤처져 있어 `added` 로 보여도 main 에 이미 있는 요약은 덮어쓸 수 없다.
    """
    root_path = Path(root)
    main_path = Path(main_dir) if main_dir is not None else None
    problems: list[Problem] = []
    checked = 0
    summary_changes = 0

    for change in changes:
        filename = change.filename
        blocked = path_problem(filename)
        if blocked:
            problems.append(Problem(filename, 'disallowed_path', blocked))
            continue

        if change.status not in ALLOWED_STATUSES:
            problems.append(Problem(
                filename,
                'disallowed_status',
                f'`{change.status}` 변경은 자동 머지하지 않습니다 '
                '(이미 있는 요약은 덮어쓸 수 없고 신규 추가만 허용)',
            ))
            continue

        summary_changes += 1
        if main_path is not None and (main_path / filename).exists():
            problems.append(Problem(
                filename,
                'file_exists',
                f'이미 main 에 있는 요약 파일은 덮어쓸 수 없습니다 (신규 추가만 허용): `{filename}`',
            ))
            continue

        name = PurePosixPath(filename).name
        stem = name[:-5] if name.endswith('.json') else name
        if not is_valid_video_id(stem):
            problems.append(Problem(
                filename,
                'bad_filename',
                f'파일명이 유튜브 영상 ID(11자, `[A-Za-z0-9_-]`)가 아닙니다: `{name}`',
            ))
            continue

        target = root_path / filename
        try:
            target.resolve().relative_to(root_path.resolve())
        except ValueError:
            problems.append(Problem(filename, 'disallowed_path', f'허용된 경로 밖입니다: `{filename}`'))
            continue
        if not target.is_file():
            problems.append(Problem(filename, 'missing_content', '변경된 파일 내용을 불러오지 못했습니다'))
            continue

        checked += 1
        raw = target.read_bytes()
        for code, message in validate_bytes(filename, raw, max_file_bytes=max_file_bytes):
            problems.append(Problem(filename, code, message))

    if summary_changes == 0 and not problems:
        problems.append(Problem('', 'no_files', '변경·추가된 `data/summaries/{영상ID}.json` 파일이 없습니다'))

    return ReviewResult(files_checked=checked, problems=problems)


def read_manifest(path: Path) -> list[Change]:
    """status<TAB>filename<TAB>previous_filename 줄 목록을 읽는다."""
    changes: list[Change] = []
    text = path.read_text(encoding='utf-8')
    for raw in text.split('\n'):
        line = raw.rstrip('\r')
        if not line.strip():
            continue
        parts = line.split('\t')
        status = parts[0].strip()
        filename = parts[1] if len(parts) > 1 else ''
        previous = parts[2] if len(parts) > 2 else ''
        changes.append(Change(status=status, filename=filename, previous_filename=previous))
    return changes


def format_report(result: ReviewResult) -> str:
    if result.ok:
        return f'✅ 요약 PR 검수 통과 — data/summaries/*.json {result.files_checked}개 파일 확인'

    lines = [
        f'❌ 요약 PR 검수 실패 — 고칠 곳 {len(result.problems)}건이 있어 자동 머지하지 않았습니다.',
        '',
    ]
    shown = result.problems[:MAX_REPORT_PROBLEMS]
    for problem in shown:
        prefix = f'`{problem.file}`: ' if problem.file else ''
        lines.append(f'- {prefix}{problem.message}')
    if len(result.problems) > len(shown):
        lines.append(f'- …외 {len(result.problems) - len(shown)}건')
    return '\n'.join(lines)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='방송 요약 PR 검수 (data/summaries/{videoId}.json)')
    parser.add_argument('files', nargs='*', help='검수할 파일 경로 (로컬 모드)')
    parser.add_argument('--manifest', help='PR 변경 파일 TSV (status<TAB>filename<TAB>previous_filename)')
    parser.add_argument('--root', default='.', help='--manifest 때 변경 파일을 내려받은 루트 디렉터리')
    parser.add_argument('--main-dir', help='현재 main 체크아웃 경로 — 여기에 이미 있는 파일은 덮어쓰기로 막는다')
    parser.add_argument('--max-file-bytes', type=int, default=MAX_FILE_BYTES)
    args = parser.parse_args(argv)

    if args.manifest:
        changes = read_manifest(Path(args.manifest))
        result = review_changes(
            changes, Path(args.root), main_dir=args.main_dir, max_file_bytes=args.max_file_bytes,
        )
    else:
        if not args.files:
            parser.error('검수할 파일 또는 --manifest 가 필요합니다')
        problems: list[Problem] = []
        checked = 0
        for raw_path in args.files:
            path = Path(raw_path)
            if not path.is_file():
                problems.append(Problem(raw_path, 'missing_content', '파일을 찾을 수 없습니다'))
                continue
            checked += 1
            for code, message in validate_bytes(
                raw_path.replace('\\', '/'), path.read_bytes(), max_file_bytes=args.max_file_bytes,
            ):
                problems.append(Problem(raw_path, code, message))
        result = ReviewResult(files_checked=checked, problems=problems)

    print(format_report(result))
    return 0 if result.ok else 1


if __name__ == '__main__':
    sys.exit(main())
