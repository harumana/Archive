/** services/search */

import { KANA_RE, hangulLooseCached, kanaToHangul, kanaToHangulAlt, kanaToHangulCoda } from '../core/utils/text.js';
import { LIVER_DICT } from './liver-dict.js';

const SEARCH_SYN_GROUPS = [
    ['아사카츠', '니치아사', '아침방송', '아침잡담', '아침 활동', '朝活', '朝カツ', '朝雑談', '朝配信', '朝枠', 'ニチアサ'],
    ['잡담', '자츠단', '雑談', 'ざつだん', 'おしゃべり', 'お喋り'],
    ['우타와쿠', '歌枠', '노래방', '노래방송', 'うた枠', '歌配信', 'カラオケ', 'karaoke'],
    ['탄키가타리', '弾き語り', '기타', '弾いてみた'],
    ['우탓테미타', '우타테미타', '우타미타', '歌ってみた', '커버', '카바', 'カバー', 'official mv', 'music video'],
    ['대회', '大会', '커스텀', 'カスタム', '스크림', 'スクリム'],
    ['오프합방', '오프콜라보', 'オフコラボ'],
    ['あつ森', 'どうぶつの森', 'あつまれどうぶつの森', '동숲', '모동숲', '동물의숲', '모여봐요동물의숲'],
    /* 줄임말 통일(v2.3.1) — 줄임말로도 원제목으로도 서로 찾히게 */
    ['トモコレ', 'トモダチコレクション', 'トモダチコレクション わくわく生活'],
    ['スタレ', '崩壊：スターレイル', '崩壊スターレイル'],
    ['マリカ8DX', 'マリオカート8DX', 'マリオカート 8DX'],
    ['マリカW', 'マリオカートワールド', 'マリオカート ワールド'],
    ['時オカ', 'ゼルダの伝説 時のオカリナ', '時のオカリナ'],
    ['ジャンボリー', 'スーパーマリオパーティ ジャンボリー', 'スーパーマリオパーティジャンボリー', 'マリオパーティジャンボリー'],
    ['OW2', 'オーバーウォッチ', 'オーバーウォッチ2', '오버워치', 'overwatch'],
    ['スプラ3', 'スプラトゥーン3', 'スプラトゥーン 3', 'splatoon 3', '스플래툰3'],
    ['APEX', 'Apex Legends', 'エーペックス', '에이펙스'],
    ['LoL', 'League of Legends', 'リーグオブレジェンド', '롤'],
    ['モンハンワイルズ', 'モンスターハンターワイルズ', 'Monster Hunter Wilds'],
    ['タルコフ', 'Escape from Tarkov'],
    ['雀魂', 'じゃんたま', '작혼'],
    ['桃鉄', '桃太郎電鉄'],
    ['R.E.P.O.', 'R.E.P.O', 'REPO'],
    ['ぽこあポケモン', 'ぽこ あ ポケモン'],
    ['멘겐', '멤버십', '멤버한정', '멤버 한정', 'メン限', 'メンバー限定', 'メンバーシップ'],
    ['공개', '첫공개', '피로연', '오히로메', 'お披露目', '신 의상', '신의상', '新衣装'],
    ['동시시청', '同時視聴', 'ウォッチパーティー', 'watch along', '리액션', 'リアクション', 'reaction'],
    ['토츠마치', '도츠마치', '역토츠', '역도츠', '凸待ち', '逆凸'],
    ['라디오', '레디오', 'ラジオ', 'レディオ', 'radio'],
    ['기념', '記念', '記念日', '기념일', '周年', '주년', '生誕祭', '誕生日', '생일', '신규의상', '신의상', '新衣装', '3D', 'お披露目', '오히로메', 'バースデー', 'anniversary'],
    ['ASMR', 'asmr', 'バイノーラル', '耳かき', 'ささやき', '囁き'],
    ['마인크래프트', '마크', '마이크라', 'マイクラ', 'minecraft'],
    ['니지멘마', '멘마', '맨마', 'にじメンマ', 'メンマ']
  ];

const SEARCH_SYN_EXTRA = [
    [['마인크래프트', '마크', '마이크라', 'マイクラ', 'minecraft'], ['니지멘마', '멘마', '맨마', 'にじメンマ', 'メンマ']]
  ];

const squeezeQ = s => String(s || '').toLowerCase().replace(/\s+/g, '');

/** `#태그` 검색 — 검색어가 `#`(전각 `＃` 포함)로 시작하면 앞 기호·공백을 뗀 태그 이름을 돌려준다.
 *  `#`로 시작하지 않으면 null(일반 검색), `#`만 있으면 ''(방어 — 태그 필터도 일반 검색도 걸지 않고
 *  전체 목록을 그대로 보여 준다). */
