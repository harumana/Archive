/**
 * Holodex 멀티뷰(싱크 바 포함) 바로가기 — 같은 시간대 동시 합방 2~5시점을
 * 한 링크로 연다. 아카이브 안에 플레이어를 다시 만들지 않고, Holodex 공식
 * 멀티뷰 URL(`/multiview/<layout>?t=<unix>&offsets=<초,초>`)만 만든다.
 *
 * Holodex `src/utils/mv-utils.ts` 의 `encodeLayout` 규격:
 *   셀마다 base64(x,y,w,h) 4글자 + 11글자 YouTube 영상 id.
 *   (b64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.")
 *   공식 2화면 프리셋 "AAMY,MAMY" = 좌(0,0,12,24) · 우(12,0,12,24).
 *   1🎞️+2 공식 프리셋 "AAMY,MAMM,MMMM" = 좌(0,0,12,24) · 우상(12,0,12,12) · 우하(12,12,12,12).
 *   2x2 공식 프리셋 "AAMM,AMMM,MAMM,MMMM" = (0,0)·(0,12)·(12,0)·(12,12) (좌표는 공식 그대로,
 *   슬롯 순서는 읽기 순서 (0,0)·(12,0)·(0,12)·(12,12) — decodeLayout 은 좌표로 배치하므로 동일).
 *   1+3 은 좌(0,0,12,24) + 우측 3단(12,0/8/16,12,8) = "AAMY,MAMI,MIMI,MQMI".
 *   상하 2분할은 (0,0,24,12)·(0,12,24,12) = "AAYM,AMYM".
 *
 * Holodex `MultiviewSyncBar.vue` 규격:
 *   overlapVideos(과거 영상)는 `available_at`(= start_actual) 오름차순으로 정렬되고,
 *   `offsets` 는 그 순서의 초 값 배열이다. 영상 위치는
 *     expectedDuration = currentTs - startTs + offset
 *   이고, `?t=` 는 currentTs(Unix 초) 의 시작값이다. 과거 영상의 available_at 은
 *   start_actual 과 같으므로(실측 확인) 실시간 싱크에는 offset=0 이고, ?t= 는
 *   가장 이른 실제 시작 시각(start_actual)을 넣어야 싱크 바가 0:00:00 에서 열린다.
 *
 * 제외: VCR(VCR STORY/RUST/GTA), VALORANT(ヴァロ/발로란트), Among Us(アモアス/어몽어스),
 * 니지멘마(にじメンマイクラ — 공용 마크 서버에서 각자 플레이하는 다인원 방송).
 * 자동 추정 묶음은 최대 4시점 — 실제 합방 참여자(유닛명·guests·제목·등록 채널 전체 기준)가 5명 이상이면 제외.
 * 손으로 검증한 실측 묶음(data/multiview-extra.json groups)은 5시점까지 허용한다(v2.4.8 — Holodex 는 5칸
 * 레이아웃(공식 5🎞️ 프리셋)도 그대로 열리고, 세션보다 먼저 켜 둔 통방송 시점은 startAt 으로 싱크를 맞춘다).
 * 대형 합방(category:'verified_large', v2.4.9)은 6시점 이상도 보관한다 — 시트에서 체크한 최대 5명만
 * 미니 그리드(2~5칸 레이아웃)에 올리고 Holodex 로 연다. 자동 추정·자동 수집·커스텀 상한 4는 그대로.
 * FAC2RS(팍투르즈) 멤버끼리는 같은 날 ±3시간 이내 또는 같은 시리즈면 시작 시각이 달라도 묶는다.
 */

import { SHORT_NAMES, TAB_NAMES, UNIT_MEMBERS } from '../core/constants.js';
import { fetchJSON } from './api.js';
import { S } from '../core/store.js';
import { store } from '../core/storage.js';
import { channelByToken, isSubChannel, memberShortName, unitOf } from './channel-model.js';
import { TODAY, esc } from '../core/utils/format.js';
import { LIVER_DICT } from './liver-dict.js';
import { extractSeriesKey, normTagKey } from './tags.js';
import { stripCardCreditTitle } from './scrap-title.js';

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

/* ── 실측 보강 데이터 (data/multiview-extra.json · v2.4.3) ─────────────────
   자동 수집(data/channels/*)이 덮어쓰지 않는 정적 보강 파일. YouTube Data API
   `actualStartTime` 으로 실측 확인한 4인·3인 합방의 누락 개인 시점 메타(items)와
   같은 세션 묶음(groups)을 담는다. starts 는 기존 아카이브 항목까지 포함한
   영상별 실제 시작 시각(Unix 초)이다. 5인 합방 2건은 excluded 로만 남긴다.
   검증 묶음(groups)은 5시점까지 — 5시점 묶음은 Holodex 공식 5🎞️ 레이아웃으로 연다(v2.4.8). */
let MV_EXTRA = null;
let MV_EXTRA_PROMISE = null;

/* 실측 검증 묶음(groups)의 최대 시점 수 — 자동 추정(4시점)과 달리 손으로 확인한 묶음은 5시점까지. */
export const MV_VERIFIED_MAX_VIEWS = 5;

/* ── 대형 합방(verified_large) 검증 묶음 (v2.4.9) ──────────────────────────
   26.11.26 #にじONELIFE(DayZ: ONE LIFE) 처럼 우리 채널의 참여 시점이 6개 이상인
   대형 합방은 category:'verified_large' 로 6시점 이상도 보관한다. 화면(시트)에서는
   체크한 시점만 미니 그리드(2~5칸 레이아웃)에 올리고 Holodex 도 최대 5시점까지 연다.
   자동 추정·자동 수집·커스텀 만들기 상한 4는 그대로다. */
export const MV_LARGE_CATEGORY = 'verified_large';
export const MV_VERIFIED_LARGE_MAX_VIEWS = 60;
export const MV_LARGE_PICK_MAX = 5;
export const MV_LARGE_DEFAULT_PICK = 4;

