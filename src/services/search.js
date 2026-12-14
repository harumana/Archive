/** services/search */

import { hangulLooseCached, kanaToHangul, kanaToHangulAlt, kanaToHangulCoda } from '../core/utils/text.js';
import { LIVER_DICT } from './liver-dict.js';

const SEARCH_SYN_GROUPS = [
    ['아사카츠', '니치아사', '아침방송', '아침잡담', '아침 활동', '朝活', '朝カツ', '朝雑談', '朝配信', '朝枠', 'ニチアサ'],
    ['잡담', '자츠단', '雑談', 'ざつだん', 'おしゃべり', 'お喋り'],
    ['노래방', '노래방송', '우타와쿠', '歌枠', 'うた枠', '歌配信', '탄키가타리', '弾き語り', '커버', 'カバー', '우타테미타', '우타미타', '歌ってみた'],
    ['멘겐', '멤버십', '멤버한정', '멤버 한정', 'メン限', 'メンバー限定', 'メンバーシップ'],
    ['공개', '첫공개', '피로연', '오히로메', 'お披露目', '신 의상', '신의상', '新衣装'],
    ['동시시청', '同時視聴'],
    ['토츠마치', '역토츠', '凸待ち', '逆凸'],
    ['마인크래프트', '마크', '마이크라', 'マイクラ', 'minecraft'],
    ['니지멘마', '멘마', '맨마', 'にじメンマ', 'メンマ']
  ];

const SEARCH_SYN_EXTRA = [
    [['마인크래프트', '마크', '마이크라', 'マイクラ', 'minecraft'], ['니지멘마', '멘마', '맨마', 'にじメンマ', 'メンマ']]
  ];

const squeezeQ = s => String(s || '').toLowerCase().replace(/\s+/g, '');

let SEARCH_SYN_NORM = SEARCH_SYN_GROUPS.map(g => g.map(squeezeQ));

let SEARCH_SYN_EXTRA_NORM = SEARCH_SYN_EXTRA.map(([k, v]) => [k.map(squeezeQ), v.map(squeezeQ)]);

let searchTermsCache = { q: null, terms: [] };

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
