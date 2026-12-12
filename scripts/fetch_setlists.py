#!/usr/bin/env python3
"""Fetch missing singing-stream setlists from Holodex (?c=1: songs -> description -> comments) into data/setlists.json.

── 저장 전 자동 필터 (v2.2.18) ────────────────────────────────────────────────
1) 잡담 챕터 차단 — `orig`(원곡)가 비어 있는데
   · 잡담 키워드(雑談·質問コーナー·挨拶·告知·休憩·トーク·Q&A·chat …)가 제목에 있거나
   · 문장처럼 긴 제목(30자 이상 또는 5낱말 이상)이거나
   · 구간 길이가 15초 미만 / 900초 초과인 행은 노래가 아니므로 버린다.
   또 한 영상의 모든 행이 `orig` 없이 문장형 제목뿐이면(유튜브 챕터를 그대로 긁은 경우)
   그 영상 자체를 버린다.
2) 남의 솔로 커버 차단 — 영상 원제목이 '다른 라이버 한 명'의 커버/MV/댄스 영상인데
   우리 채널 라이버(또는 m 목록 멤버) 이름이 하나도 없으면 그 영상을 통째로 건너뛴다.
3) 합방·3D 곡별 가수 판별 — 곡 제목 괄호 속 가수 표기를 파싱해, 대상 멤버가 아닌
   다른 라이버의 솔로곡이면 그 곡만 뺀다. (듀엣·합창은 남긴다)
4) 저장 전 `start` 초 오름차순 정렬 + 제목 뒤 `(가수명)`·`[3D Live]` 꼬리표 정리
   (가수는 `singers` 필드로 옮긴다 — 앱이 원곡 아래에 그대로 보여준다)
5) 연주 방송 수집 (v2.2.20) — `歌枠` 말고도 제목에 🎻·🎹·🎸·演奏·弾き語り·弾いてみた·
   ピアノ·バイオリン·アコギ 가 있는 연주·아사카츠 방송도 후보에 넣는다. 이쪽은 댓글·설명에
   잡담 타임스탬프가 많으므로 **Holodex `songs` 만** 쓰고 설명·댓글은 읽지 않는다.

사용법
  HOLODEX_API_KEY=... python3 scripts/fetch_setlists.py            # 새 노래방 영상 수집
  HOLODEX_API_KEY=... python3 scripts/fetch_setlists.py --dry-run  # 확인만
  python3 scripts/fetch_setlists.py --recheck                       # 이미 저장된 세트리스트에 필터 재적용
"""
import os, sys, json, glob, re, time, urllib.request, urllib.error
from datetime import datetime, timezone, timedelta

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SETLIST_PATH = os.path.join(BASE, "data", "setlists.json")
CHANNELS_DIR = os.path.join(BASE, "data", "channels")
CHANNELS_JSON = os.path.join(BASE, "data", "channels.json")
LIVERS_JSON = os.path.join(BASE, "data", "nijisanji-livers.json")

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

UNITS = {'すぷれあ', 'VOLTACTION', 'VΔLZ', 'ROF-MAO', 'ChroNoiR', 'Oriens', 'Speciale', '3SKM',
         'RhyZyGy', 'FAC2RS', '게이머즈', '학생회', '외부 출연'}

TS_RE = re.compile(r'(?:^|\s)(\d{1,2}:)?(\d{1,2}):(\d{2})(?:\s|$|[-–—/|])')

# ── 필터 1: 잡담 챕터 ──────────────────────────────────────────────
CHAT_WORDS = [
    '雑談', '잡담', '質問コーナー', '質問', 'お便り', '告知', '自己紹介', '休憩', '待機',
    'フリートーク', 'トーク', 'talk', 'chat', 'chitchat', 'q&a', 'qa', 'opening',
    'ending', 'announcement', 'greeting', 'superchat', 'スパチャ', 'donation', 'thanks',
    'thank you', '感想', '振り返り', 'おまけ', '乾杯', '待って',
]
CHAT_RE = re.compile('|'.join(re.escape(w) for w in CHAT_WORDS), re.I)
# 제목이 이것뿐일 때만 잡담으로 보는 약한 낱말 (노래 제목에 흔히 들어가는 말)
CHATTY_ONLY = {'挨拶', 'あいさつ', '開始', '終わり', 'おわり', 'intro', 'introduction', 'opening',
               'お知らせ', 'おしらせ', '宣伝', '告知', 'break'}