function secToDuration(sec){
  const n = Math.floor(Number(sec) || 0);
  const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s = n % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function emptyMultiviewExtra(){
  return {starts: {}, channels: new Map(), items: [], itemById: new Map(), groups: [], groupById: new Map(), byVideo: new Map(), blocks: []};
}

function normalizeMultiviewExtra(doc){
  const ex = emptyMultiviewExtra();
  if (!doc || typeof doc !== 'object') return ex;
  const starts = (doc.starts && typeof doc.starts === 'object') ? doc.starts : {};
  Object.keys(starts).forEach(id => {
    const sec = Number(starts[id]);
    if (Number.isFinite(sec) && sec > 0) ex.starts[id] = Math.floor(sec);
  });
  const chs = (doc.channels && typeof doc.channels === 'object') ? doc.channels : {};
  Object.keys(chs).forEach(id => {
    const c = chs[id] || {};
    if (c.name) ex.channels.set(id, {name: String(c.name), ja: String(c.ja || '')});
  });
  (Array.isArray(doc.items) ? doc.items : []).forEach(raw => {
    if (!raw || !raw.id || !YT_ID_RE.test(String(raw.id))) return;
    const it = Object.assign({}, raw);
    /* 실측 시작 시각 — actualStartOf 가 읽는 startActual 로도 올린다 */
    if (it.startActual == null && it.actualStartSec != null) it.startActual = Number(it.actualStartSec);
    if (!it.duration && it.durationSec != null) it.duration = secToDuration(it.durationSec);
    ex.items.push(it);
    ex.itemById.set(it.id, it);
  });
  (Array.isArray(doc.groups) ? doc.groups : []).forEach(raw => {
    if (!raw || !raw.id || !Array.isArray(raw.videos)) return;
    const videos = raw.videos.map(String).filter(id => YT_ID_RE.test(id));
    const category = String(raw.category || '');
    const maxViews = category === MV_LARGE_CATEGORY ? MV_VERIFIED_LARGE_MAX_VIEWS : MV_VERIFIED_MAX_VIEWS;
    if (videos.length < 2 || videos.length > maxViews) return;
    const startAt = Number(raw.startAt);
    const g = {
      id: String(raw.id), category, date: String(raw.date || ''),
      time: String(raw.time || ''), tags: Array.isArray(raw.tags) ? raw.tags.slice() : [], videos,
      /* 세션 시작 시각(Unix 초) — 세션보다 먼저 켜 둔 통방송 시점이 섞인 묶음의 ?t= (없으면 null) */
      startAt: (Number.isFinite(startAt) && startAt > 0) ? Math.floor(startAt) : null,
      large: category === MV_LARGE_CATEGORY,
    };
    ex.groups.push(g);
    ex.groupById.set(g.id, g);
    videos.forEach(id => { if (!ex.byVideo.has(id)) ex.byVideo.set(id, g.id); });
  });
  /* 팀 불일치 차단 목록 (v2.4.7) — teams 안의 같은 배열끼리만 같은 팀이다. 다른 배열의 영상끼리는
     자동 묶음에서 절대 잇지 않는다(검증된 다른 팀·다른 조: 다인원 대회 오탐 0건). */
  (Array.isArray(doc.blocks) ? doc.blocks : []).forEach(raw => {
    if (!raw || !Array.isArray(raw.teams)) return;
    const teams = raw.teams.map(t => (Array.isArray(t) ? t.map(String).filter(id => YT_ID_RE.test(id)) : [])).filter(t => t.length);
    if (teams.length < 2) return;
    const teamOf = new Map();
    teams.forEach((t, i) => t.forEach(id => { if (!teamOf.has(id)) teamOf.set(id, i); }));
    ex.blocks.push({id: String(raw.id || ''), date: String(raw.date || ''), reason: String(raw.reason || ''), teams, teamOf});
  });
  return ex;
}

/** 검증된 팀 불일치 — a·b 가 같은 block 의 서로 다른 팀이면 true (절대 잇지 않는다). */
export function multiviewTeamBlocked(aId, bId){
  if (!MV_EXTRA || !aId || !bId) return false;
  for (const b of MV_EXTRA.blocks) {
    const ia = b.teamOf.get(String(aId)), ib = b.teamOf.get(String(bId));
    if (ia != null && ib != null && ia !== ib) return true;
  }
  return false;
}

/** 보강 데이터가 올라왔나. */
export function multiviewExtraReady(){ return !!MV_EXTRA; }

/** 보강 데이터를 비운다(테스트·재로드용). */
export function resetMultiviewExtra(){ MV_EXTRA = null; MV_EXTRA_PROMISE = null; }

/** 보강 누락 시점 항목들(복사본). */
export function multiviewExtraItems(){ return MV_EXTRA ? MV_EXTRA.items.slice() : []; }

/** 실측 보강에만 있는 채널(프리셋·카탈로그 밖: 히바리·아키라·리리·아유무 등)의 표시 정보. */
export function multiviewExtraChannel(ch){
  if (!MV_EXTRA || !ch) return null;
  const info = MV_EXTRA.channels.get(String(ch));
  if (!info) return null;
  const lk = LIVER_DICT.liverByKey && LIVER_DICT.liverByKey.get(String(ch));
  /* mvShort — 보강 channels{} 의 짧은 표시 이름(v2.4.4·v2.4.5). memberShortName 이 사전 풀네임보다 먼저 쓴다. */
  return {id: String(ch), name: info.name || (lk && lk.ko) || String(ch), color: (lk && lk.color) || '#8b93a3', mvShort: info.name || ''};
}

/** data/multiview-extra.json 읽기 — 한 번만 읽고 캐시한다. */
export function loadMultiviewExtra(){
  if (MV_EXTRA) return Promise.resolve(MV_EXTRA);
  if (MV_EXTRA_PROMISE) return MV_EXTRA_PROMISE;
  MV_EXTRA_PROMISE = fetchJSON('data/multiview-extra.json')
    .then(doc => { MV_EXTRA = normalizeMultiviewExtra(doc); MV_EXTRA_PROMISE = null; return MV_EXTRA; })
    .catch(err => {
      MV_EXTRA_PROMISE = null;
      MV_EXTRA = emptyMultiviewExtra();
      try { console.warn('multiview extra load fail', err); } catch (e) {}
      return MV_EXTRA;
    });
  return MV_EXTRA_PROMISE;
}

/* VCR · VALORANT · Among Us — 자유 플레이/각자 시간대가 많아 멀티뷰 묶음에서 뺀다. */
export const MV_BLOCK_RE = /(?:^|[^A-Za-z])VCR(?![A-Za-z])|VALORANT|ヴァロラント|ヴァロ|발로란트|Among\s*Us|AmongUs|アモアス|어몽어스/i;

/* ── 비-생방송·짧은 영상 거르기 (v2.3.16) ────────────────────────────────
   MV·뮤비·歌ってみた·커버·프리미어·쇼츠·클립·보이스 홍보·단순 예고는 생방송 시점이
   아니다. 10분 미만의 짧은 영상과 `ソロ`(단독) 표기 방송도 합방 시점으로 보지 않는다. */
export const MV_NONLIVE_RE = new RegExp([
  '(?:^|[^A-Za-z])MV(?:[^A-Za-z]|$)',
  'ミュージックビデオ', 'Music\\s*Video', '뮤직비디오', '뮤비',
  '歌ってみた', '歌って見た', 'カバー', '(?:^|[^A-Za-z])cover(?:[^A-Za-z]|$)', '커버',
  '踊ってみた', '弾いてみた', '演奏切り抜き', '切り抜き', 'きりぬき', '클립',
  '(?:^|[^A-Za-z])shorts?(?:[^A-Za-z]|$)', 'ショート', '쇼츠',
  '質問箱', 'ティザー', 'teaser', '티저', '予告', '예고', '告知PV', '告知動画', 'グッズ', '굿즈',
  'ボイス', '보이스', '試聴', 'ダイジェスト', 'ハイライト', 'トレーラー', 'trailer',
  'プレミア', '프리미어', 'premier', '(?:^|[^A-Za-z])PV(?:[^A-Za-z]|$)',
].join('|'), 'i');

export const MV_SOLO_RE = /ソロ(?!モン)|솔로/;

/* ── 니지멘마(にじメンマイクラ) 제외 (v2.4.4) ─────────────────────────────
   `#にじメンマイクラ` 는 공용 마크 서버에서 다인원이 각자 플레이하는 방송이라
   멀티뷰 자동 묶음에서 뺀다. 라멘 게임 `メンマが美味しい`·`ラーメンマスター` 같은
   무관한 방송과 겹치지 않게 `にじメンマ`·`ニジメンマ`·`니지멘마` 로만 본다. */
export const MV_NIJIMENMA_RE = /にじメンマ|ニジメンマ|니지\s*멘마/;

export const MV_MIN_DURATION_SEC = 600; /* 10분 미만 영상은 멀티뷰 시점이 아니다 */

/* 이벤트·기획 시리즈 — 같은 해시태그·기획명이면 같은 기획의 다중 시점으로 본다. */
const EVENT_SERIES_RE = /杯|祭|リーグ|フェスタ|フェス|gta|合宿|大会|カスタム|スクリム|nnop|amonguys|クアドラ/i;

/* 제목에 드러난 합방·공동 진행 표기. */
const MV_TITLE_COLLAB_RE = /コラボ|합방|콜라보|合流|協力|共演|ゲスト|guests?\b|視点|視點|w\s*\/|with\b|一緒|いっしょ|みんなで|四人|二人|三人|4人|2人|3人|同期|チーム|팀|対決|대결|同時視聴|동시시청|凸待ち|逆凸|顔合わせ/i;

/* 어느 방송에나 붙는 흔한 해시태그 — 공유 해시태그 판정에서 뺀다. */
const JUNK_HASHTAGS = new Set([
  'にじさんじ', '니지산지', 'nijisanji', 'にじさんじライバー', 'ライバー', '버튜버', 'vtuber', 'vtube',
  'shorts', 'short', 'ショート', '切り抜き', 'おすすめ', '공식', '公式', 'official', '라이브', 'live',
].map(normTagKey));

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
  voltaction: ['ヴォルタ', 'ボルタ', 'ヴォルタクション', 'ボルタクション', 'VOLTA'],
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
  if (it.actualStartSec != null) {
    const asec = Number(it.actualStartSec);
    if (Number.isFinite(asec) && asec > 0) return { sec: Math.floor(asec), exact: true };
  }
  const esec = MV_EXTRA && MV_EXTRA.starts[it.id];
  if (Number.isFinite(esec) && esec > 0) return { sec: Math.floor(esec), exact: true };
  const v = VERIFIED_START_ACTUAL[it.id];
  if (Number.isFinite(v)) return { sec: v, exact: true };
  const sec = kstSecondsOf(it.date, it.time);
  if (sec == null) return null;
  return { sec, exact: false };
}

/** 길이 문자열(`1:23:45`·`45:00`) → 초. 없거나 이상하면 null. */
export function durationSecondsOf(it){
  const raw = String((it && it.duration) || '').trim();
  const m = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/.exec(raw);
  if (!m) return null;
  if (m[3] != null) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return Number(m[1]) * 60 + Number(m[2]);
}

function durationMinutes(it){
  const sec = durationSecondsOf(it);
  return sec == null ? null : sec / 60;
}

function endMinutesOf(it){
  const m = timeMinutes(it), d = durationMinutes(it);
  return (m == null || d == null) ? null : m + d;
}

const ELIG_CACHE = new WeakMap();
const SERIES_CACHE = new WeakMap();

function eligibleCompute(it){
  if (!it || it.isCustom || it.isSchedule) return false;
  /* ch='collab' / src='manual' 은 외부 채널에 내 라이버가 출연한 구간 클립·게스트 기록이라
     그 자체가 한 시점의 생방송이 아니다 — 멀티뷰 셀로 쓰지 않는다. */
  if (it.ch === 'collab' || it.src === 'manual') return false;
  const id = String(it.id || '');
  if (!YT_ID_RE.test(id)) return false;
  /* 생방송이 아닌 업로드 영상(ytType 'video')·쇼츠·클립 제외 */
  if (it.isShort || it.ytType === 'short' || it.ytType === 'clip' || it.ytType === 'video') return false;
  if (!it.date || !it.time) return false;
  if (String(it.date) > TODAY) return false;
  /* 10분 미만 짧은 영상·길이 미상 영상 제외 */
  const dur = durationSecondsOf(it);
  if (dur == null || dur < MV_MIN_DURATION_SEC) return false;
  const text = `${it.title || ''} ${it.koTitle || ''}`;
  if (MV_BLOCK_RE.test(text)) return false;
  if (MV_NONLIVE_RE.test(text)) return false;
  if (MV_SOLO_RE.test(text.replace(/\s+/g, ''))) return false;
  if (MV_NIJIMENMA_RE.test(text)) return false;
  let series = '';
  try { series = extractSeriesKey(it) || ''; } catch (e) { series = ''; }
  if (MV_BLOCK_RE.test(series)) return false;
  if (MV_NIJIMENMA_RE.test(series)) return false;
  return true;
}

/** 멀티뷰 후보로 볼 수 있는 영상인가 (생방송·10분 이상·비-MV/커버/클립/솔로). */
export function multiviewEligible(it){
  if (!it || typeof it !== 'object') return false;
  if (ELIG_CACHE.has(it)) return ELIG_CACHE.get(it);
  const ok = eligibleCompute(it);
  ELIG_CACHE.set(it, ok);
  return ok;
}

