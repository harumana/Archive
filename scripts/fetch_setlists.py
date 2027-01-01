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
   ピアノ·バイオリン·アコギ 가 있는 연주·아사카츠 방송도 후보에 넣는다. `朝活`·`雑談`·
   `振り返り` 가 붙은 토크형만 Holodex `songs` 만 쓰고, 순수 `弾き語り`·연주 방송은
   `歌枠` 처럼 songs → 설명 → 댓글 순으로 본다 (v2.2.21).
6) 공통 정리 (v2.2.21) — 저장 직전 모든 행에서 보이지 않는 제어 문자(LRM·RLM·제로폭)를
   지우고, `重大発表` 같은 비노래 챕터를 빼고, 같은 영상 안에서 start 45초 이내(앞 곡 end
   뒤 45초 이내로 이어지는 조각 포함)이고 제목이 같거나 포함되는 중복을 하나로 병합한다
   (`end`·`orig`·`singers`·`m` 는 합집합, 기존 정보는 잃지 않는다).
7) 최근 방송 재수집 (v2.2.21) — 이미 저장된 영상이라도 최근 7일 이내 방송이거나 최근
   14일 이내인데 곡이 2곡 이하(<=2)면 건너뛰지 않고 Holodex 를 다시 조회해, 새로 찾은
   곡을 기존 곡과 중복 없이 더한다 (기존 곡은 지우지 않는다).

사용법
  HOLODEX_API_KEY=... python3 scripts/fetch_setlists.py            # 새 노래방 영상 수집
  HOLODEX_API_KEY=... python3 scripts/fetch_setlists.py --dry-run  # 확인만
  python3 scripts/fetch_setlists.py --recheck                       # 이미 저장된 세트리스트에 필터 재적용
