/**
 * Holodex 멀티뷰(싱크 바 포함) 바로가기 — 같은 시간대 동시 합방 2~4시점을
 * 한 링크로 연다. 아카이브 안에 플레이어를 다시 만들지 않고, Holodex 공식
 * 멀티뷰 URL(`/multiview/<layout>?t=<unix>&offsets=<초,초>`)만 만든다.
 *
 * Holodex `src/utils/mv-utils.ts` 의 `encodeLayout` 규격:
 *   셀마다 base64(x,y,w,h) 4글자 + 11글자 YouTube 영상 id.
 *   (b64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.")
 *   공식 2화면 프리셋 "AAMY,MAMY" = 좌(0,0,12,24) · 우(12,0,12,24).
 *   2x2 공식 프리셋 "AAMM,AMMM,MAMM,MMMM" = (0,0)·(0,12)·(12,0)·(12,12).
 *
 * Holodex `MultiviewSyncBar.vue` 규격:
 *   overlapVideos(과거 영상)는 `available_at`(= start_actual) 오름차순으로 정렬되고,
 *   `offsets` 는 그 순서의 초 값 배열이다. 영상 위치는
 *     expectedDuration = currentTs - startTs + offset
 *   이고, `?t=` 는 currentTs(Unix 초) 의 시작값이다. 과거 영상의 available_at 은
 *   start_actual 과 같으므로(실측 확인) 실시간 싱크에는 offset=0 이고, ?t= 는
 *   가장 이른 실제 시작 시각(start_actual)을 넣어야 싱크 바가 0:00:00 에서 열린다.
 *
 * 제외: VCR(VCR STORY/RUST/GTA), VALORANT(ヴァロ/발로란트), Among Us(アモアス/어몽어스).
 * 최대 4시점. 실제 합방 참여자(유닛명·guests·제목·등록 채널 전체 기준)가 5명 이상이면 제외.
 * FAC2RS(팍투르즈) 멤버끼리는 같은 날 ±3시간 이내 또는 같은 시리즈면 시작 시각이 달라도 묶는다.
 */

import { SHORT_NAMES, TAB_NAMES } from '../core/constants.js';
import { S } from '../core/store.js';
import { TODAY, esc } from '../core/utils/format.js';
import { LIVER_DICT } from './liver-dict.js';
import { extractSeriesKey, normTagKey } from './tags.js';

/* ── Holodex API 에서 실측 확인한 start_actual (Unix 초) ─────────────────────
   Holodex 영상 객체 `start_actual` 값 그대로(2026-12-30 원격 브라우저에서 확인,
   available_at == start_actual). archive 데이터에는 분 단위(date+time)만 있어서
   이 표에 있는 영상만 초 단위 실제 시작 시각을 쓴다. */
export const VERIFIED_START_ACTUAL = Object.freeze({
  /* 2026-12-25 Phasmophobia (칸나토 × 세라프) */
  _lWfZdrDgJ8: 1798196487, /* 11:01:27Z = 20:01:27 KST */
  'MdwJn-TKUBQ': 1798196503, /* 11:01:43Z = 20:01:43 KST */
  /* 2026-12-13 Portal 2 (하루 × 마나) */
  JWg_fyOxiFI: 1797166886, /* 13:01:26Z = 22:01:26 KST */
  zM7oZxKvqdc: 1797166901, /* 13:01:41Z = 22:01:41 KST */
  /* 2025-01-24 Content Warning (하루 × 마나) */
  FIwC5IB2geQ: 1737716462, /* 11:01:02Z = 20:01:02 KST */
  lZgTd8YSU7w: 1737716541, /* 11:02:21Z = 20:02:21 KST */
});

/* VCR · VALORANT · Among Us — 자유 플레이/각자 시간대가 많아 멀티뷰 묶음에서 뺀다. */
export const MV_BLOCK_RE = /(?:^|[^A-Za-z])VCR(?![A-Za-z])|VALORANT|ヴァロラント|ヴァロ|발로란트|Among\s*Us|AmongUs|アモアス|어몽어스/i;