function seriesKeyOf(it){
  if (it && typeof it === 'object' && SERIES_CACHE.has(it)) return SERIES_CACHE.get(it);
  let s = '';
  try { s = extractSeriesKey(it) || ''; } catch (e) { s = ''; }
  const k = normTagKey(s);
  if (it && typeof it === 'object') SERIES_CACHE.set(it, k);
  return k;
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
    /* 한자만 4글자 이상인 이름(風楽奏斗·甲斐田晴) — 성/이름으로 부르는 제목(奏斗·風楽)을 잡는다. */
    if (/^[\u4e00-\u9fff]{4,}$/.test(ja)) { add(ja.slice(0, 2)); add(ja.slice(-2)); }
  }
  return Array.from(out);
}

function mentionsChannel(title, ch){
  const t = String(title || '').toLowerCase();
  if (!t) return false;
  return namesOfChannel(ch).some(n => {
    const s = String(n).toLowerCase();
    return s.length >= 2 && t.includes(s);
  });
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

/* 제목 해시태그(정규화 키) — 흔한 태그·잡동산이 태그는 뺀다. */
function hashtagsOf(it){
  const out = new Set();
  const text = `${(it && it.title) || ''} ${(it && it.koTitle) || ''}`;
  const re = /[#＃]([^\s#＃【】\[\]()（）{}「」『』,、。.!?！？]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const key = normTagKey(m[1]);
    if (key.length < 2 || JUNK_SERIES.has(key) || JUNK_HASHTAGS.has(key)) continue;
    out.add(key);
  }
  return out;
}

const HASH_CACHE = new WeakMap();
function hashtagsCached(it){
  if (!it || typeof it !== 'object') return new Set();
  if (HASH_CACHE.has(it)) return HASH_CACHE.get(it);
  const set = hashtagsOf(it);
  HASH_CACHE.set(it, set);
  return set;
}

function sharesHashtag(a, b){
  const ha = hashtagsCached(a);
  if (!ha.size) return false;
  for (const h of hashtagsCached(b)) if (ha.has(h)) return true;
  return false;
}

/* 이벤트·기획 시리즈인가 (杯·祭り·GTA·リーグ·フェスタ 등). */
function isEventSeries(a){
  const k = seriesKeyOf(a);
  return !!k && !JUNK_SERIES.has(k) && EVENT_SERIES_RE.test(k);
}

/* 같은 유닛 멤버 두 명이 제목에 그 유닛 이름을 올렸는가 (예: ヴォルタ·VOLTACTION). */
function sameUnitMention(a, b){
  if (!sameUnit(a.ch, b.ch)) return false;
  const ua = liverUnitsOfChannel(a.ch), ub = liverUnitsOfChannel(b.ch);
  const shared = ua.filter(u => ub.includes(u));
  if (!shared.length) return false;
  const hits = new Set();
  [a, b].forEach(it => {
    unitsMentionedIn(coreTitleOf(it)).forEach(u => { if (u && u.key) hits.add(u.key); });
  });
  return shared.some(u => hits.has(u));
}

/* ── 팀 태그 불일치 가드 (v2.4.7) ─────────────────────────────────────────
   다인원 대회·팀전(にじイカ祭り·エペさい·マリカ杯·V最協 등)에서 서로 다른 팀의 개인 시점이
   같은 해시태그(#にじイカ祭り2025 등)·같은 세션만으로 한 멀티뷰 묶음에 섞이는 오탐을 막는다.
   제목에 명시된 팀 태그(`#○○WIN` · `○○WIN` · `チーム○○` · `TEAM ○○`)가 서로 다르면 두 시점을
   절대 잇지 않는다. 한쪽 제목에 다른 쪽 팀 태그의 이름(`カニハンWIN` → `カニハン`)이 보이면
   같은 팀으로 본다 — 세라프의 「今年はカニハンコで優勝…」 = マナ의 `#カニハンWIN` 팀.
   `vsチーム7` 같은 상대 팀 언급과 `チーム練習`·`チーム顔合わせ` 같은 일반 말은 팀 이름이 아니다. */
const TEAM_ASCII_RE = /^[a-z0-9]+$/;
const TEAM_GENERIC = new Set(['練習', 'れんしゅう', '顔合わせ', '顔合', '顔あわせ', '対決', '対戦', '戦', 'の', 'みんな', 'メンバー', '集合', '集会', '対抗', '対抗戦', '合同', '合同練習', '打ち上げ', '結成', '紹介']);

function normTeamKey(s){
  return String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/[\s_\-・:：/／\\!?！？,.。·★☆♪\[\]【】()（）「」『』]/g, '');
}