"""
import os, sys, json, glob, re, time, unicodedata, html, urllib.request, urllib.error
from datetime import datetime, timezone, timedelta, date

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
    "sakakiness": ["榊ネス"],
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
PERF_SKIP_RE = re.compile(r'歌ってみた|#shorts|Shorts|同時視聴|Rain World|雀魂|じゃんたま', re.I)
# 곡 세트리스트가 아닌 연주·토크 방송 (연습·게임·해설·개봉·텍스트어드벤처 …)
NONSONG_STREAM_RE = re.compile(
    r'練習|れんしゅう|Practice|with\s*me|初見|耳コピ|音ゲー|実況|解説|開封|収益化|朗読|作業用|初配信'
    r'|午前五時にピアノ|A\s*Dance\s*of\s*Fire|テキストアドベンチャー', re.I)
# 영문 잡담 댓글(“brushing teeth brb” 같은)을 거른다 — 곡 행은 보통 'by · - · /' 로 아티스트를 붙인다
EN_SEP_RE = re.compile(r'\s(?:by|BY)\s|\s-\s|\s/\s|\s＆\s|\s&\s')
TALK_RE = re.compile(r'朝活|雑談|振り返り', re.I)
SHORT_SEC = 65          # 이하 = 쇼츠·클립 (앱 isShort 과 같은 기준)

# 자동 수집에서 뺄 영상 — 댓글이 곡 목록이 아니라 잡담·감상이라 세트리스트로 쓸 수 없다
#   SNXZlOdKqpE: bday karaoke(EN). 댓글에 같은 곡이 '*곡* by …' / 'Song by …' 두 줄로 중복되고
#   나머지는 감상 한 줄이라 곡 목록이 성립하지 않는다 (Holodex songs 도 없음).
SKIP_VIDS = {'SNXZlOdKqpE'}

# ── 수동 교정 보호 · 외부 소스 우선순위 · 표기 통일 (v2.2.25) ──────────────
# 유튜브 댓글 등으로 사람이 직접 교정한 영상 — 자동 수집·재정리(--recheck)가 덮어쓰지 않는다.
#   EdmDEnkkJRQ: 2434song.com 이 2026-07-25 마나 歌枠(z144NXwqSR0)의 곡들을 이 AIZO 커버
#   영상으로 잘못 링크해 둬서, 병합이 남의 방송 곡을 다시 붙이지 않도록 보호한다.
MANUAL_FIX_VIDS = {'I8WpTr4ic-Q', 'EdmDEnkkJRQ'}

# 외부 세트리스트 소스 병합 우선순위 (낮을수록 우선). 메챠츠에(MECHATU-A) 전용 아카이브
# mechatu-ne-archive 가 가장 정확하므로 기준(base)으로 삼고, 2434song.com·seto.li 같은
# 범용 소스는 빠진 곡·빈 필드 보완에만 쓴다.
SOURCE_PRIORITY = {'mechatu-ne-archive': 0,
 'かいだのおんがくしつ': 1,
 'kaida-music': 1,
 'すぺしゃーれ みゅーじっく': 2,
 'vcolle': 3,
 'holodex': 4,
 'desc': 5,
 'comment': 6,
 '2434song.com': 7,
 '2434song': 7,
 'seto.li': 8}

# 표기 차이(전각/반각·장음·작은 가나·별표·오타)만 다른 '같은 곡'의 표준 표기.
# 다른 곡·다른 버전(超ver, short ver., Acoustic, Remix …)은 절대 넣지 않는다.
CANONICAL_TITLES_BY_KEY = {'pretender': 'Pretender',
 'godknows': 'God knows...',
 'プロポーズ': 'プロポーズ',
 'テレキャスタービーボーイ': 'テレキャスタービーボーイ',
 'virtualtolive': 'Virtual to LIVE',
 '狂乱heykids': '狂乱 Hey Kids!!',
 'lemon': 'Lemon',
 'calc': 'Calc.',
 'トウキョウシャンディランデヴ': 'トウキョウ・シャンディ・ランデヴ',
 'ウィーアー': 'ウィーアー!',
 '好きすぎて滅': '好きすぎて滅！',
 'rainstopsgoodbye': 'rain stops, good-bye',
 'rollingstar': 'Rolling star',
 'lovers': 'Lovers',
 'ルカルカナイトフィーバー': 'ルカルカ★ナイトフィーバー',
 'secretbase君がくれたもの': 'secret base 〜君がくれたもの〜',
 '小悪魔だってかまわない': '小悪魔だってかまわない！',
 'daddydaddydo': 'DADDY ! DADDY ! DO !',
 'gimme×gimme': 'Gimme×Gimme',
 '桃色片想い': '桃色片想い',
 'snowfairy': 'Snow fairy',
 '蜜月アンドゥトロワ': '蜜月アン・ドゥ・トロワ',
 'おジャ魔女カーニバル': 'おジャ魔女カーニバル!!',
 'mrmusic': 'Mr.Music',
 'hellogoodbye&hello': 'Hello Goodbye & Hello',
 'onemoretimeonemorechance': 'One more time, One more chance',
 'mrshowtime': 'Mr. Showtime',
 'ワールズエンドダンスホール': 'ワールズエンド・ダンスホール',
 'にぎにぎにじたうん': 'にぎにぎにじたうん！',
 '青': '青',
 '命に嫌われている': '命に嫌われている。',
 'おねがいダーリン': 'おねがいダーリン',
 'departuresあなたにおくるアイの歌': 'Departures 〜あなたにおくるアイの歌〜',
 'ok': 'OK!',
 'フライデーナイト': 'フライデー・ナイト',
 'daydreamcafé': 'Daydream café',
 'changetheworld': 'Change the World',
 'wonderneverland': 'Wonder Never Land',
 'goodmorningpolarnight': 'Good Morning, Polar Night',
 'fallinlove': 'Fall in Love',
 '月陽ツキアカリ': '月陽-ツキアカリ',
 'orion': 'orion',
 'しんでしまうとはなさけない': 'しんでしまうとはなさけない！',
 'くりてぃかるぷりちー': 'くりてぃかる♡ぷりちー',
 '愛言葉iv': '愛言葉IV',
 'cagayakegirls': 'Cagayake!GIRLS',
 'シャカビーチlakalakala': 'シャカビーチ〜Laka Laka La〜',
 '心拍数#0822': '心拍数#0822',
 '灰色と青haiirotoao': '灰色と青 / Haiiro to Ao',
 '夏色えがおで12jumpnatsuiroegaode12jump': '夏色えがおで1,2,Jump! / Natsuiro Egao de 1, 2, Jump!',
 'yell': 'YELL',
 'q&aリサイタル': 'Q&A リサイタル!',
 'プリキュア5スマイルgogo': 'プリキュア5、スマイル go go!',
 '農夫と神様大きなイチモツ': '農夫と神様〜大きなイチモツ〜',
 '好き雪本気マジック': '好き!雪!本気マジック',
 'ちゅ多様性': 'ちゅ、多様性。',
 'ハロハワユ': 'ハロ/ハワユ',
 '津軽海峡冬景色': '津軽海峡・冬景色',
 'letmebewithyou': 'Let Me Be With You',
 '天使にふれたよ': '天使にふれたよ！',
 'dandan心魅かれてく': 'DAN DAN 心魅かれてく',
 'チチをもげ': 'チチをもげ！',
 '未来予想図ii': '未来予想図II',
 'シャルルバルーン': 'シャルル / バルーン',
 '桜のあとallquartetsleadtothe': '桜のあと / All Quartets Lead to The?',
 'motto派手にねmottohadeninechorus': 'motto☆派手にね! / Motto Hade ni ne! (Chorus)',
 '旅立ちの日にtabidachinohini': '旅立ちの日に / Tabidachi no Hi ni',
 'violetsnow': 'Violet Snow',
 'onemoretimeonemorechance山崎まさよし': 'One more time, One more chance / 山崎まさよし',
 'カタオモイaimer': 'カタオモイ / Aimer'}

# 정규화 키가 같아도 실제로는 다른 곡(동음이의) — 통일하지 않는다.
TITLE_NO_UNIFY_KEYS = {'bang',
 'cosmos',
 'handsup',
 'if',
 'ilove',
 'makeit',
 'mermaid',
 'rain',
 'realize',
 'reason',
 'クリスマスイブ',
 'ハイドアンドシーク',
 '走れ'}

# 정규화 키 밖의 표기 교정(같은 곡의 오타·번호 접두·전각/반각 차이).
EXTRA_CANONICAL_TITLES = {'丸ノ内サディスティック': '丸の内サディスティック',
 'ペテルギウス': 'ベテルギウス',
 '瞳を閉じて': '瞳をとじて',
 '愛を込めて花束を': '愛をこめて花束を',
 '君も悪い人でよかった': 'きみも悪い人でよかった',
 'フォニィ': 'フォニイ',
 'デリへル呼んだら君が来た': 'デリヘル呼んだら君が来た',
 'キューティ一ハニー': 'キューティーハニー',
 '鬼の宴': '鬼ノ宴',
 'RIKA': 'リカ',
 '倍倍ファイト!': '倍倍FIGHT!',
 '創世のアクエリオン': '創聖のアクエリオン',
 '東京ティディベア': '東京テディベア',
 '太陽系ディスコ [毎日ワンコーラス投稿]': '太陽系デスコ',
 'BAE / 「BaNG!!!」': 'BaNG!!!',
 'M3. ボクノート': 'ボクノート / Boku Note',
 'M4. フィクション': 'フィクション / Fiction',
 'M1. 晩餐歌': '晩餐歌 / Bansanka',
 'M2. 花に亡霊': '花に亡霊 / Ghost In A Flower',
 '♡ 1. ぱぺっとかふぇ': 'ぱぺっとかふぇ / Puppet Cafe',
 '☆ 6. ポジティブ☆ダンスタイム': 'ポジティブ☆ダンスタイム',
 '♡ 7. キラキラDaydream': 'キラキラDaydream / Kira Kira Daydream',
 'ドコノコキノコ': 'ドコノコノキノコ',
 'Whenever you are': 'Wherever you are',
 'あなたのこと教えて': 'あなたのことをおしえて',
 'オトナルホウヘ→': 'オトノナルホウヘ→',
 'マツケンサンバll': 'マツケンサンバⅡ',
 '立ちあがリーヨ': '立ち上がリーヨ',
 'うみがたり': 'うみたがり',
 'あ一あ': 'あーあ',
 'ハレ晴れユカイ': 'ハレ晴レユカイ',
 'ジャンキーナイトオーケストラ': 'ジャンキーナイトタウンオーケストラ',
 'Daydream cafe': 'Daydream café',
 '夜空。feat.ハジ→': '夜空。',
 'Butter‐fly': 'Butter-Fly',
 'UNSEEN TRASURES': 'UNSEEN TREASURES',
 'Departurse〜あなたにおくるアイの歌〜': 'Departures 〜あなたにおくるアイの歌〜',
 'Departures～あなたに贈るアイの歌': 'Departures 〜あなたにおくるアイの歌〜',
 '独りんぼエンヴィ': '独りんぼエンヴィー',
 'Catch tha Moment': 'Catch the Moment',
 '1. 浮世演舞': '浮世の演舞'}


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
    r'|medley|remaster|partial|verse|バージョン|アレンジ|ショート|カバー|ギター|ピアノ|弾き語り|キー|替え歌'
    r'|投稿|ワンコーラス|コーラス|部分|サビ|合作|縛り|#|【|】', re.I)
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
    finalize_data(sl)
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


def is_short_or_clip(it):
    """쇼츠·클립인가 — 수집기가 쇼츠로 판별해 남긴 `isShort` 필드를 우선 보고,
    그게 없는 기존 항목·백필 전 데이터는 길이(65초 이하)로 본다."""
    if it.get('isShort') is True:
        return True
    return is_short_dur(it.get('duration'))


def _norm(s):
    return re.sub(r'[\s・·.,、。:：\-–—_/\\\'"`]', '', str(s or '')).lower()


def _norm_loose(s):
    """구분자(×·/, 괄호)를 남기고 공백·대소문자만 다듬는다 — 한 글자 이름 경계 판정용."""
    return re.sub(r'\s+', '', str(s or '')).lower()


# ── 공통 정리: 제어 문자 · 비노래 챕터 · 45초 내 중복 (v2.2.21) ──────────
CTRL_RE = re.compile(r'[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]')
MARK_RE = re.compile(r'[①②③④⑤⑥⑦⑧⑨⑩⑪⑫]')
TAIL_META_RE = re.compile(r'\s*[\(（\[【][^()（）\[\]【】]{1,80}[\)）\]】]\s*$')
FEAT_TAIL_RE = re.compile(r'\s+(?:feat\.?|ft\.?|with|w/)\s*.*$', re.I)
# 한 곡을 나눠 부른 조각에 붙는 구간 표시 — 이 표시가 있을 때만 end~start 간격으로도 병합한다
SEG_LABEL_RE = re.compile(
    r'short\s*ver|partial|from\s+the\s+[a-z0-9\- ]{0,20}(?:verse|chorus|pre-chorus|bridge)'
    r'|\(verse\)|\(chorus\)|\(pre-chorus\)|\(bridge\)|since|サビ|ワンコーラス|ラスサビ|大サビ'
    r'|(?<!\d)1番|2番|(?<!\d)１番|２番|イントロ|アウトロ', re.I)
# 원곡 표기가 있어도 노래가 아닌 챕터 (Holodex 가 'Huge announcement' 같은 원곡을 붙이기도 한다)
NONSONG_STRICT = {
    '重大発表', '重大告知', '告知', '告知タイム', 'お知らせ', 'おしらせ', '宣伝', '声入り', '配信開始',
    'エンドトーク', 'オープニング', 'エンディング', '開始', '終了', 'おわり', 'mc', 'op', 'ed',
    'opening', 'ending', 'announcement',
}


def strip_ctrl(s):
    """보이지 않는 제어 문자(LRM/RLM/임베딩/제로폭/BOM)를 지운다."""
    s = CTRL_RE.sub('', str(s or ''))
    return ''.join(c for c in s if unicodedata.category(c) not in ('Cf', 'Cc'))


# ── 표기 통일·중복 판정 도우미 (v2.2.25) ─────────────────────────────
TITLE_DECOR_RE = re.compile(r'[♡♥★☆♪♩♬]')
TITLE_VERSION_RE = re.compile(
    r'超ver|short\s*ver|acoustic|remix|リミックス|アコースティック|piano\s*ver|guitar\s*ver'
    r'|instrumental|off\s*vocal|remaster|live\s*ver|3d\s*live|バージョン|アレンジ|アコギ', re.I)
TITLE_TRACK_PREFIX_RE = re.compile(r'^\s*[\W_]*?\s*(?:[Mm]|#|No\.?)?\s*\d+\s*[.)．、:：]\s*')
TITLE_MEDLEY_ARROW_RE = re.compile(r'→\s*\S')
TITLE_SMALL_KANA = str.maketrans('ァィゥェォッャュョヮヵヶ', 'アイウエオツヤユヨワカケ')
_UNIT_NAMES = {'Oriens', 'Speciale', 'VOLTACTION', 'VΔLZ', 'ROF-MAO', 'ChroNoiR', '3SKM',
               'RhyZyGy', 'FAC2RS', 'すぷれあ', '게이머즈', '학생회', '외부 출연', 'ミュージカル組',
               'いぬいなみ', 'ざぶぅん', 'ぱちすた', 'セフィナ'}


def title_norm_key(s):
    """표기 차이 그룹 판정용 키 (NFKC·소문자·파도표시/말줄임표/별표/구분자 통일)."""
    s = unicodedata.normalize('NFKC', str(s or '')).lower()
    s = s.replace('～', '~').replace('〜', '~').replace('…', '...').replace('★', '').replace('☆', '')
    s = re.sub(r'[\s\u3000・·.,、。:：\-–—_‐/\\\'"`!！?？~()（）\[\]【】「」『』♡♥♪♩_→]', '', s)
    return s


def display_title(t):
    """저장·표시용 표준 제목 — 같은 곡의 표기 변형만 대표 표기로 바꾼다."""
    t = strip_ctrl(t).strip()
    if t in EXTRA_CANONICAL_TITLES:
        return EXTRA_CANONICAL_TITLES[t]
    k = title_norm_key(t)
    if k in TITLE_NO_UNIFY_KEYS:
        return t
    return CANONICAL_TITLES_BY_KEY.get(k, t)


def title_match_key(t):
    """중복 판정용 정규화 키 — 가나 폭·히라가나/가타카나·탁점·작은 가나·feat 꼬리·번호·구두점을 접는다."""
    s = strip_ctrl(t).strip()
    s = TITLE_TRACK_PREFIX_RE.sub('', s)
    s = unicodedata.normalize('NFKC', s)
    s = TITLE_DECOR_RE.sub('', s)
    s = s.lower()
    s = s.replace('～', '~').replace('〜', '~').replace('…', '...')
    s = re.sub(r'\s+(?:feat\.?|ft\.?|with|w/)\s*.*$', '', s)
    s = re.split(r'\s+/\s*|\s*/\s+', s)[0]
    s = ''.join(chr(ord(c) + 0x60) if 'ぁ' <= c <= 'ゖ' else c for c in s)
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    s = s.translate(TITLE_SMALL_KANA)
    s = re.sub(r'[\s\u3000・·.,、。:：\-–—_‐/\\\'"`!！?？~()（）\[\]【】「」『』]', '', s)
    return s


def _version_conflict(a, b):
    return bool(TITLE_VERSION_RE.search(str(a or ''))) != bool(TITLE_VERSION_RE.search(str(b or '')))


def _orig_compatible(oa, ob):
    oa, ob = str(oa or '').strip(), str(ob or '').strip()
    if not oa or not ob:
        return True
    ka, kb = title_match_key(oa), title_match_key(ob)
    if not ka or not kb or ka == kb or ka in kb or kb in ka:
        return True
    from difflib import SequenceMatcher
    return SequenceMatcher(None, ka, kb).ratio() >= 0.7


def same_song_titles(ta, tb):
    """두 제목이 같은 곡의 표기 변형인가 — 다른 버전·메들리는 막는다."""
    if _version_conflict(ta, tb):
        return False
    if TITLE_MEDLEY_ARROW_RE.search(str(ta or '')) or TITLE_MEDLEY_ARROW_RE.search(str(tb or '')):
        return False
    ka, kb = title_match_key(ta), title_match_key(tb)
    if not ka or not kb:
        return False
    if ka == kb:
        return True
    if len(ka) >= 3 and len(kb) >= 3 and (ka in kb or kb in ka):
        return True
    from difflib import SequenceMatcher
    return SequenceMatcher(None, ka, kb).ratio() >= 0.86


def row_richness(r):
    """중복 묶음에서 어느 행을 대표로 남길지 — 정보가 많은 행일수록 높다."""
    sc = 0
    if r.get('end') not in (None, ''):
        sc += 3
    if str(r.get('singers') or '').strip():
        sc += 2
    if r.get('m'):
        sc += 1
    if str(r.get('orig') or '').strip():
        sc += 1
    t = str(r.get('title') or '').strip()
    if TITLE_TRACK_PREFIX_RE.match(t):
        sc -= 3
    if TITLE_DECOR_RE.search(t):
        sc -= 2
    sc += min(len(t), 60) * 0.001
    return sc


def source_rank(src):
    return SOURCE_PRIORITY.get(str(src or ''), 99)


def is_manual_fixed(vid):
    return str(vid or '') in MANUAL_FIX_VIDS


def canon_title(t):
    """중복 판정용 제목 — 꼬리표(버전·키·가수)·①②·구분자를 걷어낸다."""
    s = strip_ctrl(t)
    while True:
        m = TAIL_META_RE.search(s)
        if not m:
            break
        s = s[:m.start()].rstrip()
    s = FEAT_TAIL_RE.sub('', s)
    s = MARK_RE.sub('', s)
    s = re.split(r'\s+/\s+', s)[0]      # ' 곡명 / 영문명' 의 번역·원곡 표기 부분은 뺀다
    s = re.sub(r'[\s\u3000・·.,、。:：\-–—_/\\\'"`!！?？~〜&＆×()（）\[\]【】]', '', s).lower()
    return s


def _tkey(t):
    s = strip_ctrl(t)
    return re.sub(r'[\s\u3000【】\[\]（）()「」『』!！?？~〜・…:：\-–—]+', '', s).lower()


def is_non_song_title(t):
    """`重大発表！` 처럼 곡이 아닌 챕터인가 (원곡 표기와 무관하게 판정)."""
    k = _tkey(t)
    if not k:
        return True
    return k in NONSONG_STRICT


def titles_are_dup(a, b):
    """제목이 같거나, 짧은 쪽이 긴 쪽의 앞부분인가 (짧은 쪽 4자 이상).
    `波に名前をつけること、`⊂`…僕らの呼吸に…`, `サウダージ`⊂`サウダージ ※마지막 음 주의` 같은
    잘린·수식 붙은 중복을 잡고, `rain`⊂`rainbowgirl` 같은 다른 곡은 start 간격 조건이 막는다."""
    ca, cb = canon_title(a), canon_title(b)
    if not ca or not cb:
        return False
    if ca == cb:
        return True
    short, long_ = (ca, cb) if len(ca) <= len(cb) else (cb, ca)
    return len(short) >= 4 and long_.startswith(short)


def _time_close(a, b):
    """start 차 45초 이내인가 (브리프 기준 — 같은 순간에 중복 등록된 행)."""
    try:
        return abs(int(a.get('start') or 0) - int(b.get('start') or 0)) <= 45
    except (TypeError, ValueError):
        return False


def _span_inside(a, b):
    """한 행의 구간 안에 다른 행의 시작이 들어 있는가 — 같은 곡을 나눠 적은 조각·중복."""
    try:
        sa, sb = int(a.get('start') or 0), int(b.get('start') or 0)
    except (TypeError, ValueError):
        return False
    first, second = (a, b) if sa <= sb else (b, a)
    s1, s2 = min(sa, sb), max(sa, sb)
    e = first.get('end')
    if e in (None, '') or s1 == s2:
        return False
    try:
        return s2 < int(e)
    except (TypeError, ValueError):
        return False


def _segment_pair(a, b):
    """한 곡을 나눠 부른 조각 쌍인가 — 앞 행 end 뒤 45초 이내로 이어지고,
    제목에 (short ver.)·(partial)·(Verse)·(Chorus) 같은 구간 표시가 붙어 있을 때만."""
    try:
        sa, sb = int(a.get('start') or 0), int(b.get('start') or 0)
    except (TypeError, ValueError):
        return False
    first, second = (a, b) if sa <= sb else (b, a)
    e = first.get('end')
    if e in (None, ''):
        return False
    try:
        if not 0 <= int(second.get('start') or 0) - int(e) <= 45:
            return False
    except (TypeError, ValueError):
        return False
    return bool(SEG_LABEL_RE.search(str(first.get('title') or ''))
                or SEG_LABEL_RE.search(str(second.get('title') or '')))


def _split_names(s):
    return [p.strip() for p in re.split(r'\s*,\s*|\s*、\s*|\s*/\s*', strip_ctrl(s)) if p.strip()]


def _merge_row_into(hit, r, singer_union=True):
    """기준 행(hit)에 다른 행(r)의 빈 필드·합집합 정보를 보완한다 (기준 제목·원곡은 유지).
    singer_union=False 이면 기준 소스의 가수를 덮어쓰지 않고 빈 경우에만 채운다."""
    if not str(hit.get('orig') or '').strip() and str(r.get('orig') or '').strip():
        hit['orig'] = strip_ctrl(r['orig']).strip()
    if r.get('end'):
        try:
            hit['end'] = (int(r['end']) if hit.get('end') in (None, '')
                          else max(int(hit['end']), int(r['end'])))
        except (TypeError, ValueError):
            pass
    hit['m'] = sorted(set(hit.get('m') or []) | set(r.get('m') or []))
    names = _split_names(hit.get('singers'))
    if singer_union:
        for nm in _split_names(r.get('singers')):
            if nm and nm not in names:
                names.append(nm)
    elif not names:
        names = _split_names(r.get('singers'))
    indiv = [n for n in names if n not in _UNIT_NAMES]
    if indiv:
        names = indiv
    if names:
        hit['singers'] = ', '.join(names)
    if not str(hit.get('title') or '').strip() and r.get('title'):
        hit['title'] = r['title']
    return hit


def _merge_cluster(group, orig_vote=None):
    """중복 묶음을 한 행으로 — 정보가 많은 행을 대표로 남기고 빈 필드는 서로 보완한다.
    시작은 가장 이른 쪽, 끝은 가장 늦은 쪽, m 은 합집합, 가수는 합집합(유닛명은 개인명이 있으면 뺌)."""
    group = sorted(group, key=lambda r: int(r.get('start') or 0))
    best = max(group, key=row_richness)
    titles = [display_title(r.get('title') or '') for r in group]
    title = display_title(best.get('title') or '') or (min(titles, key=len) if titles else '')
    orig = strip_ctrl(best.get('orig')).strip()
    origs = [strip_ctrl(r.get('orig')).strip() for r in group if strip_ctrl(r.get('orig')).strip()]
    if not orig and origs:
        votes = (orig_vote or {}).get(title_norm_key(title)) or (orig_vote or {}).get(canon_title(title)) or {}
        orig = max(origs, key=lambda o: (votes.get(o, 0), -len(o), -origs.index(o)))
    names = []
    for r in [best] + group:
        for nm in _split_names(r.get('singers')):
            if nm and nm not in names:
                names.append(nm)
    indiv = [n for n in names if n not in _UNIT_NAMES]
    if indiv:
        names = indiv
    starts, ends = [], []
    for r in group:
        try:
            starts.append(int(r.get('start') or 0))
        except (TypeError, ValueError):
            starts.append(0)
        if r.get('end') not in (None, ''):
            try:
                ends.append(int(r['end']))
            except (TypeError, ValueError):
                pass
    row = {'start': min(starts), 'end': None, 'orig': orig}
    end = max(ends) if ends else None
    if end is not None and end > row['start']:
        row['end'] = end
    row['m'] = sorted({i for r in group for i in (r.get('m') or [])})
    if names:
        row['singers'] = ', '.join(names)
    row['title'] = title
    return row


def _rows_match_dup(a, b):
    """두 행이 같은 곡의 중복인가 — 같은/±2초 start + 정규화 제목 일치·고유사도, 또는 기존 45초 규칙."""
    ta, tb = display_title(a.get('title') or ''), display_title(b.get('title') or '')
    try:
        diff = abs(int(a.get('start') or 0) - int(b.get('start') or 0))
    except (TypeError, ValueError):
        return False
    if _version_conflict(ta, tb):
        return False
    if TITLE_MEDLEY_ARROW_RE.search(ta) or TITLE_MEDLEY_ARROW_RE.search(tb):
        return False
    ka, kb = title_match_key(ta), title_match_key(tb)
    if not ka or not kb:
        return False
    if diff <= 10 and ka == kb:
        return True
    if diff <= 2:
        if ka == kb:
            return True
        return same_song_titles(ta, tb) and _orig_compatible(a.get('orig'), b.get('orig'))
    return _time_close(a, b) and titles_are_dup(ta, tb)


def merge_dup_rows(rows, orig_vote=None):
    """한 영상 안의 동일곡 중복을 병합한다 (진짜 재창·메들리·다른 버전은 건드리지 않는다).

    v2.2.25: 기존 45초 규칙에 더해 같은 start(또는 ±2초) + 정규화 제목 일치/고유사도,
    ±10초 + 정규화 제목 완전 일치도 병합한다. 정보가 많은 행을 대표로 남긴다."""
    n = len(rows)
    if n < 2:
        return rows
    parent = list(range(n))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    order = sorted(range(n), key=lambda i: int(rows[i].get('start') or 0))
    for a in range(len(order)):
        i = order[a]
        si = int(rows[i].get('start') or 0)
        for b in range(a + 1, len(order)):
            j = order[b]
            sj = int(rows[j].get('start') or 0)
            if sj - si > 950:
                break
            if find(i) == find(j):
                continue
            ti, tj = rows[i].get('title') or '', rows[j].get('title') or ''
            if _version_conflict(ti, tj) and title_match_key(ti) != title_match_key(tj):
                continue
            dup = _rows_match_dup(rows[i], rows[j])
            if not dup and titles_are_dup(ti, tj):
                dup = _time_close(rows[i], rows[j]) or _segment_pair(rows[i], rows[j]) or _span_inside(rows[i], rows[j])
            if dup:
                parent[find(j)] = find(i)
    groups = {}
    for i in range(n):
        groups.setdefault(find(i), []).append(i)
    out = []
    for idxs in groups.values():
        idxs.sort(key=lambda i: int(rows[i].get('start') or 0))
        out.append(rows[idxs[0]] if len(idxs) == 1 else _merge_cluster([rows[i] for i in idxs], orig_vote))
    out.sort(key=lambda r: (int(r.get('start') or 0), canon_title(r.get('title'))))
    return out


def merge_external_source_rows(primary_rows, secondary_rows, orig_vote=None):
    """우선 소스(예: mechatu-ne-archive)를 기준으로 삼고 보조 소스(2434song.com·seto.li …)는
    빠진 곡을 더하거나 빈 필드만 보완한다. 기준 행의 제목·원곡·가수는 덮어쓰지 않는다."""
    out = [dict(r) for r in primary_rows]
    for sr in secondary_rows:
        r = dict(sr)
        r['title'] = display_title(r.get('title') or '')
        hit = None
        for o in out:
            if _rows_match_dup(o, r):
                hit = o
                break
        if hit is None:
            out.append(r)
        else:
            _merge_row_into(hit, r, singer_union=False)
    out = merge_dup_rows(out, orig_vote)
    out = guard_rows(out)
    out.sort(key=lambda x: (int(x.get('start') or 0), display_title(x.get('title') or '')))
    return out


# ── かいだのおんがくしつ(kaida-music) 자동 연동 (v2.2.92) ────────────────────
# 甲斐田晴 전용 팬 사이트가 Google Apps Script JSON 으로 공개하는 곡·타임스탬프 DB.
# 구조: {tracks:[{videoId,title,artist,startSeconds,endSeconds,duration,isValidTrack}],
#        videos:{videoId:{title,postDate}}}
# 12시간에 한 번만 호출하고, ├기존 행은 건드리지 않고 ├누락 곡 추가·빈 end 보완만 한다.
# 교차검증: kaida 의 end 도 다음 곡 start 와 겹치면 채택하지 않는다(guard_rows 가 절단).
KAIDA_API_URL = ('https://script.google.com/macros/s/'
                 'AKfycbxBaNKBWpnANnqyuziky0ZfCnldoOUf2cEAP9_o7LbiJ3Zr-Mj4_uIszmWEDOGCus8/exec')
KAIDA_MIN_INTERVAL_HOURS = 12
KAIDA_MIN_SEG_SEC = 15


def fetch_kaida_source(url=KAIDA_API_URL, timeout=30):
    """kaida-music GAS JSON 을 읽는다 (API 키 불필요·공개 엔드포인트). 실패 시 None."""
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (niji-archive)'})
        raw = urllib.request.urlopen(req, timeout=timeout).read().decode('utf-8', 'replace')
        data = json.loads(raw)
        if isinstance(data, dict) and isinstance(data.get('tracks'), list):
            return data
    except Exception as e:
        print(f'  [kaida] 불러오기 실패: {e}')
    return None


def _kaida_int(v):
    try:
        s = str(v).strip()
        if s in ('', 'None'):
            return None
        return int(float(s))
    except (TypeError, ValueError):
        return None


def merge_kaida_source(sl, data):
    """kaida-music 트랙을 안전 병합 — 누락 곡 추가와 빈 end 보완만.

    · 같은 제목 행이 이미 있으면(±15초) 빈 orig·빈 end 만 채운다 (기존 값 불변).
    · 제목은 있지만 시작이 크게 다르면(>15초) 교차 병합 의심으로 건너뛴다.
    · 새 곡은 15초 이상 구간이고 영상 길이를 넘지 않을 때만 더한다 (guard_rows 통과 후).
    반환: (추가 곡 수, end 보완 수, 건너뜀 수, 손댄 영상 목록)
    """
    from difflib import SequenceMatcher
    tracks = data.get('tracks') if isinstance(data, dict) else None
    if not tracks:
        return 0, 0, 0, []
    if '甲斐田晴' in sl.get('members', []):
        haru_idx = sl['members'].index('甲斐田晴')
    else:
        sl['members'].append('甲斐田晴')
        haru_idx = len(sl['members']) - 1
    by_vid = {}
    for t in tracks:
        if t.get('isValidTrack') is False:
            continue
        st = _kaida_int(t.get('startSeconds'))
        if st is None or st <= 0:
            continue
        en = _kaida_int(t.get('endSeconds'))
        if en is not None and en <= st:
            en = None
        if en is not None and en - st < KAIDA_MIN_SEG_SEC:
            continue
        title = strip_ctrl(t.get('title') or '').strip()
        if not title:
            continue
        by_vid.setdefault(t.get('videoId'), []).append({
            'title': display_title(title), 'orig': str(t.get('artist') or '').strip(),
            'start': st, 'end': en, 'singers': '甲斐田晴', 'm': [haru_idx],
        })
    added = filled = skipped = 0
    touched = set()

    def _kkey(t):
        base = re.split(r'\s*/\s*', str(t or '').strip())[0]
        return title_norm_key(base)
    for vid, krows in by_vid.items():
        if not re.fullmatch(r'[A-Za-z0-9_-]{11}', str(vid or '')):
            continue
        if vid not in sl['videos']:
            if len(krows) < 3:      # 곡 1~2개짜리(歌ってみた 등)는 세트리스트가 아니다
                continue
            sl['videos'][vid] = []
            meta = (data.get('videos') or {}).get(vid) or {}
            d = str(meta.get('postDate') or '')[:10].replace('/', '-')
            if re.fullmatch(r'\d{4}-\d{2}-\d{2}', d):
                sl.setdefault('meta', {})[vid] = {'d': d, 't': meta.get('title') or ''}
        rows = sl['videos'][vid]
        changed = False
        keycount = {}
        for kr in krows:
            keycount.setdefault(_kkey(kr['title']), set()).add(kr['start'])
        for kr in krows:
            kt = _kkey(kr['title'])
            if len(keycount.get(kt, ())) > 1:
                skipped += 1      # 같은 제목이 여러 시작으로 중복 기록 — 교차검증 불가로 건너뜀
                continue
            cands = [r for r in rows if _kkey(r.get('title') or '') == kt]
            if not cands:
                # 가까운 시작(±8초) + 제목 같음·포함·고유사도(≥0.85) 도 같은 곡으로 본다
                for r in rows:
                    try:
                        if abs(int(r.get('start') or 0) - kr['start']) > 8:
                            continue
                        rk = _kkey(r.get('title') or '')
                        short, long_ = (rk, kt) if len(rk) <= len(kt) else (kt, rk)
                        if (len(short) >= 3 and long_.startswith(short)) or \
                                SequenceMatcher(None, rk, kt).ratio() >= 0.85:
                            cands = [r]
                            break
                    except (TypeError, ValueError):
                        pass
            if cands:
                hit = min(cands, key=lambda r: abs(int(r.get('start') or 0) - kr['start']))
                try:
                    diff = abs(int(hit.get('start') or 0) - kr['start'])
                except (TypeError, ValueError):
                    diff = 999
                if diff > 15:
                    skipped += 1
                    continue
                if kr.get('end') and hit.get('end') in (None, ''):
                    hit['end'] = kr['end']
                    filled += 1
                    changed = True
                if not str(hit.get('orig') or '').strip() and kr.get('orig'):
                    hit['orig'] = kr['orig']
                if not str(hit.get('singers') or '').strip():
                    hit['singers'] = kr['singers']
                if hit.get('m') in (None, []):
                    hit['m'] = list(kr['m'])
                    changed = True
                continue
            rows.append(dict(kr))
            added += 1
            changed = True
        if changed:
            rows.sort(key=lambda r: int(r.get('start') or 0))
            sl['videos'][vid] = guard_rows(rows)
            touched.add(vid)
    return added, filled, skipped, sorted(touched)


def kaida_sync_due(sl, now=None):
    """kaida-music 을 부를 시점인가 — 마지막 호출에서 12시간 경과(또는 기록 없음)."""
    from datetime import timedelta
    now = now or now_kst()
    prev = sl.get('kaidaSyncedAt')
    if not prev:
        return True
    try:
        t = datetime.fromisoformat(str(prev))
        if t.tzinfo is None:
            t = t.replace(tzinfo=now.tzinfo)
        return (now - t) >= timedelta(hours=KAIDA_MIN_INTERVAL_HOURS)
    except Exception:
        return True


# ── 2434song.com 자동 연동 (v2.2.94) ────────────────────────────────────────
# にじさんじ(元)新人男子 歌・ボイスまとめ(2434song.com)의 라이버별 配信内歌唱曲 표.
# 평문 HTML(Cloudflare 없음) 표에서 `?t=초` 시작 시각만 읽는다 — end 는 없다.
# 12시간에 한 번만 호출하고(kaida-music 과 같은 스로틀), 기존 행의 제목·orig·end 는
# 절대 건드리지 않고 없는 방송·없는 곡만 안전하게 병합한다.
SONG2434_MIN_INTERVAL_HOURS = 12
SONG2434_TOL_SEC = 15
SONG2434_SOURCES = {
    'hibachi': {'url': 'https://2434song.com/uta/hibachiuta/', 'member': '緋八マナ'},
    'sumeragi': {'url': 'https://2434song.com/uta/sumeragiuta/', 'member': '皇れお'},
    'hanakagouta': {'url': 'https://2434song.com/uta/hanakagouta/', 'member': '花籠つばさ'},
    'shirose': {'url': 'https://2434song.com/uta/shiroseuta/', 'member': '城瀬いすみ'},
}
_SONG2434_VID_RE = re.compile(r'(?:youtube\.com/(?:live/|watch\?v=|shorts/)|youtu\.be/)([A-Za-z0-9_-]{11})')
_SONG2434_T_RE = re.compile(r'[?&](?:amp;)?t=(\d+)')
_SONG2434_ROW_RE = re.compile(r'<tr\b[^>]*>(.*?)</tr>', re.S | re.I)
_SONG2434_CELL_RE = re.compile(r'<(t[dh])\b([^>]*)>(.*?)</t[dh]>', re.S | re.I)
_SONG2434_A_RE = re.compile(r'<a\b[^>]*href="([^"]*)"[^>]*>(.*?)</a>', re.S | re.I)
_SONG2434_ROWSPAN_RE = re.compile(r'rowspan\s*=\s*"?(\d+)', re.I)
_SONG2434_BR_RE = re.compile(r'<br\s*/?>', re.I)
_SONG2434_TAG_RE = re.compile(r'<[^>]+>')
_SONG2434_DATE_RE = re.compile(r'(\d{4})\.(\d{1,2})\.(\d{1,2})')


def _s2434_text(fragment):
    """HTML 조각 → 텍스트 (`<br>` 는 줄바꿈으로)."""
    s = _SONG2434_BR_RE.sub('\n', str(fragment or ''))
    s = html.unescape(_SONG2434_TAG_RE.sub('', s))
    return '\n'.join(' '.join(line.split()) for line in s.split('\n')).strip()


def _s2434_rows(html_text):
    """2434song 표 → 행마다 [配信枠, 歌唱曲, コラボ, 備考] 4칸 (rowspan 적용, 헤더 행 제외)."""
    out = []
    for table in re.findall(r'<table\b[^>]*>.*?</table>', str(html_text or ''), re.S | re.I):
        active = [None] * 4          # 칸마다 (내용, 남은 행 수)
        for row_html in _SONG2434_ROW_RE.findall(table):
            cells = _SONG2434_CELL_RE.findall(row_html)
            if not cells or any(tag.lower() == 'th' for tag, _, _ in cells):
                continue
            col, vals = 0, [None] * 4
            for _tag, attrs, content in cells:
                while col < 4 and active[col] is not None:
                    vals[col] = active[col][0]
                    active[col] = (active[col][0], active[col][1] - 1)
                    if active[col][1] <= 0:
                        active[col] = None
                    col += 1
                if col >= 4:
                    break
                vals[col] = content
                m = _SONG2434_ROWSPAN_RE.search(attrs)
                rs = int(m.group(1)) if m else 1
                if rs > 1:
                    active[col] = (content, rs - 1)
                col += 1
            while col < 4:
                if active[col] is not None:
                    vals[col] = active[col][0]
                    active[col] = (active[col][0], active[col][1] - 1)
                    if active[col][1] <= 0:
                        active[col] = None
                col += 1
            out.append(vals)
    return out


def parse_song2434_html(html_text):
    """2434song.com 라이버 표 HTML → {videoId: {'d': 'YYYY-MM-DD', 'rows': [{title, orig, start}]}}.

    `?t=초` 가 있는 행만 담는다 (start 만 제공·end 없음). 配信枠 칸에 링크가 없으면
    곡 링크의 영상 ID 를 쓴다. 한 영상 안의 같은 (제목, 시작) 중복은 한 번만.
    """
    out = {}
    seen = {}
    for vals in _s2434_rows(html_text):
        stream_cell, song_cell = vals[0] or '', vals[1] or ''
        vid = None
        for href in re.findall(r'href="([^"]+)"', stream_cell):
            m = _SONG2434_VID_RE.search(html.unescape(href))
            if m:
                vid = m.group(1)
                break
        song = None
        for href, inner in _SONG2434_A_RE.findall(song_cell):
            href = html.unescape(href)
            tm = _SONG2434_T_RE.search(href)
            vm = _SONG2434_VID_RE.search(href)
            title = ' '.join(_s2434_text(inner).split())
            if tm and vm and title:
                song = (vm.group(1), int(tm.group(1)), title)
                break
        if not song:
            continue                # 시작 시각 링크가 없는 행 (제목만 있는 행 등) 은 건너뜀
        if not vid:
            vid = song[0]
        text = _s2434_text(stream_cell)
        dm = _SONG2434_DATE_RE.search(text)
        date = f'{dm.group(1)}-{int(dm.group(2)):02d}-{int(dm.group(3)):02d}' if dm else ''
        orig = ''
        lines = _s2434_text(song_cell).split('\n')
        for ln in lines[1:]:
            ln = ln.strip()
            if ln.startswith('／') or ln.startswith('/'):
                orig = ln[1:].strip()
                break
        rec = out.setdefault(vid, {'d': date, 'rows': []})
        if date and not rec['d']:
            rec['d'] = date
        key = (title_norm_key(song[2]), song[1])
        if key in seen.setdefault(vid, set()):
            continue
        seen[vid].add(key)
        rec['rows'].append({'title': song[2], 'orig': orig, 'start': song[1]})
    return out


def fetch_song2434_source(url, timeout=30):
    """2434song.com 라이버 표 HTML 을 읽는다 (API 키 불필요·평문 HTTP). 실패 시 None."""
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (niji-archive)'})
        raw = urllib.request.urlopen(req, timeout=timeout).read().decode('utf-8', 'replace')
        if '<table' in raw.lower():
            return raw
        print(f'  [2434song] 표가 없는 응답: {url}')
    except Exception as e:
        print(f'  [2434song] 불러오기 실패: {e}')
    return None


def _s2434_titles_same(a, b):
    """2434song 곡명과 기존 행 제목이 같은 곡인가 (표기 차이만 허용)."""
    ta = display_title(strip_track_prefix(strip_ctrl(a or '').strip()).strip())
    tb = display_title(strip_track_prefix(strip_ctrl(b or '').strip()).strip())
    if not ta or not tb:
        return False
    if _version_conflict(ta, tb):
        return False
    return titles_are_dup(ta, tb) or same_song_titles(ta, tb)


def merge_song2434_source(sl, member_ja, parsed, video_meta=None):
    """2434song.com 곡을 안전 병합 — 없는 방송·없는 곡만 더한다.

    · 시작 시각만 있어 end 는 비운다. 기존 행의 제목·orig·end 는 절대 덮어쓰지 않는다.
    · 같은 곡이 이미 있으면(±15초) 빈 orig·빈 m 만 보완하고 넘어간다.
    · 같은 제목인데 시작이 15초 이상 어긋나거나, 기존 곡 구간 안에 들어오거나,
      기존 행과 시작이 15초 이내로 겹치거나, 후보가 여럿이면 모호한 매칭으로 건너뛴다.
    · 영상에 없던 방송이면 곡 목록 전체를 새로 넣는다 (meta 제목은 video_meta 에서).
    반환: (추가 영상 수, 추가 곡 수, orig/m 보완 수, 건너뜀 수, 손댄 영상 목록)
    """
    if member_ja in sl.get('members', []):
        midx = sl['members'].index(member_ja)
    else:
        sl.setdefault('members', []).append(member_ja)
        midx = len(sl['members']) - 1
    video_meta = video_meta or {}
    added_videos = added_songs = filled = skipped = 0
    touched = set()

    for vid, vdata in (parsed or {}).items():
        if not re.fullmatch(r'[A-Za-z0-9_-]{11}', str(vid or '')):
            continue
        if is_manual_fixed(vid):
            skipped += len(vdata.get('rows') or [])       # 수동 교정 영상은 건드리지 않는다
            continue
        page_rows = []
        for r in vdata.get('rows') or []:
            st = _kaida_int(r.get('start'))
            if st is None or st < 0:
                continue
            title = display_title(strip_track_prefix(strip_ctrl(r.get('title') or '').strip()).strip())
            orig = strip_ctrl(r.get('orig') or '').strip()
            if not title:
                continue
            if is_non_song_title(title) or is_chapter_noise({'title': title, 'orig': orig}):
                skipped += 1
                continue
            page_rows.append({'title': title, 'orig': orig, 'start': st})
        if not page_rows:
            continue

        if vid not in sl['videos']:
            rows = [{'start': r['start'], 'end': None, 'orig': r['orig'],
                     'title': r['title'], 'm': [midx]} for r in page_rows]
            rows.sort(key=lambda x: int(x.get('start') or 0))
            rows = guard_rows(rows)
            if not rows:
                continue
            sl['videos'][vid] = rows
            meta = video_meta.get(vid) or {}
            sl.setdefault('meta', {})[vid] = {
                'd': vdata.get('d') or meta.get('d') or '',
                't': meta.get('t') or '',
            }
            added_videos += 1
            added_songs += len(rows)
            touched.add(vid)
            continue

        rows = sl['videos'][vid]
        changed = False
        added_here = False
        for r in page_rows:
            cands = [o for o in rows if _s2434_titles_same(o.get('title'), r['title'])]
            if cands:
                diffs = []
                for o in cands:
                    try:
                        diffs.append(abs(int(o.get('start') or 0) - r['start']))
                    except (TypeError, ValueError):
                        diffs.append(10 ** 9)
                close = [d for d in diffs if d <= SONG2434_TOL_SEC]
                if len(close) != 1:
                    skipped += 1        # 15초 이상 어긋난 중복·후보 여럿 = 모호한 매칭
                    continue
                hit = cands[diffs.index(close[0])]
                if not str(hit.get('orig') or '').strip() and r['orig']:
                    hit['orig'] = r['orig']
                    filled += 1
                    changed = True
                if not hit.get('m'):
                    hit['m'] = [midx]
                    changed = True
                elif midx not in hit['m']:
                    hit['m'] = sorted(set(hit['m']) | {midx})
                    changed = True
                continue
            conflict = False
            for o in rows:
                try:
                    os_ = int(o.get('start') or 0)
                except (TypeError, ValueError):
                    continue
                if abs(os_ - r['start']) <= SONG2434_TOL_SEC:
                    conflict = True     # 같은 순간에 다른 곡이 이미 있다
                    break
                oe = o.get('end')
                if oe not in (None, '') and os_ < r['start'] < int(oe):
                    conflict = True     # 기존 곡 구간 안에 들어온다 — end 를 자를 수 없다
                    break
            if conflict:
                skipped += 1
                continue
            rows.append({'start': r['start'], 'end': None, 'orig': r['orig'],
                         'title': r['title'], 'm': [midx]})
            added_songs += 1
            added_here = True
            changed = True
        if changed:
            if added_here:
                rows.sort(key=lambda x: int(x.get('start') or 0))
                rows = guard_rows(rows)      # 새로 더한 행이 있을 때만 구간 가드
            sl['videos'][vid] = rows
            touched.add(vid)
    return added_videos, added_songs, filled, skipped, sorted(touched)


def song2434_sync_due(sl, now=None):
    """2434song.com 을 부를 시점인가 — 마지막 호출에서 12시간 경과(또는 기록 없음)."""
    now = now or now_kst()
    prev = sl.get('song2434SyncedAt')
    if not prev:
        return True
    try:
        t = datetime.fromisoformat(str(prev))
        if t.tzinfo is None:
            t = t.replace(tzinfo=now.tzinfo)
        return (now - t) >= timedelta(hours=SONG2434_MIN_INTERVAL_HOURS)
    except Exception:
        return True


def sync_song2434(sl, video_meta=None, fetch=None):
    """2434song.com 4명 표를 받아 병합한다. 네 페이지를 모두 받았을 때만 동기화 시각을 남긴다.

    반환: (모두 수신, 추가 영상, 추가 곡, 보완, 건너뜀, 손댄 영상 목록)
    """
    fetch = fetch or fetch_song2434_source
    ok_all = True
    tot = [0, 0, 0, 0]
    touched = set()
    for key, src in SONG2434_SOURCES.items():
        html_text = fetch(src['url'])
        if not html_text:
            ok_all = False
            continue
        parsed = parse_song2434_html(html_text)
        av, asongs, filled, skipped, tch = merge_song2434_source(sl, src['member'], parsed, video_meta)
        tot[0] += av
        tot[1] += asongs
        tot[2] += filled
        tot[3] += skipped
        touched.update(tch)
        print(f'2434song[{key}]: {len(parsed)}영상 · +{asongs}곡 · 보완 {filled} · 건너뜀 {skipped}')
    return ok_all, tot[0], tot[1], tot[2], tot[3], sorted(touched)


def build_orig_votes(sl):
    """제목별 원곡 표기 다수결 표 — 중복 병합 때 어느 orig 를 남길지 정한다."""
    votes = {}
    for rows in sl['videos'].values():
        for r in rows:
            o = strip_ctrl(r.get('orig')).strip()
            k = title_norm_key(display_title(r.get('title') or ''))
            if not o or not k:
                continue
            votes.setdefault(k, {})
            votes[k][o] = votes[k].get(o, 0) + 1
    return votes


def finalize_data(sl):
    """저장 전 공통 정리 — 제어 문자·비노래 챕터·표기 통일·중복 병합, 곡수/영상수 재계산."""
    votes = build_orig_votes(sl)
    dropped_nonsong = dropped_dup = 0
    for vid, rows in list(sl['videos'].items()):
        if is_manual_fixed(vid):
            continue                      # 수동 교정 영상은 자동 정리를 건너뛴다
        kept = []
        for r in rows:
            for f in ('title', 'orig', 'singers'):
                if isinstance(r.get(f), str):
                    r[f] = strip_ctrl(r[f])
            if isinstance(r.get('title'), str):
                r['title'] = display_title(r['title'])
            if is_non_song_title(r.get('title')) or is_chapter_noise(r):
                dropped_nonsong += 1
                print(f"  − [비노래 챕터] {vid} {r.get('start')} {str(r.get('title'))[:40]}")
                continue
            kept.append(r)
        merged = merge_dup_rows(kept, votes)
        merged = guard_rows(merged)
        dropped_dup += max(0, len(kept) - len(merged))
        sl['videos'][vid] = merged
    sl['videoCount'] = len(sl['videos'])
    sl['songCount'] = sum(len(v) for v in sl['videos'].values())
    return dropped_nonsong, dropped_dup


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
    if is_non_song_title(title):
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


# ── 비음악 토크 챕터·타임스탬프 병합 가드 (v2.2.92) ───────────────────────
# 1j-Kh4XsdpE(미니라이브)에 토크 챕터 11개가 곡으로 섞이고, 여러 영상에 다른 가수의
# 세트리스트가 교차 병합된 사고가 있었다. 원곡(orig) 표기가 없는 행만 대상으로
# 명백한 토크·챕터 제목을 거르고, 실제 곡(orig 있음)의 구간 안에 겹쳐 들어온 행은
# 유튜브 챕터를 잘못 가져온 것으로 보고 버린다.
CHAPTER_NOISE_RE = re.compile(
    r'の話|のお話|の印象|のピアノと|メンバー紹介|自己紹介|リハの話|にいうやつ|に変更|ラスト1曲の時に'
    r'|歌唱終了|素材提供|画面入り|^感謝$|^合唱$|^入り。?$|^Cパート$|パート$|コーナー$'
    r'|読み上げ|雑談|トーク|告知|お知らせ|休憩|待機|振り返り|感想', re.I)
CHAPTER_QUESTION_END_RE = re.compile(r'[?？]\s*$')
TRACK_NUMBER_PREFIX_RE = re.compile(r'^\s*[#♡♥★☆♪]?\s*\d{1,3}\s*[.．、:：)）]\s*(.+)$')


def strip_track_prefix(title):
    """`2. シュガーソング…` 같은 순번 접두어를 뗀다 — `8.32` 같은 숫자 곡명은 유지."""
    t = str(title or '')
    m = TRACK_NUMBER_PREFIX_RE.match(t)
    if m and m.group(1).strip() and not m.group(1).strip()[:1].isdigit():
        return m.group(1).strip()
    return t


def is_chapter_noise(row):
    """원곡(orig) 표기가 없는 토크·챕터 잡음 행인가."""
    if str(row.get('orig') or '').strip():
        return False
    t = str(row.get('title') or '').strip()
    if not t:
        return False
    if CHAPTER_NOISE_RE.search(t):
        return True
    if CHAPTER_QUESTION_END_RE.search(t):
        return True
    return False


def drop_nested_chapters(rows):
    """원곡 있는 실제 곡의 start~end 안에 겹쳐 들어온 orig 없는 챕터 행을 버린다."""
    out = []
    songs = [r for r in rows if str(r.get('orig') or '').strip() and r.get('end') not in (None, '')]
    for r in rows:
        if str(r.get('orig') or '').strip():
            out.append(r)
            continue
        s = int(r.get('start') or 0)
        nested = False
        for o in songs:
            try:
                if int(o.get('start') or 0) < s < int(o['end']):
                    nested = True
                    break
            except (TypeError, ValueError):
                continue
        if not nested:
            out.append(r)
    return out


def guard_rows(rows, video_duration=None):
    """출처를 섞은 뒤 저장 전 가드 — 구조 충돌(역전·겹침·교차 병합)을 막는다.

    · orig 없는 토크 챕터·실제 곡 안에 겹친 orig 없는 행은 뺀다.
    · end <= start → end 를 비운다 (지어내지 않음).
    · start 가 영상 길이 이상이면 뺀다 (재생 불가).
    · 같은 start·다른 제목에 end 없는 행이 겹치면 정보 적은 쪽을 빼고,
      앞 행 end 가 다음 곡 start 를 넘으면 다음 start 로 자른다 (겹침 금지).
    """
    rows = [dict(r) for r in rows if isinstance(r, dict)]
    rows = drop_nested_chapters(rows)
    rows = [r for r in rows if not is_chapter_noise(r)]
    if video_duration:
        rows = [r for r in rows if 0 <= int(r.get('start') or 0) < int(video_duration) + 30]
    for r in rows:
        try:
            st = int(r.get('start') or 0)
        except (TypeError, ValueError):
            st = 0
        e = r.get('end')
        if e not in (None, ''):
            try:
                if int(e) <= st:
                    r['end'] = None
            except (TypeError, ValueError):
                r['end'] = None
    rows.sort(key=lambda r: (int(r.get('start') or 0), str(r.get('title') or '')))
    i = 0
    out = []
    while i < len(rows):
        j = i + 1
        while j < len(rows) and int(rows[j].get('start') or 0) == int(rows[i].get('start') or 0):
            j += 1
        group = rows[i:j]
        if len(group) > 1:
            has_orig = [r for r in group if str(r.get('orig') or '').strip()]
            no_end = [r for r in group if r.get('end') in (None, '')]
            if has_orig and no_end and len(no_end) < len(group):
                drop = set(id(r) for r in no_end)
                group = [r for r in group if id(r) not in drop]
            elif len(no_end) == len(group):
                group = [max(group, key=row_richness)]
        out.extend(group)
        i = j
    for k in range(len(out) - 1):
        a, b = out[k], out[k + 1]
        if a.get('end') in (None, ''):
            continue
        try:
            if int(a['end']) > int(b.get('start') or 0) > int(a.get('start') or 0):
                a['end'] = int(b['start'])
        except (TypeError, ValueError):
            pass
    return out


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
            # 판본·키·편곡 표시는 곡 이름이 아니므로 떼어낸다 (short ver. · partial · [Key -1] …)
            # 단 (short ver.)·(partial)·(Verse) 같은 '구간' 표시는 중복 병합에 쓰이므로 남긴다
            if SEG_LABEL_RE.search(inner):
                break
            t = t[:m.start()].rstrip()
            if len(t) < 2:
                break
            continue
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
        row['title'] = display_title(title)
        if singers:
            row['singers'] = singers
        if is_chat_row(row) or is_chapter_noise(row):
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


def songs_only_for(title):
    """토크형(朝活·雑談·振り返り)만 Holodex songs 만 본다 — 순수 弾き語り·연주 방송은 설명·댓글까지."""
    return bool(TALK_RE.search(title)) and not KARAOKE_RE.search(title)


def _vdate(s):
    try:
        return date.fromisoformat(str(s or '')[:10])
    except ValueError:
        return None


def sources_from_hd(hd, songs_only):
    """Holodex 응답 → [(출처, 행)] — songs → 설명 → 댓글 순으로 모은다."""
    out = []
    if hd.get('songs'):
        rows = []
        for s in hd['songs']:
            row = {'title': s.get('name', '') or '', 'orig': s.get('original_artist', '') or '',
                   'start': int(s.get('start') or 0)}
            if s.get('end'):
                row['end'] = int(s['end'])
            if row['title']:
                rows.append(row)
        if rows:
            out.append(('holodex', rows))
    if not songs_only:
        desc_rows = parse_ts_lines(hd.get('description', ''))
        if desc_rows:
            out.append(('desc', desc_rows))
        best = []
        for c in (hd.get('comments') or []):
            c_rows = parse_ts_lines(c.get('message', ''))
            if len(c_rows) > len(best):
                best = c_rows
        if len(best) >= 3:
            out.append(('comment', best))
    return out


def looks_like_english_chat(title):
    """英文 잠담 댓글 타임스탬프인가 (곡 행에는 보통 'by · - · /' 로 아티스트가 붙는다)."""
    t = str(title or '').strip()
    if not t or not re.search(r'[A-Za-z]', t):
        return False
    if re.search(r'[\u3040-\u30ff\u3400-\u9fff]', t):
        return False
    if EN_SEP_RE.search(t):
        return False
    return len(t.split()) >= 4


def combine_sources(sources, base_idxs, video_title, m_keys, members, name_idx):
    """출처를 합쳐 저장할 행을 만든다 — Holodex songs 가 5곡 이상이면 그것이 바탕이 된다."""
    cleaned = []
    for src, rows in sources:
        if src != 'holodex':
            if len(rows) >= 6 and sum(1 for r in rows if looks_like_english_chat(r.get('title'))) * 2 >= len(rows):
                continue              # 영문 잡담 댓글 목록 — 세트리스트가 아니다
            rows = [r for r in rows if not looks_like_english_chat(r.get('title'))]
        with_m = [{**r, 'm': base_idxs} for r in rows]
        if src != 'holodex' and looks_like_chapter_list(with_m):
            continue
        c, _ = clean_rows(with_m, video_title, m_keys, members, name_idx)
        if c:
            cleaned.append((src, merge_dup_rows(c)))
    if not cleaned:
        return []
    base_i = None
    for i, (src, rows) in enumerate(cleaned):
        if src == 'holodex' and len(rows) >= 5:
            base_i = i
            break
    if base_i is None:
        base_i = max(range(len(cleaned)),
                     key=lambda i: (len(cleaned[i][1]), -source_rank(cleaned[i][0])))
    out = [dict(r) for r in cleaned[base_i][1]]
    for i, (src, rows) in enumerate(cleaned):
        if i == base_i:
            continue
        for r in rows:
            if src != 'holodex' and not str(r.get('orig') or '').strip():
                continue      # 원곡 없는 잡담 타임스탬프가 섞이는 것을 막는다
            hit = None
            for o in out:
                if _rows_match_dup(o, r):
                    hit = o
                    break
            if hit is None:
                out.append(dict(r))
                continue
            _merge_row_into(hit, r)
    out = merge_dup_rows(out)
    out = guard_rows(out)
    out.sort(key=lambda x: int(x.get('start') or 0))
    return out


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
            if is_manual_fixed(vid):
                print(f'  · 수동 교정 보호 — 재점검 건너뜀 {vid}')
                continue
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
        finalize_data(sl)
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

    def fetch_hd(vid):
        for attempt in range(4):
            try:
                req = urllib.request.Request(f'https://holodex.net/api/v2/videos/{vid}?c=1',
                                             headers={'X-APIKEY': key, 'User-Agent': 'Mozilla/5.0'})
                return json.loads(urllib.request.urlopen(req, timeout=20).read().decode())
            except urllib.error.HTTPError as e:
                if e.code == 429 and attempt < 3:
                    time.sleep(5 * (attempt + 1))       # 속도 제한 — 잠시 기다렸다 다시
                    continue
                print(f'  [err] {vid}: {e}')
                return None
            except Exception as e:
                print(f'  [err] {vid}: {e}')
                return None
        return None

    cands = {}
    for p in sorted(glob.glob(os.path.join(CHANNELS_DIR, '*.json'))):
        d = load_json(p) or {}
        ch = d.get('id', '')
        for it in d.get('items', []):
            vid = it.get('id', '')
            if not vid or vid in existing or vid in SKIP_VIDS:
                continue
            t = it.get('title', '')
            if 'メン限' in t or 'メンバー限定' in t:
                continue
            if NONSONG_STREAM_RE.search(t):
                continue                      # 연습·게임·해설 방송 — 세트리스트가 아니다
            if KARAOKE_RE.search(t) and not KARAOKE_SKIP_RE.search(t):
                cands[vid] = (ch, it, False)          # 노래방·歌枠 — songs → 설명 → 댓글
            elif (PERF_RE.search(t) and not PERF_SKIP_RE.search(t)
                  and not is_short_or_clip(it)):
                # 순수 弾き語り·연주 방송도 설명·댓글까지 본다 (朝活·雑談·振り返り만 songs 만)
                cands[vid] = (ch, it, songs_only_for(t))

    for vid, (ch, it, songs_only) in cands.items():
        hd = fetch_hd(vid)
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

        if not base_idxs:
            continue
        sources = sources_from_hd(hd, songs_only)
        rows = combine_sources(sources, base_idxs, raw_t, m_keys, members, name_idx)
        if not rows:
            print(f'  · 건너뜀(남은 곡 없음) {vid} {raw_t[:50]}')
            continue
        sl['videos'][vid] = rows
        sl['meta'][vid] = {'d': it.get('date', ''), 't': raw_t}
        added_vids += 1
        added_songs += len(rows)
        src = '+'.join(s for s, _ in sources)
        print(f'  + {vid} [{src}] {len(rows)}곡 — {raw_t[:45]}')
        time.sleep(0.4)
        if not dry and added_vids % 25 == 0:
            save_setlists(sl)          # 오래 걸리는 백필 — 중간에 끊겨도 진행분은 남긴다

    # ── 최근 방송 재수집 (v2.2.21) ──────────────────────────────────
    # 이미 저장된 영상이라도 최근 7일 이내, 또는 최근 14일 이내인데 곡이 2곡 이하면
    # 건너뛰지 않고 다시 조회해 새로 찾은 곡을 더한다 (기존 곡은 지우지 않는다).
    refetch, refetched, refetch_added = [], 0, 0
    today = now_kst().date()
    for vid, rows in sl['videos'].items():
        if is_manual_fixed(vid):
            continue
        d = _vdate((sl['meta'].get(vid) or {}).get('d'))
        if not d:
            continue
        age = (today - d).days
        if 0 <= age <= 7 or (8 <= age <= 14 and len(rows) <= 2):
            refetch.append(vid)

    for vid in refetch:
        rows0 = sl['videos'].get(vid) or []
        meta = sl['meta'].get(vid) or {}
        raw_t = meta.get('t') or ''
        hd = fetch_hd(vid)
        if hd is None:
            continue
        raw_t = raw_t or hd.get('title') or ''
        base_idxs = video_member_idxs(rows0)
        if not base_idxs:
            continue
        m_keys = member_keys_of(base_idxs, members, name_idx, unit_map)
        sources = sources_from_hd(hd, songs_only_for(raw_t))
        new_rows = combine_sources(sources, base_idxs, raw_t, m_keys, members, name_idx)
        added = 0
        out = [dict(r) for r in rows0]
        for r in new_rows:
            hit = None
            for o in out:
                if _rows_match_dup(o, r):
                    hit = o
                    break
            if hit is None:
                out.append(dict(r))
                added += 1
                continue
            _merge_row_into(hit, r)
        merged = merge_dup_rows(out)
        merged = guard_rows(merged)
        merged.sort(key=lambda x: int(x.get('start') or 0))
        if added or len(merged) != len(rows0):
            sl['videos'][vid] = merged
            if raw_t:
                sl['meta'].setdefault(vid, {})
                sl['meta'][vid]['t'] = raw_t
            refetched += 1
            refetch_added += max(0, len(merged) - len(rows0))
            print(f'  ~ {vid} 재수집 {len(rows0)}→{len(merged)}곡 [{len(sources)}출처] — {raw_t[:45]}')
        else:
            print(f'  ~ {vid} 다시 봤지만 새 곡 없음 ({len(rows0)}곡) — {raw_t[:40]}')
        time.sleep(0.4)

    # ── kaida-music(かいだのおんがくしつ) 교차검증 병합 (v2.2.92) ─────────────
    kaida_touched = []
    kaida_added = kaida_filled = kaida_skipped = 0
    kaida_checked = False
    if '--no-kaida' not in sys.argv and kaida_sync_due(sl):
        kdata = fetch_kaida_source()
        if kdata:
            kaida_checked = True
            kaida_added, kaida_filled, kaida_skipped, kaida_touched = merge_kaida_source(sl, kdata)
            sl['kaidaSyncedAt'] = now_kst().isoformat(timespec='seconds')
            print(f'kaida-music: +{kaida_added}곡 · end 보완 {kaida_filled} · 건너뜀 {kaida_skipped} '
                  f'· {len(kaida_touched)}영상')

    # ── 2434song.com 교차검증 병합 (v2.2.94) ─────────────────────────────
    s2434_checked = False
    s2434_added_v = s2434_added = s2434_filled = s2434_skipped = 0
    s2434_touched = []
    if '--no-2434song' not in sys.argv and song2434_sync_due(sl):
        vmeta = {}
        for p in sorted(glob.glob(os.path.join(CHANNELS_DIR, '*.json'))):
            d = load_json(p) or {}
            for it in d.get('items', []):
                v = it.get('id')
                if v and v not in vmeta:
                    vmeta[v] = {'t': it.get('title') or '', 'd': it.get('date') or ''}
        s2434_ok, s2434_added_v, s2434_added, s2434_filled, s2434_skipped, s2434_touched = \
            sync_song2434(sl, vmeta)
        if s2434_ok:
            s2434_checked = True
            sl['song2434SyncedAt'] = now_kst().isoformat(timespec='seconds')
            print(f'2434song.com: +{s2434_added_v}영상 · +{s2434_added}곡 · 보완 {s2434_filled} '
                  f'· 건너뜀 {s2434_skipped} · {len(s2434_touched)}영상')
        else:
            print('2434song.com: 일부 페이지 수신 실패 — song2434SyncedAt 은 다음 실행에서 다시 시도')

    members = list(sl['members'])
    sl['members'] = members
    sl['videoCount'] = len(sl['videos'])
    sl['songCount'] = sum(len(v) for v in sl['videos'].values())
    sl['generatedAt'] = now_kst().isoformat(timespec='seconds')
    if (added_vids or refetched or kaida_checked or kaida_touched
            or s2434_checked or s2434_touched) and not dry:
        save_setlists(sl)
    print(f'Done: +{added_vids} videos / +{added_songs} songs · 재수집 {refetched}건(+{refetch_added}곡) '
          f'· kaida +{kaida_added}곡/보완 {kaida_filled} '
          f'· 2434song +{s2434_added}곡 '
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
        elif re.search(r'/[\s　]', after):
            # '곡명/ 아티스트' 처럼 슬래시 뒤에만 공백이 있는 표기 (댓글 세트리스트에서 흔하다)
            p = re.split(r'/[\s　]', after, 1)
            if len(p[0].strip()) >= 2 and len(p[1].strip()) <= 40:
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


def refresh_song_readings():
    """곡 검색 읽기 인덱스(data/setlist-search-index.json)를 새 세트리스트에 맞춰 갱신한다.

    pykakasi·hanja 가 없으면 건너뛴다(수집 자체는 계속). 그때는 README 대신 이 줄이 남는다.
    """
    try:
        import pykakasi  # noqa: F401
        import hanja  # noqa: F401
    except ImportError:
        print('[song-readings] pykakasi/hanja 없음 — 곡 검색 인덱스는 건너뜁니다 (pip install pykakasi hanja)')
        return
    try:
        import build_song_readings
        build_song_readings.write_index()
        print('[song-readings] 곡 검색 인덱스 확인 완료')
    except Exception as e:
        print(f'[song-readings] 인덱스 생성 실패: {e}')


if __name__ == '__main__':
    main()
    refresh_song_readings()