/* FAC2RS(팍투르즈) — 같은 날 ±3시간 이내 또는 같은 시리즈면 시작 시각이 달라도 묶는다. */
export const FACS_CHS = new Set(['taiga', 'tsukaharadaichi_y4t4', 'rayon_y4t4', 'ryuichiro', 'facs']);

/* 시리즈로 묶기에는 너무 흔한 키 — 시리즈 일치만으로 합방으로 보지 않는다. */
const JUNK_SERIES = new Set([
  '雑談', 'ざつだん', '歌枠', '歌ってみた', '歌配信', '弾き語り', '弾いてみた', '踊ってみた', 'カバー',
  'ゲーム', 'ゲーム実況', '実況', 'コラボ', 'メン限', 'メンバー限定', 'メンバーシップ', '同時視聴', '夜活',
  '凸待ち', '切り抜き', 'きりぬき', '演奏切り抜き', 'shorts', 'short', 'ショート', '告知', 'お知らせ',
  'おしらせ', '記念', '記念配信', '振り返り', '初配信', 'おはよう', '잡담', '노래', '커버', '멘겐', '멤버십',
  '기념', '생일', '誕生日', '연하장', '年賀状', 'アニメ', '애니', 'pv', '티저', '티저pv', '리액션', 'リアクション',
  '동시시청', '雑談配信', 'おしゃべり', 'ラジオ', 'レディオ', 'radio', '逆凸', '雑談ラジオ', '雑談枠',
  'コラボ歌枠', '雑談回', 'コラボ回', '歌枠コラボ', '雑談コラボ', 'コラボ雑談', '歌枠配信', 'ラジオ配信',
  '同時視聴配信', '参加型', '視聴者参加型', '視聴者参加', 'リスナー参加型', '朝活', 'あさかつ', '아사카츠',
  '아침방송', '아사카츠아침방송', 'お披露目', 'おひろめ',
].map(normTagKey));

/* 유닛 별칭 보충 — 제목에 유닛 이름이 있으면 실제 참여 인원수 판정에 쓴다. */
const UNIT_EXTRA_ALIASES = {
  voltaction: ['ヴォルタ', 'ボルタ', 'ヴォルタクション', 'ボルタクション'],
  vdlz: ['VΔLZ', 'VDLZ', 'ぶいでるた'],
  splare: ['すぷれあ', 'スプレア', 'スプレア'],
  oriens: ['Oriens', 'オリエンス'],
  rof_mao: ['ROF-MAO', 'ろふまお', 'ロフマオ'],
  fac2rs: ['FAC2RS', 'ファクトゥールズ', '팍투르즈'],
  '3skm': ['3SKM'],
  y4t4: ['Y4T4'],
};
const UNIT_ALIAS_FOLDED = new Map(); /* key → folded alias[] */

function normFold(s){
  return String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/\s+/g, '');
}

function unitAliases(u){
  const key = u && (u.key || u.en || u.ja);
  if (UNIT_ALIAS_FOLDED.has(key)) return UNIT_ALIAS_FOLDED.get(key);
  const names = [u.ja, u.ko, u.en, u.key].concat(Array.isArray(u.aliases) ? u.aliases : [], UNIT_EXTRA_ALIASES[u.key] || []);
  const folded = Array.from(new Set(names.map(normFold).filter(n => n.length >= 2)));
  UNIT_ALIAS_FOLDED.set(key, folded);
  return folded;
}

