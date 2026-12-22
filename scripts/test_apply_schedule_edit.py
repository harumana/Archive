"""apply_schedule_edit.py 테스트 — workflow_dispatch payload 검증·적용.

Run: npm test  (python3 scripts/test_apply_schedule_edit.py)
"""
import base64
import json
import os
import tempfile
import unittest
from pathlib import Path

import apply_schedule_edit as ase


def b64(obj):
    return base64.b64encode(json.dumps(obj, ensure_ascii=False).encode("utf-8")).decode("ascii")


BASE = [
    {
        "id": "sched_20261223_2000_taiga_sf6", "ch": "taiga", "targets": ["taiga"],
        "date": "2026-12-23", "time": "20:00", "title": "제6회 밀리시라 스파6 챌린지",
        "summary": "12/23(수) 20:00 출연", "matchKeywords": ["スト６"],
        "url": "https://www.youtube.com/live/lW-NJl2AYPQ", "videoId": "lW-NJl2AYPQ",
        "isLive": True, "durationSec": 3600, "kind": "etc", "isCustom": True, "isSchedule": True,
    },
    {
        "id": "sched_20261231_2000_nijigaku24", "ch": "mana", "date": "2026-12-31",
        "time": "20:00", "title": "학원24시 체육제", "summary": "송년 방송",
        "kind": "event", "isCustom": True, "isSchedule": True,
    },
]


class ValidateTest(unittest.TestCase):
    def test_delete_ok(self):
        v = ase.validate({"action": "delete", "id": "sched_x"})
        self.assertEqual(v, {"action": "delete", "id": "sched_x"})

    def test_update_ok(self):
        v = ase.validate({"action": "update", "id": "sched_x", "date": "2026-12-24", "time": "미정",
                          "title": " 제목 ", "videoId": "lW-NJl2AYPQ", "url": "https://youtu.be/lW-NJl2AYPQ",
                          "summary": " 메모 ", "ch": "hacked"})
        self.assertEqual(v["title"], "제목")
        self.assertEqual(v["summary"], "메모")
        self.assertNotIn("ch", v)

    def test_bad_values(self):
        base = {"action": "update", "id": "sched_x", "date": "2026-12-24", "time": "20:00", "title": "ok"}
        for patch, code in [
            ({"action": "nope"}, "bad_action"),
            ({"id": "bad id"}, "invalid_id"),
            ({"date": "2026-02-31"}, "invalid_date"),
            ({"time": "25:00"}, "invalid_time"),
            ({"title": "   "}, "invalid_title"),
            ({"title": "a < b"}, "invalid_title"),
            ({"videoId": "short"}, "invalid_video_id"),
            ({"url": "javascript:alert(1)"}, "invalid_url"),
            ({"summary": "가" * 1001}, "invalid_summary"),
        ]:
            body = dict(base)
            body.update(patch)
            with self.assertRaises(ase.PayloadError) as cm:
                ase.validate(body)
            self.assertEqual(str(cm.exception), code, patch)

    def test_bad_base64(self):
        with self.assertRaises(ase.PayloadError):
            ase.decode_payload("@@@notb64")


