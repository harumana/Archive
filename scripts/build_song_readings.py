#!/usr/bin/env python3
"""곡 검색 읽기 인덱스 생성 — data/setlist-search-index.json

`data/setlists.json` 의 모든 고유 곡명·원곡 아티스트명(한자·가나 포함)에 대해
  - 한국어 한자음 (한자 → 한국 한자음, 예: 平行線 → 평행선)
  - 일본어 독음 (히라가나 + 장음 축약형, 예: へいこうせん → 헤이코우센 / 헤이코센)
  - 한국에서 널리 쓰는 한국어 제목 (data/setlist-ko-titles-full.json, 나루 릴레이 3,633곡)
  - 수동 보정 (scripts/song-reading-overrides.json)
을 담은 경량 맵을 만든다. 앱(src/services/search.js)은 이 파일을 Setlist 진입 시
지연 로드해 곡 카드의 검색 hay 에 읽기를 덧붙인다 — 그래서 한자 곡명이
`평행선`·`헤이코센`·`헤이코우센` 어느 쪽으로도 걸린다.

출력 형식 (최소화):
  {"v":1,"generatedAt":"...","rows":[["平行線","평행선","へいこうせん へいこせん"], ...]}
  rows[i][0] = 원문(곡명 또는 아티스트명)
  rows[i][1] = 한국어 검색 토큰 (공백 구분, 없으면 "")
  rows[i][2] = 가나 독음 변형 (공백 구분, 없으면 "")

사용:
  python3 scripts/build_song_readings.py            # 생성
  python3 scripts/build_song_readings.py --check     # setlists.json 대비 최신인지 확인
  python3 scripts/build_song_readings.py --stats     # 커버리지 통계만

필요 패키지: pykakasi (일본어 독음), hanja (한국 한자음).  pip install pykakasi hanja
"""
import argparse
import json
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SETLISTS = os.path.join(ROOT, 'data', 'setlists.json')
OVERRIDES = os.path.join(HERE, 'song-reading-overrides.json')
NARU_KO = os.path.join(ROOT, 'data', 'setlist-ko-titles-full.json')
NARU_KO_LEGACY = os.path.join(HERE, 'setlist-ko-naru.json')
OUT = os.path.join(ROOT, 'data', 'setlist-search-index.json')

# 나루(릴레이)가 보내온 한국어 의역 제목 — 원제 뒤에 구분자가 붙은 표기
# (예: `夢灯籠 / Dream Lantern`)까지 같은 곡으로 본다.
SEP_CHARS = set('/　(/（[［「『,、:：-―〜~')
# 세트리스트의 트랙 번호 접두(`85. カタオモイ`, `M1. 晩餐歌`, `10.Hello,Worker`)를 떼고 맞춘다.
TRACK_NO_RE = re.compile(r'^\s*(?:[Mm＃#]?\d+)\s*[.)．、:：]\s*')

KANJI_RE = re.compile(r'[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\U00020000-\U0002ffff]')
KANA_RE = re.compile(r'[\u3040-\u30ff\u31f0-\u31ff]')
WS_RE = re.compile(r'\s+')

# 장음 축약: おう/おお → お, うう → う, いい → い  (へいこうせん → へいこせん = 헤이코센)
_OU_ROW = 'おこそとのほもよろごぞどぼぽしょちょじょにょひょみょりょぎょびょぴょ'
_EE_ROW = 'えけせてねへめれげぜでべぺしぇちぇじぇ'


def squeeze(s):
    return WS_RE.sub('', str(s or '')).strip().lower()


def collapse_long_vowels(kana, collapse_e=False):
    """장음 표기를 줄인 독음 변형. 앱이 ー/っ 를 버리므로 모음 연쇄만 줄이면 된다.

    collapse_e=False 이면 おう→お 만 (へいこうせん → へいこせん = 헤이코센),
    True 이면 えい→え 도 함께 (へいこうせん → へこせん) 줄인다.
    """
    out = []
    i = 0
    n = len(kana)
    while i < n:
        c = kana[i]
        if c in 'ーｰ':
            i += 1
            continue
        if i + 1 < n:
            d = kana[i + 1]
            if d == 'う' and c in _OU_ROW:
                out.append(c)
                i += 2
                continue
            if d == 'お' and c in _OU_ROW:
                out.append(c)
                i += 2
                continue
            if collapse_e and d == 'い' and c in _EE_ROW:
                out.append(c)
                i += 2
                continue
            if collapse_e and d == 'え' and c in _EE_ROW:
                out.append(c)
                i += 2
                continue
            if d == 'う' and c in 'うくすつぬふむゆるぐずづぶぷ':
                out.append(c)
                i += 2
                continue
        out.append(c)
        i += 1
    return ''.join(out)


def load_override():
    try:
        with open(OVERRIDES, encoding='utf-8') as f:
            d = json.load(f)
    except FileNotFoundError:
        return {'songs': {}, 'artists': {}}
    return {'songs': d.get('songs') or {}, 'artists': d.get('artists') or {}}


