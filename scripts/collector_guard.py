#!/usr/bin/env python3
"""수집기 저장 가드 — 채널 JSON을 덮어쓰기 전에 스키마와 급감을 확인한다.

한 번의 잘못된 실행(빈 응답, 부분 실패, 상류 데이터 교체)이 몇 달치 수집분을
0건이나 몇 %로 덮어써 버리는 사고를 막는다. 저장 직전에 두 가지를 본다.

1. 스키마 — `items` 가 리스트이고, 각 항목이 `id`·`title`·`date` 를 비어 있지 않게 가진다.
   (`date` 는 YYYY-MM-DD 형식까지 확인한다.)
2. 급감 — 기존 파일에 5건 이상 있었는데 새 결과가 0건이거나, 기존 대비 50% 초과로 줄었다.

걸리면 그 파일은 **쓰지 않고** 경고를 남긴다(GitHub Actions 에서는 `::warning::`
어노테이션 + 실행 요약). 나머지 채널은 정상적으로 저장되므로 수집이 통째로 멈추지는 않는다.
의도적으로 다시 만드는 경우(예: build_data.py 로 전량 재생성)에는 `allow_shrink=True`
또는 `--force` 로 통과시킨다.

사용
  from collector_guard import save_guarded
  ok = save_guarded(path, doc, channel_id=cid, write=lambda p, o: save_json(p, o, compact=True))

테스트
  python3 scripts/test_collector_guard.py
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

# 기존 파일이 이만큼은 있어야 '급감'을 따진다. 작은 파일은 정상적으로도 0건이 될 수 있다.
MIN_BASELINE_ITEMS = 5

# 기존 대비 이 비율보다 적게 남으면 차단한다 (0.5 = 50% 초과 감소).
MAX_SHRINK_RATIO = 0.5

REQUIRED_FIELDS = ('id', 'title', 'date')

DATE_RE = re.compile(r'^\d{4}-\d{2}-\d{2}$')

# 한 파일에서 보고할 스키마 문제 개수 상한 (로그가 길어지지 않게)
MAX_PROBLEMS_SHOWN = 5


class GuardBlocked(Exception):
    """가드가 저장을 막았다."""

    def __init__(self, channel_id, reasons):
        self.channel_id = channel_id
        self.reasons = list(reasons)
        super().__init__(f'{channel_id}: ' + '; '.join(self.reasons))


def in_actions():
    return os.environ.get('GITHUB_ACTIONS') == 'true'


def warn(message):
    """경고를 남긴다. Actions 실행에서는 어노테이션·요약에 함께 뜬다."""
    line = f'수집기 가드: {message}'
    if in_actions():
        print(f'::warning title=수집기 가드::{message}')
        summary = os.environ.get('GITHUB_STEP_SUMMARY')
        if summary:
            try:
                with open(summary, 'a', encoding='utf-8') as f:
                    f.write(f'- ⚠️ {message}\n')
            except OSError:
                pass
    else:
        print(f'[guard] {line}', file=sys.stderr)


def load_items(path):
    """저장된 채널 파일의 items 를 읽는다. 없거나 깨졌으면 None."""
    try:
        with open(path, encoding='utf-8') as f:
            doc = json.load(f)
    except (OSError, ValueError):
        return None
    items = doc.get('items') if isinstance(doc, dict) else None
    return items if isinstance(items, list) else None


def item_problems(items):
    """items 스키마 문제를 문자열 목록으로 돌려준다. 문제 없으면 빈 목록."""
    if not isinstance(items, list):
        return [f'items 가 리스트가 아니다 (got {type(items).__name__})']
    problems = []
    for i, item in enumerate(items):
        if not isinstance(item, dict):
            problems.append(f'[{i}] 항목이 객체가 아니다')
        else:
            for field in REQUIRED_FIELDS:
                value = item.get(field)
                if not isinstance(value, str) or not value.strip():
                    problems.append(f'[{i}] {field} 없음 (id={item.get("id")!r})')
                    break
            else:
                if not DATE_RE.match(item['date'].strip()):
                    problems.append(f'[{i}] date 형식이 YYYY-MM-DD 가 아니다 ({item["date"]!r})')
        if len(problems) >= MAX_PROBLEMS_SHOWN:
            problems.append('… 그 외 생략')
            break
    return problems


def shrink_reason(existing_items, new_items):
    """급감 사유 문자열. 정상 범위면 None."""
    existing = len(existing_items or [])
    new = len(new_items or [])
    if existing < MIN_BASELINE_ITEMS:
        return None
    if new == 0:
        return f'기존 {existing}건 → 새 결과 0건 (덮어쓰면 전부 사라짐)'
    if new < existing * MAX_SHRINK_RATIO:
        return (f'기존 {existing}건 → 새 결과 {new}건 '
                f'({(1 - new / existing) * 100:.0f}% 감소, 기준 {int(MAX_SHRINK_RATIO * 100)}% 초과)')
    return None


def check_write(existing_items, new_items, *, channel_id='', allow_shrink=False, allow_empty=False):
    """저장해도 되는지 판단한다. 막아야 하면 사유 목록, 통과면 빈 목록."""
    reasons = []

    problems = item_problems(new_items)
    if problems:
        reasons.append('스키마 위반 — ' + ', '.join(problems))

    new_count = len(new_items) if isinstance(new_items, list) else 0
    existing_count = len(existing_items or [])

    if new_count == 0 and not allow_empty:
        if existing_count:
            reasons.append(f'빈 결과 — 기존 {existing_count}건을 지울 수 없다')
        else:
            reasons.append('빈 결과 — 저장할 항목이 없다')

    if not allow_shrink:
        reason = shrink_reason(existing_items, new_items)
        if reason:
            reasons.append(reason)

    return reasons


def save_guarded(path, doc, *, channel_id='', write=None, allow_shrink=False,
                 allow_empty=False, label=None):
    """가드를 통과할 때만 doc 을 path 에 쓴다. 썼으면 True, 막았으면 False.

    write(path, doc) 를 주면 그 함수로 저장한다(스크립트마다 있던 save_json 재사용).
    """
    path = Path(path)
    name = label or channel_id or path.name
    existing_items = load_items(path)
    new_items = doc.get('items') if isinstance(doc, dict) else None

    reasons = check_write(existing_items, new_items,
                          channel_id=name, allow_shrink=allow_shrink, allow_empty=allow_empty)
    if reasons:
        for reason in reasons:
            warn(f'저장 중단 — {reason}')
        return False

    if write is None:
        def write(p, o):
            p.parent.mkdir(parents=True, exist_ok=True)
            with open(p, 'w', encoding='utf-8') as f:
                json.dump(o, f, ensure_ascii=False, separators=(',', ':'))
    write(path, doc)
    return True