class ApplyTest(unittest.TestCase):
    def payload(self, **kw):
        p = {"action": "update", "id": BASE[0]["id"], "date": "2026-12-24", "time": "21:30",
             "title": "새 제목", "videoId": "abcdefghijk", "url": "https://youtu.be/abcdefghijk", "summary": "새 메모"}
        p.update(kw)
        return p

    def test_update_replaces_fields_and_keeps_rest(self):
        items = json.loads(json.dumps(BASE))
        changed, msg = ase.apply_payload(self.payload(), items)
        self.assertTrue(changed)
        self.assertIn("공용 일정 수정", msg)
        it = items[0]
        self.assertEqual((it["date"], it["time"], it["title"], it["summary"]), ("2026-12-24", "21:30", "새 제목", "새 메모"))
        self.assertEqual(it["videoId"], "abcdefghijk")
        self.assertEqual(it["ch"], "taiga")
        self.assertEqual(it["targets"], ["taiga"])
        self.assertEqual(it["matchKeywords"], ["スト６"])
        self.assertNotIn("isLive", it)
        self.assertNotIn("durationSec", it)

    def test_same_video_keeps_live_state(self):
        items = json.loads(json.dumps(BASE))
        changed, _ = ase.apply_payload(self.payload(videoId="lW-NJl2AYPQ", url="https://www.youtube.com/live/lW-NJl2AYPQ"), items)
        self.assertTrue(changed)
        self.assertTrue(items[0]["isLive"])
        self.assertEqual(items[0]["durationSec"], 3600)

    def test_empty_link_removes_keys(self):
        items = json.loads(json.dumps(BASE))
        changed, _ = ase.apply_payload(self.payload(videoId="", url="", title=BASE[0]["title"], summary=BASE[0]["summary"],
                                                    date=BASE[0]["date"], time=BASE[0]["time"]), items)
        self.assertTrue(changed)
        self.assertNotIn("url", items[0])
        self.assertNotIn("videoId", items[0])
        self.assertNotIn("isLive", items[0])

    def test_noop_is_unchanged(self):
        items = json.loads(json.dumps(BASE))
        changed, msg = ase.apply_payload(self.payload(videoId="lW-NJl2AYPQ", url="https://www.youtube.com/live/lW-NJl2AYPQ",
                                                      title=BASE[0]["title"], summary=BASE[0]["summary"],
                                                      date=BASE[0]["date"], time=BASE[0]["time"]), items)
        self.assertFalse(changed)
        self.assertEqual(msg, "")

    def test_missing_id(self):
        items = json.loads(json.dumps(BASE))
        changed, msg = ase.apply_payload(self.payload(id="sched_gone"), items)
        self.assertFalse(changed)
        self.assertEqual(len(items), 2)

    def test_delete(self):
        items = json.loads(json.dumps(BASE))
        changed, msg = ase.apply_payload({"action": "delete", "id": BASE[1]["id"]}, items)
        self.assertTrue(changed)
        self.assertIn("공용 일정 삭제", msg)
        self.assertEqual([x["id"] for x in items], [BASE[0]["id"]])


class MainTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        (root / "data").mkdir()
        self.sched = root / "data" / "schedules.json"
        self.sched.write_text(json.dumps(BASE, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        self.msg = root / "msg.txt"
        self._old_sched, self._old_msg = ase.SCHEDULES, ase.MSG_FILE
        ase.SCHEDULES, ase.MSG_FILE = self.sched, self.msg

    def tearDown(self):
        ase.SCHEDULES, ase.MSG_FILE = self._old_sched, self._old_msg
        os.environ.pop("SCHED_PAYLOAD_B64", None)
        self.tmp.cleanup()

    def test_main_update(self):
        os.environ["SCHED_PAYLOAD_B64"] = b64({
            "action": "update", "id": BASE[0]["id"], "date": "2026-12-24", "time": "21:30",
            "title": "새 제목", "videoId": "", "url": "", "summary": "새 메모"})
        self.assertEqual(ase.main(), 0)
        saved = json.loads(self.sched.read_text(encoding="utf-8"))
        self.assertEqual(saved[0]["title"], "새 제목")
        self.assertEqual(saved[1]["title"], BASE[1]["title"])
        self.assertIn("공용 일정 수정 — 새 제목", self.msg.read_text(encoding="utf-8"))
        # 파일 끝 개행 · 기존 포맷 유지
        self.assertTrue(self.sched.read_text(encoding="utf-8").endswith("}\n]\n"))

    def test_main_delete(self):
        os.environ["SCHED_PAYLOAD_B64"] = b64({"action": "delete", "id": BASE[0]["id"]})
        self.assertEqual(ase.main(), 0)
        saved = json.loads(self.sched.read_text(encoding="utf-8"))
        self.assertEqual(len(saved), 1)
        self.assertIn("공용 일정 삭제", self.msg.read_text(encoding="utf-8"))

    def test_main_no_payload(self):
        os.environ.pop("SCHED_PAYLOAD_B64", None)
        self.assertEqual(ase.main(), 1)

    def test_main_bad_payload(self):
        os.environ["SCHED_PAYLOAD_B64"] = b64({"action": "hack", "id": "x"})
        self.assertEqual(ase.main(), 1)

    def test_main_missing_id_no_write(self):
        before = self.sched.read_text(encoding="utf-8")
        os.environ["SCHED_PAYLOAD_B64"] = b64({"action": "delete", "id": "sched_gone"})
        self.assertEqual(ase.main(), 0)
        self.assertEqual(self.sched.read_text(encoding="utf-8"), before)
        self.assertFalse(self.msg.exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
