/**
 * Series view (the “리스트” tab): automatic series grouping and its sort controls.
 */

import { $, seriesBox } from '../core/dom.js';
import { CHECK_SVG, CHEV_D_SVG, STAR_SVG } from '../core/icons.js';
import { closeFloating, openFloating } from '../core/floating.js';
import { S } from '../core/store.js';
import { esc } from '../core/utils/format.js';
import { ytVideoIdOf } from '../core/utils/text.js';
import { openDetail } from './detail.js';
import { renderMultiviewBrowse } from './multiview-view.js';
import { renderSetlistBrowse } from './setlist.js';
import { chObj, isShortOrClip, matchItem, shortName } from '../services/channel-model.js';
import { allItems, favSeries, findItemById, isStar, isWatched, pinIcon, toggleFavSeries, toggleStar, toggleWatched } from '../services/library.js';
import { hashtagQuery, hitSearch, searchTermsCached } from '../services/search.js';
import { itemTitle } from '../services/summaries.js';
import { extractSeriesKey, itemHasTag } from '../services/tags.js';
import { requestRender } from '../core/bus.js';
import { store } from '../core/storage.js';
export { MECHA_KO } from '../core/constants.js';

function renderSeries(){
    const pool = allItems().filter(it => {
      if (it.isCustom && it.kind === 'memo') return false;
      if (!matchItem(it)) return false;
      if (isShortOrClip(it)) return false;
      return true;
    });
    const groups = {};
    pool.forEach(it => {
      const sk = extractSeriesKey(it);
      if (!sk) return;
      const gKey = `${it.ch}::${sk}`;
      if (!groups[gKey]) groups[gKey] = {key: gKey, title: sk, ch: it.ch, items: []};
      groups[gKey].items.push(it);
    });
    const latestOf = g => g.items.reduce((m, x) => ((x.date || '') > m ? (x.date || '') : m), '');
    const remainOf = g => g.items.filter(x => !isWatched(x.id)).length;
    const sortBy = S.seriesSort || (S.seriesSort = store.getItem('bg_series_sort') || 'recent');
    const sortDir = S.seriesSortDir || (S.seriesSortDir = store.getItem('bg_series_sort_dir') || (sortBy === 'name' ? 'asc' : 'desc'));
    const dirMul = sortDir === 'asc' ? -1 : 1;
    /* `#태그` 검색 — 그 시리즈 안에 그 태그가 붙은 방송이 하나라도 있으면 보여 준다(`#`만이면 필터 없음). */
    const hq = hashtagQuery(S.query);
    const q = hq === null ? S.query.trim().toLowerCase() : '';
    const favs = new Set(favSeries());
    const list = Object.values(groups).filter(g => g.items.length >= 2).filter(g => {
      if (hq !== null) return !hq || g.items.some(it => itemHasTag(it, hq));
      if (!q) return true;
      const qVid = ytVideoIdOf(S.query.trim());
      if (qVid) return g.items.some(it => it.id === qVid);

      const terms = searchTermsCached(q);
      if (hitSearch(g.title, terms)) return true;
      return g.items.some(it => hitSearch([it.title, it.koTitle, itemTitle(it)].join(' '), terms));
    }).sort((a, b) => {
      const fa = favs.has(a.key) ? 1 : 0, fb = favs.has(b.key) ? 1 : 0;
      if (fa !== fb) return fb - fa;
      if (sortBy === 'count') return ((b.items.length - a.items.length) * dirMul) || latestOf(b).localeCompare(latestOf(a));
      if (sortBy === 'remain') return ((remainOf(b) - remainOf(a)) * dirMul) || latestOf(b).localeCompare(latestOf(a));
      if (sortBy === 'name') return (a.title.localeCompare(b.title, 'ko')) * (sortDir === 'desc' ? -1 : 1);
      return latestOf(b).localeCompare(latestOf(a)) * dirMul;
    });

    if (!list.length) {
      const shownQ = hq !== null ? (hq ? `#${hq}` : '') : S.query.trim();
      seriesBox.innerHTML = shownQ
        ? `<div class="empty-state">“${esc(shownQ.slice(0, 20))}”에 맞는 시리즈가 없어요.</div>`
        : '<div class="empty-state">묶을 수 있는 2화 이상 시리즈가 없어요.</div>';
      return;
    }
    seriesBox.innerHTML = list.map(g => {
      const ch = chObj({ch: g.ch});
      const eps = g.items.slice().sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
      const doneCnt = eps.filter(x => isWatched(x.id)).length;
      const starCnt = eps.filter(x => isStar(x.id)).length;
      const pct = Math.round(doneCnt / eps.length * 100);
      const isOpen = !!S.expandedSeries[g.key];
      let html = `<div class="sr-card">`;
      html += `<div class="sr-head" data-skey="${esc(g.key)}">`;
      html += `<button type="button" class="sr-pin${favs.has(g.key) ? ' on' : ''}" data-sfav="${esc(g.key)}" aria-label="시리즈 고정" aria-pressed="${favs.has(g.key) ? 'true' : 'false'}">${pinIcon(favs.has(g.key))}</button>`;
      html += `<span class="sr-title">${esc(shortName(ch))} · ${esc(g.title)}</span>`;
      if (starCnt > 0) html += `<span class="sr-star-cnt">${STAR_SVG}<span>${starCnt}</span></span>`;
      html += `<span class="sr-meta tabular">${doneCnt}/${eps.length}화 <i class="sr-chev${isOpen ? ' up' : ''}" aria-hidden="true">${CHEV_D_SVG}</i></span>`;
      html += `</div>`;
      html += `<div class="sr-bar"><div class="sr-fill" style="width:${pct}%"></div></div>`;
      if (isOpen) {
        html += `<div class="sr-eps">` + eps.map(ep => {
          const w = isWatched(ep.id);
          const st = isStar(ep.id);
          return `<div class="sr-ep${w ? ' done' : ''}" data-vid="${esc(ep.id)}">` +
            `<button type="button" class="sr-ep-star${st ? ' on' : ''}" data-srstar="${esc(ep.id)}" aria-label="즐겨찾기 토글" aria-pressed="${st ? 'true' : 'false'}">${STAR_SVG}</button>` +
            `<span class="sr-ep-t">${esc(itemTitle(ep))}</span>` +
            `<span class="sr-ep-d tabular">${esc((ep.date || '').replace(/-/g, '').slice(2))}</span>` +
            `<button type="button" class="sr-ep-chk${w ? ' on' : ''}" data-srchk="${esc(ep.id)}" aria-label="시청 완료 토글" aria-pressed="${w ? 'true' : 'false'}">${CHECK_SVG}</button>` +
            `</div>`;
        }).join('') + `</div>`;
      }
      html += `</div>`;
      return html;
    }).join('');

    const sortLabels = {recent: '최신순', count: '편수 많은 순', remain: '미시청 남은 순', name: '가나다순'};
    const sortAr = () => `<i class="sort-ar${sortDir === 'asc' ? ' up' : ''}" aria-hidden="true">${CHEV_D_SVG}</i>`;
    const sBtn = $('seriesSortBtn'), sMenu = $('seriesSortMenu');
    if (sBtn && sMenu) {
      sBtn.innerHTML = `${sortLabels[sortBy] || '최신순'}${sortAr()}`;
      /* 멀티뷰 보기(renderMultiviewBrowse)가 같은 메뉴를 다시 채우므로 시리즈 선택지도 매번 새로 그린다 */
      sMenu.innerHTML = ['recent', 'count', 'remain', 'name'].map(k =>
        `<button type="button" class="sr-sort-opt${k === sortBy ? ' on' : ''}" data-ssort="${k}">${sortLabels[k]}${k === sortBy ? sortAr() : ''}</button>`).join('');
      sMenu.querySelectorAll('[data-ssort]').forEach(opt => {
        const k = opt.dataset.ssort;
        opt.onclick = e => {
          e.stopPropagation();
          if (k === sortBy) {
            S.seriesSortDir = sortDir === 'asc' ? 'desc' : 'asc';
          } else {
            S.seriesSort = k;
            S.seriesSortDir = k === 'name' ? 'asc' : 'desc';
          }
          try {
            store.setItem('bg_series_sort', S.seriesSort);
            store.setItem('bg_series_sort_dir', S.seriesSortDir);
          } catch (err) {}
          sMenu.hidden = true;
          closeFloating(sMenu);
          sBtn.setAttribute('aria-expanded', 'false');
          renderSeries();
        };
      });
      sBtn.onclick = e => {
        e.stopPropagation();
        const next = sMenu.hidden;
        sMenu.hidden = !next;
        sBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
        if (next) openFloating(sBtn, sMenu, { align: 'end', offset: 6 });
        else closeFloating(sMenu);
      };
      if (!sMenu.dataset.boundDoc) {
        sMenu.dataset.boundDoc = '1';
        document.addEventListener('click', () => {
          if (!sMenu.hidden) { sMenu.hidden = true; sBtn.setAttribute('aria-expanded', 'false'); closeFloating(sMenu); }
        });
      }
    }
    seriesBox.querySelectorAll('[data-sfav]').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        toggleFavSeries(el.dataset.sfav);
        renderSeries();
      });
    });
    seriesBox.querySelectorAll('[data-skey]').forEach(el => {
      el.addEventListener('click', () => {
        const k = el.dataset.skey;
        S.expandedSeries[k] = !S.expandedSeries[k];
        renderSeries();
      });
    });
    seriesBox.querySelectorAll('[data-srstar]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        toggleStar(btn.dataset.srstar);
        requestRender();
      });
    });
    seriesBox.querySelectorAll('[data-srchk]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        toggleWatched(btn.dataset.srchk);
        requestRender();
      });
    });
    seriesBox.querySelectorAll('[data-vid]').forEach(el => {
      el.addEventListener('click', () => {
        const it = findItemById(el.dataset.vid);
        if (it) openDetail(it);
      });
    });
  }