def load_naru_entries():
    """나루 릴레이 한국어 제목 목록 → [{'ja': 원문, 'ko': [한국어 제목, 별칭…]}].

    `data/setlist-ko-titles-full.json`({"songs": [{ja, ko, aliases…}]})을 먼저 읽고,
    없으면 예전 `scripts/setlist-ko-naru.json`(배열)으로 떨어진다.
    """
    for path in (NARU_KO, NARU_KO_LEGACY):
        try:
            with open(path, encoding='utf-8') as f:
                raw = json.load(f)
        except FileNotFoundError:
            continue
        rows = raw.get('songs') if isinstance(raw, dict) else raw
        if isinstance(rows, list):
            return naru_rows_to_entries(rows)
    return []


def naru_rows_to_entries(rows):
    out = []
    for r in rows if isinstance(rows, list) else []:
        if not isinstance(r, dict):
            continue
        ja = str(r.get('ja') or '').strip()
        if not ja:
            continue
        ko = []
        for k in [r.get('ko')] + list(r.get('aliases') or []):
            k = squeeze(k)
            if k and k not in ko:
                ko.append(k)
        out.append({'ja': ja, 'key': squeeze(unicodedata.normalize('NFKC', ja.replace('\u3000', '/'))), 'ko': ko})
    return out


def naru_map_of(entries):
    """정규화 원제 → 첫 항목. 같은 원문이 여러 번 나오면 하나로 묶는다(문자만 다른 표기는 따로 남긴다)."""
    out = {}
    for e in entries:
        slot = out.setdefault(e['key'], {'ja': e['ja'], 'ko': []})
        for k in e['ko']:
            if k not in slot['ko']:
                slot['ko'].append(k)
    return out


def naru_ko_by_text(texts, entries):
    """원제와 트랙 번호·구분자만 다른 세트리스트 표기까지 같은 한국어 제목을 붙인다."""
    naru = naru_map_of(entries)
    out = {}
    for nj, slot in naru.items():
        for t in texts:
            nt = squeeze(unicodedata.normalize('NFKC', str(t).replace('\u3000', '/')))
            bare = TRACK_NO_RE.sub('', nt)
            if nt == nj or bare == nj or (nt.startswith(nj) and len(nt) > len(nj) and nt[len(nj)] in SEP_CHARS):
                arr = out.setdefault(t, [])
                for k in slot['ko']:
                    if k not in arr:
                        arr.append(k)
    return out


def collect_texts():
    with open(SETLISTS, encoding='utf-8') as f:
        d = json.load(f)
    titles, artists = set(), set()
    for songs in (d.get('videos') or {}).values():
        for s in songs or []:
            t = str((s or {}).get('title') or '').strip()
            o = str((s or {}).get('orig') or '').strip()
            if t:
                titles.add(t)
            if o:
                artists.add(o)
    return titles, artists


def build():
    try:
        import pykakasi
        import hanja
    except ImportError as e:  # pragma: no cover - CI 안내용
        sys.exit(f'필요 패키지가 없습니다: {e.name}.  pip install pykakasi hanja')

    ov = load_override()
    kks = pykakasi.kakasi()
    titles, artists = collect_texts()

    ka_cache = {}
    han_cache = {}

    def kana_of(text):
        if text in ka_cache:
            return ka_cache[text]
        try:
            out = ''.join(x.get('hira') or '' for x in kks.convert(text))
        except Exception:
            out = ''
        ka_cache[text] = out
        return out

    def hanja_of(text):
        if text in han_cache:
            return han_cache[text]
        try:
            out = hanja.translate(text, 'substitution')
        except Exception:
            out = ''
        han_cache[text] = out
        return out

    def row_for(text, override, extra_ko=None):
        ko = []
        kana = []
        for k in (override or {}).get('kana') or []:
            k = squeeze(k)
            if k:
                kana.append(k)
        auto = squeeze(kana_of(text))
        if auto and auto != squeeze(text) and auto not in kana:
            kana.append(auto)
        for k in (override or {}).get('ko') or []:
            k = squeeze(k)
            if k and k not in ko:
                ko.append(k)
        for k in extra_ko or []:
            k = squeeze(k)
            if k and k not in ko:
                ko.append(k)

        if KANJI_RE.search(text):
            sub = squeeze(hanja_of(text))
            # 한자음이 섞인 원문(가나는 그대로) — 앱이 가나를 한글로 옮겨 함께 검색한다.
            if sub and sub != squeeze(text) and sub not in ko:
                ko.append(sub)

        variants = []
        for k in kana:
            variants.append(k)
            for col in (collapse_long_vowels(k), collapse_long_vowels(k, True)):
                if col and col != k:
                    variants.append(col)
        seen, kana_out = set(), []
        for k in variants:
            if k not in seen:
                seen.add(k)
                kana_out.append(k)
        return [text, ' '.join(ko), ' '.join(kana_out)]

    entries = load_naru_entries()
    naru_map = naru_ko_by_text(titles | artists, entries)

    rows = []
    for text in sorted(titles):
        rows.append(('song', row_for(text, ov['songs'].get(text), naru_map.get(text))))
    seen_text = set(titles)
    for text in sorted(artists):
        if text in seen_text:  # 곡명과 같은 문자열은 이미 들어 있다
            continue
        rows.append(('artist', row_for(text, ov['artists'].get(text), naru_map.get(text))))
        seen_text.add(text)
    # 나루 목록에만 있는 원제 — 아직 세트리스트에 없어도 나중에 그 곡이 들어오면 바로 걸리게.
    # (문자만 다른 같은 곡 표기도 각각 행을 남긴다 — 카드 제목이 그 표기일 수 있다.)
    for e in entries:
        ja = e['ja']
        if ja in seen_text:
            continue
        rows.append(('naru', row_for(ja, ov['songs'].get(ja), e['ko'])))
        seen_text.add(ja)

    # 한자·가나가 없는 항목(예: Lemon)은 수동 보정이 있을 때만 남긴다.
    # 가나뿐인 제목은 원문에 이미 가나가 있어 앱이 그대로 한글로 옮겨 검색하므로,
    # 장음 축약형처럼 새로 얻는 읽기가 있을 때만 싣는다.
    kept = []
    for kind, r in rows:
        text, ko, kana = r
        base = squeeze(text)
        extra_kana = [k for k in kana.split() if k and k != base]
        if KANJI_RE.search(text) or ko or extra_kana:
            kept.append([text, ko, ' '.join(extra_kana) if not KANJI_RE.search(text) else kana])

    kept.sort(key=lambda r: r[0])
    data = {
        'v': 1,
        'generatedAt': __import__('datetime').datetime.now().astimezone().isoformat(timespec='seconds'),
        'note': 'setlists.json 고유 곡명·원곡명의 한국어 한자음·일본어 독음 검색 인덱스. build_song_readings.py 로 생성.',
        'rows': kept,
    }
    return data, (titles, artists)


