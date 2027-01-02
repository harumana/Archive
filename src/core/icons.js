/**
 * Inline SVG icon strings used across list rows, cards, and sheets.
 * All icons are single-colour line art that inherit `currentColor`.
 */

export const BM_SVG = '<svg class="bm-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.7 3.9h10.6a1.5 1.5 0 0 1 1.5 1.5v15.2L12 16.4 5.2 20.6V5.4a1.5 1.5 0 0 1 1.5-1.5z"/></svg>';

export const CK_SVG = '<svg class="ck-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5.3 12.7 10 17.4 18.7 6.9"/></svg>';

export const ED_SVG = '<svg class="ed-svg solid" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3.9 20.1l1.1-4.3L15.3 5.5a1.9 1.9 0 0 1 2.6 0l.6.6a1.9 1.9 0 0 1 0 2.6L8.2 19z"/></svg>';

const SV = (body, cls) => `<svg class="${cls || 'ui-ic'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

export const YT_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="2.4" y="5.2" width="19.2" height="13.6" rx="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10.4 9.2 15.4 12l-5 2.8z" fill="currentColor" stroke="none"/></svg>';

export const LINK_SVG = SV('<path d="M10.3 13.7a3.9 3.9 0 0 0 5.5 0l2.2-2.2a3.9 3.9 0 0 0-5.5-5.5l-1 1"/><path d="M13.7 10.3a3.9 3.9 0 0 0-5.5 0l-2.2 2.2a3.9 3.9 0 0 0 5.5 5.5l1-1"/>');

/* 보관함 재생목록 · 전 화면 공용 — 모두 같은 굵기의 단색 선 아이콘. */
export const X_SVG = SV('<path d="M6.2 6.2 17.8 17.8M17.8 6.2 6.2 17.8"/>');
export const PLUS_SVG = SV('<path d="M12 5.2v13.6M5.2 12h13.6"/>');
export const CHEV_R_SVG = SV('<path d="M9.5 6.2l5.8 5.8-5.8 5.8"/>');
export const CHEV_L_SVG = SV('<path d="M14.5 6.2 8.7 12l5.8 5.8"/>');
export const CHEV_D_SVG = SV('<path d="M6.2 9.4 12 15.2l5.8-5.8"/>');
export const CHEV_U_SVG = SV('<path d="M6.2 14.6 12 8.8l5.8 5.8"/>');
export const ARROW_L_SVG = SV('<path d="M19 12H5.6"/><path d="M11 5.6 4.6 12 11 18.4"/>');
export const REFRESH_SVG = SV('<path d="M20 12a8 8 0 0 0-13.6-5.7L4 8.6"/><path d="M4 4v4.6h4.6"/><path d="M4 12a8 8 0 0 0 13.6 5.7L20 15.4"/><path d="M20 20v-4.6h-4.6"/>');
export const PENCIL_SVG = SV('<path d="M4 20l1.1-4.2L15.3 5.6a1.9 1.9 0 0 1 2.6 0l.5.5a1.9 1.9 0 0 1 0 2.6L8.2 18.9z"/>');
export const LIST_SVG = SV('<path d="M8.8 7h10.2M8.8 12h10.2M8.8 17h10.2"/><circle cx="4.9" cy="7" r="1" fill="currentColor" stroke="none"/><circle cx="4.9" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.9" cy="17" r="1" fill="currentColor" stroke="none"/>');
export const DRAG_SVG = SV('<path d="M5 8h14M5 12h14M5 16h14"/>');
/* Holodex 멀티뷰(2화면 싱크) — 나란한 두 셀 선 아이콘. */
export const MV_SVG = SV('<rect x="3" y="5" width="7.5" height="14" rx="2"/><rect x="13.5" y="5" width="7.5" height="14" rx="2"/>');
export const QUOTE_SVG = SV('<path d="M8.4 5.6 4.6 9.4l3.8 3.8"/><path d="M5 9.4h8.4a5 5 0 0 1 5 5v3.8"/>');
export const CAL_SVG = SV('<rect x="3.4" y="5" width="17.2" height="15.2" rx="3.2"/><path d="M8 3v3.8M16 3v3.8M3.4 9.8h17.2"/>');
export const FOLDER_SVG = SV('<path d="M3.4 7.4a2 2 0 0 1 2-2h4.2l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2z"/>');
export const CAKE_SVG = SV('<path d="M4.4 20.2h15.2"/><path d="M5.8 20v-5.4a1.9 1.9 0 0 1 1.9-1.9h8.6a1.9 1.9 0 0 1 1.9 1.9V20"/><path d="M8.8 12.6V9.8M12 12.6V9.8M15.2 12.6V9.8"/><path d="M8.8 7.6V6.2M12 7.6V6.2M15.2 7.6V6.2"/>');
export const PARTY_SVG = SV('<path d="M12 3.8l1.5 3.6 3.7 1.5-3.7 1.5L12 14l-1.5-3.6L6.8 8.9l3.7-1.5z"/><path d="M18.4 14.2v3.4M16.7 15.9h3.4"/><path d="M5.8 16.2v2.4M4.6 17.4h2.4"/>');
export const DOTS_SVG = SV('<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>');
export const CLIPBOARD_SVG = SV('<rect x="8.4" y="4.2" width="7.2" height="3.4" rx="1.1"/><path d="M8.4 5.9H6.9A1.9 1.9 0 0 0 5 7.8v10.4a1.9 1.9 0 0 0 1.9 1.9h10.2a1.9 1.9 0 0 0 1.9-1.9V7.8a1.9 1.9 0 0 0-1.9-1.9h-1.5"/>');
export const CHECK_CIRCLE_SVG = SV('<circle cx="12" cy="12" r="8.4"/><path d="M8.4 12.3l2.5 2.5 4.7-5"/>');
export const CHECK_SVG = SV('<path d="M5.5 12.6l4.2 4.2 8.8-9.4"/>');

/* 파비콘을 못 불러왔을 때 링크 타일에 쓸 투명 배경 폴백. */
export const LINK_FAV_FALLBACK = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">' +
  '<g fill="none" stroke="#8b93a3" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M20.4 26.4a4.6 4.6 0 0 0 6.9.4l2.6-2.6a4.6 4.6 0 0 0-6.5-6.5l-1.5 1.5"/>' +
  '<path d="M27.6 21.6a4.6 4.6 0 0 0-6.9-.4l-2.6 2.6a4.6 4.6 0 0 0 6.5 6.5l1.5-1.5"/>' +
  '</g></svg>'
);

export const EXT_SVG = SV('<path d="M14.2 3.8h6v6"/><path d="M20.2 3.8 11 13"/><path d="M18.6 14v5.2a1.4 1.4 0 0 1-1.4 1.4H4.8a1.4 1.4 0 0 1-1.4-1.4V7.4A1.4 1.4 0 0 1 4.8 6h5.2"/>');

export const STAR_SVG = SV('<path d="M12 3.6l2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.9-5.4 2.9 1-6-4.3-4.2 6-.9z"/>', 'ui-ic st-svg');

/* 보관함 정렬 방향 토글 — 위아래 화살표(단색 선). */
export const SORT_SVG = SV('<path d="M8 4.6v14.8"/><path d="M4.9 7.7 8 4.6l3.1 3.1"/><path d="M16 19.4V4.6"/><path d="M12.9 16.3 16 19.4l3.1-3.1"/>');

/* 보관함 멘겐 백업 — 자물쇠(단색 선) · ▶ 재생 알약용 꽉 찬 삼각형 */
export const LOCK_SVG = SV('<rect x="4.8" y="10.6" width="14.4" height="9.6" rx="2.4"/><path d="M8.2 10.6V7.9a3.8 3.8 0 0 1 7.6 0v2.7"/>');
export const REPLAY_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.8 5.2 18.6 12 7.8 18.8z" fill="currentColor"/></svg>';

/* Small section marks for the live sheet (single-colour line art). */
export const GLOBE_SVG = SV('<circle cx="12" cy="12" r="8.4"/><path d="M3.6 12h16.8"/><path d="M12 3.6c2.4 2.4 3.7 5.3 3.7 8.4s-1.3 6-3.7 8.4c-2.4-2.4-3.7-5.3-3.7-8.4S9.6 6 12 3.6z"/>');

export const GEAR_SVG = SV('<circle cx="12" cy="12" r="3.1"/><path d="M19.4 14.4a1.5 1.5 0 0 0 .3 1.6l.1.1a1.8 1.8 0 1 1-2.5 2.5l-.1-.1a1.5 1.5 0 0 0-1.6-.3 1.5 1.5 0 0 0-.9 1.4v.2a1.8 1.8 0 1 1-3.6 0v-.1a1.5 1.5 0 0 0-1-1.4 1.5 1.5 0 0 0-1.6.3l-.1.1a1.8 1.8 0 1 1-2.5-2.5l.1-.1a1.5 1.5 0 0 0 .3-1.6 1.5 1.5 0 0 0-1.4-.9h-.2a1.8 1.8 0 1 1 0-3.6h.1a1.5 1.5 0 0 0 1.4-1 1.5 1.5 0 0 0-.3-1.6l-.1-.1a1.8 1.8 0 1 1 2.5-2.5l.1.1a1.5 1.5 0 0 0 1.6.3h.1a1.5 1.5 0 0 0 .9-1.4v-.2a1.8 1.8 0 1 1 3.6 0v.1a1.5 1.5 0 0 0 .9 1.4 1.5 1.5 0 0 0 1.6-.3l.1-.1a1.8 1.8 0 1 1 2.5 2.5l-.1.1a1.5 1.5 0 0 0-.3 1.6v.1a1.5 1.5 0 0 0 1.4.9h.2a1.8 1.8 0 1 1 0 3.6h-.1a1.5 1.5 0 0 0-1.4.9z"/>');

export const REQ_SVG = SV('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>');

export const SHUF_SVG = SV('<path d="M3.6 6.4h3.1a4 4 0 0 1 3.3 1.8l5.2 8a4 4 0 0 0 3.3 1.8h1.9"/><path d="M17.6 3.8 20.8 6.4l-3.2 2.6"/><path d="M17.6 15.4 20.8 18l-3.2 2.6"/><path d="M3.6 17.6h3.1a4 4 0 0 0 3.3-1.8l.6-.9"/><path d="M13.4 9.1l.5-.8a4 4 0 0 1 3.3-1.8h1.9"/>');

export const PREV_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18.6 5.4 9.4 12l9.2 6.6z" fill="currentColor"/><path d="M6 5v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

export const NEXT_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5.4 5.4 14.6 12l-9.2 6.6z" fill="currentColor"/><path d="M18 5v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

export const PLAY_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.6 4.9 19 12 7.6 19.1z" fill="currentColor"/></svg>';

export const PAUSE_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6.4" y="4.9" width="3.7" height="14.2" rx="1.2" fill="currentColor"/><rect x="13.9" y="4.9" width="3.7" height="14.2" rx="1.2" fill="currentColor"/></svg>';

export const BACK10_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5.2a7.1 7.1 0 1 1-6.7 4.9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 2.3v5.9L7.4 5.2z" fill="currentColor"/><text x="12.4" y="16.4" text-anchor="middle" font-size="7.6" font-weight="800" fill="currentColor" stroke="none">10</text></svg>';

export const FWD10_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g transform="translate(24,0) scale(-1,1)"><path d="M12 5.2a7.1 7.1 0 1 1-6.7 4.9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 2.3v5.9L7.4 5.2z" fill="currentColor"/></g><text x="12.4" y="16.4" text-anchor="middle" font-size="7.6" font-weight="800" fill="currentColor" stroke="none">10</text></svg>';

export const REPEAT_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z" fill="currentColor"/></svg>';

export const SEARCH_SVG = SV('<circle cx="10.8" cy="10.8" r="6.2"/><path d="M15.4 15.4 20.6 20.6"/>');

export const LIKE_SVG = SV('<path d="M12 20.1S4.4 15.7 4.4 10.7a4.3 4.3 0 0 1 7.6-2.9 4.3 4.3 0 0 1 7.6 2.9c0 5-7.6 9.4-7.6 9.4z"/>', 'ui-ic like-svg');

export const LIKE_ON_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20.1S4.4 15.7 4.4 10.7a4.3 4.3 0 0 1 7.6-2.9 4.3 4.3 0 0 1 7.6 2.9c0 5-7.6 9.4-7.6 9.4z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';

export const QUEUE_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M4 7.2h16"/><path d="M4 12h12"/><path d="M4 16.8h8"/></svg>';

export const PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">' +
    '<rect width="320" height="180" fill="#1a1e27"/>' +
    '<path d="M140 66l34 24-34 24z" fill="#3a4150"/></svg>'
  );