SENTENCE_MIN_LEN = 30      # 이보다 긴 제목은 문장형으로 본다
SENTENCE_MIN_WORDS = 5     # 또는 낱말 5개 이상
MIN_SEG_SEC = 15           # 15초 미만 = 노래 구간이 아니다
MAX_SEG_SEC = 900          # 15분 초과 = 노래 한 곡이 아니다

# ── 후보 판별 (v2.2.20) ─────────────────────────────────────────────
# 연주·아사카츠 방송은 제목에 🎻·🎹·🎸·演奏·弾き語り·弾いてみた·ピアノ·バイオリン·アコギ 가
# 있는 경우도 후보에 넣는다. 이런 토크·연주 방송은 설명·댓글에 잡담 타임스탬프가 많으므로
# Holodex songs 만 쓰고 설명·댓글 파싱은 타지 않는다 (songs_only).
KARAOKE_RE = re.compile(r'歌枠|カラオケ|歌リレー|歌い続ける|100曲|50曲|30曲|20曲|karaoke|singing', re.I)
KARAOKE_SKIP_RE = re.compile(
    r'歌ってみた|切り抜き|Shorts|#shorts|朝活|雑談|スパチャ|すぱちゃ|振り返り|同時視聴|Rain World', re.I)
PERF_RE = re.compile(r'🎻|🎹|🎸|演奏|弾き語り|弾いてみた|ピアノ|バイオリン|ヴァイオリン|アコギ')
PERF_SKIP_RE = re.compile(r'歌ってみた|#shorts|Shorts|同時視聴|Rain World', re.I)
TALK_RE = re.compile(r'朝活|雑談|振り返り', re.I)
SHORT_SEC = 65          # 이하 = 쇼츠·클립 (앱 isShort 과 같은 기준)

# ── 필터 2: 남의 솔로 커버 ─────────────────────────────────────────
COVER_SIGNAL_RE = re.compile(
    r'歌ってみた|歌って踊ってみた|踊ってみた|歌みた|セルフカバー|カバー|(?<![a-z])cover(?![a-z])'
    r'|(?<![a-z])mv(?![a-z])|music\s*video|デレステ',
    re.I)

# ── 필터 3·4: 제목 꼬리표 ──────────────────────────────────────────
TAIL_GROUP_RE = re.compile(r'\s*[\(（\[][^()（）\[\]]{1,80}[\)）\]]\s*$')
TAG_ONLY_RE = re.compile(
    r'^(?:3d(?:\s*live)?|mv|pv|live|live\s*ver\.?|official|off\s*vocal|full|short|shorts'
    r'|dance|chibi(?:\s*3d)?|dance\s*&\s*singing|ver\.?|ver|#shorts)$', re.I)
# 가수 표기가 아니라 곡의 판본·편곡·키 같은 표시
NON_SINGER_RE = re.compile(
    r'ver\.?|version|short|shorts|cover|arrange(?:ment|d)?|remix|edit|key\s*[-+]?\d*'
    r'|guitar|piano|violin|acoustic|inst|off\s*vocal|karaoke|produced|live|3d|chibi|dance'
    r'|medley|remaster|バージョン|アレンジ|ショート|カバー|ギター|ピアノ|弾き語り|キー|替え歌'
    r'|投稿|ワンコーラス|合作|縛り|#|【|】', re.I)
SINGER_LEAD_RE = re.compile(r'^(?:w/\s*|with\s+|ft\.?\s*|feat\.?\s*|＆|&)', re.I)
SINGER_SPLIT_RE = re.compile(r'\s*(?:&|＆|、|,|\+|/|\s+と\s+|\s+x\s+|\s+ft\.?\s*|\s+feat\.?\s*)\s*')


