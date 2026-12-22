#!/usr/bin/env python3
"""공용 예정 일정(data/schedules.json) 수정·삭제 — schedule-edit.yml 워크플로용.

Cloudflare Pages Function(/api/schedules)이 workflow_dispatch 의 `payload`(base64 JSON)로 넘긴
수정/삭제를 최신 data/schedules.json 에 반영하고, 커밋 메시지를 SCHED_MSG_FILE(기본
/tmp/sched-commit-msg.txt)에 쓴다. 커밋·푸시는 워크플로의 다음 단계가 한다.

payload (JSON, base64):
  {"action":"update","id":"…","date":"YYYY-MM-DD","time":"20:00|미정|…","title":"…",
   "videoId":"11자리|","url":"https://…|","summary":"…"}
  {"action":"delete","id":"…"}
"""
import base64
import binascii
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCHEDULES = ROOT / "data" / "schedules.json"
MSG_FILE = Path(os.environ.get("SCHED_MSG_FILE", "/tmp/sched-commit-msg.txt"))

ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")
TIME_TEXT_RE = re.compile(r"^[0-9A-Za-z\uAC00-\uD7A3 ]{1,8}$")
VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
URL_RE = re.compile(r"^https?://[^\s<>\"']{1,400}$")
YT_URL_RE = re.compile(r"^https?://(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be)/", re.I)
CTRL_RE = re.compile(r"[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]")

MAX_TITLE = 120
MAX_SUMMARY = 1000


class PayloadError(ValueError):
    """잘못된 payload — 워크플로를 실패로 끝낸다."""


def is_real_date(s):
    if not DATE_RE.match(s):
        return False
    y, m, d = int(s[0:4]), int(s[5:7]), int(s[8:10])
    if y < 2000 or y > 2100:
        return False
    try:
        import datetime as _dt
        return _dt.date(y, m, d).isoformat() == s
    except ValueError:
        return False


def youtube_video_id(raw):
    s = str(raw or "").strip()
    if not s:
        return ""
    if VIDEO_ID_RE.match(s):
        return s
    if not YT_URL_RE.match(s):
        return ""
    from urllib.parse import urlparse, parse_qs
    u = urlparse(s)
    host = (u.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    vid = ""
    if host == "youtu.be":
        parts = [p for p in u.path.split("/") if p]
        vid = parts[0] if parts else ""
    else:
        parts = [p for p in u.path.split("/") if p]
        if parts and parts[0] == "watch":
            vid = (parse_qs(u.query).get("v") or [""])[0]
        elif parts and parts[0] in ("live", "shorts", "embed", "v"):
            vid = parts[1] if len(parts) > 1 else ""
    vid = re.sub(r"[^A-Za-z0-9_-]", "", vid or "")
    return vid if VIDEO_ID_RE.match(vid) else ""


def validate(payload):
    if not isinstance(payload, dict):
        raise PayloadError("bad_request")
    action = payload.get("action")
    if action not in ("update", "delete"):
        raise PayloadError("bad_action")
    sid = payload.get("id") if isinstance(payload.get("id"), str) else ""
    if not ID_RE.match(sid):
        raise PayloadError("invalid_id")
    if action == "delete":
        return {"action": "delete", "id": sid}

    def s(k):
        v = payload.get(k)
        return v.strip() if isinstance(v, str) else ""

    date = s("date")
    if not is_real_date(date):
        raise PayloadError("invalid_date")
    time = s("time")
    if time and not TIME_RE.match(time) and not TIME_TEXT_RE.match(time):
        raise PayloadError("invalid_time")
    title = s("title")
    if not title or len(title) > MAX_TITLE or CTRL_RE.search(title) or "<" in title or ">" in title:
        raise PayloadError("invalid_title")
    video_id = s("videoId")
    if video_id and not VIDEO_ID_RE.match(video_id):
        raise PayloadError("invalid_video_id")
    url = s("url")
    if url and (not URL_RE.match(url) or CTRL_RE.search(url)):
        raise PayloadError("invalid_url")
    summary = s("summary")
    if len(summary) > MAX_SUMMARY or CTRL_RE.search(summary) or "<" in summary or ">" in summary:
        raise PayloadError("invalid_summary")
    return {"action": "update", "id": sid, "date": date, "time": time, "title": title,
            "videoId": video_id, "url": url, "summary": summary}


def apply_update(item, v):
    next_item = dict(item)
    next_item["date"] = v["date"]
    next_item["time"] = v["time"]
    next_item["title"] = v["title"]
    next_item["summary"] = v["summary"]
    if v["url"]:
        next_item["url"] = v["url"]
    else:
        next_item.pop("url", None)
    if v["videoId"]:
        next_item["videoId"] = v["videoId"]
    else:
        next_item.pop("videoId", None)
    old_vid = str(item.get("videoId") or "").strip() or youtube_video_id(item.get("url"))
    new_vid = v["videoId"] or youtube_video_id(v["url"])
    if old_vid != new_vid:
        next_item.pop("isLive", None)
        next_item.pop("durationSec", None)
    return next_item


def apply_payload(payload, schedules):
    """schedules 목록을 제자리에서 바꾼다. (changed, message) 를 돌려준다."""
    v = validate(payload)
    idx = -1
    for i, it in enumerate(schedules):
        if isinstance(it, dict) and it.get("id") == v["id"]:
            idx = i
            break
    if idx < 0:
        return False, ""

    if v["action"] == "update":
        item = apply_update(schedules[idx], v)
        if item == schedules[idx]:
            return False, ""
        schedules[idx] = item
        return True, f"fix(schedules): 공용 일정 수정 — {v['title'][:60]}"

    old_title = str(schedules[idx].get("title") or "")[:60]
    del schedules[idx]
    return True, f"fix(schedules): 공용 일정 삭제 — {old_title}"


def decode_payload(b64):
    try:
        raw = base64.b64decode((b64 or "").strip(), validate=True)
    except (binascii.Error, ValueError):
        raise PayloadError("bad_base64")
    try:
        return json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise PayloadError("bad_json")


def main():
    b64 = os.environ.get("SCHED_PAYLOAD_B64", "")
    if not b64.strip():
        print("SCHED_PAYLOAD_B64 가 없습니다.", file=sys.stderr)
        return 1
    try:
        payload = decode_payload(b64)
        if not SCHEDULES.exists():
            raise FileNotFoundError(str(SCHEDULES))
        with open(SCHEDULES, encoding="utf-8") as f:
            schedules = json.load(f)
        if not isinstance(schedules, list):
            print("data/schedules.json 형식이 목록이 아닙니다.", file=sys.stderr)
            return 1
        changed, message = apply_payload(payload, schedules)
    except PayloadError as e:
        print(f"잘못된 payload: {e}", file=sys.stderr)
        return 1

    if not changed:
        print("반영할 변경이 없습니다(이미 없거나 같은 내용).")
        return 0

    with open(SCHEDULES, "w", encoding="utf-8") as f:
        json.dump(schedules, f, ensure_ascii=False, indent=2)
        f.write("\n")
    MSG_FILE.write_text(message, encoding="utf-8")
    print(f"반영: {message}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