export function hashtagQuery(q){
    const s = String(q == null ? '' : q).trim();
    if (!/^[#＃]/.test(s)) return null;
    return s.replace(/^[#＃\s]+/, '').trim();
  }

let SEARCH_SYN_NORM = SEARCH_SYN_GROUPS.map(g => g.map(squeezeQ));

let SEARCH_SYN_EXTRA_NORM = SEARCH_SYN_EXTRA.map(([k, v]) => [k.map(squeezeQ), v.map(squeezeQ)]);

let searchTermsCache = { q: null, terms: [] };

/* ── 곡 읽기 인덱스 ────────────────────────────────────────────
 * data/setlist-search-index.json 은 setlists.json 의 고유 곡명·원곡명마다
 * 한국어 한자음과 일본어 독음(가나 + 장음 축약형)을 담는다. 검색어에 읽기가 걸리는
 * 곡명을 songTitlesMatching 으로 한 번에 뽑아 쓰므로, 한자 곡명 平行線 이
 * 평행선·헤이코센·헤이코우센·へいこうせん 어느 쪽으로도 걸린다.
 * Setlist 화면에 들어갈 때 한 번만 지연 로드한다. */
let SONG_READINGS = null;
let SONG_HAY = new Map();
let songReadingsPromise = null;

/** Replace the song-reading map from already-parsed index JSON (also the test hook). */
export function applySongSearchIndex(d){
    const rows = (d && Array.isArray(d.rows)) ? d.rows : [];
    const m = new Map();
    rows.forEach(r => {
      if (!Array.isArray(r)) return;
      const text = String(r[0] || '').trim();
      if (!text) return;
      const parts = [];
      const ko = String(r[1] || '').trim();
      const kana = String(r[2] || '').trim();
      if (ko) parts.push(ko);
      if (kana) {
        // 가나는 원문 그대로 넣지 않는다 — hitSearch 가 매번 hay 전체를 가나→한글로
        // 옮기는 비용이 커서(곡 8천여 개), 한글 옮김만 미리 넣는다. 가나 검색어는
        // searchTermsOf 에서 한글로 바꿔 쓴다.
        parts.push(kanaToHangul(kana), kanaToHangulAlt(kana));
      }
      m.set(text, parts.filter(Boolean).join(' '));
    });
    SONG_READINGS = m;
    SONG_HAY = new Map();
    searchTermsCache = { q: null, terms: [] };
  }

/** Load the song-reading index once (idempotent, safe to call from boot). */
export function ensureSongSearchIndex(){
    if (songReadingsPromise) return songReadingsPromise;
    songReadingsPromise = fetch('data/setlist-search-index.json', {cache: 'no-store'})
      .then(res => res.ok ? res.json() : null)
      .then(d => { if (d) applySongSearchIndex(d); return SONG_READINGS; })
      .catch(() => null);
    return songReadingsPromise;
  }

export function songIndexLoaded(){ return !!SONG_READINGS; }

/** Reading hay for one song title / artist name (empty string when unknown).
 *  카드 본문 hay 에는 붙이지 않고, 짧은 이 문자열로 따로 비교한다(검색 속도).
 *  가나가 섞인 제목은 원문 대신 한글 옮김을 넣어 hitSearch 의 가나 변환을 건너뛴다. */
export function songReadingHay(text){
    if (!SONG_READINGS) return '';
    const t = String(text || '').trim();
    if (!t) return '';
    const cached = SONG_HAY.get(t);
    if (cached != null) return cached;
    let v = SONG_READINGS.get(t) || '';
    if (KANA_RE.test(t)) {
      // 가나가 섞인 제목은 원문 대신 한글 옮김만 — hitSearch 의 hay 가나 변환을 건너뛴다.
      v = [kanaToHangul(t), kanaToHangulAlt(t), v].filter(Boolean).join(' ');
    } else {
      v = t + (v ? ' ' + v : '');
    }
    // 한자음 토큰(예: 残酷な天使 → 잔혹な천사)에 남은 가나도 여기서 한글로 옮긴다.
    if (KANA_RE.test(v)) v = kanaToHangul(v) + ' ' + kanaToHangulAlt(v);
    SONG_HAY.set(t, v);
    return v;
  }

let SONG_HIT_CACHE = { q: null, set: null };
const EMPTY_SET = new Set();

/** 검색어에 읽기가 걸리는 곡명·원곡명 집합 — 카드마다 hay 를 만드는 대신 한 번만 훑는다. */
export function songTitlesMatching(q){
    const raw = squeezeQ(q);
    if (!raw || !SONG_READINGS) return EMPTY_SET;
    if (SONG_HIT_CACHE.q === raw) return SONG_HIT_CACHE.set;
    // 가나로 친 검색어는 한글 독음으로 바꿔 비교한다(읽기 hay 는 한글로만 들어 있다).
    const needle = /[\u3040-\u30ff]/.test(raw) ? squeezeQ(kanaToHangul(raw)) : raw;
    const set = new Set();
    SONG_READINGS.forEach((_, text) => {
      if (songReadingHay(text).indexOf(needle) >= 0) set.add(text);
    });
    SONG_HIT_CACHE = { q: raw, set };
    return set;
  }

/** Drop the memoised search expansion (the liver dictionary changes its inputs). */
export function resetSearchTermsCache() {
  searchTermsCache = { q: null, terms: [] };
}

export async function loadSearchSynonyms(){
    try {
      const res = await fetch('data/search-synonyms.json', {cache: 'no-store'});
      if (!res.ok) return;
      const d = await res.json();
      if (Array.isArray(d.groups)) SEARCH_SYN_NORM = d.groups.map(g => (g || []).map(squeezeQ));
      if (Array.isArray(d.extra)) SEARCH_SYN_EXTRA_NORM = d.extra.map(([k, v]) => [(k || []).map(squeezeQ), (v || []).map(squeezeQ)]);
      searchTermsCache = { q: null, terms: [] };
    } catch (e) {}
  }

function searchTermsOf(q){
    const nq = squeezeQ(q);
    if (!nq) return [];
    const out = [nq];

    const hitGroup = (arr) => arr.some(t => t && t.indexOf(nq) >= 0);
    SEARCH_SYN_NORM.forEach(g => {
      if (!hitGroup(g)) return;
      g.forEach(t => { if (t && out.indexOf(t) < 0) out.push(t); });
    });
    SEARCH_SYN_EXTRA_NORM.forEach(([k, v]) => {
      if (!hitGroup(k)) return;
      v.forEach(t => { if (t && out.indexOf(t) < 0) out.push(t); });
    });

    // 가나로 친 검색어는 한글 독음으로도 찾는다(곡 읽기 인덱스가 한글로 들어 있어서).
    if (/[\u3040-\u30ff]/.test(nq)) {
      [kanaToHangul(nq), kanaToHangulAlt(nq)].forEach(t => {
        const sq = squeezeQ(t);
        if (sq && sq !== nq && out.indexOf(sq) < 0) out.push(sq);
      });
    }

    if (LIVER_DICT.loaded && nq.length >= 2) {
      LIVER_DICT.livers.forEach(lv => {
        const ko = squeezeQ(lv.ko || '');
        const ja = squeezeQ(lv._jaBase || lv.ja || '');
        const en = squeezeQ(lv.en || '');
        const hit = (ko && ko.indexOf(nq) >= 0) || (ja && ja.indexOf(nq) >= 0) || (en && en.indexOf(nq) >= 0)
          || (Array.isArray(lv.aliases) && lv.aliases.some(a => { const sa = squeezeQ(a); return sa && sa.indexOf(nq) >= 0; }));
        if (!hit) return;
        [ja, ko, en].forEach(t => { if (t && out.indexOf(t) < 0) out.push(t); });
      });
    }
    return out;
  }

export function searchTermsCached(q){
    if (searchTermsCache.q === q) return searchTermsCache.terms;
    searchTermsCache = { q: q, terms: searchTermsOf(q) };
    return searchTermsCache.terms;
  }

export function hitSearch(hay, terms){
    if (!terms || !terms.length) return true;
    const low = String(hay || '').toLowerCase();
    if (terms.some(t => low.indexOf(t) >= 0)) return true;
    const sq = squeezeQ(low);
    if (terms.some(t => sq.indexOf(t) >= 0)) return true;

    const q0 = String((terms && terms[0]) || '');
    if (/[가-힣]/.test(q0) && /[\u3040-\u30ff]/.test(low)) {
      const ko = squeezeQ(kanaToHangul(sq));
      if (ko && ko !== sq && terms.some(t => ko.indexOf(t) >= 0)) return true;
      const koAlt = squeezeQ(kanaToHangulAlt(sq));
      if (koAlt && terms.some(t => koAlt.indexOf(t) >= 0)) return true;
      const koCoda = squeezeQ(kanaToHangulCoda(sq));
      if (koCoda && terms.some(t => koCoda.indexOf(t) >= 0)) return true;
      const looseHay = hangulLooseCached(ko + '\n' + koAlt + '\n' + koCoda + '\n' + sq);
      if (terms.some(t => { const lt = hangulLooseCached(squeezeQ(t)); return lt && looseHay.indexOf(lt) >= 0; })) return true;
    }
    return false;
  }