/** 제목들에 등장한 유닛 목록. */
export function unitsMentionedIn(text){
  const folded = normFold(text);
  if (!folded) return [];
  const hits = [];
  (LIVER_DICT.units || []).forEach(u => {
    if (!u) return;
    if (unitAliases(u).some(a => folded.includes(a))) hits.push(u);
  });
  return hits;
}

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function timeMinutes(it){
  const m = /^(\d{1,2}):(\d{2})$/.exec(String((it && it.time) || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** date + time(KST) → Unix 초 (분 단위, :00). */
export function kstSecondsOf(date, time){
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  const t = /^(\d{1,2}):(\d{2})$/.exec(String(time || '').trim());
  if (!d || !t) return null;
  const ms = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]) - 9, Number(t[2]), 0);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/**
 * 영상의 실제 방송 시작 시각(Unix 초).
 * 1순위: 항목에 직접 든 start_actual/startActual/start 필드(초)
 * 2순위: Holodex 에서 실측 확인한 VERIFIED_START_ACTUAL
 * 3순위: date+time(분 단위, :00) — 추정값(exact:false)
 */
export function actualStartOf(it){
  if (!it) return null;
  const direct = Number(it.startActual != null ? it.startActual : (it.start_actual != null ? it.start_actual : NaN));
  if (Number.isFinite(direct) && direct > 0) return { sec: Math.floor(direct), exact: true };
  const v = VERIFIED_START_ACTUAL[it.id];
  if (Number.isFinite(v)) return { sec: v, exact: true };
  const sec = kstSecondsOf(it.date, it.time);
  if (sec == null) return null;
  return { sec, exact: false };
}

/** 멀티뷰 후보로 볼 수 있는 영상인가. */
export function multiviewEligible(it){
  if (!it || it.isCustom || it.isSchedule) return false;
  /* ch='collab' / src='manual' 은 외부 채널에 내 라이버가 출연한 구간 클립·게스트 기록이라
     그 자체가 한 시점의 생방송이 아니다 — 멀티뷰 셀로 쓰지 않는다. */
  if (it.ch === 'collab' || it.src === 'manual') return false;
  const id = String(it.id || '');
  if (!YT_ID_RE.test(id)) return false;
  if (it.isShort || it.ytType === 'short' || it.ytType === 'clip') return false;
  if (!it.date || !it.time) return false;
  if (String(it.date) > TODAY) return false;
  const text = `${it.title || ''} ${it.koTitle || ''}`;
  if (MV_BLOCK_RE.test(text)) return false;
  let series = '';
  try { series = extractSeriesKey(it) || ''; } catch (e) { series = ''; }
  if (MV_BLOCK_RE.test(series)) return false;
  return true;
}

function seriesKeyOf(it){
  let s = '';
  try { s = extractSeriesKey(it) || ''; } catch (e) { s = ''; }
  return normTagKey(s);
}

function sameSeries(a, b){
  const sa = seriesKeyOf(a), sb = seriesKeyOf(b);
  if (!sa || !sb || sa !== sb) return false;
  return !JUNK_SERIES.has(sa);
}

/* 채널(라이버)이 제목에 쓸 만한 이름들. */
function namesOfChannel(ch){
  const out = new Set();
  const add = n => {
    const s = String(n == null ? '' : n).replace(/[（(].*$/, '').trim();
    if (s.length >= 2) out.add(s);
  };
  const c = S.chMap && S.chMap[ch];
  if (c) { add(c.name); add(c.ja); add(c.en); add(c.alias); }
  add(SHORT_NAMES[ch]); add(TAB_NAMES[ch]);
  const lk = LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(ch);
  const lv = lk && LIVER_DICT.liverByKey ? LIVER_DICT.liverByKey.get(lk) : null;
  if (lv) {
    add(lv.ja); add(lv.ko); add(lv.en); add(lv.key);
    (Array.isArray(lv.aliases) ? lv.aliases : []).forEach(add);
    const ja = String(lv.ja || '').replace(/[（(].*$/, '').trim();
    ja.split(/[・\s]+/).forEach(add);
    const m = ja.match(/^([\u4e00-\u9fff]{2,})([\u3040-\u30ff]{2,})$/);
    if (m) { add(m[1]); add(m[2]); }
  }
  return Array.from(out);
}

function mentionsChannel(title, ch){
  const t = String(title || '');
  if (!t) return false;
  return namesOfChannel(ch).some(n => t.includes(n));
}

function liverUnitsOfChannel(ch){
  const lk = LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(ch);
  const lv = lk && LIVER_DICT.liverByKey ? LIVER_DICT.liverByKey.get(lk) : null;
  return lv && Array.isArray(lv.units) ? lv.units : [];
}

/** 두 채널이 같은 유닛(예: VOLTACTION 카나토·세라프)인가. */
function sameUnit(a, b){
  const ua = liverUnitsOfChannel(a), ub = liverUnitsOfChannel(b);
  return ua.length > 0 && ua.some(x => ub.includes(x));
}

/** 같은 시간대 다른 채널의 동시 합방인가 (손님 연결·교차 언급·같은 유닛+시리즈). */
function collabEdge(a, b){
  const ma = timeMinutes(a), mb = timeMinutes(b);
  if (ma == null || mb == null) return false;
  const dt = Math.abs(ma - mb);
  const ga = new Set(Array.isArray(a.guests) ? a.guests : []);
  const gb = new Set(Array.isArray(b.guests) ? b.guests : []);
  if (ga.has(b.ch) || gb.has(a.ch)) return dt <= 180;
  for (const g of ga) {
    if (g && g !== a.ch && g !== b.ch && gb.has(g)) return dt <= 180;
  }
  if (dt <= 60 && sameSeries(a, b)) {
    if (mentionsChannel(a.title, b.ch) || mentionsChannel(b.title, a.ch)) return true;
    if (sameUnit(a.ch, b.ch)) return true;
  }
  return false;
}

/** FAC2RS(팍투르즈) 멤버끼리 — 같은 날 같은 시리즈이거나 교차 언급·guests 연결이 있을 때만
 *  시작 시각이 달라도(엇박자) 묶는다. 단순히 ±3시간 안에 각자 다른 솔로 방송을 켠 것은 제외! */
function facsEdge(a, b){
  if (!(FACS_CHS.has(a.ch) && FACS_CHS.has(b.ch))) return false;
  if (a.date !== b.date) return false;
  const ma = timeMinutes(a), mb = timeMinutes(b);
  if (ma == null || mb == null) return false;
  if (Math.abs(ma - mb) > 180) return false;
  const ga = new Set(Array.isArray(a.guests) ? a.guests : []);
  const gb = new Set(Array.isArray(b.guests) ? b.guests : []);
  if (ga.has(b.ch) || gb.has(a.ch)) return true;
  if (mentionsChannel(a.title, b.ch) || mentionsChannel(b.title, a.ch)) return true;
  return sameSeries(a, b);
}

/** 같은 채널(예: 쌍둥이 공용 `facs`)에 올라온 서로 다른 개인 시점(`リュール視点` vs `ロビュスト視点`)인가. */
function twinPovLabel(title){
  const m = /(リュール|ロビュスト)\s*視点/.exec(String(title || ''));
  return m ? m[1] : '';
}

function sameChannelTwinEdge(a, b){
  if (a.ch !== b.ch || a.ch !== 'facs') return false;
  if (a.date !== b.date) return false;
  const pa = twinPovLabel(a.title), pb = twinPovLabel(b.title);
  if (!pa || !pb || pa === pb) return false;
  const ma = timeMinutes(a), mb = timeMinutes(b);
  if (ma == null || mb == null || Math.abs(ma - mb) > 180) return false;
  return sameSeries(a, b);
}

function channelLinked(a, b){
  return sameChannelTwinEdge(a, b) || collabEdge(a, b) || facsEdge(a, b);
}

/** 실제 합방 참여 인원 추정 — 등록 채널·guests·제목의 유닛명(멤버 수)을 모두 본다. */
export function participantEstimate(cells){
  const seen = new Set();
  let count = 0;
  const put = id => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    count += id === 'facs' ? 2 : 1; /* facs = 쌍둥이 2인 공용 채널 */
  };
  (cells || []).forEach(it => {
    put(it.ch);
    (Array.isArray(it.guests) ? it.guests : []).forEach(put);
  });
  const hits = unitsMentionedIn((cells || []).map(x => x.title || '').join(' \n '));
  let unitSum = 0;
  hits.forEach(u => { unitSum += Array.isArray(u.members) ? u.members.length : 0; });
  return Math.max(count, unitSum);
}

function dedupeByChannel(cells, anchor){
  const byCh = new Map();
  const ma = timeMinutes(anchor);
  cells.forEach(it => {
    const pov = it.ch === 'facs' ? twinPovLabel(it.title) : '';
    const key = pov ? `${it.ch}:${pov}` : it.ch;
    const cur = byCh.get(key);
    if (!cur) { byCh.set(key, it); return; }
    if (it.id === anchor.id) { byCh.set(key, it); return; }
    if (cur.id === anchor.id) return;
    const dCur = Math.abs((timeMinutes(cur) ?? 0) - (ma ?? 0));
    const dNew = Math.abs((timeMinutes(it) ?? 0) - (ma ?? 0));
    if (dNew < dCur) byCh.set(key, it);
  });
  return Array.from(byCh.values());
}

/**
 * 앵커 방송과 같은 시간대 합방 묶음을 찾는다.
 * 조건을 만족하지 않으면 null. 조건을 만족하면 시작 시각 오름차순의 2~4시점 cells 와
 * Holodex `?t=`·`?offsets=` 계산값을 담은 객체를 반환한다.
 */
export function multiviewGroup(anchor, pool){
  if (!multiviewEligible(anchor)) return null;
  if (timeMinutes(anchor) == null) return null;
  const list = [anchor];
  const seen = new Set([anchor.id]);
  (pool || []).forEach(x => {
    if (!x || seen.has(x.id)) return;
    if (x.date !== anchor.date) return;
    if (!multiviewEligible(x)) return;
    if (timeMinutes(x) == null) return;
    const dt = Math.abs(timeMinutes(x) - timeMinutes(anchor));
    if (dt > 180) return; /* 모든 연결은 ±3시간 안에서만 */
    seen.add(x.id);
    list.push(x);
  });
  const inComp = new Set([anchor.id]);
  const queue = [anchor];
  while (queue.length) {
    const cur = queue.shift();
    for (const other of list) {
      if (inComp.has(other.id)) continue;
      if (other.ch === cur.ch && !sameChannelTwinEdge(cur, other)) continue;
      if (channelLinked(cur, other)) {
        inComp.add(other.id);
        queue.push(other);
      }
    }
  }
  let cells = dedupeByChannel(list.filter(x => inComp.has(x.id)), anchor);
  if (cells.length < 2 || cells.length > 4) return null;
  if (participantEstimate(cells) > 4) return null;

  const timed = cells.map(it => ({ it, st: actualStartOf(it) })).filter(x => x.st && x.st.sec);
  if (timed.length < 2) return null;
  timed.sort((a, b) => a.st.sec - b.st.sec || String(a.it.id).localeCompare(String(b.it.id)));
  if (timed.length > 4) return null;

  const allExact = timed.every(x => x.st.exact);
  /* Holodex SyncBar: expected = currentTs − startTs(available_at=start_actual) + offset.
     실제 시작 시각과 Holodex startTs 가 같으므로 실시간 싱크 보정 오프셋은 0.
     분 단위 추정 시각만 있으면 실제 시작이 최대 59초 뒤라 음수 표시가 날 수 있어 60초 여유를 둔다. */
  const minSec = timed[0].st.sec;
  const t = minSec + (allExact ? 0 : 60);
  const offsets = timed.map(() => 0);
  return {
    cells: timed.map(x => x.it),
    starts: timed.map(x => x.st),
    t,
    offsets,
    exact: allExact,
  };
}

/*
 * 전체 방송에서 같은 시간대 합방 묶음을 한 번에 찾는다 — 보관함 `멀티뷰 모아보기`.
 * 같은 날짜끼리만 묶이므로 날짜별로 나눈 버킷을 multiviewGroup 의 pool 로 넘긴다
 * (multiviewGroup 은 다른 날짜 항목을 어차피 거른다). 영상 id 가 같은 묶음은 한 번만.
 */
export function multiviewGroups(pool){
  const byDate = new Map();
  (pool || []).forEach(it => {
    if (!it || !it.date) return;
    if (!multiviewEligible(it)) return;
    const bucket = byDate.get(it.date);
    if (bucket) bucket.push(it);
    else byDate.set(it.date, [it]);
  });
  const found = new Map();
  byDate.forEach(bucket => {
    bucket.forEach(anchor => {
      let g = null;
      try { g = multiviewGroup(anchor, bucket); } catch (e) { g = null; }
      if (!g) return;
      const key = g.cells.map(c => c.id).sort().join(',');
      if (!found.has(key)) found.set(key, g);
    });
  });
  const groups = Array.from(found.values());
  groups.sort((a, b) => {
    const da = String((a.cells[0] && a.cells[0].date) || '');
    const db = String((b.cells[0] && b.cells[0].date) || '');
    if (da !== db) return db.localeCompare(da);
    const ta = String((a.cells[0] && a.cells[0].time) || '');
    const tb = String((b.cells[0] && b.cells[0].time) || '');
    return tb.localeCompare(ta);
  });
  return groups;
}

/** 묶음에 든 멤버(채널) id — 같은 채널의 두 시점(쌍둥이)은 하나로. */
export function multiviewMembers(group){
  const seen = new Set();
  (group && group.cells || []).forEach(c => { if (c && c.ch) seen.add(c.ch); });
  return Array.from(seen);
}

/* ── Holodex encodeLayout ─────────────────────────────────────────────── */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.';

function cellBlock(x, y, w, h, id){
  return B64[x] + B64[y] + B64[w] + B64[h] + id;
}

function isPortraitViewport(){
  if (typeof window === 'undefined') return false;
  return Number(window.innerHeight) > Number(window.innerWidth);
}

/** 셀 개수별 공식 프리셋 레이아웃 문자열(encodeLayout 결과).
 *  세로(모바일 포트레이트) 화면에서는 2셀 좌우 분할이 길쭉하게 찌그러지므로
 *  위아래 2단(`AAYM,AMYM` = 24×12)으로 쌓고, 가로/PC에서는 좌우(`AAMY,MAMY` = 12×24)를 쓴다. */
export function encodeMultiviewLayout(cells, portrait = isPortraitViewport()){
  const ids = (cells || []).map(c => c && c.id).filter(id => YT_ID_RE.test(String(id || '')));
  if (ids.length === 2) {
    if (portrait) {
      return cellBlock(0, 0, 24, 12, ids[0]) + ',' + cellBlock(0, 12, 24, 12, ids[1]);
    }
    return cellBlock(0, 0, 12, 24, ids[0]) + ',' + cellBlock(12, 0, 12, 24, ids[1]);
  }
  if (ids.length === 3) {
    return [
      cellBlock(0, 0, 12, 12, ids[0]),
      cellBlock(0, 12, 12, 12, ids[1]),
      cellBlock(12, 0, 12, 12, ids[2]),
    ].join(',');
  }
  if (ids.length === 4) {
    return [
      cellBlock(0, 0, 12, 12, ids[0]),
      cellBlock(0, 12, 12, 12, ids[1]),
      cellBlock(12, 0, 12, 12, ids[2]),
      cellBlock(12, 12, 12, 12, ids[3]),
    ].join(',');
  }
  return '';
}

export function holodexMultiviewUrl(group, portrait){
  if (!group || !Array.isArray(group.cells) || group.cells.length < 2) return '';
  const layout = encodeMultiviewLayout(group.cells, portrait);
  if (!layout) return '';
  return `https://holodex.net/multiview/${encodeURIComponent(layout)}?t=${group.t}&offsets=${group.offsets.join(',')}`;
}

/** 상세 시트 액션 버튼용 HTML — 묶음이 있을 때만 (없으면 ''). */
export function multiviewButtonHtml(it, pool, iconSvg){
  const g = multiviewGroup(it, pool);
  if (!g) return '';
  const url = holodexMultiviewUrl(g);
  if (!url) return '';
  const names = g.cells.map(c => TAB_NAMES[c.ch] || SHORT_NAMES[c.ch] || c.ch).filter(Boolean);
  const title = `Holodex 멀티뷰 · ${g.cells.length}시점 싱크${names.length ? ' (' + names.join(', ') + ')' : ''}`;
  const est = g.exact ? '' : ' · 분 단위 추정 시각';
  return `<a class="btn-watch state link-mv" id="linkMvBtn" href="${esc(url)}" target="_blank" rel="noopener" ` +
    `aria-label="Holodex 멀티뷰 싱크로 열기" title="${esc(title + est)}">${iconSvg || ''}</a>`;
}
