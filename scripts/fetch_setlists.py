#!/usr/bin/env python3
"""Fetch missing singing-stream setlists from Holodex (?c=1: songs -> description -> comments) into data/setlists.json."""
import os, sys, json, glob, re, time, urllib.request
from datetime import datetime, timezone, timedelta

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SETLIST_PATH = os.path.join(BASE, "data", "setlists.json")
CHANNELS_DIR = os.path.join(BASE, "data", "channels")

CH_TO_MEMBERS = {
    "mana": ["緋八マナ"], "haru": ["甲斐田晴"], "taiga": ["神永タイガ"], "sunny": ["Sonny Brisko"],
    "kanae": ["叶"], "kanato": ["風楽奏斗"], "seraph": ["セラフ・ダズルガーデン"], "kuzuha": ["葛葉"],
    "isumi": ["城瀬いすみ"], "yuno": ["篠宮ゆの"], "reo": ["皇れお"], "ryuichiro": ["山田龍一郎"],
    "chronoir": ["叶", "葛葉"], "facs": ["リュール", "ロビュスト"], "rhyzygy": ["神永タイガ", "山田龍一郎"],
    "voltaction": ["風楽奏斗", "渡会雲雀", "四季凪アキラ", "セラフ・ダズルガーデン"],
    "vdlz": ["弦月藤士郎", "長尾景", "甲斐田晴"], "rofmao": ["加賀美ハヤト", "剣持刀也", "不破湊", "甲斐田晴"],
    "oriens": ["佐伯イッテツ", "赤城ウェン", "宇佐美リト", "緋八マナ"],
    "speciale": ["七瀬すず菜", "早乙女ベリー", "雲母たまこ", "酒寄颯馬", "渚トラウト"],
    "splare": ["城瀬いすみ", "皇れお", "篠宮ゆの", "花籠つばさ"], "skm": ["北見遊征", "榊ネス", "魁星"],
}

TS_RE = re.compile(r'(?:^|\s)(\d{1,2}:)?(\d{1,2}):(\d{2})(?:\s|$|[-–—/|])')

def to_sec(h, m, s):
    return (int(h[:-1]) * 3600 if h else 0) + int(m) * 60 + int(s)

def parse_ts_lines(text):
    rows = []
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line: continue
        m = re.search(r'(?:^|[^\d:])((\d{1,2}):)?(\d{1,2}):(\d{2})(?!\d)', line)
        if not m: continue
        sec = (int(m.group(2)) * 3600 if m.group(2) else 0) + int(m.group(3)) * 60 + int(m.group(4))
        after = line[m.end():].strip(" -–—/|·・:：】」)[]")
        if not after or re.match(r'^(?:配信開始|開始|OP|ED|雑談|休憩|告知|終わり|待機|あいさつ|挨拶|おわり)$', after, re.I):
            continue
        title, orig = after, ""
        if " / " in after:
            p = after.split(" / ", 1)
            title, orig = p[0].strip(), p[1].strip()
        elif " - " in after:
            p = after.split(" - ", 1)
            title, orig = p[0].strip(), p[1].strip()
        rows.append({"title": title, "orig": orig, "start": sec})
    if len(rows) < 2:
        return []
    for i in range(len(rows) - 1):
        if rows[i+1]["start"] > rows[i]["start"]:
            rows[i]["end"] = rows[i+1]["start"]
    return rows

def main():
    key = os.environ.get("HOLODEX_API_KEY", "")
    if not key:
        print("[fetch_setlists] HOLODEX_API_KEY missing", file=sys.stderr)
        sys.exit(1)

    sl = json.load(open(SETLIST_PATH, encoding="utf-8"))
    existing = set(sl["videos"].keys())
    members = list(sl["members"])

    def m_idx(ja):
        if ja not in members:
            members.append(ja)
        return members.index(ja)

    cands = {}
    for p in sorted(glob.glob(os.path.join(CHANNELS_DIR, "*.json"))):
        d = json.load(open(p, encoding="utf-8"))
        ch = d.get("id", "")
        for it in d.get("items", []):
            vid = it.get("id", "")
            if not vid or vid in existing: continue
            t = it.get("title", "")
            if "メン限" in t or "メンバー限定" in t: continue
            if re.search(r'歌枠|カラオケ|歌リレー|歌い続ける|100曲|50曲|30曲|20曲|karaoke|singing', t, re.I) and not re.search(r'歌ってみた|切り抜き|Shorts|#shorts|朝活|雑談|スパチャ|すぱちゃ|振り返り|同時視聴|Rain World', t, re.I):
                cands[vid] = (ch, it)

    added_vids, added_songs = 0, 0
    for vid, (ch, it) in cands.items():
        try:
            req = urllib.request.Request(f"https://holodex.net/api/v2/videos/{vid}?c=1", headers={"X-APIKEY": key, "User-Agent": "Mozilla/5.0"})
            hd = json.loads(urllib.request.urlopen(req, timeout=15).read().decode())
        except Exception as e:
            print(f"  [err] {vid}: {e}")
            continue

        raw_t = it.get("title") or hd.get("title") or ""
        # Base members from title / guests / channel
        base_m = []
        UNITS = {'すぷれあ','VOLTACTION','VΔLZ','ROF-MAO','ChroNoiR','Oriens','Speciale','3SKM','RhyZyGy','FAC2RS'}
        for nm in members:
            if nm in UNITS: continue
            short = nm.replace("・", "").replace(" ", "")
            if nm in raw_t or (len(short) >= 2 and short in raw_t.replace(" ", "")):
                if nm not in base_m: base_m.append(nm)
        for g in (it.get("guests") or []):
            for nm in CH_TO_MEMBERS.get(g, []):
                if nm not in base_m: base_m.append(nm)
        if not base_m and ch in CH_TO_MEMBERS:
            base_m = list(CH_TO_MEMBERS[ch])
        base_idxs = sorted(set(m_idx(nm) for nm in base_m))

        parsed = []
        src = ""
        if hd.get("songs"):
            src = "holodex"
            for s in hd["songs"]:
                row = {"title": s.get("name",""), "orig": s.get("original_artist","") or "", "start": int(s.get("start") or 0), "m": base_idxs}
                if s.get("end"): row["end"] = int(s["end"])
                if row["title"]: parsed.append(row)
        else:
            desc_rows = parse_ts_lines(hd.get("description", ""))
            if desc_rows:
                src = "desc"
                for r in desc_rows: r["m"] = base_idxs
                parsed = desc_rows
            else:
                for c in (hd.get("comments") or []):
                    c_rows = parse_ts_lines(c.get("message", ""))
                    if len(c_rows) >= 3:
                        src = "comment"
                        for r in c_rows: r["m"] = base_idxs
                        parsed = c_rows
                        break

        if parsed and base_idxs:
            sl["videos"][vid] = parsed
            sl["meta"][vid] = {"d": it.get("date",""), "t": raw_t}
            added_vids += 1
            added_songs += len(parsed)
            print(f"  + {vid} [{src}] {len(parsed)}곡 — {raw_t[:45]}")
        time.sleep(0.15)

    if added_vids:
        sl["members"] = members
        sl["videoCount"] = len(sl["videos"])
        sl["songCount"] = sum(len(v) for v in sl["videos"].values())
        sl["generatedAt"] = datetime.now(timezone(timedelta(hours=9))).isoformat(timespec="seconds")
        with open(SETLIST_PATH, "w", encoding="utf-8") as f:
            json.dump(sl, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Done: +{added_vids} videos / +{added_songs} songs (total {sl['songCount']} songs / {sl['videoCount']} videos)")

if __name__ == "__main__":
    main()