def load_json(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def now_kst():
    return datetime.now(timezone(timedelta(hours=9)))


def save_setlists(sl):
    with open(SETLIST_PATH, 'w', encoding='utf-8') as f:
        json.dump(sl, f, ensure_ascii=False, separators=(',', ':'))


def is_short_dur(dur):
    """'0:59' 같은 길이가 쇼츠·클립인가 (없으면 False — 아는 것만 짧다고 본다)."""
    p = str(dur or '').split(':')
    if len(p) != 2:
        return False
    try:
        return int(p[0]) * 60 + int(p[1]) <= SHORT_SEC
    except ValueError:
        return False


def _norm(s):
    return re.sub(r'[\s・·.,、。:：\-–—_/\\\'"`]', '', str(s or '')).lower()


def _norm_loose(s):
    """구분자(×·/, 괄호)를 남기고 공백·대소문자만 다듬는다 — 한 글자 이름 경계 판정용."""
    return re.sub(r'\s+', '', str(s or '')).lower()


# ── 라이버 이름 사전 ───────────────────────────────────────────────
def build_name_index():
    """data/nijisanji-livers.json + channels.json 으로 '이름 → 라이버 키 집합' 표를 만든다.

    · 로스터(ja/en/ko/aliases + 영어 이름의 낱말)는 '다른 라이버' 판별에 쓴다.
    · channels.json 의 개인 채널은 ytChannelId 로 로스터 키와 이어 둔다 (key → pid).
    """
    idx = {}

    def add(name, key):
        n = _norm(name)
        if not n:
            return
        idx.setdefault(n, set()).add(key)

    roster = (load_json(LIVERS_JSON, {}) or {}).get('livers') or []
    key_ja = {}
    for l in roster:
        key = l.get('key')
        if not key:
            continue
        key_ja[key] = l.get('ja') or l.get('en') or key
        for nm in [l.get('ja'), l.get('en'), l.get('ko')] + list(l.get('aliases') or []):
            if nm:
                add(nm, key)
        # 영어 이름의 낱말 (Kaburaki Roco → Roco, Leos Vincent → Leos)
        for tok in re.split(r'[\s・.]+', str(l.get('en') or '')):
            tok = tok.strip()
            if len(tok) >= 4:
                add(tok, key)
        for tok in re.split(r'[\s・.]+', str(l.get('ja') or '')):
            tok = tok.strip()
            if len(tok) >= 3 and not re.search(r'[（(]', tok):
                add(tok, key)
    # 유닛 이름은 이름 사전에서 뺀다 (합방 제목에 유닛명만 있어도 사람 이름으로 오인하지 않게)
    for u in UNITS:
        idx.pop(_norm(u), None)

    yt_to_pid = {}
    for c in (load_json(CHANNELS_JSON, {}) or {}).get('channels', []):
        yt = c.get('ytChannelId')
        if yt:
            yt_to_pid[yt] = c['id']
    key_pid = {}
    for l in roster:
        pid = yt_to_pid.get(l.get('yt'))
        if pid and l.get('key'):
            key_pid[l['key']] = pid
    for pid, names in CH_TO_MEMBERS.items():
        for nm in names:
            for key in idx.get(_norm(nm), ()):
                key_pid.setdefault(key, pid)
    return idx, key_pid, key_ja


def build_unit_members():
    """유닛 이름(별칭 포함) → 소속 라이버 키 집합. 합방 제목에 유닛 이름만 있어도 우리 멤버로 볼 수 있게."""
    out = {}
    for u in (load_json(LIVERS_JSON, {}) or {}).get('units') or []:
        keys = set(u.get('members') or [])
        if not keys:
            continue
        for nm in [u.get('ja'), u.get('en'), u.get('ko')] + list(u.get('aliases') or []):
            for part in re.split(r'\s*/\s*', str(nm or '')):
                n = _norm(part)
                if len(n) >= 2:
                    out[n] = keys
    return out


def unit_keys_in_text(text, unit_map):
    t = _norm(text)
    out = set()
    for name, keys in (unit_map or {}).items():
        if len(name) >= 3 and name in t:
            out |= keys
    return out


def keys_of_name(text, name_idx, min_len=3):
    """이름 표기 하나 → 라이버 키 집합 (정확히 맞을 때만)."""
    n = _norm(text)
    if not n:
        return set()
    return set(name_idx.get(n) or ())


def names_in_text(text, name_idx, min_len=3):
    """글 안에 나온 라이버 이름(부분 일치) → 키 집합. 영상 제목에서 '누가 나오나' 볼 때만 쓴다."""
    t = _norm(text)
    tl = _norm_loose(text)
    if not t:
        return set()
    out = set()
    for alias, keys in name_idx.items():
        if re.search(r'[a-z]', alias) and len(alias) < 4:
            continue          # 'ver' 같은 짧은 영문 별칭은 아무 글에나 걸린다
        if len(alias) >= min_len:
            if alias in t:
                out |= keys
            continue
        if len(alias) >= 1 and re.search(r'[\u3040-\u30ff\u3400-\u9fff]', alias):
            # '叶'처럼 한 글자 이름은 ×・/ 공백 같은 구분자로 둘러싸였을 때만 사람 이름으로 본다
            if re.search(r'(?:^|[^\w\u3040-\u30ff\u3400-\u9fff])' + re.escape(alias) +
                         r'(?:$|[^\w\u3040-\u30ff\u3400-\u9fff])', tl):
                out |= keys
    return out


def member_keys_of(m_idxs, members, name_idx, unit_map=None):
    """m 인덱스 목록 → 라이버 키 집합 (m 에 유닛 이름이 들어 있으면 그 소속 전원)."""
    keys = set()
    for i in m_idxs:
        if 0 <= i < len(members):
            nm = members[i]
            k = keys_of_name(nm, name_idx, min_len=2)
            if not k and unit_map:
                k = set((unit_map.get(_norm(nm)) or ()))
            keys |= k
    return keys


def member_names_of(m_idxs, members):
    return [members[i] for i in m_idxs if 0 <= i < len(members)]


# ── 필터 1 ────────────────────────────────────────────────────────
def seg_duration(row):
    try:
        s = int(row.get('start') or 0)
        e = row.get('end')
        if e in (None, ''):
            return None
        return int(e) - s
    except (TypeError, ValueError):
        return None


def looks_sentence(title):
    """영어 문장처럼 긴 제목인가 (유튜브 챕터를 그대로 긁은 잡담 행을 잡는다)."""
    t = str(title or '').strip()
    if len(t) >= 45:
        return True
    words = t.split()
    if len(words) < 5:
        return False
    stops = {'the', 'and', 'with', 'his', 'her', 'he', 'she', 'they', 'we', 'us', 'my', 'of', 'to',
             'in', 'was', 'is', 'on', 'for', 'while', 'that', 'this', 'you', 'i', 'when', 'at', 'our'}
    return sum(1 for w in words if re.sub(r'[^a-z]', '', w.lower()) in stops) >= 2


def is_chat_row(row):
    """노래가 아니라 잡담·인사·공지 챕터인가 (원곡 표기가 없을 때만 본다)."""
    title = str(row.get('title') or '').strip()
    orig = str(row.get('orig') or '').strip()
    if not title:
        return True
    if orig:
        return bool(re.fullmatch(r'\s*(?:雑談|잡담|質問コーナー|トーク|休憩|挨拶|あいさつ)\s*', title))
    dur = seg_duration(row)
    if dur is not None and (dur < MIN_SEG_SEC or dur > MAX_SEG_SEC):
        return True
    if title.strip().strip('()（）[]【】 ').lower() in CHATTY_ONLY:
        return True
    if CHAT_RE.search(title) and not COVER_SIGNAL_RE.search(title):
        return True
    return False


def looks_like_chapter_list(rows):
    """영상의 행이 전부 '원곡 없이 잡담·짧은 챕터'면 유튜브 챕터를 그대로 긁은 것으로 본다."""
    if len(rows) < 4:
        return False
    if any(str(r.get('orig') or '').strip() for r in rows):
        return False
    talkish = 0
    for r in rows:
        t = str(r.get('title') or '')
        dur = seg_duration(r)
        if CHAT_RE.search(t) or looks_sentence(t) or (dur is not None and dur <= 120):
            talkish += 1
    return talkish * 2 > len(rows)


# ── 필터 2 ────────────────────────────────────────────────────────
def is_others_solo_cover(video_title, member_keys, name_idx, unit_map=None, m_count=0, host_name=''):
    """다른 라이버 한 명의 솔로 커버·MV 영상인가.

    · 제목에 커버/MV/댄스 신호가 있고, 우리 멤버(또는 그 유닛) 이름이 제목·채널명 어디에도 없고,
    · m 목록 멤버가 한 명뿐이며, 듀엣 표기(w/ · & · ＋)가 없는 영상만 해당한다.
    · 올린 채널이 니지산지 공식 채널이면 건드리지 않는다(공식 MV·유닛 곡은 정상 항목).
    """
    t = str(video_title or '')
    if not t or m_count > 1:
        return False
    if not COVER_SIGNAL_RE.search(t):
        return False
    if re.search(r'(?:w/|with\s)', t, re.I):
        return False                  # 듀엣 표기가 있으면 우리 멤버가 부를 수 있다
    if re.search(r'[《》]', t):
        return False                  # 《…》 합작 유닛 이름은 누가 들어있는지 알 수 없다
    if re.search(r'\d+人|全員|リレー|コラボ|collab|参加|合奏', t, re.I):
        return False                  # 여러 명이 부른 영상은 우리 멤버가 섞여 있을 수 있다
    host = str(host_name or '')
    if host in ('にじさんじ', 'NIJISANJI EN', 'にじさんじ公式'):
        return False
    in_title = names_in_text(t, name_idx, min_len=3) | unit_keys_in_text(t, unit_map)
    in_host = names_in_text(host, name_idx, min_len=3) if host else set()
    if (in_title | in_host) & member_keys:
        return False                  # 우리 멤버(또는 그 유닛)가 제목·채널명에 있다
    others = in_title - member_keys
    host_others = in_host - member_keys
    return bool(others or host_others)


# ── 필터 3·4: 꼬리표 파싱 ─────────────────────────────────────────
def parse_singers(title):
    """제목 끝 `(가수명)`·`[3D Live]` 꼬리표를 떼고 (정리된 제목, 가수 표기, 라이버 키, 듀엣 표시)를 돌려준다."""
    t = str(title or '').strip()
    singers, s_keys, tags = [], set(), []
    duet = False
    while True:
        m = TAIL_GROUP_RE.search(t)
        if not m:
            break
        inner = t[m.start():].strip().strip('()（）[]').strip()
        if not inner:
            break
        if TAG_ONLY_RE.match(inner.strip()):
            tags.append(inner)          # [3D Live] 같은 표시는 제목에서 뺀다
            t = t[:m.start()].rstrip()
            continue
        if NON_SINGER_RE.search(inner) or len(inner) > 60:
            break                      # 판본·편곡·키 표시는 제목에 그대로 둔다
        lead = SINGER_LEAD_RE.match(inner)
        if lead:
            duet = True          # w/ · with · feat. = 영상 주인과 함께 부른 곡
        tokens = [x.strip() for x in SINGER_SPLIT_RE.split(SINGER_LEAD_RE.sub('', inner)) if x.strip()]
        if not tokens or len(tokens) > 6 or any(len(_norm(x)) < 2 for x in tokens):
            break
        resolved, any_name = set(), False
        for tok in tokens:
            k = keys_of_name(tok, _NAME_IDX, min_len=3)
            if k:
                resolved |= k
                any_name = True
        if not any_name:
            # 이름으로 못 읽으면 제목 일부일 수 있으니 그대로 둔다
            break
        if singers:
            break
        singers.append(SINGER_LEAD_RE.sub('', inner).strip())
        s_keys |= resolved
        t = t[:m.start()].rstrip()
        if len(t) < 2:
            break
    t = re.sub(r'\s{2,}', ' ', t).strip(' -·|/')
    return t, ' / '.join(singers), s_keys, duet


_NAME_IDX = ({}, {}, {})[0]


def clean_rows(rows, video_title, member_keys, members, name_idx):
    """행 목록에 필터 1·3·4를 적용하고 start 오름차순으로 정렬해 돌려준다."""
    out, dropped = [], []
    for r in rows:
        if not isinstance(r, dict):
            continue
        title, singers, s_keys, duet = parse_singers(r.get('title') or '')
        if not title:
            dropped.append((r, '제목 없음'))
            continue
        row = dict(r)
        row['title'] = title
        if singers:
            row['singers'] = singers
        if is_chat_row(row):
            dropped.append((r, '잡담 챕터'))
            continue
        if s_keys and not duet:
            m_keys = member_keys
            if m_keys and not (s_keys & m_keys):
                dropped.append((r, '타인 솔로곡'))
                continue
            if m_keys and s_keys <= m_keys:
                row.pop('singers', None)      # 우리 멤버가 부른 곡 — 가수 표기는 군더더기
        if seg_duration(row) is not None and seg_duration(row) < MIN_SEG_SEC:
            dropped.append((r, '너무 짧은 구간'))
            continue
        out.append(row)
    out.sort(key=lambda x: (int(x.get('start') or 0), str(x.get('title') or '')))
    return out, dropped


def channel_hosts():
    """data/channels/*.json 에 담긴 영상 id → 그 채널 id (우리 등록 채널이 올린 영상인지 판별)."""
    hosts, names = {}, {}
    for p in sorted(glob.glob(os.path.join(CHANNELS_DIR, '*.json'))):
        d = load_json(p) or {}
        cid = d.get('id', '')
        for it in d.get('items', []):
            vid = it.get('id')
            if vid and vid not in hosts:
                hosts[vid] = cid
                names[vid] = it.get('chName') or ''
    return hosts, names


def video_member_idxs(rows):
    seen = []
    for r in rows:
        for i in (r.get('m') or []):
            if i not in seen:
                seen.append(i)
    return seen


def main():
    dry = '--dry-run' in sys.argv
    recheck = '--recheck' in sys.argv

    global _NAME_IDX
    name_idx, key_pid, key_ja = build_name_index()
    _NAME_IDX = name_idx
    unit_map = build_unit_members()
    hosts, host_names = channel_hosts()
    own_channels = {c['id'] for c in (load_json(CHANNELS_JSON, {}) or {}).get('channels', [])
                    if c.get('ytChannelId') and c['id'] != 'collab'}

    sl = load_json(SETLIST_PATH)
    if not sl:
        print('[fetch_setlists] data/setlists.json 이 없습니다', file=sys.stderr)
        sys.exit(1)
    members = list(sl['members'])
    myself_keys = set()
    for nm in members:
        myself_keys |= keys_of_name(nm, name_idx, min_len=2)
    for u in UNITS:
        myself_keys -= set(name_idx.get(_norm(u), set()))
    existing = set(sl['videos'].keys())

    def m_idx(ja):
        if ja not in members:
            members.append(ja)
        return members.index(ja)

    added_vids, added_songs = 0, 0
    rechecked, recheck_dropped, emptied = 0, 0, []

    if recheck:
        for vid in list(sl['videos'].keys()):
            rows = sl['videos'][vid]
            meta = sl['meta'].get(vid) or {}
            vtitle = meta.get('t') or ''
            midxs = video_member_idxs(rows)
            m_keys = member_keys_of(midxs, members, name_idx, unit_map)
            m_names = member_names_of(midxs, members)
            if hosts.get(vid) not in own_channels and is_others_solo_cover(
                    vtitle, m_keys, name_idx, unit_map, m_count=len(midxs),
                    host_name=host_names.get(vid, '')):
                emptied.append((vid, '타인 솔로 커버 영상'))
                continue
            if looks_like_chapter_list(rows):
                emptied.append((vid, '잡담 챕터 목록'))
                continue
            kept, dropped = clean_rows(rows, vtitle, m_keys, members, name_idx)
            rechecked += 1
            recheck_dropped += len(dropped)
            if dropped:
                for r, why in dropped:
                    print(f"  − [{why}] {vid} {r.get('start')} {str(r.get('title'))[:60]}")
            if not kept:
                emptied.append((vid, '남은 곡 없음'))
            else:
                sl['videos'][vid] = kept
        for vid, why in emptied:
            print(f"  × 영상 제거 [{why}] {vid} {str((sl['meta'].get(vid) or {}).get('t'))[:60]}")
            sl['videos'].pop(vid, None)
            sl['meta'].pop(vid, None)
        sl['members'] = members
        sl['videoCount'] = len(sl['videos'])
        sl['songCount'] = sum(len(v) for v in sl['videos'].values())
        sl['generatedAt'] = now_kst().isoformat(timespec='seconds')
        print(f'재점검: 영상 {rechecked}건 / 뺀 곡 {recheck_dropped}건 / 영상 제거 {len(emptied)}건 '
              f'→ 총 {sl["videoCount"]}영상 · {sl["songCount"]}곡')
        if not dry:
            with open(SETLIST_PATH, 'w', encoding='utf-8') as f:
                json.dump(sl, f, ensure_ascii=False, separators=(',', ':'))
            print('저장 완료')
        else:
            print('--dry-run: 저장하지 않음')
        return 0

    key = os.environ.get('HOLODEX_API_KEY', '')
    if not key:
        print('[fetch_setlists] HOLODEX_API_KEY missing', file=sys.stderr)
        sys.exit(1)

    cands = {}
    for p in sorted(glob.glob(os.path.join(CHANNELS_DIR, '*.json'))):
        d = load_json(p) or {}
        ch = d.get('id', '')
        for it in d.get('items', []):
            vid = it.get('id', '')
            if not vid or vid in existing:
                continue
            t = it.get('title', '')
            if 'メン限' in t or 'メンバー限定' in t:
                continue
            if KARAOKE_RE.search(t) and not KARAOKE_SKIP_RE.search(t):
                cands[vid] = (ch, it, False)          # 노래방·歌枠 — songs → 설명 → 댓글
            elif (PERF_RE.search(t) and not PERF_SKIP_RE.search(t)
                  and not is_short_dur(it.get('duration'))):
                songs_only = bool(TALK_RE.search(t)) or not KARAOKE_RE.search(t)
                cands[vid] = (ch, it, songs_only)     # 연주·아사카츠 — Holodex songs 만

    for vid, (ch, it, songs_only) in cands.items():
        hd = None
        for attempt in range(4):
            try:
                req = urllib.request.Request(f'https://holodex.net/api/v2/videos/{vid}?c=1',
                                             headers={'X-APIKEY': key, 'User-Agent': 'Mozilla/5.0'})
                hd = json.loads(urllib.request.urlopen(req, timeout=20).read().decode())
                break
            except urllib.error.HTTPError as e:
                if e.code == 429 and attempt < 3:
                    time.sleep(5 * (attempt + 1))       # 속도 제한 — 잠시 기다렸다 다시
                    continue
                print(f'  [err] {vid}: {e}')
                break
            except Exception as e:
                print(f'  [err] {vid}: {e}')
                break
        if hd is None:
            continue

        raw_t = it.get('title') or hd.get('title') or ''
        base_m = []
        for nm in members:
            if nm in UNITS:
                continue
            short = nm.replace('・', '').replace(' ', '')
            if nm in raw_t or (len(short) >= 2 and short in raw_t.replace(' ', '')):
                if nm not in base_m:
                    base_m.append(nm)
        for g in (it.get('guests') or []):
            for nm in CH_TO_MEMBERS.get(g, []):
                if nm not in base_m:
                    base_m.append(nm)
        if not base_m and ch in CH_TO_MEMBERS:
            base_m = list(CH_TO_MEMBERS[ch])
        base_idxs = sorted(set(m_idx(nm) for nm in base_m))
        m_keys = member_keys_of(base_idxs, members, name_idx, unit_map)

        # 필터 2: 다른 라이버 솔로 커버 영상은 통째로 건너뛴다
        if hosts.get(vid) not in own_channels and is_others_solo_cover(
                raw_t, m_keys, name_idx, unit_map, m_count=len(base_idxs),
                host_name=host_names.get(vid, '')):
            print(f'  · 건너뜀(타인 솔로 커버) {vid} {raw_t[:50]}')
            continue

        parsed, src = [], ''
        if hd.get('songs'):
            src = 'holodex'
            for s in hd['songs']:
                row = {'title': s.get('name', ''), 'orig': s.get('original_artist', '') or '',
                       'start': int(s.get('start') or 0), 'm': base_idxs}
                if s.get('end'):
                    row['end'] = int(s['end'])
                if row['title']:
                    parsed.append(row)
        elif not songs_only:
            desc_rows = parse_ts_lines(hd.get('description', ''))
            if desc_rows:
                src = 'desc'
                parsed = [{**r, 'm': base_idxs} for r in desc_rows]
            else:
                for c in (hd.get('comments') or []):
                    c_rows = parse_ts_lines(c.get('message', ''))
                    if len(c_rows) >= 3:
                        src = 'comment'
                        parsed = [{**r, 'm': base_idxs} for r in c_rows]
                        break

        if not parsed or not base_idxs:
            continue
        if src != 'holodex' and looks_like_chapter_list(parsed):
            print(f'  · 건너뜀(잡담 챕터 목록) {vid} {raw_t[:50]}')
            continue
        rows, dropped = clean_rows(parsed, raw_t, m_keys, members, name_idx)
        if not rows:
            print(f'  · 건너뜀(남은 곡 없음) {vid} {raw_t[:50]}')
            continue
        sl['videos'][vid] = rows
        sl['meta'][vid] = {'d': it.get('date', ''), 't': raw_t}
        added_vids += 1
        added_songs += len(rows)
        extra = f' (뺀 행 {len(dropped)})' if dropped else ''
        print(f'  + {vid} [{src}] {len(rows)}곡{extra} — {raw_t[:45]}')
        time.sleep(0.4)
        if not dry and added_vids % 25 == 0:
            save_setlists(sl)          # 오래 걸리는 백필 — 중간에 끊겨도 진행분은 남긴다

    if added_vids:
        sl['members'] = members
        sl['videoCount'] = len(sl['videos'])
        sl['songCount'] = sum(len(v) for v in sl['videos'].values())
        sl['generatedAt'] = now_kst().isoformat(timespec='seconds')
        if not dry:
            save_setlists(sl)
    print(f'Done: +{added_vids} videos / +{added_songs} songs '
          f'(total {sl["songCount"]} songs / {sl["videoCount"]} videos)')


def to_sec(h, m, s):
    return (int(h[:-1]) * 3600 if h else 0) + int(m) * 60 + int(s)


def parse_ts_lines(text):
    rows = []
    for raw in (text or '').splitlines():
        line = raw.strip()
        if not line:
            continue
        m = re.search(r'(?:^|[^\d:])((\d{1,2}):)?(\d{1,2}):(\d{2})(?!\d)', line)
        if not m:
            continue
        sec = (int(m.group(2)) * 3600 if m.group(2) else 0) + int(m.group(3)) * 60 + int(m.group(4))
        after = line[m.end():].strip(" -–—/|·・:：】」)[]")
        if not after or re.match(r'^(?:配信開始|開始|OP|ED|雑談|休憩|告知|終わり|待機|あいさつ|挨拶|おわり)$', after, re.I):
            continue
        title, orig = after, ''
        if ' / ' in after:
            p = after.split(' / ', 1)
            title, orig = p[0].strip(), p[1].strip()
        elif ' - ' in after:
            p = after.split(' - ', 1)
            title, orig = p[0].strip(), p[1].strip()
        rows.append({'title': title, 'orig': orig, 'start': sec})
    if len(rows) < 2:
        return []
    for i in range(len(rows) - 1):
        if rows[i + 1]['start'] > rows[i]['start']:
            rows[i]['end'] = rows[i + 1]['start']
    return rows


if __name__ == '__main__':
    main()
