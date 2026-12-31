/**
 * Tagging: auto tags from title keywords, series detection, and user-defined tags.
 */

import { CAT_LABEL, KIND_LABEL, SHORT_NAMES, TAB_NAMES } from '../core/constants.js';
import { X_SVG } from '../core/icons.js';
import { S } from '../core/store.js';
import { esc } from '../core/utils/format.js';
import { scheduleSync } from './drive.js';
import { allItems, getCustomItems } from './library.js';
import { chLabel, isClip, isShort as isShortItem } from './channel-model.js';
import { hasSetlist } from './setlists.js';
import { store } from '../core/storage.js';

export const TAG_KEY = 'bg_tags';

const CAT_ORDER = ['song', 'talk', 'game', 'collab', 'mengen'];

const BASE_LABELS = CAT_ORDER.map(k => CAT_LABEL[k]);

const BASE_KEY = {};

CAT_ORDER.forEach(k => { BASE_KEY[CAT_LABEL[k]] = k; });

const UNIT_CH_IDS = ['oriens', 'rofmao', 'vdlz', 'rhyzygy', 'chronoir', 'seitokai', 'voltaction', 'speciale', 'skm', 'splare'];

export function normTagKey(s){ return String(s == null ? '' : s).toLowerCase().replace(/[\s·・.,|/()\[\]{}【】『』「」\-_～~!?！？#＃]/g, ''); }

/* 시리즈 묶기용 정규화 키 — NFKC·소문자, 앞 기호 제거, 띄어쓰기와 콜론(`:`·`：`) 무시.
   그래서 `LoL`/`LOL`/`lol`, `Deadlock`/`DEADLOCK`, `PoE2`/`POE2`, `KZHCUPinLoL`/`KZHCUPinLOL` 처럼
   대소문자·띄어쓰기만 다른 표기가 한 시리즈로 묶이고 가장 많이 쓰인 표기가 대표가 된다. */
function seriesKeyNorm(s){
    return normTagKey(String(s == null ? '' : s).normalize('NFKC').replace(/^[^\p{L}\p{N}]+/u, '')).replace(/[:：]/g, '');
  }

function orderTags(arr){
    const base = [], extra = [];
    (arr || []).forEach(t => { if (BASE_KEY[t]) base.push(t); else extra.push(t); });
    base.sort((a, b) => CAT_ORDER.indexOf(BASE_KEY[a]) - CAT_ORDER.indexOf(BASE_KEY[b]));
    return base.concat(extra).filter((t, i, a) => a.indexOf(t) === i);
  }

export function normTagList(arr){
    const out = [];
    (Array.isArray(arr) ? arr : []).forEach(x => {
      const v = String(x == null ? '' : x).trim().replace(/^#+/, '').slice(0, 20);
      if (v && !out.includes(v) && out.length < 12) out.push(v);
    });
    return orderTags(out);
  }

let tagMap = null;

export function loadTags(force){
    if (tagMap && !force) return tagMap;
    let o = null;
    try { o = JSON.parse(store.getItem(TAG_KEY) || '{}'); } catch (e) { o = null; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) o = {};
    const out = {};
    Object.keys(o).forEach(id => {
      if (!Array.isArray(o[id])) return;
      out[id] = normTagList(o[id]);
    });
    tagMap = out;
    return tagMap;
  }

export function saveTagMap(silent){
    try { store.setItem(TAG_KEY, JSON.stringify(tagMap || {})); } catch (e) { console.warn('tag save fail', e); }
    if (!silent) scheduleSync();
  }

export function getUserTags(id){ const m = loadTags(); return Array.isArray(m[id]) ? m[id].slice() : null; }

export function setUserTags(id, arr){
    const m = loadTags();
    m[id] = normTagList(arr);
    saveTagMap();
    return m[id];
  }

export function clearUserTags(id){
    const m = loadTags();
    delete m[id];
    saveTagMap();
  }

export function userTagCount(){ return Object.keys(loadTags()).length; }

const ASAKATSU_RE = /朝活|朝カツ|朝雑談|朝配信|朝枠|ニチアサ|아사카츠|니치아사|아침\s*방송|아침\s*잡담|아침\s*활동/i;

/* 제목에 아침 인사·'朝'가 있는 아침 시간대(05:50~08:59) 방송까지 朝活 로 묶는다 —
   레오 `【 雑談 】おはよ、クリスマスの朝らしいぜ` 06:30 처럼 제목에 朝活 이라는 말을
   안 쓴 아침방송까지. 게임·노래만 하는 방송(잡담 없음)은 아사카츠로 보지 않는다.
   04:xx~05:49 새벽 방송과 09:00 이후(09:57 대회·11:46 버거·11:58 점심잡담)는 제외,
   제목에 朝活 등 ASAKATSU_RE 가 직접 적힌 방송은 시간 무관 유지. */
const ASAKATSU_MORNING_RE = /おはよ|おはよう|오하요|朝|아침/i;
const ASAKATSU_MORNING_FROM = 5 * 60 + 50;   // 05:50 (분 단위)
const ASAKATSU_MORNING_TO = 8 * 60 + 59;     // 08:59
const ASAKATSU_TAG = '朝活';
/* 시리즈 태그(`extractSeriesKey` 가 돌려주는 키 — 12/27부터 표시는 朝活 하나).
   시리즈 탭 필터·검색은 이 키를 그대로 쓰고, 태그 칩에는 朝活 만 노출한다. */
const ASAKATSU_SERIES_KEY = '아사카츠 (아침방송)';
const CLIP_TAG = '클립';
const ASAKATSU_REGULAR_DAYS = 90;
const ASAKATSU_REGULAR_MIN = 3;

let CAT_KW = {mengen: [], song: [], talk: [], game: [], collab: []};

/* 잡담(talk)에서 분리한 독립 태그 — tag-rules.json `subKw`(표시 이름 → 키워드).
   기념·동시시청·라디오·ASMR·凸待ち·逆凸 는 잡담 키워드가 함께 있을 때만 잡담이 붙고,
   그것만 있으면 잡담·기본값(게임) 없이 이 태그만 단다(표시는 朝活 처럼 일본어 그대로,
   한글 `도츠마치`·`역도츠` 검색은 search.js 동의어가 받는다). */
let SUB_KW = {};

/* 잡담에서 분리해 나온 6종 — 이것만 걸린 방송은 기본값(잡담/게임)을 억지로 붙이지 않는다.
   노래 세부 태그(歌枠·弾き語り·歌ってみた)와 大会·オフコラボ 는 기본값(노래·게임)을 그대로 둔다. */
const TALK_SPLIT_TAGS = new Set(['기념', '동시시청', '라디오', 'ASMR', '凸待ち', '逆凸']);

let CAT_RE = {song: [], talk: [], game: [], collab: [], mengen: []};

let SERIES_JUNK_NORM = new Set();

/* 게임·시리즈 표기 통일 — tag-rules.json `seriesAlias`(변형 → 표시 이름).
   앞 `#`·👑 같은 기호와 전각/반각(NFKC), 영문 대소문자 차이는 같은 키로 본다. */
let SERIES_ALIAS = new Map();

/* 채널 한정 시리즈 별칭 — tag-rules.json `channelSeriesAlias`(채널 → { 변형 → 표시 이름 }).
   예: RhyZyGy 의 `【アフタートーク】` 는 같은 달 `【CONCERT】` 정기 연주회의 2부라 같은 시리즈로 묶는다. */
let CH_SERIES_ALIAS = new Map();

/* 위 별칭이 가리키는 표시 이름들(채널별 Set) — 멤버십 전용 영상이라도 이 시리즈 이름이
   제목 【…】 에 그대로 있으면 멘겐으로 덮지 않고 그 시리즈로 묶는다 (v2.3.0). */
let CH_SERIES_TARGETS = new Map();

function seriesAliasKey(s){
    return String(s || '').normalize('NFKC').replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

function applySeriesAlias(k){
    if (!k || !SERIES_ALIAS.size) return k;
    return SERIES_ALIAS.get(seriesAliasKey(k)) || k;
  }

function applyChannelSeriesAlias(ch, k){
    if (!ch || !k || !CH_SERIES_ALIAS.size) return '';
    const m = CH_SERIES_ALIAS.get(ch);
    return (m && m.get(seriesAliasKey(k))) || '';
  }

export async function loadTagRules(){
    try {
      const res = await fetch('data/tag-rules.json', {cache: 'no-store'});
      if (!res.ok) return;
      const d = await res.json();
      if (d.catKw) CAT_KW = d.catKw;
      if (d.subKw && typeof d.subKw === 'object' && !Array.isArray(d.subKw)) SUB_KW = d.subKw;
      if (d.catRe) {
        const nextRe = {};
        Object.keys(d.catRe).forEach(k => {
          nextRe[k] = [];
          (d.catRe[k] || []).forEach(p => {
            /* 잘못된 정규식 하나가 catRe 전체와 seriesJunk 적재까지 멈추지 않게 그 패턴만 건너뛴다. */
            try { nextRe[k].push(new RegExp(p)); } catch (e) { console.warn('tag rule regex skip', k, p, e); }
          });
        });
        CAT_RE = nextRe;
      }
      if (Array.isArray(d.seriesJunk)) SERIES_JUNK_NORM = new Set(d.seriesJunk.map(seriesKeyNorm));
      if (d.seriesAlias && typeof d.seriesAlias === 'object') {
        SERIES_ALIAS = new Map(Object.entries(d.seriesAlias).map(([k, v]) => [seriesAliasKey(k), v]));
      }
      if (d.channelSeriesAlias && typeof d.channelSeriesAlias === 'object') {
        CH_SERIES_ALIAS = new Map(Object.entries(d.channelSeriesAlias).map(([ch, map]) =>
          [ch, new Map(Object.entries(map || {}).map(([k, v]) => [seriesAliasKey(k), v]))]));
        CH_SERIES_TARGETS = new Map(Object.entries(d.channelSeriesAlias).map(([ch, map]) =>
          [ch, new Set(Object.values(map || {}).map(v => seriesAliasKey(v)))]));
      }
      if (typeof seriesFreqCache !== 'undefined') seriesFreqCache = { n: -1, map: {} };
      autoTagCache.clear();
    } catch (e) {}
  }

const autoTagCache = new Map();

/* KST 날짜 문자열(offsetDays 만큼 이동) */
function kstDateStr(offsetDays){
    const k = new Date(Date.now() + 9 * 3600 * 1000 + (offsetDays || 0) * 86400 * 1000);
    const p = n => String(n).padStart(2, '0');
    return `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())}`;
  }

function hhmmMinutesOf(t){
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
    if (!m) return null;
    const h = Number(m[1]);
    const mm = Number(m[2]);
    if (h > 24 || mm > 59) return null;
    return h * 60 + mm;
  }

function asakatsuRaw(it){ return ((it && it.title) || '') + ' ' + ((it && it.koTitle) || ''); }

/* 정기 아침방송 채널 — 최근 90일 안에 朝活 키워드 방송이 3회 이상인 채널.
   레오 `【 雑談 】でたな月曜日` 06:31 처럼 제목에 아침 글자가 없는 매일 아침방송도 잡는다. */
let asakatsuChCache = { n: -1, set: null };

function asakatsuRegularChannels(){
    const n = S.items.size;
    if (asakatsuChCache.n === n && asakatsuChCache.set) return asakatsuChCache.set;
    const today = kstDateStr(0);
    const from = kstDateStr(-ASAKATSU_REGULAR_DAYS);
    const counts = new Map();
    S.items.forEach(it => {
      if (!it || it.isCustom || isShortItem(it)) return;
      const d = String(it.date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today || d < from) return;
      if (!ASAKATSU_RE.test(asakatsuRaw(it))) return;
      counts.set(it.ch, (counts.get(it.ch) || 0) + 1);
    });
    const set = new Set();
    counts.forEach((c, ch) => { if (c >= ASAKATSU_REGULAR_MIN) set.add(ch); });
    asakatsuChCache = { n, set };
    return set;
  }

/* 朝活 태그 — '잡담' 바로 옆에 병기한다. 시리즈 태그 `아사카츠` 가 함께 붙더라도
   朝活 하나만 남긴다(12/27 통일) — isAsakatsuSeriesTag 참고. */
function isAsakatsu(it, base){
    if (!it || it.isCustom || isShortItem(it)) return false;
    if (!base.includes(CAT_LABEL.talk)) return false;
    const raw = asakatsuRaw(it);
    if (ASAKATSU_RE.test(raw)) return true;
    const mins = hhmmMinutesOf(it.time);
    if (mins == null || mins < ASAKATSU_MORNING_FROM || mins > ASAKATSU_MORNING_TO) return false;
    if (ASAKATSU_MORNING_RE.test(raw)) return true;
    return asakatsuRegularChannels().has(it.ch);
  }

/* 자동 태그 오탐 제외 — 제목에 단어가 있어도 실제 그 방송이 아닐 때
   (대회 후일담·커버 얘기·상품 홍보)는 태그를 달지 않는다. */

/* `#大会` — 대회 얘기만 하는 雑談·朝活 방송, 대회 뒤 후일담(振り返り·お疲れ·おつ雑談·
   終わった·終了後·後雑談·打ち上げ·反省会·感想)은 대회로 안 본다. 本番 이 있거나
   スクリム·カスタム 이 적힌 실제 경기는 그대로 둔다. */
const TORNAMENT_REAL_RE = /スクリム|カスタム/;
const TORNAMENT_NOW_RE = /本番/;
const TORNAMENT_AFTER_RE = /振り返り|ふりかえり|お疲れ|おつかれ|おつ雑談|終わった|終了後|後雑談|打ち上げ|反省会|感想/;
const TORNAMENT_TALK_RE = /雑談|朝活|朝カツ|朝雑談|ざつだん/;

function isTournamentTalk(raw){
    if (TORNAMENT_REAL_RE.test(raw) || TORNAMENT_NOW_RE.test(raw)) return false;
    return TORNAMENT_AFTER_RE.test(raw) || TORNAMENT_TALK_RE.test(raw);
  }

/* `#歌ってみた` — 실제 커버곡·MV 가 아니라 그 노래 얘기를 하는 雑談·朝活·感想会·
   振り返り·裏話 방송이면 뺀다. `Official MV`·`Music Video` 가 있거나 제목이
   `【歌ってみた】…` 로 시작하는 실제 커버는 그대로. */
const UTATTEMITA_REAL_RE = /official\s*mv|music\s*video|ミュージック\s*ビデオ/i;
const UTATTEMITA_LEAD_RE = /^\s*[【\[『（(]\s*[#＃]?\s*歌ってみた\s*[】\]』）)]/;
const UTATTEMITA_TALK_RE = /雑談|朝活|朝カツ|朝雑談|ラジオ|感想|振り返り|ふりかえり|裏話|おしゃべり|聴く|聴こう|出た|出る|出たり|上がった|あがった|上がる|あがる|上がって|上げた|上げる|の話|について|予告|語る/;
/* Music Video 에 붙은 Teaser·Trailer·Reaction(リアクション) — 같은 곡의 예고·반응 영상이라
   커버·MV 본편이 아니다(`[Music Video Teaser]`·`[Music Video Reaction]`). UTATTEMITA_REAL_RE
   보다 먼저 걸러 Music Video 가 있다는 이유로 실구분(歌ってみた)으로 남지 않게 한다(v2.3.5). */
const UTATTEMITA_NON_FULL_RE = /(?:music\s*video|official\s*mv).{0,12}(?:teaser|trailer|ティザー|トレーラー|reaction|リアクション)|(?:teaser|trailer|ティザー|トレーラー|reaction|リアクション).{0,12}(?:music\s*video|official\s*mv)/i;

function isUtattemitaTalk(it, raw){
    if (UTATTEMITA_NON_FULL_RE.test(raw)) return true;
    if (UTATTEMITA_REAL_RE.test(raw)) return false;
    if (UTATTEMITA_LEAD_RE.test(String((it && it.title) || ''))) return false;
    return UTATTEMITA_TALK_RE.test(raw);
  }

/* `#기념` — グッズ発売記念·開催記念·記念グッズ·記念ボイス·グッズ紹介 같은 상품·
   캠페인 홍보는 뺀다. 誕生日·生誕祭·周年·万人·新衣装·お披露目·3D·anniversary 같은
   진짜 기념 방송은 그대로. */
const KINEN_REAL_RE = /誕生日|생일|バースデー|生誕祭|周年|万人|新衣装|新ビジュアル|お披露目|3d|anniversary|記念日|記念配信|記念枠|記念雑談/i;
const KINEN_PROMO_RE = /記念\s*(?:グッズ|ボイス|フェア|キャンペーン|プレゼント|特典|商品)|(?:グッズ|商品|ボイス|発売|販売|販売開始|発売開始|開催|リリース|コラボ|オープン).{0,5}記念|記念.{0,5}(?:グッズ|ボイス|販売|発売|開催|フェア|キャンペーン|特典|プレゼント|商品)|グッズ紹介|商品.{0,4}紹介|福袋|POP\s*UP|大感謝祭|キャンペーン|フェア/i;
/* 周年·3Dお披露目·ANNIVERSARY 같은 단어가 제목에 섞여 있어도 グッズ紹介·紹介PV·ティザーPV 는
   상품·티저 홍보물이라 기념 방송이 아니다 — KINEN_REAL_RE 보다 먼저 본다(v2.3.5).
   예: `「ChroNoiR 8th ANNIVERSARY」グッズ紹介PV`·`【グッズ紹介】…お披露目するぞ！`·
   `【Speciale】3Dお披露目ティザーPV`·`【グッズ紹介ソング】… 3rd Anniversary ver.`.
   다만 誕生日記念配信·○周年記念歌枠 같은 진짜 기념 본방은 이 패턴에 걸리지 않아 그대로 남는다. */
const KINEN_HARD_PROMO_RE = /グッズ紹介|紹介\s*PV|ティザー\s*PV|ティーザー\s*PV|teaser/i;

function isKinenPromo(raw){
    if (KINEN_HARD_PROMO_RE.test(raw)) return true;
    if (KINEN_REAL_RE.test(raw)) return false;
    return KINEN_PROMO_RE.test(raw);
  }

/* 제목이 `記念` 키워드로 걸렸지만 상품·캠페인 홍보라 기념 태그를 안 단 항목 —
   기본 태그(게임)를 억지로 붙이지 않고 기념처럼 기본값 없음으로 둔다. */
function isKinenPromoItem(it){
    const raw = ((it && it.title) || '') + ' ' + ((it && it.koTitle) || '');
    const t = raw.toLowerCase();
    const kws = SUB_KW['기념'];
    if (!Array.isArray(kws) || !kws.some(k => t.includes(String(k).toLowerCase()))) return false;
    return isKinenPromo(raw);
  }

/* `#ASMR` — 실제 ASMR·바이노럴 본편이 아니라 보이스 홍보 PV·보이스 동시시청·클립·쇼츠
   같은 짧은 편집본에는 태그를 달지 않는다. 제목에 `PV`·`ボイス` 가 있거나(보이스 제품·
   동시시청), 클립·쇼츠이거나, 5분 미만의 짧은 편집본이면 제외한다. */
const ASMR_PROMO_RE = /(?:^|[^a-z])pv(?:[^a-z]|$)|ボイス/i;
const ASMR_EDIT_MAX_SECS = 5 * 60;

function asmrDurationSecs(it){
    const p = String((it && it.duration) || '').split(':').map(Number);
    if (p.length !== 2 || isNaN(p[0]) || isNaN(p[1])) return null;
    return p[0] * 60 + p[1];
  }

function isAsmrNoise(it, raw){
    if (isClip(it) || isShortItem(it)) return true;
    if (ASMR_PROMO_RE.test(raw)) return true;
    const sec = asmrDurationSecs(it);
    return sec != null && sec < ASMR_EDIT_MAX_SECS;
  }

/* `#お披露目` — 新衣装·3D·2.0·3.0·にじ3D 가 제목에 들어간 발표·공개 방송만.
   `お披露目` 단독은 원신 풀돌·오토바이·티셔츠·사진 자랑처럼 "첫 공개" 뜻의 일상 방송이 섞여서
   (117건 중 35건) 그 키워드가 함께 있을 때만 붙인다. 상품·티저 PV 도 뺀다(v2.3.10).
   제목에 `お披露目` 대신 `はじめまして3D` 로만 쓴 3D 데뷔(五木左京 `JEbBbsqis8E`)도 같은 키워드로 본다(v2.3.13). */
const OHIROME_SCOPE_RE = /新衣装|3D|３Ｄ|2\.0|2\.０|3\.0|3\.０|にじ3D|にじ３D/i;
const OHIROME_PROMO_RE = /(?:^|[^a-z])pv(?:[^a-z]|$)|ティザー|ティーザー|teaser/i;

function isOhiromeOutOfScope(raw){
    if (!OHIROME_SCOPE_RE.test(raw)) return true;
    if (OHIROME_PROMO_RE.test(raw)) return true;
    return isKinenPromo(raw);
  }

/* 공지·발표 전용 방송 제목 — `【告知】超　重　大　発　表`·`重大告知 | …`·`重大発表をさせて頂きます`·
   `【茶番】重大発表の記者会見の様子`. `※告知あり`·`告知もあるぞ`·`告知とPUBG!` 처럼 게임·합방에
   곁들인 告知는 걸지 않는다(줄 시작·`【`·공백 뒤의 `告知` 만 보고 뒤가 구분자일 때). */
const ANNOUNCE_TALK_RE = /重大発表|重大告知|告知配信|(?:^|[【\s|｜])告知(?:[】\s|｜！!]|$)|お知らせがあります|お知らせ！/;

/* 기념·동시시청·라디오·ASMR·凸待ち·逆凸 — 제목(한국어 제목 포함)에 키워드가 있으면
   subKw 의 키 순서대로 표시 이름을 돌려준다. */
function subTagsOf(it){
    const t = ((it.title || '') + ' ' + (it.koTitle || '')).toLowerCase();
    const raw = (it.title || '') + ' ' + (it.koTitle || '');
    const out = [];
    Object.keys(SUB_KW).forEach(label => {
      const kws = SUB_KW[label];
      if (!Array.isArray(kws) || !kws.some(k => t.includes(String(k).toLowerCase()))) return;
      if (label === '大会' && isTournamentTalk(raw)) return;
      if (label === '歌ってみた' && isUtattemitaTalk(it, raw)) return;
      if (label === '기념' && isKinenPromo(raw)) return;
      if (label === 'ASMR' && isAsmrNoise(it, raw)) return;
      if (label === 'お披露目' && isOhiromeOutOfScope(raw)) return;
      out.push(label);
    });
    return out;
  }

function baseTagsOf(it){
    const t = ((it.title || '') + ' ' + (it.koTitle || '')).toLowerCase();
    const hit = c => (CAT_KW[c] || []).some(k => t.includes(k)) || (CAT_RE[c] || []).some(re => re.test(t));
    const has = {};
    CAT_ORDER.forEach(c => { has[c] = hit(c); });

    if (it.mengen === true || it.src === 'mo') has.mengen = true;
    const creditCollab = CREDIT_COLLAB_RE.test(it.title || '') || CREDIT_COLLAB_RE.test(it.koTitle || '');
    if (creditCollab) has.collab = true;
    const chMeta = S.chMap[it.ch];
    const isUnitCh = UNIT_CH_IDS.includes(it.ch) || !!(chMeta && chMeta.isUnit);
    if (it.ch === 'collab' || (Array.isArray(it.guests) && it.guests.length > 0) || (isUnitCh && !has.mengen)) has.collab = true;

    if (!has.talk && /おはよう|오하요/.test(t)) {
      const hh = Number(String(it.time || '').slice(0, 2));
      const morningTime = String(it.time || '').length >= 2 && hh >= 4 && hh <= 11;
      if (morningTime || /雑談|ざつだん|朝/.test(t)) has.talk = true;
    }

    if (has.collab && it.ch !== 'collab' && !(Array.isArray(it.guests) && it.guests.length) && !isUnitCh) {
      const raw = (it.title || '') + ' ' + (it.koTitle || '');
      const asakatsu = ASAKATSU_RE.test(raw);
      const realCollab = creditCollab || /オフコラボ|コラボ配信|합방|\bw\s*\//i.test(raw) || /×/.test(raw);
      if (asakatsu && !realCollab) has.collab = false;
    }

    /* 잡담에서 분리한 독립 태그(기념·동시시청·라디오·ASMR·凸待ち·逆凸)만 걸린 방송에는 기본값을
       억지로 붙이지 않는다 — 잡담은 雑談 같은 잡담 키워드가 함께 있을 때만. */
    const talkSplit = subTagsOf(it).some(t => TALK_SPLIT_TAGS.has(t)) || isKinenPromoItem(it);
    /* 발표·공지 전용 방송(`【告知】超　重　大　発　表`·`重大告知 | …`·`重大発表をさせて頂きます`)은
       게임 키워드가 없으면 기본값 `게임`이 아니라 `잡담`으로 둔다(v2.3.10). `※告知あり` 가 붙은
       게임·합방은 이미 게임/콜라보 태그가 있어 여기까지 오지 않는다. */
    const announceOnly = ANNOUNCE_TALK_RE.test((it.title || '') + ' ' + (it.koTitle || ''));
    if (!has.song && !has.talk && !has.game && !has.collab && !talkSplit) {
      has[announceOnly || has.mengen || it.isCustomCh ? 'talk' : 'game'] = true;
    }
    return CAT_ORDER.filter(c => has[c]).map(c => CAT_LABEL[c]);
  }

const BASE_NORM = new Set(BASE_LABELS.map(seriesKeyNorm));

/* 제목 맨 끝 크레딧 괄호(`【…】`) 안에 `/`(또는 `／`)와 `&`(또는 `＆`)가 둘 다 있으면 두 명 이상
   합동 방송으로 본다 — `【 ざぶぅん/ 緋八マナ & 伊波ライ】`. `/` 없는 `【Q＆A】`·`【Poppy Playtime
   １＆２】`·`【ピカブイ＆PUBG】` 같은 괄호나 `・` 만 쓰는 이름(`【にじさんじ/…】`)은 잡지 않는다. */
const CREDIT_COLLAB_RE = /【([^】]*[/／][^】]*[&＆][^】]*|[^】]*[&＆][^】]*[/／][^】]*)】\s*$/;

const CH_NAME_STATIC = ['にじさんじ', '니지산지', 'nijisanji', 'nijisanji en', 'anycolor', 'にじさんじen'];

let chNameNormCache = { n: -1, set: null };

function channelNameNorms(){
    if (chNameNormCache.n === S.channels.length && chNameNormCache.set) return chNameNormCache.set;
    const set = new Set(CH_NAME_STATIC.map(seriesKeyNorm));
    S.channels.forEach(c => {
      [c.name, c.unit, c.alias, SHORT_NAMES[c.id], TAB_NAMES[c.id], c.id].forEach(v => { if (v) set.add(seriesKeyNorm(v)); });
    });
    chNameNormCache = { n: S.channels.length, set };
    return set;
  }

let seriesFreqCache = { n: -1, map: {} };

function cleanSeriesLabel(raw){
    return String(raw || '')
      .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/[#＃]/g, '')
      .replace(/[（(][^)）]*[)）]/g, ' ')
      .replace(/[『』「」]/g, '')
      .replace(/[\s|]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

function seriesFreqMap(){
    const n = S.items.size + getCustomItems().length;
    if (seriesFreqCache.n === n) return seriesFreqCache.map;
    const map = {};
    allItems().forEach(it => {
      if (it.isCustom) return;
      const k = cleanSeriesLabel(extractSeriesKey(it));
      const nk = seriesKeyNorm(k);
      if (!nk) return;
      if (!map[nk]) map[nk] = { count: 0, forms: {} };
      map[nk].count++;
      map[nk].forms[k] = (map[nk].forms[k] || 0) + 1;
    });
    Object.values(map).forEach(entry => {
      entry.best = Object.entries(entry.forms).sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1];
        const aMixed = /[a-z]/.test(a[0]) && /[A-Z]/.test(a[0]) ? 1 : 0;
        const bMixed = /[a-z]/.test(b[0]) && /[A-Z]/.test(b[0]) ? 1 : 0;
        return bMixed - aMixed;
      })[0][0];
    });
    seriesFreqCache = { n, map };
    if (typeof autoTagCache !== 'undefined') autoTagCache.clear();
    return map;
  }

function seriesTagOf(it){
    if (it.isCustom) return '';
    const k = cleanSeriesLabel(extractSeriesKey(it));
    if (!k || k.length > 20) return '';
    const n = seriesKeyNorm(k);
    if (n.length < 2) return '';
    if (BASE_NORM.has(n) || SERIES_JUNK_NORM.has(n) || channelNameNorms().has(n)) return '';
    const entry = seriesFreqMap()[n];
    if (!entry || entry.count < 2) return '';
    return entry.best || k;
  }

/* 시리즈 태그가 아사카츠 계열(`아사카츠`, 키 그대로 `아사카츠 (아침방송)`)인가 —
   태그 칩에는 朝活 하나로만 보여 준다. */
function isAsakatsuSeriesTag(s){
    const n = normTagKey(s);
    if (!n) return false;
    return n === normTagKey(ASAKATSU_SERIES_KEY) || n === normTagKey('아사카츠');
  }

function autoTags(it){
    if (it.isCustom) {
      const k = it.kind;
      return (k && Object.prototype.hasOwnProperty.call(CAT_LABEL, k)) ? [CAT_LABEL[k]] : [];
    }
    const key = it.id + '|' + (it.title || '') + '|' + (it.koTitle || '');
    let base = autoTagCache.get(key);
    if (!base) {
      base = baseTagsOf(it);
      if (autoTagCache.size > 4000) autoTagCache.clear();
      autoTagCache.set(key, base);
    }
    const s = seriesTagOf(it);
    const seriesAsa = isAsakatsuSeriesTag(s);
    const out = base.slice();
    /* 시리즈 태그가 아사카츠 계열이면 朝活 로 올린다 — 쇼츠 클립은 朝活 를 붙이지 않는다. */
    if (isAsakatsu(it, base) || (seriesAsa && !isShortItem(it))) {
      const i = out.indexOf(CAT_LABEL.talk);
      out.splice(i >= 0 ? i + 1 : out.length, 0, ASAKATSU_TAG);
    }
    /* 잡담에서 분리한 독립 태그는 기본 태그(·朝活) 뒤, 클립·시리즈 앞에 붙인다. */
    subTagsOf(it).forEach(t => { if (!out.includes(t)) out.push(t); });
    if (isClip(it)) out.push(CLIP_TAG);
    /* 아사카츠 시리즈 태그는 朝活 으로 합쳐 따로 붙이지 않는다. */
    if (s && !seriesAsa) out.push(s);
    /* 같은 이름이 두 번 붙지 않게(예: 독립 태그 ASMR + 시리즈 ASMR) 앞의 것만 남긴다. */
    return out.filter((t, i, a) => a.indexOf(t) === i);
  }

export function getTags(it){
    const mine = getUserTags(it.id);
    const out = mine ? mine.slice() : autoTags(it);
    if (!it.isCustom && hasSetlist(it) && !out.includes(CAT_LABEL.song)) {
      out.unshift(CAT_LABEL.song);
    }
    return out;
  }

/* `#태그` 검색 — 이 항목의 실제 태그(getTags: 자동 태그·사용자 태그 포함)에 검색어와 같은
   태그가 붙어 있는지. 대소문자·공백·기호 차이는 normTagKey 로 무시한다(태그 칩 모아보기와
   같은 기준 — 칩을 누른 것과 같은 방송이 걸린다). */
export function itemHasTag(it, name){
    const nk = normTagKey(name);
    if (!nk) return false;
    return getTags(it).some(t => normTagKey(t) === nk);
  }

export function tagKeysOf(it){
    const keys = new Set();
    getTags(it).forEach(t => {
      const k = BASE_KEY[t] || BASE_KEY[String(t).replace(/\s*[（(][^)）]*[)）]\s*$/, '').trim()];
      if (k) keys.add(k);
    });
    return keys;
  }

/* 칩 글자 앞 `#` — 카테고리(노래·잡담·게임·콜라보·멘겐·클립)는 그대로, 태그·시리즈(기념·朝活·시리즈명·
   사용자 태그)는 `#`을 붙여 보여 준다. 표시 전용이라 data-tag-pick 같은 키에는 `#`이 들어가지 않는다. */
function chipText(t){ return (BASE_KEY[t] || t === CLIP_TAG) ? esc(t) : '#' + esc(t); }

/* 피드 카드(방송 목록) 표시 칩 — 대분류 노래·잡담·게임은 카드에서 숨긴다(태그 키·종류 필터·검색엔 그대로). */
const CARD_HIDDEN_TAGS = new Set(['노래', '잡담', '게임']);

/* 채널 배지(`chLabel` — `콜라보 · 마나`, 검색 중 `마나 · 리토`, 유닛 `Oriens`)에 이미 드러난
   `콜라보` 나 항목 종류 배지(`멘겐` 등)와 같은 글자는 태그 칩으로 한 번 더 찍지 않는다.
   필터·검색·태그 편집(getTags)에는 그대로 남고, 화면 표시만 겹치지 않게 한 곳에서 거른다. */
function badgeHiddenSet(it, tags){
    const hidden = new Set();
    if (!it) return hidden;
    const list = tags || [];
    if (it.isCustom) {
      const kindLabel = KIND_LABEL[it.kind] || '일정';
      list.forEach(t => { if (normTagKey(t) === normTagKey(kindLabel)) hidden.add(t); });
      return hidden;
    }
    const label = chLabel(it) || '';
    const parts = label.split(/\s*·\s*/).map(x => x.trim()).filter(Boolean);
    const chMeta = S.chMap[it.ch];
    const unit = UNIT_CH_IDS.includes(it.ch) || !!(chMeta && chMeta.isUnit);
    list.forEach(t => {
      if (t !== '콜라보') return;
      if (parts.includes(t) || parts.length > 1 || unit) hidden.add(t);
    });
    return hidden;
  }

/* 카드·상세 시트 공용 — 실제로 그릴 태그 칩 목록. `card` 면 카드 숨김(노래·잡담·게임)과
   최대 4개 제한까지 같은 자리에서 적용한다. */
export function visibleTagBadges(tags, it, opts){
    const hidden = badgeHiddenSet(it, tags);
    let shown = (tags || []).filter(t => !hidden.has(t));
    if (opts && opts.card) shown = shown.filter(t => !CARD_HIDDEN_TAGS.has(t)).slice(0, 4);
    return shown;
  }

function tagChipHtml(t){
    return `<button type="button" class="tag ${BASE_KEY[t] ? 'cat' : 'ser'} tag-pick" data-tag-pick="${esc(t)}" aria-label="${esc(t)} 태그 방송 모아보기">${chipText(t)}</button>`;
  }

/* 태그 칩 — 누르면 그 태그가 붙은 방송만 모아 본다(data-tag-pick → pickTagFilter).
   상세 시트의 편집 토글(data-tag-base)과는 다른 속성이라 서로 겹치지 않는다. */
export function tagBadgesHtml(tags, it){
    return visibleTagBadges(tags, it).map(tagChipHtml).join('');
  }

/* 피드 카드(방송 목록) 표시 칩 — 멘겐·콜라보 배지(무 #)와 #태그·시리즈만 보여 주고,
   칩이 많아도 최대 4개까지만(중복 배지 제외는 visibleTagBadges 한 곳에서). */
export function cardTagBadgesHtml(tags, it){
    return visibleTagBadges(tags, it, { card: true }).map(tagChipHtml).join('');
  }

export function tagEditBoxHtml(it, tags, isMine){
    const base = CAT_ORDER.map(k => {
      const on = tags.includes(CAT_LABEL[k]);
      return `<button type="button" class="tagchip${on ? ' on' : ''}" data-tag-base="${k}" aria-pressed="${on ? 'true' : 'false'}">${chipText(CAT_LABEL[k])}</button>`;
    }).join('');
    const extraHtml = tags.filter(t => !BASE_KEY[t]).map(t =>
      `<span class="tagchip extra">${chipText(t)}<button type="button" class="tagchip-x" data-tag-del="${esc(t)}" aria-label="${esc(t)} 빼기">${X_SVG}</button></span>`
    ).join('');
    return `<div class="tag-edit-box" id="tagEditBox">` +
      `<h4>태그 수정 <small>${isMine ? '내가 고친 태그' : '자동 태그'}</small></h4>` +
      `<div class="tag-row">${base}</div>` +
      (extraHtml ? `<div class="tag-row">${extraHtml}</div>` : '') +
      `<div class="tag-add-row">` +
        `<input type="text" id="tagInput" class="f-in sm" placeholder="태그 직접 추가 (예: 기념)" maxlength="20" enterkeyhint="done" autocomplete="off">` +
        `<button type="button" class="tag-add-btn" id="tagAdd">추가</button>` +
      `</div>` +
      `<div class="tag-edit-actions">` +
        (isMine
          ? `<button type="button" class="tag-mini" id="tagReset">자동 태그로 되돌리기</button>`
          : `<span class="tag-hint">제목과 시리즈에서 자동으로 붙은 태그예요</span>`) +
        `<button type="button" class="tag-mini" id="tagDone">닫기</button>` +
      `</div>` +
      `</div>`;
  }

const TITLE_BRACKET_RE = /^(?:[#＃]?\d+|最終回|第?\d+[話回]|part\.?\s*\d+)?\s*【([^】]+)】/i;

/* 제목 맨 앞 【…】 라벨을 시리즈 키로 다듬는다 — 없으면 ''. */
function titleBracketKey(raw){
    const m = TITLE_BRACKET_RE.exec(String(raw || '').trim());
    if (!m) return '';
    return m[1]
      .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      /* `【 VCR STORY / 5日目 】`·`【VCRGTA3/#03】`·`【エンドコンテンツ/後編】` 처럼 슬래시 뒤에 붙는
         일차·회차·전후편 꼬리는 시리즈 이름이 아니라 회차 표시라 떼어 낸다. 앞의 `#N` 제거보다 먼저
         해야 `/#03` 꼬리까지 같이 떨어져 `VCRGTA3` 로 남는다. */
      .replace(/\s*[/／]\s*(?:(?:\d+|[一二三四五六七八九十]+)?\s*日目|day\s*\d+|#\s*\d+|part\.?\s*\d+|第?\d+[話回]|前編|後編|最終回)\s*$/i, '')
      /* 끝 `DAY 3` 같은 일차 꼬리 — `#にじGTA DAY1` → `にじGTA` */
      .replace(/\s+day\s*\d+\s*$/i, '')
      .replace(/[#＃]\s*[0-9]+.*/g, '')
      .replace(/[（(][^)）]*[)）]/g, '')
      /* 맨 앞 `#`·`＃`·공백·`|` 와 끝 `|`·`｜`·공백은 확실히 뗀다 (` #マリカにじさんじ杯`·`ゼルダ… |`). */
      .replace(/^[\s#＃|｜]+/, '')
      .replace(/[\s|｜]+$/g, '')
      .trim();
  }

export function extractSeriesKey(it){
    const raw = extractSeriesKeyRaw(it);
    const chAlias = applyChannelSeriesAlias(it && it.ch, raw);
    if (chAlias) return chAlias;
    if (raw === '멘겐') {
      /* 멤버십 전용이라도 제목이 그 채널의 한정 시리즈(예: RhyZyGy 정기연주회 【CONCERT】·
         【アフタートーク】 → CONCERT)에 걸리면 멘겐으로 덮지 않고 그 시리즈로 묶는다. */
      const bk = titleBracketKey(it && it.title);
      const bAlias = applyChannelSeriesAlias(it && it.ch, bk);
      if (bAlias) return bAlias;
      const targets = (it && CH_SERIES_TARGETS.get(it.ch)) || null;
      if (bk && targets && targets.has(seriesAliasKey(bk))) return applySeriesAlias(bk);
      return raw;
    }
    return applySeriesAlias(raw);
  }

function extractSeriesKeyRaw(it){
    const raw = (it.title || '').trim();

    if (it.mengen === true || it.src === 'mo') return '멘겐';
    if (/メン限|メンバー限定|メンバーシップ限定|メンバーシップ|멘겐|멤버십\s*한정|멤버\s*한정|멤버한정/.test(raw)) return '멘겐';
    if (ASAKATSU_RE.test(raw)) return '아사카츠 (아침방송)';
    const k = titleBracketKey(raw);
    if (k) {
      if (/(?:^|[\/\s・])(?:チル|深夜の|朝)?\s*apex(?:\s*legends)?(?:$|[\/\s・])/i.test(k)) return 'Apex Legends';
      if (/(?:^|[\/\s・])(?:minecraft|マイクラ|マインクラフト)(?:$|[\/\s・])/i.test(k)) return 'Minecraft';
      if (/(?:^|[\/\s・])(?:valorant|ヴァロラント)(?:$|[\/\s・])/i.test(k)) return 'VALORANT';
      if (/(?:^|[\/\s・])(?:スト6|ストリートファイター\s*6|street\s*fighter\s*6|sf6)(?:$|[\/\s・])/i.test(k)) return 'STREET FIGHTER 6';
      if (/(?:^|[\/\s・])(?:スプラトゥーン\s*3|スプラ\s*3|splatoon\s*3)(?:$|[\/\s・])/i.test(k)) return 'Splatoon 3';
      if (/^(?:スプラトゥーン\s*2|スプラ\s*2|splatoon\s*2)$/i.test(k)) return 'Splatoon 2';
      if (/^(?:ow\s*2?|オーバーウォッチ\s*2?|overwatch\s*2?)$/i.test(k)) return 'Overwatch 2';
      if (/^(?:lol|league\s*of\s*legends)$/i.test(k)) return 'League of Legends';
      if (/^(?:pok[eé]mon\s*champions|ポケモンチャンピオンズ)$/i.test(k)) return 'Pokémon Champions';
      if (/^(?:pok[eé]mon\s*legends\s*z-?a|ポケモンレジェンズ\s*z-?a)$/i.test(k)) return 'Pokémon LEGENDS Z-A';
      if (/^(?:モンスターハンター\s*ワイルズ|モンハン\s*ワイルズ|monster\s*hunter\s*wilds)$/i.test(k)) return 'Monster Hunter Wilds';
      if (/^(?:エルデンリング\s*ナイトレイン|elden\s*ring\s*nightreign)$/i.test(k)) return 'ELDEN RING NIGHTREIGN';
      if (/^(?:マリオカート\s*8\s*dx|マリカ\s*8\s*dx)$/i.test(k)) return 'マリオカート8DX';
      if (/^(?:zelda\s*botw|ゼルダの伝説\s*ブレス\s*オブ\s*ザ\s*ワイルド)$/i.test(k)) return 'ZELDA BOTW';
      if (/^(?:バイオハザード\s*re:?2|biohazard\s*re:?2)$/i.test(k)) return 'バイオハザード RE:2';
      if (/^(?:バイオ\s*7|biohazard\s*7.*)$/i.test(k)) return 'バイオ7';
      if (/^silent\s*hill\s*2$/i.test(k)) return 'SILENT HILL 2';
      if (/^dark\s*souls\s*(?:iii|ⅲ|3)$/i.test(k)) return 'DARK SOULS III';
      if (/^(?:タルコフ|escape\s*from\s*tarkov)$/i.test(k)) return 'Escape from Tarkov';
      if (/^(?:ピクミン\s*2|pikmin\s*2)$/i.test(k)) return 'ピクミン2';
      if (/^(?:ゼンゼロ|ゼンレスゾーンゼロ)$/i.test(k)) return 'ゼンレスゾーンゼロ';
      if (/^(?:マリオカート\s*8\s*dx|マリカ\s*8(?:\s*dx)?)$/i.test(k)) return 'マリオカート8DX';
      if (/^(?:vcr\s*rust)$/i.test(k)) return 'VCR RUST';
      if (k.length >= 2) return k;
    }
    const clean = raw.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[#＃]\s*[0-9]+/g, '').trim();

    if (/にじクアドラ/.test(clean)) {
      if (/\bvalorant\b|ヴァロラント/i.test(clean)) return 'VALORANT';
      if (/\bapex\b|エーペックス/i.test(clean)) return 'Apex Legends';
      if (/league\s*of\s*legends|\bLoL\b/i.test(clean)) return 'League of Legends';
      return '에이펙스/롤 #にじクアドラ';
    }
    if (/\bapex\b|エーペックス/i.test(clean)) return 'Apex Legends';
    if (/minecraft|マイクラ|マインクラフト/i.test(clean)) return 'Minecraft';
    if (/\bvalorant\b|ヴァロラント/i.test(clean)) return 'VALORANT';
    if (/スト6|ストリートファイター\s*6|street\s*fighter\s*6/i.test(clean)) return 'STREET FIGHTER 6';
    if (/スプラトゥーン\s*3|splatoon\s*3/i.test(clean)) return 'Splatoon 3';
    if (/オーバーウォッチ\s*2|overwatch\s*2|\bow2\b/i.test(clean)) return 'Overwatch 2';
    if (/league\s*of\s*legends|にじlol|\bLoL\b/i.test(clean)) return 'League of Legends';
    if (/モンスターハンター\s*ワイルズ|モンハン\s*ワイルズ|monster\s*hunter\s*wilds/i.test(clean)) return 'Monster Hunter Wilds';
    if (/에덴|elden ring/i.test(clean)) return 'ELDEN RING';
    if (/원신|原神/.test(clean)) return '원신';
    if (/madtown/i.test(clean)) return 'MADTOWN';
    if (/newtown/i.test(clean)) return 'NEWTOWN';
    if (/ストグラ/.test(clean)) return 'ストグラ';
    if (/vcr\s*rust/i.test(clean)) return 'VCR RUST';
    if (/vcr\s*gta/i.test(clean)) return 'VCR GTA';
    if (/にじgta/i.test(clean)) return 'にじGTA';
    if (/にじark/i.test(clean)) return 'にじARK';
    if (/\bark\b/i.test(clean)) return 'ARK';
    if (/\bpubg\b/i.test(clean)) return 'PUBG';
    if (/マリカにじさんじ杯/.test(clean)) return 'マリカにじさんじ杯';
    if (/マリオカート\s*8|マリカ\s*8/i.test(clean)) return 'マリオカート8DX';
    if (/マリオカート|mario\s*kart/i.test(clean)) return 'マリオカート';
    if (/雀魂/.test(clean)) return '雀魂';
    if (/\bltk\b/i.test(clean)) return 'LTK';
    if (/v最|vtuber最協/i.test(clean)) return 'V最';
    if (/ポケモン|pok[eé]mon/i.test(clean)) return 'ポケモン';
    if (/ブレス\s*オブ\s*ザ\s*ワイルド|botw/i.test(clean)) return 'ZELDA BOTW';
    if (/ティアーズ\s*オブ\s*ザ\s*キングダム|totk/i.test(clean)) return 'ZELDA TOTK';
    if (/ゼルダ|zelda/i.test(clean)) return 'ゼルダの伝説';
    if (/バイオハザード|biohazard|resident\s*evil/i.test(clean)) return 'バイオハザード';
    if (/崩壊.*スターレイル|スタレ/.test(clean)) return '崩壊：スターレイル';
    if (/dead\s*by\s*daylight|\bdbd\b/i.test(clean)) return 'Dead by Daylight';
    if (/fields of mistria/i.test(clean)) return 'Fields of Mistria';
    if (/vsf renovation/i.test(clean)) return 'VSF RENOVATION';
    if (/surgetown/i.test(clean)) return 'SurgeTown';
    return '';
  }