export const MECHA_CH = {
    '緋八マナ': 'mana',
    '星導ショウ': 'oriens', '伊波ライ': 'oriens', '佐伯イッテツ': 'oriens', '赤城ウェン': 'oriens',
    '宇佐美リト': 'oriens', '叢雲カゲツ': 'oriens', '小柳ロウ': 'oriens',

    '甲斐田晴': 'haru',
    '神永タイガ': 'rhyzygy', '山田龍一郎': 'rhyzygy',
    'Sonny Brisko': 'sunny',
    '風楽奏斗': 'kanato', 'セラフ・ダズルガーデン': 'seraph',
    '渡会雲雀': 'voltaction', '四季凪アキラ': 'voltaction',
    '不破湊': 'rofmao', '加賀美ハヤト': 'rofmao', '剣持刀也': 'rofmao',
    '弦月藤士郎': 'vdlz', '長尾景': 'vdlz',
    '北見遊征': 'skm', '魁星': 'skm', '榊ネス': 'skm',
    '七瀬すず菜': 'speciale', '早乙女ベリー': 'speciale', '雲母たまこ': 'speciale',
    '酒寄颯馬': 'speciale', '渚トラウト': 'speciale',
    '城瀬いすみ': 'isumi', '皇れお': 'reo', '篠宮ゆの': 'yuno', '花籠つばさ': 'splare',
    'すぷれあ': 'splare',
    'リュール・ファクトゥール': 'facs', 'ロビュスト・ファクトゥール': 'facs',
    '叶': 'kanae', '葛葉': 'chronoir'
  };