/** 제목에 명시된 팀 태그 키(정규화) — `#○○WIN`·`○○WIN`·`チーム○○`·`TEAM ○○`. */
export function teamTagKeysOf(it){
  const title = String((it && it.title) || '');
  if (!title) return [];
  const t = title.normalize('NFKC');
  const out = new Set();
  let m;
  /* 해시태그 토큰 전체가 …WIN 으로 끝난다 (#カニハンWIN · #きるにぱ5WIN · #3TCHWIN) */
  const hashRe = /[#＃]([^\s#＃【】\[\]()（）{}「」『』,、。.!?！？]+)/g;
  while ((m = hashRe.exec(t))) {
    const h = m[1];
    if (h.length >= 4 && /win$/i.test(h)) {
      const k = normTeamKey(h.slice(0, -3));
      if (k.length >= 2) out.add(k);
    }
  }
  /* 해시태그 없이 쓴 ○○WIN 토큰 (D4P4WIN · かぷちーのWIN！ · ナイス大家族WIN！) */
  const bareRe = /(^|[\s　、。,.!！?？|｜【\[（(「『~～・])([A-Za-z0-9ぁ-んァ-ヶー一-龠]{2,}?)(?:WIN|Win)(?=$|[\s　、。,.!！?？】\]）)」』|｜])/g;
  while ((m = bareRe.exec(t))) {
    const k = normTeamKey(m[2]);
    if (k.length >= 2) out.add(k);
  }
  /* チーム○○ · TEAM ○○ — `vsチーム7`(상대 팀)과 일반 단어(チーム練習)는 뺀다 */
  const teamRe = /(^|[\s　、。,.!！?？|｜【\[（(「『】\]])(vs|VS|対)?\s*(?:チーム|TEAM|Team)\s*[：:・]?\s*([A-Za-z0-9]{1,6}|[ァ-ヶー]{2,}|[一-龠]{2,})/g;
  while ((m = teamRe.exec(t))) {
    if (m[2]) continue;
    const raw = m[3] || '';
    if (TEAM_GENERIC.has(raw)) continue;
    const k = normTeamKey(raw);
    if (k.length >= 2 || /^[a-z0-9]$/.test(k)) out.add(k);
  }
  return Array.from(out);
}

function titleHasTeamBase(textLower, base){
  if (!base) return false;
  if (!TEAM_ASCII_RE.test(base)) return textLower.includes(base);
  if (base.length < 3) return false;
  let i = textLower.indexOf(base);
  while (i >= 0) {
    const before = i > 0 ? textLower.charAt(i - 1) : '';
    const after = textLower.charAt(i + base.length);
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true;
    i = textLower.indexOf(base, i + 1);
  }
  return false;
}

/** 이 후보가 속한 팀 키 집합 — 명시 태그 + (같은 후보군의 다른 팀 태그 이름이 제목에 보이면) 그 팀. */
function teamKeysFor(it, baseList){
  const set = new Set(teamTagKeysOf(it));
  const title = String((it && it.title) || '').normalize('NFKC').toLowerCase();
  (baseList || []).forEach(b => {
    if (b.length >= 3 && titleHasTeamBase(title, b)) set.add(b);
  });
  return set;
}

/** 두 시점이 서로 다른 팀 태그를 달고 있나 — 양쪽 다 팀을 밝혔는데 겹치는 팀이 없으면 충돌. */
export function teamTagConflict(a, b, baseList){
  const ta = teamKeysFor(a, baseList);
  const tb = teamKeysFor(b, baseList);
  if (!ta.size || !tb.size) return false;
  for (const k of ta) if (tb.has(k)) return false;
  return true;
}

/* 같은 세션 — 시작 15분 이내이면서 끝난 시각도 20분 이내로 거의 같다. */
function sameSession(a, b){
  const ma = timeMinutes(a), mb = timeMinutes(b);
  if (ma == null || mb == null) return false;
  if (Math.abs(ma - mb) > 15) return false;
  const ea = endMinutesOf(a), eb = endMinutesOf(b);
  if (ea == null || eb == null) return false;
  return Math.abs(ea - eb) <= 20;
}

/* 제목 끝 채널 크레딧(【…/にじさんじ】·【…/すぷれあ】)을 뗀 본문 — 크레딧의 유닛 이름이
   합방 언급으로 잘못 잡히지 않게 한다. */
const CORE_TITLE_CACHE = new WeakMap();
function coreTitleOf(it){
  if (!it || typeof it !== 'object') return String((it && it.title) || '');
  if (CORE_TITLE_CACHE.has(it)) return CORE_TITLE_CACHE.get(it);
  let t = String(it.title || '');
  try { t = stripCardCreditTitle(t) || t; } catch (e) {}
  CORE_TITLE_CACHE.set(it, t);
  return t;
}

function collabMarker(a, b){
  return MV_TITLE_COLLAB_RE.test(`${coreTitleOf(a)} ${coreTitleOf(b)}`);
}

/**
 * 두 방송이 같은 방송의 다른 시점인지 — 같은 게임/기획/해시태그/합방 표기가
 * 확인될 때만 잇는다. 시간만 가깝다는 이유로는 절대 잇지 않는다.
 */
function collabEdge(a, b){
  const ma = timeMinutes(a), mb = timeMinutes(b);
  if (ma == null || mb == null) return false;
  const dt = Math.abs(ma - mb);
  if (dt > 180) return false;
  const ga = new Set(Array.isArray(a.guests) ? a.guests : []);
  const gb = new Set(Array.isArray(b.guests) ? b.guests : []);
  const directGuest = ga.has(b.ch) || gb.has(a.ch);
  let sharedGuest = false;
  for (const g of ga) {
    if (g && g !== a.ch && g !== b.ch && gb.has(g)) { sharedGuest = true; break; }
  }
  const sameS = sameSeries(a, b);
  /* 채널 이름 언급은 크레딧(【… / にじさんじ】)에 함께 적힌 합방 참여자도 근거로 본다 — 원제목 전체 사용 */
  const cross = mentionsChannel(String(a.title || ''), b.ch) || mentionsChannel(String(b.title || ''), a.ch);
  const unitM = sameUnitMention(a, b);
  const hashes = sharesHashtag(a, b);
  const simul = sameSession(a, b);

  if (sameS) {
    /* 확실한 근거 — 교차 언급·유닛 언급·공통 게스트(같은 합방 참여) */
    if (cross || unitM || sharedGuest || directGuest) return true;
    /* 아래는 시간까지 같은 세션이어야 인정한다 — 단순히 같은 게임·같은 시각만으로는 묶지 않는다 */
    if (!simul) return false;
    /* 같은 해시태그 = 같은 기획 */
    if (hashes) return true;
    /* 같은 이벤트·기획 시리즈(にじGTA·에페さい·イカ祭り 등) */
    if (isEventSeries(a)) return true;
    /* 같은 게임·같은 유닛·같은 세션 + 제목의 합방 표기(協力·四人·w/ 등) */
    if (sameUnit(a.ch, b.ch) && collabMarker(a, b)) return true;
    return false;
  }
  /* 시리즈가 달라도 명시적 근거 + 같은 세션이면 같은 방송 */
  if (!simul) return false;
  if (cross || sharedGuest || hashes) return true;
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
  /* 엇박자 FAC2RS 합방도 같은 세션(시작 15분·종료 20분 이내)일 때만 — 시간만 겹친
     각자 다른 방송(솔로 게임·다른 기획)은 잇지 않는다. */
  if (!sameSession(a, b)) return false;
  const ga = new Set(Array.isArray(a.guests) ? a.guests : []);
  const gb = new Set(Array.isArray(b.guests) ? b.guests : []);
  if (ga.has(b.ch) || gb.has(a.ch)) return true;
  for (const g of ga) {
    if (g && g !== a.ch && g !== b.ch && gb.has(g)) return true;
  }
  if (mentionsChannel(String(a.title || ''), b.ch) || mentionsChannel(String(b.title || ''), a.ch)) return true;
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
  if (multiviewTeamBlocked(a && a.id, b && b.id)) return false;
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

/* ── 실측 보강 묶음 (v2.4.3) ─────────────────────────────────────────────
   data/multiview-extra.json 의 groups 는 YouTube Data API actualStartTime 으로
   실측 확인한 같은 세션의 시점 묶음이다. 제목·시리즈 추정 없이도 여러 시점이 확실히
   묶이도록, 묶음에 든 영상은 이 실측 묶음을 그대로 돌려준다. */
/* 보강 누락 시점 항목(own)을 풀 항목(base) 위에 얹는다 — ch·src·시각은 보강 값,
   게스트 목록은 합집합(collab.json 에 ch='collab' 으로 있던 영상도 개별 채널로 승격). */
function extraCellItem(vid, pool){
  const ex = MV_EXTRA;
  const own = (ex && ex.itemById.get(vid)) || null;
  let base = null;
  for (let i = 0; i < (pool ? pool.length : 0); i++) {
    const x = pool[i];
    if (x && x.id === vid) { base = x; break; }
  }
  if (!own) return base;
  if (!base) return own;
  const merged = Object.assign({}, base, own);
  const guests = [];
  (Array.isArray(base.guests) ? base.guests : []).concat(Array.isArray(own.guests) ? own.guests : [])
    .forEach(g => { if (g && guests.indexOf(g) < 0) guests.push(g); });
  if (guests.length) merged.guests = guests;
  return merged;
}

/** 검증된 대형 합방(verified_large)에 속한 영상 id 인가 — 즐겨찾기 복원·보관함 행 판별용. */
export function multiviewLargeGroupVideo(id){
  if (!MV_EXTRA || !id) return false;
  const gid = MV_EXTRA.byVideo.get(String(id));
  if (!gid) return false;
  const def = MV_EXTRA.groupById.get(gid);
  return !!(def && def.category === MV_LARGE_CATEGORY);
}

/** 대형 합방(verified_large) 기본 선택 id — 현재 프리셋 최애(S.fav) → 프리셋 채널(S.chMap) → 나머지 순
 *  으로 최대 MV_LARGE_DEFAULT_PICK(4)명. 셀 모양은 {id, ch} 면 된다. */
export function multiviewLargeDefaultPick(cells){
  const fav = Array.isArray(S.fav) ? S.fav : [];
  const preset = S.chMap || {};
  const pick = [];
  const add = c => { if (c && pick.length < MV_LARGE_DEFAULT_PICK && !pick.includes(c.id)) pick.push(c.id); };
  fav.forEach(id => add((cells || []).find(c => c && c.ch === id)));
  (cells || []).forEach(c => { if (c && preset[c.ch]) add(c); });
  (cells || []).forEach(add);
  return pick;
}

/** 묶음을 여는 Holodex 멀티뷰 URL — 검증 묶음(≤5시점)은 전체 시점, 대형 합방(verified_large)은
 *  기본 선택(최대 4명)만. 그 밖의 6시점 이상은 Holodex 레이아웃이 없어 ''. */
export function multiviewGroupUrl(g, portrait){
  if (!g || !Array.isArray(g.cells) || g.cells.length < 2) return '';
  if (g.cells.length <= MV_VERIFIED_MAX_VIEWS) return holodexMultiviewUrl(g, portrait);
  if (!g.large) return '';
  const key = multiviewKeyOf(g.cells);
  const offs = multiviewOffsetsOf(key);
  const cells = g.cells.map((it, i) => {
    const st = (g.starts && g.starts[i]) || actualStartOf(it) || null;
    return { id: it.id, ch: it.ch, start: st ? st.sec : null, exact: !!(st && st.exact), offset: Number(offs[it.id]) || 0 };
  });
  const pick = new Set(multiviewLargeDefaultPick(cells));
  return selectedMultiviewUrl(cells, pick, portrait, undefined, undefined, g.pinned ? Number(g.t) || 0 : 0);
}

/** anchor 가 실측 보강 묶음에 속하면 그 묶음(검증 2~5시점 · verified_large 는 그 이상)을 돌려준다.
 *  세션 시작(startAt)이 있는 묶음은 그 시각을 `?t=` 로 쓴다 — Holodex 싱크 바는
 *  `expected = currentTs − startTs + offset` 이라 `?t=` 가 세션 시작이면 세션 시점은 0:00,
 *  세션보다 5시간 먼저 켜 둔 통방송 시점(마나 13:01 시작 → 패자부활 18:04)은 그 경과만큼(5:02:47)
 *  안쪽에서 시작해 네 화면이 같은 순간에 맞는다(offsets 는 0). 통방송 시점은 슬롯 뒤로 보내
 *  목록의 날짜·시각·제목은 세션을 연 시점(첫 칸)을 그대로 따른다. */
function extraGroupFor(anchorId, pool){
  const ex = MV_EXTRA;
  if (!ex || !anchorId || !ex.byVideo.has(anchorId)) return null;
  const def = ex.groupById.get(ex.byVideo.get(anchorId));
  if (!def) return null;
  const cells = [];
  const seen = new Set();
  for (const vid of def.videos) {
    if (seen.has(vid)) continue;
    seen.add(vid);
    const it = extraCellItem(vid, pool);
    if (!it || !multiviewEligible(it)) continue;
    cells.push(it);
  }
  const large = def.category === MV_LARGE_CATEGORY;
  const maxViews = large ? MV_VERIFIED_LARGE_MAX_VIEWS : MV_VERIFIED_MAX_VIEWS;
  if (cells.length < 2 || cells.length > maxViews) return null;
  if (participantEstimate(cells) > maxViews) return null;
  const timed = cells.map(it => ({it, st: actualStartOf(it)})).filter(x => x.st && x.st.sec);
  if (timed.length < 2) return null;
  const pinned = (Number(def.startAt) > 0) ? Math.floor(Number(def.startAt)) : null;
  timed.sort((a, b) => {
    if (pinned) {
      /* 세션보다 먼저 시작한 통방송 시점은 뒤로 — 목록 표시(첫 칸)와 슬롯 순서가 세션 시점을 따르게 */
      const ca = a.st.sec < pinned ? 1 : 0, cb = b.st.sec < pinned ? 1 : 0;
      if (ca !== cb) return ca - cb;
    }
    return a.st.sec - b.st.sec || String(a.it.id).localeCompare(String(b.it.id));
  });
  const allExact = timed.every(x => x.st.exact);
  const minSec = Math.min(...timed.map(x => x.st.sec));
  return {
    cells: timed.map(x => x.it),
    starts: timed.map(x => x.st),
    t: pinned != null ? pinned : (minSec + (allExact ? 0 : 60)),
    offsets: timed.map(() => 0),
    exact: allExact,
    pinned: pinned != null,
    session: def.id,
    category: def.category,
    large,
  };
}

/**
 * 앵커 방송과 같은 시간대 합방 묶음을 찾는다.
 * 조건을 만족하지 않으면 null. 조건을 만족하면 시작 시각 오름차순의 2~4시점 cells 와 (자동 추정 상한 4시점 · 5시점 검증 묶음은 extraGroupFor)
 * Holodex `?t=`·`?offsets=` 계산값을 담은 객체를 반환한다.
 */
export function multiviewGroup(anchor, pool){
  if (!anchor) return null;
  /* 실측 보강 묶음에 든 영상이면 그 묶음으로 — 제목 추정 없이 확정 */
  const extraG = extraGroupFor(anchor.id, pool);
  if (extraG) return extraG;
  if (!multiviewEligible(anchor)) return null;
  if (timeMinutes(anchor) == null) return null;
  const list = [anchor];
  const seen = new Set([anchor.id]);
  (pool || []).forEach(x => {
    if (!x || seen.has(x.id)) return;
    if (x.date !== anchor.date) return;
    /* 실측 보강 묶음의 시점은 그 묶음으로만 — 다른 방송의 추정 묶음에 끌려오지 않게 */
    if (MV_EXTRA && MV_EXTRA.byVideo.has(x.id)) return;
    if (!multiviewEligible(x)) return;
    if (timeMinutes(x) == null) return;
    const dt = Math.abs(timeMinutes(x) - timeMinutes(anchor));
    if (dt > 180) return; /* 모든 연결은 ±3시간 안에서만 */
    seen.add(x.id);
    list.push(x);
  });
  /* 이 후보군(같은 날 같은 시간대)에서 쓰인 팀 태그 이름 — 제목에 그 이름이 보이면 같은 팀으로 본다 */
  const baseSet = new Set();
  list.forEach(x => teamTagKeysOf(x).forEach(k => baseSet.add(k)));
  const teamBases = Array.from(baseSet);
  const inComp = new Set([anchor.id]);
  const queue = [anchor];
  while (queue.length) {
    const cur = queue.shift();
    for (const other of list) {
      if (inComp.has(other.id)) continue;
      if (other.ch === cur.ch && !sameChannelTwinEdge(cur, other)) continue;
      if (teamTagConflict(cur, other, teamBases)) continue;  /* 다른 팀 태그 — 절대 잇지 않는다 */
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


/* ── 전체 채널·게스트 색인 풀 (멀티뷰 모아보기 전용) ─────────────────────
   프리셋 채널만 보면 4인 합방의 다른 시점이 빠진다. 아카이브가 가진 모든
   채널 문서(data/channels/*)와 게스트 색인(data/guests/*)을 한 풀로 모아
   그룹핑하고, 목록 노출은 호출 쪽에서 현재 프리셋 멤버가 있는 묶음만 거른다. */
let CATALOG_POOL = null;
let CATALOG_PROMISE = null;

function mergeCatalogItem(map, it){
  if (!it || !it.id) return;
  const prev = map.get(it.id);
  if (!prev) { map.set(it.id, it); return; }
  const next = Object.assign({}, prev);
  Object.keys(it).forEach(k => {
    const v = it[k];
    if (v === undefined || v === null || v === '') return;
    if (Array.isArray(v)) {
      const cur = Array.isArray(next[k]) ? next[k] : [];
      next[k] = cur.concat(v.filter(x => cur.indexOf(x) < 0));
      return;
    }
    if (k === 'ch' && next.isCustomCh) return;
    next[k] = v;
  });
  map.set(it.id, next);
}

export function multiviewCatalogReady(){ return !!CATALOG_POOL; }

export function resetMultiviewCatalog(){ CATALOG_POOL = null; CATALOG_PROMISE = null; }

export async function loadMultiviewCatalog(){
  if (CATALOG_POOL) return Array.from(CATALOG_POOL.values());
  if (CATALOG_PROMISE) return CATALOG_PROMISE;
  CATALOG_PROMISE = (async () => {
    const map = new Map();
    const put = it => mergeCatalogItem(map, it);
    /* 앱에 이미 올라온 프리셋 채널·게스트 항목 */
    S.items.forEach(it => { if (it && !it.isCustom && !it.isSchedule && !it.isCustomCh) put(it); });
    const man = S.manifest || {};
    let chIds = Object.keys(man.channels || {});
    if (!chIds.length) {
      try {
        const doc = await fetchJSON('data/channels.json');
        chIds = (doc.channels || []).map(c => c && c.id).filter(Boolean);
      } catch (e) { chIds = []; }
    }
    const guestIds = Object.keys(man.guests || {});
    const loadedCh = S.loadedCh instanceof Set ? S.loadedCh : null;
    const loadedGuest = S.loadedGuest instanceof Set ? S.loadedGuest : null;
    const jobs = [];
    chIds.forEach(id => { if (!loadedCh || !loadedCh.has(id)) jobs.push(`data/channels/${encodeURIComponent(id)}.json`); });
    guestIds.forEach(id => { if (!loadedGuest || !loadedGuest.has(id)) jobs.push(`data/guests/${encodeURIComponent(id)}.json`); });
    await Promise.all(jobs.map(url => fetchJSON(url)
      .then(doc => { (doc.items || []).forEach(put); })
      .catch(() => {})));
    /* 실측 보강 누락 시점(data/multiview-extra.json)을 풀에 병합 — 마지막에 얹어
       collab.json 에 ch='collab' 으로 있던 영상도 개별 채널 키로 승격된다. */
    if (!MV_EXTRA) { try { await loadMultiviewExtra(); } catch (e) {} }
    if (MV_EXTRA && MV_EXTRA.items.length) MV_EXTRA.items.forEach(put);
    CATALOG_POOL = map;
    CATALOG_PROMISE = null;
    return Array.from(map.values());
  })().catch(err => { CATALOG_PROMISE = null; console.warn('multiview catalog load fail', err); return Array.from(mapFallback()); });
  return CATALOG_PROMISE;
}
function mapFallback(){ return CATALOG_POOL ? CATALOG_POOL.values() : []; }

/* ── Holodex encodeLayout ─────────────────────────────────────────────── */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.';

function cellBlock(x, y, w, h, id){
  return B64[x] + B64[y] + B64[w] + B64[h] + id;
}

function isPortraitViewport(){
  if (typeof window === 'undefined') return false;
  return Number(window.innerHeight) > Number(window.innerWidth);
}

/* ── 레이아웃 6종 (v2.4.6 · 5시점 v2.4.8) — Holodex 공식 mv-utils.ts 프리셋 좌표(24×24 그리드) ──
   `2×2`      "AAMM,MAMM,AMMM,MMMM"  공식 2x2🎞️ 좌표(읽기 순서 슬롯)
   `좌우 2분할` "AAMY,MAMY"            공식 2🎞️
   `상하 2분할` "AAYM,AMYM"            위아래 2단
   `1+2`      "AAMY,MAMM,MMMM"        공식 1🎞️+2 (왼쪽 큰 화면 1 + 오른쪽 2)
   `1+3`      "AAMY,MAMI,MIMI,MQMI"   왼쪽 큰 화면 1 + 오른쪽 3 (8칸씩)
   `5`        "AAMP,APIJ,IPIJ,MAMP,QPIJ" 공식 5🎞️ (위 큰 화면 2 + 아래 3)
   각 슬롯 [x, y, w, h]. encodeLayout 은 b64(x,y,w,h) 4글자 + 11글자 id. */
export const MV_LAYOUTS = Object.freeze({
  '22': Object.freeze({id: '22', label: '2×2', slots: Object.freeze([[0, 0, 12, 12], [12, 0, 12, 12], [0, 12, 12, 12], [12, 12, 12, 12]])}),
  lr: Object.freeze({id: 'lr', label: '좌우 2분할', slots: Object.freeze([[0, 0, 12, 24], [12, 0, 12, 24]])}),
  tb: Object.freeze({id: 'tb', label: '상하 2분할', slots: Object.freeze([[0, 0, 24, 12], [0, 12, 24, 12]])}),
  '12': Object.freeze({id: '12', label: '1+2', slots: Object.freeze([[0, 0, 12, 24], [12, 0, 12, 12], [12, 12, 12, 12]])}),
  '13': Object.freeze({id: '13', label: '1+3', slots: Object.freeze([[0, 0, 12, 24], [12, 0, 12, 8], [12, 8, 12, 8], [12, 16, 12, 8]])}),
  '5': Object.freeze({id: '5', label: '2+3', slots: Object.freeze([[0, 0, 12, 15], [12, 0, 12, 15], [0, 15, 8, 9], [8, 15, 8, 9], [16, 15, 8, 9]])}),
});
export const MV_LAYOUT_IDS = Object.freeze(['22', 'lr', 'tb', '12', '13', '5']);
export const MV_DEFAULT_LAYOUT = Object.freeze({2: 'lr', 3: '12', 4: '22', 5: '5'});

/** 셀 수에 맞는 레이아웃 id 목록 — 2: 좌우·상하 / 3: 1+2 / 4: 2×2·1+3 / 5: 2+3 */
export function multiviewLayoutsForCount(count){
  const n = Math.floor(Number(count) || 0);
  if (n < 2 || n > MV_VERIFIED_MAX_VIEWS) return [];
  return MV_LAYOUT_IDS.filter(id => MV_LAYOUTS[id].slots.length === n);
}

/** 고른 레이아웃 id 가 셀 수와 맞지 않으면 기본 레이아웃으로 자동 폴백(2→좌우 · 3→1+2 · 4→2×2 · 5→2+3). */
export function resolveMultiviewLayout(layoutId, count){
  const n = Math.floor(Number(count) || 0);
  const allowed = multiviewLayoutsForCount(n);
  if (!allowed.length) return '';
  if (layoutId && allowed.includes(layoutId)) return layoutId;
  return MV_DEFAULT_LAYOUT[n] || allowed[0];
}

/** 레이아웃 id + 슬롯 순서 영상 id 배열 → Holodex layout 문자열. 칸 수가 다르면 ''. */
export function encodeMultiviewLayoutById(layoutId, ids){
  const def = MV_LAYOUTS[layoutId];
  if (!def) return '';
  const list = (Array.isArray(ids) ? ids : []).map(x => (typeof x === 'string' ? x : (x && x.id))).filter(id => YT_ID_RE.test(String(id || '')));
  if (list.length !== def.slots.length) return '';
  return def.slots.map((s, i) => cellBlock(s[0], s[1], s[2], s[3], list[i])).join(',');
}

/** 셀 개수별 기본 레이아웃 문자열(encodeLayout 결과) — 3시점 공식 1+2 · 4시점 2×2 · 5시점 공식 5🎞️.
 *  2시점은 좌우(`AAMY,MAMY`)가 기본이고, portrait 를 명시한 경우에만 위아래 2단(`AAYM,AMYM`). */
export function encodeMultiviewLayout(cells, portrait = isPortraitViewport()){
  const ids = (cells || []).map(c => c && c.id).filter(id => YT_ID_RE.test(String(id || '')));
  if (ids.length === 2) return encodeMultiviewLayoutById(portrait ? 'tb' : 'lr', ids);
  if (ids.length === 3) return encodeMultiviewLayoutById('12', ids);
  if (ids.length === 4) return encodeMultiviewLayoutById('22', ids);
  if (ids.length === 5) return encodeMultiviewLayoutById('5', ids);
  return '';
}

/* ── 저장된 배치: 자리 순서(스왑) + 레이아웃 선택 (v2.4.6) ─────────────────
   묶음 키(자동 `mv_…` · 커스텀 `mvc_…`) → {order:[영상 id…], layout:'22'|…}.
   localStorage `bg_mv_layout` 에 남겨 다시 열어도 그대로 유지된다. */
export const MV_LAYOUT_KEY = 'bg_mv_layout';

function loadLayoutStore(){
  try {
    const o = JSON.parse(store.getItem(MV_LAYOUT_KEY) || '{}');
    return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
  } catch (e) { return {}; }
}

/** 묶음 키의 저장된 배치 상태 {order:[id…], layout:''}. 없으면 빈 값. */
export function multiviewLayoutState(key){
  const st = key ? loadLayoutStore()[key] : null;
  const order = (st && Array.isArray(st.order)) ? st.order.filter(x => typeof x === 'string' && YT_ID_RE.test(x)) : [];
  const layout = (st && typeof st.layout === 'string' && MV_LAYOUTS[st.layout]) ? st.layout : '';
  return {order, layout};
}

/** 묶음 키의 배치 상태를 저장한다 — order·layout 을 넘긴 쪽만 바꾼다. */
export function saveMultiviewLayoutState(key, patch){
  if (!key) return null;
  const all = loadLayoutStore();
  const cur = multiviewLayoutState(key);
  const p = patch || {};
  const order = Array.isArray(p.order) ? p.order.map(String).filter(id => YT_ID_RE.test(id)) : cur.order;
  const layout = ('layout' in p) ? (p.layout && MV_LAYOUTS[p.layout] ? p.layout : '') : cur.layout;
  if (!order.length && !layout) delete all[key];
  else {
    const entry = {};
    if (order.length) entry.order = order;
    if (layout) entry.layout = layout;
    all[key] = entry;
  }
  try { store.setItem(MV_LAYOUT_KEY, JSON.stringify(all)); } catch (e) {}
  return {order, layout};
}

/** 묶음 영상 id 들을 저장된 자리 순서로 — 저장에 없는 id 는 원래 순서대로 뒤에. */
export function multiviewOrderedIds(key, ids){
  const base = (Array.isArray(ids) ? ids : []).map(String).filter(Boolean);
  const saved = key ? multiviewLayoutState(key).order : [];
  if (!saved.length) return base;
  const pos = new Map(saved.map((id, i) => [id, i]));
  const max = saved.length;
  return base.slice().sort((a, b) => {
    const pa = pos.has(a) ? pos.get(a) : max;
    const pb = pos.has(b) ? pos.get(b) : max;
    return pa - pb;
  });
}

function orderRowsBy(rows, orderIds){
  const order = Array.isArray(orderIds) ? orderIds : [];
  if (!order.length) return rows.slice();
  const pos = new Map(order.map((id, i) => [id, i]));
  const max = order.length;
  return rows.slice().sort((a, b) => {
    const pa = pos.has(a.id) ? pos.get(a.id) : max;
    const pb = pos.has(b.id) ? pos.get(b.id) : max;
    return pa - pb;
  });
}

export function holodexMultiviewUrl(group, portrait){
  if (!group || !Array.isArray(group.cells) || group.cells.length < 2) return '';
  const cells = group.cells;
  const key = multiviewKeyOf(cells);
  const rows = cells.map((c, i) => ({id: c && c.id, offset: group.offsets ? (Number(group.offsets[i]) || 0) : 0}));
  const ordered = orderRowsBy(rows, multiviewOrderedIds(key, rows.map(r => r.id)));
  const layoutId = resolveMultiviewLayout(multiviewLayoutState(key).layout, ordered.length);
  const layout = encodeMultiviewLayoutById(layoutId, ordered);
  if (!layout) return '';
  return `https://holodex.net/multiview/${encodeURIComponent(layout)}?t=${group.t}&offsets=${ordered.map(c => c.offset).join(',')}`;
}

/** 상세 시트 액션 버튼용 HTML — 묶음이 있을 때만 (없으면 ''). */
export function multiviewButtonHtml(it, pool, iconSvg){
  const g = multiviewGroup(it, pool);
  if (!g) return '';
  const url = multiviewGroupUrl(g);
  if (!url) return '';
  const names = g.cells.map(c => memberShortName((S.chMap && S.chMap[c.ch]) || multiviewExtraChannel(c.ch) || {id: c.ch}) || c.ch).filter(Boolean);
  const title = `Holodex 멀티뷰 · ${g.cells.length}시점 싱크${names.length ? ' (' + names.join(', ') + ')' : ''}`;
  const est = g.exact ? '' : ' · 분 단위 추정 시각';
  return `<a class="btn-watch state link-mv" id="linkMvBtn" href="${esc(url)}" target="_blank" rel="noopener" ` +
    `aria-label="Holodex 멀티뷰 싱크로 열기" title="${esc(title + est)}">${iconSvg || ''}</a>`;
}

/* ── 커스텀 멀티뷰 (v2.4.0) ──────────────────────────────────────────────
   사용자가 붙여넣은 유튜브 링크 2~4개를 워커 `/video?ids=…` 로 조회해 제목·채널·
   실제 시작 시각(actualStartTime, 없으면 scheduledStartTime)을 받아 시작 시각
   오프셋을 자동 계산한다. 묶음은 보관함 링크(`bg_clips`) 레코드 하나로 저장해
   기존 동기화·드라이브 백업(clips.items)을 그대로 탄다 — 즐겨찾기 별도 같은
   레코드의 `playlists` 에 'star' 를 넣고 뺀다. */

export const CUSTOM_MV_PREFIX = 'mvc_';
export const CUSTOM_MV_MIN = 2;
export const CUSTOM_MV_MAX = 4;
export const CUSTOM_MV_OFFSET_LIMIT = 600;   /* 영상별 보정 오프셋 상한(초) */

function pad2(n){ return String(n).padStart(2, '0'); }

/** 붙여넣은 글에서 유튜브 영상 ID를 나온 순서대로(중복 제거) 뽑는다. */
export function extractYouTubeIds(text){
  const out = [];
  const seen = new Set();
  const push = id => {
    if (!/^[A-Za-z0-9_-]{11}$/.test(id) || seen.has(id)) return;
    seen.add(id);
    out.push(id);
  };
  const s = String(text || '');
  const re = /(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\/[^\s]+/gi;
  let m;
  while ((m = re.exec(s))) {
    const u = m[0];
    let id = '';
    const short = /youtu\.be\/([A-Za-z0-9_-]{11})/.exec(u);
    if (short) id = short[1];
    if (!id) { const v = /[?&]v=([A-Za-z0-9_-]{11})/.exec(u); if (v) id = v[1]; }
    if (!id) { const p = /youtube(?:-nocookie)?\.com\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{11})/.exec(u); if (p) id = p[1]; }
    if (id) push(id);
  }
  /* 주소 없이 ID만 붙여넣은 토큰 */
  s.split(/[\s,]+/).forEach(tok => { if (/^[A-Za-z0-9_-]{11}$/.test(tok)) push(tok); });
  return out;
}

/** Unix 초 → KST 달력 조각 (date: YYYY-MM-DD, time: HH:MM, clock: HH:MM:SS) */
export function kstPartsOf(sec){
  const s = Number(sec);
  if (!Number.isFinite(s)) return {date: '', time: '', clock: ''};
  const d = new Date((Math.floor(s) + 9 * 3600) * 1000);
  const hh = pad2(d.getUTCHours()), mm = pad2(d.getUTCMinutes()), ss = pad2(d.getUTCSeconds());
  return {
    date: `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`,
    time: `${hh}:${mm}`,
    clock: `${hh}:${mm}:${ss}`
  };
}

function isoSeconds(iso){
  const ms = Date.parse(String(iso || ''));
  return (Number.isFinite(ms) && ms > 0) ? Math.floor(ms / 1000) : null;
}

/**
 * 워커 `/video?ids=` 응답의 videos[] → 커스텀 멀티뷰 묶음.
 * 시작 시각은 actualStartTime 1순위, 없으면 scheduledStartTime(추정)이고, 둘 다 없으면
 * 가장 이른 시작 시각으로 맞춘다(오프셋으로 보정). 셀은 시작 시각 오름차순 —
 * Holodex `offsets` 배열도 그 순서(overlapVideos = available_at 오름차순)를 따른다.
 */
export function customMultiviewFromVideos(videos){
  const list = (Array.isArray(videos) ? videos : []).filter(v => v && YT_ID_RE.test(String(v.id || '')));
  if (list.length < CUSTOM_MV_MIN || list.length > CUSTOM_MV_MAX) return null;
  const rows = list.map((v, i) => {
    const actual = isoSeconds(v.actualStartTime);
    const sched = isoSeconds(v.scheduledStartTime);
    const sec = actual != null ? actual : sched;
    return {v, i, sec, exact: actual != null};
  });
  const known = rows.map(r => r.sec).filter(x => x != null);
  const minKnown = known.length ? Math.min(...known) : 0;
  rows.forEach(r => { if (r.sec == null) r.sec = minKnown; });
  rows.sort((a, b) => (a.sec - b.sec) || (a.i - b.i));
  const allExact = rows.every(r => r.exact);
  const minSec = rows[0].sec;
  /* 자동 묶음과 같은 규칙 — 전부 실제 시작 시각이면 그대로, 추정이 섞이면 60초 여유 */
  const t = minSec + (allExact ? 0 : 60);
  const cells = rows.map(r => ({
    id: r.v.id,
    title: String(r.v.title || '').trim(),
    chName: String(r.v.chName || '').trim(),
    chId: String(r.v.chId || ''),
    memberId: '',
    start: r.sec,
    exact: r.exact,
    offset: 0
  }));
  const when = known.length ? kstPartsOf(minSec) : null;
  return {
    cells, t, exact: allExact, startKnown: !!when,
    date: when ? when.date : '', time: when ? when.time : '', clock: when ? when.clock : ''
  };
}

/** 커스텀 묶음 → 보관함 링크(bg_clips) 레코드. 같은 영상 묶음은 같은 id 하나로 모인다. */
export function customMultiviewRecord(group, nowIso){
  if (!group || !Array.isArray(group.cells) || group.cells.length < CUSTOM_MV_MIN) return null;
  const now = nowIso || new Date().toISOString();
  const ids = group.cells.map(c => c.id).slice().sort();
  const first = group.cells[0];
  return {
    id: CUSTOM_MV_PREFIX + ids.join('_'),
    url: '',
    kind: 'multiview',
    thumb: `https://i.ytimg.com/vi/${encodeURIComponent(first.id)}/mqdefault.jpg`,
    title: '',
    channel: '',
    oshi: [],
    note: '',
    watched: false,
    starred: false,
    playlists: [],
    addedAt: now,
    updatedAt: now,
    customMv: {
      v: 1,
      cells: group.cells.map(c => Object.assign({}, c)),
      t: group.t,
      exact: !!group.exact,
      startKnown: !!group.startKnown,
      date: group.date || now.slice(0, 10),
      time: group.time || now.slice(11, 16),
      clock: group.clock || 0
    }
  };
}

/** 보관함 즐겨찾기에 담아 둔 자동 묶음 제목(`멀티뷰 YY.MM.DD HH:MM · 이름 · 이름 — 제목`)을
 *  시각·이름·제목으로 되살린다 — 항목을 아직 못 찾았을 때의 폴백 (v2.4.7). */
export function parseMultiviewFavoriteTitle(text){
  const s = String(text || '').trim();
  const m = /^멀티뷰\s+((?:\d{2}\.)?\d{2}\.\d{2}\s+\d{2}:\d{2})\s+·\s+(.*)$/.exec(s);
  if (!m) return {when: '', names: [], title: ''};
  let rest = m[2];
  let title = '';
  const dash = rest.indexOf(' — ');
  if (dash >= 0) { title = rest.slice(dash + 3); rest = rest.slice(0, dash); }
  const names = rest.split('·').map(x => x.trim()).filter(Boolean);
  return {when: m[1], names, title};
}

/** Holodex 멀티뷰 URL(`holodex.net/multiview/<layout>?t=…`)에서 영상 id 들을 꺼낸다 —
 *  레이아웃 블록은 b64 4글자(좌표) + 11글자 영상 id. 홀로덱스 멀티뷰 주소가 아니면 []. */
export function videoIdsFromHolodexMultiviewUrl(url){
  const s = String(url || '');
  const m = /holodex\.net\/multiview\/([^?#]+)/i.exec(s);
  if (!m) return [];
  let layout = m[1];
  try { layout = decodeURIComponent(layout); } catch (e) {}
  const out = [];
  layout.split(',').forEach(blk => {
    const id = String(blk || '').trim().slice(-11);
    if (YT_ID_RE.test(id) && !out.includes(id)) out.push(id);
  });
  return out;
}

/** 저장 레코드가 커스텀 멀티뷰인가. */
export function isCustomMultiview(rec){
  return !!(rec && rec.customMv && Array.isArray(rec.customMv.cells) && rec.customMv.cells.length >= CUSTOM_MV_MIN);
}

/** 레코드 → Holodex 멀티뷰 URL 계산용 묶음(셀 id·t·보정 오프셋). */
export function customMultiviewGroup(rec){
  const cm = rec && rec.customMv;
  if (!cm || !Array.isArray(cm.cells) || cm.cells.length < CUSTOM_MV_MIN) return null;
  return {
    cells: cm.cells.map(c => ({id: c.id})),
    t: Number(cm.t) || 0,
    offsets: cm.cells.map(c => Number(c.offset) || 0)
  };
}

/** 커스텀 묶음의 Holodex 멀티뷰 URL — 저장된 레이아웃·자리 순서와 영상별 보정 오프셋을 싣는다. */
export function customMultiviewUrl(rec, portrait){
  const g = customMultiviewGroup(rec);
  if (!g) return '';
  const key = rec.id;
  const rows = g.cells.map((c, i) => ({id: c.id, offset: Number(g.offsets[i]) || 0}));
  const ordered = orderRowsBy(rows, multiviewOrderedIds(key, rows.map(r => r.id)));
  const layoutId = resolveMultiviewLayout(multiviewLayoutState(key).layout, ordered.length);
  const layout = encodeMultiviewLayoutById(layoutId, ordered);
  if (!layout) return '';
  return `https://holodex.net/multiview/${encodeURIComponent(layout)}?t=${g.t}&offsets=${ordered.map(c => c.offset).join(',')}`;
}

/* ── v2.4.1: 체크한 시점만 멀티뷰로 열기 · 자동 묶음 오프셋 저장 ──────────── */

/** 셀(영상) id 묶음의 자동 멀티뷰 키 — `mv_<정렬한 id>` (보관함 즐겨찾기 클립 레코드 id 와 같다). */
export function multiviewKeyOf(cells){
  return 'mv_' + (Array.isArray(cells) ? cells : []).map(c => String((c && c.id) || '')).sort().join('_');
}

/** 자동 묶음 키(`mv_…`)에서 영상 id 들을 다시 꺼낸다. 키 모양이 아니면 [].
 *  영상 id 자체에 `_` 가 들어갈 수 있어 구분자 1자까지 포함한 12자 고정 폭으로 자른다. */
export function videoIdsFromMultiviewKey(key){
  const s = String(key || '');
  if (!s.startsWith('mv_')) return [];
  const rest = s.slice(3);
  if (!rest.length || (rest.length + 1) % 12 !== 0) return [];
  const n = (rest.length + 1) / 12;
  const out = [];
  for (let i = 0; i < n; i++) {
    const id = rest.slice(i * 12, i * 12 + 11);
    if (!YT_ID_RE.test(id)) return [];
    if (i < n - 1 && rest.charAt(i * 12 + 11) !== '_') return [];
    out.push(id);
  }
  return out;
}

/** 영상 항목들로 자동 묶음 하나를 다시 세운다 — 중복 제거·시작 시각 오름차순,
 *  `t = 가장 이른 시작(+ 추정이 섞이면 60초)`, `offsets = 0,…`. 2~5개가 아니면 null.
 *  실측 검증 묶음(groups)과 같은 영상 구성이면 그 묶음(세션 시작 ?t=·슬롯 순서)을 그대로 돌려준다. */
export function multiviewGroupFromItems(items){
  const seen = new Set();
  const timed = [];
  (Array.isArray(items) ? items : []).forEach(it => {
    if (!it || !it.id || seen.has(it.id)) return;
    seen.add(it.id);
    const st = actualStartOf(it);
    if (!st || !st.sec) return;
    timed.push({it, st});
  });
  if (timed.length < 2 || timed.length > MV_VERIFIED_LARGE_MAX_VIEWS) return null;
  if (MV_EXTRA) {
    /* 공유 시점(마나 통방송 4cbzOL0iBgA — 04.04 予選·敗者復活 둘 다)은 byVideo 가 한 묶음만 가리킨다.
       들어 있는 항목을 차례대로 시도해 영상 구성이 맞는 묶음을 찾는다.
       대형 합방(verified_large) 즐겨찾기도 이 경로로 묶음을 그대로 되살린다(v2.4.9). */
    for (const x of timed) {
      if (!MV_EXTRA.byVideo.has(x.it.id)) continue;
      const eg = extraGroupFor(x.it.id, items);
      if (eg && eg.cells.length === timed.length) return eg;
    }
  }
  /* 여기부터는 자동 추정 규칙 — 검증 묶음이 아닌 6시점 이상은 상한 4/5 밖이라 만들지 않는다. */
  if (timed.length > MV_VERIFIED_MAX_VIEWS) return null;
  timed.sort((a, b) => a.st.sec - b.st.sec || String(a.it.id).localeCompare(String(b.it.id)));
  const allExact = timed.every(x => x.st.exact);
  const minSec = timed[0].st.sec;
  return {
    cells: timed.map(x => x.it),
    starts: timed.map(x => x.st),
    t: minSec + (allExact ? 0 : 60),
    offsets: timed.map(() => 0),
    exact: allExact,
  };
}

/**
 * 체크한 셀만으로 Holodex 멀티뷰 URL — 고른 셀을 시작 시각 오름차순으로 다시 세우고
 * `?t=` 는 고른 셀 중 가장 이른 시작 시각(+ 추정이 섞이면 60초), `?offsets=` 는 그 순서의 보정값.
 * 셀 모양: `{id, start(Unix 초), exact, offset}`. 2개 미만이면 ''.
 * syncAt(세션 시작, v2.4.8)을 주면 — 고른 셀에 세션보다 먼저 켜 둔 통방송 시점이 있을 때만
 * `?t=` 를 그 세션 시작(startAt)으로 고정한다(26.04.04 마나 13:01 통방송 + 18:04 패자부활 4시점 ·
 * v2.4.9 26.11.26 ONELIFE: 레오 19:41 등 세션 전 시점을 고르면 ?t= = startAt, 세션 시점만 고르면
 * 가장 이른 선택 = startAt(20:00:15) 그대로 — Holodex 싱크 바가 음수로 열리지 않는다).
 */
export function selectedMultiviewUrl(cells, checkedIds, portrait, layoutId, orderIds, syncAt){
  const ids = checkedIds instanceof Set ? checkedIds : new Set(Array.isArray(checkedIds) ? checkedIds : []);
  const sel = (Array.isArray(cells) ? cells : []).filter(c => c && ids.has(c.id) && YT_ID_RE.test(String(c.id || '')));
  if (sel.length < 2) return '';
  let timed = sel.map(c => ({
    id: c.id,
    start: Number(c.start),
    exact: c.exact !== false,
    offset: Number(c.offset) || 0,
  }));
  if (timed.some(c => !Number.isFinite(c.start) || c.start <= 0)) return '';
  /* orderIds 가 있으면 그 슬롯 순서(자리 스왑 반영), 없으면 시작 시각 오름차순(기존 규칙) */
  const ord = Array.isArray(orderIds) ? orderIds : (Array.isArray(checkedIds) ? checkedIds : null);
  if (ord && ord.length) timed = orderRowsBy(timed, ord);
  else timed.sort((a, b) => (a.start - b.start) || String(a.id).localeCompare(String(b.id)));
  const allExact = timed.every(c => c.exact);
  const pin = Number(syncAt);
  const usePin = Number.isFinite(pin) && pin > 0 && timed.some(c => c.start < pin);
  const t = usePin ? Math.floor(pin) : Math.min(...timed.map(c => c.start)) + (allExact ? 0 : 60);
  const eff = layoutId ? resolveMultiviewLayout(layoutId, timed.length)
    : ((portrait && timed.length === 2) ? 'tb' : resolveMultiviewLayout('', timed.length));
  const layout = encodeMultiviewLayoutById(eff, timed);
  if (!layout) return '';
  return `https://holodex.net/multiview/${encodeURIComponent(layout)}?t=${t}&offsets=${timed.map(c => c.offset).join(',')}`;
}

/** 시트 하단 열기 버튼의 라벨·상태 — 체크 개수 0(비활성) / 1(그 영상만) / 2 이상(멀티뷰). */
export function multiviewOpenButtonState(count){
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n <= 0) return {mode: 'none', disabled: true, label: '2개 이상 선택'};
  if (n === 1) return {mode: 'single', disabled: false, label: '선택한 1개 영상 열기'};
  return {mode: 'multi', disabled: false, label: `선택한 ${n}개 멀티뷰 열기`};
}

/* 자동 묶음(서버가 계산한 묶음)의 보정 오프셋 — UI 에서 영상별로 ±1·±10초 조정한 값을
   묶음 키 → {영상 id: 초} 로 localStorage 에 남긴다. 커스텀 묶음(customMv.cells[].offset)과 별개. */
export const AUTO_MV_OFFSET_KEY = 'bg_mv_offsets';

function loadAutoOffsets(){
  try {
    const o = JSON.parse(store.getItem(AUTO_MV_OFFSET_KEY) || '{}');
    return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
  } catch (e) { return {}; }
}

/** 자동 묶음(키)의 영상별 보정 오프셋 map `{videoId: 초}`. */
export function multiviewOffsetsOf(key){
  const all = key ? loadAutoOffsets() : null;
  const map = all && all[key];
  return (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
}

/** 자동 묶음의 영상 하나 오프셋을 delta(초)만큼 — 상한 ±600초, 0 이면 항목 제거.
 *  바뀐 값(초)을 돌려주고, 변화가 없으면 null. */
export function adjustMultiviewOffset(key, videoId, delta){
  if (!key || !videoId) return null;
  const all = loadAutoOffsets();
  const curMap = (all[key] && typeof all[key] === 'object' && !Array.isArray(all[key])) ? all[key] : {};
  const map = Object.assign({}, curMap);
  const cur = Number(map[videoId]) || 0;
  const next = Math.max(-CUSTOM_MV_OFFSET_LIMIT, Math.min(CUSTOM_MV_OFFSET_LIMIT, cur + (Number(delta) || 0)));
  if (next === cur) return null;
  if (next === 0) delete map[videoId]; else map[videoId] = next;
  if (Object.keys(map).length) all[key] = map; else delete all[key];
  try { store.setItem(AUTO_MV_OFFSET_KEY, JSON.stringify(all)); } catch (e) {}
  return next;
}

/** 자동 묶음 + 저장된 보정 오프셋·자리 순서·레이아웃으로 Holodex 멀티뷰 URL(전체 시점). */
export function autoMultiviewUrl(g, portrait){
  if (!g || !Array.isArray(g.cells) || g.cells.length < 2) return '';
  const key = multiviewKeyOf(g.cells);
  const map = multiviewOffsetsOf(key);
  const rows = g.cells.map(c => ({id: c.id, offset: Number(map[c.id]) || 0}));
  const ordered = orderRowsBy(rows, multiviewOrderedIds(key, rows.map(r => r.id)));
  return holodexMultiviewUrl(Object.assign({}, g, {
    cells: ordered.map(r => ({id: r.id})), offsets: ordered.map(r => r.offset)
  }), portrait);
}

/** 영상 하나의 보정 오프셋을 delta(초)만큼 움직인다(±1초·±10초 버튼). 저장용 updatedAt·url 도 갱신. */
export function adjustCustomMultiview(rec, idx, delta){
  const cm = rec && rec.customMv;
  const cell = cm && Array.isArray(cm.cells) ? cm.cells[idx] : null;
  if (!cell) return false;
  const cur = Number(cell.offset) || 0;
  const next = Math.max(-CUSTOM_MV_OFFSET_LIMIT, Math.min(CUSTOM_MV_OFFSET_LIMIT, cur + (Number(delta) || 0)));
  if (next === cur) return false;
  cell.offset = next;
  rec.updatedAt = new Date().toISOString();
  rec.url = customMultiviewUrl(rec, true);
  return true;
}

/* ── 레일(채널) 필터 — 고른 라이버가 이 묶음에 참여했나 ─────────────────── */

function railIdSet(chId){
  const ids = new Set();
  if (!chId || chId === 'all') return ids;
  unitOf(chId).forEach(id => ids.add(id));
  const c = S.chMap && S.chMap[chId];
  if (c && isSubChannel(c) && Array.isArray(c.members)) c.members.forEach(m => ids.add(m));
  /* 유닛을 고르면 그 유닛 소속 라이버(UNIT_MEMBERS 기준)도 함께 — 유닛 채널 항목의 시점이 잡힌다 */
  Object.keys(UNIT_MEMBERS).forEach(m => { if (m !== chId && (UNIT_MEMBERS[m] || []).includes(chId)) ids.add(m); });
  (S.channels || []).forEach(sc => {
    if (!isSubChannel(sc)) return;
    if (Array.isArray(sc.members) && sc.members.includes(chId)) { ids.add(sc.id); return; }
    if (sc.group) { const sub = channelByToken(sc.group); if (sub && sub.id === chId) ids.add(sc.id); }
  });
  return ids;
}

/** 자동 묶음(셀 항목)에 고른 라이버(또는 같은 유닛·게스트)가 있나. 'all' 이면 항상 true. */
export function multiviewGroupInRail(g, chId){
  if (!chId || chId === 'all') return true;
  const ids = railIdSet(chId);
  return (g && g.cells || []).some(cell => {
    if (!cell) return false;
    if (ids.has(cell.ch)) return true;
    const guests = Array.isArray(cell.guests) ? cell.guests : [];
    return guests.some(gid => ids.has(gid));
  });
}

/** 커스텀 묶음에 고른 라이버가 있나 — 저장 당시 채널 id·유튜브 채널 id 로 본다. */
export function customMultiviewInRail(rec, chId){
  if (!chId || chId === 'all') return true;
  const ids = railIdSet(chId);
  const yts = new Set();
  ids.forEach(id => {
    const c = S.chMap && S.chMap[id];
    if (c) { if (c.channelId) yts.add(c.channelId); if (c.ytChannelId) yts.add(c.ytChannelId); }
  });
  const cells = (rec && rec.customMv && rec.customMv.cells) || [];
  return cells.some(cell => (cell.memberId && ids.has(cell.memberId)) || (cell.chId && yts.has(cell.chId)));
}