def coverage(data, texts):
    titles, artists = texts
    need = [t for t in titles if KANJI_RE.search(t)]
    rowmap = {r[0]: r for r in data['rows']}
    miss_ko = [t for t in need if not (rowmap.get(t) or ['', '', ''])[1]]
    miss_kana = [t for t in need if not (rowmap.get(t) or ['', '', ''])[2]]
    na = [a for a in artists if KANJI_RE.search(a)]
    miss_a_ko = [a for a in na if not (rowmap.get(a) or ['', '', ''])[1]]
    miss_a_kana = [a for a in na if not (rowmap.get(a) or ['', '', ''])[2]]
    pct = lambda a, b: f'{100.0 * (b - len(a)) / b:.1f}%' if b else '—'
    print(f'한자 곡명 {len(need)}개 — 한국어 읽기 {pct(miss_ko, len(need))}, 일본어 독음 {pct(miss_kana, len(need))}')
    print(f'한자 아티스트 {len(na)}개 — 한국어 읽기 {pct(miss_a_ko, len(na))}, 일본어 독음 {pct(miss_a_kana, len(na))}')
    for label, arr in (('곡명 한국어 없음', miss_ko), ('곡명 독음 없음', miss_kana),
                       ('아티스트 한국어 없음', miss_a_ko), ('아티스트 독음 없음', miss_a_kana)):
        if arr:
            print(f'  {label}: {len(arr)} — {arr[:8]}')


def write_index(data=None):
    """인덱스를 파일로 쓴다(수집 스크립트에서도 부른다). 곡 목록이 그대로면 파일을 건드리지 않는다."""
    if data is None:
        data, _ = build()
    try:
        with open(OUT, encoding='utf-8') as f:
            if (json.load(f).get('rows') or []) == data['rows']:
                return OUT
    except Exception:
        pass
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    return OUT


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true', help='setlists.json 과 인덱스가 같은 곡 집합인지 확인')
    ap.add_argument('--stats', action='store_true', help='커버리지 통계만 출력')
    ap.add_argument('--quiet', action='store_true')
    args = ap.parse_args()

    data, texts = build()

    if args.check:
        try:
            with open(OUT, encoding='utf-8') as f:
                cur = json.load(f)
        except FileNotFoundError:
            print('인덱스가 없습니다 — build_song_readings.py 를 실행하세요.')
            return 1
        cur_set = {r[0] for r in cur.get('rows') or []}
        new_set = {r[0] for r in data['rows']}
        missing = sorted(new_set - cur_set)
        extra = sorted(cur_set - new_set)
        if missing or extra:
            print(f'인덱스가 오래됐습니다 — 새 항목 {len(missing)}개, 사라진 항목 {len(extra)}개')
            for t in missing[:10]:
                print('  +', t)
            return 1
        print(f'인덱스 최신 — {len(cur_set)}개 항목')
        return 0

    if args.stats:
        try:
            with open(OUT, encoding='utf-8') as f:
                cur = json.load(f)
        except FileNotFoundError:
            cur = data
        coverage(cur, texts)
        return 0

    write_index(data)
    if not args.quiet:
        print(f'{os.path.relpath(OUT, ROOT)} — {len(data["rows"])}개 항목, {os.path.getsize(OUT) / 1024:.0f}KB')
    coverage(data, texts)
    return 0


if __name__ == '__main__':
    sys.exit(main())