export const MECHA_KO_FULL = {
    '緋八マナ': '히바치 마나', '星導ショウ': '호시루베 쇼', '伊波ライ': '이나미 라이',
    '佐伯イッテツ': '사이키 잇테츠', '赤城ウェン': '아카기 웬', '宇佐美リト': '우사미 리토',
    '叢雲カゲツ': '무라쿠모 카게츠', '小柳ロウ': '코야나기 로우', '甲斐田晴': '카이다 하루',
    '神永タイガ': '카미나가 타이가', '山田龍一郎': '야마다 류이치로', 'Sonny Brisko': '써니 브리스코',
    '風楽奏斗': '후우라 카나토', 'セラフ・ダズルガーデン': '세라프 다즐가든', '渡会雲雀': '와타라이 히바리',
    '四季凪アキラ': '시키나기 아키라', '不破湊': '후와 미나토', '加賀美ハヤト': '카가미 하야토',
    '剣持刀也': '켄모치 토우야', '弦月藤士郎': '겐즈키 토지로', '長尾景': '나가오 케이',
    '北見遊征': '키타미 유세이', '魁星': '카이세이', '榊ネス': '사카키 네스',
    '七瀬すず菜': '나나세 스즈나', '早乙女ベリー': '사오토메 베리', '雲母たまこ': '키라라 타마코',
    '酒寄颯馬': '사카요리 소마', '渚トラウト': '나기사 트라우트', '城瀬いすみ': '시로세 이스미',
    '皇れお': '스메라기 레오', '篠宮ゆの': '시노미야 유노', '花籠つばさ': '하나카고 츠바사',
    'すぷれあ': '스프레아', '叶': '카나에', '葛葉': '쿠즈하'
  };

export function seriesView(){
    if (S.seriesView) return S.seriesView;
    let v = 'series';
    try { v = store.getItem('bg_series_view') === 'multiview' ? 'multiview' : 'series'; } catch (e) {}
    S.seriesView = v;
    return v;
  }

/* 리스트 탭(시리즈 | 멀티뷰)과 곡 탭 — 곡은 탭을 하나 따로 쓰므로 여기서는 세그먼트 없이 곡 화면만 그린다. */
export function renderSeriesPage(){
    if (S.tab === 'songs') { renderSetlistBrowse(); return; }
    const view = seriesView();
    const seg = $('seriesViewSeg');
    if (seg) {
      seg.querySelectorAll('[data-sview]').forEach(b => {
        const on = b.dataset.sview === view;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (!seg.dataset.bound) {
        seg.dataset.bound = '1';
        seg.querySelectorAll('[data-sview]').forEach(b => {
          b.onclick = () => {
            S.seriesView = b.dataset.sview === 'multiview' ? 'multiview' : 'series';
            try { store.setItem('bg_series_view', S.seriesView); } catch (e) {}
            requestRender();
          };
        });
      }
    }
    if (view === 'multiview') renderMultiviewBrowse();
    else renderSeries();
  }
