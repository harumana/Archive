/* 아카이브 — 최애 방송 편성표 웹앱
   데이터는 data/channels/{id}.json 로 쪼개져 있고, 지금 보는 스코프(최애 + 유닛)만 받아서 그린다. */
(function () {
  'use strict';

  /* ── 상수 ───────────────────────────────────────────── */
  // 화면에 보이는 앱 버전 — sw.js 의 VERSION(캐시 이름)과 같이 올린다
  const APP_VERSION = 'v2.2.24';
  // 드라이브 백업에 실어 보내는 숫자 버전 — 더 새 앱이 쓴 백업을 옛 앱이 덮어쓰지 않게 비교한다
  const APP_VER = appVerNumOf(APP_VERSION);
  const KIND_LABEL = {mengen:'멘겐', concert:'콘서트', goods:'굿즈/보이스', event:'이벤트', memo:'스크랩', etc:'일정'};
  const KIND_COLOR = {mengen:'#f59e0b', concert:'#ec4899', goods:'#8b5cf6', event:'#10b981', memo:'#9aa3b2', etc:'#64C8F0'};
  const CAT_LABEL = {song:'노래', talk:'잡담', game:'게임', collab:'콜라보', mengen:'멘겐'};

  const PERSONAL_IDS = ['mana', 'haru', 'taiga', 'sunny', 'kanae', 'kanato', 'seraph', 'facs'];
  // 나만의 채널을 불러오는 Cloudflare Worker 프록시 (무료)
  const PROXY_BASE = 'https://archive-yt-proxy.hrmnt8687.workers.dev';
  // 기본 카탈로그 프리셋 — 기본 접속은 빈 화면, ?preset=jjoo / ?preset=ogu 또는 드라이브 백업으로만 복원
  const PRESET_KEY = 'bg_preset';
  const PRESET_JJOO = 'jjoo';
  const PRESET_OGU = 'ogu';
  const JJOO_CHANNEL_IDS = ['mana', 'haru', 'taiga', 'sunny', 'kanae', 'kanato', 'seraph', 'facs', 'voltaction', 'chronoir', 'rofmao', 'oriens', 'rhyzygy', 'vdlz', 'speciale', 'skm', 'splare', 'seitokai', 'collab'];
  const OGU_CHANNEL_IDS = ['isumi', 'ryuichiro', 'taiga', 'reo', 'yuno', 'facs', 'kuzuha', 'rhyzygy', 'splare', 'chronoir'];
  const OGU_PERSONAL_IDS = ['isumi', 'ryuichiro', 'taiga', 'reo', 'yuno', 'facs', 'kuzuha'];
  const OGU_DEFAULT_FAV = ['isumi', 'ryuichiro', 'taiga', 'reo', 'yuno', 'facs', 'kuzuha', 'rhyzygy', 'splare', 'chronoir'];
  // 기본 화면·프리셋 노출은 PERSONAL_IDS(지은 님 라이버)만 — 게스트 데이터 로드·매칭 대상은 카탈로그 전체
  const CATALOG_LIVER_IDS = new Set(PERSONAL_IDS.concat(OGU_PERSONAL_IDS));
  const DEFAULT_FAV = ['mana', 'haru', 'taiga', 'sunny', 'kanae'];
  const UNIT_MEMBERS = {
    mana: ['mana', 'oriens'], haru: ['haru', 'rofmao', 'vdlz'], taiga: ['taiga', 'rhyzygy'],
    kanae: ['kanae', 'chronoir', 'seitokai'], kanato: ['kanato', 'voltaction'], seraph: ['seraph', 'voltaction'],
    sunny: ['sunny'], facs: ['facs'],
    isumi: ['isumi', 'splare'], reo: ['reo', 'splare'], yuno: ['yuno', 'splare'],
    ryuichiro: ['ryuichiro', 'rhyzygy'], kuzuha: ['kuzuha', 'chronoir']
  };
  const ANNIS = [
    {ch:'mana', md:'06-29', label:'히바치 마나 생일', icon:'🎂'},
    {ch:'mana', md:'03-30', year:2023, label:'히바치 마나 데뷔', icon:'🎉', isDebut:true},
    {ch:'haru', md:'10-25', label:'카이다 하루 생일', icon:'🎂'},
    {ch:'haru', md:'04-02', year:2020, label:'카이다 하루 데뷔', icon:'🎉', isDebut:true},
    {ch:'taiga', md:'11-22', label:'카미나가 타이가 생일', icon:'🎂'},
    {ch:'taiga', md:'08-27', year:2026, label:'카미나가 타이가 데뷔', icon:'🎉', isDebut:true},
    {ch:'sunny', md:'04-06', label:'써니 브리스코 생일', icon:'🎂'},
    {ch:'sunny', md:'02-22', year:2022, label:'써니 브리스코 데뷔', icon:'🎉', isDebut:true},
    {ch:'kanae', md:'07-07', label:'카나에 생일', icon:'🎂'},
    {ch:'kanae', md:'05-02', year:2018, label:'카나에 데뷔', icon:'🎉', isDebut:true},
    {ch:'kanato', md:'03-25', label:'후우라 카나토 생일', icon:'🎂'},
    {ch:'kanato', md:'07-13', year:2022, label:'후우라 카나토 데뷔', icon:'🎉', isDebut:true},
    {ch:'seraph', md:'05-12', label:'세라프 다즐가든 생일', icon:'🎂'},
    {ch:'seraph', md:'07-13', year:2022, label:'세라프 다즐가든 데뷔', icon:'🎉', isDebut:true},
    {ch:'facs', md:'11-27', year:2026, label:'FAC2RS 데뷔', icon:'🎉', isDebut:true}
  ];
  const SHORT_NAMES = {
    mana:'緋八マナ', haru:'甲斐田晴', taiga:'神永タイガ', sunny:'Sonny Brisko',
    kanae:'叶', kanato:'風楽奏斗', seraph:'セラフ・ダズルガーデン', facs:'FAC2RS',
    isumi:'城瀬いすみ', ryuichiro:'山田龍一郎', reo:'皇れお', yuno:'篠宮ゆの', kuzuha:'葛葉',
    voltaction:'VOLTACTION', chronoir:'ChroNoiR', rofmao:'ROF-MAO',
    oriens:'Oriens', rhyzygy:'RhyZyGy', vdlz:'VΔLZ',
    speciale:'Speciale', skm:'3SKM', splare:'すぷれあ', collab:'콜라보'
  };
  const TAB_NAMES = {
    mana:'마나', haru:'하루', taiga:'타이가', sunny:'써니',
    kanae:'카나에', kanato:'카나토', seraph:'세라프', facs:'FAC2RS',
    isumi:'이스미', ryuichiro:'류이치로', reo:'레오', yuno:'유노', kuzuha:'쿠즈하'
  };

  const pad2 = n => String(n).padStart(2, '0');
  function todayStr(){
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  const TODAY = todayStr();

  /* 보관함(볼 예정) 아이콘 — 예전 '保' 글자 대신 쓰는 단색 북마크 */
  const BM_SVG = '<svg class="bm-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.7 3.9h10.6a1.5 1.5 0 0 1 1.5 1.5v15.2L12 16.4 5.2 20.6V5.4a1.5 1.5 0 0 1 1.5-1.5z"/></svg>';
  const CK_SVG = '<svg class="ck-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5.3 12.7 10 17.4 18.7 6.9"/></svg>';
  const ED_SVG = '<svg class="ed-svg solid" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3.9 20.1l1.1-4.3L15.3 5.5a1.9 1.9 0 0 1 2.6 0l.6.6a1.9 1.9 0 0 1 0 2.6L8.2 19z"/></svg>';

  /* 상세 시트 아이콘 — 전부 단색 라인 SVG(currentColor). 이모지·글자 아이콘은 쓰지 않는다 */
  const SV = (body, cls) => `<svg class="${cls || 'ui-ic'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
  const YT_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="2.4" y="5.2" width="19.2" height="13.6" rx="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10.4 9.2 15.4 12l-5 2.8z" fill="currentColor" stroke="none"/></svg>';
  const LINK_SVG = SV('<path d="M10.3 13.7a3.9 3.9 0 0 0 5.5 0l2.2-2.2a3.9 3.9 0 0 0-5.5-5.5l-1 1"/><path d="M13.7 10.3a3.9 3.9 0 0 0-5.5 0l-2.2 2.2a3.9 3.9 0 0 0 5.5 5.5l1-1"/>');
  const EXT_SVG = SV('<path d="M14.2 3.8h6v6"/><path d="M20.2 3.8 11 13"/><path d="M18.6 14v5.2a1.4 1.4 0 0 1-1.4 1.4H4.8a1.4 1.4 0 0 1-1.4-1.4V7.4A1.4 1.4 0 0 1 4.8 6h5.2"/>');
  const STAR_SVG = SV('<path d="M12 3.6l2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.9-5.4 2.9 1-6-4.3-4.2 6-.9z"/>', 'ui-ic st-svg');
  const REQ_SVG = SV('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>');
  const SHUF_SVG = SV('<path d="M3.6 6.4h3.1a4 4 0 0 1 3.3 1.8l5.2 8a4 4 0 0 0 3.3 1.8h1.9"/><path d="M17.6 3.8 20.8 6.4l-3.2 2.6"/><path d="M17.6 15.4 20.8 18l-3.2 2.6"/><path d="M3.6 17.6h3.1a4 4 0 0 0 3.3-1.8l.6-.9"/><path d="M13.4 9.1l.5-.8a4 4 0 0 1 3.3-1.8h1.9"/>');
  const PREV_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18.6 5.4 9.4 12l9.2 6.6z" fill="currentColor"/><path d="M6 5v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const NEXT_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5.4 5.4 14.6 12l-9.2 6.6z" fill="currentColor"/><path d="M18 5v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const PLAY_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.6 4.9 19 12 7.6 19.1z" fill="currentColor"/></svg>';
  const PAUSE_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6.4" y="4.9" width="3.7" height="14.2" rx="1.2" fill="currentColor"/><rect x="13.9" y="4.9" width="3.7" height="14.2" rx="1.2" fill="currentColor"/></svg>';
  const BACK10_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5.2a7.1 7.1 0 1 1-6.7 4.9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 2.3v5.9L7.4 5.2z" fill="currentColor"/><text x="12.4" y="16.4" text-anchor="middle" font-size="7.6" font-weight="800" fill="currentColor" stroke="none">10</text></svg>';
  const FWD10_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g transform="translate(24,0) scale(-1,1)"><path d="M12 5.2a7.1 7.1 0 1 1-6.7 4.9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 2.3v5.9L7.4 5.2z" fill="currentColor"/></g><text x="12.4" y="16.4" text-anchor="middle" font-size="7.6" font-weight="800" fill="currentColor" stroke="none">10</text></svg>';
  const REPEAT_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z" fill="currentColor"/></svg>';
  const SEARCH_SVG = SV('<circle cx="10.8" cy="10.8" r="6.2"/><path d="M15.4 15.4 20.6 20.6"/>');
  /* 저장한 곡(♡) 토글 · 대기열(≡) 아이콘 — 전부 단색 선 SVG */
  const LIKE_SVG = SV('<path d="M12 20.1S4.4 15.7 4.4 10.7a4.3 4.3 0 0 1 7.6-2.9 4.3 4.3 0 0 1 7.6 2.9c0 5-7.6 9.4-7.6 9.4z"/>');
  const LIKE_ON_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20.1S4.4 15.7 4.4 10.7a4.3 4.3 0 0 1 7.6-2.9 4.3 4.3 0 0 1 7.6 2.9c0 5-7.6 9.4-7.6 9.4z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  const QUEUE_SVG = '<svg class="ui-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M4 7.2h16"/><path d="M4 12h12"/><path d="M4 16.8h8"/></svg>';

  const PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">' +
    '<rect width="320" height="180" fill="#1a1e27"/>' +
    '<path d="M140 66l34 24-34 24z" fill="#3a4150"/></svg>'
  );

  /* ── 상태 ───────────────────────────────────────────── */
  const S = {
    channels: [], chMap: {}, manifest: null,
    items: new Map(), loadedCh: new Set(), loadedGuest: new Set(), inflight: {},
    fav: DEFAULT_FAV.slice(),
    curCh: 'mana', curMonth: TODAY.slice(0, 7),
    curFilter: 'all', curCat: 'all', curHash: '', query: '',
    fTodo: false, fStar: false,
    showShorts: localStorage.getItem('bg_show_shorts') !== '0',
    doneOnly: localStorage.getItem('bg_done_only') === '1',
    selectedDay: '', grassMode: localStorage.getItem('bg_grass_mode') || 'all',
    expandedSeries: {}, tab: 'cal', zoom: 'month',
    /* 보관함 — '볼 예정 | 즐겨찾기' 세그먼트, 방송 목록 불러오는 중 표시 */
    inboxSeg: localStorage.getItem('bg_inbox_seg') || 'later',
    inboxLoading: false, inboxTried: false,
    /* 가계부 — 화면 설정(기기별). 기록 자체는 loadLedger() 가 따로 읽는다 */
    ledger: {
      view: 'chart', period: 'all', cur: 'JPY', net: false, byUnit: false, noShip: false,
      filterOpen: false, cats: [], places: [], openBucket: null,   /* null=닫힘, ''=기타 행 */
      calMonth: TODAY.slice(0, 7), day: '', lgZoom: 'month'
    }
  };

  /* ── DOM ────────────────────────────────────────────── */
  const $ = id => document.getElementById(id);
  const chipsEl = $('chips'), calGridEl = $('calGrid'), epListEl = $('epList');
  const monthLabelEl = $('monthLabel'), listTitleEl = $('listTitle'), listCountEl = $('listCount');
  const syncTimeEl = $('syncTime'), sheetBack = $('sheetBack'), sheetBody = $('sheetBody');
  const sheetEl = $('sheet'), editBack = $('editBack'), editBody = $('editBody'), editSheetEl = $('editSheet');
  const pickBack = $('pickBack'), pickBody = $('pickBody'), pickSheetEl = $('pickSheet');
  const grassBox = $('grassBox'), seriesBox = $('seriesBox');
  const anniStripEl = $('anniStrip'), loadBar = $('loadBar');
  const calColEl = $('calCol'), sideColEl = $('sideCol');
  const inboxPageEl = $('inboxPage'), settingsPageEl = $('settingsPage'), ledgerPageEl = $('ledgerPage');

  function setLoading(on){ loadBar.classList.toggle('on', !!on); }

  let toastTimer = null;
  function toast(msg, act){
    const el = $('toast');
    /* 가계부·플로팅 ＋가 떠 있는 화면은 토스트를 그 위로 올린다 */
    el.classList.toggle('lift', S.tab === 'ledger' || document.body.classList.contains('fab-on'));
    if (act && act.label) {
      el.innerHTML = `<span>${esc(msg)}</span><button type="button" class="toast-act" id="toastAct">${esc(act.label)}</button>`;
      const b = $('toastAct');
      if (b) b.onclick = () => { el.classList.remove('show'); clearTimeout(toastTimer); act.onClick(); };
    } else {
      el.textContent = msg;
    }
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), act && act.label ? 3200 : 1600);
  }

  /* ── 데이터 로딩 ─────────────────────────────────────── */
  async function fetchJSON(url){
    const res = await fetch(url, {cache: 'no-cache'});
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return res.json();
  }

  function registerItems(items){
    (items || []).forEach(it => {
      if (!it || !it.id) return;
      const prev = S.items.get(it.id);
      if (!prev) { S.items.set(it.id, it); return; }
      // 이미 있는 항목이 더 많은 정보를 담고 있으면 유지, 아니면 갱신
      if (!prev.summary && it.summary) S.items.set(it.id, it);
    });
  }

  function loadChannel(cid){
    if (!S.chMap[cid] || S.loadedCh.has(cid)) return Promise.resolve();
    if (S.inflight['c:' + cid]) return S.inflight['c:' + cid];
    const chMeta = S.chMap[cid];
    if (chMeta && chMeta.custom) {
      const cache = customCache(chMeta.channelId);
      if (cache) registerItems(cache.items);
      S.loadedCh.add(cid);
      return Promise.resolve();
    }
    const live = liveCache(cid);
    if (live) registerLiveItems(live.items);
    const p = fetchJSON(`data/channels/${encodeURIComponent(cid)}.json`)
      .then(doc => { registerItems(doc.items); S.loadedCh.add(cid); })
      .catch(err => { console.warn('channel load fail', cid, err); })
      .finally(() => { delete S.inflight['c:' + cid]; });
    S.inflight['c:' + cid] = p;
    return p;
  }

  function loadGuest(pid){
    if (!CATALOG_LIVER_IDS.has(pid) || S.loadedGuest.has(pid)) return Promise.resolve();
    if (!builtinEnabled()) { S.loadedGuest.add(pid); return Promise.resolve(); }
    if (S.inflight['g:' + pid]) return S.inflight['g:' + pid];
    const p = fetchJSON(`data/guests/${encodeURIComponent(pid)}.json`)
      .then(doc => { registerItems(doc.items); S.loadedGuest.add(pid); })
      .catch(() => { S.loadedGuest.add(pid); })
      .finally(() => { delete S.inflight['g:' + pid]; });
    S.inflight['g:' + pid] = p;
    return p;
  }

  /* ── 기본 카탈로그 프리셋 ───────────────────────────────── */
  function activePreset(){
    const v = localStorage.getItem(PRESET_KEY);
    return (v === PRESET_JJOO || v === PRESET_OGU) ? v : '';
  }
  function presetChannelIds(){
    const p = activePreset();
    if (p === PRESET_OGU) return OGU_CHANNEL_IDS;
    if (p === PRESET_JJOO) return JJOO_CHANNEL_IDS;
    return [];
  }
  function presetPersonalIds(){
    const p = activePreset();
    if (p === PRESET_OGU) return OGU_PERSONAL_IDS;
    if (p === PRESET_JJOO) return PERSONAL_IDS;
    return [];
  }
  function presetDefaultFav(){
    const p = activePreset();
    if (p === PRESET_OGU) return OGU_DEFAULT_FAV;
    if (p === PRESET_JJOO) return DEFAULT_FAV;
    return [];
  }
  function builtinEnabled(){ return !!activePreset(); }
  /* 즨(@ogu) 님 프리셋으로 열렸나 — 공용 시트 구독 현황의 who를 가른다 */
  function isOguUser(){ return activePreset() === PRESET_OGU; }
  function enableBuiltin(silent, name){
    const target = (name === PRESET_OGU || name === PRESET_JJOO) ? name : (activePreset() || PRESET_JJOO);
    localStorage.setItem(PRESET_KEY, target);
    if (!silent) toast(target === PRESET_OGU ? '전용 채널 프리셋을 불러왔어요' : '기본 채널(니지산지 8명)을 불러왔어요');
  }
  function disableBuiltin(){
    localStorage.setItem(PRESET_KEY, 'none');  // 다음 방문에도 꺼진 채로 (재이전 방지)
    const pids = new Set(JJOO_CHANNEL_IDS.concat(OGU_CHANNEL_IDS));
    S.channels = S.channels.filter(c => !pids.has(c.id));
    pids.forEach(id => { delete S.chMap[id]; S.loadedCh.delete(id); });
    S.fav = S.fav.filter(id => !pids.has(id));
    if (S.curCh !== 'all' && pids.has(S.curCh)) S.curCh = S.fav[0] || 'all';
    saveFav();
  }

  /* ── 나만의 채널 (친구 채널 · 이 브라우저에만) ───────────
     추가한 채널과 방송 목록은 localStorage 에만 저장한다.
     저장소·깃허브에는 어떤 채널 데이터도 올라가지 않는다. */
  function customChannels(){
    try {
      const arr = JSON.parse(localStorage.getItem('bg_custom_ch') || '[]');
      const list = Array.isArray(arr) ? arr.filter(c => c && c.id && c.channelId) : [];
      let changed = false;
      const migKey = 'bg_mig_kuzuha_v40';
      const needFix = !localStorage.getItem(migKey);
      list.forEach(c => {
        if (needFix && /kuzuha|葛葉|쿠즈하/i.test((c.name || '') + ' ' + (c.alias || '') + ' ' + (c.handle || ''))) {
          c.isUnit = false;
          c.members = [];
          c.group = '';
          changed = true;
          try {
            const ov = JSON.parse(localStorage.getItem('bg_ch_ovr') || '{}');
            if (ov && ov[c.id]) { delete ov[c.id].isUnit; delete ov[c.id].members; delete ov[c.id].group; localStorage.setItem('bg_ch_ovr', JSON.stringify(ov)); }
          } catch (_) {}
        }
        if (!c.isUnit && Array.isArray(c.members) && c.members.length) {
          c.members = [];
          changed = true;
        }
      });
      if (needFix) localStorage.setItem(migKey, '1');
      if (changed) localStorage.setItem('bg_custom_ch', JSON.stringify(list));
      return list;
    } catch (e) { return []; }
  }
  function saveCustomChannels(arr){
    localStorage.setItem('bg_custom_ch', JSON.stringify(arr));
    scheduleSync(true);
    scheduleSubsSync();
  }
  /* 내가 추가한 채널을 지운다 — 채널 목록·영상 캐시·최애에서 같이 빠진다 */
  function deleteCustomChannel(id){
    const c = customChannels().find(x => x.id === id);
    if (!c) return false;
    saveCustomChannels(customChannels().filter(x => x.id !== id));
    try { localStorage.removeItem('ytch_' + c.channelId); } catch (e) {}
    S.channels = S.channels.filter(x => x.id !== id);
    delete S.chMap[id];
    dropChannelItems(id);
    S.fav = S.fav.filter(x => x !== id);
    if (!S.fav.length) S.fav = ['mana'];
    saveFav();
    if (S.curCh === id) {
      S.curCh = S.fav[0];
      sessionStorage.setItem('bg_ch', S.curCh);
    }
    return true;
  }
  const customIds = () => customChannels().map(c => c.id);
  const isPersonal = id => presetPersonalIds().includes(id) || customIds().includes(id);

  /* ── 직접 추가한 영상 (유튜브 링크 하나) ──────────────────
     채널을 통째로 추가하지 않고도, 링크 하나를 고른 라이버·유닛 달력에 얹는다.
     localStorage 'bg_custom_vid' + 드라이브 백업 최상위 'customVideos'.
     한 줄 모양:
       { id, title, date:'YYYY-MM-DD', time:'HH:MM', channelId, targetChannels:[…],
         thumb, url, duration?, short?, addedAt, updatedAt, deletedAt? }
     id 는 유튜브 영상 ID — 시청 체크·태그·메모·요약이 방송 데이터와 같은 키를 쓴다.
     지운 기록은 deletedAt 만 찍어 두고 화면에서 감춘다(다른 기기에서 되살아나지 않게). */
  const CUSTOM_VID_KEY = 'bg_custom_vid';
  const VID_ID_RE = /^[A-Za-z0-9_-]{6,32}$/;
  const VID_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const VID_TIME_RE = /^\d{2}:\d{2}$/;
  let customVideos = [];

  function normCustomVideo(v){
    if (!v || typeof v !== 'object') return null;
    const id = String(v.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
    if (!VID_ID_RE.test(id)) return null;
    let targets = Array.isArray(v.targetChannels) ? v.targetChannels
      : (typeof v.targetChannels === 'string' ? v.targetChannels.split(',') : []);
    targets = targets.map(x => String(x == null ? '' : x).trim()).filter((x, i, a) => !!x && a.indexOf(x) === i);
    if (!targets.length && v.channelId) targets = [String(v.channelId)];
    /* 모르는 필드(새 버전이 붙인 값)는 버리지 않고 그대로 들고 다닌다 */
    return Object.assign({}, v, {
      id,
      title: String(v.title == null ? '' : v.title).trim().slice(0, 240),
      date: VID_DATE_RE.test(String(v.date || '')) ? String(v.date) : '',
      time: VID_TIME_RE.test(String(v.time || '')) ? String(v.time) : '',
      channelId: targets[0] || '',
      targetChannels: targets,
      thumb: String(v.thumb == null ? '' : v.thumb),
      url: String(v.url == null ? '' : v.url),
      duration: String(v.duration == null ? '' : v.duration),
      short: v.short === true,
      addedAt: String(v.addedAt || v.updatedAt || ''),
      updatedAt: String(v.updatedAt || v.addedAt || ''),
      deletedAt: String(v.deletedAt || '')
    });
  }
  function loadCustomVideos(){
    let o = null;
    try { o = JSON.parse(localStorage.getItem(CUSTOM_VID_KEY) || 'null'); } catch (e) { o = null; }
    const arr = Array.isArray(o) ? o : (o && Array.isArray(o.items) ? o.items : []);
    const byId = new Map();
    arr.forEach(raw => { const v = normCustomVideo(raw); if (v) byId.set(v.id, v); });
    customVideos = Array.from(byId.values());
    return customVideos;
  }
  function saveCustomVideos(silent){
    try { localStorage.setItem(CUSTOM_VID_KEY, JSON.stringify(customVideos)); }
    catch (e) { console.warn('custom video save fail', e); }
    if (!silent) scheduleSync(true);
  }
  const liveCustomVideos = () => customVideos.filter(v => !v.deletedAt && !!v.date && (v.targetChannels.length > 0 || !!v.channelId));
  function customVideoById(id){ return customVideos.find(v => v.id === id && !v.deletedAt) || null; }
  function manualTargetsOf(v){
    return (v.targetChannels && v.targetChannels.length ? v.targetChannels : (v.channelId ? [v.channelId] : [])).slice();
  }
  /* 링크 하나를 달력에 얹는다 — 같은 영상이면 기록을 새로 만들지 않고 고친다.
     replaceTargets 가 참이면 고른 달력 목록을 그대로 쓰고(수정), 아니면 합친다(추가). */
  function upsertCustomVideo(patch, replaceTargets){
    const rec = normCustomVideo(patch);
    if (!rec) return null;
    const now = new Date().toISOString();
    const i = customVideos.findIndex(v => v.id === rec.id);
    if (i < 0) {
      rec.addedAt = rec.addedAt || now;
      rec.updatedAt = now;
      rec.deletedAt = '';
      customVideos.push(rec);
    } else {
      const prev = customVideos[i];
      const targets = replaceTargets
        ? rec.targetChannels.slice()
        : prev.targetChannels.concat(rec.targetChannels).filter((x, j, a) => a.indexOf(x) === j);
      customVideos[i] = Object.assign({}, prev, rec, {
        targetChannels: targets,
        channelId: targets[0] || rec.channelId,
        addedAt: prev.addedAt || rec.addedAt || now,
        deletedAt: '',                       /* 다시 넣으면 지운 표시를 푼다 */
        updatedAt: now
      });
    }
    saveCustomVideos();
    return customVideos.find(v => v.id === rec.id) || rec;
  }
  function deleteCustomVideo(id){
    const i = customVideos.findIndex(v => v.id === id && !v.deletedAt);
    if (i < 0) return false;
    const now = new Date().toISOString();
    customVideos[i] = Object.assign({}, customVideos[i], {deletedAt: now, updatedAt: now});
    saveCustomVideos();
    return true;
  }
  /* 원격·백업 파일의 customVideos 를 이 기기에 합친다 — id 로 맞추고 더 새로 고친 쪽을 남긴다 */
  function mergeCustomVideos(src){
    const arr = Array.isArray(src) ? src : (src && Array.isArray(src.items) ? src.items : []);
    if (!arr.length) return false;
    const byId = new Map(customVideos.map(v => [v.id, v]));
    let changed = false;
    arr.forEach(raw => {
      const v = normCustomVideo(raw);
      if (!v) return;
      const mine = byId.get(v.id);
      if (!mine) { byId.set(v.id, v); changed = true; return; }
      if (String(v.updatedAt || v.addedAt || '') > String(mine.updatedAt || mine.addedAt || '')) {
        byId.set(v.id, v);
        changed = true;
      }
    });
    if (changed) { customVideos = Array.from(byId.values()); saveCustomVideos(true); }
    return changed;
  }
  /* 수동 영상 → 달력 항목. 유튜브 데이터에 같은 영상이 이미 있으면 그 항목에 달력만 얹는다 */
  function manualAugmentItem(it, v){
    return Object.assign({}, it, {
      manual: true,
      targets: manualTargetsOf(v),
      manualUrl: v.url || '',
      manualThumb: v.thumb || '',
      manualShort: !!v.short
    });
  }
  function manualItem(v){
    const targets = manualTargetsOf(v);
    return {
      id: v.id,
      ch: v.channelId || targets[0] || 'mana',
      date: v.date,
      time: v.time || '',
      title: v.title || '',
      duration: v.duration || '',
      manual: true,
      targets,
      manualUrl: v.url || '',
      manualThumb: v.thumb || '',
      manualShort: !!v.short
    };
  }

  function proxyBase(){ return (localStorage.getItem('bg_proxy') || PROXY_BASE).replace(/\/+$/, ''); }

  function customCache(channelId){
    try {
      const o = JSON.parse(localStorage.getItem('ytch_' + channelId) || 'null');
      return o && Array.isArray(o.items) ? o : null;
    } catch (e) { return null; }
  }

  function toCustomItems(c, videos){
    return (videos || []).map(v => ({
      id: v.id,
      ch: c.id,
      date: v.date || v.publishedDate || '',
      time: v.time || '',
      title: v.title || '',
      duration: v.duration || '',
      isCustomCh: true,
      mengen: v.mengen === true || v.member === true,
      src: (v.mengen === true || v.member === true) ? 'mo' : ''
    })).filter(it => it.id && it.date);
  }

  async function fetchCustomChannel(c, pageToken, onProgress, opts){
    const base = proxyBase();
    if (!base) throw new Error('서버 주소가 아직 설정되지 않았어요.');
    const q = c.channelId || c.handle || c.ytChannelId;
    const o = opts || {};
    const days = o.days || 3650;
    const maxPages = o.maxPages || 18;
    const url = `${base}/?q=${encodeURIComponent(q)}&days=${days}&maxPages=${maxPages}` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
    const res = await fetch(url, {cache: 'no-store'});
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok || !data || data.ok !== true) {
      throw new Error((data && data.error && data.error.message) || `서버 응답 오류 (${res.status})`);
    }
    if (onProgress) onProgress(data);
    return data;
  }

  /* 전체 기간을 끝까지 모은다. 워커는 한 번에 900개씩 주고 nextPageToken 으로 이어진다. */
  async function fetchAllCustom(c, onProgress){
    let token = '';
    let all = [];
    let channel = null;
    let guard = 0;
    let truncated = false;
    do {
      const data = await fetchCustomChannel(c, token, onProgress);
      channel = channel || data.channel || null;
      all = all.concat(data.videos || []);
      token = data.nextPageToken || '';
      truncated = !!data.truncated;
      if (onProgress) onProgress({ collected: all.length, done: !token });
    } while (token && ++guard < 15);
    return { videos: all, channel, truncated };
  }

  /* ── 기본 채널 최근 방송 실시간 보충 ────────────────────
     정적 JSON 은 워크플로가 하루 2번 갱신한다. 당겨서 새로고침할 때는
     프록시로 최근 30일을 직접 조회해 아직 JSON 에 없는 영상만 더한다.
     이미 있는 영상의 한국어 제목·요약은 건드리지 않는다. */
  const LIVE_KEY = 'ytlive_';
  function liveCache(cid){
    try {
      const o = JSON.parse(localStorage.getItem(LIVE_KEY + cid) || 'null');
      return o && Array.isArray(o.items) ? o : null;
    } catch (e) { return null; }
  }
  function saveLiveCache(cid, items){
    try {
      localStorage.setItem(LIVE_KEY + cid, JSON.stringify({
        fetchedAt: new Date().toISOString(),
        count: items.length,
        items: items.slice(0, 300)
      }));
    } catch (e) { console.warn('live cache save fail', cid, e); }
  }
  function toLiveItems(c, videos){
    return (videos || []).map(v => ({
      id: v.id,
      ch: c.id,
      date: v.date || v.publishedDate || '',
      time: v.time || '',
      title: v.title || '',
      duration: v.duration || '',
      liveRecent: true
    })).filter(it => it.id && it.date);
  }
  function registerLiveItems(items){
    let added = 0;
    (items || []).forEach(it => {
      if (!it || !it.id) return;
      if (S.items.has(it.id)) return;   // 정적 데이터·번역이 있으면 그대로 둔다
      S.items.set(it.id, it);
      added++;
    });
    return added;
  }

  /* 한 채널의 최근 30일을 프록시로 조회해 JSON 에 없는 영상만 더한다 */
  async function refreshChannelRecent(c){
    const data = await fetchCustomChannel({ channelId: c.ytChannelId }, '', null, { days: 30, maxPages: 1 });
    const items = toLiveItems(c, data.videos);
    const prev = liveCache(c.id);
    const byId = new Map((prev ? prev.items : []).map(x => [x.id, x]));
    items.forEach(x => byId.set(x.id, x));
    const merged = Array.from(byId.values()).sort((a, b) => String(b.date + (b.time || '')).localeCompare(String(a.date + (a.time || ''))));
    saveLiveCache(c.id, merged);
    return registerLiveItems(items);
  }

  /* 새로고침 대상 — 홈에 켜 둔 채널(내 최애)과, 그 채널을 볼 때 달력에 함께 뜨는
     유닛·그룹 달력만. 홈에서 끈 채널은 부르지 않는다(프록시·유튜브 조회를 아낀다). */
  function refreshTargets(){
    const customs = new Map(customChannels().map(c => [c.id, c]));
    const out = [];
    const seen = new Set();
    const push = id => {
      if (!id || seen.has(id)) return;
      const mine = customs.get(id);
      if (mine) { seen.add(id); out.push({ id, custom: mine }); return; }
      const c = S.chMap[id] || S.channels.find(x => x.id === id);
      if (!c || !c.ytChannelId) return;
      seen.add(id);
      out.push({ id, ch: c });
    };
    (S.fav || []).forEach(id => {
      push(id);
      if (customs.has(id)) return;
      (unitOf(id) || []).forEach(uid => { if (uid !== id) push(uid); });   // 같이 보는 유닛 달력
    });
    return out;
  }

  const targetName = t => shortName(t.custom || t.ch) || t.id;

  async function refreshTarget(t){
    if (t.custom) {
      const res = await refreshCustomChannel(t.custom, false);   // 증분 1페이지
      return (res && res.added) || 0;
    }
    // 정적 JSON을 먼지 읽어 두어야 '새 방송 N개'가 과다 집계되지 않는다
    if (!S.loadedCh.has(t.ch.id)) await loadChannel(t.ch.id).catch(() => {});
    return await refreshChannelRecent(t.ch);
  }

  /* ── 채널 대표 색 ───────────────────────────────────── */
  const CC_PALETTE = ['#64C8F0', '#9B8CFF', '#F6A96B', '#7FD1AE', '#E48FB7', '#F2D16B', '#8FB3FF', '#C79B6B', '#86D3C4', '#D79BE8'];
  function paletteColor(seed){
    let h = 0;
    const s = String(seed || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return CC_PALETTE[h % CC_PALETTE.length];
  }
  const hex2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  /* 컬러코드 → #RRGGBB. '#f8b' · 'ff8fb1' · '#FF8FB1' 모두 받는다(잘못된 값은 '') */
  function normHex(v){
    const s = String(v == null ? '' : v).trim();
    if (s.startsWith('#')) {
      const b = s.slice(1);
      if (/^[0-9a-f]{3}$/i.test(b)) return '#' + b.split('').map(ch => ch + ch).join('').toUpperCase();
      return /^[0-9a-f]{6}$/i.test(b) ? '#' + b.toUpperCase() : '';
    }
    return /^[0-9a-f]{6}$/i.test(s) ? '#' + s.toUpperCase() : '';
  }

  /* 이름 → 공식 색. ① 라이버·유닛 사전(data/nijisanji-livers.json) ② 아카이브 채널 */
  function officialColorFor(...names){
    const list = names.filter(Boolean).map(normName).filter(Boolean);
    if (!list.length) return '';
    for (const n of names) {
      if (!n) continue;
      const l = dictLiverFor(n);
      if (l && normHex(l.color)) return normHex(l.color);
      const u = dictUnitFor(n);
      if (u && normHex(u.color)) return normHex(u.color);
    }
    for (const k of list) {
      const mine = (S.channels || []).find(c => {
        if (!c || !c.color) return false;
        return [c.ja, c.name, c.alias, SHORT_NAMES[c.id]].filter(Boolean).map(normName).includes(k);
      });
      if (mine) return mine.color;
    }
    return '';
  }

  /* ── 니지산지 라이버·유닛 사전 (data/nijisanji-livers.json) ──────────
     269명 + 공식 유닛 25개의 한글 표기·별칭·공식색·유튜브 프사·유닛. 가계부 검색·색·프사·
     유닛 묶기와 채널 추가 검색이 모두 이 표 하나를 본다. 파일이 없으면(옛 캐시·오프라인)
     아래 index 가 비어 기존 OFFICIAL_COLORS·OFFICIAL_AVATARS 만으로 동작한다. */
  const LIVER_DICT = {
    loaded: false, updated: '',
    livers: [], units: [],
    retired: new Set(),   /* 졸업·계약해지·활동종료 — 검색·추가 후보에서만 뺀다(기존 기록 표시는 유지) */
    liverByKey: new Map(), liverByName: new Map(),
    unitByKey: new Map(), unitByName: new Map()
  };
  function dictRowNames(it){
    return [it.key, it.ja, it.ko, it.en].concat(it.aliases || []).filter(Boolean).map(normName).filter(Boolean);
  }
  function setLiverDict(doc){
    const livers = (doc && Array.isArray(doc.livers)) ? doc.livers.filter(x => x && x.key) : [];
    const units = (doc && Array.isArray(doc.units)) ? doc.units.filter(x => x && x.key) : [];
    LIVER_DICT.livers = livers;
    LIVER_DICT.units = units;
    LIVER_DICT.updated = String((doc && doc.updated) || '');
    LIVER_DICT.liverByKey = new Map();
    LIVER_DICT.liverByName = new Map();
    LIVER_DICT.liverByYt = new Map();
    LIVER_DICT.unitByKey = new Map();
    LIVER_DICT.unitByName = new Map();
    LIVER_DICT.keyToCh = new Map();
    LIVER_DICT.chToKey = new Map();
    livers.forEach(it => {
      it._names = dictRowNames(it);
      const jaBase = String(it.ja || '').replace(/[（(][^）)]*[）)]\s*$/, '').trim();
      it._jaBase = jaBase;
      if (jaBase && jaBase.length <= 2) {
        const escRe = jaBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        it._jaRe = new RegExp('(?:^|[\\s/／・,、&＆×x＋+【\\[「『(（])' + escRe + '(?:$|[\\s/／・,、&＆×x＋+】\\]」』)）])');
      } else {
        it._jaRe = null;
      }
      LIVER_DICT.liverByKey.set(it.key, it);
      if (it.yt && !LIVER_DICT.liverByYt.has(it.yt)) LIVER_DICT.liverByYt.set(it.yt, it);
      it._names.forEach(n => { if (!LIVER_DICT.liverByName.has(n)) LIVER_DICT.liverByName.set(n, it); });
      if (!it.units) it.units = [];
    });
    Object.keys(SHORT_NAMES).forEach(cid => {
      if (cid === 'collab') return;
      const lv = LIVER_DICT.liverByName.get(normName(SHORT_NAMES[cid]));
      if (lv && lv.key) {
        if (!LIVER_DICT.keyToCh.has(lv.key)) LIVER_DICT.keyToCh.set(lv.key, cid);
        if (!LIVER_DICT.chToKey.has(cid)) LIVER_DICT.chToKey.set(cid, lv.key);
      }
    });
    units.forEach(it => {
      it._names = dictRowNames(it);
      LIVER_DICT.unitByKey.set(it.key, it);
      it._names.forEach(n => { if (!LIVER_DICT.unitByName.has(n)) LIVER_DICT.unitByName.set(n, it); });
      if (!it.members) it.members = [];
    });
    LIVER_DICT.retired = new Set(livers.filter(it => it.graduated).map(it => it.key));
    LIVER_DICT.loaded = livers.length > 0;
    searchTermsCache = { q: null, terms: [] };
  }
  /* 졸업생인가 — 사전에 graduated:true 로 표시된 라이버 */
  function isRetiredLiver(it){
    return !!(it && (it.graduated || (it.key && LIVER_DICT.retired.has(it.key))));
  }
  async function loadLiverDict(){
    try {
      const doc = await fetchJSON('data/nijisanji-livers.json?v=' + APP_VERSION);
      setLiverDict(doc);
    } catch (e) {
      console.warn('liver dict load fail', e);
    }
  }
  /* 가계부 키(off:渡会雲雀 · c:히바리 · unit:voltaction)와 화면 이름을 사전의 한 사람으로 맞춘다 */
  function dictLiverFor(...names){
    if (!LIVER_DICT.loaded) return null;
    const list = [];
    names.forEach(n => {
      const s = String(n == null ? '' : n).trim();
      if (!s) return;
      list.push(normName(s), normName(s.replace(/^(off|c|unit|yt_):/, '')));
    });
    const flat = list.filter(Boolean);
    for (const n of flat) { const hit = LIVER_DICT.liverByName.get(n); if (hit) return hit; }
    /* '히바리(渡会雲雀)' 처럼 덧붙여 쓴 이름 — 3글자 이상 별칭이 서로 들어 있으면 인 정 */
    for (const n of flat) {
      if (n.length < 3) continue;
      for (const it of LIVER_DICT.livers) {
        if (it._names.some(c => c.length >= 3 && (n.includes(c) || c.includes(n)))) return it;
      }
    }
    return null;
  }
  function dictUnitFor(...names){
    if (!LIVER_DICT.loaded) return null;
    const flat = names.filter(Boolean).map(normName).filter(Boolean);
    for (const n of flat) {
      const hit = LIVER_DICT.unitByName.get(n) || LIVER_DICT.unitByKey.get(String(n));
      if (hit) return hit;
    }
    for (const n of flat) {
      if (n.length < 3) continue;
      for (const it of LIVER_DICT.units) {
        if (it._names.some(c => c.length >= 3 && (n.includes(c) || c.includes(n)))) return it;
      }
    }
    return null;
  }
  /* 사전 항목 → 화면 이름. 유닛은 공식 영문명(VOLTACTION·ChroNoiR)을 그대로 쓴다 */
  function dictLabel(it, unit){
    if (!it) return '';
    if (unit) return it.en || it.ko || it.ja || it.key;
    return it.ko || it.en || it.ja || it.key;
  }
  /* 사전의 유닛 → 아카이브 채널 id (VOLTACTION → 'voltaction', 七次元生徒会 → 'seitokai')
     유튜브 채널 ID 가 같으면 그 채널, 아니면 key·이름·짧은 이름 순으로 찾는다. */
  function dictUnitChannelId(u){
    if (!u) return '';
    const chans = S.channels || [];
    if (u.yt) {
      const byYt = chans.find(c => c && c.ytChannelId === u.yt);
      if (byYt) return byYt.id;
    }
    const byKey = chans.find(c => c && c.id === u.key);
    if (byKey) return byKey.id;
    const names = (u._names || []).filter(n => n.length >= 3);
    const byName = chans.find(c => {
      if (!c) return false;
      return [c.ja, c.name, c.alias].filter(Boolean).map(normName).some(n => names.includes(n));
    });
    return byName ? byName.id : u.key;
  }
  /* 라이버 키 → 사전의 유닛 (가계부 유닛 묶기용). 사전에 없으면 null */
  function dictUnitOfLiver(liverKey, liverName){
    const l = dictLiverFor(liverKey, liverName);
    if (!l || !l.units || !l.units.length) return null;
    return LIVER_DICT.unitByKey.get(l.units[0]) || null;
  }
  /* 사전 전체에서 이름으로 찾기 — 채널 추가 검색·가계부 후보 목록이 같이 쓴다.
     별칭(멧차츠에·메챠츠에·로후마오·쿠로노와) 과 한글·일본어·영문 어느 표기로도 걸린다. */
  function dictSearch(q, kind){
    const nq = normName(q || '');
    const pool = kind === 'unit' ? LIVER_DICT.units : LIVER_DICT.livers;
    const rows = [];
    pool.forEach(it => {
      const names = it._names || [];
      let score = -1;
      if (!nq) score = 4;
      else if (names.includes(nq)) score = 0;
      else if (names.some(n => n.startsWith(nq))) score = 1;
      else if (names.some(n => n.includes(nq))) score = 2;
      if (score < 0) return;
      rows.push({it, score});
    });
    rows.sort((a, b) => (a.score - b.score)
      || String(a.it.ko || a.it.en || '').localeCompare(String(b.it.ko || b.it.en || ''), 'ko'));
    return rows.map(x => x.it);
  }
  /* 라이버·유닛 표시 이름·색·프사 — 가계부·검색·요약이 같은 값을 쓴다 */
  function getLiverLabel(key, name){
    const l = dictLiverFor(key, name);
    if (l) return l.ko || l.en || l.ja || l.key;
    const u = dictUnitFor(key, name);
    if (u) return dictLabel(u, true);
    return String(name || key || '').replace(/^(off|c|unit|yt_):/, '');
  }
  function getLiverColor(key, name){
    const l = dictLiverFor(key, name);
    if (l && normHex(l.color)) return normHex(l.color);
    const u = dictUnitFor(key, name);
    if (u && normHex(u.color)) return normHex(u.color);
    return '';
  }
  function getLiverAvatar(key, name){
    const l = dictLiverFor(key, name);
    if (l && l.avatar) return l.avatar;
    const u = dictUnitFor(key, name);
    if (u && u.avatar) return u.avatar;
    return '';
  }

  /* 이름·일본어 이름·가계부 키 어느 것으로 불러도 사전(269명 + 유닛)에서 찾는다 */
  function officialAvatarOf(...names){
    const l = dictLiverFor(...names);
    if (l) return {ja: l.ja, color: normHex(l.color) || '', avatar: l.avatar || '', channel: l.yt ? 'https://www.youtube.com/channel/' + l.yt : '', ko: l.aliases || []};
    const u = dictUnitFor(...names);
    if (u) return {ja: u.ja, color: normHex(u.color) || '', avatar: u.avatar || '', channel: u.yt ? 'https://www.youtube.com/channel/' + u.yt : '', ko: u.aliases || []};
    return null;
  }
  function rgbToHsl(r, g, b){
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let h = 0, s = 0; const l = (mx + mn) / 2;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }
  function adjustColor(r, g, b){
    let [h, s, l] = rgbToHsl(r, g, b);
    s = Math.max(0.45, Math.min(0.85, s + 0.15));
    l = Math.max(0.42, Math.min(0.68, l));
    // HSL → RGB
    const hue = h * 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = l - c / 2;
    let rr = 0, gg = 0, bb = 0;
    if (hue < 60) { rr = c; gg = x; }
    else if (hue < 120) { rr = x; gg = c; }
    else if (hue < 180) { gg = c; bb = x; }
    else if (hue < 240) { gg = x; bb = c; }
    else if (hue < 300) { rr = x; bb = c; }
    else { rr = c; bb = x; }
    return '#' + hex2((rr + m) * 255) + hex2((gg + m) * 255) + hex2((bb + m) * 255);
  }

  /* 아바타 이미지에서 대표 색을 뽑는다 (워커 이미지 프록시로 CORS 해결). 실패하면 팔레트. */
  async function pickChannelColor(thumbUrl, seed){
    const fallback = paletteColor(seed);
    if (!thumbUrl) return fallback;
    try {
      const small = `${proxyBase()}/?img=${encodeURIComponent(String(thumbUrl).replace(/=s\d+.*$/, '=s88'))}`;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error('timeout')), 8000);
        img.onload = () => { clearTimeout(t); res(); };
        img.onerror = () => { clearTimeout(t); rej(new Error('load fail')); };
        img.src = small;
      });
      const c = document.createElement('canvas');
      c.width = 36; c.height = 36;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, 36, 36);
      const d = ctx.getImageData(0, 0, 36, 36).data;
      const buckets = new Map();
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx > 235 && mn > 195) continue;   // 흰 배경
        if (mx < 45) continue;                // 검정
        const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
        const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
        e.n++; e.r += r; e.g += g; e.b += b;
        buckets.set(key, e);
      }
      let best = null;
      buckets.forEach(e => { if (!best || e.n > best.n) best = e; });
      if (!best) return fallback;
      return adjustColor(best.r / best.n, best.g / best.n, best.b / best.n);
    } catch (e) {
      return fallback;
    }
  }

  /* 증분(1페이지)·전체 재수집 공통 */
  async function refreshCustomChannel(c, full, onProgress){
    if (full) {
      const got = await fetchAllCustom(c, onProgress);
      const { items } = storeCustomChannel(c, got);
      dropChannelItems(c.id);
      registerItems(items);
      return { added: items.length, total: items.length };
    }
    // 증분: 최신 1페이지(50개)만 받아 기존 목록에 합친다
    const data = await fetchCustomChannel(c, '', null, { days: 3650, maxPages: 1 });
    const fresh = toCustomItems(c, data.videos);
    const prev = customCache(c.channelId);
    const prevItems = prev ? prev.items : [];
    const byId = new Map(prevItems.map(x => [x.id, x]));
    let added = 0;
    fresh.forEach(it => {
      const old = byId.get(it.id);
      if (!old) { byId.set(it.id, it); added++; return; }
      if (!old.time && it.time) old.time = it.time;
      if (!old.duration && it.duration) old.duration = it.duration;
    });
    const merged = Array.from(byId.values()).sort((a, b) => String(b.date + (b.time || '')).localeCompare(String(a.date + (a.time || ''))));
    try {
      localStorage.setItem('ytch_' + c.channelId, JSON.stringify({
        fetchedAt: new Date().toISOString(), name: c.name, count: merged.length, items: merged
      }));
    } catch (e) { console.warn('incremental save fail', e); }
    registerItems(merged);
    return { added, total: merged.length };
  }

  /* ── 구글 드라이브 동기화 ────────────────────────────────
     채널·별칭·시청 체크·후기/메모·설정을 사용자 자기 드라이브의
     archive-backup.json 한 파일에 백업한다. 영상 목록은 올리지 않는다. */
  const OAUTH_CLIENT_ID = '913725697175-67u6qe3r7nl33hhcknfsr4n4svmdfs4g.apps.googleusercontent.com';
  const DRIVE_FILE_NAME = 'archive-backup.json';
  const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive'];
  const TOKEN_KEY = 'bg_g_session';
  const DRIVE_ON_KEY = 'bg_drive_on';
  const SYNC_KEY_RE = /^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|seg_|bg_)/;
  const syncState = { token: '', exp: 0, fileId: '', scopeIdx: 0, lastSaved: 0, busy: false, err: '', note: '', remoteVer: 0, gis: null };

  function hasValidToken(){ return !!syncState.token && Date.now() < syncState.exp - 30000; }
  function driveConnected(){
    try { if (localStorage.getItem(DRIVE_ON_KEY) === '1') return true; } catch (e) {}
    return hasValidToken();
  }

  /* ── 사진 저장소 (IndexedDB · v125) ───────────────────────
     localStorage 는 iOS Safari 에서 약 5MB 가 한도라 스크랩 사진(base64) 몇 장이면 꽉 찬다.
     그래서 사진은 사진만 담는 저장소 'archive-photos'(IndexedDB)로 옮기고,
     localStorage 에는 글자·메타와 '사진 있음' 표시(imgRef·imgN)만 남긴다.
     IndexedDB 는 비동기라 앱이 켜질 때 한 번 읽어 메모리(photoMap)에 색인을 만들어 두고
     렌더는 예전처럼 동기로 읽는다. 쓰기는 메모리에 먼저 반영하고 IndexedDB 로 차례로 흘려보낸다.
     드라이브 백업·JSON 내보내기는 photoMap 에서 사진을 다시 합쳐 예전 포맷 그대로 만든다. */
  const PHOTO_DB = 'archive-photos';
  const PHOTO_STORE = 'photos';
  const photoMap = new Map();      /* id → {imgs:[base64…], updatedAt} */
  let photoDbPromise = null;
  let photoWriteChain = Promise.resolve();

  function openPhotoDb(){
    if (photoDbPromise) return photoDbPromise;
    photoDbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('indexedDB 없음')); return; }
      let req;
      try { req = indexedDB.open(PHOTO_DB, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PHOTO_STORE)) db.createObjectStore(PHOTO_STORE, {keyPath: 'id'});
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('indexedDB 열기 실패'));
      req.onblocked = () => reject(new Error('indexedDB 차단됨'));
      /* 어떤 이유로든 응답이 없으면 첫 렌더가 멈추지 않게 4초 뒤 포기하고 예전 방식으로 */
      setTimeout(() => reject(new Error('indexedDB 응답 없음')), 4000);
    }).catch(err => {
      try { console.warn('[archive] 사진 저장소를 열지 못했어요 — 예전처럼 localStorage 에 담아요', err); } catch (e) {}
      return null;   /* null = 사진 저장소를 못 씀 → 호출부가 localStorage 에 그대로 담는다 */
    });
    return photoDbPromise;
  }

  async function idbPhotoPut(rec){
    const db = await openPhotoDb();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(PHOTO_STORE, 'readwrite');
        tx.objectStore(PHOTO_STORE).put(rec);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }
  async function idbPhotoGet(id){
    const db = await openPhotoDb();
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const req = db.transaction(PHOTO_STORE, 'readonly').objectStore(PHOTO_STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  async function idbPhotoAll(){
    const db = await openPhotoDb();
    if (!db) return [];
    return new Promise(resolve => {
      try {
        const req = db.transaction(PHOTO_STORE, 'readonly').objectStore(PHOTO_STORE).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }
  async function idbPhotoDel(id){
    const db = await openPhotoDb();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(PHOTO_STORE, 'readwrite');
        tx.objectStore(PHOTO_STORE).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  /* 앱이 켜질 때 IndexedDB 색인을 메모리(photoMap)로 — 옛 저장본의 사진은 migratePhotosToIdb 가 채운다 */
  async function loadPhotoIndex(){
    const rows = await idbPhotoAll();
    rows.forEach(r => {
      if (!r || !r.id || !Array.isArray(r.imgs) || !r.imgs.length) return;
      if (photoMap.has(r.id)) return;
      photoMap.set(r.id, {imgs: r.imgs, updatedAt: r.updatedAt || ''});
    });
    return photoMap.size;
  }

  /* 메모리 → IndexedDB 순서대로 저장(같은 id 가 연달아 와도 마지막 값이 이긴다) */
  function queuePhotoWrite(id){
    const ph = photoMap.get(id);
    if (!ph) return;
    const rec = {id, imgs: ph.imgs.slice(), updatedAt: ph.updatedAt || new Date().toISOString()};
    photoWriteChain = photoWriteChain.then(() => idbPhotoPut(rec)).catch(() => false);
  }

  function forgetPhotos(id){
    if (!id) return;
    photoMap.delete(id);
    photoWriteChain = photoWriteChain.then(() => idbPhotoDel(id)).catch(() => false);
  }

  /* 스크랩 객체에서 사진만 떼어 낸다 — imgs 가 있으면 customImg 는 같은 사진의 사본이라 버린다 */
  function splitPhotosOf(obj){
    const imgs = Array.isArray(obj && obj.imgs) ? obj.imgs.filter(Boolean) : [];
    if (!imgs.length && obj && obj.customImg) imgs.push(obj.customImg);   /* 옛 스키마: customImg 하나만 있던 사진 */
    return imgs;
  }
  /* 사진을 photoMap·IndexedDB 로 옮긴다(있을 때만). 이미 더 많은 사진을 들고 있으면 그대로 둔다. */
  function absorbCustomPhotos(obj){
    if (!obj || !obj.id) return false;
    const imgs = splitPhotosOf(obj);
    if (!imgs.length) return false;
    const cur = photoMap.get(obj.id);
    if (cur && cur.imgs && cur.imgs.length >= imgs.length) return true;
    photoMap.set(obj.id, {imgs: imgs.slice(), updatedAt: new Date().toISOString()});
    queuePhotoWrite(obj.id);
    return true;
  }
  /* localStorage 에 넣을 가벼운 값 — 글자·메타 + '사진 있음' 표시만 */
  function stripCustomForLocal(obj){
    const ph = photoMap.get(obj.id);
    const imgs = (ph && ph.imgs) ? ph.imgs : [];
    const out = Object.assign({}, obj, {imgs: [], customImg: ''});
    delete out.imgRef; delete out.imgN;
    if (imgs.length) { out.imgRef = 1; out.imgN = imgs.length; }
    else if (obj && obj.customImg) out.customImg = obj.customImg;   /* 사진 없이 대표 아바타 URL 만 있던 값 */
    return out;
  }
  /* 드라이브 백업·JSON 내보내기용 — 사진을 다시 합쳐 예전 포맷과 호환되게(단 customImg 중복은 싣지 않는다).
     사진이 있다고 표시(imgRef)된 스크랩인데 이 기기 저장소에 사진이 없으면 null 을 돌려 그 키를 백업에서 뺀다 —
     빈 사본을 올려 드라이브의 사진을 지우는 일을 막는다(다음 동기화가 원격에서 사진을 먼저 되살린다). */
  function backupValueOf(k, raw){
    if (!k || k.indexOf('custom_ev_') !== 0) return raw;
    let obj;
    try { obj = JSON.parse(raw || 'null'); } catch (e) { return raw; }
    if (!obj || !obj.id) return raw;
    const inline = Array.isArray(obj.imgs) ? obj.imgs.filter(Boolean) : [];
    const ph = photoMap.get(obj.id);
    const imgs = inline.length ? inline : ((ph && ph.imgs) ? ph.imgs : []);
    if (!imgs.length && obj.imgRef) return null;   /* 사진이 사라진 기기 — 원격 사본을 지우지 않는다 */
    const out = Object.assign({}, obj);
    delete out.imgRef; delete out.imgN;
    if (imgs.length) { out.imgs = imgs.slice(); out.customImg = ''; }
    else { out.imgs = []; }
    return JSON.stringify(out);
  }
  /* 원격·가져온 값 한 키 저장 — custom_ev_ 면 사진을 저장소로 옮기고 가벼운 값만 남긴다 */
  function storeCustomKey(k, raw){
    let obj;
    try { obj = JSON.parse(raw || 'null'); } catch (e) { return false; }
    if (!obj || !obj.id) return false;
    absorbCustomPhotos(obj);
    try { localStorage.setItem(k, JSON.stringify(stripCustomForLocal(obj))); return true; }
    catch (e) { return false; }
  }
  /* localStorage 의 그 키를 지금 photoMap 기준으로 다시 가볍게 쓴다(사진을 되살렸을 때) */
  function refreshCustomKey(k){
    let raw = null; try { raw = localStorage.getItem(k); } catch (e) { return false; }
    if (raw === null) return false;
    let obj; try { obj = JSON.parse(raw); } catch (e) { return false; }
    if (!obj || !obj.id) return false;
    const next = JSON.stringify(stripCustomForLocal(obj));
    if (next === raw) return false;
    try { localStorage.setItem(k, next); return true; } catch (e) { return false; }
  }

  /* 옛 저장본(사진이 localStorage 안에 있던 스크랩)을 한 번 옮긴다.
     IndexedDB 에 넣고 '다시 읽어 확인'한 뒤에야 localStorage 에서 사진을 지운다 — 실패하면 원래대로 둔다. */
  async function migratePhotosToIdb(){
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf('custom_ev_') === 0) keys.push(k);
    }
    let moved = 0;
    const t0 = Date.now();
    for (const k of keys) {
      if (Date.now() - t0 > 6000) break;   /* 첫 화면이 늦어지지 않게 — 나머지는 다음에 켜질 때 옮긴다 */
      let obj;
      try { obj = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { continue; }
      if (!obj || !obj.id) continue;
      const imgs = splitPhotosOf(obj);
      if (!imgs.length) continue;
      const rec = {id: obj.id, imgs, updatedAt: new Date().toISOString()};
      if (!(await idbPhotoPut(rec))) continue;
      const back = await idbPhotoGet(obj.id);
      if (!back || !Array.isArray(back.imgs) || back.imgs.length !== imgs.length) continue;
      photoMap.set(obj.id, {imgs: back.imgs, updatedAt: rec.updatedAt});
      try { localStorage.setItem(k, JSON.stringify(stripCustomForLocal(obj))); moved++; } catch (e) {}
    }
    return moved;
  }

  /* ── 삭제 표시(묘비) ────────────────────────────────
     스크랩 하나를 지우면 'bg_gone'(동기화되는 키)에 그 키와 시각을 남긴다.
     다른 기기가 옛 사본을 그대로 올려 지운 스크랩이 되살아나는 것을 막고,
     아직 그 스크랩을 들고 있는 기기에서는 처음 한 번 지워 준다. */
  const GONE_KEY = 'bg_gone';
  const GONE_DONE_KEY = 'gone_done';   // 이 기기에서 이미 지운 키 — 동기화하지 않는다
  function loadGone(){
    try {
      const o = JSON.parse(localStorage.getItem(GONE_KEY) || '{}');
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }
  function saveGone(map){
    try { localStorage.setItem(GONE_KEY, JSON.stringify(map)); } catch (e) {}
  }
  function goneKeys(){ return new Set(Object.keys(loadGone()).filter(k => k !== GONE_KEY && SYNC_KEY_RE.test(k))); }
  function markGone(key){
    if (!key || !SYNC_KEY_RE.test(key)) return;
    const g = loadGone();
    g[key] = new Date().toISOString();
    saveGone(g);
  }
  function clearGone(key){
    const g = loadGone();
    if (g[key] === undefined) return;
    delete g[key];
    saveGone(g);
    try {
      const done = JSON.parse(localStorage.getItem(GONE_DONE_KEY) || '[]');
      const next = (Array.isArray(done) ? done : []).filter(k => k !== key);
      localStorage.setItem(GONE_DONE_KEY, JSON.stringify(next));
    } catch (e) {}
  }

  /* 'v100' · '100' · 100 어느 쪽이 와도 숫자로 읽는다 — 드라이브 백업의 appVer 비교용 */
  function appVerNumOf(v){
    if (v == null) return 0;
    if (typeof v === 'number') return isFinite(v) ? Math.floor(v) : 0;
    /* v2.0.0 처럼 점으로 끊은 버전은 20000 처럼 큰 수로 읽는다 (기존 v160=160 과 비교되도록) */
    const sem = String(v).match(/(\d+)\.(\d+)\.(\d+)/);
    if (sem) return Number(sem[1]) * 10000 + Number(sem[2]) * 100 + Number(sem[3]);
    const m = String(v).match(/(\d+)/);
    return m ? Number(m[1]) : 0;
  }

  function savePayload(){
    const lgBack = ledgerBackupFields();   /* 가계부 기록 — ledger · ledgerMeta */
    const out = {
      version: 1,
      appVer: APP_VER,                 /* 이 백업을 쓴 앱 버전(숫자) — 옛 앱이 새 백업을 덮어쓰지 않게 */
      updatedAt: new Date().toISOString(),
      preset: activePreset(),
      customChannels: customChannels(),
      customVideos: customVideos,          /* 직접 추가한 영상 — 앱을 모르는 옛 기기는 이 백업을 덮지 않는다(appVer) */
      summaries: localSummaries(),
      tags: loadTags(),
      clips: {version: 1, items: clipItems, gone: clipGone},
      ledger: lgBack.ledger,
      ledgerMeta: lgBack.ledgerMeta,
      keys: {}
    };
    const goneSet = goneKeys();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k === TOKEN_KEY) continue;
      if (k === LEDGER_KEY || k === LEDGER_META_KEY) continue;   /* ledger 는 위 두 필드로만 싣는다 */
      /* custom_ev_ 사진은 IndexedDB 에 있으므로 백업용 값에 다시 합쳐서 싣는다(v125) */
      if (SYNC_KEY_RE.test(k) && !goneSet.has(k)) {
        const v = backupValueOf(k, localStorage.getItem(k));
        if (v !== null) out.keys[k] = v;
      }
    }
    return out;
  }

  function loadGis(){
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve();
    if (syncState.gis) return syncState.gis;
    syncState.gis = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true; s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('구글 로그인 스크립트를 불러오지 못했어요.'));
      document.head.appendChild(s);
    });
    return syncState.gis;
  }

  function requestToken(interactive){
    return loadGis().then(() => new Promise((resolve, reject) => {
      const scope = DRIVE_SCOPES[Math.min(syncState.scopeIdx, DRIVE_SCOPES.length - 1)];
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: OAUTH_CLIENT_ID,
        scope,
        callback: (resp) => {
          if (resp && resp.access_token) {
            syncState.token = resp.access_token;
            syncState.exp = Date.now() + Number(resp.expires_in || 3500) * 1000;
            try {
              localStorage.setItem(TOKEN_KEY, JSON.stringify({ t: syncState.token, e: syncState.exp, s: syncState.scopeIdx }));
              localStorage.setItem(DRIVE_ON_KEY, '1');
            } catch (e) {}
            resolve(syncState.token);
          } else {
            const code = (resp && resp.error) || 'access_denied';
            const err = new Error(code === 'access_denied' ? '연결이 취소되었어요.' : `구글 연결에 실패했어요 (${code})`);
            err.code = code;
            reject(err);
          }
        },
        error_callback: (err) => {
          const e = new Error((err && err.message) || '구글 연결에 실패했어요.');
          e.code = (err && err.type) || 'error';
          reject(e);
        },
      });
      client.requestAccessToken(interactive ? { prompt: 'consent' } : { prompt: '' });
    })).catch(err => {
      if (err && /invalid_scope|invalid_request|bad_request/i.test(String(err.code || '') + ' ' + err.message) && syncState.scopeIdx < DRIVE_SCOPES.length - 1) {
        syncState.scopeIdx++;
        return requestToken(interactive);
      }
      throw err;
    });
  }

  function driveFetch(path, opts){
    const o = Object.assign({}, opts || {});
    o.headers = Object.assign({ Authorization: 'Bearer ' + syncState.token }, (opts && opts.headers) || {});
    return fetch('https://www.googleapis.com/' + path, o);
  }

  async function findDriveFile(){
    const q = encodeURIComponent(`name='${DRIVE_FILE_NAME}' and trashed=false`);
    const res = await driveFetch(`drive/v3/files?q=${q}&spaces=drive&fields=files(id,name,modifiedTime)`);
    if (!res.ok) throw new Error(`드라이브 파일을 찾지 못했어요 (${res.status})`);
    const d = await res.json();
    const f = (d.files || [])[0];
    return f ? f.id : '';
  }

  async function downloadDrive(){
    const id = syncState.fileId || await findDriveFile();
    if (!id) return null;
    syncState.fileId = id;
    const res = await driveFetch(`drive/v3/files/${encodeURIComponent(id)}?alt=media`);
    if (!res.ok) return null;
    try { return await res.json(); } catch (e) { return null; }
  }

  async function uploadDrive(payload){
    const body = JSON.stringify(payload);
    let id = syncState.fileId || await findDriveFile();
    if (id) {
      const res = await driveFetch(`upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body
      });
      if (!res.ok) throw new Error(`드라이브 저장 실패 (${res.status})`);
    } else {
      const meta = JSON.stringify({ name: DRIVE_FILE_NAME, mimeType: 'application/json', appProperties: { app: 'archive-web' } });
      const form = new FormData();
      form.append('metadata', new Blob([meta], { type: 'application/json' }));
      form.append('file', new Blob([body], { type: 'application/json' }));
      const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
        method: 'POST', headers: { Authorization: 'Bearer ' + syncState.token }, body: form
      });
      if (!res.ok) throw new Error(`드라이브 파일 생성 실패 (${res.status})`);
      const d = await res.json();
      syncState.fileId = d.id || '';
    }
    syncState.lastSaved = Date.now();
  }

  /* 원격 내용을 로컬에 합친다. 로컬에 있는 값은 절대 지우지 않는다. */
  function mergeRemote(remote){
    if (!remote) return false;
    let changed = false;
    /* 피클이 드라이브에 써 둔 요약(summaries)부터 합친다. 로컬에 없거나 원격이 더 새로우면 원격을 쓴다. */
    const remoteSums = (remote && remote.summaries) || {};
    Object.keys(remoteSums).forEach(id => {
      const rec = normSummaryRec(remoteSums[id]);
      if (!rec) return;
      const local = sumMap[id];
      const newer = !local || (rec.updatedAt && (!local.updatedAt || rec.updatedAt > local.updatedAt));
      const gainKo = !!(rec.koTitle && (!local || !local.koTitle));   /* 원격이 더 새롭지 않아도 비어 있던 koTitle 은 받아 둔다 */
      /* 원격에만 있는 모르는 필드(새 버전이 붙인 값)도 빈자리면 받아 둔다 */
      const gainExtra = !!(local && Object.keys(sumExtras(rec)).some(k => local[k] === undefined));
      if (!newer && !gainKo && !gainExtra) return;
      /* 이 앱이 모르는 필드(새 버전이 실어 보낸 값)도 양쪽 것을 합쳐 들고 다닌다 */
      const merged = newer
        ? Object.assign({}, sumExtras(local), rec, {
            title: rec.title || (S.items.get(id) ? (S.items.get(id).koTitle || S.items.get(id).title) : ''),
            koTitle: rec.koTitle || (local && local.koTitle) || ''
          })
        : Object.assign({}, sumExtras(rec), local, {koTitle: rec.koTitle || (local && local.koTitle) || ''});
      try {
        localStorage.setItem(SUM_PREFIX + id, JSON.stringify(merged));
        sumMap[id] = merged;
        changed = true;
      } catch (e) {}
    });
    const keys = remote.keys || {};
    let tagsFromKeys = false;
    /* 원격의 삭제 표시를 이 기기의 표시에 합친다 */
    const remoteGone = (() => {
      try {
        const raw = keys[GONE_KEY];
        const o = raw ? JSON.parse(raw) : {};
        return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
      } catch (e) { return {}; }
    })();
    const goneMap = loadGone();
    let goneChanged = false;
    Object.keys(remoteGone).forEach(k => {
      if (goneMap[k] === undefined || String(remoteGone[k]) > String(goneMap[k])) { goneMap[k] = remoteGone[k]; goneChanged = true; }
    });
    if (goneChanged) { saveGone(goneMap); changed = true; }
    const goneSet = goneKeys();
    /* 내가 만든 Setlist 구간(seg_) — 구간 id 기준으로 합친다(updatedAt 이 새 쪽) */
    Object.keys(keys).forEach(k => {
      if (k.indexOf(SEG_PREFIX) !== 0) return;
      if (goneSet.has(k)) return;
      const vid = k.slice(SEG_PREFIX.length);
      if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return;
      let robj = null;
      try { robj = JSON.parse(keys[k] || 'null'); } catch (e) { robj = null; }
      if (robj && Array.isArray(robj.items) && mergeUserSegs(vid, robj.items)) changed = true;
    });
    Object.keys(keys).forEach(k => {
      if (!SYNC_KEY_RE.test(k) || k === 'bg_custom_ch' || k === 'bg_preset' || k === CUSTOM_VID_KEY) return;
      if (k === LEDGER_KEY || k === LEDGER_META_KEY) return;   /* 가계부는 위 mergeLedgerRemote 가 id 로 합친다 */
      if (k === GONE_KEY) return;                    /* bg_gone 은 위에서 합침 */
      if (k.indexOf(SEG_PREFIX) === 0) return;       /* seg_ 는 위에서 구간별로 합침 */
      if (goneSet.has(k)) return;                    /* 지운 스크랩은 되살리지 않는다 */
      /* 스크랩(custom_ev_) — 사진은 이 기기 저장소로 옮기고 글자만 남긴다.
         이 기기에 사진이 비어 있는데(백업 복원·저장소 비움) 원격에 사진이 있으면 사진만 되살린다. */
      if (k.indexOf('custom_ev_') === 0) {
        let robj = null; try { robj = JSON.parse(keys[k] || 'null'); } catch (e) { robj = null; }
        if (!robj || !robj.id) return;
        const hadPhotos = !!(photoMap.get(robj.id) && photoMap.get(robj.id).imgs.length);
        absorbCustomPhotos(robj);
        if (localStorage.getItem(k) === null) {
          try { localStorage.setItem(k, JSON.stringify(stripCustomForLocal(robj))); changed = true; } catch (e) {}
        } else if (!hadPhotos && photoMap.has(robj.id)) {
          if (refreshCustomKey(k)) changed = true;
        }
        return;
      }
      if (localStorage.getItem(k) === null) {
        localStorage.setItem(k, keys[k]);
        changed = true;
        if (k === TAG_KEY) tagsFromKeys = true;
      }
    });
    /* 아직 지운 스크랩을 들고 있는 기기 — 이 기기에서는 처음 한 번만 지운다 */
    if (goneSet.size) {
      let done = [];
      try { done = JSON.parse(localStorage.getItem(GONE_DONE_KEY) || '[]'); } catch (e) {}
      const doneSet = new Set(Array.isArray(done) ? done : []);
      let doneChanged = false;
      goneSet.forEach(k => {
        if (doneSet.has(k)) return;
        try {
          if (localStorage.getItem(k) !== null) { localStorage.removeItem(k); changed = true; }
          if (k.indexOf('custom_ev_') === 0) forgetPhotos(k.slice(10));   /* 사진 저장소의 고아 사진도 정리 */
          doneSet.add(k); doneChanged = true;
        } catch (e) {}
      });
      if (doneChanged) { try { localStorage.setItem(GONE_DONE_KEY, JSON.stringify(Array.from(doneSet))); } catch (e) {} }
    }
    if (tagsFromKeys) loadTags(true);
    /* 태그(tags 맵) — 다른 기기에서 고른 태그를 합칩니다. 내 기기에 있는 값은 그대로 둔다. */
    const remoteTags = (remote && remote.tags) || {};
    let tagsMerged = false;
    Object.keys(remoteTags).forEach(id => {
      const v = remoteTags[id];
      if (!Array.isArray(v)) return;
      const mine = loadTags();
      if (mine[id] !== undefined) return;
      mine[id] = normTagList(v);
      changed = true;
      tagsMerged = true;
    });
    if (tagsMerged) saveTagMap(true);
    /* 보관함 링크(clips) — id 기준으로 합치고, 지운 것은 되살리지 않는다 */
    if (remote.clips && mergeClipsPayload(remote.clips)) changed = true;
    /* 직접 추가한 영상(customVideos) — id 기준으로 합치고 더 새로 고친 쪽을 쓴다.
       최상위 배열과 keys 안의 bg_custom_vid(백업 파일·옛 경로) 둘 다 받는다. */
    if (remote.customVideos && mergeCustomVideos(remote.customVideos)) changed = true;
    if (keys[CUSTOM_VID_KEY] !== undefined) {
      try { if (mergeCustomVideos(JSON.parse(keys[CUSTOM_VID_KEY]))) changed = true; } catch (e) {}
    }
    try {
      const local = customChannels();
      const byId = new Map(local.map(c => [c.channelId, c]));
      let chAdded = false;
      (remote.customChannels || []).forEach(c => {
        if (c && c.channelId && !byId.has(c.channelId)) { byId.set(c.channelId, c); changed = true; chAdded = true; }
      });
      if (chAdded) localStorage.setItem('bg_custom_ch', JSON.stringify(Array.from(byId.values())));
      if (byId.size) {
        let favNow = [];
        try { favNow = JSON.parse(localStorage.getItem('bg_fav_ch') || '[]'); } catch (_) {}
        if (!Array.isArray(favNow) || !favNow.length) {
          localStorage.setItem('bg_fav_ch', JSON.stringify(Array.from(byId.values()).map(c => c.id)));
          changed = true;
        }
      }
    } catch (e) {}
    /* 가계부 — id 기준 병합. 원격이 비었거나 ledger 가 없는 옛 백업이어도 이 기기 기록은 그대로 둔다 */
    if (mergeLedgerRemote(remote)) changed = true;
    normalizeCustomChannels();   // 드라이브에서 되살아난 잘못된 내 채널 기록은 올리기 전에 걷어낸다
    if (!localStorage.getItem(PRESET_KEY) && (remote.preset === PRESET_JJOO || remote.preset === PRESET_OGU)) { localStorage.setItem(PRESET_KEY, remote.preset); changed = true; }
    if (changed) { loadSummaries(); loadTags(true); }   // keys 로 들어온 summary_* · bg_tags 도 메모리에 반영
    return changed;
  }

  async function ensureToken(interactiveIfNeeded){
    if (hasValidToken()) return syncState.token;
    if (!driveConnected()) return '';
    try { return await requestToken(false); }
    catch (e) {
      if (interactiveIfNeeded) return await requestToken(true);
      throw e;
    }
  }

  async function drivePullThenPush(interactive){
    if (!driveConnected()) return false;
    await ensureToken(!!interactive);
    const remote = await downloadDrive();
    const remoteVer = appVerNumOf(remote && remote.appVer);
    if (remoteVer) syncState.remoteVer = remoteVer;   /* 이 기기가 마지막으로 본 드라이브 백업 버전 */
    mergeRemote(remote);
    /* 더 새 앱이 쓴 백업이면 올리지 않고 받아오기만 한다 — 옛 화면이 새 기록을 덮어쓰지 않게 */
    if (remoteVer > APP_VER) {
      syncState.note = `드라이브에 더 새 버전(${remoteVer})의 기록이 있어요. 이 기기(${APP_VERSION})는 받아오기만 하고 덮어쓰지 않았어요.`;
      syncState.err = '';
      try { console.info('[archive] newer remote appVer', remoteVer, '> local', APP_VER, '- pull only'); } catch (e) {}
      return true;
    }
    await uploadDrive(savePayload());
    syncState.err = '';
    syncState.note = '';
    return true;
  }

  async function drivePush(){
    if (!driveConnected() || syncState.busy) return false;
    /* 이 기기가 더 새 버전의 드라이브 백업을 봤다면 올리지 않는다(받아오기 전까지) */
    if (syncState.remoteVer > APP_VER) {
      syncState.note = `드라이브에 더 새 버전(${syncState.remoteVer})의 기록이 있어요. 이 기기(${APP_VERSION})는 올리지 않고 기기에만 저장했어요.`;
      return false;
    }
    syncState.busy = true;
    try {
      await ensureToken(false);
      await uploadDrive(savePayload());
      syncState.err = '';
      return true;
    }
    catch (e) { syncState.err = (e && e.message) || '저장 실패'; return false; }
    finally { syncState.busy = false; }
  }

  let syncTimer = null;
  function scheduleSync(immediate){
    if (!driveConnected()) return;
    clearTimeout(syncTimer);
    if (immediate) { drivePush(); return; }
    syncTimer = setTimeout(() => { drivePush(); }, 4000);
  }

  function restoreSyncSession(){
    let raw = null;
    try { raw = localStorage.getItem(TOKEN_KEY); } catch (e) {}
    if (raw) {
      try {
        const o = JSON.parse(raw);
        if (o && o.t && o.e && Date.now() < o.e - 30000) {
          syncState.token = o.t; syncState.exp = o.e; syncState.scopeIdx = o.s || 0;
          return true;
        }
      } catch (e) {}
    }
    return driveConnected();
  }


  function storeCustomChannel(c, data){
    const items = toCustomItems(c, data.videos);
    let saved = true;
    try {
      localStorage.setItem('ytch_' + c.channelId, JSON.stringify({
        fetchedAt: new Date().toISOString(),
        name: (data.channel && data.channel.title) || c.name,
        count: items.length,
        items
      }));
    } catch (e) {
      saved = false;
      console.warn('custom save fail', e);
    }
    return { items, saved };
  }

  function dropChannelItems(cid){
    Array.from(S.items.keys()).forEach(k => {
      const it = S.items.get(k);
      if (it && it.ch === cid) S.items.delete(k);
    });
  }

  /* ── 내 채널 기록 정리 ────────────────────────────────
     라이버(개인 채널)를 '유닛 달력'으로 저장한 기록은 앱이 만들지 않는 상태다.
     예전 버전·드라이브 백업으로 되살아나면 그 라이버 생방이 '내 최애·유닛'에 끼고,
     편집 시트에서는 유닛 목록 맨 아래로 숨는다(그래서 지울 수도 없다).
     카탈로그(라이버) 기준으로 그런 기록만 걷어내고, 지운 id 를 돌려준다. */
  let CATALOG_LIVER_BY_YT = new Map();
  function setCatalogLivers(list){
    CATALOG_LIVER_BY_YT = new Map();
    (list || []).forEach(c => {
      const yid = c && (c.ytChannelId || c.channelId);
      if (yid) CATALOG_LIVER_BY_YT.set(yid, c.id);
    });
  }
  function normalizeCustomChannels(){
    let list = null;
    try { list = JSON.parse(localStorage.getItem('bg_custom_ch') || '[]'); } catch (e) { return []; }
    if (!Array.isArray(list) || !list.length || !CATALOG_LIVER_BY_YT.size) return [];
    const bad = new Set();
    const keep = list.filter(c => {
      if (!c || !c.channelId) return true;
      const catId = CATALOG_LIVER_BY_YT.get(c.channelId);
      if (catId && CATALOG_LIVER_IDS.has(catId) && c.isUnit) { bad.add(c.id); return false; }
      return true;
    });
    if (!bad.size) return [];
    try {
      localStorage.setItem('bg_custom_ch', JSON.stringify(keep));
      const favRaw = JSON.parse(localStorage.getItem('bg_fav_ch') || 'null');
      if (Array.isArray(favRaw)) {
        const fav2 = favRaw.filter(id => !bad.has(id));
        if (fav2.length !== favRaw.length) localStorage.setItem('bg_fav_ch', JSON.stringify(fav2));
      }
    } catch (e) { return []; }
    console.warn('dropped stale custom channel records', Array.from(bad));
    return Array.from(bad);
  }

  function mergeCustomChannels(){
    const dropped = normalizeCustomChannels();
    if (dropped.length) {
      const gone = new Set(dropped);
      S.channels = S.channels.filter(c => !gone.has(c.id));
      dropped.forEach(id => { delete S.chMap[id]; });
    }
    customChannels().forEach(c => {
      if (!S.chMap[c.id]) { S.channels.push(c); S.chMap[c.id] = c; }
      applyChannelOverride(c.id);
      const cache = customCache(c.channelId);
      if (cache) registerItems(cache.items);
    });
  }

  function refreshStaleCustom(){
    const list = customChannels().filter(c => isChannelOn(c.id));
    if (!list.length) return;
    const idle = window.requestIdleCallback || (cb => setTimeout(cb, 800));
    idle(async () => {
      for (const c of list) {
        const cache = customCache(c.channelId);
        const age = cache ? Date.now() - new Date(cache.fetchedAt).getTime() : Infinity;
        if (age < 12 * 3600 * 1000) continue;
        try {
          if (!cache) {
            const got = await fetchAllCustom(c);
            const { items } = storeCustomChannel(c, got);
            dropChannelItems(c.id);
            registerItems(items);
          } else {
            await refreshCustomChannel(c, false);
          }
        } catch (e) { console.warn('custom refresh fail', c.id, e); }
      }
      renderAll();
    }, {timeout: 4000});
  }

  const allChannelIds = () => S.channels.map(c => c.id);

  function scopeChannels(ch){
    if (ch === 'all') return allChannelIds();
    const ids = new Set([ch]);
    watchUnitIds(ch).forEach(id => ids.add(id));
    return allChannelIds().filter(id => ids.has(id));
  }

  async function ensureScope(ch){
    await Promise.all(scopeChannels(ch).map(loadChannel));
    if (ch !== 'all' && CATALOG_LIVER_IDS.has(ch)) await loadGuest(ch);
  }
  async function ensureAll(){ await Promise.all(allChannelIds().map(loadChannel)); }

  /* 유휴 시간에 나머지 채널을 미리 받아 둔다 → '전체'가 즉시 열린다 */
  function prefetchRest(){
    if (!S.channels.length) return;
    const idle = window.requestIdleCallback || (cb => setTimeout(cb, 400));
    const rest = allChannelIds().filter(id => !S.loadedCh.has(id));
    const guests = Array.from(CATALOG_LIVER_IDS).filter(id => S.chMap[id] && !S.loadedGuest.has(id));
    let i = 0;
    const step = () => {
      if (i >= rest.length) {
        Promise.all(guests.map(loadGuest)).then(() => { if (!sheetBack.classList.contains('open')) renderAll(); });
        return;
      }
      loadChannel(rest[i++]).then(() => idle(step, {timeout: 2000}));
    };
    idle(step, {timeout: 2000});
  }

  /* ── 작은 도구들 ─────────────────────────────────────── */
  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function fmtTime(t){
    if (!t) return '';
    const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
    if (!m) return t;
    let h = Number(m[1]) % 24, minNum = Number(m[2]);
    if (minNum >= 58 && h < 23) { h += 1; minNum = 0; }
    else if (minNum <= 2) { minNum = 0; }
    const min = String(minNum).padStart(2, '0');
    const ap = h >= 12 ? 'PM' : 'AM';
    let h12 = h % 12;
    if (h12 === 0 && ap === 'PM') h12 = 12;
    if (h12 === 0 && ap === 'AM') h12 = 12;
    return `${ap} ${h12}:${min}`;
  }
  /* 날짜 칩 — '2026-12-09' → '12/9 (수)' */
  function chipDate(d){
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
    if (!m) return d || '';
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const dow = ['일','월','화','수','목','금','토'][dt.getDay()] || '';
    return `${Number(m[2])}/${Number(m[3])} (${dow})`;
  }
  function fmtDur(d){
    if (!d) return '';
    const p = d.trim().split(':').map(Number);
    if (p.some(isNaN)) return d;
    if (p.length === 3) return p[0] > 0 ? `${p[0]}h ${p[1]}m` : `${p[1]}m`;
    if (p.length === 2) return p[0] === 0 ? `${p[1]}s` : `${p[0]}m`;
    return d;
  }
  function fmtUpdated(iso){
    if (!iso) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(iso);
    if (!m) return iso;
    return `${Number(m[2])}/${m[3]} ${m[4]}:${m[5]} 갱신`;
  }
  function customFallbackThumb(it){
    const lbl = KIND_LABEL[it.kind] || '일정';
    const col = KIND_COLOR[it.kind] || '#64C8F0';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180"><rect width="320" height="180" fill="#181c24"/><rect x="0" y="0" width="320" height="6" fill="${col}"/><text x="160" y="98" text-anchor="middle" fill="${col}" font-size="26" font-weight="800" font-family="sans-serif">${lbl}</text></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  function thumbSrc(it){
    /* 카드 썸네일은 `imgs[0]` 우선 — customImg 는 같은 사진의 중복 사본이거나(옛 저장분) 대표 아바타(v125) */
    if (it && it.isCustom) {
      const shots = memoShotsOf(it);
      if (shots.length) return shots[0];
    }
    if (it && it.customImg) return it.customImg;
    if (it && it.isCustom) return customFallbackThumb(it);
    if (it && it.manual && it.manualThumb) return it.manualThumb;
    if (it && it.thumb) return it.thumb;   /* 예고(placeholder) — 홀로덱스가 준 공식·트위터 이미지 */
    return `https://i.ytimg.com/vi/${encodeURIComponent(it.id)}/mqdefault.jpg`;
  }
  function ytUrlOf(it){
    if (it.isCustom) return it.url || '';
    if (it.manual && it.manualUrl) return it.manualUrl;
    if (it.url) return it.url;             /* 예고는 영상 대신 출처(공지·트윗) 링크를 연다 */
    return `https://www.youtube.com/watch?v=${encodeURIComponent(it.id)}`;
  }

  /* 카드로 쓰는 객체에 사진(imgs·customImg)을 붙여 돌려준다 — 가벼운 localStorage 값 위에 저장소 사진을 얹는다 */
  function hydrateCustom(obj){
    if (!obj || !obj.id) return obj;
    const ph = photoMap.get(obj.id);
    if (!ph || !ph.imgs || !ph.imgs.length) return obj;
    return Object.assign({}, obj, {imgs: ph.imgs, customImg: ''});
  }
  function getCustomItems(){
    const arr = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('custom_ev_')) {
        try {
          const obj = JSON.parse(localStorage.getItem(k) || 'null');
          if (obj && obj.id) arr.push(hydrateCustom(obj));
        } catch (e) {}
      }
    }
    return arr;
  }
  function allItems(){
    const memo = getCustomItems();
    const live = liveCustomVideos();
    let base;
    if (!live.length) {
      base = Array.from(S.items.values());
    } else {
      /* 직접 추가한 영상 — 유튜브 데이터에 같은 영상이 있으면 그 항목에 달력만 얹고,
         없으면 링크에서 만든 항목을 하나 더한다. */
      const rest = new Map(live.map(v => [v.id, v]));
      base = [];
      S.items.forEach((it, id) => {
        const v = rest.get(id);
        if (!v) { base.push(it); return; }
        rest.delete(id);
        base.push(manualAugmentItem(it, v));
      });
      rest.forEach(v => base.push(manualItem(v)));
    }
    return memo.length ? base.concat(memo) : base;
  }
  function findItemById(id){
    const v = customVideoById(id);
    const local = S.items.get(id);
    if (local) return v ? manualAugmentItem(local, v) : local;
    if (v) return manualItem(v);
    return getCustomItems().find(x => x.id === id);
  }

  function isWatched(id){ return localStorage.getItem('watched_' + id) === '1'; }
  function isTodo(id){ return localStorage.getItem('todo_' + id) === '1'; }
  function isStar(id){ return localStorage.getItem('star_' + id) === '1'; }
  function getMemo(id){ return localStorage.getItem('memo_' + id) || ''; }
  function getTs(id){ return localStorage.getItem('ts_' + id) || ''; }

  /* ── 방송 요약 — 직접 붙여넣기 · 피클에게 받은 요약 ───────────
     summary_<영상id> 에 JSON {text, updatedAt, source} 로 저장한다.
     드라이브 백업의 top-level summaries 에도 같이 담아 피클과 주고받는다. */
  const SUM_PREFIX = 'summary_';
  let sumMap = {};
  /* 이 앱이 직접 다루는 요약 필드 — 나머지 키는 새 버전이 실어 보낸 값으로 보고 그대로 들고 다닌다 */
  const SUM_KNOWN_KEYS = {text: 1, summary: 1, body: 1, updatedAt: 1, updated_at: 1, savedAt: 1, source: 1, title: 1, koTitle: 1};
  function sumExtras(v){
    const out = {};
    if (!v || typeof v !== 'object') return out;
    Object.keys(v).forEach(k => {
      if (SUM_KNOWN_KEYS[k]) return;
      if (v[k] === undefined) return;
      out[k] = v[k];
    });
    return out;
  }
  function normSummaryRec(v){
    if (v == null) return null;
    if (typeof v === 'string') {
      const t = v.trim();
      return t ? {text: t, updatedAt: '', source: '', title: '', koTitle: ''} : null;
    }
    if (typeof v !== 'object') return null;
    const raw = v.text != null ? v.text : (v.summary != null ? v.summary : (v.body != null ? v.body : ''));
    const text = String(raw || '').trim();
    /* 드라이브 요약에 선택적으로 실어 오는 한국어 제목(koTitle) — 없던 기록은 그대로 빈 값 */
    const koTitle = String(v.koTitle != null ? v.koTitle : '').trim();
    if (!text && !koTitle) return null;
    /* 모르는 필드(tags·rating·새 버전이 붙인 값 등)는 버리지 않고 그대로 살려 둔다 */
    return Object.assign(sumExtras(v), {
      text,
      updatedAt: String(v.updatedAt || v.updated_at || v.savedAt || ''),
      source: String(v.source || ''),
      title: String(v.title || ''),
      koTitle
    });
  }
  function parseSummaryRaw(raw){
    if (!raw) return null;
    try { return normSummaryRec(JSON.parse(raw)); } catch (e) { return normSummaryRec(raw); }
  }
  function loadSummaries(){
    sumMap = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.indexOf(SUM_PREFIX) !== 0) continue;
        const rec = parseSummaryRaw(localStorage.getItem(k));
        if (rec) sumMap[k.slice(SUM_PREFIX.length)] = rec;
      }
    } catch (e) { sumMap = {}; }
    return sumMap;
  }
  function summaryRec(id){ return sumMap[id] || null; }
  /* 화면에 보여줄 요약 — 내가 붙인 요약 → 기본 데이터 요약 순 */
  function summaryText(it){
    if (!it) return '';
    const rec = sumMap[it.id];
    if (rec && rec.text) return rec.text;
    return it.summary || '';
  }
  /* 화면에 보여줄 제목 — 내 드라이브 요약의 koTitle → 기본 데이터 koTitle → 원제목 */
  function itemTitle(it){
    if (!it) return '';
    const rec = sumMap[it.id];
    return (rec && rec.koTitle) || it.koTitle || it.title || '';
  }
  function setSummary(id, text, source){
    const prev = sumMap[id] || null;
    /* 요약을 다시 저장해도 그 기록에 실려 온 koTitle·title·모르는 필드는 그대로 둔다 */
    const rec = normSummaryRec(Object.assign(sumExtras(prev), {
      text: text,
      updatedAt: new Date().toISOString(),
      source: source || 'paste',
      title: (prev && prev.title) || '',
      koTitle: (prev && prev.koTitle) || ''
    }));
    if (!rec) return false;
    try { localStorage.setItem(SUM_PREFIX + id, JSON.stringify(rec)); } catch (e) { return false; }
    sumMap[id] = rec;
    scheduleSync();
    return true;
  }
  function clearSummary(id){
    try { localStorage.removeItem(SUM_PREFIX + id); } catch (e) {}
    delete sumMap[id];
    scheduleSync();
  }
  function localSummaries(){
    const out = {};
    Object.keys(sumMap).forEach(id => {
      const rec = sumMap[id];
      if (!rec || (!rec.text && !rec.koTitle)) return;
      const it = S.items.get(id);
      const row = Object.assign(sumExtras(rec), {
        text: rec.text || '',
        updatedAt: rec.updatedAt || '',
        source: rec.source || '',
        title: (it && (it.koTitle || it.title)) || rec.title || '',
        ch: (it && it.ch) || rec.ch || '',
        date: (it && it.date) || rec.date || ''
      });
      if (rec.koTitle) row.koTitle = rec.koTitle;   /* 없던 기록엔 키를 만들지 않는다 */
      out[id] = row;
    });
    return out;
  }
  function toggleWatched(id){
    if (isWatched(id)) localStorage.removeItem('watched_' + id);
    else { localStorage.setItem('watched_' + id, '1'); localStorage.removeItem('todo_' + id); }
    scheduleSync();
  }
  function toggleTodo(id){
    if (isTodo(id)) localStorage.removeItem('todo_' + id);
    else localStorage.setItem('todo_' + id, '1');
    scheduleSync();
  }
  function toggleStar(id){
    if (isStar(id)) localStorage.removeItem('star_' + id);
    else localStorage.setItem('star_' + id, '1');
    scheduleSync();
  }
  /* 시리즈 즐겨찾기 — 그룹 키(`${채널}::${시리즈}`)를 bg_fav_series 에 저장 (드라이브 백업 포함) */
  const FAV_SERIES_KEY = 'bg_fav_series';

  /* 시리즈 '고정 핀' — 즐겨찾기 ★(노랑)와 헷갈리지 않게 플랫한 인라인 SVG 핀 */
  function pinIcon(on){
    return '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" ' +
      'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M6.1 1.9h3.8"/>' +
      '<path d="M7 1.9v4.3L4.7 9.1h6.6L9 6.2V1.9"' + (on ? ' fill="currentColor" fill-opacity=".2"' : '') + '/>' +
      '<path d="M8 9.1v5"/>' +
      '</svg>';
  }
  function favSeries(){
    try {
      const a = JSON.parse(localStorage.getItem(FAV_SERIES_KEY) || '[]');
      return Array.isArray(a) ? a.filter(x => typeof x === 'string') : [];
    } catch (e) { return []; }
  }
  function toggleFavSeries(key){
    const a = favSeries();
    const i = a.indexOf(key);
    if (i >= 0) a.splice(i, 1); else a.push(key);
    try { localStorage.setItem(FAV_SERIES_KEY, JSON.stringify(a.slice(-400))); } catch (e) {}
    scheduleSync();
    return i < 0;
  }
  function parseTsSeconds(tok){
    const parts = tok.trim().split(':').map(Number);
    if (parts.some(isNaN)) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return null;
  }
  function extractHashtags(str){
    return (str || '').match(/#[0-9A-Za-z가-힣ぁ-んァ-ヶ一-龥_]+/g) || [];
  }
  /* ── 채널 꾸미기 — 별칭·색·유닛 연결 ─────────────────────
     기본 채널과 내 채널을 같은 방식으로 덮어쓴다(localStorage bg_ch_override → 드라이브 백업에도 포함). */
  const CH_OVR_KEY = 'bg_ch_override';
  let chOvr = {};
  function loadChannelOverrides(){
    try { chOvr = JSON.parse(localStorage.getItem(CH_OVR_KEY) || '{}') || {}; } catch (e) { chOvr = {}; }
    return chOvr;
  }
  function channelOverride(id){ return chOvr[id] || null; }

  function applyChannelOverride(id){
    const c = S.chMap[id] || S.channels.find(x => x.id === id);
    if (!c) return c;
    if (c._baseColor === undefined) {
      c._baseColor = c.color;
      c._baseName = c.name;
      c._baseIsUnit = !!c.isUnit;
      c._baseGroup = c.group || '';
      c._baseMembers = Array.isArray(c.members) ? c.members.slice() : null;
    }
    const ov = chOvr[id] || {};
    c.alias = ov.alias || '';
    c.color = ov.color || c._baseColor;
    c.isUnit = (ov.isUnit !== undefined) ? !!ov.isUnit : c._baseIsUnit;
    c.group = ov.group || c._baseGroup || '';
    c.members = Array.isArray(ov.members) ? ov.members.slice() : (c._baseMembers || []);
    return c;
  }
  function applyChannelOverrides(){ S.channels.forEach(c => applyChannelOverride(c.id)); }

  function saveChannelOverride(id, patch){
    const cur = Object.assign({}, chOvr[id] || {});
    if ('alias' in patch) { const a = String(patch.alias || '').trim().slice(0, 40); if (a) cur.alias = a; else delete cur.alias; }
    if ('color' in patch) { const cl = String(patch.color || ''); if (/^#[0-9a-f]{6}$/i.test(cl)) cur.color = cl.toLowerCase(); else delete cur.color; }
    if ('isUnit' in patch) { cur.isUnit = !!patch.isUnit; }
    if ('group' in patch) { const g = String(patch.group || '').trim().slice(0, 30); if (g) cur.group = g; else delete cur.group; }
    if ('members' in patch) { const m = (patch.members || []).filter(Boolean).slice(0, 20); if (m.length) cur.members = m; else delete cur.members; }
    if ('inUnitCal' in patch) { if (patch.inUnitCal === false) cur.inUnitCal = false; else delete cur.inUnitCal; }
    if ('unitScope' in patch) { if (patch.unitScope === false) cur.unitScope = false; else delete cur.unitScope; }
    if (Object.keys(cur).length) chOvr[id] = cur; else delete chOvr[id];
    try { localStorage.setItem(CH_OVR_KEY, JSON.stringify(chOvr)); } catch (e) {}
    applyChannelOverride(id);
    scheduleSync();
  }
  function resetChannelOverride(id){
    delete chOvr[id];
    try { localStorage.setItem(CH_OVR_KEY, JSON.stringify(chOvr)); } catch (e) {}
    applyChannelOverride(id);
    scheduleSync();
  }

  function shortName(c){
    if (!c) return '';
    if (isSubChannel(c)) return unitLabel(c);
    return (c.alias || SHORT_NAMES[c.id] || c.name) || '';
  }
  function tabName(c){ return (c && (c.alias || TAB_NAMES[c.id] || c.name)) || ''; }

  function isChannelOn(id){ return (S.fav || []).includes(id); }

  /* 이 채널을 볼 때 함께 보여줄 채널들 (유닛 달력은 설정된 멤버, 개인 채널은 UNIT_MEMBERS) */
  function unitOf(ch){
    const c = S.chMap[ch];
    if (c && isSubChannel(c) && Array.isArray(c.members) && c.members.length) return [ch].concat(c.members.filter(x => x !== ch));
    const base = (UNIT_MEMBERS[ch] || [ch]).slice();
    if (c && !isSubChannel(c) && c.group) {
      String(c.group).split(/\s*[·・|,]\s*/).forEach(tok => {
        const sub = subChannelOf(tok);
        if (sub && !base.includes(sub.id)) base.push(sub.id);
      });
    }
    return base;
  }
  /* 나를 유닛·그룹으로 지정한 채널들 */
  function linkedUnits(memberId){
    const out = new Set();
    S.channels.forEach(c => {
      if (c.id === memberId || !isSubChannel(c)) return;
      if (Array.isArray(c.members) && c.members.includes(memberId)) { out.add(c.id); return; }
      if (c.group) {
        const sub = channelByToken(c.group);
        if (sub && sub.id === memberId) out.add(c.id);
      }
    });
    return Array.from(out);
  }
  /* 채널별 '달력에 함께 보기' 설정 (기본 둘 다 켜짐, 끌 때만 저장)
     inUnitCal  : 유닛 달력에 이 라이버 포함
     unitScope  : 개인이 달력에 유닛 방송 포함 */
  function chPrefOn(id, key){
    const ov = chOvr[id];
    return !(ov && ov[key] === false);
  }
  function inUnitCalOn(id){ return chPrefOn(id, 'inUnitCal'); }
  function unitScopeOn(id){ return chPrefOn(id, 'unitScope'); }
  /* 이 채널을 볼 때 함께 보여줄 다른 채널들 — 꺼 둔 쪽은 빠진다 */
  function watchUnitIds(ch){
    const c = S.chMap[ch];
    if (c && isSubChannel(c)) {
      const out = new Set(unitOf(ch).slice(1).filter(id => inUnitCalOn(id)));
      // 이 유닛을 자기 유닛으로 두는 개인 채널도 유닛 달력에 함께 (채널별로 끌 수 있다)
      S.channels.forEach(pc => {
        if (pc.id === ch || isSubChannel(pc)) return;
        if (unitOf(pc.id).includes(ch) && inUnitCalOn(pc.id)) out.add(pc.id);
      });
      return Array.from(out);
    }
    if (!unitScopeOn(ch)) return [];
    const out = new Set();
    unitOf(ch).forEach(id => { if (id !== ch) out.add(id); });
    linkedUnits(ch).forEach(id => out.add(id));
    return Array.from(out);
  }
  /* ── 유닛/서브 채널 (개인 채널이 아닌 달력들) ─────────────
     이름은 공식 표기(c.unit)를 쓰고, 내가 별칭을 정했으면 별칭이 먼저다.
     링크로 추가한 내 채널도 '유닛·그룹 달력'으로 지정하면 여기에 들어온다. */
  function subChannels(){
    return S.channels.filter(isSubChannel);
  }
  function isSubChannel(c){
    if (!c) return false;
    if (c.custom) return !!c.isUnit;   // 내 채널 중 유닛 달력으로 켜 둔 것
    return c.id !== 'collab' && !isPersonal(c.id);
  }
  function normKey(s){ return String(s == null ? '' : s).toLowerCase().replace(/[\s·・.,|/()\[\]-]/g, ''); }
  function subChannelOf(tok){
    const n = normKey(tok);
    if (!n) return null;
    const pool = subChannels();
    return pool.find(c => normKey(c.alias) === n)
        || pool.find(c => normKey(c.unit) === n)
        || pool.find(c => normKey(c.name) === n)
        || pool.find(c => normKey(SHORT_NAMES[c.id]) === n)
        || null;
  }
  /* 유닛 이름·내가 정한 그룹 이름을 실제 채널로 찾는다 (개인 채널도 포함) */
  function channelByToken(tok){
    const n = normKey(tok);
    if (!n) return null;
    const sub = subChannelOf(tok);   // 유닛 달력을 먼저
    if (sub) return sub;
    return S.channels.find(c => normKey(c.alias) === n)
        || S.channels.find(c => normKey(c.name) === n)
        || S.channels.find(c => normKey(SHORT_NAMES[c.id]) === n)
        || null;
  }
  function unitLabel(c){
    if (!c) return '';
    if (c.alias) return c.alias;
    if (c.custom) return c.name || '';   // 내 채널은 달력·칩에 채널 이름만 쓴다 (그룹은 뱃지)
    return c.unit || c.name || '';
  }
  function unitTokensOf(c){
    if (!c) return [];
    if (c.group) {
      return String(c.group).split(/\s*[·・|,]\s*/).map(s => s.trim()).filter(tok => !!subChannelOf(tok));
    }
    return subChannels().filter(u => u.id !== c.id && (unitOf(c.id) || []).includes(u.id)).map(unitLabel);
  }
  /* 지금 켜 둔 라이버들과 이어진 유닛 달력부터, 그 뒤에 나머지 유닛 달력 */
  function relatedSubChannels(mine){
    const pool = subChannels().filter(u => !S.fav.includes(u.id));
    if (!pool.length) return [];
    const want = new Set();
    (mine || []).forEach(c => unitTokensOf(c).forEach(tok => { const sub = subChannelOf(tok); if (sub) want.add(sub.id); }));
    if (S.curCh && S.curCh !== 'all' && !isPersonal(S.curCh) && S.curCh !== 'collab') want.add(S.curCh);
    return pool.filter(u => want.has(u.id)).concat(pool.filter(u => !want.has(u.id)));
  }

  function matchItem(it){
    const targets = Array.isArray(it.targets) ? it.targets : null;
    if (S.curCh === 'all') {
      // 전체: 켜둔 채널(내 최애)의 영상 + 그 채널들이 엮인 유닛·합방만
      if (isChannelOn(it.ch)) return true;
      if (targets && targets.some(isChannelOn)) return true;
      const meta = S.chMap[it.ch];
      if (meta && meta.isUnit && Array.isArray(meta.members) && meta.members.some(isChannelOn)) return true;
      if (meta && meta.group) {
        const sub = channelByToken(meta.group);
        if (sub && isChannelOn(sub.id)) return true;
      }
      const related = Array.from(CATALOG_LIVER_IDS).filter(pid => unitOf(pid).includes(it.ch));
      if (related.some(isChannelOn)) return true;
      if (Array.isArray(it.guests) && it.guests.some(isChannelOn)) return true;
      return false;
    }
    if (targets && targets.includes(S.curCh)) return true;   // 직접 추가한 영상을 이 달력에도
    const list = [S.curCh].concat(watchUnitIds(S.curCh));
    if (list.includes(it.ch)) return true;
    if (it.ch === S.curCh) return true;
    if (watchUnitIds(S.curCh).includes(it.ch)) return true;   // 이 채널과 함께 보기로 한 유닛 채널
    if (Array.isArray(it.guests) && it.guests.includes(S.curCh)) return true;
    return false;
  }
  function chObj(it){
    return S.chMap[it.ch] || {id: it.ch, name: it.ch, color: '#64C8F0', emoji: ''};
  }
  /* 내가 정한 라이버 순서(내 최애 순서) — 작을수록 대표 */
  function chRank(id){
    const i = S.fav.indexOf(id);
    if (i >= 0) return i;
    const j = S.channels.findIndex(c => c.id === id);
    return 500 + (j < 0 ? 999 : j);
  }
  /* 같은 날 여러 라이버가 겹치면 우선순위가 가장 앞선 라이버의 방송이 대표 썸네일 */
  function coverOf(list){
    if (!list || !list.length) return null;
    return list.slice().sort((a, b) => {
      const ra = chRank(a.ch), rb = chRank(b.ch);
      if (ra !== rb) return ra - rb;
      const da = a.status === 'done' ? 0 : 1, db = b.status === 'done' ? 0 : 1;
      if (da !== db) return da - db;
      return String(b.date || '').localeCompare(String(a.date || ''));
    })[0];
  }
  function guestDisplayName(g){
    const cid = (LIVER_DICT.keyToCh && LIVER_DICT.keyToCh.get(g)) || g;
    const ch = S.chMap[cid];
    if (ch) return tabName(ch);
    if (TAB_NAMES[cid]) return TAB_NAMES[cid];
    const lv = LIVER_DICT.loaded ? (LIVER_DICT.liverByKey.get(g) || LIVER_DICT.liverByKey.get(LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(g))) : null;
    if (lv) return lv.ko || lv.ja || g;
    return SHORT_NAMES[cid] || SHORT_NAMES[g] || g;
  }
  function collabLiversOf(it){
    if (!it) return [];
    const seen = new Set();
    const out = [];
    const addKey = (raw) => {
      if (!raw) return;
      const cid = (LIVER_DICT.keyToCh && LIVER_DICT.keyToCh.get(raw)) || raw;
      const lkey = (LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(cid)) || raw;
      if (seen.has(cid) || seen.has(lkey)) return;
      seen.add(cid);
      seen.add(lkey);
      const name = guestDisplayName(raw);
      if (name && !out.includes(name)) out.push(name);
    };
    if (it.ch && it.ch !== 'collab') {
      seen.add(it.ch);
      const ownKey = LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(it.ch);
      if (ownKey) seen.add(ownKey);
    }
    if (Array.isArray(it.guests)) it.guests.forEach(addKey);
    const title = String(it.title || '');
    if (title && LIVER_DICT.loaded) {
      for (let i = 0; i < LIVER_DICT.livers.length; i++) {
        const lv = LIVER_DICT.livers[i];
        if (!lv._jaBase) continue;
        if (seen.has(lv.key)) continue;
        const cid = LIVER_DICT.keyToCh && LIVER_DICT.keyToCh.get(lv.key);
        if (cid && seen.has(cid)) continue;
        const hit = lv._jaRe ? lv._jaRe.test(title) : (lv._jaBase.length >= 3 && title.indexOf(lv._jaBase) >= 0);
        if (hit) addKey(lv.key);
      }
    }
    return out;
  }
  function chLabel(it){
    const searching = !!(S.query && S.query.trim());
    if (it.ch === 'collab') {
      const cols = collabLiversOf(it);
      if (cols.length) return '콜라보 · ' + cols.slice(0, searching ? 3 : 2).join(', ') + (searching && cols.length > 3 ? ` 외 ${cols.length - 3}` : '');
    }
    const base = it.chName || shortName(chObj(it)) || TAB_NAMES[it.ch] || SHORT_NAMES[it.ch] || it.ch;
    if (S.curCh && S.curCh !== 'all' && it.ch !== S.curCh && Array.isArray(it.guests) && it.guests.includes(S.curCh)) {
      const gn = TAB_NAMES[S.curCh] || SHORT_NAMES[S.curCh] || S.curCh;
      return `${base} · ${gn} 출연`;
    }
    if (searching) {
      const cols = collabLiversOf(it);
      if (cols.length) {
        return `${base} · ${cols.slice(0, 3).join(', ')}${cols.length > 3 ? ` 외 ${cols.length - 3}` : ''}`;
      }
    }
    return base;
  }

  function isShort(it){
    if (it.manual && it.manualShort) return true;
    const t = (it.title || '').toLowerCase();
    if (t.includes('#short')) return true;
    const p = (it.duration || '').split(':').map(Number);
    return p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) && (p[0] * 60 + p[1]) <= 65;
  }
  /* 클립 — 공식 채널이 올린 切り抜き(키리누키) 영상·kind:'clip' 짧은 하이라이트.
     '쇼츠 숨김' 스위치 하나로 쇼츠와 같이 접힌다 (v116). */
  function isPerfCover(it){
    /* 【演奏切り抜き】 한 곡 완곡 연주 커버 — 演奏切り抜き라도 65초(쇼츠 기준)를 넘으면 클립이 아니다 (v2.2.20) */
    if (!/演奏切り抜き|演奏切抜き/.test(it.title || '')) return false;
    const p = (it.duration || '').split(':').map(Number);
    return p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) && (p[0] * 60 + p[1]) > 65;
  }
  function isClip(it){
    if (it.kind === 'clip' || it.manualClip) return true;
    if (isPerfCover(it)) return false;
    return /切り抜き|きりぬき|切りぬき/.test(it.title || '');
  }
  /* 쇼츠·클립을 함께 접는 판별 — 방송 달력·연 달력·시리즈 공통 */
  function isShortOrClip(it){ return isShort(it) || isClip(it); }
  function isUpcoming(it){
    if (it.manual) return !it.isCustom && !it.duration && it.date && it.date > TODAY;   // 직접 추가한 영상은 지난 날짜를 '예정'으로 두지 않는다
    return !it.isCustom && !it.duration && it.date && it.date >= TODAY;
  }

  /* ── 태그 ────────────────────────────────────────────────
     자동 태그: 제목 키워드(노래·잡담·게임·콜라보·멘겐) + 시리즈 이름(extractSeriesKey).
     내가 상세 화면에서 고친 태그가 있으면 그것만 쓴다.
     내 태그는 tags 맵({영상id: [태그…]})으로 localStorage(bg_tags)와
     드라이브 백업(archive-backup.json)의 tags 에 함께 담긴다. */
  const TAG_KEY = 'bg_tags';
  const CAT_ORDER = ['song', 'talk', 'game', 'collab', 'mengen'];
  const BASE_LABELS = CAT_ORDER.map(k => CAT_LABEL[k]);
  const BASE_KEY = {};
  CAT_ORDER.forEach(k => { BASE_KEY[CAT_LABEL[k]] = k; });
  const UNIT_CH_IDS = ['oriens', 'rofmao', 'vdlz', 'rhyzygy', 'chronoir', 'seitokai', 'voltaction', 'speciale', 'skm', 'splare'];

  function normTagKey(s){ return String(s == null ? '' : s).toLowerCase().replace(/[\s·・.,|/()\[\]{}【】『』「」\-_～~!?！？]/g, ''); }
  /* 기본 태그 순서대로 정렬하고, 같은 태그·빈 태그를 걸러낸다 */
  function orderTags(arr){
    const base = [], extra = [];
    (arr || []).forEach(t => { if (BASE_KEY[t]) base.push(t); else extra.push(t); });
    base.sort((a, b) => CAT_ORDER.indexOf(BASE_KEY[a]) - CAT_ORDER.indexOf(BASE_KEY[b]));
    return base.concat(extra).filter((t, i, a) => a.indexOf(t) === i);
  }
  function normTagList(arr){
    const out = [];
    (Array.isArray(arr) ? arr : []).forEach(x => {
      const v = String(x == null ? '' : x).trim().replace(/^#+/, '').slice(0, 20);
      if (v && !out.includes(v) && out.length < 12) out.push(v);
    });
    return orderTags(out);
  }
  let tagMap = null;
  function loadTags(force){
    if (tagMap && !force) return tagMap;
    let o = null;
    try { o = JSON.parse(localStorage.getItem(TAG_KEY) || '{}'); } catch (e) { o = null; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) o = {};
    const out = {};
    Object.keys(o).forEach(id => {
      if (!Array.isArray(o[id])) return;
      out[id] = normTagList(o[id]);   // 빈 배열은 '태그 없음'으로 내가 정했다는 뜻
    });
    tagMap = out;
    return tagMap;
  }
  function saveTagMap(silent){
    try { localStorage.setItem(TAG_KEY, JSON.stringify(tagMap || {})); } catch (e) { console.warn('tag save fail', e); }
    if (!silent) scheduleSync();
  }
  function getUserTags(id){ const m = loadTags(); return Array.isArray(m[id]) ? m[id].slice() : null; }
  function setUserTags(id, arr){
    const m = loadTags();
    m[id] = normTagList(arr);
    saveTagMap();
    return m[id];
  }
  function clearUserTags(id){
    const m = loadTags();
    delete m[id];
    saveTagMap();
  }
  function userTagCount(){ return Object.keys(loadTags()).length; }

  /* 아사카츠(아침방송) 표기 — 일본어 朝活 계열과 한국어 니치아사·아침방송을 한 묶음으로 본다.
     분류·시리즈 묶기·검색이 같은 기준을 쓰도록 한 곳에 둔다. */
  const ASAKATSU_RE = /朝活|朝カツ|朝雑談|朝配信|朝枠|ニチアサ|아사카츠|니치아사|아침\s*방송|아침\s*잡담|아침\s*활동/i;
  /* 제목 키워드·정규식·시리즈 제외 단어 (data/tag-rules.json) */
  let CAT_KW = {mengen: [], song: [], talk: [], game: [], collab: []};
  let CAT_RE = {song: [], talk: [], game: [], collab: [], mengen: []};
  let SERIES_JUNK_NORM = new Set();
  async function loadTagRules(){
    try {
      const res = await fetch('data/tag-rules.json', {cache: 'no-store'});
      if (!res.ok) return;
      const d = await res.json();
      if (d.catKw) CAT_KW = d.catKw;
      if (d.catRe) {
        const nextRe = {};
        Object.keys(d.catRe).forEach(k => {
          nextRe[k] = (d.catRe[k] || []).map(p => new RegExp(p));
        });
        CAT_RE = nextRe;
      }
      if (Array.isArray(d.seriesJunk)) SERIES_JUNK_NORM = new Set(d.seriesJunk.map(normTagKey));
      autoTagCache.clear();
    } catch (e) {}
  }

  const autoTagCache = new Map();
  function baseTagsOf(it){
    const t = ((it.title || '') + ' ' + (it.koTitle || '')).toLowerCase();
    const hit = c => (CAT_KW[c] || []).some(k => t.includes(k)) || (CAT_RE[c] || []).some(re => re.test(t));
    const has = {};
    CAT_ORDER.forEach(c => { has[c] = hit(c); });
    // 멤버십 전용(UUMO)에서 온 영상은 제목에 표기가 없어도 멘겐으로 둔다
    if (it.mengen === true || it.src === 'mo') has.mengen = true;
    const chMeta = S.chMap[it.ch];
    const isUnitCh = UNIT_CH_IDS.includes(it.ch) || !!(chMeta && chMeta.isUnit);
    if (it.ch === 'collab' || (Array.isArray(it.guests) && it.guests.length > 0) || (isUnitCh && !has.mengen)) has.collab = true;
    /* 아침 인사(おはよう)만으로는 잡담으로 묶지 않는다 — 새벽·밤 게임 방송 오탐 방지.
       아침 시간대(04:00~11:59)이거나 雑談·朝 표기가 함께 있을 때만 보조로 쓴다. */
    if (!has.talk && /おはよう|오하요/.test(t)) {
      const hh = Number(String(it.time || '').slice(0, 2));
      const morningTime = String(it.time || '').length >= 2 && hh >= 4 && hh <= 11;
      if (morningTime || /雑談|ざつだん|朝/.test(t)) has.talk = true;
    }
    /* 단독 아사카츠(朝活 · 니치아사) — 제목에 콜라보 얘기가 잠깐 나온 것만으로는 합방으로 묶지 않는다.
       게스트가 있거나 · 유닛 채널이거나 · 실제 합방 표기(オフコラボ · w/ · × · 합방 · コラボ配信)일 때만 콜라보. */
    if (has.collab && it.ch !== 'collab' && !(Array.isArray(it.guests) && it.guests.length) && !isUnitCh) {
      const raw = (it.title || '') + ' ' + (it.koTitle || '');
      const asakatsu = ASAKATSU_RE.test(raw);
      const realCollab = /オフコラボ|コラボ配信|합방|\bw\s*\//i.test(raw) || /×/.test(raw);
      if (asakatsu && !realCollab) has.collab = false;
    }
    // 내용 태그가 하나도 안 잡히면 게임(멤버십·내 채널은 잡담)으로 둔다
    if (!has.song && !has.talk && !has.game && !has.collab) has[has.mengen || it.isCustomCh ? 'talk' : 'game'] = true;
    return CAT_ORDER.filter(c => has[c]).map(c => CAT_LABEL[c]);
  }

  /* 시리즈 이름도 태그로 — 같은 이름이 2번 이상 나오는 것만 진짜 시리즈다 */
  const BASE_NORM = new Set(BASE_LABELS.map(normTagKey));
  const CH_NAME_STATIC = ['にじさんじ', '니지산지', 'nijisanji', 'nijisanji en', 'anycolor', 'にじさんじen'];
  let chNameNormCache = { n: -1, set: null };
  function channelNameNorms(){
    if (chNameNormCache.n === S.channels.length && chNameNormCache.set) return chNameNormCache.set;
    const set = new Set(CH_NAME_STATIC.map(normTagKey));
    S.channels.forEach(c => {
      [c.name, c.unit, c.alias, SHORT_NAMES[c.id], TAB_NAMES[c.id], c.id].forEach(v => { if (v) set.add(normTagKey(v)); });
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
      const nk = normTagKey(k);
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
    const n = normTagKey(k);
    if (n.length < 2) return '';
    if (BASE_NORM.has(n) || SERIES_JUNK_NORM.has(n) || channelNameNorms().has(n)) return '';
    const entry = seriesFreqMap()[n];
    if (!entry || entry.count < 2) return '';
    return entry.best || k;
  }
  function autoTags(it){
    if (it.isCustom) return [CAT_LABEL[it.kind === 'mengen' ? 'mengen' : 'talk']];
    const key = it.id + '|' + (it.title || '') + '|' + (it.koTitle || '');
    let base = autoTagCache.get(key);
    if (!base) {
      base = baseTagsOf(it);
      if (autoTagCache.size > 4000) autoTagCache.clear();
      autoTagCache.set(key, base);
    }
    const s = seriesTagOf(it);
    return s ? base.concat([s]) : base.slice();
  }
  /* 화면에 보여줄 태그 — 내가 고친 태그가 있으면 그것, 없으면 자동 태그 (Setlist 있으면 '노래' 포함) */
  function getTags(it){
    const mine = getUserTags(it.id);
    const out = mine ? mine.slice() : autoTags(it);
    if (!it.isCustom && hasSetlist(it) && !out.includes(CAT_LABEL.song)) {
      out.unshift(CAT_LABEL.song);
    }
    return out;
  }
  /* 분류 필터(노래·잡담·게임·콜라보·멘겐)에 쓰는 기본 태그 키 */
  function tagKeysOf(it){
    const keys = new Set();
    getTags(it).forEach(t => {
      const k = BASE_KEY[t] || BASE_KEY[String(t).replace(/\s*[（(][^)）]*[)）]\s*$/, '').trim()];
      if (k) keys.add(k);
    });
    return keys;
  }
  function tagBadgesHtml(tags){
    return (tags || []).map(t => `<span class="tag ${BASE_KEY[t] ? 'cat' : 'ser'}">${esc(t)}</span>`).join('');
  }
  /* 상세 화면의 인라인 태그 편집 박스 */
  let tagEditOpenId = '';
  let tagFocusNext = false;
  function tagEditBoxHtml(it, tags, isMine){
    const base = CAT_ORDER.map(k => {
      const on = tags.includes(CAT_LABEL[k]);
      return `<button type="button" class="tagchip${on ? ' on' : ''}" data-tag-base="${k}" aria-pressed="${on ? 'true' : 'false'}">${esc(CAT_LABEL[k])}</button>`;
    }).join('');
    const extraHtml = tags.filter(t => !BASE_KEY[t]).map(t =>
      `<span class="tagchip extra">${esc(t)}<button type="button" class="tagchip-x" data-tag-del="${esc(t)}" aria-label="${esc(t)} 빼기">×</button></span>`
    ).join('');
    return `<div class="tag-edit-box" id="tagEditBox">` +
      `<h4>태그 수정 <small>${isMine ? '내가 고친 태그' : '자동 태그'}</small></h4>` +
      `<div class="tag-row">${base}</div>` +
      (extraHtml ? `<div class="tag-row">${extraHtml}</div>` : '') +
      `<div class="tag-add-row">` +
        `<input type="text" id="tagInput" class="f-in sm" placeholder="태그 직접 추가 (예: 아사카츠, 기념)" maxlength="20" enterkeyhint="done" autocomplete="off">` +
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

  function extractSeriesKey(it){
    const raw = (it.title || '').trim();
    // 멤버 한정·멘겐은 제목이 달라도 한 시리즈로 묶는다
    if (it.mengen === true || it.src === 'mo') return '멘겐';
    if (/メン限|メンバー限定|メンバーシップ限定|メンバーシップ|멘겐|멤버십\s*한정|멤버\s*한정|멤버한정/.test(raw)) return '멘겐';
    if (ASAKATSU_RE.test(raw)) return '아사카츠 (아침방송)';
    const m = /^(?:[#＃]?\d+|最終回|第?\d+[話回]|part\.?\s*\d+)?\s*【([^】]+)】/i.exec(raw);
    if (m) {
      const k = m[1]
        .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
        .replace(/[#＃]\s*[0-9]+.*/g, '')
        .replace(/[（(][^)）]*[)）]/g, '')
        .replace(/^[#＃]+/, '')
        .replace(/[\s|]+$/g, '')
        .trim();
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
    // #にじクアドラ 는 게임별 대회라 안쪽 게임 표기가 있으면 그 게임 시리즈로 묶는다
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

  /* ── 한·일 검색 동의어 묶음 (v105) ───────────────────
     같은 묶음 안의 단어는 어느 쪽으로 검색해도 다 걸린다.
       · '아사카츠' 로 검색 → 朝活 · ニチアサ · 아침방송 방송까지
       · '잡담' 으로 검색 → 자츠단 · 雑談 · ざつだん 까지
     공백은 빼고 비교한다('아침 활동' = '아침활동'). */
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

  /* ── 검색창에 유튜브 주소를 붙여넣어도 그 영상만 (v2.2.18) ─────────────
     youtube.com/watch?v=… · youtu.be/… · /shorts/… · /live/… · /embed/… · ?si=… 모두 */
  function ytVideoIdOf(q){
    const s = String(q || '').trim();
    if (!s) return '';
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    const m = s.match(/(?:youtu\.be\/|[?&]v=|youtube\.com\/(?:shorts|live|embed|v)\/|\/v\/)([A-Za-z0-9_-]{11})/i);
    return m ? m[1] : '';
  }

  /* ── 가타카나 → 한글 음차 (v2.2.18) ─────────────
     'ホシアイ' → '호시아이', 'アイドル' → '아이돌'. 일본어 제목·가수를 한글로 쳐도 걸리게.
     ㆍン 은 앞 글자 받침(ㄴ/ㅇ)으로 붙인다 — 'レオン' 을 '레온'·'레옹' 둘 다 허용 */
  const KANA_BASE = {
    'ア':'아','イ':'이','ウ':'우','エ':'에','オ':'오','カ':'카','キ':'키','ク':'쿠','ケ':'케','コ':'코',
    'サ':'사','シ':'시','ス':'스','セ':'セ','ソ':'소','タ':'타','チ':'치','ツ':'츠','テ':'테','ト':'토',
    'ナ':'나','ニ':'니','ヌ':'누','ネ':'네','ノ':'노','ハ':'하','ヒ':'히','フ':'후','ヘ':'헤','ホ':'호',
    'マ':'마','ミ':'미','ム':'무','メ':'메','モ':'モ','ヤ':'야','ユ':'유','ヨ':'요','ラ':'라','リ':'리',
    'ル':'루','レ':'레','ロ':'로','ワ':'와','ヲ':'오','ヰ':'이','ヱ':'에','ガ':'가','ギ':'기','グ':'구',
    'ゲ':'게','ゴ':'고','ザ':'자','ジ':'지','ズ':'즈','ゼ':'제','ゾ':'조','ダ':'다','ヂ':'지','ヅ':'즈',
    'デ':'데','ド':'도','バ':'바','ビ':'비','ブ':'부','ベ':'베','ボ':'보','パ':'파','ピ':'피','プ':'푸',
    'ペ':'페','ポ':'포','ヴ':'부','ァ':'아','ィ':'이','ゥ':'우','ェ':'에','ォ':'오','ャ':'야','ュ':'유',
    'ョ':'요','ヮ':'와','ヵ':'카','ヶ':'케','ヂ':'지','ヽ':'','ヾ':'',
    'あ':'아','い':'이','う':'우','え':'에','お':'오','か':'카','き':'키','く':'쿠','け':'케','こ':'코',
    'さ':'사','し':'시','す':'스','せ':'세','そ':'소','た':'타','ち':'치','つ':'츠','て':'테','と':'토',
    'な':'나','に':'니','ぬ':'누','ね':'네','の':'노','は':'하','ひ':'히','ふ':'후','へ':'헤','ほ':'호',
    'ま':'마','み':'미','む':'무','め':'메','も':'모','や':'야','ゆ':'유','よ':'요','ら':'라','り':'리',
    'る':'루','れ':'레','ろ':'로','わ':'와','を':'오','が':'가','ぎ':'기','ぐ':'구','げ':'게','ご':'고',
    'ざ':'자','じ':'지','ず':'즈','ぜ':'제','ぞ':'조','だ':'다','ぢ':'지','づ':'즈','で':'데','ど':'도',
    'ば':'바','び':'비','ぶ':'부','べ':'베','ぼ':'보','ぱ':'파','ぴ':'피','ぷ':'푸','ぺ':'페','ぽ':'포',
    'ぁ':'아','ぃ':'이','ぅ':'우','ぇ':'에','ぉ':'오','ゃ':'야','ゅ':'유','ょ':'요','ゔ':'부'
  };
  const KANA_DIGRAPH = {
    'キャ':'캬','キュ':'큐','キョ':'쿄','シャ':'샤','シュ':'슈','ショ':'쇼','チャ':'차','チュ':'추','チョ':'초',
    'ニャ':'냐','ニュ':'뉴','ニョ':'뇨','ヒャ':'햐','ヒュ':'휴','ヒョ':'효','ミャ':'먀','ミュ':'뮤','ミョ':'묘',
    'リャ':'랴','リュ':'류','リョ':'료','ギャ':'갸','ギュ':'규','ギョ':'교','ジャ':'자','ジュ':'주','ジョ':'조',
    'ビャ':'뱌','ビュ':'뷰','ビョ':'뵤','ピャ':'퍄','ピュ':'퓨','ピョ':'표','ファ':'파','フィ':'피','フェ':'페',
    'フォ':'포','ティ':'티','ディ':'디','デュ':'듀','トゥ':'투','ドゥ':'두','ツィ':'치','ウィ':'위','ウェ':'웨',
    'ウォ':'워','シェ':'셰','ジェ':'제','チェ':'체','ツェ':'체','スィ':'시','ズィ':'지','ヴァ':'바','ヴィ':'비',
    'ヴェ':'베','ヴォ':'보','きゃ':'캬','きゅ':'큐','きょ':'쿄','しゃ':'샤','しゅ':'슈','しょ':'쇼',
    'ちゃ':'차','ちゅ':'추','ちょ':'초','にゃ':'냐','にゅ':'뉴','にょ':'뇨','りゃ':'랴','りゅ':'류','りょ':'료',
    'じゃ':'자','じゅ':'주','じょ':'조','びゃ':'뱌','びゅ':'뷰','びょ':'뵤','ぴゃ':'퍄','ぴゅ':'퓨','ぴょ':'표'
  };
  function _addCoda(ch, jong){
    const code = String(ch || '').charCodeAt(0) - 0xAC00;
    if (!(code >= 0 && code < 11172)) return '';
    if (code % 28) return '';
    return String.fromCharCode(0xAC00 + Math.floor(code / 28) * 28 + jong);
  }
  function _kanaConv(src, jong){
    const s = String(src || '');
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const two = s.slice(i, i + 2);
      if (KANA_DIGRAPH[two]) { out += KANA_DIGRAPH[two]; i++; continue; }
      const c = s[i];
      if (c === 'ン' || c === 'ん') {
        const t = _addCoda(out.slice(-1), jong);
        out = t ? out.slice(0, -1) + t : out + (jong === 4 ? '은' : '응');
        continue;
      }
      if (c === 'ッ' || c === 'っ' || c === 'ー' || c === '・' || c === 'ｰ') continue;
      out += (KANA_BASE[c] != null ? KANA_BASE[c] : c);
    }
    return out;
  }
  const _kanaCache = new Map();
  function kanaToHangul(src){
    const s = String(src || '');
    if (!/[\u3040-\u30ff]/.test(s)) return s;
    const hit = _kanaCache.get(s);
    if (hit != null) return hit;
    const v = _kanaConv(s, 4);
    if (_kanaCache.size > 4000) _kanaCache.clear();
    _kanaCache.set(s, v);
    return v;
  }
  /* ル 로 끝나는 말은 받침 ㄹ 로도 적는다 — 'アイドル' → '아이돌'(기본 변환은 '아이도루') */
  function kanaToHangulCoda(src){
    const s = String(src || '');
    if (!/[\u3040-\u30ff]/.test(s)) return s;
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const two = s.slice(i, i + 2);
      if (KANA_DIGRAPH[two] && two !== 'ル') { out += KANA_DIGRAPH[two]; i++; continue; }
      const c = s[i];
      if (c === 'ル' || c === 'る') {
        const t = _addCoda(out.slice(-1), 8);
        if (t) { out = out.slice(0, -1) + t; continue; }
        out += '루';
        continue;
      }
      out += (KANA_BASE[c] != null ? KANA_BASE[c] : c);
    }
    return out;
  }
  function kanaToHangulAlt(src){
    const s = String(src || '');
    if (!/[\u3040-\u30ff]/.test(s)) return s;
    return _kanaConv(s, 21);
  }
  /* 한글 음차 비교를 느슨하게 — 받침 ㄴ/ㅇ 과 ㅗ/ㅛ · ㅓ/ㅕ · ㅏ/ㅑ · ㅜ/ㅠ · ㅔ/ㅖ 를 같은 것으로 본다 */
  const _JUNG_SAME = {0:2,2:0,4:6,6:4,5:7,7:5,8:12,12:8,13:17,17:13,1:3,3:1};
  function hangulLoose(s){
    let out = '';
    const src = String(s || '');
    for (let i = 0; i < src.length; i++) {
      const code = src.charCodeAt(i) - 0xAC00;
      if (!(code >= 0 && code < 11172)) { out += src[i]; continue; }
      let cho = Math.floor(code / 588), jung = Math.floor((code % 588) / 28), jong = code % 28;
      if (_JUNG_SAME[jung] != null) jung = _JUNG_SAME[jung];
      if (jong === 4) jong = 21;            /* 받침 ㄴ = ㅇ (레온 = 레옹) */
      out += String.fromCharCode(0xAC00 + (cho * 21 + jung) * 28 + jong);
    }
    return out;
  }
  const _looseCache = new Map();
  function hangulLooseCached(s){
    const k = String(s || '');
    const hit = _looseCache.get(k);
    if (hit != null) return hit;
    const v = hangulLoose(k);
    if (_looseCache.size > 4000) _looseCache.clear();
    _looseCache.set(k, v);
    return v;
  }
  let SEARCH_SYN_NORM = SEARCH_SYN_GROUPS.map(g => g.map(squeezeQ));
  let SEARCH_SYN_EXTRA_NORM = SEARCH_SYN_EXTRA.map(([k, v]) => [k.map(squeezeQ), v.map(squeezeQ)]);
  let searchTermsCache = { q: null, terms: [] };
  async function loadSearchSynonyms(){
    try {
      const res = await fetch('data/search-synonyms.json', {cache: 'no-store'});
      if (!res.ok) return;
      const d = await res.json();
      if (Array.isArray(d.groups)) SEARCH_SYN_NORM = d.groups.map(g => (g || []).map(squeezeQ));
      if (Array.isArray(d.extra)) SEARCH_SYN_EXTRA_NORM = d.extra.map(([k, v]) => [(k || []).map(squeezeQ), (v || []).map(squeezeQ)]);
      searchTermsCache = { q: null, terms: [] };
    } catch (e) {}
  }
  /* 검색어 → 그 검색어가 속한 묶음의 모든 표현(공백 제거). 묶음에 없으면 검색어 하나만 */
  function searchTermsOf(q){
    const nq = squeezeQ(q);
    if (!nq) return [];
    const out = [nq];
    /* 묶음 안의 한 표현이 검색어를 '포함'하면 그 묶음 전체로 넓힌다
       ('요네즈' → 米津玄師, '호시노' → 星野源 …). 짧은 검색어 하나로도 걸리게 (v2.2.18) */
    const hitGroup = (arr) => arr.some(t => t && t.indexOf(nq) >= 0);
    SEARCH_SYN_NORM.forEach(g => {
      if (!hitGroup(g)) return;
      g.forEach(t => { if (t && out.indexOf(t) < 0) out.push(t); });
    });
    SEARCH_SYN_EXTRA_NORM.forEach(([k, v]) => {
      if (!hitGroup(k)) return;
      v.forEach(t => { if (t && out.indexOf(t) < 0) out.push(t); });
    });
    /* 라이버 사전 연동 — '카이다', '히바치', '트라우트'처럼 한글 성·이름으로 검색해도 일본어/영문 원문까지 같이 찾는다 */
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
  function searchTermsCached(q){
    if (searchTermsCache.q === q) return searchTermsCache.terms;
    searchTermsCache = { q: q, terms: searchTermsOf(q) };
    return searchTermsCache.terms;
  }
  /* hay(제목·태그·요약·메모 …)에 검색어나 그 동의어가 걸리는지 */
  function hitSearch(hay, terms){
    if (!terms || !terms.length) return true;
    const low = String(hay || '').toLowerCase();
    if (terms.some(t => low.indexOf(t) >= 0)) return true;
    const sq = squeezeQ(low);
    if (terms.some(t => sq.indexOf(t) >= 0)) return true;
    /* 한글로 친 검색어가 일본어(가타카나) 제목·가수에 걸리게 — 음차 변환 후 느슨 비교 (v2.2.18) */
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

  /* ── 필터 ─────────────────────────────────────────────
     prefix 를 주면 그 해/그 달 안에서만 (연 보기) */
  function getFiltered(prefix){
    const q = S.query.trim().toLowerCase();
    return allItems().filter(it => {
      if (prefix) {
        if (!it.date || !it.date.startsWith(prefix)) return false;
      } else if (!q && !S.curHash && (!it.date || !it.date.startsWith(S.curMonth))) return false;
      if ((q || S.curHash) && !it.date) return false;
      return passCommonFilter(it, q);
    });
  }

  /* 월 달력·연 달력·시리즈가 같이 쓰는 공통 필터 (별표·시청·할일·태그·검색어 …) */
  function passCommonFilter(it, q){
    if (it.isCustom && it.kind === 'memo') return false;   /* 스크랩은 스크랩 탭에서만 */
    /* 유튜브 주소·ID 를 넣으면 채널 범위·쇼츠 숨김을 넘어 그 영상 하나만 보여준다 (v2.2.18) */
    const qVid = q ? ytVideoIdOf(S.query.trim()) : '';
    if (qVid) return it.id === qVid;
    if (!matchItem(it)) return false;
    if (!S.showShorts && isShortOrClip(it)) return false;
    if (S.doneOnly && !(summaryText(it) || it.status === 'done')) return false;
    if (S.curFilter === 'watched' && !isWatched(it.id)) return false;
    if (S.curFilter === 'unwatched' && (isWatched(it.id) || isUpcoming(it))) return false;
    if (S.fTodo && !isTodo(it.id)) return false;
    if (S.fStar && !isStar(it.id)) return false;
    if (S.curCat !== 'all' && !tagKeysOf(it).has(S.curCat)) return false;
    if (S.curHash && !extractHashtags(getMemo(it.id)).includes(S.curHash)) return false;
    if (q) {
      const ownLv = (LIVER_DICT.loaded && LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(it.ch))
        ? LIVER_DICT.liverByKey.get(LIVER_DICT.chToKey.get(it.ch)) : null;
      const ownHay = `${TAB_NAMES[it.ch] || ''} ${SHORT_NAMES[it.ch] || ''} ${ownLv ? `${ownLv.ko || ''} ${ownLv.ja || ''}` : ''}`;
      const gHay = Array.isArray(it.guests) && it.guests.length
        ? it.guests.map(g => {
            const lk = (LIVER_DICT.chToKey && LIVER_DICT.chToKey.get(g)) || g;
            const lv = LIVER_DICT.loaded ? LIVER_DICT.liverByKey.get(lk) : null;
            return `${g} ${TAB_NAMES[g] || ''} ${SHORT_NAMES[g] || ''} ${guestDisplayName(g)} ${lv ? `${lv.ko || ''} ${lv.ja || ''}` : ''}`;
          }).join(' ')
        : '';
      const hay = [it.title, it.koTitle, itemTitle(it), it.summary, summaryText(it), getMemo(it.id), getTags(it).join(' '), (it.bullets || []).join(' '), setlistHay(it.id), ownHay, gHay].join(' ');
      if (!hitSearch(hay, searchTermsCached(q))) return false;
    }
    return true;
  }

  /* ── 내 스크랩 (트윗 캡처 · 메모 · 방송 한줄 후기) ──
     '스크랩' 탭은 지금 보는 라이버 안에서
       ① 직접 추가한 메모·트윗(kind === 'memo')
       ② 방송에 남긴 한줄 후기(memo_)
     를 날짜순으로 모아 보여준다. S.tab === 'scrap' 이 그 상태. */
  function isMemoMode(){ return S.tab === 'scrap'; }

  /* 스크랩 2열 카드 — 사진 있는 카드와 글만 있는 카드가 섞여도 빈 여백 없이 채운다 */
  function layoutScrapMasonry(){
    const el = document.querySelector('.dl-list');
    if (!el) return;
    if (!layoutScrapMasonry._bound) {
      layoutScrapMasonry._bound = true;
      window.addEventListener('resize', () => layoutScrapMasonry());
      window.addEventListener('orientationchange', () => setTimeout(layoutScrapMasonry, 150));
    }
    const cards = Array.from(el.children);
    if (!cards.length) { el.style.height = ''; return; }
    const GAP = 8;
    el.style.position = 'relative';
    el.style.display = 'block';
    el.style.height = '';
    const W = el.clientWidth;
    if (!W) return;
    const colW = (W - GAP) / 2;
    cards.forEach(c => {
      c.style.position = 'absolute';
      c.style.width = colW + 'px';
      c.style.left = '0px';
      c.style.top = '0px';
      c.style.margin = '0';
    });
    const colH = [0, 0];
    cards.forEach(c => {
      const h = c.getBoundingClientRect().height;
      const col = colH[0] <= colH[1] ? 0 : 1;
      c.style.left = (col * (colW + GAP)) + 'px';
      c.style.top = colH[col] + 'px';
      colH[col] += h + GAP;
    });
    el.style.height = (Math.max(colH[0], colH[1]) - GAP) + 'px';
  }
  function noteTextOf(it){
    if (!it) return '';
    if (it.isCustom) return it.summary || '';
    return getMemo(it.id);
  }
  function memoEntries(){
    const out = [];
    allItems().forEach(it => {
      if (!it || !it.date) return;
      if (!matchItem(it)) return;
      if (it.isCustom && it.kind !== 'memo') return;
      const note = it.isCustom ? (it.summary || '') : getMemo(it.id);
      if (!it.isCustom && !note) return;
      const imgs = it.isCustom
        ? (Array.isArray(it.imgs) && it.imgs.length ? it.imgs : (it.customImg ? [it.customImg] : []))
        : [];
      out.push({
        id: it.id, item: it, date: it.date, time: it.time || '',
        title: it.koTitle || it.title || '메모', ch: it.ch || '',
        note, imgs, url: it.url || '', custom: !!it.isCustom,
        tweet: it.tweet || null
      });
    });
    out.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    return out;
  }
  function memoEntriesViewed(opt){
    const o = opt || {};
    let list = memoEntries();
    /* prefix — '2026-12' (그 달) 또는 '2026' (그 해) 안에서만 */
    if (o.prefix) list = list.filter(e => (e.date || '').startsWith(o.prefix));
    const q = S.query.trim().toLowerCase();
    if (q) { const terms = searchTermsCached(q); list = list.filter(e => hitSearch([e.title, e.note, e.url].join(' '), terms)); }
    if (S.curHash) list = list.filter(e => extractHashtags(e.note).includes(S.curHash));
    /* 시청 상태·보관 필터도 메모 모아보기에 그대로 */
    if (S.curFilter === 'watched') list = list.filter(e => isWatched(e.id));
    if (S.curFilter === 'unwatched') list = list.filter(e => !isWatched(e.id) && !isUpcoming(e.item || {}));
    if (S.fTodo) list = list.filter(e => isTodo(e.id));
    if (S.fStar) list = list.filter(e => isStar(e.id));
    if (S.doneOnly) list = list.filter(e => !e.item || e.item.isCustom || summaryText(e.item) || e.item.status === 'done');
    if (S.curCat !== 'all') list = list.filter(e => !e.item || e.item.isCustom || tagKeysOf(e.item).has(S.curCat));
    return list;
  }
  function memoShotsOf(it){
    if (!it || !it.isCustom) return [];
    const ph = photoMap.get(it.id);            /* v125 — 사진은 IndexedDB 색인에서 */
    if (ph && ph.imgs && ph.imgs.length) return ph.imgs;
    if (Array.isArray(it.imgs) && it.imgs.length) return it.imgs;
    return it.customImg ? [it.customImg] : [];
  }
  function dayHasMemo(list){
    return (list || []).some(x => {
      if (!x) return false;
      if (x.kind === 'memo') return true;              // 직접 추가한 메모·트윗
      if (x.isCustom) return false;                    // 다른 종류의 직접 일정
      if (x.custom === true || x.item) return true;    // 메모 모드 항목
      return !!getMemo(x.id);                          // 방송에 남긴 한줄 후기
    });
  }

  /* ── 라이버 원형 칩 ───────────────────────────────────
     홈에는 켜져 있는(내 최애로 고른) 채널만, 정한 우선순위 순서대로 보인다. */
  function avatarText(c){
    if (c && c.emoji && c.emoji !== '⭐') return c.emoji;
    const n = ((isSubChannel(c) && !c.custom) ? unitLabel(c) : shortName(c) || '?').trim();
    return n.slice(0, 2);
  }
  function chipName(c){
    if (!c) return '';
    if (isSubChannel(c) && !c.custom) return (unitLabel(c) || '').trim();   // 유닛은 공식 표기 그대로, 넘치면 CSS가 줄임
    const n = (tabName(c) || '').trim();
    if (n.length <= 5) return n;
    if (n.length <= 7 && !/\s/.test(n) && /^[A-Za-z0-9]+$/.test(n)) return n;   // FAC2RS 같은 짧은 영문 표기는 그대로
    return n.slice(0, 4) + '…';
  }
  function avHtml(c){
    const col = (c && c.color) || '#64C8F0';
    if (c && c.avatar) return `<span class="av has-img" style="--c:${esc(col)}"><i class="av-fb">${esc(avatarText(c))}</i><img src="${esc(c.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`;
    return `<span class="av" style="--c:${esc(col)}">${esc(avatarText(c))}</span>`;
  }
  function renderChips(){
    const favs = S.fav.map(id => S.chMap[id]).filter(Boolean);
    const list = favs.slice();
    if (S.curCh !== 'all' && S.chMap[S.curCh] && !list.some(c => c.id === S.curCh)) list.push(S.chMap[S.curCh]);

    const parts = [`<button type="button" class="avchip${S.curCh === 'all' ? ' on' : ''}" data-ch="all" style="--c:#8b93a3" aria-label="전체 채널">` +
      `<span class="av av-all"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.1" y="3.1" width="7.4" height="7.4" rx="2.3"/><rect x="13.5" y="3.1" width="7.4" height="7.4" rx="2.3"/><rect x="3.1" y="13.5" width="7.4" height="7.4" rx="2.3"/><rect x="13.5" y="13.5" width="7.4" height="7.4" rx="2.3"/></svg></span>` +
      `<span class="av-nm">전체</span></button>`];
    list.forEach(c => {
      parts.push(
        `<button type="button" class="avchip${S.curCh === c.id ? ' on' : ''}${isSubChannel(c) ? ' sub' : ''}" data-ch="${esc(c.id)}" style="--c:${esc(c.color)}" title="${esc(shortName(c))}">` +
        avHtml(c) + `<span class="av-nm">${esc(chipName(c))}</span></button>`
      );
    });
    parts.push(`<button type="button" class="avchip av-more" id="chMoreBtn" style="--c:#8b93a3" aria-label="채널 편집 · 켜기·순서·추가">` +
      `<span class="av">⋯</span><span class="av-nm">편집</span></button>`);
    chipsEl.innerHTML = parts.join('');
    chipsEl.querySelectorAll('.avchip[data-ch]').forEach(btn => {
      btn.addEventListener('click', () => switchChannel(btn.dataset.ch));
    });
    const moreBtn = $('chMoreBtn');
    if (moreBtn) moreBtn.addEventListener('click', openChannelPicker);
  }

  /* ── 상단 라이버 줄: 꾹 눌러(0.38초) 좌우로 끌어 순서 바꾸기 (v118) ──
     그냥 미는 터치는 가로 스크롤 그대로, 꾹 누른 뒤 움직일 때만 순서가 바뀐다.
     바뀐 순서는 S.fav → saveFav() 로 편집 시트·드라이브 동기화와 그대로 이어진다. */
  function bindChipReorder(){
    if (!chipsEl) return;
    const HOLD_MS = 380, MOVE_CANCEL = 8;
    let pressTimer = 0, startX = 0, startY = 0;
    let dragEl = null, dragPid = null, autoTimer = 0, autoDir = 0;
    let suppressClick = false, suppressTimer = 0, dragMoved = false, dragTouch = false;

    const clearPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = 0; } };
    const suppressNextClick = () => {
      suppressClick = true;
      clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => { suppressClick = false; }, 700);
    };
    const stopAuto = () => { if (autoTimer) { clearInterval(autoTimer); autoTimer = 0; } autoDir = 0; };

    const moveTo = x => {
      if (!dragEl) return;
      const items = Array.from(chipsEl.querySelectorAll('.avchip[data-ch]'))
        .filter(b => b !== dragEl && b.dataset.ch !== 'all');
      let before = null;
      for (const b of items) {
        const r = b.getBoundingClientRect();
        if (x < r.left + r.width / 2) { before = b; break; }
      }
      const anchor = before || $('chMoreBtn');
      if (anchor) { if (dragEl.nextElementSibling !== anchor) chipsEl.insertBefore(dragEl, anchor); }
      else if (dragEl.nextElementSibling) chipsEl.appendChild(dragEl);
    };

    const finish = (commit) => {
      clearPress();
      stopAuto();
      const el = dragEl;
      if (!el) { dragPid = null; return; }
      dragEl = null;
      dragPid = null;
      el.classList.remove('dragging');
      chipsEl.classList.remove('reordering');
      /* 꾹 누른 뒤(또는 끌고 난 뒤) 따라오는 클릭은 삼킨다 — 채널이 바뀌지 않게 */
      if (dragMoved || dragTouch) suppressNextClick();
      if (commit) {
        const domOrder = Array.from(chipsEl.querySelectorAll('.avchip[data-ch]'))
          .map(b => b.dataset.ch).filter(id => id && id !== 'all');
        /* 원래 S.fav 에 있던 사람만 — 지금 고른 채널이라 뒤에 붙은 칩은 순서에 넣지 않는다 */
        const order = domOrder.filter(id => S.fav.includes(id));
        if (order.length && order.join('|') !== S.fav.join('|')) {
          S.fav = order;
          saveFav();
          renderChips();
          toast('라이버 순서를 바꿨어요');
          return;
        }
      }
      renderChips();
    };

    chipsEl.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const chip = e.target.closest && e.target.closest('.avchip[data-ch]');
      if (!chip || chip.dataset.ch === 'all') return;
      clearPress();
      startX = e.clientX; startY = e.clientY;
      dragTouch = e.pointerType !== 'mouse';
      const pid = e.pointerId;
      pressTimer = setTimeout(() => {
        pressTimer = 0;
        dragEl = chip;
        dragPid = pid;
        dragMoved = false;
        chip.classList.add('dragging');
        chipsEl.classList.add('reordering');
        /* 터치는 꾹 누른 것만으로도 채널이 바뀌지 않게 클릭을 삼킨다 (마우스는 움직일 때만) */
        if (e.pointerType !== 'mouse') suppressNextClick();
        try { if (navigator.vibrate) navigator.vibrate(12); } catch (_) {}
        moveTo(startX);
      }, HOLD_MS);
    }, {passive: true});

    document.addEventListener('pointermove', e => {
      if (dragEl) {
        if (dragPid !== null && e.pointerId !== dragPid) return;
        if (e.cancelable) e.preventDefault();
        if (!dragMoved) { dragMoved = true; suppressNextClick(); }
        moveTo(e.clientX);
        const r = chipsEl.getBoundingClientRect();
        const dir = e.clientX < r.left + 34 ? -1 : (e.clientX > r.right - 34 ? 1 : 0);
        if (dir !== autoDir) {
          stopAuto();
          autoDir = dir;
          if (dir) autoTimer = setInterval(() => { chipsEl.scrollLeft += dir * 10; }, 16);
        }
        return;
      }
      if (!pressTimer) return;
      if (Math.abs(e.clientX - startX) > MOVE_CANCEL || Math.abs(e.clientY - startY) > MOVE_CANCEL) clearPress();
    }, {passive: false});

    document.addEventListener('pointerup', () => { finish(!!dragEl); }, true);
    document.addEventListener('pointercancel', () => { finish(false); }, true);

    /* 꾹 누른 뒤 손을 떼면 채널이 바뀌지 않게 클릭 한 번을 삼킨다 */
    chipsEl.addEventListener('click', e => {
      if (!suppressClick) return;
      suppressClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);
    /* 꾹 누르는 동안 가로 스크롤이 같이 먹지 않게 */
    chipsEl.addEventListener('touchmove', e => {
      if (dragEl && e.cancelable) e.preventDefault();
    }, {passive: false});
    chipsEl.addEventListener('contextmenu', e => {
      if (dragEl) e.preventDefault();
    });
  }

  async function switchChannel(cid){
    if (cid === S.curCh) return;
    S.curCh = cid;
    sessionStorage.setItem('bg_ch', cid);
    setLoading(true);
    try { await ensureScope(cid); } catch (e) { console.warn(e); }
    setLoading(false);
    renderAll();
    window.scrollTo({top: 0, behavior: 'smooth'});
  }

  /* ── 다가오는 기념일 ──────────────────────────────────── */
  function renderAnni(){
    const watch = S.curCh === 'all' ? [] : watchUnitIds(S.curCh);
    const pool = ANNIS.filter(a => {
      if (S.curCh === 'all') return isChannelOn(a.ch);
      return a.ch === S.curCh || watch.includes(a.ch);
    });
    if (!pool.length) { anniStripEl.style.display = 'none'; return; }
    const now = new Date(TODAY + 'T00:00:00');
    let best = null;
    pool.forEach(a => {
      const y = Number(TODAY.slice(0, 4));
      let dt = new Date(`${y}-${a.md}T00:00:00`);
      if (dt < now) dt = new Date(`${y + 1}-${a.md}T00:00:00`);
      const diff = Math.round((dt - now) / 86400000);
      const nth = a.isDebut && a.year ? (dt.getFullYear() - a.year) : 0;
      if (diff <= 30 && (!best || diff < best.diff)) best = Object.assign({diff, nth}, a);
    });
    if (best) {
      anniStripEl.style.display = '';
      const dTxt = best.diff === 0 ? '오늘!' : `D-${best.diff}`;
      const title = best.isDebut && best.nth > 0 ? `${best.label} ${best.nth}주년` : best.label;
      anniStripEl.innerHTML =
        `<span>${best.icon} 다가오는 기념일 · <b>${esc(title)}</b> (${best.md.replace('-', '/')})</span>` +
        `<b>${dTxt}</b>`;
      return;
    }
    // 특정 채널 선택 시 해당 채널 데뷔일 D+ 표시
    const debut = S.curCh !== 'all' && ANNIS.find(a => a.ch === S.curCh && a.isDebut && a.year);
    if (debut) {
      const d0 = new Date(`${debut.year}-${debut.md}T00:00:00`);
      const days = Math.round((now - d0) / 86400000) + 1;
      if (days > 0) {
        anniStripEl.style.display = '';
        anniStripEl.innerHTML =
          `<span>${debut.icon} <b>${esc(debut.label)}</b> (${debut.year}.${debut.md.replace('-', '.')})</span>` +
          `<b>D+${days.toLocaleString()}</b>`;
        return;
      }
    }
    anniStripEl.style.display = 'none';
  }

  /* ── 지금 생방 (Holodex · 워커 프록시) ──────────────────── */
  const LIVE_TTL = 90 * 1000;      // 워커 캐시(90초)와 같은 리듬
  const LIVE = {data: null, at: 0, loading: false, err: '', filter: 'all'};

  /* 내 채널(현재 프리셋/활성 채널)의 유튜브 채널 ID → 채널 */
  function liveMyMap(){
    const m = new Map();
    (S.channels || []).forEach(c => {
      const yid = c.ytChannelId || c.channelId;
      if (yid) m.set(yid, c);
    });
    return m;
  }
  function liveChName(item, map){
    const c = map && map.get(item.chId);
    if (c) return String(c.alias || SHORT_NAMES[c.id] || c.name || '').trim();
    return String(item.chName || '').split('/')[0].trim();
  }
  function liveHM(iso){
    const d = new Date(iso || '');
    if (isNaN(d.getTime())) return '';
    const k = new Date(d.getTime() + 9 * 3600 * 1000);   // KST 고정
    return `${pad2(k.getUTCHours())}:${pad2(k.getUTCMinutes())}`;
  }
  function liveWhen(item){
    if (item.status === 'live') return item.actual ? `${liveHM(item.actual)} 시작` : '생방 중';
    const t = liveHM(item.start);
    if (!t) return '예정';
    const d = new Date(item.start);
    const k = new Date(d.getTime() + 9 * 3600 * 1000);
    const day = `${k.getUTCFullYear()}-${pad2(k.getUTCMonth() + 1)}-${pad2(k.getUTCDate())}`;
    return `${day === TODAY ? '' : '내일 '}${t}`;
  }
  function liveViews(n){ return Number(n) > 0 ? Number(n).toLocaleString('ko-KR') : ''; }
  function liveThumb(id){ return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`; }
  function liveWatchUrl(id){ return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`; }

  async function loadLive(force){
    if (LIVE.loading) return;
    if (!force && LIVE.data && Date.now() - LIVE.at < LIVE_TTL) return;
    LIVE.loading = true;
    if (!LIVE.data) renderLiveStrip();
    try {
      const res = await fetch(`${proxyBase()}/holodex/live?org=Nijisanji&hours=24&limit=250`, {cache: 'no-store'});
      if (!res.ok) throw new Error('live ' + res.status);
      const d = await res.json();
      if (!d || !d.ok) throw new Error('live payload');
      LIVE.data = {live: d.live || [], upcoming: d.upcoming || []};
      LIVE.at = Date.now();
      LIVE.err = '';
    } catch (e) {
      LIVE.err = '생방 목록을 불러오지 못했어요';
      console.warn('live load fail', e);
    } finally {
      LIVE.loading = false;
      renderLiveStrip();
      if (sheetBack.classList.contains('open') && $('liveSheetRoot')) renderLiveSheet();
    }
  }

  function isAlwaysOnLive(item){
    const t = String(item.title || '');
    if (/\bstation\b|ステーション|24時間|24h|作業用bgm|ループ配信/i.test(t)) return true;
    if (item.status === 'live' && item.start) {
      const ms = Date.now() - Date.parse(item.start);
      if (Number.isFinite(ms) && ms > 48 * 3600 * 1000) return true;
    }
    return false;
  }
  function liveFavRank(item, map){
    const c = map && map.get(item.chId);
    if (!c) return 9;
    const isFav = Array.isArray(S.fav) && S.fav.includes(c.id);
    if (isFav && !c.isUnit) return 0;   // 내 즐겨찾기 개인 라이버 최우선
    if (isFav) return 1;                // 내 즐겨찾기 유닛
    if (!c.isUnit) return 2;            // 기타 개인 채널
    return 3;                           // 기타 유닛 채널
  }
  function sortMineLive(list, map){
    return list.slice().sort((a, b) => {
      const sa = isAlwaysOnLive(a) ? 1 : 0, sb = isAlwaysOnLive(b) ? 1 : 0;
      if (sa !== sb) return sa - sb;
      const ra = liveFavRank(a, map), rb = liveFavRank(b, map);
      if (ra !== rb) return ra - rb;
      return (b.views || 0) - (a.views || 0);
    });
  }
  function sortMineUp(list, map){
    return list.slice().sort((a, b) => {
      const ta = Date.parse(a.start || '') || 0, tb = Date.parse(b.start || '') || 0;
      // 같은 시간(또는 5분 이내) 예정이면 내 즐겨찾기 라이버가 앞
      if (Math.abs(ta - tb) <= 5 * 60 * 1000) {
        const ra = liveFavRank(a, map), rb = liveFavRank(b, map);
        if (ra !== rb) return ra - rb;
      }
      if (ta !== tb) return ta - tb;
      return liveFavRank(a, map) - liveFavRank(b, map);
    });
  }

  /* 방송 탭 달력 위 — 한 줄 알약 칩 */
  function renderLiveStrip(){
    const el = $('liveStrip');
    if (!el) return;
    const show = S.tab === 'cal' && !!(S.channels && S.channels.length);
    el.hidden = !show;
    if (!show) return;
    if (!LIVE.data && !LIVE.loading) loadLive();

    const d = LIVE.data;
    if (!d) {
      const sig0 = LIVE.err ? 'fail' : 'loading';
      if (el.dataset.sig === sig0 && el.childElementCount) return;
      el.dataset.sig = sig0;
      el.innerHTML = `<span class="ls-lead"><i class="ls-dot"></i>생방</span>` +
        `<button type="button" class="ls-pill ls-all" id="liveAllBtn">${LIVE.err ? '다시 시도' : '불러오는 중…'} ›</button>`;
      const b = $('liveAllBtn');
      if (b) b.onclick = () => (LIVE.err ? loadLive(true) : openLiveSheet());
      return;
    }

    const map = liveMyMap();
    const mineLiveAll = sortMineLive(d.live.filter(x => map.has(x.chId)), map);
    const mineLive = mineLiveAll.filter(x => !isAlwaysOnLive(x));
    const mineStations = mineLiveAll.filter(x => isAlwaysOnLive(x));
    const mineUp = sortMineUp(d.upcoming.filter(x => map.has(x.chId)), map);
    const lead = mineLive.length
      ? `<span class="ls-lead"><i class="ls-dot"></i>생방</span>`
      : (mineUp.length
        ? `<span class="ls-lead"><i class="ls-dot up"></i>예정</span>`
        : `<button type="button" class="ls-lead" id="liveLeadBtn"><i class="ls-dot"></i>전체</button>`);

    const pills = [];
    mineLive.forEach(x => {
      pills.push(`<button type="button" class="ls-pill is-live" data-lv="${esc(x.id)}"><i class="ls-dot"></i>${esc(liveChName(x, map))}</button>`);
    });
    mineUp.forEach(x => {
      pills.push(`<button type="button" class="ls-pill is-up" data-lv="${esc(x.id)}"><span class="ls-tm">${esc(liveHM(x.start))}</span>${esc(liveChName(x, map))}</button>`);
    });
    mineStations.forEach(x => {
      pills.push(`<button type="button" class="ls-pill is-station" data-lv="${esc(x.id)}">상시 · ${esc(liveChName(x, map))}</button>`);
    });
    const empty = (!mineLive.length && !mineUp.length && !mineStations.length)
      ? `<span class="ls-empty">내 채널은 지금 조용해요</span>` : '';
    const sig = lead + '|' + empty + '|' + pills.join('');
    if (el.dataset.sig === sig && el.childElementCount) return;   // 같은 내용이면 스크롤 위치를 지킨다
    el.dataset.sig = sig;

    el.innerHTML = lead + `<div class="ls-scroll">${empty}${pills.join('')}</div>` +
      `<button type="button" class="ls-pill ls-all" id="liveAllBtn" aria-label="생방 전체 보기">전체 ›</button>`;

    el.querySelectorAll('.ls-pill[data-lv]').forEach(b => {
      b.onclick = () => {
        const it = allLiveItems().find(x => x.id === b.dataset.lv);
        if (it) openLivePreview(it);
      };
    });
    const allBtn = $('liveAllBtn');
    if (allBtn) allBtn.onclick = () => openLiveSheet();
    const leadBtn = $('liveLeadBtn');
    if (leadBtn) leadBtn.onclick = () => openLiveSheet();
  }

  function allLiveItems(){
    const d = LIVE.data || {live: [], upcoming: []};
    return d.live.concat(d.upcoming);
  }

  /* 칩 하나 — 제목·시청자수는 여기서만, 한 탭이면 유튜브로 */
  function openLivePreview(item){
    if (!sheetBody) return;
    const isLive = item.status === 'live';
    const nm = liveChName(item, liveMyMap());
    const v = liveViews(item.views);
    sheetBody.innerHTML =
      `<div class="sheet-head"><h3 class="lv-h"><i class="ls-dot${isLive ? '' : ' up'}"></i>${isLive ? '생방 중' : '예정'}</h3><button type="button" class="sheet-close" id="closeSheet">✕</button></div>` +
      `<a class="lp-thumb" href="${esc(liveWatchUrl(item.id))}" target="_blank" rel="noopener">` +
        `<img src="${esc(liveThumb(item.id))}" data-fallback="${PLACEHOLDER}" alt=""></a>` +
      `<div class="lp-title">${esc(item.title || '제목 없음')}</div>` +
      `<div class="lp-sub">${esc(nm)} · ${esc(liveWhen(item))}${v ? ` · <b class="v">${esc(v)}명</b> 시청` : ''}</div>` +
      `<a class="lp-open" href="${esc(liveWatchUrl(item.id))}" target="_blank" rel="noopener">▶ 유튜브에서 보기</a>` +
      `<button type="button" class="lp-all" id="lpAll">생방 전체 보기</button>`;
    sheetBack.classList.add('open');
    $('closeSheet').onclick = closeSheet;
    const all = $('lpAll');
    if (all) all.onclick = () => openLiveSheet();
  }

  /* 전체보기 — 내 최애·유닛 / 니지산지 지금 생방 */
  function openLiveSheet(){
    if (!sheetBody) return;
    loadLive(!LIVE.data);
    renderLiveSheet();
    sheetBack.classList.add('open');
    const c = $('closeSheet');
    if (c) c.onclick = closeSheet;
  }

  /* 카드 한 장 — 썸네일(16:9) 위에 상태·시청자 배지, 아래는 채널명 한 줄 + 제목 두 줄.
     카드 전체가 유튜브 링크라 '열기' 버튼은 두지 않는다. */
  function liveCard(item, map){
    const isLive = item.status === 'live';
    const v = liveViews(item.views);
    const when = isLive ? 'LIVE' : (liveWhen(item) || '예정');
    return `<a class="lv-card" href="${esc(liveWatchUrl(item.id))}" target="_blank" rel="noopener">` +
      `<span class="lv-thumb"><img src="${esc(liveThumb(item.id))}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">` +
        `<b class="lv-badge${isLive ? '' : ' up'}">${esc(when)}</b>` +
        (v ? `<span class="lv-views">${esc(v)}명</span>` : '') +
      `</span>` +
      `<span class="lv-card-main">` +
        `<span class="lv-ch">${esc(liveChName(item, map))}</span>` +
        `<span class="lv-title">${esc(item.title || '제목 없음')}</span>` +
      `</span></a>`;
  }
  function liveGrid(list, map){
    return `<div class="lv-grid">${list.map(x => liveCard(x, map)).join('')}</div>`;
  }

  function renderLiveSheet(){
    if (!sheetBody) return;
    const d = LIVE.data;
    if (!d) {
      sheetBody.innerHTML = `<div id="liveSheetRoot"><div class="sheet-head"><h3 class="lv-h"><i class="ls-dot"></i>지금 뭐 볼까</h3>` +
        `<button type="button" class="sheet-close" id="closeSheet">✕</button></div>` +
        `<div class="lv-none">${LIVE.err ? '생방 목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.' : '생방 목록을 불러오는 중…'}</div></div>`;
      const c = $('closeSheet');
      if (c) c.onclick = closeSheet;
      return;
    }
    const map = liveMyMap();
    const mineLiveAll = sortMineLive(d.live.filter(x => map.has(x.chId)), map);
    const mineLive = mineLiveAll.filter(x => !isAlwaysOnLive(x));
    const mineStations = mineLiveAll.filter(x => isAlwaysOnLive(x));
    const mineUp = sortMineUp(d.upcoming.filter(x => map.has(x.chId)), map);
    const others = d.live.filter(x => !map.has(x.chId) && (!x.org || x.org === 'Nijisanji') && !isAlwaysOnLive(x));
    const otherStations = d.live.filter(x => !map.has(x.chId) && (!x.org || x.org === 'Nijisanji') && isAlwaysOnLive(x));
    const f = LIVE.filter;
    const shown = others.filter(x => f === 'all' || x.branch === f);

    let html = `<div id="liveSheetRoot">` +
      `<div class="sheet-head"><h3 class="lv-h"><i class="ls-dot"></i>지금 뭐 볼까</h3><button type="button" class="sheet-close" id="closeSheet">✕</button></div>`;

    html += `<div class="live-sec"><div class="live-sec-h"><b>⭐ 내 최애 · 유닛</b>` +
      `<span>생방 ${mineLive.length} · 예정 ${mineUp.length}</span></div>`;
    if (!mineLive.length && !mineUp.length) {
      html += `<div class="lv-none">지금은 내 최애 생방·예정이 없어요</div>`;
    } else {
      html += liveGrid(mineLive.concat(mineUp), map);
    }
    if (mineStations.length) {
      html += `<div class="lv-station-row"><span class="lv-station-lbl">상시</span>` +
        mineStations.map(x => `<a class="lv-station-chip" href="${esc(liveWatchUrl(x.id))}" target="_blank" rel="noopener">${esc(liveChName(x, map))} Station</a>`).join('') +
        `</div>`;
    }
    html += `</div>`;

    html += `<div class="live-sec"><div class="live-sec-h"><b>🌐 니지산지 지금 생방</b>` +
      `<span class="lv-filters">` +
        ['all', 'JP', 'EN'].map(k => `<button type="button" class="lv-f${f === k ? ' on' : ''}" data-lvf="${k}">${k === 'all' ? '전체' : k}</button>`).join('') +
      `</span></div>`;
    if (!shown.length) html += `<div class="lv-none">지금은 다른 생방이 없어요</div>`;
    else html += liveGrid(shown, map);
    if (otherStations.length && f !== 'EN') {
      html += `<div class="lv-station-row"><span class="lv-station-lbl">상시</span>` +
        otherStations.map(x => `<a class="lv-station-chip" href="${esc(liveWatchUrl(x.id))}" target="_blank" rel="noopener">${esc(liveChName(x, map))}</a>`).join('') +
        `</div>`;
    }
    html += `</div></div>`;

    sheetBody.innerHTML = html;
    const c = $('closeSheet');
    if (c) c.onclick = closeSheet;
    sheetBody.querySelectorAll('[data-lvf]').forEach(b => {
      b.onclick = () => { LIVE.filter = b.dataset.lvf; renderLiveSheet(); };
    });
  }

  /* 앱으로 돌아오면 생방은 조용히 새로고침 (90초 게이트) */
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && S.tab === 'cal') loadLive();
  });

  /* ── 선택한 날 스트립 ───────────────────────────────── */
  function renderDayLives(sourceItems, forceDate){
    const el = $('dayLives');
    if (!el) return;
    const ds = forceDate || S.selectedDay || (S.curMonth === TODAY.slice(0, 7) ? TODAY : '');
    if (!ds || (!forceDate && !ds.startsWith(S.curMonth))) { el.innerHTML = ''; return; }

    /* 메모 모드: 그 날의 메모·트윗만 모아 보여주고 + 새 메모로 바로 이어진다 */
    if (isMemoMode()) {
      const rows = sourceItems.filter(x => x.date === ds).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
      const mm = Number(ds.slice(5, 7)), dd = Number(ds.slice(8, 10));
      let h = `<div class="dl-head"><b>${mm}/${dd} · 스크랩 ${rows.length}개</b></div>`;
      if (!rows.length) {
        h += '<div class="dl-empty">이 날 스크랩이 아직 없어요 · 오른쪽 아래 ＋로 바로 남겨요.</div>';
      } else {
        /* 날짜별 스크랩 — 2열 카드. 사진이 있으면 위에 16/10으로, 아래에 라이버·시간·제목·본문 */
        h += '<div class="dl-list">' + rows.map(r => {
          const note = r.note != null ? r.note : (r.isCustom ? (r.summary || '') : getMemo(r.id));
          const title = r.title || r.koTitle || '메모';
          const shots = memoShotsOf(r);
          const shot = shots[0] || '';
          const more = shots.length > 1 ? `<span class="dl-memo-more">＋${shots.length - 1}</span>` : '';
          const noteTxt = (note || '').replace(/[ \t]+$/gm, '').trim();
          const metaBits = [];
          if (r.ch && S.chMap[r.ch]) metaBits.push(tabName(S.chMap[r.ch]));
          else if (r.chName) metaBits.push(r.chName);
          if (r.time) metaBits.push(fmtTime(r.time) || r.time);
          const meta = metaBits.length ? `<em class="dl-memo-meta">${esc(metaBits.join(' · '))}</em>` : '';
          return `<div class="dl-memo${shot ? ' has-shot' : ''}" data-mid="${esc(r.id)}">` +
            (shot ? `<div class="dl-memo-shot"><img src="${esc(shot)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">${more}</div>` : '') +
            `<div class="dl-memo-body">${meta}<b>${esc(title)}</b>` +
            `<span>${esc(noteTxt || '사진만 있는 메모')}</span></div></div>`;
        }).join('') + '</div>';
      }
      el.innerHTML = h;
      layoutScrapMasonry();
      el.querySelectorAll('.dl-memo').forEach(card => {
        card.addEventListener('click', () => {
          const it = findItemById(card.dataset.mid);
          if (it) openDetail(it);
        });
      });
      return;
    }
    const list = sourceItems.filter(x => x.date === ds).sort((x, y) => (x.time || '').localeCompare(y.time || ''));
    const mm = Number(ds.slice(5, 7)), dd = Number(ds.slice(8, 10));
    const md = ds.slice(5);
    const dayAnnis = ANNIS.filter(a => a.md === md && (S.curCh === 'all' || a.ch === S.curCh || watchUnitIds(S.curCh).includes(a.ch)));
    const anniStr = dayAnnis.map(a => ` ${a.icon} ${a.label}`).join('');
    let html = `<div class="dl-head"><b>${mm}/${dd} · ${list.length}개${esc(anniStr)}</b></div>`;
    if (!list.length) {
      html += '<div class="dl-empty">잡힌 일정이 없어요 · 오른쪽 아래 ＋로 영상을 넣어요.</div>';
      el.innerHTML = html;
      return;
    }
    html += '<div class="dl-grid">';
    list.forEach(it => {
      const w = isWatched(it.id);
      const tStr = fmtTime(it.time);
      html += `<div class="dl-card" data-id="${esc(it.id)}">`;
      html += `<div class="dl-thumb"><img src="${thumbSrc(it)}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">`;
      if (tStr) html += `<span class="dl-tm">${esc(tStr)}</span>`;
      html += `<button type="button" class="dl-chk${w ? ' on' : ''}" data-chk="${esc(it.id)}" aria-label="체크">✓</button>`;
      html += `</div>`;
      if (S.curCh === 'all' || watchUnitIds(S.curCh).length) html += `<div class="dl-name">${esc(chLabel(it))}</div>`;
      html += `<div class="dl-title">${it.isCustom ? '[' + esc(KIND_LABEL[it.kind] || '일정') + '] ' : ''}${esc(itemTitle(it))}</div>`;
      html += `</div>`;
    });
    html += '</div>';
    el.innerHTML = html;
    el.querySelectorAll('.dl-chk').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); toggleWatched(btn.dataset.chk); renderAll(); });
    });
    el.querySelectorAll('.dl-card').forEach(card => {
      card.addEventListener('click', () => {
        const it = findItemById(card.dataset.id);
        if (it) openDetail(it);
      });
    });
  }

  /* ── 달력 ───────────────────────────────────────────── */
  function renderCalendar(items){
    const [y, m] = S.curMonth.split('-').map(Number);
    monthLabelEl.textContent = `${y}.${pad2(m)}`;

    const byDay = {};
    items.forEach(it => {
      if (!it.date || !it.date.startsWith(S.curMonth)) return;
      const d = Number(it.date.slice(8, 10));
      (byDay[d] = byDay[d] || []).push(it);
    });

    const firstDow = new Date(y, m - 1, 1).getDay();
    const lastDay = new Date(y, m, 0).getDate();
    let html = '';
    for (let i = 0; i < firstDow; i++) html += '<div class="day-cell empty"></div>';

    for (let d = 1; d <= lastDay; d++) {
      const ds = `${y}-${pad2(m)}-${pad2(d)}`;
      const md = ds.slice(5);
      const dow = (firstDow + d - 1) % 7;
      const list = byDay[d] || [];
      const dayAnni = ANNIS.find(a => a.md === md && (S.curCh === 'all' || a.ch === S.curCh || watchUnitIds(S.curCh).includes(a.ch)));
      const cls = ['day-cell'];
      if (dow === 0) cls.push('sun');
      if (dow === 6) cls.push('sat');
      if (ds === TODAY) cls.push('today');
      if (list.length) cls.push('has');

      const cover = coverOf(list);
      /* 스크랩 달력은 첨부 사진(imgs/customImg)만 쓴다 — 없으면 회색 ♥ */
      const isScrapCal = isMemoMode();
      const dayPhotos = [];
      if (isScrapCal && list.length) {
        const seen = new Set();
        list.forEach(x => {
          const arr = memoShotsOf(x);
          const s = arr[0] || x.customImg || '';
          if (s && !seen.has(s) && dayPhotos.length < 4) { seen.add(s); dayPhotos.push(s); }
        });
      }
      const coverSrc = dayPhotos[0] || (!isScrapCal && cover ? thumbSrc(cover) : '');
      /* 초록 요약 점 — 기본 파일의 status 뿐 아니라 드라이브에서 받아 온 요약(summaryText)도 본다 (v2.2.22) */
      const hasDone = list.some(x => x.status === 'done' || !!summaryText(x));
      const hasStar = list.some(x => isStar(x.id));
      const hasMemo = dayHasMemo(list);

      html += `<div class="${cls.join(' ')}" data-day="${ds}">`;
      html += `<div class="day-num"><span class="d">${d}</span>`;
      if (list.length > 1) html += `<span class="cnt-badge">${list.length}</span>`;
      else if (dayAnni) html += `<span style="font-size:10px">${dayAnni.icon}</span>`;
      html += `</div>`;
      if (isScrapCal && list.length && !dayPhotos.length) {
        /* 사진 없는 스크랩 날 — 달력 칸 가운데 깔끔한 회색 ♥ */
        html += `<div class="day-nophoto" aria-hidden="true">♥</div>`;
      } else if (coverSrc || dayPhotos.length) {
        html += `<div class="thumb-stack">`;
        if (isScrapCal && dayPhotos.length >= 2) {
          const gCls = dayPhotos.length === 2 ? 'g2' : (dayPhotos.length === 3 ? 'g3' : 'g4');
          html += `<div class="cal-photo-grid ${gCls}">` +
            dayPhotos.map(s => `<img src="${esc(s)}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">`).join('') +
            `</div>`;
        } else {
          html += `<img src="${esc(coverSrc)}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">`;
        }
        if (hasDone) html += `<span class="done-dot"></span>`;
        if (hasStar) html += `<span class="star-mark">★</span>`;
        if (list.every(x => isWatched(x.id))) html += `<span class="w-mark">✓</span>`;
        html += `</div>`;
      }
      if (hasMemo) html += `<span class="memo-mark" title="메모 있음"></span>`;
      html += `</div>`;
    }

    calGridEl.innerHTML = html;
    calGridEl.querySelectorAll('.day-cell:not(.empty)').forEach(cell => {
      cell.addEventListener('click', () => {
        S.selectedDay = cell.dataset.day;
        sessionStorage.setItem('bg_day', S.selectedDay);
        calGridEl.querySelectorAll('.day-cell.sel').forEach(c => c.classList.remove('sel'));
        cell.classList.add('sel');
        /* 메모 모드에서 아무것도 없는 날 → 바로 그 날짜의 메모 입력 시트 */
        if (isMemoMode() && !items.some(x => x.date === S.selectedDay)) {
          openAddForm(S.selectedDay, null, {kind: 'memo'});
          return;
        }
        renderDayLives(items);
      });
    });
    if (S.selectedDay) {
      const sel = calGridEl.querySelector(`.day-cell[data-day="${S.selectedDay}"]`);
      if (sel) sel.classList.add('sel');
    }
    renderDayLives(items);
  }

  /* ── 연간 잔디 ────────────────────────────────────────
     scrap=true 면 방송 대신 스크랩 수를 칸에 칠한다 (스크랩 탭 年) */
  function renderGrass(scrap){
    const year = (S.curMonth || TODAY.slice(0, 7)).slice(0, 4);
    monthLabelEl.textContent = `${year}년`;
    const ch = S.chMap[S.curCh];
    const baseCol = S.curCh === 'all' ? '#64C8F0' : ((ch && ch.color) || '#64C8F0');
    const yearItems = scrap
      ? memoEntriesViewed({prefix: year}).map(e => e.item)
      : (() => {
          const q = S.query.trim().toLowerCase();
          return allItems().filter(it => {
            if (!it.date || !it.date.startsWith(year + '-')) return false;
            return passCommonFilter(it, q);   /* 월 달력과 같은 별표·필터·검색 기준 */
          });
        })();
    const byDay = {};
    yearItems.forEach(it => { if (it && it.date) (byDay[it.date] = byDay[it.date] || []).push(it); });

    /* 年 보기 — 다른 해를 보고 있을 때만 잔디 위에 `↺ 오늘` 돌아가기 (이번 해면 표시 없음) */
    const backToToday = year !== TODAY.slice(0, 4);
    let h = '';
    if (!scrap || backToToday) {
      /* 연 제목은 위 헤더(`${year}년`)가 이미 보여 준다 — 여기엔 보기 전환만.
         v118: 큰 토글 대신 月|年 알약과 같은 슬림 알약, 오른쪽에 붙여 한 줄을 덜 잡는다. */
      h += `<div class="grass-head">` + (scrap ? '' : `<div class="seg zoom-pill gm-seg" role="group" aria-label="잔디 보기 — 전체 · 시청완료">` +
        `<button type="button" class="mode-btn${S.grassMode === 'all' ? ' on' : ''}" id="gmAll" aria-pressed="${S.grassMode !== 'watched'}">전체</button>` +
        `<button type="button" class="mode-btn${S.grassMode === 'watched' ? ' on' : ''}" id="gmWatch" aria-pressed="${S.grassMode === 'watched'}">시청완료</button>` +
        `</div>`) +
        (backToToday ? `<button type="button" class="lg-today on grass-today" id="grassTodayBtn" aria-label="오늘로 돌아오기" title="오늘로 돌아오기"><span class="lg-today-ico" aria-hidden="true">↺</span>오늘</button>` : '') +
        `</div>`;
    }
    h += `<div class="grass-months">`;
    for (let m = 1; m <= 12; m++) {
      const mKey = `${year}-${pad2(m)}`;
      const firstDow = new Date(Number(year), m - 1, 1).getDay();
      const lastDay = new Date(Number(year), m, 0).getDate();
      let mCount = 0, cells = '';
      for (let i = 0; i < firstDow; i++) cells += `<div class="g-cell empty"></div>`;
      for (let d = 1; d <= lastDay; d++) {
        const ds = `${mKey}-${pad2(d)}`;
        const list = byDay[ds] || [];
        const cnt = (!scrap && S.grassMode === 'watched') ? list.filter(x => isWatched(x.id)).length : list.length;
        mCount += cnt;
        let bg = '';
        if (cnt === 1) bg = `background:color-mix(in srgb,${baseCol} 42%,transparent)`;
        else if (cnt === 2) bg = `background:color-mix(in srgb,${baseCol} 72%,transparent)`;
        else if (cnt >= 3) bg = `background:${baseCol}`;
        const cls = ['g-cell'];
        if (ds === TODAY) cls.push('today');
        if (ds === S.selectedDay) cls.push('sel');
        cells += `<div class="${cls.join(' ')}" data-gday="${ds}" style="${bg}" title="${ds} · ${cnt}건"></div>`;
      }
      h += `<div class="gm-card"><div class="gm-title" data-gm="${m}" role="button" tabindex="0" aria-label="${year}년 ${m}월 달력 열기">${m}월<i class="gm-go" aria-hidden="true">›</i><span>${mCount}</span></div><div class="gm-grid">${cells}</div></div>`;
    }
    h += `</div>`;
    h += `<div class="grass-legend"><span>${scrap ? '칸을 누르면 그날 스크랩 · 빈 칸은 새 스크랩' : '칸을 누르면 그날 방송이 아래에 떠요'}</span>` +
      `<div class="grass-scale">적음 <i style="background:var(--line)"></i>` +
      `<i style="background:color-mix(in srgb,${baseCol} 42%,transparent)"></i>` +
      `<i style="background:color-mix(in srgb,${baseCol} 72%,transparent)"></i>` +
      `<i style="background:${baseCol}"></i> 많음</div></div>`;
    grassBox.innerHTML = h;

    if ($('gmAll')) $('gmAll').onclick = () => { S.grassMode = 'all'; localStorage.setItem('bg_grass_mode', 'all'); renderAll(); };
    if ($('gmWatch')) $('gmWatch').onclick = () => { S.grassMode = 'watched'; localStorage.setItem('bg_grass_mode', 'watched'); renderAll(); };
    if ($('monthTodayBtn')) $('monthTodayBtn').onclick = gotoTodayInCalendar;
    if ($('grassTodayBtn')) $('grassTodayBtn').onclick = gotoTodayInCalendar;
    /* 월 제목 → 그 달 달력으로 (방송 탭이면 방송 월, 스크랩 탭이면 스크랩 월) */
    const openMonth = (m) => {
      S.curMonth = `${year}-${pad2(m)}`;
      sessionStorage.setItem('bg_month', S.curMonth);
      S.selectedDay = '';
      setZoom('month');
    };
    grassBox.querySelectorAll('[data-gm]').forEach(el => {
      el.addEventListener('click', () => openMonth(el.dataset.gm));
      el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMonth(el.dataset.gm); } });
    });
    grassBox.querySelectorAll('[data-gday]').forEach(el => {
      el.addEventListener('click', () => {
        const ds = el.dataset.gday;
        S.selectedDay = ds;
        sessionStorage.setItem('bg_day', ds);
        grassBox.querySelectorAll('.g-cell.sel').forEach(c => c.classList.remove('sel'));
        el.classList.add('sel');
        /* 스크랩 연 보기 — 스크랩 없는 날은 바로 그 날짜의 새 스크랩 */
        if (scrap && !(byDay[ds] || []).length) { openAddForm(ds, null, {kind: 'memo'}); return; }
        renderDayLives(yearItems, S.selectedDay);
      });
    });
    renderDayLives(yearItems, S.selectedDay || TODAY);
  }

  /* ── 시리즈 ─────────────────────────────────────────── */
  function renderSeries(){
    const pool = allItems().filter(it => {
      if (it.isCustom && it.kind === 'memo') return false;   /* 스크랩은 스크랩 탭에서만 */
      if (!matchItem(it)) return false;
      if (isShortOrClip(it)) return false;                   /* 시리즈에서는 쇼츠·클립 기본 제외 */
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
    const sortBy = S.seriesSort || (S.seriesSort = localStorage.getItem('bg_series_sort') || 'recent');
    const sortDir = S.seriesSortDir || (S.seriesSortDir = localStorage.getItem('bg_series_sort_dir') || (sortBy === 'name' ? 'asc' : 'desc'));
    const dirMul = sortDir === 'asc' ? -1 : 1;
    const q = S.query.trim().toLowerCase();
    const favs = new Set(favSeries());
    const list = Object.values(groups).filter(g => g.items.length >= 2).filter(g => {
      if (!q) return true;
      const qVid = ytVideoIdOf(S.query.trim());
      if (qVid) return g.items.some(it => it.id === qVid);   /* 유튜브 주소 검색 (v2.2.18) */
      // 시리즈 이름이나 그 안의 방송 제목에 검색어(또는 그 동의어)가 걸리면 남긴다
      const terms = searchTermsCached(q);
      if (hitSearch(g.title, terms)) return true;
      return g.items.some(it => hitSearch([it.title, it.koTitle, itemTitle(it)].join(' '), terms));
    }).sort((a, b) => {
      const fa = favs.has(a.key) ? 1 : 0, fb = favs.has(b.key) ? 1 : 0;
      if (fa !== fb) return fb - fa;   // ★ 즐겨찾기 시리즈는 항상 맨 위
      if (sortBy === 'count') return ((b.items.length - a.items.length) * dirMul) || latestOf(b).localeCompare(latestOf(a));
      if (sortBy === 'remain') return ((remainOf(b) - remainOf(a)) * dirMul) || latestOf(b).localeCompare(latestOf(a));
      if (sortBy === 'name') return (a.title.localeCompare(b.title, 'ko')) * (sortDir === 'desc' ? -1 : 1);
      return latestOf(b).localeCompare(latestOf(a)) * dirMul;
    });

    if (!list.length) {
      seriesBox.innerHTML = q
        ? `<div class="empty-state">“${esc(S.query.trim().slice(0, 20))}”에 맞는 시리즈가 없어요.</div>`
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
      if (starCnt > 0) html += `<span class="sr-star-cnt">★ ${starCnt}</span>`;
      html += `<span class="sr-meta">${doneCnt}/${eps.length}화 ${isOpen ? '▴' : '▾'}</span>`;
      html += `</div>`;
      html += `<div class="sr-bar"><div class="sr-fill" style="width:${pct}%"></div></div>`;
      if (isOpen) {
        html += `<div class="sr-eps">` + eps.map(ep => {
          const w = isWatched(ep.id);
          const st = isStar(ep.id);
          return `<div class="sr-ep${w ? ' done' : ''}" data-vid="${esc(ep.id)}">` +
            `<button type="button" class="sr-ep-star${st ? ' on' : ''}" data-srstar="${esc(ep.id)}" aria-label="즐겨찾기 토글" aria-pressed="${st ? 'true' : 'false'}">${st ? '★' : '☆'}</button>` +
            `<span class="sr-ep-t">${esc(itemTitle(ep))}</span>` +
            `<span class="sr-ep-d">${esc((ep.date || '').replace(/-/g, '').slice(2))}</span>` +
            `<button type="button" class="sr-ep-chk${w ? ' on' : ''}" data-srchk="${esc(ep.id)}" aria-label="시청 완료 토글" aria-pressed="${w ? 'true' : 'false'}">${w ? '✓' : ''}</button>` +
            `</div>`;
        }).join('') + `</div>`;
      }
      html += `</div>`;
      return html;
    }).join('');

    const sortLabels = {recent: '최신순', count: '편수 많은 순', remain: '미시청 남은 순', name: '가나다순'};
    const sortArrows = sortDir === 'asc' ? '↑' : '↓';
    const sBtn = $('seriesSortBtn'), sMenu = $('seriesSortMenu');
    if (sBtn && sMenu) {
      sBtn.textContent = `${sortLabels[sortBy] || '최신순'} ${sortArrows}`;
      sMenu.querySelectorAll('[data-ssort]').forEach(opt => {
        const k = opt.dataset.ssort;
        const active = k === sortBy;
        opt.classList.toggle('on', active);
        opt.textContent = active ? `${sortLabels[k]} ${sortArrows}` : sortLabels[k];
        opt.onclick = e => {
          e.stopPropagation();
          if (k === sortBy) {
            S.seriesSortDir = sortDir === 'asc' ? 'desc' : 'asc';
          } else {
            S.seriesSort = k;
            S.seriesSortDir = k === 'name' ? 'asc' : 'desc';
          }
          try {
            localStorage.setItem('bg_series_sort', S.seriesSort);
            localStorage.setItem('bg_series_sort_dir', S.seriesSortDir);
          } catch (err) {}
          sMenu.hidden = true;
          sBtn.setAttribute('aria-expanded', 'false');
          renderSeries();
        };
      });
      sBtn.onclick = e => {
        e.stopPropagation();
        const next = sMenu.hidden;
        sMenu.hidden = !next;
        sBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
      };
      if (!sMenu.dataset.boundDoc) {
        sMenu.dataset.boundDoc = '1';
        document.addEventListener('click', () => {
          if (!sMenu.hidden) { sMenu.hidden = true; sBtn.setAttribute('aria-expanded', 'false'); }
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
        renderAll();
      });
    });
    seriesBox.querySelectorAll('[data-srchk]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        toggleWatched(btn.dataset.srchk);
        renderAll();
      });
    });
    seriesBox.querySelectorAll('[data-vid]').forEach(el => {
      el.addEventListener('click', () => {
        const it = findItemById(el.dataset.vid);
        if (it) openDetail(it);
      });
    });
  }

  /* ── Setlist 둘러보기 (v153) ─────────────────────────────
     시리즈 탭 위의 [시리즈 | Setlist] 토글. 같은 곡을 여러 날 부른 공연을
     한 카드로 묶어 보여 주고, 공연을 누르면 그 방송의 그 구간부터 바로 튼다.
     데이터는 data/setlists.json — 아카이브가 보는 채널 전원의 가창 기록
     (mechatu-ne·かいだのおんがくしつ·すぺしゃーれ·MediColle·seto.li·2434song 병합). */
  const MECHA_CH = {
    '緋八マナ': 'mana',
    '星導ショウ': 'oriens', '伊波ライ': 'oriens', '佐伯イッテツ': 'oriens', '赤城ウェン': 'oriens',
    '宇佐美リト': 'oriens', '叢雲カゲツ': 'oriens', '小柳ロウ': 'oriens',
    /* v2.0.0 — 수집 범위 확장: 아카이브가 보는 채널 전원 */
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
  const MECHA_KO = {
    '緋八マナ': '마나', '星導ショウ': '쇼', '伊波ライ': '라이', '佐伯イッテツ': '잇테츠',
    '赤城ウェン': '웬', '宇佐美リト': '리토', '叢雲カゲツ': '카게츠', '小柳ロウ': '로우',
    '甲斐田晴': '하루', '神永タイガ': '타이가', '山田龍一郎': '류이치로', 'Sonny Brisko': '써니',
    '風楽奏斗': '카나토', 'セラフ・ダズルガーデン': '세라프', '渡会雲雀': '히바리', '四季凪アキラ': '아키라',
    '不破湊': '후와', '加賀美ハヤト': '하야토', '剣持刀也': '켄모치', '弦月藤士郎': '토지로', '長尾景': '나가오',
    '北見遊征': '키타미', '魁星': '카이세이', '榊ネス': '사카키',
    '七瀬すず菜': '스즈나', '早乙女ベリー': '베리', '雲母たまこ': '타마코', '酒寄颯馬': '사쿠라이',
    '渚トラウト': '나기사', '城瀬いすみ': '이스미', '皇れお': '레오', '篠宮ゆの': '유노',
    '花籠つばさ': '츠바사', 'すぷれあ': '스프레아',
    'リュール・ファクトゥール': '뤼에르', 'ロビュスト・ファクトゥール': '로뷔스트',
    '叶': '카나에', '葛葉': '쿠즈하'
  };
  /* 풀네임 — LIVER_DICT(라이버 사전 JSON)를 아직 못 받았거나 실패해도
     '호', '호시', '호시루베 쇼' 처럼 성·풀네임 어느 쪽으로 쳐도 걸리게 같이 넣는다 (v2.2.18) */
  const MECHA_KO_FULL = {
    '緋八マナ': '히바치 마나', '星導ショウ': '호시루베 쇼', '伊波ライ': '이나미 라이',
    '佐伯イッテツ': '사에키 잇테츠', '赤城ウェン': '아카기 웬', '宇佐美リト': '우사미 리토',
    '叢雲カゲツ': '무라쿠모 카게츠', '小柳ロウ': '코야나기 로우', '甲斐田晴': '카이다 하루',
    '神永タイガ': '카미나가 타이가', '山田龍一郎': '야마다 류이치로', 'Sonny Brisko': '써니 브리스코',
    '風楽奏斗': '후우라 카나토', 'セラフ・ダズルガーデン': '세라프 다즐가든', '渡会雲雀': '와타라이 히바리',
    '四季凪アキラ': '시키나기 아키라', '不破湊': '후와 미나토', '加賀美ハヤト': '카가미 하야토',
    '剣持刀也': '켄모치 토야', '弦月藤士郎': '겐즈키 토지로', '長尾景': '나가오 케이',
    '北見遊征': '키타미 유우세이', '魁星': '카이세이', '榊ネス': '사카키 네스',
    '七瀬すず菜': '나나세 스즈나', '早乙女ベリー': '사오토메 베리', '雲母たまこ': '키라라 타마코',
    '酒寄颯馬': '사카요리 소마', '渚トラウト': '나기사 트라우트', '城瀬いすみ': '시로세 이스미',
    '皇れお': '스메라기 레오', '篠宮ゆの': '시노미야 유노', '花籠つばさ': '하나카고 츠바사',
    'すぷれあ': '스프레아', '叶': '카나에', '葛葉': '쿠즈하'
  };

  function seriesView(){
    if (S.seriesView) return S.seriesView;
    let v = 'series';
    try { v = localStorage.getItem('bg_series_view') === 'setlist' ? 'setlist' : 'series'; } catch (e) {}
    S.seriesView = v;
    return v;
  }
  function renderSeriesPage(){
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
            S.seriesView = b.dataset.sview === 'setlist' ? 'setlist' : 'series';
            try { localStorage.setItem('bg_series_view', S.seriesView); } catch (e) {}
            renderAll();
          };
        });
      }
    }
    if (view === 'setlist') renderSetlistBrowse();
    else renderSeries();
  }

  function setlistPerf(vid, s, user){
    const it = S.items.get(vid) || null;
    const meta = setlistMeta[vid] || {};
    const names = Array.isArray(s.m) ? s.m.map(i => mechaMembers[i]).filter(Boolean) : [];
    return {
      vid: vid,
      title: String(s.title || s.t || '').trim(),
      orig: String(s.orig || s.o || '').trim(),
      start: Number(s.start != null ? s.start : s.s) || 0,
      end: (s.end != null && s.end !== '') ? Number(s.end) : ((s.e != null && s.e !== '') ? Number(s.e) : null),
      singers: String(s.singers || ''),
      members: names,
      date: (it && it.date) || meta.d || '',
      bt: it ? itemTitle(it) : String(meta.t || ''),
      ch: (it && it.ch) || '',
      user: !!user
    };
  }
  function collectSetlistPerfs(){
    const out = [];
    if (setlistMap) {
      Object.keys(setlistMap).forEach(vid => {
        (setlistMap[vid] || []).forEach(s => out.push(setlistPerf(vid, s, false)));
      });
    }
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.indexOf(SEG_PREFIX) !== 0) continue;
        const vid = k.slice(SEG_PREFIX.length);
        if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) continue;
        segRecOf(vid).items.filter(s => s && s.id && !s.deletedAt).forEach(s => {
          out.push(setlistPerf(vid, {title: s.title || '내 구간', orig: '', start: s.start, end: s.end, singers: '', m: []}, true));
        });
      }
    } catch (e) {}
    return out;
  }
  /* 歌 목록에서 쇼츠·클립을 기본 제외 — 원본 아이템이 있으면 isShortOrClip, 없으면 제목·방송명으로 (v2.2.18) */
  function slgPerfIsShortOrClip(p){
    const it = (S.items && S.items.get) ? S.items.get(p.vid) : null;
    if (it) return isShortOrClip(it);
    const t = [p.bt, p.title].filter(Boolean).join(' ');
    if (/#shorts?\b/i.test(t)) return true;
    /* 【演奏切り抜き】 완곡 연주 커버는 클립으로 보지 않는다 (v2.2.20) */
    if (/切り抜き|きりぬき|切りぬき/i.test(t) && !/演奏切り抜き/.test(t)) return true;
    return false;
  }

  /* '내 채널' — 내 아카이브에 있는 방송이거나, 내가 켜 둔 개인 라이버의 곡 */
  function setlistPerfIsMine(p){
    if (p.user) return true;
    const it = S.items.get(p.vid);
    if (it && it.ch && S.chMap[it.ch]) return true;
    return p.members.some(n => {
      const c = MECHA_CH[n];
      return !!(c && S.chMap[c] && isPersonal(c));
    });
  }
  function perfMatchesLiver(p, liver){
    if (!liver || liver === 'all') return true;
    if (liver === 'mine') return setlistPerfIsMine(p);
    return p.members.indexOf(liver) >= 0;
  }
  function setlistGroups(perfs){
    const map = new Map();
    perfs.forEach(p => {
      if (!p.title) return;
      const key = p.title.toLowerCase();
      let g = map.get(key);
      if (!g) { g = {key: key, title: p.title, orig: '', members: new Set(), perfs: []}; map.set(key, g); }
      if (!g.orig && p.orig) g.orig = p.orig;
      p.members.forEach(n => g.members.add(n));
      g.perfs.push(p);
    });
    return Array.from(map.values());
  }
  function slgLatest(g){ return g.perfs.reduce((m, p) => ((p.date || '') > m ? (p.date || '') : m), ''); }

  function renderSetlistBrowse(){
    const box = seriesBox;
    if (!box) return;
    const sort = S.slSort || (S.slSort = (() => { try { return localStorage.getItem('bg_sl_sort') || 'recent'; } catch (e) { return 'recent'; } })());
    const sortHtml =
          `<span class="slg-sort-wrap" id="slgSortWrap">` +
            `<button type="button" id="slgSortBtn" class="sr-sort-sel" aria-haspopup="listbox" aria-expanded="false">${sort === 'name' ? '가나다순' : (sort === 'count' ? '많이 부른 순' : '최신순')} ▾</button>` +
            `<div class="sr-sort-menu" id="slgSortMenu" role="listbox" hidden>` +
              `<button type="button" class="sr-sort-opt${sort === 'recent' ? ' on' : ''}" data-slsort="recent">최신순</button>` +
              `<button type="button" class="sr-sort-opt${sort === 'name' ? ' on' : ''}" data-slsort="name">가나다순</button>` +
              `<button type="button" class="sr-sort-opt${sort === 'count' ? ' on' : ''}" data-slsort="count">많이 부른 순</button>` +
            `</div>` +
          `</span>`;
    const showSlSearch = !!(S.slSearchOpen || '');
    const qChip = !showSlSearch && (S.slq || '').trim()
      ? `<button type="button" class="slg-qchip" id="slgQChip" aria-label="검색어 지우기">“${esc((S.slq || '').trim())}”<b aria-hidden="true">×</b></button>`
      : '';
    box.innerHTML =
        `<div class="slg-tools" id="slgTools"${showSlSearch ? '' : ' hidden'}>` +
          `<div class="slg-search"><span class="slg-search-ic" aria-hidden="true">${SEARCH_SVG}</span>` +
          `<input type="text" id="slgQ" placeholder="곡 · 원곡 · 라이버 검색" autocomplete="off" enterkeyhint="search" value="${esc(S.slq || '')}">` +
          `</div>` +
        `</div>` +
      `<div class="slg-count-row">${qChip}<span class="slg-count" id="slgCount"></span>${sortHtml}</div>` +
      `<div class="slg-list" id="slgList"></div>`;
    const inp = $('slgQ');
    if (inp) {
      inp.oninput = () => { S.slq = inp.value; renderSlgList(); };
      /* Enter — 키보드만 내리지 않고 검색창도 접는다. 검색어는 칩으로 남긴다 (v2.2.18) */
      inp.onkeydown = e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          S.slq = inp.value;
          inp.blur();
          S.slSearchOpen = false;
          renderSetlistBrowse();
        }
      };
    }
    const chipBtn = $('slgQChip');
    if (chipBtn) {
      chipBtn.onclick = () => {
        S.slq = '';
        renderSetlistBrowse();     /* 검색창은 접힌 채로, 결과만 전체로 */
        renderSlgList();
      };
    }
    const sBtn = $('slgSortBtn'), sMenu = $('slgSortMenu');
    if (sBtn && sMenu) {
      sBtn.onclick = ev => {
        ev.stopPropagation();
        const open = sMenu.hidden;
        sMenu.hidden = !open;
        sBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
      document.addEventListener('click', function closeSlgSort(ev){
        if (!sMenu.isConnected) { document.removeEventListener('click', closeSlgSort); return; }
        if (!sMenu.hidden && !sMenu.contains(ev.target) && ev.target !== sBtn) {
          sMenu.hidden = true;
          sBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }
    box.querySelectorAll('[data-slsort]').forEach(b => {
      b.onclick = () => {
        S.slSort = b.dataset.slsort;
        try { localStorage.setItem('bg_sl_sort', S.slSort); } catch (e) {}
        renderSetlistBrowse();
      };
    });
    renderSlgList();
  }

  function slgLiverSearchText(n){
    const it = LIVER_DICT.liverByName.get(normName(n));
    const full = MECHA_KO_FULL[n] || '';
    const short = MECHA_KO[n] || '';
    const base = [it && it.ja, it && it.ko, it && it.en].concat((it && it.aliases) || []).filter(Boolean).join(' ');
    return [base, full, short, n, kanaToHangul(n || '')].filter(Boolean).join(' ');
  }
  function slgLiverLabel(n){
    const it = LIVER_DICT.liverByName.get(normName(n));
    return (it && it.ko) || MECHA_KO[n] || n;
  }
  function topChJaList(){
    if (!S.curCh || S.curCh === 'all') return [];
    const ch = S.chMap[S.curCh];
    const it = LIVER_DICT.liverByKey.get(S.curCh) || (ch && LIVER_DICT.liverByName.get(normName(ch.name)));
    if (it && it.ja) return [it.ja];
    const u = LIVER_DICT.unitByKey.get(S.curCh) || (ch && LIVER_DICT.unitByName.get(normName(ch.name)));
    if (u && Array.isArray(u.members)) {
      return u.members.map(k => { const m = LIVER_DICT.liverByKey.get(k); return m && m.ja; }).filter(Boolean);
    }
    return [];
  }

  /* 歌 화면 오른쪽 도구 — ▶(결과 전체 재생) · 🔀(셔플). 결과가 없으면 잠근다 */
  function setSlgHeaderQueue(queue){
    const arr = Array.isArray(queue) ? queue : [];
    const pb = $('slgPlayBtn'), sb = $('slgShufBtn');
    if (pb) {
      pb.innerHTML = PLAY_SVG;
      pb.disabled = !arr.length;
      pb.classList.toggle('is-off', !arr.length);
      pb.onclick = () => { if (arr.length) playQueueFromList(arr, 0, false); };
    }
    if (sb) {
      sb.innerHTML = SHUF_SVG;
      sb.disabled = !arr.length;
      sb.classList.toggle('is-off', !arr.length);
      sb.onclick = () => { if (arr.length) playQueueFromList(arr, Math.floor(Math.random() * arr.length), true); };
    }
  }

  function renderSlgList(){
    const listEl = $('slgList'), cntEl = $('slgCount');
    if (!listEl) return;
    const all = collectSetlistPerfs();
    const hasTopCh = !!(S.curCh && S.curCh !== 'all');
    const tJas = topChJaList();
    const qVidScoped = ytVideoIdOf((S.slq || '').trim());   /* 주소를 넣으면 채널 범위를 넘어 그 영상만 */
    const scoped = (hasTopCh && !qVidScoped)
      ? all.filter(p => p.ch === S.curCh || (tJas.length && tJas.some(j => p.members.indexOf(j) >= 0)))
      : all;
    /* 필터는 상단 한 줄로 — ♡ 토글이 '저장한 곡만', 나머지는 채널 칩·검색이 맡는다 */
    const likedList = loadLikedSongs();
    const likedOn = S.slLiver === 'liked';
    const likeBtn = $('toggleLikeSongsBtn');
    if (likeBtn) {
      likeBtn.innerHTML = likedOn ? LIKE_ON_SVG : LIKE_SVG;
      likeBtn.classList.toggle('on', likedOn);
      likeBtn.setAttribute('aria-pressed', likedOn ? 'true' : 'false');
      likeBtn.setAttribute('aria-label', likedOn ? '전체 곡 보기' : '저장한 곡만 보기');
      likeBtn.onclick = () => { S.slLiver = likedOn ? 'all' : 'liked'; renderSlgList(); };
    }
    const basePerfs0 = likedOn
      ? (hasTopCh ? likedList.filter(p => p.ch === S.curCh || (tJas.length && tJas.some(j => (p.members || []).indexOf(j) >= 0))) : likedList)
      : scoped;
    /* 쇼츠·클립은 기본으로 뺀다 — 시리즈 탭과 같은 규칙 (v2.2.18) */
    const basePerfs = basePerfs0.filter(p => !slgPerfIsShortOrClip(p) || (qVidScoped && p.vid === qVidScoped));
    const q = (S.slq || '').trim().toLowerCase();
    const qVid = ytVideoIdOf((S.slq || '').trim());
    const qParts = q ? q.split(/\s+/).filter(Boolean) : [];
    const perfMatchesQ = p => {
      if (!qParts.length) return true;
      if (qVid) return p.vid === qVid;            /* 유튜브 주소·ID를 붙여넣으면 그 영상만 */
      const memArr = p.members || [];
      const memText = memArr.map(slgLiverSearchText).join(' ');
      const hay = [p.title, p.orig, memText, p.bt, p.singers].join(' ');
      return qParts.every(pt => {
        if (pt === '솔로' || pt === '1인') return memArr.length === 1;
        if (pt === '듀엣' || pt === '2인') return memArr.length === 2;
        if (pt === '3인') return memArr.length === 3;
        if (pt === '4인') return memArr.length === 4;
        if (pt === '단체') return memArr.length >= 4;
        return hitSearch(hay, searchTermsCached(pt));
      });
    };
    const perfs = qParts.length ? basePerfs.filter(perfMatchesQ) : basePerfs;
    let groups = setlistGroups(perfs);
    const sort = S.slSort || 'recent';
    groups.sort((a, b) => {
      if (sort === 'name') return a.title.localeCompare(b.title, 'ja');
      if (sort === 'count') return (b.perfs.length - a.perfs.length) || slgLatest(b).localeCompare(slgLatest(a));
      return slgLatest(b).localeCompare(slgLatest(a)) || a.title.localeCompare(b.title, 'ja');
    });
    if (!groups.length) {
      if (cntEl) cntEl.textContent = '';
      listEl.innerHTML = `<div class="empty-state">${q || likedOn
        ? '이 조건에 맞는 곡이 없어요.'
        : (setlistMap ? 'Setlist 곡이 아직 없어요.' : 'Setlist 를 불러오는 중…')}</div>`;
      setSlgHeaderQueue([]);
      return;
    }
    const MAX = 500;
    const shown = groups.slice(0, MAX);
    const perfCnt = groups.reduce((n, g) => n + g.perfs.length, 0);
    if (cntEl) cntEl.textContent = `${groups.length}종 · ${perfCnt}곡`;
    const flatQueue = [];
    shown.forEach(g => g.perfs.slice().sort((a, b) => (String(b.date).localeCompare(String(a.date))) || (a.start - b.start)).forEach(p => flatQueue.push(p)));
    setSlgHeaderQueue(flatQueue);
    listEl.innerHTML = shown.map(g => slgCardHtml(g)).join('') +
      (groups.length > MAX ? `<div class="slg-more">${groups.length - MAX}곡 더 있어요 · 검색으로 좁혀 보세요</div>` : '');
    listEl.querySelectorAll('[data-g]').forEach(b => {
      b.onclick = () => {
        const k = b.dataset.g;
        S.slgOpen = S.slgOpen || {};
        S.slgOpen[k] = !S.slgOpen[k];
        renderSlgList();
      };
    });
    listEl.querySelectorAll('[data-perf]').forEach(b => {
      b.onclick = () => {
        const idx = flatQueue.findIndex(x => x.vid === b.dataset.vid && Math.floor(x.start) === Math.floor(Number(b.dataset.start) || 0));
        openSetlistPerf({
          vid: b.dataset.vid,
          start: Number(b.dataset.start) || 0,
          end: b.dataset.end === '' ? null : Number(b.dataset.end),
          title: b.dataset.title || ''
        }, flatQueue, idx >= 0 ? idx : 0);
      };
    });
    listEl.querySelectorAll('[data-like-perf]').forEach(b => {
      b.onclick = ev => {
        ev.stopPropagation();
        const vid = b.dataset.vid, start = Number(b.dataset.start) || 0;
        const found = flatQueue.find(x => x.vid === vid && Math.floor(x.start) === Math.floor(start)) || {
          vid, start, end: b.dataset.end === '' ? null : Number(b.dataset.end), title: b.dataset.title || '', orig: b.dataset.orig || '', bt: b.dataset.bt || '', date: b.dataset.date || ''
        };
        toggleLikedSong(found);
        renderSlgList();
      };
    });
  }

  function slgCardHtml(g){
    const open = !!(S.slgOpen && S.slgOpen[g.key]);
    const perfs = g.perfs.slice().sort((a, b) => (String(b.date).localeCompare(String(a.date))) || (a.start - b.start));
    const memAll = Array.from(g.members).map(slgLiverLabel);
    const mem = memAll.slice(0, 3).join(' · ') + (memAll.length > 3 ? ` 외 ${memAll.length - 3}` : '');
    const sub = [g.orig, mem].filter(Boolean).join(' · ');
    let h = `<div class="slg-card${open ? ' open' : ''}">` +
      `<button type="button" class="slg-head" data-g="${esc(g.key)}" aria-expanded="${open}">` +
        `<span class="slg-t"><b>${esc(g.title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>` +
        `<span class="slg-c">${perfs.length}회</span>` +
      `</button>`;
    if (open) {
      h += `<div class="slg-perfs">` + perfs.map(p => {
        const d = p.date ? p.date.slice(2).replace(/-/g, '') : '';
        const bt = p.bt || (p.user ? '내 구간' : '유튜브');
        const liked = isLikedSong(p.vid, p.start);
        return `<div class="slg-perf-wrap">` +
          `<button type="button" class="slg-perf" data-perf="1" data-vid="${esc(p.vid)}" data-start="${p.start}" data-end="${p.end == null ? '' : p.end}" data-title="${esc(p.title)}" title="${esc(bt)}">` +
            `<span class="slg-pd">${esc(d)}</span>` +
            `<span class="slg-pb">${esc(bt)}</span>` +
            `<span class="slg-pt">${esc(fmtClock(p.start))}</span>` +
          `</button>` +
          `<button type="button" class="sl-like-btn${liked ? ' on' : ''}" data-like-perf="1" data-vid="${esc(p.vid)}" data-start="${p.start}" data-end="${p.end == null ? '' : p.end}" data-title="${esc(p.title)}" data-orig="${esc(p.orig || '')}" data-bt="${esc(bt)}" data-date="${esc(p.date || '')}" aria-label="저장한 곡">${liked ? '♥' : '♡'}</button>` +
        `</div>`;
      }).join('') + `</div>`;
    }
    return h + `</div>`;
  }

  /* Setlist 둘러보기의 공연 한 줄 → 그 방송 상세를 열고 그 구간부터 재생 */
  function setlistSyntheticItem(vid){
    const meta = setlistMeta[vid] || {};
    const songs = setlistsOf(vid);
    const names = [];
    songs.forEach(s => (s.m || []).forEach(i => { const n = mechaMembers[i]; if (n && names.indexOf(n) < 0) names.push(n); }));
    let ch = '';
    for (const n of names) { const c = MECHA_CH[n]; if (c && S.chMap[c]) { ch = c; break; } }
    return {
      id: vid, ch: ch, chName: ch ? '' : '유튜브',
      date: meta.d || '', title: meta.t || '', duration: '', status: '', src: 'setlist'
    };
  }
  function openSetlistPerf(p, queue, qIdx){
    if (!p || !p.vid) return;
    segState.queue = (Array.isArray(queue) && queue.length) ? queue : null;
    segState.queueIdx = typeof qIdx === 'number' ? qIdx : 0;
    const it = findItemById(p.vid) || setlistSyntheticItem(p.vid);
    openDetail(it);
    openSegPanel(it, {target: {start: p.start, end: p.end, title: p.title}, play: true});
    if (sheetEl) sheetEl.scrollTop = 0;
  }
  function playQueueFromList(queue, startIdx, shuffle){
    if (!Array.isArray(queue) || !queue.length) return;
    const idx = Math.max(0, Math.min(startIdx || 0, queue.length - 1));
    const p = queue[idx];
    if (!p || !p.vid) return;
    const it = findItemById(p.vid) || setlistSyntheticItem(p.vid);
    segState.queue = queue;
    segState.queueIdx = idx;
    segState.shuffle = !!shuffle;
    segState.repeat = 'all';
    segState.open = false;
    segState.itemId = it.id;
    segState.item = it;
    segState.vid = playableVideoId(it) || p.vid;
    segState.items = segItemsFor(it);
    const k = segState.items.findIndex(s => Math.floor(s.start) === Math.floor(p.start));
    segState.idx = k >= 0 ? k : 0;
    const start = Math.max(0, Math.floor(p.start || 0));
    segState.time = start;
    segState.playing = true;
    const mini = $('segMini');
    if (mini) mini.hidden = false;
    document.body.classList.add('has-seg-mini');
    updateSegUI();
    mountSegPlayer({time: start, play: true});
    requestAnimationFrame(syncSegDockPos);
  }

  /* ── 목록 ─────────────────────────────────────────────
     카드 한 장은 달력 목록과 보관함 '볼 예정 방송'이 같이 쓴다. */
  function epCardHtml(it, opt){
    const o = opt || {};
    const title = itemTitle(it);
    const watched = isWatched(it.id);
    const todo = isTodo(it.id);
    const star = isStar(it.id);
    const memo = getMemo(it.id);
    const sum = summaryText(it);
    const upcoming = isUpcoming(it);
    const tags = getTags(it);
    const tStr = fmtTime(it.time);
    const dStr = fmtDur(it.duration);
    const tagHtml = it.isCustom
      ? `<span class="tag custom">${esc(KIND_LABEL[it.kind] || '일정')}</span>`
      : ((it.status === 'done' || sum) ? `<span class="tag done">요약</span>` : (upcoming ? `<span class="tag up">예정</span>` : ''));
    /* Setlist 곡이 있는 방송은 카드에도 Setlist 배지를 먼저 */
    const catHtml = tagBadgesHtml(tags.slice(0, 3));
    const dateTxt = o.shortDate ? (it.date || '').slice(2).replace(/-/g, '') : (o.fullDate ? (it.date || '') : (it.date || '').slice(5).replace('-', '/'));
    return `<div class="ep-card" data-vid="${esc(it.id)}">` +
      `<div class="ep-thumb"><img src="${thumbSrc(it)}"${isTweetImg(thumbSrc(it)) ? ' referrerpolicy="no-referrer"' : ''} data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">` +
      (dStr ? `<span class="dur">${esc(dStr)}</span>` : '') +
      `</div>` +
      `<div class="ep-meta">` +
      `<div class="ep-top"><span class="ep-ch">${esc(chLabel(it))}</span>` +
      `<span>${esc(dateTxt)}${tStr ? ' ' + esc(tStr) : ''}</span>` +
      tagHtml + catHtml +
      (todo ? `<span class="tag todo" title="보관함">${BM_SVG}</span>` : '') +
      `</div>` +
      `<div class="ep-title">${esc(title)}</div>` +
      (memo ? `<div class="ep-memo">💬 ${esc(memo)}</div>` : (sum ? `<div class="ep-sum">${esc(sum)}</div>` : '')) +
      `</div>` +
      `<div class="ep-btns">` +
        `<button type="button" class="mini-act star${star ? ' on' : ''}" data-star="${esc(it.id)}" aria-label="즐겨찾기 별" title="즐겨찾기">★</button>` +
        `<button type="button" class="mini-act bm${todo ? ' on' : ''}" data-todo="${esc(it.id)}" aria-label="보관함 담기" aria-pressed="${todo ? 'true' : 'false'}" title="보관함 담기">${BM_SVG}</button>` +
        `<button type="button" class="mini-act chk${watched ? ' on' : ''}" data-chk="${esc(it.id)}" aria-label="시청 완료" title="시청 완료">完</button>` +
      `</div>` +
      `</div>`;
  }

  function bindEpCards(root){
    if (!root) return;
    root.querySelectorAll('[data-star]').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); toggleStar(btn.dataset.star); renderAll(); });
    });
    root.querySelectorAll('[data-todo]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        toggleTodo(btn.dataset.todo);
        toast(isTodo(btn.dataset.todo) ? '보관함에 담았어요' : '보관함에서 뺐어요');
        renderAll();
      });
    });
    root.querySelectorAll('[data-chk]').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); toggleWatched(btn.dataset.chk); renderAll(); });
    });
    root.querySelectorAll('.ep-card').forEach(card => {
      card.addEventListener('click', () => {
        const it = findItemById(card.dataset.vid);
        if (it) openDetail(it);
      });
    });
  }

  function renderList(items){
    const sorted = items.slice().sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
    listCountEl.textContent = `${sorted.length}건`;
    listTitleEl.textContent = S.curHash ? `${S.curHash} 모아보기` : (S.query.trim() ? '검색 결과' : ((S.tab === 'cal' && S.zoom === 'year') ? `${S.curMonth.slice(0, 4)}년 목록` : `${Number(S.curMonth.slice(5))}월 목록`));

    if (!sorted.length) {
      epListEl.innerHTML = '<div class="empty-state">조건에 맞는 기록이 없어요.</div>';
      return;
    }
    epListEl.innerHTML = sorted.map(it => epCardHtml(it)).join('');
    bindEpCards(epListEl);
  }

  /* ── 스크랩 모아보기 목록 ──────────────────────────
     opt.byMonth — 연 단위로 볼 때 달마다 묶어서 */
  function renderMemoList(entries, opt){
    const o = opt || {};
    const q = S.query.trim();
    listCountEl.textContent = `${entries.length}건`;
    listTitleEl.textContent = S.curHash ? `${S.curHash} 모아보기` : (q ? '스크랩 검색 결과' : (o.byMonth ? `${(S.curMonth || TODAY).slice(0, 4)}년 스크랩` : '내 스크랩'));
    if (!entries.length) {
      epListEl.innerHTML =
        '<div class="empty-state">아직 모은 스크랩이 없어요.<br>오른쪽 아래 <b>＋</b> 로 트윗 캡처·메모를 남겨 보세요.</div>';
      return;
    }
    const DOW = ['일','월','화','수','목','금','토'];
    const monthCounts = {};
    if (o.byMonth) entries.forEach(e => { const mk = (e.date || '').slice(0, 7); monthCounts[mk] = (monthCounts[mk] || 0) + 1; });
    let lastDay = '';
    let lastMonth = '';
    epListEl.innerHTML = entries.map(e => {
      let head = '';
      if (o.byMonth) {
        const mk = (e.date || '').slice(0, 7);
        if (mk && mk !== lastMonth) {
          lastMonth = mk;
          lastDay = '';
          head += `<div class="memo-month">${Number(mk.slice(5, 7))}월 스크랩 <em>${monthCounts[mk] || 0}개</em></div>`;
        }
      }
      if (e.date !== lastDay) {
        lastDay = e.date;
        const dt = new Date(e.date + 'T00:00:00');
        const dow = isNaN(dt.getTime()) ? '' : ` (${DOW[dt.getDay()]})`;
        head += `<div class="memo-day">${esc(e.date.replace(/-/g, '.'))}${dow}</div>`;
      }
      const ch = e.ch ? (S.chMap[e.ch] ? chLabel({ch: e.ch}) : e.ch) : '';
      const kindTag = e.custom
        ? `<span class="tag custom">${esc(KIND_LABEL.memo)}</span>`
        : '<span class="tag cat">한줄 후기</span>';
      const tags = extractHashtags(e.note).slice(0, 4)
        .map(t => `<span class="tag cat">${esc(t)}</span>`).join('');
      /* 태그는 아래 칩으로 보여주니 본문에서는 빼고 읽기 쉽게 */
      const noteBody = tags ? (e.note || '').replace(/#[0-9A-Za-z가-힣ぁ-んァ-ヶ一-龥_]+/g, '').replace(/[ \t]+$/gm, '').trim() : (e.note || '');
      const tw = e.tweet || null;
      const fulls = (tw && tw.photoFull && tw.photoFull.length) ? tw.photoFull : [];
      const shots = tw
        ? ''   /* 트윗은 본문 아래 1~4장 격자로 전부 보여준다 */
        : ((e.imgs && e.imgs.length)
          ? `<div class="mc-shots">` + e.imgs.slice(0, 2).map((src, i) =>
              `<img src="${esc(src)}" alt="" loading="lazy"${isTweetImg(src) ? ' referrerpolicy="no-referrer"' : ''}${fulls[i] ? ` data-full="${esc(fulls[i])}"` : ''}>`).join('') +
            (e.imgs.length > 2 ? `<span class="more">+${e.imgs.length - 2}</span>` : '') + `</div>`
          : (e.custom ? '' : `<div class="mc-shots"><img src="${thumbSrc(e.item)}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy"></div>`));
      const quote = tw && tw.quote
        ? `<div class="mc-quote">↪ <b>@${esc(tw.quote.handle || '')}</b> ${esc(tweetFirstLine(tw.quote.text, 70))}</div>` : '';
      const titleHtml = tw && tw.handle
        ? `${esc(e.title)} <span class="mc-handle">@${esc(tw.handle)}</span>`
        : esc(e.title);
      const body = `<div class="mc-top">${ch ? `<span class="mc-ch">${esc(ch)}</span>` : ''}${kindTag}</div>` +
        `<div class="mc-title">${titleHtml}</div>` +
        (noteBody ? `<div class="mc-note">${esc(noteBody)}</div>` : '') +
        quote +
        (tags ? `<div class="mc-tags">${tags}</div>` : '');
      const grid = (tw && e.imgs && e.imgs.length)
        ? `<div class="mc-grid n${Math.min(4, e.imgs.length)}">` + e.imgs.slice(0, 4).map((src, i) =>
            `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer"${fulls[i] ? ` data-full="${esc(fulls[i])}"` : ''}>`).join('') + `</div>`
        : '';
      return head + `<div class="memo-card${tw ? ' tw-card' : ''}" data-mid="${esc(e.id)}"><div style="min-width:0">${body}${grid}</div>${shots}</div>`;
    }).join('');
    epListEl.querySelectorAll('.memo-card').forEach(card => {
      card.addEventListener('click', ev => {
        const im = ev.target && ev.target.closest ? ev.target.closest('img[data-full]') : null;
        if (im) { ev.stopPropagation(); window.open(im.dataset.full, '_blank', 'noopener'); return; }
        const it = findItemById(card.dataset.mid);
        if (it) openDetail(it);
      });
    });
  }

  /* ── 클립보드 ───────────────────────────────────────── */
  async function copyText(text){
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  function copyPayload(it){
    const url = ytUrlOf(it);
    const head = `[${it.date}${it.time ? ' ' + fmtTime(it.time) : ''} · ${chLabel(it)}] ${it.title}`;
    return url ? `${head}\n${url}` : head;
  }

  /* 피클 채팅에 그대로 붙여넣는 요청 문구 — 제목·채널·날짜·링크까지 담는다 */
  function pickleRequest(it){
    const url = ytUrlOf(it);
    const tStr = fmtTime(it.time);
    const dStr = fmtDur(it.duration);
    const lines = [
      '이 방송 요약해줘.',
      '',
      `제목: ${itemTitle(it)}`,
      `채널: ${chLabel(it)}`,
      `날짜: ${it.date}${tStr ? ' ' + tStr : ''}${dStr ? ' (' + dStr + ')' : ''}`
    ];
    if (url) lines.push(`링크: ${url}`);
    lines.push('');
    lines.push('내용 빠짐없이 정리해줘.');
    lines.push(`그리고 내 드라이브 archive-backup.json 의 summaries["${it.id}"] 에 바로 넣어줘.`);
    lines.push("koTitle 에는 한국어 제목, text 에는 정리한 본문(어록 줄은 '│ ' 로 시작)을 넣고 updatedAt 은 지금 시각으로 맞춰줘.");
    return lines.join('\n');
  }

  /* ── 요약 속 어록 — '│ ' 로 시작하는 줄을 인용 박스로 ──────── */
  const KANA_RE = /[\u3040-\u30ff\u31f0-\u31ff]/;
  function hexToRgb(hex){
    const m = String(hex || '').trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return null;
    let v = m[1];
    if (v.length === 3) v = v[0] + v[0] + v[1] + v[1] + v[2] + v[2];
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  }
  function relLum(rgb){
    const c = rgb.map(x => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  /* ── 채널색 세로선 — 색상(hue)·채도(saturation)는 그대로 두고 명도(lightness)만 옮긴다.
     회색·검정과 섞으면 파스텔 색이 죽어서, HSL에서 l만 목표 밝기까지 조금씩 내리거나 올린다. */
  function rgbToHsl(rgb){
    const r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return [h * 60, s, l];
  }
  function hslToRgb(h, s, l){
    h = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs((h / 60) % 2 - 1));
    const m = l - c / 2;
    let p;
    if (h < 60) p = [c, x, 0];
    else if (h < 120) p = [x, c, 0];
    else if (h < 180) p = [0, c, x];
    else if (h < 240) p = [0, x, c];
    else if (h < 300) p = [x, 0, c];
    else p = [c, 0, x];
    return p.map(v => Math.round(Math.max(0, Math.min(1, v + m)) * 255));
  }
  function hexOfRgb(rgb){
    return '#' + rgb.map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
  }
  /* 색상·채도 고정, 명도만 dir(-1 어둡게 / +1 밝게) 방향으로 목표 상대휘도까지 */
  function fitEdgeLightness(rgb, target, dir){
    const hsl = rgbToHsl(rgb);
    let out = rgb;
    for (let i = 1; i <= 60; i++) {
      const l = Math.max(0.05, Math.min(0.95, hsl[2] + dir * i * 0.01));
      const c = hslToRgb(hsl[0], hsl[1], l);
      out = c;
      const lum = relLum(c);
      if (dir < 0 ? lum <= target : lum >= target) break;
      if (l <= 0.05 || l >= 0.95) break;
    }
    return out;
  }
  /* 라이트: 흰 배경에 너무 밝은 색만 살짝 진하게 / 다크: 거의 검은 색만 살짝 밝게,
     나머지는 채널 원색 그대로. 테마 선택은 style.css의 prefers-color-scheme이 한다. */
  function quoteEdgeColors(color){
    const rgb = hexToRgb(color);
    if (!rgb) return null;
    const hex = hexOfRgb(rgb);
    const L = relLum(rgb);
    const light = L > 0.36 ? hexOfRgb(fitEdgeLightness(rgb, 0.29, -1)) : hex;
    const dark = L < 0.06 ? hexOfRgb(fitEdgeLightness(rgb, 0.13, 1)) : hex;
    return { light, dark };
  }
  /* 한 줄에 '원문 — 번역' 이 같이 있으면 쌍으로 나눈다 */
  function splitQuotePair(s){
    const m = s.match(/^(.+?)\s+[—–]\s+(.+)$/) || s.match(/^(.+?)\s+\/\s+(.+)$/);
    if (!m) return null;
    const a = m[1].trim(), b = m[2].trim();
    if (!a || !b) return null;
    if (KANA_RE.test(a) && !KANA_RE.test(b)) return [a, b];
    if (!KANA_RE.test(a) && KANA_RE.test(b)) return [b, a];
    return null;
  }
  /* 어록 한 칸 — 원문(일본어·영어)은 .q-ja, 번역은 .q-ko, 한 줄짜리는 .q-line */
  function quoteItemHtml(q, edge){
    const orig = q.ja || q.en || '';
    let inner = '';
    if (orig) inner += `<div class="${q.ja ? 'q-ja' : 'q-line'}">${esc(orig)}</div>`;
    if (q.ko) inner += `<div class="${orig ? 'q-ko' : 'q-line'}">${esc(q.ko)}</div>`;
    const style = edge ? ` style="--q-edge:${esc(edge.light)};--q-edge-dark:${esc(edge.dark)}"` : '';
    return `<div class="q-item"${style}>${inner}</div>`;
  }
  /* 요약 본문 — 보통 줄은 .sum-text 문단, '│ ' 연속 줄은 .q-item 어록 박스로 */
  function summaryBodyHtml(text, color){
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const blocks = [];
    let buf = [], quotes = [];
    const flushText = () => {
      while (buf.length && !buf[buf.length - 1].trim()) buf.pop();
      while (buf.length && !buf[0].trim()) buf.shift();
      if (buf.length) blocks.push({t: 'text', lines: buf});
      buf = [];
    };
    const flushQuotes = () => {
      if (quotes.length) blocks.push({t: 'quotes', lines: quotes});
      quotes = [];
    };
    lines.forEach(raw => {
      const m = raw.match(/^\s*│\s?(.*)$/);
      if (m) {
        flushText();
        const body = m[1].trim();
        if (body) quotes.push(body);
        return;
      }
      flushQuotes();
      buf.push(raw);
    });
    flushText();
    flushQuotes();
    const edge = quoteEdgeColors(color);
    return blocks.map(b => {
      if (b.t === 'text') return `<p class="sum-text">${esc(b.lines.join('\n'))}</p>`;
      const items = [];
      for (let i = 0; i < b.lines.length; i++) {
        const cur = b.lines[i], nxt = b.lines[i + 1];
        const pair = splitQuotePair(cur);
        if (pair) { items.push({ja: pair[0], ko: pair[1]}); continue; }
        if (KANA_RE.test(cur) && nxt && !KANA_RE.test(nxt)) { items.push({ja: cur, ko: nxt}); i++; continue; }
        items.push({ko: cur});
      }
      return items.map(q => quoteItemHtml(q, edge)).join('');
    }).join('');
  }

  /* 상세 화면의 방송 요약 — 붙여넣기·직접 입력 칸까지 */
  function summarySectionHtml(it){
    if (it.isCustom) {
      return it.summary ? `<div class="note-box"><h4>메모</h4><p style="white-space:pre-wrap">${esc(it.summary)}</p></div>` : '';
    }
    const rec = summaryRec(it.id);
    const sum = summaryText(it);
    const rich = !rec && it.status === 'done';
    /* 머리줄: 왼쪽 '방송 요약', 오른쪽 [요청 복사][+ 요약 입력] — 빈 상태 안내문은 두지 않는다 */
    let h = `<div class="note-box sum-box" id="sumBox">` +
      `<div class="sum-head"><span class="sum-label">방송 요약</span><span class="sum-tools">` +
      (it.ph ? '' : `<button type="button" class="sum-tool" id="pickleBtn" title="피클에게 이 방송 요약을 부탁하는 글을 복사">${REQ_SVG}<span>요청 복사</span></button>`) +
      `<button type="button" class="sum-tool primary" id="sumEditBtn">${sum ? '요약 편집' : '＋ 요약 입력'}</button>` +
      `</span></div>`;
    if (sum) h += summaryBodyHtml(sum, chObj(it).color);
    if (rich && it.bullets && it.bullets.length) h += `<ul class="note-list">` + it.bullets.map(b => `<li>${esc(b)}</li>`).join('') + `</ul>`;
    if (rich && it.quotes && it.quotes.length) {
      const edge = quoteEdgeColors(chObj(it).color);
      h += it.quotes.map(q => quoteItemHtml(q, edge)).join('');
    }
    h += `</div>`;

    h += `<div class="note-box sum-box sum-edit" id="sumEditBox" style="display:none">` +
      `<h4>요약 붙여넣기 · 직접 입력</h4>` +
      `<textarea id="sumInput" class="f-in sm sum-input" rows="4" placeholder="피클이나 다른 AI에게 받은 요약을 그대로 붙여넣어 주세요">${esc(rec ? rec.text : (it.summary || ''))}</textarea>` +
      `<div class="note-edit-actions">` +
      `<button type="button" class="btn-mini primary" id="sumSave">저장</button>` +
      `<button type="button" class="btn-mini" id="sumCancel">취소</button>` +
      (rec ? `<button type="button" class="btn-mini" id="sumClear">${it.summary ? '원래 요약으로' : '지우기'}</button>` : '') +
      `</div>` +
      `<p class="sum-hint">저장하면 내 드라이브 archive-backup.json 의 summaries 에도 함께 담겨요.</p>` +
      `</div>`;
    return h;
  }

  /* ── Setlist & 구간 반복 플레이어 (v152) ─────────────────
     상세 시트 안에서 유튜브 영상을 직접 틀고, 곡 구간(start~end)만 골라 듣는다.
     · 자동 Setlist — data/setlists.json (여러 팬 DB 병합: 곡별 시작·끝 초 + 가수)
     · 내 구간 — localStorage seg_<영상id>, 드라이브 백업(archive-backup.json) keys 에 같이 실린다 */
  const SEG_PREFIX = 'seg_';
  const SHARED_SETLIST_URL = 'https://script.google.com/macros/s/AKfycbz7O2IU-3v-fSvmzrHx7Tq9nNaBNDNmHxIDOLUmsR7tc6l6wfR7b9GgGfkYdeTw-p8/exec';
  let setlistMap = null;        /* videoId → [{title, orig, start, end, singers, m}] */
  let setlistMeta = {};         /* videoId → {d: 공개일, t: 방송 제목} */
  let mechaMembers = [];        /* MECHATU-A 멤버 이름 — 곡의 m 은 이 배열의 인덱스 */
  let setlistPromise = null;
  let ytApiPromise = null;

  function mergeSharedRows(rows){
    if (!Array.isArray(rows) || !setlistMap) return;
    rows.forEach(r => {
      if (!r || !r.videoId || !r.title) return;
      const vid = String(r.videoId).trim();
      const arr = setlistMap[vid] || (setlistMap[vid] = []);
      const rid = String(r.id || '');
      const st = Number(r.start) || 0;
      const en = (r.end === '' || r.end == null) ? null : Number(r.end);
      if (rid && arr.some(x => x.id === rid)) return;
      if (arr.some(x => x.title === String(r.title).trim() && Number(x.start || 0) === st)) return;
      arr.push({
        id: rid, title: String(r.title).trim(), orig: String(r.orig || '').trim(),
        start: st, end: en, singers: String(r.singers || '').trim(), shared: true
      });
    });
  }
  function pushSharedSetlist(payload){
    if (!SHARED_SETLIST_URL) return;
    try {
      fetch(SHARED_SETLIST_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      }).catch(() => {});
    } catch (e) {}
  }

  /* ── 구독 현황(켜 둔 라이버)을 공용 시트로 ────────────────
     마루(쭈 님)와 이스밍(즨 님)이 서로 메시지를 주고받지 않고
     시트의 Subs 탭만 보고 누가 어느 라이버를 챙길지 나눠 갖는다.
     · 라이버를 켜고 끌 때(saveFav) · 커스텀 채널이 바뀔 때(saveCustomChannels)
     · 앱을 열 때 1회(디바운스) 보낸다.
     · 프리셋 없이 연 빈 화면은 누구의 구독도 아니므로 보내지 않고,
       부팅이 끝나기 전(subsBooted=false)에는 빈 값으로 덮어쓰지 않는다. */
  let subsTimer = null;
  let subsBooted = false;
  function subsWho(){ return isOguUser() ? 'ogu' : 'jjoo'; }
  function subsCustomList(){
    return customChannels().map(c => ({
      id: c.id, channelId: c.channelId, name: c.name || '', handle: c.handle || '',
      color: c.color || '', isUnit: !!c.isUnit
    }));
  }
  function pushSubsNow(){
    if (!SHARED_SETLIST_URL || !builtinEnabled()) return;
    pushSharedSetlist({
      action: 'sync_subs', who: subsWho(),
      channels: Array.isArray(S.fav) ? S.fav.slice(0) : [],
      customChannels: subsCustomList(),
      updatedAt: new Date().toISOString()
    });
  }
  function scheduleSubsSync(){
    if (!subsBooted || !builtinEnabled()) return;
    clearTimeout(subsTimer);
    subsTimer = setTimeout(pushSubsNow, 1500);
  }

  function ensureSetlists(){
    if (setlistMap) return Promise.resolve(setlistMap);
    if (setlistPromise) return setlistPromise;
    setlistPromise = Promise.all([
      fetch('data/setlists.json', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch(SHARED_SETLIST_URL, {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null)
    ])
      .then(([d, sh]) => {
        setlistMap = (d && d.videos) || {};
        setlistMeta = (d && d.meta) || {};
        if (d && Array.isArray(d.members) && d.members.length) mechaMembers = d.members;
        if (sh && sh.ok && Array.isArray(sh.rows)) mergeSharedRows(sh.rows);
        /* 다 받으면 Setlist 배지·곡 검색이 붙는다 — 목록을 한 번 다시 그린다 */
        renderAll();
        return setlistMap;
      })
      .catch(() => { setlistMap = {}; return setlistMap; });
    return setlistPromise;
  }
  function setlistsOf(vid){ return (setlistMap && vid && setlistMap[vid]) || []; }
  /* 검색어가 Setlist 곡 제목·원곡에도 걸리게 */
  function setlistHay(id){
    const arr = setlistsOf(id);
    if (!arr.length) return '';
    return arr.map(s => (s.title || '') + ' ' + (s.orig || '')).join(' ');
  }

  /* 내가 만든 구간 — 영상별 한 키. 지운 구간은 deletedAt 만 찍어 다른 기기에서 되살아나지 않게 한다 */
  let segCounts = null;         /* videoId → 살아 있는 내 구간 수 (hasSetlist 가 카드마다 불려서 색인해 둔다) */
  function rebuildSegCounts(){
    segCounts = new Map();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.indexOf(SEG_PREFIX) !== 0) continue;
        let o = null;
        try { o = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { o = null; }
        const n = (o && Array.isArray(o.items)) ? o.items.filter(s => s && s.id && !s.deletedAt).length : 0;
        if (n) segCounts.set(k.slice(SEG_PREFIX.length), n);
      }
    } catch (e) { segCounts = new Map(); }
    return segCounts;
  }
  function segCount(vid){
    if (!segCounts) rebuildSegCounts();
    return segCounts.get(vid) || 0;
  }
  /* 이 방송에 Setlist 가 있나 — 자동 Setlist 곡 또는 내가 만든 구간 */
  function hasSetlist(it){
    if (!it || !it.id) return false;
    return setlistsOf(it.id).length > 0 || segCount(it.id) > 0;
  }
  const SETLIST_TAG = '<span class="tag setlist" title="Setlist 있음">Setlist</span>';

  function segRecOf(vid){
    let o = null;
    try { o = JSON.parse(localStorage.getItem(SEG_PREFIX + vid) || 'null'); } catch (e) { o = null; }
    if (!o || typeof o !== 'object' || !Array.isArray(o.items)) return {items: []};
    return o;
  }
  function userSegsOf(vid){ return segRecOf(vid).items.filter(s => s && s.id && !s.deletedAt); }
  function writeSegRec(vid, items, sync){
    if (!vid) return false;
    const clean = items.filter(s => s && s.id).slice(0, 200);
    try { localStorage.setItem(SEG_PREFIX + vid, JSON.stringify({v: 1, updatedAt: new Date().toISOString(), items: clean})); }
    catch (e) { return false; }
    if (segCounts) {
      const n = clean.filter(s => !s.deletedAt).length;
      if (n) segCounts.set(vid, n); else segCounts.delete(vid);
    }
    if (sync !== false) scheduleSync();
    return true;
  }
  function saveUserSeg(vid, seg){
    const items = segRecOf(vid).items.slice();
    const now = new Date().toISOString();
    const i = items.findIndex(s => s && s.id === seg.id);
    if (i >= 0) items[i] = Object.assign({}, items[i], seg, {updatedAt: now, deletedAt: ''});
    else items.push(Object.assign({}, seg, {updatedAt: now}));
    const ok = writeSegRec(vid, items);
    if (ok) {
      const it = S.items.get(vid) || null;
      const singer = it ? (chObj(it).name || '') : '';
      pushSharedSetlist({
        action: 'upsert', id: seg.id, videoId: vid, title: seg.title || '',
        orig: seg.orig || '', start: seg.start || 0, end: seg.end == null ? '' : seg.end,
        singers: singer, addedBy: isOguUser() ? 'ogu' : 'jjoo', updatedAt: now
      });
    }
    return ok;
  }
  function deleteUserSeg(vid, id){
    const now = new Date().toISOString();
    const items = segRecOf(vid).items.map(s => (s && s.id === id) ? Object.assign({}, s, {deletedAt: now, updatedAt: now}) : s);
    const ok = writeSegRec(vid, items);
    if (ok) pushSharedSetlist({ action: 'delete', id: id });
    return ok;
  }
  /* 드라이브 백업에서 온 구간 — id 로 맞추고 updatedAt 이 새 쪽을 쓴다 */
  function mergeUserSegs(vid, remoteItems){
    if (!vid || !Array.isArray(remoteItems) || !remoteItems.length) return false;
    const rec = segRecOf(vid);
    const byId = new Map(rec.items.filter(s => s && s.id).map(s => [s.id, s]));
    let changed = false;
    remoteItems.forEach(r => {
      if (!r || !r.id) return;
      const mine = byId.get(r.id);
      if (!mine || String(r.updatedAt || '') > String(mine.updatedAt || '')) { byId.set(r.id, r); changed = true; }
    });
    if (changed) writeSegRec(vid, Array.from(byId.values()), false);
    return changed;
  }

  function isYtUrl(u){ return /^https?:\/\/(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be)\//i.test(String(u || '')); }
  /* 유튜브 영상으로 바로 틀 수 있는 항목인가 — 사진 스크랩·예고(placeholder)는 아니다 */
  function playableVideoId(it){
    if (!it || it.isCustom || it.ph) return '';
    const id = String(it.id || '');
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
  }
  function fmtClock(sec){
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return (h ? h + ':' + pad2(m) : String(m)) + ':' + pad2(ss);
  }
  function parseSegTime(txt){
    const s = String(txt || '').trim();
    if (!s) return null;
    if (s.indexOf(':') < 0) { const n = Number(s); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null; }
    return parseTsSeconds(s);
  }

  function loadYT(){
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (ytApiPromise) return ytApiPromise;
    ytApiPromise = new Promise((resolve, reject) => {
      let done = false;
      const ok = () => { if (done) return; done = true; resolve(window.YT); };
      const fail = () => { if (done) return; done = true; reject(new Error('yt api')); };
      window.onYouTubeIframeAPIReady = ok;
      if (!document.querySelector('script[data-yt-api]')) {
        const s = document.createElement('script');
        s.src = 'https://www.youtube.com/iframe_api';
        s.async = true;
        s.setAttribute('data-yt-api', '1');
        s.onerror = fail;
        document.head.appendChild(s);
      }
      setTimeout(() => { if (window.YT && window.YT.Player) ok(); }, 4000);
      setTimeout(() => { if (!(window.YT && window.YT.Player)) fail(); }, 15000);
    });
    ytApiPromise.catch(() => { ytApiPromise = null; });
    return ytApiPromise;
  }

  const segState = {
    open: false, itemId: '', vid: '', item: null,
    items: [], idx: 0, repeat: 'off', shuffle: false,
    queue: null, queueIdx: 0,
    playing: false, ready: false, player: null, timer: null, time: 0, dragging: false
  };

  function likedSongKey(vid, start){ return String(vid || '') + '@' + Math.floor(Number(start) || 0); }
  function loadLikedSongs(){
    try {
      const arr = JSON.parse(localStorage.getItem('liked_songs_v1') || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function isLikedSong(vid, start){
    const k = likedSongKey(vid, start);
    return loadLikedSongs().some(x => likedSongKey(x.vid, x.start) === k);
  }
  function toggleLikedSong(song){
    if (!song || !song.vid) return false;
    const k = likedSongKey(song.vid, song.start);
    let arr = loadLikedSongs();
    const exists = arr.some(x => likedSongKey(x.vid, x.start) === k);
    if (exists) arr = arr.filter(x => likedSongKey(x.vid, x.start) !== k);
    else arr.unshift({
      vid: song.vid, start: Number(song.start) || 0,
      end: song.end == null ? null : Number(song.end),
      title: song.title || '', orig: song.orig || '',
      bt: song.bt || '', date: song.date || '',
      members: Array.isArray(song.members) ? song.members : [],
      ch: song.ch || ''
    });
    try { localStorage.setItem('liked_songs_v1', JSON.stringify(arr)); } catch (e) {}
    toast(exists ? '저장한 곡에서 뺐어요' : '♥ 저장한 곡에 담았어요');
    return !exists;
  }

  function segItemsFor(it){
    const vid = playableVideoId(it) || segState.vid;
    const out = [];
    (it && it.isCustom ? [] : setlistsOf(vid)).forEach(s => out.push({
      title: s.title || '', orig: s.orig || '',
      start: Number(s.start) || 0,
      end: (s.end === null || s.end === undefined) ? null : Number(s.end),
      singers: s.singers || '', user: false
    }));
    userSegsOf(vid).forEach(s => out.push({
      title: s.title || '내 구간', orig: '',
      start: Number(s.start) || 0,
      end: (s.end === null || s.end === undefined || s.end === '') ? null : Number(s.end),
      singers: '내 구간', user: true, id: s.id
    }));
    out.sort((a, b) => (a.start - b.start));
    return out;
  }

  function fmtRange(s){
    if (!s) return '';
    const a = fmtClock(s.start || 0);
    if (s.end != null && s.end > s.start) return a + '–' + fmtClock(s.end);
    return a;
  }

  function segPanelHtml(){
    return `<div class="setlist-panel" id="setlistPanel" hidden>` +
      `<div class="sl-head"><span class="sl-title">Setlist</span><span class="sl-sub" id="slSub"></span></div>` +
      `<div class="sl-now" id="slNow"></div>` +
      `<div class="sl-seekwrap">` +
        `<input type="range" class="sl-seek" id="slSeek" min="0" max="1000" step="1" value="0" aria-label="구간 내 재생 위치">` +
        `<span class="sl-times"><span id="slCur">0:00</span><span id="slDur">0:00</span></span>` +
      `</div>` +
      `<div class="sl-ctrl">` +
        `<button type="button" class="sl-shuf" id="slShuffle" aria-label="셔플" title="셔플">${SHUF_SVG}</button>` +
        `<button type="button" id="slBack10" aria-label="10초 뒤로" title="10초 뒤로">${BACK10_SVG}</button>` +
        `<button type="button" id="slPrev" aria-label="이전 구간" title="이전 구간">${PREV_SVG}</button>` +
        `<button type="button" class="sl-play" id="slPlay" aria-label="재생" title="재생/일시정지">${PLAY_SVG}</button>` +
        `<button type="button" id="slNext" aria-label="다음 구간" title="다음 구간">${NEXT_SVG}</button>` +
        `<button type="button" id="slFwd10" aria-label="10초 앞으로" title="10초 앞으로">${FWD10_SVG}</button>` +
        `<button type="button" class="sl-rep" id="slRepeat" aria-label="반복" title="반복: 꺼짐">${REPEAT_SVG}<span class="sl-rep-one" id="slRepOne" hidden>1</span></button>` +
      `</div>` +
      `<div class="sl-note" id="slNote" hidden></div>` +
      `<div class="sl-list" id="slList"></div>` +
      `<button type="button" class="sl-add-btn" id="slAddBtn">+ 구간 추가</button>` +
      `<div class="sl-addform" id="slAddForm" hidden>` +
        `<div class="sl-f"><label for="slTitle">이름</label><input type="text" id="slTitle" placeholder="곡·구간 이름" enterkeyhint="done"></div>` +
        `<div class="sl-f"><label for="slStart">시작</label><div class="sl-timerow"><input type="text" id="slStart" placeholder="0:00" inputmode="numeric"><button type="button" class="sl-now-btn" id="slStartNow">지금 위치</button></div></div>` +
        `<div class="sl-f"><label for="slEnd">끝</label><div class="sl-timerow"><input type="text" id="slEnd" placeholder="0:00" inputmode="numeric"><button type="button" class="sl-now-btn" id="slEndNow">지금 위치</button></div></div>` +
        `<div class="sl-addact"><button type="button" class="primary" id="slSaveSeg">저장</button><button type="button" id="slCancelSeg">취소</button></div>` +
      `</div>` +
    `</div>`;
  }

  let detailOpenId = '';
  let detailYtBase = '', detailYtId = '';   /* 상세 창 유튜브 바로가기 — 기본 주소와 그 영상 ID (v2.2.19) */
  let sheetMode = '';   /* '' | 'queue' — 지금 시트가 무엇을 그렸는지 */
  let segYtSeq = 0;   /* YT.Player 는 id 문자열을 받는다 — 매번 새 id 로 만든다 */
  function segDetach(){
    segStopTick();
    const p = segState.player;
    segState.player = null;
    segState.ready = false;
    if (p) { try { p.stopVideo(); } catch (e) {} try { p.destroy(); } catch (e) {} }
    const dock = $('segYtDock');
    if (dock) { dock.innerHTML = ''; dock.hidden = true; }
    syncSegDockPos();
    syncDetailYtLink();
  }
  function segStopTick(){ if (segState.timer) { clearInterval(segState.timer); segState.timer = null; } }
  function segStartTick(){ segStopTick(); segState.timer = setInterval(segTick, 200); }

  function syncSegDockPos(){
    const dock = $('segYtDock');
    const mini = $('segMini');
    const active = !!(segState.player && segState.itemId && dock && dock.firstElementChild);
    if (!active) {
      if (dock) dock.hidden = true;
      if (mini) mini.hidden = true;
      document.body.classList.remove('has-seg-mini');
      return;
    }
    const inDetail = !!(sheetBack && sheetBack.classList.contains('open') && detailOpenId === segState.itemId && $('heroThumb'));
    const host = $('heroThumb');
    if (host) host.classList.toggle('has-seg-dock', inDetail);
    if (inDetail) {
      if (mini) mini.hidden = true;
      document.body.classList.remove('has-seg-mini');
      const r = host ? host.getBoundingClientRect() : null;
      const sr = sheetEl ? sheetEl.getBoundingClientRect() : null;
      if (r && r.width > 0 && r.height > 0) {
        dock.hidden = false;
        dock.style.opacity = '';
        dock.style.pointerEvents = '';
        dock.style.left = r.left + 'px';
        dock.style.top = r.top + 'px';
        dock.style.width = r.width + 'px';
        dock.style.height = r.height + 'px';
        dock.style.zIndex = '62';
        dock.style.borderRadius = '12px';
        if (sr) {
          const topC = Math.max(0, sr.top - r.top);
          const botC = Math.max(0, r.bottom - sr.bottom);
          dock.style.clipPath = (topC > 0 || botC > 0) ? `inset(${topC}px 0 ${botC}px 0 round 12px)` : '';
        } else {
          dock.style.clipPath = '';
        }
        return;
      }
    }
    if (mini) mini.hidden = false;
    document.body.classList.add('has-seg-mini');
    const slot = $('segMiniSlot');
    const mr = slot ? slot.getBoundingClientRect() : null;
    if (mr && mr.width > 0 && mr.height > 0) {
      dock.hidden = false;
      dock.style.opacity = '';
      dock.style.pointerEvents = '';
      dock.style.left = mr.left + 'px';
      dock.style.top = mr.top + 'px';
      dock.style.width = mr.width + 'px';
      dock.style.height = mr.height + 'px';
      dock.style.zIndex = '47';
      dock.style.borderRadius = '7px';
      dock.style.clipPath = '';
    } else {
      /* 재생 중인데 미니바 자리가 0×0 (키보드가 열려 body.kb-open 으로 .seg-mini 가
         display:none 인 순간 등) — display:none 을 걸면 iOS 가 유튜브 재생을 멈춘다.
         재생기는 살려 두고 화면 밖 1×1 로 비켜 둔 뒤, 자리가 돌아오면 제자리로 옮긴다. */
      dock.hidden = false;
      dock.style.left = '-9999px';
      dock.style.top = '0px';
      dock.style.width = '1px';
      dock.style.height = '1px';
      dock.style.zIndex = '1';
      dock.style.borderRadius = '0';
      dock.style.clipPath = '';
      dock.style.opacity = '0';
      dock.style.pointerEvents = 'none';
    }
  }

  function wireSegMini(){
    const info = $('segMiniInfo'), play = $('segMiniPlay'), next = $('segMiniNext'), close = $('segMiniClose');
    if (info && !info.dataset.wired) {
      info.dataset.wired = '1';
      info.onclick = () => {
        if (!segState.item) return;
        segState.open = true;
        openDetail(segState.item);
      };
    }
    if (play && !play.dataset.wired) {
      play.dataset.wired = '1';
      play.onclick = segPlayPause;
    }
    if (next && !next.dataset.wired) {
      next.dataset.wired = '1';
      next.innerHTML = NEXT_SVG;
      next.onclick = () => segAdvance(1);
    }
    if (close && !close.dataset.wired) {
      close.dataset.wired = '1';
      close.onclick = () => { segReset(); };
    }
    const queueBtn = $('segMiniQueue');
    if (queueBtn && !queueBtn.dataset.wired) {
      queueBtn.dataset.wired = '1';
      queueBtn.innerHTML = QUEUE_SVG;
      queueBtn.onclick = openQueueSheet;
    }
    /* 상세 창과 같은 segState.repeat 를 쓴다 (v2.2.19 — 버튼은 대기열 시트 안) */
    syncSegRepeatUI();
    if (sheetEl && !sheetEl.dataset.segScroll) {
      sheetEl.dataset.segScroll = '1';
      sheetEl.addEventListener('scroll', syncSegDockPos, {passive: true});
      window.addEventListener('resize', syncSegDockPos, {passive: true});
    }
  }

  function segNowTime(){
    const p = segState.player;
    if (p && segState.ready) { try { return Math.floor(p.getCurrentTime() || 0); } catch (e) {} }
    return Math.floor(segState.time || 0);
  }

  function segPlayerError(){
    const note = $('slNote');
    if (!note) return;
    note.hidden = false;
    note.innerHTML = `유튜브 재생기를 불러오지 못했어요. <a href="https://www.youtube.com/watch?v=${encodeURIComponent(segState.vid)}" target="_blank" rel="noopener">유튜브에서 열기</a>`;
  }

  function mountSegPlayer(opts){
    const dock = $('segYtDock');
    if (!dock || !segState.vid) return;
    wireSegMini();
    const o = opts || {};
    const cur = segState.items[segState.idx] || {start: 0};
    const start = Math.max(0, Math.floor(o.time != null ? o.time : (cur.start || 0)));
    segDetach();
    const host = $('heroThumb');
    if (host) host.classList.add('playing', 'seg');
    segYtSeq += 1;
    const ytId = 'slYt' + segYtSeq;
    dock.innerHTML = `<div id="${ytId}" class="sl-yt"></div>`;
    const note = $('slNote');
    if (note) { note.hidden = true; note.textContent = ''; }
    loadYT().then(YT => {
      if (!document.getElementById(ytId)) return;
      segState.player = new YT.Player(ytId, {
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
        events: {
          onReady: ev => {
            segState.ready = true;
            try {
              if (o.play) ev.target.loadVideoById({ videoId: segState.vid, startSeconds: start });
              else ev.target.cueVideoById({ videoId: segState.vid, startSeconds: start });
            } catch (e) {}
            segStartTick();
            updateSegUI();
            syncSegDockPos();
          },
          onStateChange: onSegState
        }
      });
      syncSegDockPos();
    }).catch(() => segPlayerError());
  }

  function onSegState(e){
    if (!e) return;
    if (e.data === 1) { segState.playing = true; updateSegPlayIcon(); }
    else if (e.data === 2) { segState.playing = false; updateSegPlayIcon(); }
    else if (e.data === 0) {
      /* 영상이 끝까지 갔다 — 한 구간 반복 / 다음 / 멈춤 */
      const cur = segState.items[segState.idx];
      if (segState.repeat === 'one' && cur) {
        try { e.target.seekTo(Math.max(0, Math.floor(cur.start || 0)), true); e.target.playVideo(); } catch (err) {}
      } else if (segState.repeat === 'all' || segState.idx < segState.items.length - 1) {
        segAdvance(1);
      } else {
        segState.playing = false; updateSegPlayIcon();
      }
    }
  }

  function segTick(){
    const p = segState.player;
    if (!p || !segState.ready) return;
    let t = 0;
    try { t = p.getCurrentTime() || 0; } catch (e) { return; }
    segState.time = t;
    const cur = segState.items[segState.idx] || null;
    const s0 = cur ? (cur.start || 0) : 0;
    const e0 = (cur && cur.end != null && cur.end > s0) ? cur.end : null;
    if (e0 != null && t >= e0 - 0.12) {
      if (segState.repeat === 'one') {
        try { p.seekTo(s0, true); } catch (err) {}
        if (!segState.playing) { segState.playing = true; try { p.playVideo(); } catch (err) {} }
        updateSegPlayIcon();
      } else if (segState.repeat === 'all' || segState.idx < segState.items.length - 1) {
        segAdvance(1);
        return;
      } else if (segState.playing) {
        try { p.pauseVideo(); p.seekTo(e0, true); } catch (err) {}
        segState.playing = false;
        updateSegPlayIcon();
      }
    }
    updateSegUI(t);
  }

  function segDurationOf(cur){
    const s0 = cur ? (cur.start || 0) : 0;
    if (cur && cur.end != null && cur.end > s0) return cur.end - s0;
    if (segState.player && segState.ready) { try { return Math.max(0, (segState.player.getDuration() || 0) - s0); } catch (e) {} }
    return 0;
  }

  function updateSegUI(t){
    const cur = segState.items[segState.idx] || null;
    const nowEl = $('slNow');
    if (nowEl) {
      nowEl.innerHTML = cur
        ? `<b>${esc(cur.title || '구간')}</b>${cur.orig ? `<span class="sl-orig">${esc(cur.orig)}</span>` : ''}`
        : `<b>방송 전체</b>`;
    }
    const s0 = cur ? (cur.start || 0) : 0;
    const total = segDurationOf(cur);
    const curT = (t != null ? t : segState.time) || 0;
    const pos = total > 0 ? Math.max(0, Math.min(1, (curT - s0) / total)) : 0;
    const seek = $('slSeek');
    if (seek && !segState.dragging) {
      seek.value = String(Math.round(pos * 1000));
      seek.style.setProperty('--p', (pos * 100).toFixed(2) + '%');
    }
    const curEl = $('slCur'), durEl = $('slDur');
    if (curEl) curEl.textContent = fmtClock(Math.max(0, curT - s0));
    if (durEl) durEl.textContent = total > 0 ? fmtClock(total) : '0:00';
    const mt = $('segMiniTitle'), ms = $('segMiniSub'), mn = $('segMiniNextInfo');
    if (mt) mt.textContent = cur ? (cur.title || '구간') : '방송 전체';
    if (ms) ms.textContent = (cur && cur.orig) ? cur.orig : (segState.item ? itemTitle(segState.item) : '');
    if (mn) {
      let nextItem = null;
      if (segState.queue && segState.queue.length > 1) {
        const ni = (segState.queueIdx + 1) % segState.queue.length;
        nextItem = segState.queue[ni];
      } else if (segState.items.length > 1 && segState.idx + 1 < segState.items.length) {
        nextItem = segState.items[segState.idx + 1];
      }
      if (nextItem && nextItem.title) { mn.textContent = '다음: ' + nextItem.title; mn.hidden = false; }
      else { mn.textContent = ''; mn.hidden = true; }
    }
    if (sheetMode === 'queue') {
      const list = $('qsList');
      if (list) {
        const curIdx = queueSheetRows().cur;
        list.querySelectorAll('[data-qrow]').forEach(r => r.classList.toggle('on', Number(r.dataset.qrow) === curIdx));
      }
    }
    updateSegPlayIcon();
    syncDetailYtLink();
  }

  function updateSegPlayIcon(){
    const html = segState.playing ? PAUSE_SVG : PLAY_SVG;
    const lbl = segState.playing ? '일시정지' : '재생';
    const b = $('slPlay');
    if (b) { b.innerHTML = html; b.setAttribute('aria-label', lbl); }
    const mb = $('segMiniPlay');
    if (mb) { mb.innerHTML = html; mb.setAttribute('aria-label', lbl); }
  }

  function renderSegList(){
    const box = $('slList');
    if (!box) return;
    const sub = $('slSub');
    if (sub) sub.textContent = segState.items.length ? segState.items.length + '개 구간' : '';
    if (!segState.items.length) {
      box.innerHTML = `<div class="sl-empty">${setlistMap ? '이 방송의 자동 Setlist 가 없어요.' : 'Setlist 를 불러오는 중…'}<br>아래 <b>+ 구간 추가</b>로 직접 만들 수 있어요.</div>`;
      return;
    }
    const hlJas = topChJaList();
    const hlRe = hlJas.length ? new RegExp('(' + hlJas.map(j => j.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'g') : null;
    box.innerHTML = segState.items.map((s, i) => {
      const parts = [];
      if (s.orig) parts.push(esc(s.orig));
      if (!s.user && s.singers) {
        let sg = esc(s.singers);
        if (hlRe) sg = sg.replace(hlRe, '<strong style="color:var(--ink);font-weight:700">$1</strong>');
        parts.push(sg);
      }
      const metaHtml = parts.join(' · ');
      return `<div class="sl-row${i === segState.idx ? ' on' : ''}">` +
        `<button type="button" class="sl-row-main" data-i="${i}" aria-label="${esc(s.title || '구간')} 듣기">` +
          `<span class="sl-n">${i + 1}</span>` +
          `<span class="sl-meta"><b>${esc(s.title || '구간 ' + (i + 1))}</b>${metaHtml ? `<span>${metaHtml}</span>` : ''}</span>` +
          `<span class="sl-t">${esc(fmtRange(s))}</span>` +
        `</button>` +
        `<button type="button" class="sl-like-btn${isLikedSong(segState.vid, s.start) ? ' on' : ''}" data-like-seg="${i}" aria-label="저장한 곡">${isLikedSong(segState.vid, s.start) ? '♥' : '♡'}</button>` +
        (s.user ? `<button type="button" class="sl-row-del" data-del="${esc(s.id || '')}" aria-label="구간 삭제" title="삭제">✕</button>` : '') +
      `</div>`;
    }).join('');
    box.querySelectorAll('.sl-row-main').forEach(b => {
      b.onclick = () => segSelect(Number(b.dataset.i), true);
    });
    box.querySelectorAll('[data-like-seg]').forEach(b => {
      b.onclick = ev => {
        ev.stopPropagation();
        const s = segState.items[Number(b.dataset.likeSeg)];
        if (!s || !segState.vid) return;
        const it = segState.item || {};
        toggleLikedSong({
          vid: segState.vid, start: s.start, end: s.end, title: s.title, orig: s.orig || '',
          bt: itemTitle(it), date: it.date || '', ch: it.ch || ''
        });
        renderSegList();
      };
    });
    box.querySelectorAll('.sl-row-del').forEach(b => {
      b.onclick = () => {
        if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = '삭제?'; b.classList.add('armed'); return; }
        deleteUserSeg(segState.vid, b.dataset.del);
        segState.items = segItemsFor(segState.item || {id: segState.vid});
        if (segState.idx >= segState.items.length) segState.idx = Math.max(0, segState.items.length - 1);
        renderSegList();
        updateSegUI();
        toast('구간을 지웠어요');
      };
    });
    const onRow = box.querySelector('.sl-row.on');
    if (onRow) box.scrollTop = Math.max(0, onRow.offsetTop - box.offsetTop);
  }

  function segSelect(i, play){
    const s = segState.items[i];
    if (!s) return;
    segState.idx = i;
    const start = Math.max(0, Math.floor(s.start || 0));
    segState.time = start;
    if (segState.player && segState.ready) {
      try { segState.player.seekTo(start, true); } catch (e) {}
      if (play !== false) { try { segState.player.playVideo(); } catch (e) {} }
    } else {
      mountSegPlayer({time: start, play: play !== false});
    }
    renderSegList();
    updateSegUI();
  }

  /* 대기열의 qi번째 곡으로 바로 이동·재생 (다른 방송의 구간이면 그 방송으로 넘어간다) */
  function segPlayQueueAt(qi){
    const q = segState.queue;
    if (!q || !q.length) return false;
    const next = q[qi];
    if (!next || !next.vid) return false;
    segState.queueIdx = qi;
    if (next.vid === segState.vid) {
      const k = segState.items.findIndex(s => Math.floor(s.start) === Math.floor(next.start));
      if (k >= 0) { segSelect(k, true); return true; }
    }
    const it = findItemById(next.vid) || setlistSyntheticItem(next.vid);
    segState.itemId = it.id;
    segState.item = it;
    segState.vid = playableVideoId(it) || next.vid;
    segState.items = segItemsFor(it);
    const k = segState.items.findIndex(s => Math.floor(s.start) === Math.floor(next.start));
    segState.idx = k >= 0 ? k : 0;
    const start = Math.max(0, Math.floor(next.start || 0));
    segState.time = start;
    if (segState.player && segState.ready) {
      try { segState.player.loadVideoById({ videoId: segState.vid, startSeconds: start }); } catch (e) {}
    } else {
      mountSegPlayer({time: start, play: true});
    }
    renderSegList();
    updateSegUI();
    return true;
  }

  function segAdvance(dir){
    if (segState.queue && segState.queue.length) {
      const qn = segState.queue.length;
      let qi;
      if (segState.shuffle && qn > 1) {
        qi = segState.queueIdx;
        let guard = 0;
        while (qi === segState.queueIdx && guard++ < 24) qi = Math.floor(Math.random() * qn);
      } else {
        qi = segState.queueIdx + dir;
        if (qi >= qn) qi = segState.repeat === 'all' ? 0 : qn - 1;
        if (qi < 0) qi = segState.repeat === 'all' ? qn - 1 : 0;
      }
      if (segPlayQueueAt(qi)) return;
    }

    const n = segState.items.length;
    if (!n) return;
    let i;
    if (segState.shuffle && n > 1) {
      i = segState.idx;
      let guard = 0;
      while (i === segState.idx && guard++ < 24) i = Math.floor(Math.random() * n);
    } else {
      i = segState.idx + dir;
      if (i >= n) i = segState.repeat === 'all' ? 0 : n - 1;
      if (i < 0) i = segState.repeat === 'all' ? n - 1 : 0;
    }
    segSelect(i, true);
  }

  /* ── 하단 미니바 ≡ — 지금 재생 대기열 시트 ─────────────────
     segState.queue 가 있으면 그 대기열, 없으면 지금 방송의 Setlist(구간) 목록.
     곡을 누르면 그 곡으로 이동·재생, ✕ 는 이 대기열에서만 뺀다(♡ 저장 목록은 그대로). */
  function queueSheetRows(){
    const usingQueue = !!(segState.queue && segState.queue.length);
    const rows = (usingQueue ? segState.queue : segState.items) || [];
    const cur = usingQueue ? segState.queueIdx : segState.idx;
    return {usingQueue: usingQueue, rows: rows, cur: cur};
  }
  function segQueueTitle(s, i){
    return (s && s.title) ? s.title : ('구간 ' + (i + 1));
  }
  function renderQueueSheet(){
    if (!sheetBody) return;
    sheetMode = 'queue';
    const q = queueSheetRows();
    const rows = q.rows, cur = q.cur;
    const listHtml = rows.length
      ? `<div class="qs-list" id="qsList">` + rows.map((s, i) => {
          const sub = s.orig || (s.user ? '내 구간' : (s.bt || ''));
          return `<div class="qs-row${i === cur ? ' on' : ''}" data-qrow="${i}">` +
            `<button type="button" class="qs-main" data-qgo="${i}" aria-label="${esc(segQueueTitle(s, i))} 재생">` +
              `<span class="qs-n">${i + 1}</span>` +
              `<span class="qs-meta"><b>${esc(segQueueTitle(s, i))}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>` +
              `<span class="qs-t">${esc(fmtClock(s.start || 0))}</span>` +
            `</button>` +
            `<button type="button" class="qs-x" data-qdel="${i}" aria-label="대기열에서 빼기">✕</button>` +
          `</div>`;
        }).join('') + `</div>`
      : `<div class="page-empty">지금 재생 중인 곡이 대기열에 없어요.</div>`;
    sheetBody.innerHTML =
      `<div class="sheet-head"><b style="font-size:15.5px">재생 대기열</b>` +
        `<span class="ss-headsub">${rows.length}곡</span>` +
        `<button type="button" class="sheet-close" id="qsClose" aria-label="닫기">✕</button></div>` +
      `<div class="qs-tools">` +
        `<button type="button" class="qs-tool qs-rep${segState.repeat !== 'off' ? ' on' : ''}" id="qsRepeat" aria-pressed="${segState.repeat !== 'off' ? 'true' : 'false'}">${REPEAT_SVG}<span id="qsRepTxt">반복</span></button>` +
        `<button type="button" class="qs-tool${segState.shuffle ? ' on' : ''}" id="qsShuffle" aria-pressed="${segState.shuffle ? 'true' : 'false'}">${SHUF_SVG}<span>셔플</span></button>` +
        (rows.length > 1 ? `<button type="button" class="qs-tool" id="qsClear">비우기</button>` : '') +
      `</div>` +
      listHtml;
    if (sheetEl) sheetEl.scrollTop = 0;
    syncSegRepeatUI();
    const cl = $('qsClose');
    if (cl) cl.onclick = closeSheet;
    const rp = $('qsRepeat');
    if (rp) rp.onclick = cycleSegRepeat;
    const sh = $('qsShuffle');
    if (sh) sh.onclick = () => {
      segState.shuffle = !segState.shuffle;
      const panelShuf = $('slShuffle');
      if (panelShuf) panelShuf.classList.toggle('is-on', segState.shuffle);
      toast(segState.shuffle ? '셔플 켜짐' : '셔플 꺼짐');
      renderQueueSheet();
    };
    const clr = $('qsClear');
    if (clr) clr.onclick = segQueueClear;
    sheetBody.querySelectorAll('[data-qgo]').forEach(b => {
      b.onclick = () => {
        const i = Number(b.dataset.qgo);
        const now = queueSheetRows();
        if (now.usingQueue) segPlayQueueAt(i);
        else segSelect(i, true);
        renderQueueSheet();
        syncSegDockPos();
      };
    });
    sheetBody.querySelectorAll('[data-qdel]').forEach(b => {
      b.onclick = ev => {
        ev.stopPropagation();
        segQueueRemove(Number(b.dataset.qdel));
      };
    });
  }
  function openQueueSheet(){
    if (!segState.player) { toast('지금 재생 중인 대기열이 없어요'); return; }
    /* 다른 시트(상세 등)가 열려 있으면 그 화면을 덮어쓰지 않는다 */
    if (sheetBack.classList.contains('open') && sheetMode !== 'queue') return;
    if (sheetEl) { sheetEl.style.transition = ''; sheetEl.style.transform = ''; sheetEl.scrollTop = 0; }
    sheetBack.style.backgroundColor = '';
    renderQueueSheet();
    sheetBack.classList.add('open');
    syncSegDockPos();
  }
  /* 지금 방송의 구간 목록을 대기열 삼아 뺄 때 쓰는 복제 (원본 Setlist·♡ 목록은 건드리지 않는다) */
  function queueFromCurrentItems(){
    if (!segState.items.length) return null;
    const bt = segState.item ? itemTitle(segState.item) : '';
    const date = (segState.item && segState.item.date) || '';
    return segState.items.map(s => ({
      vid: segState.vid, start: s.start, end: s.end == null ? null : s.end,
      title: s.title || '', orig: s.orig || '', singers: s.singers || '',
      bt: bt, date: date, members: [], user: !!s.user
    }));
  }
  function segQueueRemove(i){
    if (!(segState.queue && segState.queue.length)) {
      const copy = queueFromCurrentItems();
      if (!copy) return;
      segState.queue = copy;
      segState.queueIdx = segState.idx;
    }
    const q = segState.queue;
    if (!q || i < 0 || i >= q.length) return;
    const wasCur = i === segState.queueIdx;
    q.splice(i, 1);
    if (!q.length) {
      segState.queue = null;
      segState.queueIdx = 0;
      toast('대기열을 다 비웠어요');
      renderQueueSheet();
      updateSegUI();
      return;
    }
    if (i < segState.queueIdx) segState.queueIdx -= 1;
    if (wasCur) {
      segState.queueIdx = Math.min(i, q.length - 1);
      segPlayQueueAt(segState.queueIdx);
    } else if (segState.queueIdx >= q.length) {
      segState.queueIdx = q.length - 1;
    }
    toast('대기열에서 뺐어요');
    renderQueueSheet();
    updateSegUI();
  }
  function segQueueClear(){
    const now = queueSheetRows();
    const cur = now.rows[now.cur];
    if (!cur) { toast('비울 대기열이 없어요'); return; }
    segState.queue = [Object.assign({}, cur, {vid: cur.vid || segState.vid})];
    segState.queueIdx = 0;
    toast('지금 곡만 남기고 대기열을 비웠어요');
    renderQueueSheet();
    updateSegUI();
  }

  function segPlayPause(){
    const p = segState.player;
    if (!p || !segState.ready) {
      const cur = segState.items[segState.idx];
      mountSegPlayer({time: segState.time || (cur ? cur.start : 0), play: true});
      return;
    }
    segState.playing = !segState.playing;
    try { segState.playing ? p.playVideo() : p.pauseVideo(); } catch (e) {}
    updateSegPlayIcon();
  }

  function segNudge(delta){
    const p = segState.player;
    if (!p || !segState.ready) return;
    let t = 0;
    try { t = p.getCurrentTime() || 0; } catch (e) { return; }
    const cur = segState.items[segState.idx] || null;
    const s0 = cur ? (cur.start || 0) : 0;
    const e0 = (cur && cur.end != null && cur.end > s0) ? cur.end : null;
    let nt = t + delta;
    if (nt < s0) nt = s0;
    if (e0 != null && nt > e0 - 0.5) nt = Math.max(s0, e0 - 0.5);
    try { p.seekTo(nt, true); } catch (e) {}
    segState.time = nt;
    updateSegUI(nt);
  }

  /* 반복 상태를 상세 창(slRepeat)과 재생 대기열 시트(qsRepeat)에 함께 반영 — v2.2.19 */
  function syncSegRepeatUI(){
    const rep = segState.repeat;
    const on = rep !== 'off';
    const label = rep === 'off' ? '반복: 꺼짐' : (rep === 'all' ? '반복: 전체' : '반복: 한 구간');
    const b = $('slRepeat');
    if (b) { b.classList.toggle('is-on', on); b.title = label; }
    const one = $('slRepOne');
    if (one) one.hidden = rep !== 'one';
    const q = $('qsRepeat');
    if (q) {
      q.classList.toggle('on', on);
      q.classList.toggle('is-one', rep === 'one');
      q.title = label;
      q.setAttribute('aria-label', label);
      q.setAttribute('aria-pressed', on ? 'true' : 'false');
      const t = $('qsRepTxt');
      if (t) t.textContent = rep === 'off' ? '반복' : (rep === 'all' ? '전체 반복' : '한 곡 반복');
    }
  }

  function cycleSegRepeat(){
    segState.repeat = segState.repeat === 'off' ? 'all' : (segState.repeat === 'all' ? 'one' : 'off');
    syncSegRepeatUI();
    toast(segState.repeat === 'off' ? '반복 꺼짐' : (segState.repeat === 'all' ? '전체 반복' : '한 구간 반복'));
  }

  /* 상세 창 유튜브 바로가기 주소 — 이 영상의 구간을 재생 중이면 그 곡 시작 지점에서 열린다 (v2.2.19) */
  function ytLinkHref(base, playId){
    base = String(base || '');
    if (!base) return '';
    if (!playId || !isYtUrl(base)) return base;
    if (segState.vid !== playId || !segState.player) return base;
    const cur = segState.items[segState.idx];
    const start = cur ? Math.floor(Number(cur.start) || 0) : 0;
    if (!(start > 0)) return base;
    return base + (base.includes('?') ? '&' : '?') + 't=' + start + 's';
  }
  function syncDetailYtLink(){
    const a = $('linkYtBtn');
    if (!a || !detailYtBase) return;
    const href = ytLinkHref(detailYtBase, detailYtId);
    if (a.getAttribute('href') !== href) a.setAttribute('href', href);
  }

  function openSegPanel(it, opt){
    const panel = $('setlistPanel');
    if (!panel) return;
    const o = opt || {};
    const reuse = !!(segState.player && segState.ready && segState.itemId === it.id);
    segState.open = true;
    segState.itemId = it.id;
    segState.item = it;
    segState.vid = playableVideoId(it);
    segState.items = segItemsFor(it);
    if (!reuse) segState.idx = 0;
    /* Setlist 둘러보기에서 특정 공연을 눌러 들어온 경우 그 구간부터 */
    if (o.target && segState.items.length) {
      const t = o.target;
      const k = segState.items.findIndex(s => Number(s.start) === Number(t.start)
        && (s.end == null ? null : Number(s.end)) === (t.end == null ? null : Number(t.end))
        && (!t.title || s.title === t.title));
      if (k >= 0) segState.idx = k;
    }
    if (!reuse) {
      segState.repeat = 'off';
      segState.shuffle = false;
      segState.playing = false;
      segState.time = 0;
    }
    panel.hidden = false;
    const btn = $('setlistBtn');
    if (btn) { btn.classList.add('is-on'); btn.setAttribute('aria-expanded', 'true'); }
    const shuf = $('slShuffle'); if (shuf) shuf.classList.toggle('is-on', segState.shuffle);
    syncSegRepeatUI();
    renderSegList();
    updateSegUI();
    const cur = segState.items[segState.idx];
    if (reuse) {
      if (o.target) segSelect(segState.idx, o.play !== false);
      syncSegDockPos();
    } else {
      mountSegPlayer({time: cur ? cur.start : 0, play: !!o.play});
    }
    if (!setlistMap) {
      ensureSetlists().then(() => {
        if (!segState.open) return;
        segState.items = segItemsFor(segState.item || it);
        if (segState.idx >= segState.items.length) segState.idx = 0;
        renderSegList();
        updateSegUI();
      });
    }
  }

  function restoreHeroThumb(){
    const host = $('heroThumb');
    if (!host) return;
    host.classList.remove('playing', 'seg', 'has-seg-dock');
    const it = segState.item || findItemById(detailOpenId);
    host.innerHTML = it ? heroImgHtml(it) : '';
  }

  function closeSegPanel(){
    segState.open = false;
    const panel = $('setlistPanel');
    if (panel) panel.hidden = true;
    const btn = $('setlistBtn');
    if (btn) { btn.classList.remove('is-on'); btn.setAttribute('aria-expanded', 'false'); }
    /* 재생 중이면 Setlist 패널만 접고 유튜브 플레이어는 그대로 유지한다 */
    if (segState.player && segState.playing) {
      syncSegDockPos();
      return;
    }
    segDetach();
    restoreHeroThumb();
    syncSegDockPos();
  }

  function segReset(){
    segDetach();
    segState.open = false;
    segState.itemId = '';
    segState.vid = '';
    segState.item = null;
    segState.items = [];
    segState.idx = 0;
    segState.repeat = 'off';
    segState.shuffle = false;
    segState.playing = false;
    segState.time = 0;
    const panel = $('setlistPanel');
    if (panel) panel.hidden = true;
    const host = $('heroThumb');
    if (host) { host.innerHTML = ''; host.classList.remove('playing', 'seg'); }
  }

  function heroImgHtml(it){
    const imgFit = it.isCustom ? 'object-fit:contain;background:#0e1014' : '';
    const twFull = (it.tweet && it.tweet.photoFull) || [];
    const src = thumbSrc(it);
    return `<img src="${esc(src)}" data-fallback="${PLACEHOLDER}" alt="" style="${imgFit}"${isTweetImg(src) ? ' referrerpolicy="no-referrer" data-full="' + esc(twFull[0] || src) + '"' : ''}>`;
  }

  /* 썸네일을 그대로 두고, 누르면 그 자리에서 유튜브 재생기로 바뀐다 (겉에 재생 버튼은 얹지 않는다) */
  function heroPlayNative(vid, it){
    const host = $('heroThumb');
    if (!host || !vid) return;
    segReset();
    host.classList.remove('seg');
    host.classList.add('playing');
    host.onclick = null;
    host.removeAttribute('role');
    host.removeAttribute('tabindex');
    host.innerHTML = `<iframe class="hero-frame" src="https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1&playsinline=1&rel=0&modestbranding=1" title="${esc(it ? itemTitle(it) : '')}" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
  }

  function setupHero(it){
    const host = $('heroThumb');
    if (!host) return;
    const vid = playableVideoId(it);
    if (!vid) return;
    host.classList.add('tap-play');
    host.setAttribute('role', 'button');
    host.setAttribute('tabindex', '0');
    host.setAttribute('aria-label', '이 방송 이 자리에서 재생');
    host.onclick = ev => { ev.stopPropagation(); heroPlayNative(vid, it); };
    host.onkeydown = ev => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); heroPlayNative(vid, it); }
    };
  }

  function saveSegFromForm(it){
    const titleEl = $('slTitle'), sEl = $('slStart'), eEl = $('slEnd');
    const title = ((titleEl && titleEl.value) || '').trim();
    const start = parseSegTime((sEl && sEl.value) || '');
    const end = parseSegTime((eEl && eEl.value) || '');
    if (start == null) { toast('시작 시간을 넣어 주세요'); if (sEl) sEl.focus(); return; }
    if (end != null && end <= start) { toast('끝은 시작보다 뒤여야 해요'); if (eEl) eEl.focus(); return; }
    const vid = playableVideoId(it) || segState.vid;
    if (!vid) return;
    const seg = {
      id: 'us_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      title: title || ('구간 ' + fmtClock(start)),
      start: start,
      end: end
    };
    if (!saveUserSeg(vid, seg)) { toast('저장하지 못했어요. 공간을 확인해 주세요.'); return; }
    if (titleEl) titleEl.value = '';
    if (eEl) eEl.value = '';
    const form = $('slAddForm');
    if (form) form.hidden = true;
    segState.item = it;
    segState.items = segItemsFor(it);
    const ni = segState.items.findIndex(s => s.user && s.id === seg.id);
    if (ni >= 0) segState.idx = ni;
    renderSegList();
    updateSegUI();
    toast('구간을 저장했어요');
  }

  function setupSetlist(it){
    const btn = $('setlistBtn');
    if (btn) btn.onclick = () => {
      if (segState.open && segState.itemId === it.id) closeSegPanel();
      else openSegPanel(it);
    };
    if (!$('setlistPanel')) return;
    const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
    on('slShuffle', () => {
      segState.shuffle = !segState.shuffle;
      const b = $('slShuffle');
      if (b) b.classList.toggle('is-on', segState.shuffle);
      toast(segState.shuffle ? '셔플 켜짐' : '셔플 꺼짐');
    });
    on('slRepeat', cycleSegRepeat);
    on('slPlay', segPlayPause);
    on('slBack10', () => segNudge(-10));
    on('slFwd10', () => segNudge(10));
    on('slPrev', () => segAdvance(-1));
    on('slNext', () => segAdvance(1));
    const seek = $('slSeek');
    if (seek) {
      seek.oninput = () => { segState.dragging = true; };
      seek.onchange = () => {
        segState.dragging = false;
        const cur = segState.items[segState.idx] || null;
        const s0 = cur ? (cur.start || 0) : 0;
        const total = segDurationOf(cur);
        const t = s0 + (Number(seek.value) / 1000) * total;
        if (segState.player && segState.ready) { try { segState.player.seekTo(Math.floor(t), true); } catch (e) {} }
        segState.time = t;
        updateSegUI(t);
      };
    }
    on('slAddBtn', () => {
      const form = $('slAddForm');
      if (!form) return;
      form.hidden = !form.hidden;
      if (!form.hidden) {
        const sEl = $('slStart');
        if (sEl) sEl.value = fmtClock(segNowTime());
        const tEl = $('slTitle');
        if (tEl) setTimeout(() => { try { tEl.focus(); } catch (e) {} }, 60);
      }
    });
    on('slCancelSeg', () => { const f = $('slAddForm'); if (f) f.hidden = true; });
    on('slStartNow', () => { const el = $('slStart'); if (el) el.value = fmtClock(segNowTime()); });
    on('slEndNow', () => { const el = $('slEnd'); if (el) el.value = fmtClock(segNowTime()); });
    on('slSaveSeg', () => saveSegFromForm(it));
  }

  /* ── 상세 시트 ──────────────────────────────────────── */
  function openDetail(it){
    if (tagEditOpenId && tagEditOpenId !== it.id) tagEditOpenId = '';
    detailOpenId = it.id;
    /* 같은 방송의 Setlist 가 이미 재생 중이면 시트를 다시 그리면서도 재생기를 그대로 이어받는다 */
    const sameSeg = !!(segState.player && segState.itemId === it.id);
    const reopenSeg = sameSeg && segState.open;
    const ch = chObj(it);
    const watched = isWatched(it.id);
    const todo = isTodo(it.id);
    const star = isStar(it.id);
    const memo = getMemo(it.id);
    const tsVal = getTs(it.id);
    const ytUrl = ytUrlOf(it);
    const mainTitle = itemTitle(it);
    const tStr = fmtTime(it.time);
    const dStr = fmtDur(it.duration);
    const isMemo = it.isCustom && it.kind === 'memo';
    const isXPost = isMemo && (!!it.tweet || /https?:\/\/(x|twitter)\.com\//i.test(ytUrl));
    const catBadges = isMemo ? '' : tagBadgesHtml(getTags(it));
    const tagOpen = !isMemo && tagEditOpenId === it.id;

    let h = `<div class="sheet-head">` +
      `<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">` +
      `<span class="tag" style="background:${esc(ch.color)};color:#0b1116;padding:2px 7px;border-radius:6px">${esc(chLabel(it))}</span>` +
      (it.isCustom ? `<span class="tag custom">${esc(KIND_LABEL[it.kind] || '일정')}</span>` : '') +
      (isXPost ? `<span class="tag" style="background:var(--bg3);color:var(--ink2);padding:2px 7px;border-radius:6px">X</span>` : '') +
      ((!summaryText(it) && isUpcoming(it)) ? `<span class="tag up">예정</span>` : '') +
      catBadges +
      (isMemo ? '' : `<button type="button" class="tag-edit-btn${tagOpen ? ' on' : ''}" id="tagEditBtn" aria-expanded="${tagOpen ? 'true' : 'false'}" aria-label="태그 수정">✎ 태그</button>`) +
      `<span style="font-size:12px;color:var(--ink3)">${esc(it.date)}${tStr ? ' · ' + esc(tStr) : ''}${dStr ? ' · ' + esc(dStr) : ''}</span>` +
      `</div>` +
      `<button type="button" class="sheet-close" id="closeSheet">✕</button></div>`;
    if (tagOpen) h += tagEditBoxHtml(it, getTags(it), Array.isArray(getUserTags(it.id)));

    /* 사진이 있는 스크랩은 사진을 자르지 않고 다 보여 준다(contain) */
    const twFull = (it.tweet && it.tweet.photoFull) || [];
    h += `<div class="hero-thumb" id="heroThumb">${heroImgHtml(it)}</div>`;
    /* 사진을 여러 장 담은 메모·트윗은 아래에 이어서 */
    if (it.isCustom) {
      const allShots = memoShotsOf(it);
      const shots = allShots.slice(1);
      if (shots.length) h += `<div class="img-gallery">` + shots.map((src, i) =>
        `<img src="${esc(src)}" alt=""${isTweetImg(src) ? ' referrerpolicy="no-referrer" data-full="' + esc(twFull[i + 1] || src) + '"' : ''}>`).join('') + `</div>`;
    }
    if (it.tweet && it.tweet.quote) {
      h += `<div class="dt-quote">↪ <b>@${esc(it.tweet.quote.handle || '')}</b> ${esc(tweetFirstLine(it.tweet.quote.text, 120))}</div>`;
    }
    h += `<h3 class="sheet-title">${esc(mainTitle)}</h3>`;
    if (it.title && mainTitle && mainTitle !== it.title) h += `<p class="sheet-rawtitle">${esc(it.title)}</p>`;
    else h += `<div style="height:6px"></div>`;

    /* 액션 한 줄: 왼쪽 [Setlist], 오른쪽 [🔖][☆][✓] (유튜브/링크 줄은 직재생에 포함되므로 제거) */
    const playId = playableVideoId(it);
    let topParts = '';
    if (it.isCustom) {
      topParts += `<button type="button" class="btn-watch" id="editCustomBtn">수정</button>`;
      topParts += `<button type="button" class="btn-danger" id="delCustomBtn">삭제</button>`;
    } else if (it.manual) {
      topParts += `<button type="button" class="btn-watch" id="editVideoBtn">수정</button>`;
      topParts += `<button type="button" class="btn-danger" id="delVideoBtn">삭제</button>`;
    }

    const segCnt = playId ? segItemsFor(it).length : 0;
    let bottomParts = '';
    if (playId) {
      bottomParts += `<button type="button" class="setlist-btn" id="setlistBtn" aria-expanded="false" aria-controls="setlistPanel" title="Setlist · 구간 반복">Setlist${segCnt ? ` · ${segCnt}` : ''}</button>`;
    }
    bottomParts += `<div class="act-right">`;
    /* 일반 영상의 유튜브 바로가기 — 🔖 왼쪽에 아이콘 하나. 구간을 재생 중이면 그 지점으로 (v2.2.19)
       예고(placeholder)·직접 추가 일정처럼 주소가 유튜브가 아니면 달지 않는다 */
    detailYtBase = ''; detailYtId = '';
    if (!it.isCustom && ytUrl && isYtUrl(ytUrl)) {
      detailYtBase = ytUrl; detailYtId = playId;
      bottomParts += `<a class="btn-watch state link-orig" id="linkYtBtn" href="${esc(ytLinkHref(ytUrl, playId))}" target="_blank" rel="noopener" aria-label="유튜브에서 열기" title="유튜브에서 열기">${YT_SVG}</a>`;
    }
    /* 스크랩·메모의 원문 링크 — ☆ 왼쪽 자리에 선 링크 아이콘 + '원문' */
    if (it.isCustom && ytUrl) {
      bottomParts += `<a class="btn-watch state link-orig" id="linkOrigBtn" href="${esc(ytUrl)}" target="_blank" rel="noopener" title="원문 열기">${EXT_SVG}<span>원문</span></a>`;
    }
    if (!isMemo) {
      bottomParts += `<button type="button" class="btn-watch state bm${todo ? ' todo-on' : ''}" id="todoBtn" title="보관함 담기 · 볼 예정" aria-label="보관함 담기" aria-pressed="${todo ? 'true' : 'false'}">${BM_SVG}</button>`;
    }
    bottomParts += `<button type="button" class="btn-watch state${star ? ' star-on' : ''}" id="starBtn" title="즐겨찾기" aria-label="즐겨찾기 별" aria-pressed="${star ? 'true' : 'false'}">${STAR_SVG}</button>`;
    if (!isMemo) {
      bottomParts += `<button type="button" class="btn-watch state${watched ? ' done-on' : ''}" id="watchBtn" title="시청 완료" aria-label="시청 완료" aria-pressed="${watched ? 'true' : 'false'}">✓</button>`;
    }
    bottomParts += `</div>`;

    h += `<div class="sheet-actions">` +
      (topParts ? `<div class="act-row top">${topParts}</div>` : '') +
      `<div class="act-row bottom">${bottomParts}</div>` +
      `</div>`;

    if (playId) h += segPanelHtml();
    if (!it.isCustom) h += summarySectionHtml(it);

    const tsChips = tsVal.split(/[,\n]+/).map(x => x.trim()).filter(Boolean).map(tok => {
      const sec = parseTsSeconds(tok);
      if (sec == null || !ytUrl || it.isCustom) return `<span class="ts-chip">${esc(tok)}</span>`;
      const sep = ytUrl.includes('?') ? '&' : '?';
      return `<a class="ts-chip" href="${esc(ytUrl + sep + 't=' + sec)}" target="_blank" rel="noopener"><span>▶</span>${esc(tok)}</a>`;
    }).join('');

    const hasNote = !!(memo || tsVal);
    h += `<div id="noteView" style="${hasNote ? '' : 'display:none'}">` +
      `<div class="note-box" style="padding:10px 12px">` +
      `<h4 style="margin-bottom:4px">내 기록 <button type="button" id="editNoteBtn" style="font-size:11px;color:var(--ink3);font-weight:700">편집</button></h4>` +
      (memo ? `<p style="font-size:12.5px">${esc(memo)}</p>` : '') +
      (tsChips ? `<div class="ts-chips" style="margin-top:${memo ? '6px' : '2px'}">${tsChips}</div>` : '') +
      `</div></div>`;

    /* 메모·트윗은 그 자체가 메모라 '한줄 후기' 줄은 접어 둔다 */
    const quickStyle = it.isCustom && it.kind === 'memo' ? 'display:none' : (hasNote ? 'display:none' : 'display:flex');
    h += `<div id="noteQuickRow" class="note-quick" style="${quickStyle}">` +
      `<button type="button" class="tool-btn" id="openMemoBtn">+ 한줄 후기</button>` +
      `<button type="button" class="tool-btn" id="openTsBtn">+ 하이라이트</button>` +
      `</div>`;

    h += `<div id="noteEditBox" class="note-box" style="display:none">` +
      `<h4>내 기록 <span class="saved-badge" id="memoSavedBadge">저장됨</span></h4>` +
      `<div id="memoField"><input type="text" id="memoInput" class="f-in sm" placeholder="한줄 후기나 #태그" value="${esc(memo)}" enterkeyhint="done"></div>` +
      `<div id="tsField" style="display:none"><input type="text" id="tsInput" class="f-in sm" placeholder="하이라이트 시간 (예: 12:30, 1:05:20)" value="${esc(tsVal)}" enterkeyhint="done"></div>` +
      `<div class="note-edit-actions">` +
      `<button type="button" class="btn-mini" id="switchMemo">한줄 후기</button>` +
      `<button type="button" class="btn-mini" id="switchTs">하이라이트</button>` +
      `<button type="button" class="btn-mini primary" id="saveNoteBtn">저장</button>` +
      `</div>` +
      `</div>`;

    if (it.isCustom) {
      if (it.summary) h += `<div class="note-box"><h4>메모</h4><p style="white-space:pre-wrap">${esc(it.summary)}</p></div>`;
    }

    sheetBody.innerHTML = h;
    sheetBack.classList.add('open');
    sheetBody.querySelectorAll('img[data-full]').forEach(im => {
      im.style.cursor = 'zoom-in';
      im.onclick = ev => { ev.stopPropagation(); window.open(im.dataset.full, '_blank', 'noopener'); };
    });

    $('closeSheet').onclick = closeSheet;
    const watchBtnEl = $('watchBtn');
    if (watchBtnEl) {
      watchBtnEl.onclick = () => { toggleWatched(it.id); openDetail(it); renderAll(); };
    }
    const todoBtnEl = $('todoBtn');
    if (todoBtnEl) todoBtnEl.onclick = () => { toggleTodo(it.id); openDetail(it); renderAll(); };
    $('starBtn').onclick = () => { toggleStar(it.id); openDetail(it); renderAll(); };

    /* Setlist 재생 중이면 유튜브 열기 — 지금 듣던 지점(t=)부터 열고, 앱 플레이어는 멈춘다 */
    const ytOpenBtn = $('ytOpenBtn');
    if (ytOpenBtn) ytOpenBtn.addEventListener('click', () => {
      const base = ytOpenBtn.dataset.yt || '';
      if (!base) return;
      const active = !!(segState.player && segState.itemId === it.id);
      if (!active) return;
      let sec = 0;
      try { sec = segNowTime(); } catch (e) { sec = 0; }
      if (!sec || sec < 0) sec = Math.max(0, Math.floor((segState.items[segState.idx] || {}).start || 0));
      const sep = base.includes('?') ? '&' : '?';
      ytOpenBtn.href = base + sep + 't=' + Math.floor(sec) + 's';
      try { if (segState.player && segState.player.pauseVideo) segState.player.pauseVideo(); } catch (e) {}
    });

    /* 태그 수정 — 기본 5개는 켜고 끄기, 시리즈·커스텀은 ×로 빼고 입력으로 추가 */
    const tagEditBtn = $('tagEditBtn');
    if (tagEditBtn) tagEditBtn.onclick = () => {
      tagEditOpenId = tagOpen ? '' : it.id;
      openDetail(it);
    };
    const tagBox = $('tagEditBox');
    if (tagBox) {
      const applyTags = arr => {
        setUserTags(it.id, arr);
        openDetail(it);
        renderAll();
      };
      tagBox.querySelectorAll('[data-tag-base]').forEach(b => {
        b.onclick = () => {
          const label = CAT_LABEL[b.dataset.tagBase];
          const cur = getTags(it);
          const i = cur.indexOf(label);
          if (i >= 0) cur.splice(i, 1); else cur.push(label);
          applyTags(cur);
        };
      });
      tagBox.querySelectorAll('[data-tag-del]').forEach(b => {
        b.onclick = () => {
          const cur = getTags(it).filter(t => t !== b.dataset.tagDel);
          applyTags(cur);
        };
      });
      const tagIn = $('tagInput');
      const doAddTag = () => {
        const v = ((tagIn && tagIn.value) || '').trim().replace(/^#+/, '');
        if (!v) { if (tagIn) tagIn.focus(); return; }
        const cur = getTags(it);
        if (cur.includes(v)) { toast('이미 있는 태그예요'); return; }
        tagFocusNext = true;
        applyTags(cur.concat([v]));
      };
      const tagAddBtn = $('tagAdd');
      if (tagAddBtn) tagAddBtn.onclick = doAddTag;
      if (tagIn) tagIn.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); doAddTag(); }
      });
      const tagResetBtn = $('tagReset');
      if (tagResetBtn) {
        let once = false;
        tagResetBtn.onclick = () => {
          if (!once) { once = true; tagResetBtn.textContent = '정말 자동 태그로?'; return; }
          clearUserTags(it.id);
          openDetail(it);
          renderAll();
          toast('자동 태그로 되돌렸어요');
        };
      }
      const tagDoneBtn = $('tagDone');
      if (tagDoneBtn) tagDoneBtn.onclick = () => { tagEditOpenId = ''; openDetail(it); };
      if (tagFocusNext) {
        tagFocusNext = false;
        if (tagIn) setTimeout(() => { try { tagIn.focus(); } catch (e) {} }, 40);
      }
    }

    const copyBtn = $('copyBtn');
    if (copyBtn) {
      copyBtn.onclick = async () => {
        const ok = await copyText(copyPayload(it));
        toast(ok ? '복사됨!' : '복사에 실패했어요. 길게 눌러 복사해 주세요.');
      };
    }

    const pickleBtn = $('pickleBtn');
    if (pickleBtn) {
      pickleBtn.onclick = async () => {
        const ok = await copyText(pickleRequest(it));
        toast(ok ? '복사했어요 · 피클 채팅에 붙여넣어 주세요' : '복사에 실패했어요. 길게 눌러 복사해 주세요.');
      };
    }

    /* 방송 요약 저장 / 수정 / 지우기 */
    const sumEditBtn = $('sumEditBtn');
    if (sumEditBtn) {
      sumEditBtn.onclick = () => {
        const box = $('sumEditBox');
        if (!box) return;
        const view = $('sumBox');
        if (view) view.style.display = 'none';   // 요약 박스는 접고 편집 칸만 띄운다
        box.style.display = '';
        box.classList.add('sum-edit-open');
        const inp = $('sumInput');
        if (inp) {
          inp.focus();
          try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
          setTimeout(() => { try { inp.scrollIntoView({block: 'center', behavior: 'smooth'}); } catch (e) {} }, 60);
        }
      };
    }
    const sumSaveBtn = $('sumSave');
    if (sumSaveBtn) {
      sumSaveBtn.onclick = () => {
        const inp = $('sumInput');
        const v = ((inp && inp.value) || '').trim();
        if (!v) { toast('요약을 먼저 붙여넣어 주세요'); if (inp) inp.focus(); return; }
        if (!setSummary(it.id, v, 'paste')) { toast('저장하지 못했어요. 공간을 확인해 주세요.'); return; }
        openDetail(it);
        renderAll();
        toast('요약을 저장했어요');
      };
    }
    const sumCancelBtn = $('sumCancel');
    if (sumCancelBtn) sumCancelBtn.onclick = () => openDetail(it);
    const sumClearBtn = $('sumClear');
    if (sumClearBtn) {
      let once = false;
      sumClearBtn.onclick = () => {
        if (!once) {
          once = true;
          sumClearBtn.textContent = it.summary ? '정말 되돌릴까요?' : '정말 지울까요?';
          return;
        }
        clearSummary(it.id);
        openDetail(it);
        renderAll();
        toast(it.summary ? '원래 요약으로 되돌렸어요' : '요약을 지웠어요');
      };
    }

    const noteView = $('noteView');
    const noteQuickRow = $('noteQuickRow');
    const noteEditBox = $('noteEditBox');
    const memoField = $('memoField');
    const tsField = $('tsField');
    const memoIn = $('memoInput');
    const tsIn = $('tsInput');
    const badge = $('memoSavedBadge');

    function showField(which){
      memoField.style.display = which === 'memo' ? '' : 'none';
      tsField.style.display = which === 'ts' ? '' : 'none';
      $('switchMemo').classList.toggle('primary', which === 'memo');
      $('switchTs').classList.toggle('primary', which === 'ts');
      const el = which === 'memo' ? memoIn : tsIn;
      setTimeout(() => el && el.focus(), 30);
    }
    function openNoteEditor(which){
      noteView.style.display = 'none';
      noteQuickRow.style.display = 'none';
      noteEditBox.style.display = '';
      showField(which || 'memo');
    }
    const editNoteBtn = $('editNoteBtn');
    if (editNoteBtn) editNoteBtn.onclick = () => openNoteEditor('memo');
    $('openMemoBtn').onclick = () => openNoteEditor('memo');
    $('openTsBtn').onclick = () => openNoteEditor('ts');
    $('switchMemo').onclick = () => showField('memo');
    $('switchTs').onclick = () => showField('ts');

    function savePersonalNote(close){
      const mv = memoIn.value.trim();
      const tv = tsIn.value.trim();
      if (mv) localStorage.setItem('memo_' + it.id, mv); else localStorage.removeItem('memo_' + it.id);
      if (tv) localStorage.setItem('ts_' + it.id, tv); else localStorage.removeItem('ts_' + it.id);
      scheduleSync();
      if (badge) {
        badge.classList.add('show');
        setTimeout(() => badge.classList.remove('show'), 1200);
      }
      renderList(getFiltered());
      if (close) openDetail(it);
    }
    memoIn.addEventListener('change', () => savePersonalNote(false));
    tsIn.addEventListener('change', () => savePersonalNote(false));
    $('saveNoteBtn').onclick = () => savePersonalNote(true);
    [memoIn, tsIn].forEach(inp => inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); savePersonalNote(true); }
    }));

    if (it.isCustom) {
      $('editCustomBtn').onclick = () => openAddForm(it.date, it);
      const delBtn = $('delCustomBtn');
      let delConfirm = false;
      delBtn.onclick = () => {
        if (!delConfirm) { delConfirm = true; delBtn.textContent = '정말 삭제?'; return; }
        localStorage.removeItem('custom_ev_' + it.id);
        forgetPhotos(it.id);            /* 사진 저장소에서도 같이 지운다 */
        markGone('custom_ev_' + it.id);   /* 다른 기기·옛 사본에서 되살아나지 않게 */
        scheduleSync(true);
        closeSheet();
        renderAll();
      };
    }

    /* 직접 추가한 영상(링크) — 날짜·달력·제목을 고치거나 달력에서 뺀다 */
    if (!it.isCustom && it.manual) {
      const editVid = $('editVideoBtn');
      if (editVid) editVid.onclick = () => openVideoAddForm({editId: it.id});
      const delVid = $('delVideoBtn');
      let vidConfirm = false;
      if (delVid) delVid.onclick = () => {
        if (!vidConfirm) { vidConfirm = true; delVid.textContent = '정말 삭제?'; return; }
        deleteCustomVideo(it.id);
        closeSheet();
        renderAll();
        toast('달력에서 뺐어요');
      };
    }

    /* 썸네일 누르면 그 자리에서 재생 · Setlist 패널 */
    setupHero(it);
    setupSetlist(it);
    if (reopenSeg) {
      const pn = $('setlistPanel');
      if (pn) pn.hidden = false;
      const sb = $('setlistBtn');
      if (sb) { sb.classList.add('is-on'); sb.setAttribute('aria-expanded', 'true'); }
      segState.items = segItemsFor(it);
      if (segState.idx >= segState.items.length) segState.idx = 0;
      renderSegList();
      updateSegUI();
      syncSegRepeatUI();   /* 대기열 시트에서 바꾼 반복 상태를 상세 창에도 맞춘다 (v2.2.19) */
    }
    requestAnimationFrame(syncSegDockPos);
    setTimeout(syncSegDockPos, 80);
  }

  /* ── 이미지 압축 ──────────────────────────────────────
     긴 변 maxSide 이하 JPEG 로 줄인다 (기본 900px / 0.78) —
     백업 파일과 기기 저장소가 감당할 수 있는 크기로. */
  function drawToJpeg(img, maxSide, quality){
    let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    const long = Math.max(w, h);
    if (long > maxSide) {
      const k = maxSide / long;
      w = Math.round(w * k); h = Math.round(h * k);
    }
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, w); cv.height = Math.max(1, h);
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', quality);
  }
  /* 사진 파일을 긴 변 900px · q0.78 JPEG 로. 아이폰 사진의 EXIF 회전은 createImageBitmap 의
     imageOrientation:'from-image' 로 먼저 바로잡고, 없으면 Image 로 읽는다(사파리는 Image 가 회전을 반영해 그린다). */
  async function compressImageFile(file, maxSide, quality){
    const side = maxSide || 900, q = quality || 0.78;
    if (window.createImageBitmap) {
      let bmp = null;
      try { bmp = await createImageBitmap(file, {imageOrientation: 'from-image'}); } catch (e) { bmp = null; }
      if (bmp) {
        try { return drawToJpeg(bmp, side, q); }
        finally { try { if (bmp.close) bmp.close(); } catch (e) {} }
      }
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => { try { resolve(drawToJpeg(img, side, q)); } catch (e) { reject(e); } };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  function shrinkDataUrl(dataUrl, maxSide, quality){
    return new Promise(resolve => {
      if (!dataUrl) { resolve(''); return; }
      const img = new Image();
      img.onload = () => { try { resolve(drawToJpeg(img, maxSide, quality)); } catch (e) { resolve(dataUrl); } };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  /* ── 일정 추가/수정 ─────────────────────────────────── */
  function openAddForm(defaultDate, editItem, opts){
    const o = opts || {};
    const MAX_IMGS = 4;
    const isEdit = !!editItem;
    const st = {
      date: (editItem && editItem.date) || defaultDate || S.selectedDay || TODAY,
      time: (editItem && editItem.time) || '',
      ch: (editItem && editItem.ch) || (S.curCh !== 'all' ? S.curCh : 'mana'),
      kind: (editItem && editItem.kind) || o.kind || (isMemoMode() ? 'memo' : 'mengen'),
      title: (editItem && editItem.title) || '',
      url: (editItem && editItem.url) || '',
      body: (editItem && editItem.summary) || '',
      tweet: (editItem && editItem.tweet) || null
    };
    let imgs = editItem ? memoShotsOf(editItem).slice() : [];
    let fallbackImg = '';        /* 사진 없는 트윗 → 작성자 프로필 사진이 달력 대표 사진 */
    let touched = { title: !!st.title, body: !!st.body, date: isEdit };
    let twState = st.tweet ? 'done' : '';
    let busy = false;
    let refreshShots = () => {};
    let refreshChip = () => {};

    const chOpts = () => S.channels.filter(c => isPersonal(c.id))
      .map(c => `<option value="${c.id}"${st.ch === c.id ? ' selected' : ''}>${esc(shortName(c))}</option>`).join('');
    const kindOpts = () => Object.keys(KIND_LABEL)
      .map(k => `<option value="${k}"${st.kind === k ? ' selected' : ''}>${esc(KIND_LABEL[k])}</option>`).join('');

    function imgsBlock(){
      return `<div class="form-group"><label>사진 <span style="font-weight:600;color:var(--ink3)">(여러 장 가능)</span></label>` +
        `<div class="img-pick-box">` +
          `<div class="img-add-row">` +
            `<div class="img-list" id="fImgList"></div>` +
            `<label class="img-pick-btn" for="fImg">사진 고르기</label>` +
            `<span class="img-hint" id="fImgHint"></span>` +
          `</div>` +
          `<input type="file" id="fImg" accept="image/*" multiple>` +
        `</div></div>`;
    }

    function render(){
      const isMemo = st.kind === 'memo';
      const head = `<div class="sheet-head"><b style="font-size:15.5px" id="fHeadTitle">${isEdit ? '수정' : (isMemo ? '새 스크랩' : '새 일정')}</b>` +
        (isMemo
          ? `<label class="f-date-chip" title="날짜 바꾸기"><span id="fDateTxt">${esc(chipDate(st.date))}</span><i>▾</i>` +
            `<input type="date" id="fDate" value="${esc(st.date)}" aria-label="날짜"></label>`
          : '') +
        `<button type="button" class="sheet-close" id="closeSheet">✕</button></div>`;

      if (isMemo) {
        sheetBody.innerHTML = head +
          `<div class="mp-photo" id="fPhotoBox">` +
            `<img id="fPhoto" alt="" hidden>` +
            `<div class="mp-ph" id="fPhotoEmpty">달력에 채울 사진<span>X 링크를 넣으면 첫 사진이 자동으로 들어와요</span></div>` +
            `<label class="mp-ph-btn" for="fImg">+ 사진 바꾸기</label>` +
            `<input type="file" id="fImg" accept="image/*" multiple>` +
          `</div>` +
          `<div class="form-group">` +
            `<label for="fUrl">링크 <span class="fg-opt">선택</span></label>` +
            `<input type="url" id="fUrl" class="f-in" inputmode="url" autocomplete="off" spellcheck="false" placeholder="X(트위터) 링크를 붙이면 자동으로 채워요" value="${esc(st.url)}">` +
          `</div>` +
          `<div class="tw-prev" id="fTwPrev" hidden></div>` +
          `<div class="form-group">` +
            `<label for="fMemo">내용 · 한줄 메모 <span class="fg-opt">선택</span></label>` +
            `<textarea id="fMemo" class="f-in" rows="3" placeholder="X 링크를 붙이면 본문이 여기로 들어와요">${esc(st.body)}</textarea>` +
          `</div>` +
          `<button type="button" class="btn-primary" id="fSave">${isEdit ? '저장' : '스크랩 저장'}</button>` +
          `<details class="memo-more" id="fMore">` +
            `<summary>세부 설정 <span class="mm-sub">라이버 · 태그</span></summary>` +
            `<div class="mm-body">` +
              `<div class="form-group"><label>라이버</label><select id="fCh" class="f-in">${chOpts()}</select></div>` +
              `<div class="form-group"><label for="fTitle">제목 · 작성자</label><input type="text" id="fTitle" class="f-in" value="${esc(st.title)}" placeholder="비워 두면 내용 첫 줄"></div>` +
              `<div class="form-group"><label>사진 <span style="font-weight:600;color:var(--ink3)" id="fImgHint"></span></label>` +
                `<div class="img-list" id="fImgList"></div>` +
              `</div>` +
              `<div class="form-group"><label for="fTags">#태그</label><input type="text" id="fTags" class="f-in" value="" placeholder="#태그 (선택 · 내용에 함께 저장돼요)"></div>` +
              `<div class="form-group"><label for="fKind">구분</label><select id="fKind" class="f-in">${kindOpts()}</select></div>` +
            `</div>` +
          `</details>`;
      } else {
        sheetBody.innerHTML = head +
          `<div class="form-row">` +
            `<div class="form-group"><label>날짜</label><input type="date" id="fDate" class="f-in" value="${esc(st.date)}"></div>` +
            `<div class="form-group"><label>시간</label><input type="time" id="fTime" class="f-in" value="${esc(st.time)}"></div>` +
          `</div>` +
          `<div class="form-row">` +
            `<div class="form-group"><label>라이버</label><select id="fCh" class="f-in">${chOpts()}</select></div>` +
            `<div class="form-group"><label>구분</label><select id="fKind" class="f-in">${kindOpts()}</select></div>` +
          `</div>` +
          `<div class="form-group"><label for="fTitle">제목</label><input type="text" id="fTitle" class="f-in" placeholder="예: 마나 멘겐 / 크리스마스 콘서트" value="${esc(st.title)}"></div>` +
          imgsBlock() +
          `<div class="form-group"><label for="fUrl">참고 링크</label><input type="url" id="fUrl" class="f-in" placeholder="https://..." value="${esc(st.url)}"></div>` +
          `<div class="form-group"><label for="fMemo">메모</label><textarea id="fMemo" class="f-in" placeholder="메모">${esc(st.body)}</textarea></div>` +
          `<div class="form-group"><label for="fTags">#태그</label><input type="text" id="fTags" class="f-in" placeholder="#태그 (선택 · 메모에 함께 저장돼요)" value=""></div>` +
          `<button type="button" class="btn-primary" id="fSave">${isEdit ? '저장' : '추가'}</button>`;
      }

      sheetBack.classList.add('open');
      $('closeSheet').onclick = closeSheet;

      /* 사진 여러 장 — 클라이언트 캔버스로 긴 변 900px · q0.78 JPEG 로 줄여 담는다 */
      function renderImgs(){
        const listEl = $('fImgList');
        const hintEl = $('fImgHint');
        if (listEl) {
          listEl.innerHTML = imgs.map((src, i) =>
            `<div class="img-thumb"><img src="${esc(src)}" alt=""${isTweetImg(src) ? ' referrerpolicy="no-referrer"' : ''}>` +
            `<button type="button" class="img-del" data-del="${i}" aria-label="사진 빼기">✕</button></div>`
          ).join('');
          listEl.querySelectorAll('[data-del]').forEach(b => {
            b.onclick = () => { imgs.splice(Number(b.dataset.del), 1); renderImgs(); };
          });
        }
        if (hintEl) hintEl.textContent = imgs.length ? `(${imgs.length}/${MAX_IMGS})` : '';
        renderPhoto();
      }
      /* 달력에 채울 대표 사진 한 장 */
      function renderPhoto(){
        const img = $('fPhoto'), empty = $('fPhotoEmpty');
        if (!img) return;
        const src = imgs[0] || fallbackImg || '';
        const box = $('fPhotoBox');
        if (box) box.classList.toggle('is-av', /profile_images/.test(src));
        if (src) {
          img.src = src;
          img.setAttribute('referrerpolicy', 'no-referrer');
          img.hidden = false;
          if (empty) empty.hidden = true;
        } else {
          img.hidden = true;
          img.removeAttribute('src');
          if (empty) empty.hidden = false;
        }
      }
      renderImgs();

      /* 날짜 칩 — 누르면 날짜 input이 바로 열린다 */
      const fDateEl = $('fDate');
      const syncChip = () => { const t = $('fDateTxt'); if (t) t.textContent = chipDate(fDateEl ? fDateEl.value : st.date); };
      syncChip();
      refreshShots = renderImgs;
      refreshChip = () => { if (fDateEl) fDateEl.value = st.date; syncChip(); };

      const fImg = $('fImg');
      if (fImg) fImg.onchange = async () => {
        const files = Array.from(fImg.files || []);
        fImg.value = '';
        const added = [];
        for (const file of files) {
          try { added.push(await compressImageFile(file, 900, 0.78)); } catch (e) {}
        }
        if (!added.length) return;
        if (isMemo) {
          /* 스크랩: 고른 사진이 달력 대표 사진이 된다(나머지는 뒤로) */
          const room = MAX_IMGS - imgs.length;
          if (room <= 0 && imgs.length) { imgs[0] = added[0]; }
          else imgs = added.slice(0, MAX_IMGS).concat(imgs).slice(0, MAX_IMGS);
          if (added.length > 1 || imgs.length > MAX_IMGS) toast(`사진은 ${MAX_IMGS}장까지 담을 수 있어요`);
        } else {
          for (const data of added) {
            if (imgs.length >= MAX_IMGS) { toast(`사진은 ${MAX_IMGS}장까지 담을 수 있어요`); break; }
            imgs.push(data);
          }
        }
        renderImgs();
      };

      /* 값이 바뀐 칸은 자동 채움으로 덮어쓰지 않는다 */
      if ($('fTitle')) $('fTitle').addEventListener('input', () => { touched.title = true; });
      if ($('fMemo')) $('fMemo').addEventListener('input', () => { touched.body = true; });
      if (fDateEl) fDateEl.addEventListener('change', () => { touched.date = true; st.date = fDateEl.value; syncChip(); });
      if ($('fCh')) $('fCh').addEventListener('change', () => { st.ch = $('fCh').value; });
      if ($('fKind')) $('fKind').onchange = () => {
        readDom();
        st.kind = $('fKind').value;
        touched = { title: !!st.title, body: !!st.body, date: true };
        render();
      };

      if (isMemo) bindMemo();

      $('fSave').onclick = async () => {
        readDom();
        const kind = st.kind;
        const rawTitle = (st.title || '').trim();
        const tagRaw = ($('fTags') ? $('fTags').value.trim() : '');
        const body = (st.body || '').trim();
        if (!st.date) { if ($('fDate')) $('fDate').focus(); return; }
        if (kind === 'memo') {
          if (!body && !rawTitle && !imgs.length && !st.tweet) {
            if ($('fMemo')) $('fMemo').focus();
            return;
          }
        } else if (!rawTitle && !body && !imgs.length) {
          if ($('fTitle')) $('fTitle').focus();
          return;
        }
        const summary = [body, tagRaw].filter(Boolean).join('\n');
        const fallback = (st.tweet && st.tweet.author) || summary.split('\n')[0] || '';
        const title = rawTitle || fallback.slice(0, 60) || '메모';
        const id = (editItem && editItem.id) || ('c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
        const obj = {
          id, isCustom: true, ch: st.ch || 'mana',
          kind, date: st.date,
          time: st.time || '', title,
          url: (st.url || '').trim(),
          summary,
          /* customImg 는 사진이 없을 때만(대표 아바타 URL) — imgs 와 같은 사진을 두 번 담지 않는다 */
          customImg: imgs.length ? '' : (fallbackImg || ''), imgs: imgs.slice(), status: 'done'
        };
        if (kind === 'memo' && st.tweet && st.tweet.id) {
          obj.tweet = {
            id: String(st.tweet.id),
            author: st.tweet.author || '',
            handle: st.tweet.handle || '',
            text: st.tweet.text || '',
            photos: (st.tweet.photos || []).slice(0, 4),
            photoFull: (st.tweet.photoFull || []).slice(0, 4),
            videoThumb: st.tweet.videoThumb || '',
            quote: st.tweet.quote || null,
            date: st.tweet.date || ''
          };
          if (!obj.url) obj.url = st.tweet.url || '';
        }
        const ok = await saveCustomItem(obj);
        if (!ok) {
          toast('사진이 커서 저장하지 못했어요. 사진 수를 줄여 다시 시도해 주세요.');
          return;
        }
        S.selectedDay = st.date; sessionStorage.setItem('bg_day', S.selectedDay);
        S.curMonth = st.date.slice(0, 7); sessionStorage.setItem('bg_month', S.curMonth);
        closeSheet();
        renderAll();
        toast(kind === 'memo' ? '스크랩을 저장했어요' : '일정을 저장했어요');
      };

      if (isMemo) renderTwPreview();
    }

    function readDom(){
      const v = id => { const el = $(id); return el ? el.value : undefined; };
      if (v('fDate') !== undefined) st.date = v('fDate');
      if (v('fTime') !== undefined) st.time = v('fTime');
      if (v('fCh') !== undefined) st.ch = v('fCh');
      if (v('fTitle') !== undefined) st.title = v('fTitle');
      if (v('fUrl') !== undefined) st.url = v('fUrl');
      if (v('fMemo') !== undefined) st.body = v('fMemo');
    }

    /* X 링크 → 작성자·본문·날짜·사진·라이버 자동 채움 */
    function bindMemo(){
      const urlIn = $('fUrl');
      if (!urlIn) return;
      const sync = () => renderTwPreview();
      const run = async (manual) => {
        const raw = (urlIn.value || '').trim();
        const tid = tweetIdOf(raw);
        if (!tid) {
          if (st.tweet && st.tweet.id) { st.tweet = null; twState = ''; renderTwPreview(); }
          if (manual && raw) fillWebTitle(raw);
          return;
        }
        if (busy) return;
        busy = true;
        twState = 'loading'; renderTwPreview();
        const info = await fetchTweetInfo(raw);
        busy = false;
        if (!info) {
          twState = 'fail'; renderTwPreview();
          return;
        }
        st.tweet = info;
        if (!touched.title && info.author) { st.title = info.author; const t = $('fTitle'); if (t) t.value = info.author; }
        if (!touched.body && info.text) { st.body = info.text; const m = $('fMemo'); if (m) m.value = info.text; }
        if (!touched.date && info.date) { st.date = info.date; refreshChip(); }
        if (!imgs.length && info.photos && info.photos.length) { imgs = info.photos.slice(0, MAX_IMGS); }
        if (!imgs.length && !(info.photos && info.photos.length) && info.avatar) fallbackImg = String(info.avatar).replace(/_200x200/, '_400x400');
        refreshShots();
        const cid = channelByTweetAuthor(info.author);
        if (cid) { st.ch = cid; const s = $('fCh'); if (s) s.value = cid; }
        if (!st.url) st.url = info.url || raw;
        twState = 'done';
        renderTwPreview();
      };
      let timer = null;
      urlIn.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => run(false), 450); });
      urlIn.addEventListener('paste', () => { clearTimeout(timer); timer = setTimeout(() => run(false), 40); });
      urlIn.addEventListener('change', () => run(true));
      urlIn.addEventListener('blur', () => { if (tweetIdOf(urlIn.value) && !st.tweet) run(false); });
      if (st.url && tweetIdOf(st.url) && !st.tweet) run(false);
      sync();
    }

    /* X가 아닌 링크는 제목만 조용히 시도 */
    async function fillWebTitle(raw){
      if (st.title) return;
      const info = await fetchClipMeta(raw);
      if (info && info.title && !touched.title) {
        st.title = info.title;
        const t = $('fTitle'); if (t) t.value = info.title;
      }
    }

    function renderTwPreview(){
      const el = $('fTwPrev');
      if (!el) return;
      const t = st.tweet;
      if (!t) {
        el.hidden = true;
        el.innerHTML = '';
        return;
      }
      el.hidden = false;
      const msg = twState === 'loading' ? 'X에서 가져오는 중…'
        : twState === 'fail' ? '링크를 읽지 못했어요 — 직접 적어 주세요.'
        : '자동으로 채웠어요. 고치고 싶으면 그냥 고치면 돼요.';
      el.innerHTML =
        `<div class="twp-head">` +
          (t.avatar ? `<img class="twp-av" src="${esc(t.avatar)}" alt="" referrerpolicy="no-referrer">` : '') +
          `<b>${esc(t.author || '')}</b><span class="twp-hd">@${esc(t.handle || '')}</span>` +
          `<span class="twp-d">${esc((t.date || '').replace(/-/g, '.'))}</span>` +
        `</div>` +
        (t.photos && t.photos.length
          ? `<div class="twp-imgs">` + t.photos.slice(0, 4).map((u, i) =>
              `<img src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-full="${esc((t.photoFull || [])[i] || u)}">`).join('') + `</div>`
          : '') +
        (t.quote ? `<div class="twp-quote">↪ <b>@${esc(t.quote.handle || '')}</b> ${esc(tweetFirstLine(t.quote.text, 90))}</div>` : '') +
        `<div class="twp-msg${twState === 'fail' ? ' err' : ''}">${esc(msg)}</div>`;
      el.querySelectorAll('img[data-full]').forEach(im => {
        im.onclick = () => window.open(im.dataset.full, '_blank', 'noopener');
      });
    }

    render();
  }

  /* 스크랩 저장 — 사진은 IndexedDB(사진 저장소)로, localStorage 에는 글자·메타만 (v125).
     저장소를 못 쓰는 브라우저면 옛 방식대로 사진까지 localStorage 에 담고, 그것도 꽉 차면 더 줄여 한 번 더. */
  async function saveCustomItem(obj){
    const key = 'custom_ev_' + obj.id;
    const imgs = Array.isArray(obj.imgs) ? obj.imgs.filter(Boolean) : [];
    if (!imgs.length) {
      /* 사진 없는 스크랩(대표 아바타만 있는 경우 포함) — 글자만 */
      forgetPhotos(obj.id);
      const plain = Object.assign({}, obj, {imgs: [], customImg: obj.customImg || ''});
      try { localStorage.setItem(key, JSON.stringify(plain)); clearGone(key); return true; }
      catch (e) { return false; }
    }
    const rec = {id: obj.id, imgs: imgs.slice(), updatedAt: new Date().toISOString()};
    const stored = await idbPhotoPut(rec);
    if (stored) {
      photoMap.set(obj.id, {imgs: rec.imgs, updatedAt: rec.updatedAt});
      try {
        localStorage.setItem(key, JSON.stringify(stripCustomForLocal(obj)));
        clearGone(key);   /* 다시 남긴 스크랩은 삭제 표시를 지운다 */
        return true;
      } catch (e) {}
    }
    /* 사진 저장소를 못 썼거나 글이 안 들어간 경우 — 옛 방식대로 사진까지 담는다 */
    photoMap.delete(obj.id);
    try {
      localStorage.setItem(key, JSON.stringify(Object.assign({}, obj, {imgs: imgs.slice(), customImg: obj.customImg || ''})));
      clearGone(key);
      return true;
    } catch (e) {
      try {
        const small = [];
        for (const src of imgs) small.push(await shrinkDataUrl(src, 640, 0.55));
        localStorage.setItem(key, JSON.stringify(Object.assign({}, obj, {imgs: small, customImg: small[0] || ''})));
        clearGone(key);
        return true;
      } catch (e2) { return false; }
    }
  }

  /* ── 영상 링크 추가 시트 ────────────────────────────────
     유튜브 주소 하나를 붙이면 제목·채널·썸네일을 채우고(noembed oEmbed),
     이미 아카이브 데이터에 있는 영상이면 그 날짜·시각·길이를 그대로 쓴다.
     넣을 달력(라이버·유닛)은 여러 개 고를 수 있다. */
  function videoWatchUrl(vid){ return 'https://www.youtube.com/watch?v=' + encodeURIComponent(vid); }

  function openVideoAddForm(opts){
    const o = opts || {};
    const edit = o.editId ? customVideoById(o.editId) : null;
    const st = {
      vid: edit ? edit.id : '',
      url: edit ? (edit.url || videoWatchUrl(edit.id)) : '',
      title: edit ? edit.title : '',
      date: edit ? edit.date : (o.date || S.selectedDay || TODAY),
      time: edit ? edit.time : '',
      targets: new Set(edit ? manualTargetsOf(edit) : (o.target ? [o.target] : (S.curCh !== 'all' ? [S.curCh] : []))),
      thumb: edit ? edit.thumb : '',
      duration: edit ? edit.duration : '',
      short: edit ? !!edit.short : false,
      state: edit ? 'ready' : '',              /* '', 'loading', 'ready', 'fail' */
      note: ''
    };
    let touched = {title: !!st.title, date: !!edit, time: !!st.time};
    let busy = false;

    /* 넣을 달력 — 켜 둔 채널 먼저, 그다음 나머지 라이버·유닛 */
    function targetList(){
      const out = [], seen = new Set();
      const push = c => {
        if (!c || !c.id || c.id === 'collab' || seen.has(c.id)) return;
        seen.add(c.id);
        out.push(c);
      };
      (S.fav || []).forEach(id => push(S.chMap[id]));
      S.channels.filter(c => isPersonal(c.id)).forEach(push);
      S.channels.filter(c => isSubChannel(c)).forEach(push);
      return out;
    }
    function targetsHtml(){
      const list = targetList();
      if (!list.length) return '<span class="cc-sub">먼저 채널을 추가해 주세요.</span>';
      return list.map(c => {
        const on = st.targets.has(c.id);
        return `<button type="button" class="cchip${on ? ' on' : ''}" data-cv-tg="${esc(c.id)}" aria-pressed="${on ? 'true' : 'false'}">${esc(chipName(c))}</button>`;
      }).join('');
    }
    function setMsg(t){
      st.note = t || '';
      const el = $('cvMsg');
      if (el) el.textContent = st.note;
    }
    function renderPrev(){
      const el = $('cvPrev');
      if (!el) return;
      if (!st.vid) { el.hidden = true; el.innerHTML = ''; return; }
      const known = S.items.get(st.vid);
      const title = st.title || (known && (known.koTitle || known.title)) || '';
      const thumb = st.thumb || ('https://i.ytimg.com/vi/' + encodeURIComponent(st.vid) + '/mqdefault.jpg');
      const bits = [];
      if (known) bits.push(chLabel(known));
      if (st.duration) bits.push(fmtDur(st.duration) || st.duration);
      if (st.short) bits.push('쇼츠');
      el.hidden = false;
      el.innerHTML = `<img src="${esc(thumb)}" alt="" loading="lazy" data-fallback="${PLACEHOLDER}">` +
        `<div class="cv-prev-t"><b>${esc(title || '제목 없음')}</b>` +
        (bits.length ? `<small>${esc(bits.join(' · '))}</small>` : '') +
        (st.state === 'loading' ? `<small class="cv-wait">불러오는 중…</small>` : '') +
        `</div>`;
    }
    function bindTargets(){
      const tg = $('cvTargets');
      if (!tg) return;
      tg.querySelectorAll('[data-cv-tg]').forEach(b => {
        b.onclick = () => {
          const id = b.dataset.cvTg;
          if (st.targets.has(id)) st.targets.delete(id); else st.targets.add(id);
          const on = st.targets.has(id);
          b.classList.toggle('on', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          setMsg('');
        };
      });
    }
    function render(){
      sheetBody.innerHTML =
        `<div class="sheet-head"><b style="font-size:15.5px">${edit ? '영상 수정' : '영상 링크 추가'}</b>` +
          `<span class="ss-headsub">${edit ? '날짜 · 달력' : '유튜브 주소 하나'}</span>` +
          `<button type="button" class="sheet-close" id="closeSheet" aria-label="닫기">✕</button></div>` +
        `<div class="form-group"><label for="cvUrl">유튜브 링크</label>` +
          `<input type="url" id="cvUrl" class="f-in" inputmode="url" autocomplete="off" spellcheck="false" placeholder="youtu.be/… · /watch · /live · /shorts" value="${esc(st.url)}"${edit ? ' readonly' : ''}>` +
        `</div>` +
        `<div class="cv-prev" id="cvPrev" hidden></div>` +
        `<div class="form-row">` +
          `<div class="form-group"><label>날짜</label><input type="date" id="cvDate" class="f-in" value="${esc(st.date)}"></div>` +
          `<div class="form-group"><label>시간</label><input type="time" id="cvTime" class="f-in" value="${esc(st.time)}"></div>` +
        `</div>` +
        `<div class="form-group"><label for="cvTitle">제목</label><input type="text" id="cvTitle" class="f-in" value="${esc(st.title)}" placeholder="링크를 넣으면 자동으로 채워요"></div>` +
        `<div class="form-group"><label>달력에 넣기 <span class="fg-opt">여러 개 고를 수 있어요</span></label>` +
          `<div class="ed-grp-chips" id="cvTargets">${targetsHtml()}</div>` +
          `<div class="cc-msg" id="cvMsg">${esc(st.note)}</div>` +
        `</div>` +
        `<button type="button" class="btn-primary" id="cvSave">${edit ? '저장' : '달력에 추가'}</button>`;
      sheetBack.classList.add('open');
      $('closeSheet').onclick = closeSheet;

      const urlIn = $('cvUrl');
      let timer = null;
      const kick = () => { clearTimeout(timer); timer = setTimeout(() => lookup(false), 400); };
      if (urlIn && !edit) {
        urlIn.addEventListener('input', kick);
        urlIn.addEventListener('paste', () => { clearTimeout(timer); timer = setTimeout(() => lookup(false), 30); });
        urlIn.addEventListener('change', () => lookup(true));
      }
      const dateIn = $('cvDate'), timeIn = $('cvTime'), titleIn = $('cvTitle');
      if (dateIn) dateIn.addEventListener('change', () => { st.date = dateIn.value; touched.date = true; });
      if (timeIn) timeIn.addEventListener('change', () => { st.time = timeIn.value; touched.time = true; });
      if (titleIn) titleIn.addEventListener('input', () => { st.title = titleIn.value; touched.title = true; renderPrev(); });
      bindTargets();
      $('cvSave').onclick = save;
      renderPrev();
      if (!edit && st.url) lookup(false);
      if (!edit && urlIn) setTimeout(() => { try { urlIn.focus(); } catch (e) {} }, 160);
    }

    /* 링크 → 제목·채널·날짜 자동 채움 (내가 고친 칸은 덮어쓰지 않는다) */
    async function lookup(manual){
      const urlIn = $('cvUrl');
      const raw = ((urlIn && urlIn.value) || '').trim();
      const p = parseClipUrl(raw);
      if (!raw) { st.vid = ''; st.state = ''; setMsg(''); renderPrev(); return; }
      if (!p || p.kind !== 'youtube' || !p.videoId) {
        st.vid = '';
        st.state = 'fail';
        if (manual) setMsg('유튜브 주소만 넣을 수 있어요 (youtu.be · /watch · /live · /shorts)');
        renderPrev();
        return;
      }
      st.vid = p.videoId;
      st.url = videoWatchUrl(p.videoId);
      st.short = /\/shorts\//.test(p.url);
      /* 이미 넣어 둔 영상이면 그 달력도 함께 켜 둔다 — 다른 달력에서 또 넣을 때 빠지지 않게 */
      const prevRec = customVideoById(st.vid);
      if (prevRec) {
        let grew = false;
        manualTargetsOf(prevRec).forEach(id => {
          if (S.chMap[id] && !st.targets.has(id)) { st.targets.add(id); grew = true; }
        });
        if (grew) { const tg = $('cvTargets'); if (tg) tg.innerHTML = targetsHtml(); bindTargets(); }
        if (!touched.title && prevRec.title) { st.title = prevRec.title; if ($('cvTitle')) $('cvTitle').value = prevRec.title; }
      }
      const known = S.items.get(st.vid);
      if (known) {
        if (!touched.title && (known.koTitle || known.title)) { st.title = known.koTitle || known.title; if ($('cvTitle')) $('cvTitle').value = st.title; }
        if (!touched.date && known.date) { st.date = known.date; if ($('cvDate')) $('cvDate').value = known.date; }
        if (!touched.time && known.time) { st.time = known.time; if ($('cvTime')) $('cvTime').value = known.time; }
        if (known.duration) st.duration = known.duration;
        /* 이미 아카이브에 있는 영상이면 그 라이버 달력을 먼저 켜 둔다 */
        if (known.ch && !st.targets.size && S.chMap[known.ch]) {
          st.targets.add(known.ch);
          const tg = $('cvTargets'); if (tg) tg.innerHTML = targetsHtml();
          bindTargets();
        }
        st.state = 'ready';
        setMsg('아카이브에 있는 방송이에요 · 제목·시각을 그대로 채웠어요');
        renderPrev();
        return;
      }
      if (busy) return;
      busy = true;
      st.state = 'loading';
      setMsg('유튜브에서 정보를 가져오는 중…');
      renderPrev();
      const meta = await fetchClipMeta(videoWatchUrl(st.vid)).catch(() => null);
      busy = false;
      if (meta) {
        if (!touched.title && meta.title) { st.title = meta.title; if ($('cvTitle')) $('cvTitle').value = meta.title; }
        if (meta.thumb) st.thumb = meta.thumb;
        const cid = meta.author ? channelByTweetAuthor(meta.author) : '';
        if (cid && !st.targets.size) {
          st.targets.add(cid);
          const tg = $('cvTargets'); if (tg) tg.innerHTML = targetsHtml();
          bindTargets();
        }
        st.state = 'ready';
        setMsg('제목·채널을 채웠어요 · 날짜는 방송한 날로 맞춰 주세요');
      } else {
        st.state = 'fail';
        setMsg('링크 정보를 읽지 못했어요 — 제목과 날짜를 직접 적어 주세요');
      }
      renderPrev();
    }

    function readDom(){
      const v = id => { const el = $(id); return el ? el.value : undefined; };
      if (v('cvDate') !== undefined) st.date = v('cvDate');
      if (v('cvTime') !== undefined) st.time = v('cvTime');
      if (v('cvTitle') !== undefined) st.title = v('cvTitle');
    }

    function save(){
      readDom();
      if (!st.vid) {
        const p = parseClipUrl(($('cvUrl') && $('cvUrl').value) || '');
        if (!p || p.kind !== 'youtube' || !p.videoId) {
          setMsg('유튜브 주소를 넣어 주세요');
          if ($('cvUrl')) $('cvUrl').focus();
          return;
        }
        st.vid = p.videoId;
      }
      if (!st.date) { setMsg('날짜를 정해 주세요'); if ($('cvDate')) $('cvDate').focus(); return; }
      const picked = targetList().map(c => c.id).filter(id => st.targets.has(id));
      if (!picked.length) { setMsg('넣을 달력을 하나 이상 골라 주세요'); return; }
      const rec = upsertCustomVideo({
        id: st.vid,
        title: (st.title || '').trim(),
        date: st.date,
        time: st.time || '',
        channelId: picked[0],
        targetChannels: picked,
        thumb: st.thumb || '',
        url: videoWatchUrl(st.vid),
        duration: st.duration || '',
        short: !!st.short
      }, true);
      if (!rec) { setMsg('저장하지 못했어요'); return; }
      closeSheet();
      S.curMonth = st.date.slice(0, 7); sessionStorage.setItem('bg_month', S.curMonth);
      S.selectedDay = st.date; sessionStorage.setItem('bg_day', S.selectedDay);
      if (S.tab !== 'cal') setTab('cal');
      const shown = S.curCh === 'all' || picked.includes(S.curCh) || watchUnitIds(S.curCh).includes(picked[0]);
      const names = picked.map(id => {
        const c = S.chMap[id];
        return c ? chipName(c) : id;
      });
      toast((edit ? '영상을 수정했어요' : '달력에 넣었어요') + ' · ' + names.slice(0, 2).join(', ') + (names.length > 2 ? ` 외 ${names.length - 2}` : ''));
      if (!shown && picked[0]) switchChannel(picked[0]);
      else renderAll();
    }

    render();
  }

  /* ── 설정 · 내 최애 · 백업 ──────────────────────────── */
  function saveFav(){
    localStorage.setItem('bg_fav_ch', JSON.stringify(S.fav));
    scheduleSync();
    scheduleSubsSync();
  }
  function loadFav(){
    try {
      const raw = JSON.parse(localStorage.getItem('bg_fav_ch') || 'null');
      if (Array.isArray(raw)) {
        const ids = raw.filter(id => isPersonal(id) || isSubChannel(S.chMap[id]));
        if (ids.length) return ids;
      }
    } catch (e) {}
    if (!builtinEnabled()) return [];
    return presetDefaultFav().slice();
  }

  function shareUrl(){
    const base = location.origin + location.pathname;
    return `${base}?ch=${S.fav.join(',')}`;
  }

  /* ＋ 채널 추가 — 편집 시트를 열고 맨 아래 추가 입력칸으로 바로 포커스 */
  function openAddChannelSheet(){
    openChannelPicker();
    setTimeout(() => {
      const i = $('ccInput');
      if (i) { i.focus(); i.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    }, 220);
  }

  function renderEmptyHome(){
    epListEl.innerHTML =
      `<div class="home-empty">` +
        `<div class="he-emoji">🗂️</div>` +
        `<b>아직 채널이 없어요</b>` +
        `<p>좋아하는 유튜버의 핸들(@name)이나 채널 주소를 넣으면<br>처음 영상부터 전체 기간이 이 달력에 차곡차곡 쌓여요.<br>추가한 채널은 내 브라우저와 내 구글 드라이브에만 저장돼요.</p>` +
        `<button type="button" class="btn-primary" id="homeAdd" style="display:inline-flex;padding:10px 18px">＋ 채널 추가</button>` +
      `</div>`;
    const add = $('homeAdd');
    if (add) add.onclick = openAddChannelSheet;
  }

  /* ── 설정 · 채널 편집 · 라이버 선택 ─────────────────── */
  const COLOR_PRESETS = ['#64C8F0','#9B8CFF','#FF8FB1','#F59E0B','#10B981','#3B82F6','#EF4444','#A3A3A3'];

  function sheetHeadHtml(title, sub){
    return `<div class="sheet-head"><b style="font-size:15.5px">${esc(title)}</b>` +
      (sub ? `<span class="ss-headsub">${esc(sub)}</span>` : '') +
      `<button type="button" class="sheet-close" data-sheet-close="1" aria-label="닫기">✕</button></div>`;
  }
  function setSec(key, title, sub, body, open){
    return `<details class="set-sec" data-sec="${key}"${open ? ' open' : ''}>` +
      `<summary><span class="ss-t">${esc(title)}</span>` +
        (sub ? `<span class="ss-sub">${esc(sub)}</span>` : '') +
        `<span class="ss-ar">▾</span></summary>` +
      `<div class="ss-body">${body}</div></details>`;
  }

  function unitTagHtml(id){
    const c = S.chMap[id] || S.channels.find(x => x.id === id);
    if (!c) return '';
    const toks = [];
    const push = t => {
      const k = normKey(t);
      if (!k || toks.some(x => normKey(x) === k)) return;
      toks.push(t);
    };
    if (c.group) push(c.group);          // 내가 정한 유닛·그룹 뱃지가 먼저
    unitTokensOf(c).forEach(push);
    const seen = new Set();
    const out = [];
    toks.forEach(tok => {
      const sub = channelByToken(tok);
      if (sub && sub.id === id) return;   // 자기 자신은 뱃지로 두지 않는다
      const label = sub ? (isSubChannel(sub) ? unitLabel(sub) : shortName(sub)) : tok;
      const k = normKey(label);
      if (!k || seen.has(k)) return;
      seen.add(k);
      if (sub) {
        out.push(`<button type="button" class="unit-tag link" data-unit="${esc(sub.id)}" title="${esc(label)} 달력만 보기">${esc(label)}</button>`);
      } else {
        out.push(`<span class="unit-tag">${esc(label)}</span>`);
      }
    });
    return out.join('');
  }
  /* 편집 시트의 한 줄 — 니지보이스 '라이버 선택'처럼 납작한 목록
     ≡ (켜진 채널만) · 이름+뱃지 · ↻ (내가 추가한 채널만) · ✎ · ✓ */
  function setRowHtml(c, on, opt){
    opt = opt || {};
    const units = unitTagHtml(c.id);
    const ck = on
      ? `<button type="button" class="ch-ck on" data-off="${esc(c.id)}" aria-label="${esc(shortName(c))} 끄기" title="끄기">✓</button>`
      : `<button type="button" class="ch-ck" data-on="${esc(c.id)}" aria-label="${esc(shortName(c))} 켜기" title="켜기"></button>`;
    return `<div class="ch-row flat${on ? ' on' : ''}" data-row="${esc(c.id)}" data-onrow="${on ? '1' : '0'}">` +
      (on
        ? `<button type="button" class="ch-drag" data-drag="${esc(c.id)}" aria-label="순서 변경 · 꾹 눌러 위아래로">≡</button>`
        : `<span class="ch-drag gap" aria-hidden="true"></span>`) +
      `<div class="ch-pick" role="button" tabindex="0" data-fav="${esc(c.id)}" aria-pressed="${on ? 'true' : 'false'}">` +
        `<span class="ch-dot" style="background:${esc(c.color || '#64C8F0')}"></span>` +
        `<span class="ch-nm"><span class="ch-nm-t">${esc(shortName(c))}</span>${units}</span>` +
      `</div>` +
      (opt.custom ? `<button type="button" class="ch-act" data-cc-refresh="${esc(c.id)}" aria-label="${esc(shortName(c))} 최신 영상 새로고침" title="최신 영상 새로고침">↻</button>` : '') +
      `<button type="button" class="ch-act" data-ch-edit="${esc(c.id)}" aria-label="${esc(shortName(c))} 편집" title="편집">✎</button>` +
      ck +
    `</div>`;
  }
  /* 유닛·서브 채널 한 줄 (그 달력만 보기) */
  function subRowHtml(u){
    const cur = S.curCh === u.id;
    const man = S.manifest && S.manifest.channels && S.manifest.channels[u.id];
    const cc = u.custom ? customCache(u.channelId) : null;
    const cnt = (cc && cc.count) || (man && man.count) || 0;
    return `<div class="ch-row${cur ? ' on' : ''}" data-row="${esc(u.id)}" data-onrow="0">` +
      `<div class="ch-pick" role="button" tabindex="0" data-pick="${esc(u.id)}">` +
        `<span class="ch-dot" style="background:${esc(u.color || '#64C8F0')}"></span>` +
        `<span class="ch-nm"><span class="ch-nm-t">${esc(unitLabel(u))}</span>${cur ? '<em class="ch-unit-on" style="margin-left:6px;font-style:normal;font-size:11px;color:var(--accent)">보기 중</em>' : ''}</span>` +
        (cnt ? `<span class="ch-cnt">${cnt}개</span>` : '') +
      `</div>` +
      (u.custom ? `<button type="button" class="ch-act" data-cc-refresh="${esc(u.id)}" aria-label="${esc(unitLabel(u))} 최신 영상 새로고침" title="최신 영상 새로고침">↻</button>` : '') +
      `<button type="button" class="ch-act" data-ch-edit="${esc(u.id)}" aria-label="${esc(unitLabel(u))} 편집" title="편집">✎</button>` +
      `<button type="button" class="ch-ck" data-fav="${esc(u.id)}" aria-label="${esc(unitLabel(u))} 상단 고정"></button>` +
    `</div>`;
  }
  function bindChRows(root, after){
    root.querySelectorAll('[data-fav]').forEach(b => {
      b.onclick = () => { if (toggleFavChannel(b.dataset.fav) && after) after(); };
    });
    root.querySelectorAll('[data-on]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.on;
        if (!S.fav.includes(id)) {
          S.fav = S.fav.concat([id]);
          saveFav();
          renderChips();
          renderAll();
          const c = S.chMap[id];
          toast((c ? shortName(c) : id) + ' 켰어요');
        }
        if (after) after();
      };
    });
    root.querySelectorAll('[data-off]').forEach(b => {
      b.onclick = (e) => { e.stopPropagation(); if (toggleFavChannel(b.dataset.off) && after) after(); };
    });
    root.querySelectorAll('[data-pick]').forEach(b => {
      b.onclick = () => {
        const target = b.dataset.pick;
        const next = (S.curCh === target) ? 'all' : target;
        closeChannelPicker();
        switchChannel(next);
      };
    });
    root.querySelectorAll('[data-unit]').forEach(b => {
      b.onclick = (e) => { e.stopPropagation(); closeChannelPicker(); switchChannel(b.dataset.unit); };
    });
    root.querySelectorAll('[data-ch-edit]').forEach(b => { b.onclick = () => openChannelEdit(b.dataset.chEdit); });
    root.querySelectorAll('.ch-pick[role="button"]').forEach(el => {
      el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } };
    });
    enableRowSort(root, after);
  }

  /* ── 라이버 순서 끌어서 바꾸기 (≡ 손잡이 · 행을 꾹 눌러도 시작) ──
     드래그 중에는 시트 스크롤·밀어 닫기를 막고, 손을 떼면 S.fav 순서로 바로 저장한다. */
  let chSort = null;          // 진행 중인 드래그 상태
  let chSortEnd = null;       // 지금 화면의 종료 처리
  let chSortSuppress = 0;     // 드래그 직후의 클릭 무시

  function enableRowSort(root, after){
    const list = root.querySelector('.ch-list.sorted');
    if (!list) return;
    const onRows = () => Array.from(list.querySelectorAll(':scope > .ch-row[data-onrow="1"]'));
    let press = null;
    let pointerId = null;

    const begin = (row, y, e) => {
      const els = onRows();
      const from = els.indexOf(row);
      if (from < 0) return false;
      const rects = els.map(el => el.getBoundingClientRect());
      const step = els.length > 1 ? (rects[1].top - rects[0].top) : (rects[0].height + 5);
      chSort = {els, step, from, to: from, row, y0: y, moved: false};
      chSortEnd = finish;
      chSortSuppress = Number.MAX_SAFE_INTEGER;   // 드래그 중·직후의 click 차단
      row.classList.add('sorting');
      document.body.classList.add('ch-sorting');
      if (e && e.pointerId != null) { pointerId = e.pointerId; try { row.setPointerCapture(e.pointerId); } catch (err) {} }
      if (navigator.vibrate) { try { navigator.vibrate(8); } catch (err) {} }
      return true;
    };

    const moveTo = (y) => {
      if (!chSort) return;
      const dy = y - chSort.y0;
      if (!chSort.moved && Math.abs(dy) < 3) return;
      chSort.moved = true;
      chSort.row.style.transform = `translateY(${dy}px)`;
      let to = chSort.from + Math.round(dy / chSort.step);
      to = Math.max(0, Math.min(chSort.els.length - 1, to));
      chSort.to = to;
      chSort.els.forEach((el, i) => {
        if (i === chSort.from) return;
        let shift = 0;
        if (chSort.from < to && i > chSort.from && i <= to) shift = -chSort.step;
        else if (to < chSort.from && i >= to && i < chSort.from) shift = chSort.step;
        el.style.transition = 'transform 120ms ease';
        el.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };

    const finish = () => {
      if (!chSort) { cancelPress(); return; }
      const st = chSort;
      chSort = null;
      chSortEnd = null;
      if (pointerId != null) { try { st.row.releasePointerCapture(pointerId); } catch (err) {} pointerId = null; }
      document.body.classList.remove('ch-sorting');
      st.row.classList.remove('sorting');
      st.row.style.transform = '';
      st.els.forEach(el => {
        el.style.transition = 'transform 150ms ease';
        el.style.transform = '';
        setTimeout(() => { el.style.transition = ''; }, 200);
      });
      if (st.to !== st.from) {
        const id = st.row.dataset.row;
        const arr = S.fav.slice();
        const i = arr.indexOf(id);
        if (i >= 0) {
          arr.splice(i, 1);
          arr.splice(Math.min(st.to, arr.length), 0, id);
          S.fav = arr;
          saveFav();
          renderChips();
        }
      }
      cancelPress();
      chSortSuppress = Date.now() + 450;
      if (after) setTimeout(after, 0);
    };

    function cancelPress(){ if (press && press.timer) clearTimeout(press.timer); press = null; }

    list.addEventListener('pointerdown', e => {
      if (chSort) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const row = e.target.closest('.ch-row[data-onrow="1"]');
      if (!row || !list.contains(row)) return;
      const handle = !!e.target.closest('.ch-drag');
      cancelPress();
      press = {row, y: e.clientY, x: e.clientX, timer: 0};
      if (handle) {
        e.preventDefault();
        begin(row, e.clientY, e);
      } else {
        const ev = e;
        press.timer = setTimeout(() => { if (press && press.row === row) begin(row, ev.clientY, ev); }, 220);
      }
    });

    list.addEventListener('pointermove', e => {
      if (chSort) { moveTo(e.clientY); return; }
      if (!press) return;
      if (Math.abs(e.clientY - press.y) > 8 || Math.abs(e.clientX - press.x) > 8) cancelPress();
    });

    list.addEventListener('pointerup', finish);
    list.addEventListener('pointercancel', finish);

    // 드래그를 마친 직후의 click 이 라이버 선택으로 새지 않게
    list.addEventListener('click', e => {
      if (Date.now() < chSortSuppress) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  }

  /* 드래그 중 페이지 스크롤·시트 밀어 닫기 차단 (한 번만 등록) */
  function initSortGuards(){
    document.addEventListener('touchmove', e => {
      if (chSort && e.cancelable) e.preventDefault();
    }, {passive: false});
    document.addEventListener('pointerup', () => { if (chSortEnd) chSortEnd(); }, {passive: true});
    document.addEventListener('pointercancel', () => { if (chSortEnd) chSortEnd(); }, {passive: true});
  }

  function toggleFavChannel(id){
    const on = S.fav.includes(id);
    if (on) {
      if (S.fav.length <= 1) { toast('최애는 1명 이상 골라 주세요'); return false; }
      S.fav = S.fav.filter(x => x !== id);
    } else {
      S.fav = S.fav.concat([id]);
    }
    saveFav();
    renderChips();
    renderAll();
    return true;
  }
  function moveFav(id, dir){
    const i = S.fav.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= S.fav.length) return;
    const arr = S.fav.slice();
    arr.splice(i, 1);
    arr.splice(j, 0, id);
    S.fav = arr;
    saveFav();
    renderChips();
    renderAll();
    if (pickBack && pickBack.classList.contains('open')) renderChannelPicker();
    if (sheetBack.classList.contains('open')) openSettingsSheet();
  }

  /* ── 편집 시트 (⋯ 편집) — 채널 관리 전담 ─────────────────
     켜진 채널(≡ 순서 · ↻ · ✎ · ✓) · 꺼진 채널 · 유닛 채널 토글 · 맨 아래 추가 입력 */
  function renderChannelPicker(){
    if (!pickBody) return;
    const prevScroll = pickSheetEl ? pickSheetEl.scrollTop : 0;
    const personal = S.channels.filter(c => isPersonal(c.id) || c.custom);
    const mine = S.fav.map(id => S.chMap[id]).filter(Boolean);
    const rest = personal.filter(c => !S.fav.includes(c.id) && !isSubChannel(c));
    const units = relatedSubChannels(mine);
    const rowsHtml =
      (mine.length ? `<div class="ch-sub">켜진 채널 <em>${mine.length}개</em></div>` : '') +
      mine.map(c => setRowHtml(c, true, {custom: !!c.custom})).join('') +
      (rest.length ? `<div class="ch-sub">꺼진 채널 <em>${rest.length}개</em></div>` +
        rest.map(c => setRowHtml(c, false, {custom: !!c.custom})).join('') : '');
    pickBody.innerHTML = sheetHeadHtml('편집', `${mine.length}개 켜짐 · 꾹 눌러 순서 변경`) +
      `<p class="set-desc">켜 둔 채널만 달력에 떠요. <b>≡</b> 손잡이나 행을 꾹 눌러 위아래로 끌면 순서가 바뀌고, <b>✓</b>를 누르면 꺼져요. <b>✎</b>로 이름·색·같이 띄울 달력을 정해요.</p>` +
      `<div class="ch-list sorted flat">${rowsHtml || '<div class="cc-sub">아직 채널이 없어요. 아래에서 추가해요.</div>'}</div>` +
      (units.length ? `<div class="ch-sub">유닛 채널 <em>탭하면 그 유닛 달력</em></div><div class="ch-list">${units.map(subRowHtml).join('')}</div>` : '') +
      `<div class="ss-div"></div>` +
      `<div class="ch-sub">채널 추가 <em>사전에서 이름으로 찾기</em></div>` +
      `<div class="ed-grp-chips" id="ccKindTabs" style="margin-bottom:8px">` +
        `<button type="button" class="cchip on" data-add-kind="liver">라이버</button>` +
        `<button type="button" class="cchip" data-add-kind="unit">유닛</button>` +
      `</div>` +
      `<div class="share-row"><input id="ccDict" placeholder="라이버 · 유닛 이름 검색" autocomplete="off" autocapitalize="off" spellcheck="false"></div>` +
      `<div class="lg-lv-list cc-dict" id="ccDictList"></div>` +
      `<details class="cc-manual" id="ccManual"><summary>채널 주소·핸들로 직접 추가</summary>` +
        `<div class="share-row"><input id="ccInput" placeholder="@handle 또는 채널 주소" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" id="ccAdd">추가</button></div>` +
      `</details>` +
      `<div class="cc-msg" id="ccMsg"></div>` +
      `<div class="ss-div"></div>` +
      `<div class="ch-sub">영상 추가 <em>링크 하나만 달력에</em></div>` +
      `<div class="ed-grp-chips"><button type="button" class="cchip" id="cvOpen">＋ 영상 링크 추가</button></div>`;
    pickBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeChannelPicker; });
    bindChRows(pickBody, renderChannelPicker);
    bindChannelAdd(pickBody, renderChannelPicker);
    const cvOpen = pickBody.querySelector('#cvOpen');
    if (cvOpen) cvOpen.onclick = () => {
      closeChannelPicker();
      openVideoAddForm({target: S.curCh !== 'all' ? S.curCh : ''});
    };
    if (pickSheetEl) pickSheetEl.scrollTop = prevScroll;
  }
  /* ── 채널 추가 한 줄 — 편집 시트 맨 아래 (핸들·주소 → 전체 기간) ──
     root 의 #ccInput · #ccAdd · #ccMsg 를 쓰고, 끝나면 after(renderChannelPicker)로 시트를 새로 그린다. */
  function bindChannelAdd(root, after){
    const ccInput = root.querySelector('#ccInput');
    const ccMsg = root.querySelector('#ccMsg');
    if (!ccInput) return;
    const addBtn = root.querySelector('#ccAdd');
    let addAsUnit = false;
    root.querySelectorAll('[data-add-kind]').forEach(btn => {
      btn.onclick = () => {
        addAsUnit = (btn.dataset.addKind === 'unit');
        root.querySelectorAll('[data-add-kind]').forEach(x => x.classList.toggle('on', x === btn));
        ccInput.placeholder = addAsUnit ? '유닛 @handle 또는 채널 주소' : '라이버 @handle 또는 채널 주소';
        if (addBtn) addBtn.textContent = addAsUnit ? '유닛 추가' : '라이버 추가';
      };
    });
    const setCcMsg = (t, col) => { if (!ccMsg) return; ccMsg.textContent = t || ''; ccMsg.style.color = col || 'var(--ink3)'; };

    const addCustomChannel = async () => {
      const raw = (ccInput.value || '').trim();
      if (!raw) { setCcMsg('핸들(@name)이나 채널 주소를 넣어 주세요'); return; }
      if (addBtn) addBtn.disabled = true;
      setCcMsg('유튜브에서 채널을 찾는 중…');
      try {
        const got = await fetchAllCustom({handle: raw}, d => {
          if (d && d.channel) setCcMsg(`${d.channel.title} 전체 기간 불러오는 중…` + (d.collected ? ` ${d.collected}개` : ''));
          else if (d && d.collected) setCcMsg(`전체 기간 불러오는 중… ${d.collected}개`);
        });
        const chId = got.channel && got.channel.id;
        if (!chId) throw new Error('채널 정보를 받지 못했어요.');
        if (customChannels().some(c => c.channelId === chId)) {
          setCcMsg('이미 추가된 채널이에요.');
          if (addBtn) addBtn.disabled = false;
          return;
        }
        const dup = S.channels.find(c => c.ytChannelId && c.ytChannelId === chId);
        if (dup) {
          setCcMsg(`이미 아카이브에 있는 채널이에요 (${shortName(dup)}).`);
          if (addBtn) addBtn.disabled = false;
          return;
        }
        setCcMsg(`${got.channel.title} 대표 색 고르는 중…`);
        const official = officialColorFor(got.channel.title, got.channel.handle, raw, chId);
        const color = official || await pickChannelColor(got.channel && got.channel.thumbnail, chId);
        const rec = {
          id: 'yt_' + chId,
          channelId: chId,
          name: (got.channel.title || raw).slice(0, 40),
          ytName: (got.channel.title || '').slice(0, 80),
          handle: got.channel.handle || raw,
          avatar: got.channel.thumbnail || '',
          emoji: '⭐', color, unitLabel: addAsUnit ? '유닛' : '내 채널', custom: true,
          isUnit: addAsUnit,
          addedAt: new Date().toISOString()
        };
        saveCustomChannels(customChannels().concat([rec]));
        mergeCustomChannels();
        const { items, saved } = storeCustomChannel(rec, got);
        registerItems(items);
        if (!S.fav.includes(rec.id)) S.fav = S.fav.concat([rec.id]);
        saveFav();
        toast(`${rec.name} 추가 완료 · 전체 ${items.length}개` + (got.truncated ? ' (일부만)' : '') + (saved ? '' : ' · 저장 공간 부족'));
        closeChannelPicker();
        closeSheet();
        await switchChannel(rec.id);
      } catch (e) {
        setCcMsg((e && e.message) || '추가하지 못했어요.', 'var(--sun)');
        if (addBtn) addBtn.disabled = false;
      }
    };

    ccInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addCustomChannel(); } });
    if (addBtn) addBtn.onclick = addCustomChannel;

    /* ── 사전(라이버 269 · 유닛 25)에서 이름으로 찾아 탭 한 번에 추가 ────
       이름·별칭(히바리·멧차츠에·로후마오·쿠로노와) 어느 표기로도 걸린다. */
    const dictIn = root.querySelector('#ccDict');
    const dictList = root.querySelector('#ccDictList');
    let dictKind = 'liver';
    let dictBusy = false;
    /* 가나다 정순() ↓ / 역순(↑) — ㅎ 꾝 라이버를 바로 찾게 */
    const DICT_SORT_KEY = 'bg_dict_sort';
    let dictSortDesc = false;
    try { dictSortDesc = localStorage.getItem(DICT_SORT_KEY) === 'desc'; } catch (e) {}
    const KIND_LABEL_ADD = {liver: '라이버', unit: '유닛'};

    function dictStateOf(it){
      if (!it.yt) return {cls: 'none', text: '전용 채널 없음'};
      const mine = S.channels.find(c => c.ytChannelId === it.yt || c.channelId === it.yt);
      if (mine) return {cls: 'have', text: '이미 있음'};
      if (customChannels().some(c => c.channelId === it.yt)) return {cls: 'have', text: '이미 있음'};
      return {cls: '', text: '추가'};
    }
    function renderDictList(){
      if (!dictList) return;
      if (!LIVER_DICT.loaded) {
        dictList.innerHTML = '<div class="lg-lv-none">사전을 아직 불러오지 못했어요.<br>아래 <b>채널 주소·핸들</b>로 직접 추가해 주세요.</div>';
        return;
      }
      const q = dictIn ? dictIn.value : '';
      let kind = dictKind;
      /* 졸업생은 라이버 후보에서만 뺀다 — 이미 저장된 기록·가계부 표시는 그대로 */
      const keep = it => kind === 'unit' || !isRetiredLiver(it);
      let list = dictSearch(q, kind).filter(keep);
      /* 지금 탭에서 못 찾으면 반대쪽(라이버↔유닛)도 한 번 본다 — '멧차츠에'처럼 유닛 이름을 쳐도 나오게 */
      if (!list.length && q.trim()) {
        const other = kind === 'liver' ? 'unit' : 'liver';
        const alt = dictSearch(q, other).filter(it => other === 'unit' || !isRetiredLiver(it));
        if (alt.length) { kind = other; list = alt; }
      }
      if (!list.length) {
        dictList.innerHTML = q.trim()
          ? `<div class="lg-lv-none">'${esc(q)}' 로 찾은 라이버·유닛이 없어요.</div>`
          : `<div class="lg-lv-none">이름을 입력하면 현역 라이버 ${activeLiverCount()}명 · 유닛 ${LIVER_DICT.units.length}개에서 찾아 드려요.</div>`;
        return;
      }
      const isUnit = kind === 'unit';
      const rowHtml = it => {
        const st = dictStateOf(it);
        const subRaw = isUnit
          ? (it.ja || '')
          : [it.ja, it.units && it.units.length ? dictLabel(LIVER_DICT.unitByKey.get(it.units[0]), true) : ''].filter(Boolean).join(' · ');
        const label = dictLabel(it, isUnit);
        const sub = normName(subRaw) === normName(label) ? '' : subRaw;
        return `<button type="button" class="lg-lv cc-dict-row${st.cls === 'have' ? ' on' : ''}" data-dict-add="${esc(it.key)}" data-dict-kind="${isUnit ? 'unit' : 'liver'}"${st.cls === 'have' || st.cls === 'none' ? ' aria-disabled="true"' : ''}>
          <span class="lg-lv-av"><i style="background:${esc(normHex(it.color) || paletteColor(it.key))}"></i>${it.avatar ? `<img src="${esc(it.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span>
          <span class="lg-lv-nm"><b class="nm-k">${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>
          <span class="lg-lv-ck${st.cls ? ' ' + st.cls : ''}">${esc(st.text)}</span>
        </button>`;
      };
      /* 머리줄 — '가나다순'에는 정순 ↓ / 역순 ↑ 토글을 오른쪽에 붙인다 (v118) */
      const grpHtml = (label, n, sortable) => `<div class="cc-dict-grp">${esc(label)}${n ? ` <em>${n}</em>` : ''}` +
        (sortable
          ? `<button type="button" class="cc-dict-sort${dictSortDesc ? ' desc' : ''}" data-dict-sort="1" aria-pressed="${dictSortDesc}" aria-label="가나다 ${dictSortDesc ? '역순(ㅎ→ㄱ) — 정순으로' : '정순(ㄱ→ㅎ) — 역순으로'}" title="가나다 ${dictSortDesc ? '역순 ↑ — 누르면 정순' : '정순 ↓ — 누르면 역순'}">${dictSortDesc ? '↑' : '↓'}</button>`
          : '') +
        `</div>`;
      const byAlpha = (a, b) => String(dictLabel(a, isUnit)).localeCompare(String(dictLabel(b, isUnit)), 'ko');

      /* 검색: 이름이 딱 맞는 것 → 앞에서 시작 → 포함 순(dictSearch 점수) 뒤에 가나다 */
      if (q.trim()) {
        dictList.innerHTML = list.slice(0, 40).map(rowHtml).join('') +
          (list.length > 40 ? `<div class="cc-dict-more">'${esc(q.trim())}' 결과 ${list.length}개 중 40개 — 이름을 더 적어 주세요</div>` : '');
        return;
      }
      if (isUnit) {
        dictList.innerHTML = list.sort(byAlpha).map(rowHtml).join('');
        return;
      }

      /* 검색어가 없을 땐 ① 같은 유닛 동료(추천) ② 최근 추가한 라이버 ③ 나머지 가나다순 */
      const recKeys = ccRecommendedKeys();
      const seen = new Set();
      const pick = keys => keys.map(k => LIVER_DICT.liverByKey.get(k)).filter(it => it && !isRetiredLiver(it) && !seen.has(it.key))
        .filter(it => { seen.add(it.key); return true; });
      const rec = pick(recKeys);
      const recent = pick(ccRecentKeys());
      const rest = list.filter(it => !seen.has(it.key)).sort(byAlpha);
      if (dictSortDesc) rest.reverse();   /* ㅎ→ㄱ */
      const CAP = 120;
      const room = Math.max(0, CAP - rec.length - recent.length);
      const shown = rest.slice(0, room);
      dictList.innerHTML =
        (rec.length ? grpHtml('추천 · 같은 유닛', rec.length) + rec.map(rowHtml).join('') : '') +
        (recent.length ? grpHtml('최근 추가', recent.length) + recent.map(rowHtml).join('') : '') +
        grpHtml('가나다순', rest.length, true) + shown.map(rowHtml).join('') +
        (rest.length > shown.length ? `<div class="cc-dict-more">이름으로 검색하면 ${rest.length - shown.length}명 더 찾을 수 있어요</div>` : '');
    }
    function activeLiverCount(){
      if (!LIVER_DICT.loaded) return 0;
      return LIVER_DICT.livers.length - LIVER_DICT.retired.size;
    }
    /* 채널 추가 목록 맨 위 '최근' — 최근에 추가한 라이버 */
    const CC_RECENT_KEY = 'bg_add_recent';
    function ccRecentKeys(){
      try {
        const a = JSON.parse(localStorage.getItem(CC_RECENT_KEY) || '[]');
        return Array.isArray(a) ? a.filter(x => typeof x === 'string').slice(0, 6) : [];
      } catch (e) { return []; }
    }
    function ccPushRecent(key){
      if (!key) return;
      try {
        localStorage.setItem(CC_RECENT_KEY, JSON.stringify([key].concat(ccRecentKeys().filter(k => k !== key)).slice(0, 6)));
      } catch (e) {}
    }
    /* '추천' — 지금 켜 둔 채널과 같은 유닛의 현역 라이버 */
    function ccRecommendedKeys(){
      if (!LIVER_DICT.loaded) return [];
      const unitKeys = new Set();
      S.fav.map(id => S.chMap[id]).filter(Boolean).forEach(c => {
        const l = LIVER_DICT.liverByYt ? (LIVER_DICT.liverByYt.get(c.ytChannelId) || LIVER_DICT.liverByYt.get(c.channelId)) : null;
        if (l) (l.units || []).forEach(k => unitKeys.add(k));
        const u = dictUnitFor(c.ytName, c.name, c.unitLabel, c.ja);
        if (u) unitKeys.add(u.key);
      });
      if (!unitKeys.size) return [];
      return LIVER_DICT.livers
        .filter(l => !isRetiredLiver(l) && (l.units || []).some(k => unitKeys.has(k)))
        .sort((a, b) => String(dictLabel(a)).localeCompare(String(dictLabel(b)), 'ko'))
        .map(l => l.key);
    }

    async function addDictChannel(it, isUnit){
      if (!it || dictBusy) return;
      const label = dictLabel(it, isUnit);
      if (!it.yt) { setCcMsg(`${label}은(는) 전용 유튜브 채널이 없어요 — 멤버 채널에서 추가해 주세요.`, 'var(--sun)'); return; }
      const st = dictStateOf(it);
      if (st.cls === 'have') { setCcMsg(`이미 추가된 채널이에요 (${label}).`); return; }
      dictBusy = true;
      dictList && dictList.classList.add('busy');
      setCcMsg(`${label} 전체 기간 불러오는 중…`);
      try {
        const got = await fetchAllCustom({channelId: it.yt}, d => {
          if (d && d.collected) setCcMsg(`${label} 전체 기간 불러오는 중… ${d.collected}개`);
        });
        const chId = (got.channel && got.channel.id) || it.yt;
        if (customChannels().some(c => c.channelId === chId)) { setCcMsg('이미 추가된 채널이에요.'); return; }
        const dup = S.channels.find(c => c.ytChannelId === chId || c.channelId === chId);
        if (dup) { setCcMsg(`이미 아카이브에 있는 채널이에요 (${shortName(dup)}).`); return; }
        const rec = {
          id: 'yt_' + chId,
          channelId: chId,
          name: label.slice(0, 40),
          ytName: ((got.channel && got.channel.title) || it.ja || label).slice(0, 80),
          handle: (got.channel && got.channel.handle) || '',
          avatar: (got.channel && got.channel.thumbnail) || it.avatar || '',
          emoji: '⭐',
          color: normHex(it.color) || officialColorFor(it.ja, it.ko, it.en, label) || paletteColor(chId),
          unitLabel: isUnit ? '유닛' : '내 채널', custom: true,
          isUnit: !!isUnit,
          addedAt: new Date().toISOString()
        };
        saveCustomChannels(customChannels().concat([rec]));
        mergeCustomChannels();
        const { items, saved } = storeCustomChannel(rec, got);
        registerItems(items);
        if (!S.fav.includes(rec.id)) S.fav = S.fav.concat([rec.id]);
        saveFav();
        ccPushRecent(it.key);
        toast(`${rec.name} 추가 완료 · 전체 ${items.length}개` + (got.truncated ? ' (일부만)' : '') + (saved ? '' : ' · 저장 공간 부족'));
        closeChannelPicker();
        closeSheet();
        await switchChannel(rec.id);
      } catch (e) {
        setCcMsg((e && e.message) || '추가하지 못했어요.', 'var(--sun)');
      } finally {
        dictBusy = false;
        if (dictList) dictList.classList.remove('busy');
      }
    }

    root.querySelectorAll('[data-add-kind]').forEach(btn => {
      /* 이미 위에서 잡았으니 여기선 사전 검색 종류만 바꾼다 */
      const prev = btn.onclick;
      btn.onclick = () => {
        if (prev) prev();
        dictKind = btn.dataset.addKind === 'unit' ? 'unit' : 'liver';
        if (dictIn) dictIn.placeholder = dictKind === 'unit' ? '유닛 이름 검색 (예: 볼택션 · 로후마오)' : '라이버 이름 검색 (예: 마나 · 히바리)';
        renderDictList();
      };
    });
    if (dictIn) {
      dictIn.addEventListener('input', renderDictList);
      dictIn.addEventListener('focus', renderDictList);
      dictIn.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const first = dictSearch(dictIn.value, dictKind)[0];
        if (first) addDictChannel(first, dictKind === 'unit');
      });
    }
    if (dictList) {
      dictList.onclick = e => {
        const sortBtn = e.target.closest('[data-dict-sort]');
        if (sortBtn) {
          e.preventDefault();
          dictSortDesc = !dictSortDesc;
          try { localStorage.setItem(DICT_SORT_KEY, dictSortDesc ? 'desc' : 'asc'); } catch (_) {}
          renderDictList();
          return;
        }
        const b = e.target.closest('[data-dict-add]');
        if (!b) return;
        const isUnit = b.dataset.dictKind === 'unit';
        const row = (isUnit ? LIVER_DICT.unitByKey : LIVER_DICT.liverByKey).get(b.dataset.dictAdd);
        if (row) addDictChannel(row, isUnit);
      };
    }
    renderDictList();

    /* ↻ — 이 줄에서 바로 최신 영상만 확인 (시트는 열린 채로 목록만 새로) */
    root.querySelectorAll('[data-cc-refresh]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.ccRefresh;
        const c = customChannels().find(x => x.id === id);
        if (!c) return;
        const label = b.textContent;
        b.disabled = true;
        b.textContent = '…';
        let ok = false;
        try {
          const res = await refreshCustomChannel(c, false);
          S.loadedCh.add(c.id);
          renderAll();
          toast(`${c.name} 최신화 · 새 영상 ${res.added}개 (전체 ${res.total}개)`);
          ok = true;
        } catch (e) {
          setCcMsg((e && e.message) || '최신화하지 못했어요.', 'var(--sun)');
        } finally {
          b.disabled = false;
          b.textContent = label;
          if (ok && after) after();
        }
      };
    });
  }

  function openChannelPicker(){
    if (!pickBack) return;
    renderChannelPicker();
    pickBack.classList.add('open');
    if (pickSheetEl) { pickSheetEl.scrollTop = 0; pickSheetEl.style.transform = ''; }
  }
  function closeChannelPicker(){
    if (pickBack) pickBack.classList.remove('open');
    if (pickSheetEl) { pickSheetEl.style.transition = ''; pickSheetEl.style.transform = ''; }
    if (pickBack) pickBack.style.backgroundColor = '';
  }

  /* ── 채널 편집 시트 ────────────────────────────────── */
  let editOrigin = 'settings';
  function closeEditSheet(){
    if (editBack) editBack.classList.remove('open');
    if (editSheetEl) { editSheetEl.style.transform = ''; editSheetEl.style.transition = ''; }
    if (editBack) editBack.style.backgroundColor = '';
  }

  function openChannelEdit(id){
    const c = S.chMap[id] || S.channels.find(x => x.id === id);
    if (!c || !editBody) return;
    editOrigin = (pickBack && pickBack.classList.contains('open')) ? 'picker' : 'settings';
    const baseName = c._baseName || c.name || '';
    const picked = new Set(unitOf(id).filter(x => x !== id));
    const isCustomCh = !!c.custom;
    const grpSuggest = [];
    subChannels().forEach(u => {
      if (u.id === id) return;
      const l = unitLabel(u);
      if (l && !grpSuggest.some(g => normKey(g) === normKey(l))) grpSuggest.push(l);
    });
    const curColor = /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#64C8F0';
    const unitToggle = {t: '유닛 · 그룹 달력으로 보여주기', e: '켜면 유닛 달력에도 이 채널이 함께 떠요.'};
    editBody.innerHTML = sheetHeadHtml('채널 편집', '') +
      `<div class="ed-hero"><span class="ed-av${c.avatar ? ' has-img' : ''}" id="edAv" style="--c:${esc(curColor)}">${c.avatar ? `<i class="av-fb">${esc(avatarText(c))}</i><img src="${esc(c.avatar)}" alt="" referrerpolicy="no-referrer">` : esc(avatarText(c))}</span>` +
        `<div class="ed-hero-t"><b id="edNameShown">${esc(shortName(c))}</b>` +
        `<small>${esc(c.ytName || c.handle || baseName)}</small></div></div>` +
      `<label class="ed-label" for="edName">이름(별칭) <span>비우면 기본 이름</span></label>` +
      `<input class="ed-input" id="edName" maxlength="40" value="${esc(c.alias || baseName)}" placeholder="${esc(baseName)}" autocomplete="off">` +
      `<label class="ed-label" for="edColorHex">채널 색 <span>컬러코드를 직접 넣어도 돼요</span></label>` +
      `<div class="ed-colors"><input type="color" id="edColor" value="${esc(curColor.toLowerCase())}" aria-label="채널 색">` +
        COLOR_PRESETS.map(p => `<button type="button" class="ed-sw" data-sw="${p}" style="background:${p}" aria-label="${p}"></button>`).join('') +
      `</div>` +
      `<div class="ed-hex-row">` +
        `<input class="ed-input ed-hex" id="edColorHex" maxlength="7" value="${esc(curColor.toUpperCase())}" placeholder="#64C8F0" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="컬러코드 직접 입력">` +
        `<button type="button" class="ed-auto" id="edColorAuto">${officialColorFor(c.ja, c.name, c.ytName, c.handle, c.alias, c.id) ? '공식 색 적용' : '프사 색 자동'}</button>` +
      `</div>` +
      (!isSubChannel(c) || isCustomCh
        ? `<label class="ed-label" for="edGroup">유닛 · 그룹 <span>여러 개면 쉼표나 · 로 구분 · 비우면 표시 안 해요</span></label>` +
          `<input class="ed-input" id="edGroup" maxlength="50" value="${esc(c.group || c.unit || '')}" placeholder="예: Oriens, ROF-MAO, ChroNoiR" autocomplete="off">` +
          (grpSuggest.length
            ? `<div class="ed-grp-chips">${grpSuggest.slice(0, 14).map(g => {
                const curToks = String(c.group || c.unit || '').split(/\s*[·・|,]\s*/).map(normKey).filter(Boolean);
                const on = curToks.includes(normKey(g));
                return `<button type="button" class="cchip${on ? ' on' : ''}" data-grp="${esc(g)}">${esc(g)}</button>`;
              }).join('')}</div>`
            : '')
        : '') +
      (!isSubChannel(c)
        ? `<div class="ed-watch">` +
            `<label class="ed-switch"><span>유닛 달력에 이 라이버 포함</span><input type="checkbox" id="edInUnitCal"${inUnitCalOn(id) ? ' checked' : ''}><i aria-hidden="true"></i></label>` +
            `<label class="ed-switch"><span>개인 달력에 유닛 방송 포함</span><input type="checkbox" id="edScopeUnit"${unitScopeOn(id) ? ' checked' : ''}><i aria-hidden="true"></i></label>` +
          `</div>`
        : '') +
      `<div class="ed-actions"><button type="button" class="btn-primary" id="edSave">저장</button>` +
        `<button type="button" class="btn-sec" id="edCancel">취소</button></div>` +
      (isCustomCh
        ? `<div class="ed-manage">` +
            `<button type="button" class="ed-full" id="edFull">↻ 전체 다시 받기</button>` +
            `<button type="button" class="ed-del" id="edDel">채널 삭제</button>` +
          `</div>`
        : (S.fav.includes(id) ? `<button type="button" class="ed-del soft" id="edOff">이 채널 끄기 · 목록에서 빼기</button>` : '')) +
      `<button type="button" class="ed-reset" id="edReset">기본값으로 되돌리기</button>`;

    if (editBack) editBack.classList.add('open');
    if (editSheetEl) { editSheetEl.scrollTop = 0; editSheetEl.style.transform = ''; }

    const nameInp = $('edName'), colorInp = $('edColor'), hexInp = $('edColorHex'), autoBtn = $('edColorAuto'), unitCb = $('edUnit');
    const nameShown = $('edNameShown'), av = $('edAv');
    /* #edColor · .ed-sw · #edColorHex · #edAv 를 한 값으로 묶는다 */
    const syncColor = (val, keepHex) => {
      const h = normHex(val);
      if (!h) return '';
      if (colorInp) colorInp.value = h.toLowerCase();
      if (hexInp && !keepHex) hexInp.value = h;
      if (av) av.style.setProperty('--c', h);
      return h;
    };
    const setNameShown = () => {
      const v = (nameInp.value || '').trim();
      nameShown.textContent = v || shortName(Object.assign({}, c, {alias: ''}));
    };
    if (nameInp) nameInp.addEventListener('input', setNameShown);
    editBody.querySelectorAll('[data-sw]').forEach(sw => {
      sw.onclick = () => syncColor(sw.dataset.sw);
    });
    if (colorInp) colorInp.addEventListener('input', () => syncColor(colorInp.value, true));
    if (hexInp) {
      hexInp.addEventListener('input', () => syncColor(hexInp.value, true));
      hexInp.addEventListener('blur', () => {
        hexInp.value = normHex(hexInp.value) || (colorInp && normHex(colorInp.value)) || curColor.toUpperCase();
      });
      hexInp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); hexInp.blur(); } });
    }
    if (autoBtn) autoBtn.onclick = async () => {
      const official = officialColorFor(c.ja, c.name, c.ytName, c.handle, c.alias, c.id);
      if (official) {
        syncColor(official);
        toast('공식 이미지 컬러를 넣었어요');
        return;
      }
      const label = autoBtn.textContent;
      autoBtn.disabled = true;
      autoBtn.textContent = '뽑는 중…';
      try {
        syncColor(await pickChannelColor(c.avatar, c.id || baseName));
        toast(c.avatar ? '프사에서 대표 색을 뽑았어요' : '프리셋에서 골랐어요');
      } catch (e) {
        console.warn('auto color fail', e);
        toast('색을 뽑지 못했어요');
      } finally {
        autoBtn.disabled = false;
        autoBtn.textContent = label;
      }
    };
    const grpInp = $('edGroup');
    const syncGrpChips = () => {
      if (!grpInp) return;
      const curToks = grpInp.value.split(/\s*[·・|,]\s*/).map(normKey).filter(Boolean);
      editBody.querySelectorAll('[data-grp]').forEach(x => {
        x.classList.toggle('on', curToks.includes(normKey(x.dataset.grp)));
      });
    };
    if (grpInp) grpInp.addEventListener('input', syncGrpChips);
    editBody.querySelectorAll('[data-grp]').forEach(b => {
      b.onclick = () => {
        if (!grpInp) return;
        const rawToks = grpInp.value.split(/\s*[·・|,]\s*/).map(s => s.trim()).filter(Boolean);
        const key = normKey(b.dataset.grp);
        const idx = rawToks.findIndex(t => normKey(t) === key);
        if (idx >= 0) rawToks.splice(idx, 1);
        else rawToks.push(b.dataset.grp);
        grpInp.value = rawToks.join(' · ');
        syncGrpChips();
      };
    });
    const edFullBtn = $('edFull');
    if (edFullBtn) {
      edFullBtn.onclick = async () => {
        if (edFullBtn.disabled) return;
        const label = edFullBtn.textContent;
        edFullBtn.disabled = true;
        edFullBtn.textContent = '전체 기간 다시 받는 중…';
        try {
          const res = await refreshCustomChannel(c, true, d => {
            if (d && d.collected) edFullBtn.textContent = `다시 받는 중… ${d.collected}개`;
          });
          S.loadedCh.add(c.id);
          closeEditSheet();
          if (editOrigin === 'picker') renderChannelPicker();
          else if (sheetBack.classList.contains('open')) openSettingsSheet();
          renderAll();
          toast(`${c.name} 전체 ${res.total}개 다시 받았어요`);
        } catch (e) {
          edFullBtn.disabled = false;
          edFullBtn.textContent = label;
          toast((e && e.message) || '다시 받지 못했어요');
        }
      };
    }
    const edDelBtn = $('edDel');
    if (edDelBtn) {
      let once = false;
      edDelBtn.onclick = () => {
        if (!once) {
          once = true;
          edDelBtn.textContent = '정말 삭제할까요?';
          edDelBtn.classList.add('confirm');
          return;
        }
        if (!deleteCustomChannel(id)) return;
        closeEditSheet();
        if (editOrigin === 'picker') renderChannelPicker();
        else if (sheetBack.classList.contains('open')) openSettingsSheet();
        renderChips();
        renderAll();
        toast(`${c.name} 채널을 삭제했어요`);
      };
    }
    const edOffBtn = $('edOff');
    if (edOffBtn) edOffBtn.onclick = () => {
      if (!toggleFavChannel(id)) return;
      closeEditSheet();
      if (editOrigin === 'picker') renderChannelPicker();
      else if (sheetBack.classList.contains('open')) openSettingsSheet();
      toast('채널을 꼈어요 · 설정에서 다시 켤 수 있어요');
    };
    editBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeEditSheet; });
    if ($('edCancel')) $('edCancel').onclick = closeEditSheet;
    if ($('edSave')) $('edSave').onclick = () => {
      const rawAlias = (nameInp && nameInp.value.trim()) || '';
      const patch = {
        alias: (rawAlias === baseName) ? '' : rawAlias,
        color: normHex(hexInp && hexInp.value) || normHex(colorInp && colorInp.value) || curColor,
        members: []
      };
      // '유닛 · 그룹 달력으로 보여주기'는 내 채널에서만 — 기본 채널은 켜져 있으면 '전체'에도 늘 함께 뜬다
      if (unitCb) patch.isUnit = !!unitCb.checked;
      if (grpInp) patch.group = grpInp.value;
      const inUnitCb = $('edInUnitCal'), scopeCb = $('edScopeUnit');
      if (inUnitCb) patch.inUnitCal = !!inUnitCb.checked;
      if (scopeCb) patch.unitScope = !!scopeCb.checked;
      saveChannelOverride(id, patch);
      closeEditSheet();
      if (editOrigin === 'picker') renderChannelPicker();
      else if (sheetBack.classList.contains('open')) openSettingsSheet();
      renderChips();
      renderAll();
      toast('채널 정보를 저장했어요');
    };
    if ($('edReset')) $('edReset').onclick = () => {
      resetChannelOverride(id);
      closeEditSheet();
      if (editOrigin === 'picker') renderChannelPicker();
      else if (sheetBack.classList.contains('open')) openSettingsSheet();
      renderChips();
      renderAll();
      toast('기본값으로 되돌렸어요');
    };
  }

  /* ── 설정 시트 ─────────────────────────────────────── */
  /* ── 설정 ───────────────────────────────────────────────
     예전에는 시트로 떴지만 이제 하단 '설정' 탭의 화면이다.
     openSettingsSheet()는 예전 호출부 호환용으로 탭 전환에 연결한다. */
  function settingsSectionsHtml(prevOpen){
    const p = prevOpen || {};
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|bg_)/.test(k)) keys.push(k);
    }
    const watchedCnt = keys.filter(k => k.startsWith('watched_')).length;
    const total = S.manifest ? S.manifest.total : allItems().length;
    const up = (S.manifest && S.manifest.updated) || '';

    const presetBody =
      `<p class="set-desc">니지산지 8명 기본 채널 목록이에요. 숨겨도 켜 둔 채널·시청 기록은 이 기기에 그대로 남아요. 채널을 켜고 끌 때는 라이버 줄 <b>⋯</b>을 눌러요.</p>` +
      (builtinEnabled()
        ? `<button type="button" class="btn-sec set-hide" id="presetOff">기본 채널 화면에서 숨기기</button>`
        : `<button type="button" class="btn-sec" id="presetOn" style="width:100%">기본 채널 다시 보이기</button>`);

    const driveBody =
      `<p class="set-desc">내 구글 계정에 채널 목록·별칭·색·순서·시청 체크·한줄 후기·보관함 링크·설정을 자동 저장해요. 다른 기기에서 같은 계정으로 연결하면 그대로 복원되고, <b>이 기기에 있는 기록은 지우지 않고 합칩니다</b>. (영상 목록은 용량이 커서 저장하지 않고 다시 받아요)</p>` +
      (driveConnected()
        ? `<div class="drive-state"><b>● 연결됨</b><small>${syncState.lastSaved ? esc(fmtUpdated(new Date(syncState.lastSaved).toISOString())) + ' 저장' : '곧 첫 저장'}</small></div>` +
          `<div class="cc-ask" style="margin-top:8px"><button type="button" class="cc-btn yes" id="driveNow">지금 동기화</button><button type="button" class="cc-btn no" id="driveOff">연결 해제</button></div>`
        : `<button type="button" class="btn-primary" id="driveOn" style="display:block;width:100%;text-align:center">구글 계정으로 연결</button>`) +
      `<div class="cc-msg" id="driveMsg">${esc(syncState.err || syncState.note || '')}</div>`;

    const backupBody =
      `<p class="set-desc">지금 내 최애 조합으로 열리는 링크예요.</p>` +
      `<div class="share-row"><input id="shareUrl" readonly value="${esc(shareUrl())}"><button type="button" id="shareCopy">링크 복사</button></div>` +
      `<button type="button" class="btn-sec" id="shareNative" style="display:none">공유하기</button>` +
      `<div class="ss-div"></div>` +
      `<p class="set-desc">체크·찜·★·한줄 후기·별칭·순서·태그·보관함 링크·직접 추가한 일정을 파일로 내보내거나 다시 불러와요. 기존 미니앱에서 내보낸 archive-backup 파일도 복원돼요.</p>` +
      `<a class="btn-primary" id="exportBtn" style="display:block;text-align:center" download="archive-backup-${TODAY}.json">JSON 파일로 백업 내보내기</a>` +
      `<label class="btn-sec" for="importFile">백업 파일에서 복원하기</label>` +
      `<input type="file" id="importFile" accept="application/json,.json" style="display:none">` +
      `<div id="backupMsg" style="font-size:12px;color:var(--done);text-align:center;margin-top:8px"></div>`;

    const dataBody =
      `<div class="meta-list">` +
        `<div><span>마지막 갱신</span><b>${esc(fmtUpdated(up) || '-')}</b></div>` +
        `<div><span>전체 방송</span><b>${total}건</b></div>` +
        `<div><span>내가 본 방송</span><b>${watchedCnt}건</b></div>` +
        `<div><span>볼 예정 방송</span><b>${todoIds().length}건</b></div>` +
        `<div><span>보관함 링크</span><b>${clipItems.length}개</b></div>` +
        `<div><span>내가 고친 태그</span><b>${userTagCount()}건</b></div>` +
        `<div><span>켜 둔 채널</span><b>${S.fav.length}개</b></div>` +
      `</div>` +
      `<button type="button" class="btn-sec" id="dataRefresh" style="width:100%;margin-top:10px">지금 새로고침 <small style="font-weight:600;color:var(--ink3)">· 내 라이버 최근 방송까지</small></button>`;

    return setSec('drive', '구글 드라이브 동기화', driveConnected() ? '연결됨' : '기기 바뀜 대비', driveBody, !!p.drive) +
      setSec('backup', '공유 · 백업', '', backupBody, !!p.backup) +
      setSec('preset', '기본 채널', builtinEnabled() ? '켜짐' : '숨김', presetBody, !!p.preset) +
      setSec('data', '데이터', '', dataBody, !!p.data);
  }

  function renderSettingsPage(){
    const el = $('settingsPage');
    if (!el) return;
    const prevOpen = {};
    el.querySelectorAll('details.set-sec').forEach(d => { prevOpen[d.dataset.sec] = d.open; });
    el.innerHTML =
      `<div class="page-head"><h2>설정</h2><span class="ph-sub">아카이브 ${esc(APP_VERSION)}</span></div>` +
      settingsSectionsHtml(prevOpen);
    bindSettingsPage();
  }

  /* 예전 호출부 호환 — 설정은 이제 하단 탭 화면이다 */
  function openSettingsSheet(){ setTab('settings'); }

  function bindSettingsPage(){
    const root = $('settingsPage');
    if (!root) return;

    /* ── 내보내기 파일 만들기 ── */
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|seg_|bg_)/.test(k)) keys.push(k);
    }
    const payload = {};
    keys.forEach(k => { const v = backupValueOf(k, localStorage.getItem(k)); if (v !== null) payload[k] = v; });
    const exportBtn = $('exportBtn');
    if (exportBtn) {
      const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
      exportBtn.href = URL.createObjectURL(blob);
    }

    /* ── 기본 채널 프리셋 ── */
    if ($('presetOff')) $('presetOff').onclick = () => { disableBuiltin(); renderChips(); renderAll(); renderSettingsPage(); toast('기본 채널을 화면에서 숨겼어요 (기록은 그대로)'); };
    if ($('presetOn')) $('presetOn').onclick = () => { enableBuiltin(true); toast('기본 채널을 다시 불러왔어요'); setTimeout(() => location.reload(), 350); };

    /* ── 구글 드라이브 동기화 ── */
    const driveMsg = $('driveMsg');
    const setDriveMsg = (t, col) => { if (!driveMsg) return; driveMsg.textContent = t || ''; driveMsg.style.color = col || 'var(--ink3)'; };
    if ($('driveOn')) $('driveOn').onclick = async () => {
      const btn = $('driveOn');
      if (btn) btn.disabled = true;
      setDriveMsg('구글 계정 연결 중…');
      try {
        await requestToken(true);
        setDriveMsg('드라이브와 합치는 중…');
        await drivePullThenPush();
        mergeCustomChannels();
        S.fav = loadFav();
        if (!S.fav.length && customChannels().length) { S.fav = customChannels().map(c => c.id); saveFav(); }
        if (S.curCh !== 'all' && !S.chMap[S.curCh]) S.curCh = S.fav[0] || 'all';
        refreshStaleCustom();
        renderChips(); renderAll(); renderSettingsPage();
        toast('구글 드라이브와 연결했어요');
      } catch (e) {
        setDriveMsg((e && e.message) || '연결하지 못했어요.', 'var(--sun)');
        if (btn) btn.disabled = false;
      }
    };
    if ($('driveNow')) $('driveNow').onclick = async () => {
      const btn = $('driveNow');
      if (btn) btn.disabled = true;
      setDriveMsg('동기화 중…');
      try {
        await drivePullThenPush(true);
        mergeCustomChannels();
        S.fav = loadFav();
        if (!S.fav.length && customChannels().length) { S.fav = customChannels().map(c => c.id); saveFav(); }
        if (S.curCh !== 'all' && !S.chMap[S.curCh]) S.curCh = S.fav[0] || 'all';
        refreshStaleCustom();
        renderChips(); renderAll(); renderSettingsPage();
        toast('드라이브와 동기화했어요');
      } catch (e) {
        setDriveMsg((e && e.message) || '동기화 실패', 'var(--sun)');
        if (btn) btn.disabled = false;
      }
    };
    if ($('driveOff')) $('driveOff').onclick = () => {
      syncState.token = ''; syncState.exp = 0; syncState.fileId = '';
      try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(DRIVE_ON_KEY); } catch (e) {}
      toast('드라이브 연결을 끊었어요');
      setTimeout(() => location.reload(), 300);
    };

    if ($('shareCopy')) $('shareCopy').onclick = async () => {
      const ok = await copyText(shareUrl());
      toast(ok ? '링크 복사됨!' : '복사에 실패했어요.');
    };
    if (navigator.share) {
      const nb = $('shareNative');
      if (nb) {
        nb.style.display = '';
        nb.onclick = () => {
          navigator.share({
            title: '아카이브',
            text: '내 최애 방송 아카이브',
            url: shareUrl()
          }).catch(() => {});
        };
      }
    }

    if ($('dataRefresh')) $('dataRefresh').onclick = async () => {
      const b = $('dataRefresh');
      if (b) b.disabled = true;
      await softRefresh();
      renderSettingsPage();
    };

    const imp = $('importFile');
    if (imp) imp.onchange = () => {
      if (!imp.files || !imp.files[0]) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const obj = JSON.parse(r.result);
          let cnt = 0;
          Object.keys(obj).forEach(k => {
            if (/^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|seg_|bg_)/.test(k)) {
              /* 가계부 기록은 통짜로 덮지 않고 아래에서 id 로 합친다 */
              if (k === LEDGER_KEY || k === LEDGER_META_KEY) return;
              /* 직접 추가한 영상은 통짜로 덮지 않고 id 로 합친다(이 기기에만 있는 기록 보존) */
              if (k === CUSTOM_VID_KEY) {
                try { if (mergeCustomVideos(JSON.parse(obj[k]))) cnt++; } catch (e) {}
                return;
              }
              /* 스크랩 사진은 저장소(IndexedDB)로 옴기고 글자만 남긴다 — 백업이 커도 꽉 차지 않게 */
              if (k.indexOf('custom_ev_') === 0) { if (storeCustomKey(k, obj[k])) cnt++; return; }
              localStorage.setItem(k, obj[k]);
              cnt++;
            }
          });
          if (obj && obj.customVideos) { if (mergeCustomVideos(obj.customVideos)) cnt++; }
          // 드라이브 백업 파일(archive-backup.json)의 summaries 도 받아 준다
          if (obj && obj.summaries && typeof obj.summaries === 'object') {
            Object.keys(obj.summaries).forEach(id => {
              const rec = normSummaryRec(obj.summaries[id]);
              if (!rec) return;
              try { localStorage.setItem(SUM_PREFIX + id, JSON.stringify(rec)); cnt++; } catch (e) {}
            });
          }
          // 같은 백업 파일의 tags 맵({영상id: [태그…]})도 받아 준다
          if (obj && obj.tags && typeof obj.tags === 'object' && !Array.isArray(obj.tags)) {
            const mine = loadTags(true);
            Object.keys(obj.tags).forEach(id => {
              if (!Array.isArray(obj.tags[id])) return;
              if (mine[id] !== undefined) return;   // 이 기기의 태그가 우선
              mine[id] = normTagList(obj.tags[id]);
              cnt++;
            });
            saveTagMap(true);
          }
          // 보관함 링크(clips)도 백업 파일에서 합친다
          if (obj && obj.clips) { if (mergeClipsPayload(obj.clips)) cnt++; }
          // 가계부 — 새 형식(ledger·ledgerMeta)도, 예전 형식(bg_ledger 문자열)도 id 로 병합한다
          if (obj && (obj.ledger || obj.ledgerMeta)) {
            if (mergeLedgerRemote(obj)) cnt++;
          } else {
            let led = null, lmeta = null;
            try { led = JSON.parse(obj[LEDGER_KEY] || 'null'); } catch (e) { led = null; }
            try { lmeta = JSON.parse(obj[LEDGER_META_KEY] || 'null'); } catch (e) { lmeta = null; }
            if (led || lmeta) { if (mergeLedgerRemote({ledger: led || [], ledgerMeta: lmeta || {}})) cnt++; }
          }
          const msg = $('backupMsg');
          if (msg) {
            msg.style.color = 'var(--done)';
            msg.textContent = `${cnt}개 기록을 복원했어요!`;
          }
          loadChannelOverrides();
          loadSummaries();
          loadTags(true);
          loadClips();
          mergeCustomChannels();
          applyChannelOverrides();
          try {
            const fav = JSON.parse(localStorage.getItem('bg_fav_ch') || 'null');
            if (Array.isArray(fav) && fav.length) S.fav = fav;
          } catch (e) {}
          scheduleSubsSync();
          renderChips();
          renderAll();
        } catch (e) {
          const msg = $('backupMsg');
          if (msg) {
            msg.style.color = 'var(--sun)';
            msg.textContent = '올바른 백업 파일이 아니에요.';
          }
        }
      };
      r.readAsText(imp.files[0]);
    };

    root.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });
  }

  function closeSheet(){
    tagEditOpenId = '';
    detailOpenId = '';
    sheetMode = '';
    if (segState.player && segState.itemId) {
      segState.open = false;      /* Setlist 재생 중이면 창을 닫아도 하단 미니 플레이어로 계속 재생 */
    } else {
      segReset();
    }
    sheetBack.classList.remove('open');
    if (sheetEl) { sheetEl.style.transition = ''; sheetEl.style.transform = ''; sheetBack.style.backgroundColor = ''; }
    syncSegDockPos();
    if (S.tab === 'inbox') renderInbox();
  }

  /* ── 연·월 휠 피커 ─────────────────────────────────────── */
  const YM_ITEM_H = 44;
  const ymBack = $('ymBack'), ymBody = $('ymBody'), ymSheetEl = $('ymSheet');
  let ymPick = null;   // {year, month}

  function availableYears(ym){
    const base = String(ym || S.curMonth || TODAY.slice(0, 7));
    const cy = Number(base.slice(0, 4)) || new Date().getFullYear();
    let min = 0;
    S.items.forEach(it => {
      const y = Number(String(it.date || '').slice(0, 4));
      if (y && (!min || y < min)) min = y;
    });
    /* 가계부 기록이 있는 해도 휠에서 바로 고를 수 있게 (방송 데이터보다 과거일 수 있다) */
    if (typeof ledgerEntries !== 'undefined' && ledgerEntries) ledgerEntries.forEach(e => {
      const y = Number(String(e.date || '').slice(0, 4));
      if (y && (!min || y < min)) min = y;
    });
    // 데이터가 있는 해부터, 그것보다 과거까지 훑을 수 있게 8년 치는 항상 열어 둔다
    min = Math.min(min || cy, cy - 8);
    const max = Math.max(new Date().getFullYear(), cy);
    const out = [];
    for (let y = Math.min(min, cy); y <= max; y++) out.push(y);
    return out;
  }

  function ymDrumHtml(id, items, sel){
    return `<div class="ym-drum" id="${id}" role="listbox">` +
      `<div class="ym-pad"></div>` +
      items.map(it => `<button type="button" class="ym-item${it.v === sel ? ' on' : ''}" role="option" aria-selected="${it.v === sel ? 'true' : 'false'}" data-v="${it.v}">${esc(it.label)}</button>`).join('') +
      `<div class="ym-pad"></div></div>`;
  }

  function openYmWheel(opt){
    if (!ymBack || !ymBody) return;
    const o = opt || {};
    const base = String(o.ym || S.curMonth || TODAY.slice(0, 7));
    const years = availableYears(base);
    const curY = Number(base.slice(0, 4)) || new Date().getFullYear();
    const curM = Number(base.slice(5, 7)) || (new Date().getMonth() + 1);
    ymPick = {year: years.includes(curY) ? curY : years[years.length - 1], month: curM};
    const months = Array.from({length: 12}, (_, i) => ({v: i + 1, label: `${i + 1}월`}));
    ymBody.innerHTML = sheetHeadHtml(o.title || '연 · 월 선택', '') +
      `<div class="ym-wrap"><div class="ym-bar"></div>` +
        ymDrumHtml('ymYears', years.map(y => ({v: y, label: `${y}`})), ymPick.year) +
        ymDrumHtml('ymMonths', months, ymPick.month) +
      `</div>` +
      `<div class="ed-actions"><button type="button" class="btn-primary" id="ymGo">이동</button>` +
        `<button type="button" class="btn-sec" id="ymCancel">취소</button></div>`;
    ymBack.classList.add('open');
    if (ymSheetEl) ymSheetEl.scrollTop = 0;

    const yDrum = $('ymYears'), mDrum = $('ymMonths');
    const bindDrum = (drum, key) => {
      if (!drum) return;
      const items = Array.from(drum.querySelectorAll('.ym-item'));
      let timer = 0;
      const sync = () => {
        const idx = Math.max(0, Math.min(items.length - 1, Math.round(drum.scrollTop / YM_ITEM_H)));
        ymPick[key] = Number(items[idx].dataset.v);
        items.forEach((b, i) => { b.classList.toggle('on', i === idx); b.setAttribute('aria-selected', i === idx ? 'true' : 'false'); });
      };
      drum.addEventListener('scroll', () => {
        clearTimeout(timer);
        timer = setTimeout(sync, 70);
      }, {passive: true});
      items.forEach((b, i) => { b.onclick = () => drum.scrollTo({top: i * YM_ITEM_H, behavior: 'smooth'}); });
      requestAnimationFrame(() => {
        const idx = Math.max(0, items.findIndex(b => Number(b.dataset.v) === ymPick[key]));
        drum.scrollTop = idx * YM_ITEM_H;
      });
    };
    bindDrum(yDrum, 'year');
    bindDrum(mDrum, 'month');

    ymBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeYearMonthPicker; });
    if ($('ymCancel')) $('ymCancel').onclick = closeYearMonthPicker;
    if ($('ymGo')) $('ymGo').onclick = () => {
      const picked = `${ymPick.year}-${pad2(ymPick.month)}`;
      closeYearMonthPicker();
      if (o.onGo) { o.onGo(picked); return; }
      S.curMonth = picked;
      sessionStorage.setItem('bg_month', S.curMonth);
      renderAll();
      window.scrollTo({top: 0, behavior: 'smooth'});
    };
  }

  /* 방송 달력 — 지금 보고 있는 연·월로 */
  function openYearMonthPicker(){
    openYmWheel({ym: S.curMonth, title: '연 · 월 선택'});
  }

  /* 가계부 달력 — 고른 연·월의 월 보기로 바로 점프 (연 보기에서 열면 월 보기로 돌아온다) */
  function openLgYmPicker(){
    if (!LC) return;
    openYmWheel({
      ym: S.ledger.calMonth,
      title: S.ledger.lgZoom === 'year' ? `${String(S.ledger.calMonth).slice(0, 4)}년` : '연 · 월 선택',
      onGo: picked => {
        S.ledger.calMonth = picked;
        S.ledger.day = '';
        S.ledger.lgZoom = 'month';
        saveLedgerView();
        clearLgSlide();
        if (S.ledger.view === 'calendar' && $('lgCalInner')) renderLedgerCal();
        else renderLedgerPage();
        window.scrollTo({top: 0, behavior: 'smooth'});
      }
    });
  }

  function closeYearMonthPicker(){
    if (ymBack) ymBack.classList.remove('open');
    if (ymSheetEl) { ymSheetEl.style.transform = ''; ymSheetEl.style.transition = ''; }
    if (ymBack) ymBack.style.backgroundColor = '';
  }

  /* ── 월 이동 / 모드 ────────────────────────────────── */
  function shiftMonth(delta){
    const [y, m] = S.curMonth.split('-').map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    S.curMonth = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`;
    sessionStorage.setItem('bg_month', S.curMonth);
    renderAll();
  }

  /* ── 상단 라이버 바 실측 높이 → --hdr-h (v118) ──
     연월 바(.month-row)가 sticky 로 붙을 때 라이버 바 바로 아래에 놓이게.
     iPhone 안전영역·칩 줄 높이가 달라져도 매번 젠다. */
  function syncHeaderVar(){
    const hdr = document.querySelector('header.top');
    if (!hdr) return;
    const h = Math.round(hdr.getBoundingClientRect().height);
    if (h > 0) document.documentElement.style.setProperty('--hdr-h', h + 'px');
    const mrow = document.querySelector('.month-row');
    if (mrow) {
      const mh = Math.round(mrow.getBoundingClientRect().height);
      if (mh > 0) document.documentElement.style.setProperty('--mrow-h', mh + 'px');
    }
  }
  /* v120 — 상단 라이버 바 높이는 글꼴·프사 로딩, 가로 회전, 안전영역에 따라 바뀐다.
     한 번 재고 끝내면 연월 바가 헤더 밑에 깔려 sticky 가 안 되는 것처럼 보이므로
     헤더 크기가 바뀔 때마다 다시 잰다. (ResizeObserver 없는 옛 브라우저는 resize 로만) */
  function watchHeaderSize(){
    const hdr = document.querySelector('header.top');
    if (hdr && typeof ResizeObserver === 'function') {
      try { new ResizeObserver(() => syncHeaderVar()).observe(hdr); } catch (e) {}
    }
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(() => syncHeaderVar()).catch(() => {});
    }
  }

  /* ── 우측 하단 플로팅 ＋ (v118 → v126) ────────────────
     방송(月)·스크랩(月)에서만 같은 크기·위치·그림자로 띄운다.
     보관함은 상시 URL 입력창으로 대체해 ＋를 숨긴다.
     시리즈·설정·年 보기에서는 숨긴다. */
  function syncPageFab(tab, hasCh){
    const fab = $('pageFab');
    const on = !!hasCh && (tab === 'cal' || tab === 'scrap') && S.zoom === 'month';
    if (fab) {
      fab.hidden = !on;
      const label = tab === 'scrap' ? '새 스크랩' : '영상 추가';
      fab.setAttribute('aria-label', label);
      fab.title = label;
    }
    /* 본문 마지막 줄이 ＋ 밑으로 들어가지 않게 아래 여백을 더 준다 */
    document.body.classList.toggle('fab-on', on || tab === 'ledger');
  }

  /* ── 달력 아래 범례의 '오늘' 자리 (v125) ──────────────────
     이번 달(month)은 범례의 조용한 `● 오늘`, 다른 달로 넘어가면 같은 자리가 `↺ 오늘` 돌아가기 버튼.
     연월 바 안의 별도 슬롯은 없앴다 — 범례의 `● 오늘`과 두 번 겹쳐 보이던 문제 때문. */
  function syncMonthToday(tab){
    const legend = $('calTodayLegend');
    if (!legend) return;
    const on = tab === 'cal' || tab === 'scrap';
    legend.hidden = !on;
    if (!on) { legend.innerHTML = ''; return; }
    const yearView = S.zoom === 'year';
    const atNow = yearView
      ? S.curMonth.slice(0, 4) === TODAY.slice(0, 4)
      : S.curMonth === TODAY.slice(0, 7);
    legend.innerHTML = atNow
      ? `<span class="lg-today-now" aria-hidden="true"><i></i>오늘</span>`
      : `<button type="button" class="lg-today on" id="monthTodayBtn" aria-label="오늘로 돌아오기" title="오늘로 돌아오기"><span class="lg-today-ico" aria-hidden="true">↺</span>오늘</button>`;
    const b = $('monthTodayBtn');
    if (b) b.onclick = gotoTodayInCalendar;
  }
  /* 보고 있던 배증(月·年)은 그대로 두고 오늘이 속한 달·해로 돌아가 오늘을 고른다 */
  function gotoTodayInCalendar(){
    S.curMonth = TODAY.slice(0, 7);
    sessionStorage.setItem('bg_month', S.curMonth);
    S.selectedDay = TODAY;
    sessionStorage.setItem('bg_day', TODAY);
    renderAll();
    window.scrollTo({top: 0, behavior: 'smooth'});
  }

  /* 켜 둔 필터를 한 줄 칩으로 — × 로 바로 해제 (필터 드로어가 열려 있을 땐 숨김) */
  function renderActiveFilters(){
    const el = $('activeFilters');
    if (!el) return;
    const chips = [];
    if (S.curFilter === 'unwatched') chips.push(['未', 'watch']);
    else if (S.curFilter === 'watched') chips.push(['完', 'watch']);
    if (S.fTodo) chips.push(['보관함', 'todo']);
    if (S.fStar) chips.push(['★', 'star']);
    if (S.doneOnly) chips.push(['요약만', 'done']);
    if (!S.showShorts) chips.push(['쇼츠·클립 숨김', 'shorts']);
    if (S.curCat !== 'all') chips.push([CAT_LABEL[S.curCat] || S.curCat, 'cat']);
    if (S.curHash) chips.push([S.curHash, 'hash']);
    if (S.query.trim()) chips.push([`“${S.query.trim().slice(0, 12)}”`, 'query']);
    const drawerOpen = !!$('filterDrawer') && $('filterDrawer').classList.contains('open');
    if (!chips.length || drawerOpen) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = chips.map(([label, key]) =>
      `<button type="button" class="af-chip${key === 'star' ? ' heart' : ''}" data-af="${key}">${esc(label)}<i aria-hidden="true">×</i></button>`
    ).join('');
    el.querySelectorAll('[data-af]').forEach(b => {
      b.onclick = () => {
        const k = b.dataset.af;
        if (k === 'watch') S.curFilter = 'all';
        else if (k === 'todo') S.fTodo = false;
        else if (k === 'star') S.fStar = false;
        else if (k === 'done') { S.doneOnly = false; localStorage.setItem('bg_done_only', '0'); }
        else if (k === 'shorts') { S.showShorts = true; localStorage.setItem('bg_show_shorts', '1'); }
        else if (k === 'cat') S.curCat = 'all';
        else if (k === 'hash') S.curHash = '';
        else if (k === 'query') { S.query = ''; const si = $('searchInput'); if (si) si.value = ''; const sc = $('searchClr'); if (sc) sc.classList.remove('show'); }
        renderAll();
      };
    });
  }

  /* ── 보관함 ─────────────────────────────────────────────
     ① 볼 예정(북마크)으로 담아 둔 공식 방송 — 어느 라이버 것이든 한곳에 모인다
     ② 내가 저장한 외부 링크(키리누키·쇼츠·X·웹)
     공식 방송은 完 을 누르면 todo 가 풀려 목록에서 빠지고, 링크는 '봤어요'로
     즐겨찾기에만 남는다. 둘 다 localStorage + 드라이브 백업에 담긴다. */
  const CLIP_KEY = 'bg_clips';
  let clipItems = [];
  let clipGone = [];
  let clipDelPending = '';

  function loadClips(){
    let o = null;
    try { o = JSON.parse(localStorage.getItem(CLIP_KEY) || 'null'); } catch (e) { o = null; }
    if (o && Array.isArray(o.items)) {
      clipItems = o.items.filter(x => x && x.id);
      clipGone = Array.isArray(o.gone) ? o.gone.filter(x => typeof x === 'string') : [];
    } else if (Array.isArray(o)) {
      clipItems = o.filter(x => x && x.id);
      clipGone = [];
    } else {
      clipItems = [];
      clipGone = [];
    }
    return clipItems;
  }
  function saveClips(silent){
    try { localStorage.setItem(CLIP_KEY, JSON.stringify({version: 1, items: clipItems, gone: clipGone})); } catch (e) {}
    if (!silent) scheduleSync();
  }
  function clipById(id){ return clipItems.find(c => c.id === id) || null; }

  /* 원격·백업 파일의 clips 를 이 기기에 합친다 — id 로 맞추고 더 새로 고친 쪽을 남긴다 */
  function mergeClipsPayload(src){
    if (!src) return false;
    const rItems = Array.isArray(src) ? src : (Array.isArray(src.items) ? src.items : []);
    const rGone = Array.isArray(src.gone) ? src.gone.filter(x => typeof x === 'string') : [];
    if (!rItems.length && !rGone.length) return false;
    let touched = false;
    const goneSet = new Set(clipGone.concat(rGone));
    if (goneSet.size !== clipGone.length) { clipGone = Array.from(goneSet); touched = true; }
    const byId = new Map(clipItems.map(c => [c.id, c]));
    rItems.forEach(c => {
      if (!c || !c.id || goneSet.has(c.id)) return;
      const mine = byId.get(c.id);
      if (!mine) { byId.set(c.id, c); touched = true; return; }
      if (String(c.updatedAt || '') > String(mine.updatedAt || '')) { byId.set(c.id, c); touched = true; }
    });
    Array.from(byId.keys()).forEach(id => { if (goneSet.has(id)) { byId.delete(id); touched = true; } });
    if (touched) { clipItems = Array.from(byId.values()); saveClips(true); }
    return touched;
  }

  function todoIds(){
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf('todo_') === 0 && localStorage.getItem(k) === '1') out.push(k.slice(5));
      }
    } catch (e) {}
    return out;
  }
  function itemsByIds(ids){
    const out = [];
    ids.forEach(id => { const it = findItemById(id); if (it) out.push(it); });
    out.sort((a, b) => (String(b.date || '') + (b.time || '')).localeCompare(String(a.date || '') + (a.time || '')));
    return out;
  }
  function todoItems(){ return itemsByIds(todoIds()); }
  function starIds(){
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf('star_') === 0 && localStorage.getItem(k) === '1') out.push(k.slice(5));
      }
    } catch (e) {}
    return out;
  }
  function starItems(){ return itemsByIds(starIds()); }

  /* ── 링크 주소 해석 ──────────────────────────────────── */
  function parseClipUrl(raw){
    const str = String(raw || '').trim();
    if (!str) return null;
    let u;
    try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(str) ? str : 'https://' + str); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol) || !u.hostname) return null;
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    let kind = 'web';
    let videoId = '';
    if (/(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host)) {
      kind = 'youtube';
      if (host === 'youtu.be') videoId = (u.pathname.split('/')[1] || '');
      else if (u.pathname === '/watch') videoId = u.searchParams.get('v') || '';
      else {
        const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{6,})/);
        if (m) videoId = m[1];
      }
      videoId = videoId.replace(/[^A-Za-z0-9_-]/g, '');
    } else if (/(^|\.)(x|twitter)\.com$/.test(host)) {
      kind = 'x';
    }
    return { url: u.toString(), kind, videoId };
  }

  /* 제목·채널명은 noembed(oEmbed)로 가져온다 — 실패해도 직접 적어 저장할 수 있다 */
  const CLIP_META_CACHE = new Map();
  async function fetchClipMeta(url){
    const hit = CLIP_META_CACHE.get(url);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.info;
    let info = null;
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 7000) : 0;
      const res = await fetch('https://noembed.com/embed?url=' + encodeURIComponent(url), ctrl ? {signal: ctrl.signal} : {});
      if (timer) clearTimeout(timer);
      if (res.ok) {
        const d = await res.json();
        if (d && !d.error && (d.title || d.author_name)) {
          let title = String(d.title || '').trim();
          /* oEmbed가 제목 자리에 주소를 돌려주는 경우가 있어 제목으로 쓰지 않는다 */
          if (/^https?:\/\//i.test(title)) title = '';
          info = {
            title,
            author: String(d.author_name || ''),
            thumb: String(d.thumbnail_url || '')
          };
        }
      }
    } catch (e) { info = null; }
    CLIP_META_CACHE.set(url, {at: Date.now(), info});
    return info;
  }

  function clipSrcLabel(c){
    if (!c) return '링크';
    if (c.kind === 'youtube') return 'YouTube';
    if (c.kind === 'x') return 'X';
    return '링크';
  }

  /* ── X(트위터) 링크 → 본문·작성자·날짜·사진 자동 채움 ───────────
     워커 /x/tweet 이 api.fxtwitter.com 을 대신 불러 정리해 준다. */
  function tweetIdOf(raw){
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^\d{6,25}$/.test(s)) return s;
    const m = s.match(/\/status(?:es)?\/(\d{6,25})/);
    return m ? m[1] : '';
  }
  const TWEET_CACHE = new Map();
  async function fetchTweetInfo(raw){
    const id = tweetIdOf(raw);
    if (!id) return null;
    const hit = TWEET_CACHE.get(id);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.info;
    let info = null;
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 9000) : 0;
      const res = await fetch(proxyBase() + '/x/tweet?id=' + encodeURIComponent(id), ctrl ? {signal: ctrl.signal} : {});
      if (timer) clearTimeout(timer);
      const d = await res.json();
      if (res.ok && d && d.ok && d.id) info = d;
    } catch (e) { info = null; }
    TWEET_CACHE.set(id, {at: Date.now(), info});
    return info;
  }
  /* 작성자 이름으로 내 채널 찾기 — '緋八 マナ 🐝🤣 【にじさんじ】' → '緋八マナ' */
  function normName(s){
    return String(s || '').toLowerCase()
      .replace(/[【】\[\](){}<>「」『』]/g, '')
      .replace(/[\s\u3000]+/g, '');
  }
  function channelByTweetAuthor(author){
    const a = normName(author);
    if (!a) return '';
    let best = null;
    (S.channels || []).forEach(c => {
      ['ja', 'name', 'en'].forEach(k => {
        const n = normName(c[k]);
        if (n && n.length >= 2 && a.includes(n) && (!best || n.length > best.len)) best = {id: c.id, len: n.length};
      });
    });
    return best ? best.id : '';
  }
  function tweetFirstLine(t, n){
    const s = String(t || '').trim();
    const line = s.split(/\n/).map(x => x.trim()).filter(Boolean)[0] || s;
    return line.length > (n || 80) ? line.slice(0, n || 80) + '…' : line;
  }
  function isTweetImg(src){ return /^https?:\/\/(pbs\.twimg\.com|video\.twimg\.com)\//.test(String(src || '')); }

  function clipCardHtml(c){
    const src = clipSrcLabel(c);
    const tw = c.tweet || null;
    const thumb = c.thumb
      ? `<img src="${esc(c.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="${PLACEHOLDER}">`
      : `<span class="clip-src-ic">${esc(src)}</span>`;
    const oshi = (c.oshi || []).map(id => {
      const ch = S.chMap[id];
      return `<span class="clip-osh"><i class="dot" style="background:${esc((ch && ch.color) || '#8b93a3')}"></i>${esc(ch ? chipName(ch) : id)}</span>`;
    }).join('');
    const author = tw && tw.handle ? `<span class="clip-hd">@${esc(tw.handle)}</span>`
      : (c.channel ? `<span>${esc(c.channel)}</span>` : '');
    const note = c.note ? `<div class="clip-note">${esc(c.note)}</div>` : '';
    const quote = tw && tw.quote
      ? `<div class="mc-quote">↪ <b>@${esc(tw.quote.handle || '')}</b> ${esc(tweetFirstLine(tw.quote.text, 60))}</div>` : '';
    const extra = tw && tw.photos && tw.photos.length > 1
      ? `<div class="clip-shots">` + tw.photos.slice(1, 4).map((u, i) =>
          `<img src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-full="${esc((tw.photoFull || [])[i + 1] || u)}">`).join('') + `</div>`
      : '';
    return `<div class="clip-card${c.watched ? ' seen' : ''}" data-clip="${esc(c.id)}">` +
      `<div class="clip-thumb">${thumb}</div>` +
      `<div class="clip-meta">` +
        `<div class="clip-top"><span class="clip-src">${esc(src)}</span>${author}${oshi}</div>` +
        `<div class="clip-title">${esc(c.title || c.url)}</div>${note}${quote}${extra}` +
      `</div>` +
      `<div class="clip-acts">` +
        `<button type="button" class="mini-act star${c.starred ? ' on' : ''}" data-clipstar="${esc(c.id)}" aria-label="즐겨찾기 별" aria-pressed="${c.starred ? 'true' : 'false'}" title="즐겨찾기">★</button>` +
        `<button type="button" class="mini-act chk${c.watched ? ' on' : ''}" data-clipseen="${esc(c.id)}" aria-label="다 봤음" aria-pressed="${c.watched ? 'true' : 'false'}" title="${c.watched ? '볼 예정으로 되돌리기' : '다 봤음'}">${CK_SVG}</button>` +
        `<button type="button" class="mini-act" data-clipedit="${esc(c.id)}" aria-label="수정" title="수정">${ED_SVG}</button>` +
        `<button type="button" class="mini-act del" data-clipdel="${esc(c.id)}" aria-label="삭제" title="삭제">✕</button>` +
      `</div>` +
      `</div>`;
  }

  function renderInbox(){
    const page = $('inboxPage');
    if (!page) return;
    loadClips();

    const laterItems = todoItems();
    const starredItems = starItems();
    const missing = (todoIds().length + starIds().length) - (laterItems.length + starredItems.length);
    /* 아직 안 받은 채널의 방송이 섞여 있으면 한 번만 전체를 받아 본다(같은 시도 반복 금지) */
    if (missing > 0 && !S.inboxLoading && !S.inboxTried && allChannelIds().length) {
      S.inboxLoading = true;
      S.inboxTried = true;
      ensureAll()
        .then(() => { S.inboxLoading = false; if (S.tab === 'inbox') renderInbox(); })
        .catch(() => { S.inboxLoading = false; });
    }

    const byNew = (a, b) => String(b.updatedAt || b.addedAt || '').localeCompare(String(a.updatedAt || a.addedAt || ''));
    const unseenClips = clipItems.filter(c => !c.watched).sort(byNew);
    const starredClips = clipItems.filter(c => c.starred)
      .sort((a, b) => (a.watched ? 1 : 0) - (b.watched ? 1 : 0) || byNew(a, b));

    const seg = ['later', 'star'].includes(S.inboxSeg) ? S.inboxSeg : 'later';
    if (S.inboxSeg !== seg) {
      S.inboxSeg = seg;
      try { localStorage.setItem('bg_inbox_seg', seg); } catch (e) {}
    }
    const counts = {
      later: laterItems.length + unseenClips.length,
      star: starredItems.length + starredClips.length
    };

    const segHtml = [['later', '볼 예정'], ['star', '★ 즐겨찾기']]
      .map(([k, label]) => `<button type="button" data-seg="${k}" class="${seg === k ? 'on' : ''}" aria-pressed="${seg === k ? 'true' : 'false'}">${label}<em>${counts[k]}</em></button>`)
      .join('');

    const sec = (title, n, inner) =>
      `<div class="inbox-sec"><div class="inbox-sec-head"><h3>${title}</h3><span class="is-count">${n}개</span></div>${inner}</div>`;
    const links = (arr, empty) => arr.length
      ? `<div class="clip-list">${arr.map(clipCardHtml).join('')}</div>`
      : `<div class="page-empty">${empty}</div>`;
    const casts = (arr, empty) => arr.length
      ? `<div class="ep-list">${arr.map(it => epCardHtml(it, {shortDate: true})).join('')}</div>`
      : `<div class="page-empty">${empty}</div>`;

    let body = '';
    if (seg === 'later') {
      body = sec('볼 예정 방송', laterItems.length,
          casts(laterItems, '볼 예정으로 담아 둔 방송이 없어요.<br>방송 카드의 <b>북마크</b>를 누르면 여기 모여요.')) +
        sec('안 본 링크', unseenClips.length,
          links(unseenClips, '아직 안 본 링크가 없어요.<br>아래 입력창에 링크를 붙여 넣어 키리누키·쇼츠·X 글을 모아 두세요.')) +
        (S.inboxLoading ? `<p class="cf-hint">방송 정보를 불러오는 중…</p>` : '');
    } else if (seg === 'star') {
      body = sec('즐겨찾기 방송', starredItems.length,
          casts(starredItems, '별표(★)를 찍어 둔 방송이 없어요.<br>방송 카드나 상세 화면의 <b>★</b>를 누르면 여기 모여요.')) +
        sec('즐겨찾기 링크', starredClips.length,
          links(starredClips, '별표(★)를 찍어 둔 링크가 없어요.<br>링크 카드의 <b>★</b>로 담아 두세요.')) +
        (S.inboxLoading ? `<p class="cf-hint">방송 정보를 불러오는 중…</p>` : '');
    }

    page.innerHTML =
      `<div class="page-head"><h2>보관함</h2><span class="ph-sub">${counts.later ? counts.later + '개 남음' : '남은 것 없음'}</span></div>` +
      `<div class="inbox-seg" id="inboxSeg" role="group" aria-label="보관함 보기">${segHtml}</div>` +
      body +
      `<div class="inbox-quick"><div class="inbox-quick-in">` +
        `<input id="inboxQuickUrl" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="링크 바로 담기 (유튜브 · X · 블로그)" enterkeyhint="done">` +
        `<button type="button" id="inboxQuickAdd">담기</button>` +
      `</div></div>`;

    const qIn = $('inboxQuickUrl'), qBtn = $('inboxQuickAdd');
    let qBusy = false;
    const quickAdd = async () => {
      if (qBusy) return;
      const raw = (qIn && qIn.value.trim()) || '';
      if (!raw) { if (qIn) qIn.focus(); return; }
      const m = parseClipUrl(raw);
      if (!m) { toast('http로 시작하는 주소를 넣어 주세요'); if (qIn) qIn.focus(); return; }
      qBusy = true;
      if (qBtn) { qBtn.disabled = true; qBtn.textContent = '담는 중…'; }
      let info = null;
      try { info = await fetchClipMeta(m.url); } catch (e) {}
      const now = new Date().toISOString();
      const rec = {
        id: 'cl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        url: m.url,
        kind: m.kind,
        videoId: m.videoId || '',
        thumb: (info && info.thumb) || (m.videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(m.videoId)}/mqdefault.jpg` : ''),
        title: (info && info.title) || raw.replace(/^https?:\/\//, '').slice(0, 90),
        channel: (info && info.author) || '',
        oshi: [],
        note: '',
        watched: false,
        addedAt: now,
        updatedAt: now
      };
      if (info && info.tweet && info.tweet.id) {
        const tw = info.tweet;
        rec.tweet = {
          id: String(tw.id),
          author: tw.author || '',
          handle: tw.handle || '',
          text: tw.text || '',
          photos: (tw.photos || []).slice(0, 4),
          photoFull: (tw.photoFull || []).slice(0, 4),
          videoThumb: tw.videoThumb || '',
          quote: tw.quote || null,
          date: tw.date || ''
        };
      }
      loadClips();
      clipItems.unshift(rec);
      saveClips();
      qBusy = false;
      renderInbox();
      toast('보관함에 담았어요');
    };
    if (qBtn) qBtn.onclick = quickAdd;
    if (qIn) qIn.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); quickAdd(); }
    });

    const segEl = $('inboxSeg');
    if (segEl) segEl.querySelectorAll('[data-seg]').forEach(b => {
      b.onclick = () => {
        S.inboxSeg = b.dataset.seg;
        try { localStorage.setItem('bg_inbox_seg', S.inboxSeg); } catch (e) {}
        renderInbox();
      };
    });

    page.querySelectorAll('.ep-list').forEach(list => bindEpCards(list));
    page.querySelectorAll('[data-clipstar]').forEach(b => {
      b.onclick = e => { e.stopPropagation(); toggleClipStar(b.dataset.clipstar); };
    });
    page.querySelectorAll('[data-clipseen]').forEach(b => {
      b.onclick = e => { e.stopPropagation(); toggleClipSeen(b.dataset.clipseen); };
    });
    page.querySelectorAll('[data-clipedit]').forEach(b => {
      b.onclick = e => { e.stopPropagation(); openClipSheet(clipById(b.dataset.clipedit)); };
    });
    page.querySelectorAll('[data-clipdel]').forEach(b => {
      b.onclick = e => { e.stopPropagation(); askDeleteClip(b.dataset.clipdel, b); };
    });
    page.querySelectorAll('.clip-card img[data-full]').forEach(im => {
      im.onclick = ev => { ev.stopPropagation(); window.open(im.dataset.full, '_blank', 'noopener'); };
    });
    page.querySelectorAll('.clip-card').forEach(card => {
      card.onclick = () => {
        const c = clipById(card.dataset.clip);
        if (c && c.url) window.open(c.url, '_blank', 'noopener');
      };
    });
  }

  function toggleClipStar(id){
    const c = clipById(id);
    if (!c) return;
    c.starred = !c.starred;
    c.updatedAt = new Date().toISOString();
    saveClips();
    toast(c.starred ? '즐겨찾기에 담았어요' : '즐겨찾기에서 뺐어요');
    renderInbox();
  }

  /* 링크를 '다 봤음'으로 — 즐겨찾기가 아니면 보관함에서 치우고, 되돌리기를 잠깐 띄운다.
     즐겨찾기(★)한 링크는 볼 예정에서만 빠지고 즐겨찾기 칸에 그대로 남는다. */
  function toggleClipSeen(id){
    const c = clipById(id);
    if (!c) return;
    if (!c.watched) {
      if (c.starred) {
        c.watched = true;
        c.updatedAt = new Date().toISOString();
        saveClips();
        toast('다 본 링크라 즐겨찾기에만 남겨 뒀어요');
        renderInbox();
        return;
      }
      removeClip(id);
      toast('다 본 링크라 보관함에서 치웠어요', {label: '되돌리기', onClick: () => restoreClip(c)});
      return;
    }
    c.watched = false;
    c.updatedAt = new Date().toISOString();
    saveClips();
    toast('볼 예정으로 되돌렸어요');
    renderInbox();
  }

  function restoreClip(rec){
    if (!rec || !rec.id) return;
    clipGone = clipGone.filter(x => x !== rec.id);
    if (!clipItems.some(x => x.id === rec.id)) clipItems.push(rec);
    saveClips();
    if (S.tab === 'inbox') renderInbox();
    toast('되돌렸어요');
  }

  /* 목록에서 삭제 — 한 번 더 눌러야 지워진다 */
  function askDeleteClip(id, btn){
    if (clipDelPending === id) {
      clipDelPending = '';
      removeClip(id);
      toast('보관함에서 지웠어요');
      return;
    }
    clipDelPending = id;
    if (btn) {
      btn.textContent = '삭제?';
      btn.classList.add('confirm');
    }
    setTimeout(() => {
      if (clipDelPending !== id) return;
      clipDelPending = '';
      if (btn && btn.isConnected) { btn.textContent = '✕'; btn.classList.remove('confirm'); }
    }, 2600);
  }

  function removeClip(id){
    const at = clipItems.findIndex(x => x.id === id);
    const rec = at >= 0 ? clipItems[at] : null;
    clipItems = clipItems.filter(x => x.id !== id);
    if (!clipGone.includes(id)) clipGone.push(id);
    saveClips();
    if (S.tab === 'inbox') renderInbox();
    return rec;
  }

  /* ── 링크 저장·수정 시트 ─────────────────────────────── */
  function openClipSheet(clip){
    const c = clip || null;
    const sel = new Set(c && Array.isArray(c.oshi) ? c.oshi : []);
    let meta = c ? {url: c.url, kind: c.kind, videoId: c.videoId || ''} : null;
    let thumb = c ? (c.thumb || '') : '';
    let titleAuto = !c || !c.title;
    let chAuto = !c || !c.channel;
    let tweet = (c && c.tweet) || null;
    let busy = false;

    const favChs = S.fav.map(id => S.chMap[id]).filter(Boolean);
    const oshiHtml = favChs.length
      ? favChs.map(ch => `<button type="button" class="cf-chip${sel.has(ch.id) ? ' on' : ''}" data-oshi="${esc(ch.id)}" style="--ch-c:${esc(ch.color)}" aria-pressed="${sel.has(ch.id) ? 'true' : 'false'}"><i class="dot" style="background:${esc(ch.color)}"></i>${esc(chipName(ch))}</button>`).join('')
      : '<span class="cf-hint">켜 둔 라이버가 없어요. 라이버 줄에서 먼저 골라 주세요.</span>';

    sheetBody.innerHTML =
      sheetHeadHtml(c ? '링크 수정' : '링크 저장', '') +
      `<div class="clip-form">` +
        `<div class="form-group">` +
          `<label for="cfUrl">주소</label>` +
          `<div class="share-row">` +
            `<input id="cfUrl" class="f-in sm" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="링크를 붙이면 자동으로 채워요" value="${esc(c ? c.url : '')}">` +
            `<button type="button" id="cfFetch">가져오기</button>` +
          `</div>` +
          `<p class="cf-hint" id="cfHint">유튜브·X·블로그 링크 모두 담을 수 있어요. 제목과 사진을 자동으로 채워요.</p>` +
        `</div>` +
        `<div class="cf-preview" id="cfPreview"></div>` +
        `<div class="form-group"><label for="cfTitle">제목</label>` +
          `<input id="cfTitle" class="f-in sm" type="text" value="${esc(c ? c.title : '')}" placeholder="자동으로 못 채우면 직접 적어 주세요" enterkeyhint="done">` +
        `</div>` +
        `<details class="memo-more" id="cfMore">` +
          `<summary>세부 설정 <span class="mm-sub">채널 · 라이버 · 메모</span></summary>` +
          `<div class="mm-body">` +
            `<div class="form-group"><label for="cfCh">채널·올린 사람</label>` +
              `<input id="cfCh" class="f-in sm" type="text" value="${esc(c ? (c.channel || '') : '')}" placeholder="선택" enterkeyhint="done">` +
            `</div>` +
            `<div class="form-group"><label>라이버</label><div class="cf-chips" id="cfOshi">${oshiHtml}</div>` +
              `<p class="cf-hint">고른 라이버 색으로 보관함에서 구분돼요.</p>` +
            `</div>` +
            `<div class="form-group"><label for="cfNote">메모</label>` +
              `<textarea id="cfNote" class="f-in sm" rows="2" placeholder="왜 담아 뒀는지 한 줄">${esc(c ? (c.note || '') : '')}</textarea>` +
            `</div>` +
          `</div>` +
        `</details>` +
        `<div class="cf-actions">` +
          `<button type="button" class="btn-primary" id="cfSave">${c ? '저장' : '보관함에 담기'}</button>` +
          `<button type="button" class="btn-sec" id="cfCancel" style="width:auto;padding:0 16px;display:inline-flex;align-items:center;margin-top:0">취소</button>` +
        `</div>` +
        (c ? `<button type="button" class="ed-reset" id="cfDel">보관함에서 삭제</button>` : '') +
      `</div>`;

    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
    sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

    const urlIn = $('cfUrl'), titleIn = $('cfTitle'), chIn = $('cfCh'), noteIn = $('cfNote');
    const setHint = (t, err) => {
      const h = $('cfHint');
      if (!h) return;
      h.textContent = t;
      h.classList.toggle('err', !!err);
    };

    const renderPreview = () => {
      const pv = $('cfPreview');
      if (!pv) return;
      if (!thumb) { pv.innerHTML = ''; return; }
      pv.innerHTML =
        `<div class="cf-thumb"><img src="${esc(thumb)}" alt="" referrerpolicy="no-referrer" data-fallback="${PLACEHOLDER}"></div>` +
        `<div class="cf-pv-t"><b>${esc((titleIn && titleIn.value.trim()) || '제목 없음')}</b>` +
        `<small>${esc((tweet && tweet.handle ? '@' + tweet.handle : (chIn && chIn.value.trim())) || (meta && meta.kind === 'youtube' ? 'YouTube' : '링크'))}</small></div>`;
    };
    renderPreview();

    if (titleIn) titleIn.addEventListener('input', () => { titleAuto = false; renderPreview(); });
    if (chIn) chIn.addEventListener('input', () => { chAuto = false; });

    const lookup = async (quiet) => {
      const raw = (urlIn && urlIn.value.trim()) || '';
      if (!raw) return;
      const m = parseClipUrl(raw);
      if (!m) {
        if (!quiet) setHint('http로 시작하는 주소를 넣어 주세요.', true);
        return;
      }
      meta = m;
      if (m.videoId) {
        thumb = `https://i.ytimg.com/vi/${encodeURIComponent(m.videoId)}/mqdefault.jpg`;
        renderPreview();
      }
      if (busy) return;
      busy = true;

      /* X(트위터) — 본문·작성자·사진까지 워커로 가져온다 */
      const tid = tweetIdOf(raw);
      if (tid) {
        setHint('X에서 가져오는 중…', false);
        const info = await fetchTweetInfo(raw);
        busy = false;
        if (info) {
          tweet = info;
          if (titleAuto && titleIn) titleIn.value = tweetFirstLine(info.text, 90) || info.author || '';
          if (chAuto && chIn) chIn.value = info.author || '';
          if (info.photos && info.photos.length) thumb = info.photos[0];
          else if (info.videoThumb) thumb = info.videoThumb;
          setHint((info.hasMedia ? '본문과 사진을 가져왔어요.' : '본문을 가져왔어요.') + ' 그대로 담으면 돼요.', false);
          renderPreview();
        } else {
          setHint('X 글을 읽지 못했어요 — 제목을 직접 적어 주세요.', false);
        }
        return;
      }

      setHint('제목을 가져오는 중…', false);
      const info = await fetchClipMeta(m.url);
      busy = false;
      if (info) {
        if (titleAuto && info.title && titleIn) titleIn.value = info.title;
        if (chAuto && info.author && chIn) chIn.value = info.author;
        if (info.thumb) thumb = info.thumb;
        setHint(info.title ? '가져왔어요. 필요하면 고쳐 주세요.' : '제목을 못 가져왔어요 — 직접 적어 주세요.', false);
        renderPreview();
      } else {
        setHint('제목을 못 가져왔어요 — 직접 적어 주세요.', false);
      }
    };
    if ($('cfFetch')) $('cfFetch').onclick = () => lookup(false);
    if (urlIn) {
      let lookTimer = null;
      const lookSoon = () => {
        clearTimeout(lookTimer);
        lookTimer = setTimeout(() => {
          const m = parseClipUrl(urlIn.value.trim());
          if (m && (!meta || meta.url !== m.url)) lookup(true);
        }, 450);
      };
      urlIn.addEventListener('input', lookSoon);
      urlIn.addEventListener('paste', () => setTimeout(lookSoon, 30));
      urlIn.addEventListener('change', () => { if (!meta || meta.url !== urlIn.value.trim()) lookup(false); });
    }
    if ($('cfOshi')) $('cfOshi').querySelectorAll('[data-oshi]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.oshi;
        if (sel.has(id)) sel.delete(id); else sel.add(id);
        b.classList.toggle('on', sel.has(id));
        b.setAttribute('aria-pressed', sel.has(id) ? 'true' : 'false');
      };
    });
    if ($('cfCancel')) $('cfCancel').onclick = closeSheet;

    if ($('cfSave')) $('cfSave').onclick = async () => {
      const raw = (urlIn && urlIn.value.trim()) || '';
      if (!raw) { if (urlIn) urlIn.focus(); setHint('주소를 넣어 주세요.', true); return; }
      const m = parseClipUrl(raw);
      if (!m) { setHint('http로 시작하는 주소를 넣어 주세요.', true); return; }
      const title = ((titleIn && titleIn.value.trim()) || (meta && meta.title) || '').trim();
      const now = new Date().toISOString();
      const rec = {
        id: c ? c.id : 'cl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        url: m.url,
        kind: m.kind,
        videoId: m.videoId || '',
        thumb: thumb || (m.videoId ? `https://i.ytimg.com/vi/${encodeURIComponent(m.videoId)}/mqdefault.jpg` : ''),
        title: title || raw.replace(/^https?:\/\//, '').slice(0, 90),
        channel: (chIn && chIn.value.trim()) || '',
        oshi: Array.from(sel),
        note: (noteIn && noteIn.value.trim()) || '',
        watched: c ? !!c.watched : false,
        addedAt: c ? (c.addedAt || now) : now,
        updatedAt: now
      };
      if (tweet && tweet.id) {
        rec.tweet = {
          id: String(tweet.id),
          author: tweet.author || '',
          handle: tweet.handle || '',
          text: tweet.text || '',
          photos: (tweet.photos || []).slice(0, 4),
          photoFull: (tweet.photoFull || []).slice(0, 4),
          videoThumb: tweet.videoThumb || '',
          quote: tweet.quote || null,
          date: tweet.date || ''
        };
      } else if (c && c.tweet) {
        rec.tweet = c.tweet;
      }
      const at = clipItems.findIndex(x => x.id === rec.id);
      if (at >= 0) clipItems[at] = rec; else clipItems.push(rec);
      saveClips();
      closeSheet();
      toast(c ? '링크를 고쳤어요' : '보관함에 담았어요');
    };

    if ($('cfDel')) {
      const del = $('cfDel');
      let armed = false;
      del.onclick = () => {
        if (!armed) {
          armed = true;
          del.textContent = '한 번 더 누르면 지워져요';
          del.style.color = 'var(--sun)';
          setTimeout(() => { if (del.isConnected) { armed = false; del.textContent = '보관함에서 삭제'; del.style.color = ''; } }, 3200);
          return;
        }
        removeClip(c.id);
        closeSheet();
        toast('보관함에서 지웠어요');
      };
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     가계부 — 개인 결제 기록. 이 기기(localStorage)와 각자 구글 드라이브
     백업(archive-backup.json 의 ledger · ledgerMeta)에만 남긴다.
     GitHub 공개 저장소(data/)에는 절대 올리지 않는다.
     ═══════════════════════════════════════════════════════════════ */
  const LC = window.LedgerCore;
  const LEDGER_KEY = 'bg_ledger';
  const LEDGER_META_KEY = 'bg_ledger_meta';
  const LEDGER_VIEW_KEY = 'lg_view';        // 화면 설정은 이 기기에만 (동기화 안 함)
  let ledgerEntries = [];
  let ledgerMeta = {version: 1, categories: [], places: [], livers: {}, gone: {}, rates: {}};
  let lgLvOutside = null;   /* 라이버 검색 드롭다운 바깥 누름 감시 */

  function loadLedger(){
    if (!LC) return ledgerEntries;
    let raw = null, broken = '';
    try {
      const txt = localStorage.getItem(LEDGER_KEY);
      if (txt) raw = JSON.parse(txt);
    } catch (e) { broken = localStorage.getItem(LEDGER_KEY) || ''; raw = null; }
    /* 읽지 못한 저장값은 지우지 않고 따로 보관해 둔다 */
    if (broken) { try { localStorage.setItem(LEDGER_KEY + '_rescue', broken); } catch (e) {} }
    const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) ? raw.items : []);
    ledgerEntries = LC.sortEntries(LC.normEntries(list));
    return ledgerEntries;
  }
  function loadLedgerMeta(){
    if (!LC) return ledgerMeta;
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(LEDGER_META_KEY) || 'null'); } catch (e) { raw = null; }
    ledgerMeta = LC.normMeta(raw);
    /* 예전 '기간합계' 카테고리 칩은 기기 메타와 드라이브 병합에서 남은 잔재 — 읽을 때 걷어낸다 */
    const cats = ledgerMeta.categories || [];
    const kept = cats.filter(x => String(x).replace(/\s+/g, '') !== '기간합계');
    if (kept.length !== cats.length) {
      ledgerMeta.categories = kept;
      try { localStorage.setItem(LEDGER_META_KEY, JSON.stringify(ledgerMeta)); } catch (e) {}
    }
    return ledgerMeta;
  }
  function saveLedger(silent){
    try { localStorage.setItem(LEDGER_KEY, JSON.stringify(ledgerEntries)); } catch (e) {}
    saveLedgerMeta(true);
    if (!silent) scheduleSync();
  }
  function saveLedgerMeta(silent){
    ledgerMeta = LC.normMeta(ledgerMeta);
    try { localStorage.setItem(LEDGER_META_KEY, JSON.stringify(ledgerMeta)); } catch (e) {}
    if (!silent) scheduleSync();
  }
  /* 드라이브 백업에 실리는 두 필드 — savePayload 에서 부른다 */
  function ledgerBackupFields(){
    if (!LC) return {ledger: [], ledgerMeta: {version: 1, categories: [], places: [], livers: {}, deletedLedgerIds: []}};
    return LC.backupFields(ledgerEntries, ledgerMeta);
  }
  /* 원격(드라이브·백업 파일)의 ledger 를 이 기기에 합친다.
     - id 가 같으면 updatedAt 이 새 쪽
     - 한쪽이 비었거나 ledger 가 없는 옛 백업이어도 있는 쪽은 그대로 남는다
     - 지우기는 사용자가 지운 묘비(deletedLedgerIds)로만 */
  function mergeLedgerRemote(remote){
    if (!remote || !LC) return false;
    const back = LC.readBackup(remote);
    const meta = back.meta;
    const hasMeta = !!(meta.categories.length || meta.places.length || Object.keys(meta.livers).length || Object.keys(meta.gone).length || (meta.deletedLedgerLivers || []).length);
    if (!back.entries.length && !hasMeta) return false;
    const before = JSON.stringify(ledgerEntries);
    const beforeMeta = JSON.stringify(ledgerMeta);
    /* 메타(묘비 포함)를 먼저 합쳐야, 이 기기에서 지운 것이 원격 사본으로 되살아나지 않는다 */
    const mergedMeta = LC.mergeMeta(ledgerMeta, meta);
    ledgerEntries = LC.mergeEntries(ledgerEntries, back.entries, mergedMeta.gone);
    ledgerMeta = mergedMeta;
    /* 구 '기간합계' 칩이 드라이브 사본에서 되살아나도 다시 걷어낸다 */
    const oldCats = ledgerMeta.categories || [];
    const keepCats = oldCats.filter(x => String(x).replace(/\s+/g, '') !== '기간합계');
    if (keepCats.length !== oldCats.length) ledgerMeta.categories = keepCats;
    const changed = JSON.stringify(ledgerEntries) !== before || JSON.stringify(ledgerMeta) !== beforeMeta;
    if (changed) {
      try {
        localStorage.setItem(LEDGER_KEY, JSON.stringify(ledgerEntries));
        localStorage.setItem(LEDGER_META_KEY, JSON.stringify(ledgerMeta));
      } catch (e) {}
    }
    return changed;
  }

  /* ── 화면 설정 ───────────────────────────────────────── */
  function loadLedgerView(){
    let o = null;
    try { o = JSON.parse(localStorage.getItem(LEDGER_VIEW_KEY) || 'null'); } catch (e) { o = null; }
    if (o && typeof o === 'object') {
      ['view', 'period', 'cur'].forEach(k => { if (typeof o[k] === 'string') S.ledger[k] = o[k]; });
      ['net', 'byUnit', 'filterOpen', 'noShip'].forEach(k => { if (typeof o[k] === 'boolean') S.ledger[k] = o[k]; });
      if (o.lgZoom === 'month' || o.lgZoom === 'year') S.ledger.lgZoom = o.lgZoom;
      if (Array.isArray(o.cats)) S.ledger.cats = o.cats.filter(x => typeof x === 'string');
      if (Array.isArray(o.places)) S.ledger.places = o.places.filter(x => typeof x === 'string');
      if (typeof o.calMonth === 'string' && /^\d{4}-\d{2}$/.test(o.calMonth)) S.ledger.calMonth = o.calMonth;
      if (typeof o.day === 'string') S.ledger.day = o.day;
    }
    if (!['chart', 'calendar'].includes(S.ledger.view)) S.ledger.view = 'chart';
    if (!['month', 'year', 'all'].includes(S.ledger.period)) S.ledger.period = 'all';
    if (!['JPY', 'KRW', 'USD'].includes(S.ledger.cur)) S.ledger.cur = 'JPY';
  }
  function saveLedgerView(){
    const L = S.ledger;
    try {
      localStorage.setItem(LEDGER_VIEW_KEY, JSON.stringify({
        view: L.view, period: L.period, cur: L.cur, net: L.net, byUnit: L.byUnit,
        filterOpen: L.filterOpen, cats: L.cats, places: L.places, noShip: L.noShip, calMonth: L.calMonth, day: L.day,
        lgZoom: L.lgZoom
      }));
    } catch (e) {}
  }
  function rerenderLedger(){ saveLedgerView(); renderLedgerPage(); }

  /* ── 값 계산 ─────────────────────────────────────────── */
  function lgCur(){ return LC.CUR.includes(S.ledger.cur) ? S.ledger.cur : 'JPY'; }
  /* 한 주문의 합계 — 본품 + 배송비(‘배송비 제외’면 뺌) + 수수료 */
  function lgValue(e){ return LC.entryTotalIn(e, lgCur(), {excludeShipping: S.ledger.noShip}); }
  function lgMoney(v){ return LC.money(v, lgCur()); }
  /* 다른 통화로 한 눈에 — 지금 통화가 원이면 엔, 아니면 원 */
  function lgOtherCur(){ return lgCur() === 'KRW' ? 'JPY' : 'KRW'; }
  /* 다른 통화로 적힌 금액을 화면 통화로 (오늘 환율, 없으면 기본값) */
  function lgConvert(amount, fromCur){
    return LC.valueIn({
      amount, cur: fromCur,
      rate: lgRateFor(TODAY) || LC.DEFAULT_JPY_KRW,
      usdRate: lgUsdRateFor(TODAY) || LC.DEFAULT_USD_KRW
    }, lgCur());
  }
  function lgMode(){ return S.ledger.net ? 'net' : 'expense'; }
  function lgSums(entries){
    const mode = lgMode();
    const out = {};
    LC.CUR.forEach(cur => { out[cur] = LC.sums(entries, e => LC.entryTotalIn(e, cur, {excludeShipping: S.ledger.noShip}), mode); });
    return out;
  }
  function lgPrimary(sumAll){ return (sumAll[lgCur()] || {total: 0}).total; }
  function lgOther(sumAll){ return (sumAll[lgOtherCur()] || {total: 0}).total; }
  function lgPeriodLabel(){
    const p = S.ledger.period;
    if (p === 'month') return `${Number(TODAY.slice(5, 7))}월`;
    if (p === 'year') return `${TODAY.slice(0, 4)}년`;
    return '전체';
  }

  /* 라이버 키 → 이름·색·프사. ① 아카이브 채널 ② ledgerMeta.livers(내가 추가) ③ 사전(니지산지 269명)
     'c:히바리' 처럼 예전에 커스텀 키로 저장한 것도 사전에서 같은 사람(渡会雲雀)을 찾아 이어 준다. */
  /* 가계부에서는 애칭 대신 풀네임 — 사전의 ko 이름(히바치 마나 · 시로세 이스미), 없으면 채널 이름.
     방송 달력 상단 칩은 그대로 shortName·tabName 을 쓴다. */
  function lgFullName(c){
    if (!c) return '';
    if (isSubChannel(c)) return unitLabel(c);
    const byYt = (LIVER_DICT.loaded && LIVER_DICT.liverByYt)
      ? (LIVER_DICT.liverByYt.get(c.ytChannelId) || LIVER_DICT.liverByYt.get(c.channelId)) : null;
    const d = byYt || dictLiverFor(c.ja, c.name, tabName(c), c.alias, shortName(c));
    return (d && (d.ko || d.en || d.ja)) || c.name || tabName(c) || shortName(c);
  }
  function lgLiverInfo(key){
    if (LC && key === LC.COMMON_KEY) return {key: LC.COMMON_KEY, name: '공통 굿즈 (미분류)', ja: '', color: 'var(--ink3)', avatar: '', unit: ''};
    if (!key) return {key: '', name: '기타', ja: '', color: 'var(--ink3)', avatar: '', unit: ''};
    const c = S.chMap[key];
    if (c) {
      const off = c.avatar ? null : officialAvatarOf(c.name, c.ja, tabName(c));
      return {
        key,
        name: lgFullName(c),
        ja: c.ja || '',
        color: normHex(c.color) || paletteColor(key),
        avatar: c.avatar || (off ? off.avatar : ''),
        unit: isSubChannel(c) ? c.id : ''
      };
    }
    const m = ledgerMeta.livers[key];
    const bare = String(key).replace(/^(off|c|unit):/, '');
    if (key.indexOf('unit:') === 0) {
      /* 유닛 묶음 — 공식 영문명(VOLTACTION)·공식색·유닛 채널 프사 */
      const cid = key.slice(5);
      const u = dictUnitFor(cid, (S.chMap[cid] && unitLabel(S.chMap[cid])) || '');
      const ch = S.chMap[cid];
      if (u) return {
        key, name: dictLabel(u, true), ja: u.ja || '',
        color: normHex((ch && ch.color) || u.color) || paletteColor(key),
        avatar: (ch && ch.avatar) || u.avatar || '', unit: u.key
      };
      if (ch) return {key, name: unitLabel(ch), ja: '', color: normHex(ch.color) || paletteColor(key), avatar: ch.avatar || '', unit: cid};
    }
    if (m) {
      const d = dictLiverFor(key, m.name, m.ja, bare);
      const off = m.avatar ? null : officialAvatarOf(m.name, m.ja, bare);
      return {
        key,
        name: d ? (d.ko || d.en || d.ja) : (m.name || key),
        ja: m.ja || (d ? d.ja : '') || (off ? off.ja : ''),
        color: normHex(m.color) || getLiverColor(key, m.name) || (off && off.color) || paletteColor(key),
        avatar: m.avatar || (d ? d.avatar : '') || getLiverAvatar(key, bare) || (off ? off.avatar : ''),
        unit: d && d.units && d.units.length ? d.units[0] : ''
      };
    }
    const d = dictLiverFor(key, bare);
    if (d) return {
      key, name: d.ko || d.en || d.ja || d.key, ja: d.ja || '',
      color: normHex(d.color) || paletteColor(key),
      avatar: d.avatar || '',
      unit: d.units && d.units.length ? d.units[0] : ''
    };
    const off = officialAvatarOf(bare);
    return {
      key, name: getLiverLabel(key, bare),
      ja: off ? off.ja : '',
      color: getLiverColor(key, bare) || (off && off.color) || paletteColor(key),
      avatar: getLiverAvatar(key, bare) || (off ? off.avatar : ''), unit: ''
    };
  }
  /* 라이버 → 유닛 묶음 키. 아카이브 채널·내가 정한 유닛 다음에 사전의 units 를 본다. */
  function lgUnitKey(liverKey){
    if (!liverKey) return '';
    const c = S.chMap[liverKey];
    if (c) {
      if (isSubChannel(c)) return 'unit:' + c.id;
      const toks = unitTokensOf(c);
      if (toks && toks.length) {
        const sub = subChannelOf(toks[0]);
        return 'unit:' + (sub ? sub.id : toks[0]);
      }
    } else {
      const m = ledgerMeta.livers[liverKey];
      if (m && m.unit) {
        const sub = subChannelOf(m.unit);
        return 'unit:' + (sub ? sub.id : m.unit);
      }
    }
    const name = (c && (tabName(c) || shortName(c))) || (ledgerMeta.livers[liverKey] && ledgerMeta.livers[liverKey].name) || '';
    const u = dictUnitOfLiver(liverKey, name);
    if (u) return 'unit:' + dictUnitChannelId(u);
    return '';
  }
  /* 가계부 라이버 키를 사전의 한 사람으로 맞춘다 — 'c:히바리' · 'off:渡会雲雀' 이 따로 쌓여도
     같은 사람은 한 줄로 모인다. 채널 id·unit: 키는 그대로 둔다. */
  function lgCanonKey(key){
    const s = String(key == null ? '' : key);
    if (!/^(off|c):/.test(s)) return s;
    const l = dictLiverFor(s);
    return l ? 'off:' + l.ja : s;
  }
  function lgGroups(entries){
    const mode = lgMode();
    const opt = {cur: lgCur(), excludeShipping: S.ledger.noShip};
    /* 미분류 공통 굿즈(COMMON_KEY)는 유닛·라이버 어느 쪽으로도 묶지 않고 그대로 한 줄 */
    const keyFn = k => k === LC.COMMON_KEY ? k : (S.ledger.byUnit ? lgUnitKey(k) : lgCanonKey(k));
    const items = LC.regroup(LC.explode(entries, e => LC.valueIn(e, lgCur()), opt), keyFn);
    return LC.groupItems(items, mode);
  }
  function lgCats(){
    return LC.CATS.concat(ledgerMeta.categories || [])
      .filter(x => String(x).replace(/\s+/g, '') !== '기간합계')
      .filter((x, i, a) => a.indexOf(x) === i);
  }
  function lgPlaces(){
    return LC.PLACES.concat(ledgerMeta.places || []).filter((x, i, a) => a.indexOf(x) === i);
  }

  /* ── 공통 굿즈 분류하기 (v114) ──────────────────────────
     unassignedCommon:true 인 건은 총 지출·월 합계·달력 합계에 그대로 들어가고,
     라이버별 차트에서만 '공통 굿즈 (미분류)' 한 줄(LC.COMMON_KEY)에 모인다.
     분류 시트에서 멤버를 고르면 livers/splits 가 채워지며 그 자리에서 바로 라이버별 금액으로 옮긴다. */
  /* 로후마오 기본 추천 칩에서 켄모치 토야는 뺀다(사용자 지시) — 필요하면 '＋ 다른 라이버'로만 추가 */
  const LG_COMMON_SKIP = {rof_mao: ['kenmochi_toya']};
  /* 시트 안에서만 쓰는 선택 상태 — 적용을 눌러야 기록에 반영된다 */
  let lgCommonDraft = new Map();
  let lgCommonFocus = '';

  function lgCommonUnassigned(){
    return LC ? LC.sortEntries(ledgerEntries.filter(e => !!e.unassignedCommon)) : [];
  }
  function lgCommonClassified(){
    return LC ? LC.sortEntries(ledgerEntries.filter(e => !e.unassignedCommon && !!e.commonUnit)) : [];
  }
  function lgCommonUnitInfo(entry){
    const raw = String((entry && entry.commonUnit) || '').trim();
    const u = raw ? dictUnitFor(raw) : null;
    return {label: raw || (u ? dictLabel(u, true) : ''), unit: u};
  }
  /* 사전 라이버 → 가계부 키. 내 채널이 있으면 그 채널 id, 아니면 'off:일본어이름' */
  function lgKeyForDictLiver(liver){
    if (!liver) return '';
    const names = [liver.ja, liver.ko, liver.en].filter(Boolean).map(normName);
    const ch = (S.channels || []).find(c => {
      if (!c || c.id === 'collab' || isSubChannel(c)) return false;
      if (liver.yt && (c.ytChannelId === liver.yt || c.channelId === liver.yt)) return true;
      return [c.name, c.ja, c.alias].filter(Boolean).map(normName).some(n => names.includes(n));
    });
    return ch ? ch.id : 'off:' + liver.ja;
  }
  /* 공통 유닛의 기본 추천 멤버 — 사전 유닛이 없으면 빈 목록 */
  function lgCommonMembers(entry){
    const u = lgCommonUnitInfo(entry).unit;
    if (!u || !LIVER_DICT.loaded) return [];
    const skip = LG_COMMON_SKIP[u.key] || [];
    return (u.members || []).filter(k => !skip.includes(k)).map(k => LIVER_DICT.liverByKey.get(k)).filter(l => l && !isRetiredLiver(l));
  }
  /* 고른 라이버들이 모두 같은 유닛이면 그 유닛 이름을 commonUnit 으로 — 분류 뒤에도 이력이 남는다 */
  function lgCommonGuessUnit(keys){
    const ls = (keys || []).map(k => dictLiverFor(k)).filter(Boolean);
    if (!ls.length || ls.length !== keys.length) return '';
    const uk = ls[0].units && ls[0].units.length ? ls[0].units[0] : '';
    if (!uk) return '';
    if (!ls.every(l => l.units && l.units.includes(uk))) return '';
    const u = LIVER_DICT.unitByKey.get(uk);
    return u ? dictLabel(u, true) : '';
  }
  /* 고른 라이버들에게 똑같이 나눈 금액(센트 단위, 나머지는 마지막) */
  function lgEvenAmounts(keys, total){
    const out = {};
    const ks = (keys || []).filter(Boolean);
    if (!ks.length) return out;
    const cents = Math.max(0, Math.round((Number(total) || 0) * 100));
    const each = Math.floor(cents / ks.length);
    ks.forEach((k, i) => { out[k] = (i === ks.length - 1 ? cents - each * (ks.length - 1) : each) / 100; });
    return out;
  }
  function lgCommonDraftFor(e){
    let d = lgCommonDraft.get(e.id);
    if (d) return d;
    const sp = (e.splits && typeof e.splits === 'object') ? e.splits : null;
    const keys = e.livers.length ? e.livers.slice() : lgCommonMembers(e).map(l => lgKeyForDictLiver(l)).filter(Boolean);
    const amounts = sp ? {} : lgEvenAmounts(keys, e.amount);
    if (sp) Object.keys(sp).forEach(k => { amounts[k] = Number(sp[k]) || 0; });
    d = {keys, mode: sp ? 'manual' : 'even', amounts, search: false};
    lgCommonDraft.set(e.id, d);
    return d;
  }

  /* 차트 위 한 줄 바 — 미분류가 있으면 빨간 숫자 배지, 없으면 조용히 '분류 완료 N건' */
  function lgCommonBarHtml(){
    const todo = lgCommonUnassigned();
    const done = lgCommonClassified();
    const hot = todo.length > 0;
    const sub = hot
      ? `미분류 ${todo.length}건 · ${todo.slice(0, 2).map(e => e.title || '이름 없는 기록').join(' · ')}`
      : (done.length ? `분류 완료 ${done.length}건` : '미분류 없음');
    return `<button type="button" class="lg-commonbar${hot ? ' hot' : ''}" id="lgCommonBtn" aria-label="공통 굿즈 분류하기">` +
      `<span class="lg-cb-box" aria-hidden="true">${LG_ICON_BOX}</span>` +
      `<span class="lg-cb-t"><b>공통 굿즈 분류하기</b>${hot ? `<i class="lg-cb-n">${todo.length}</i>` : ''}<small>${esc(sub)}</small></span>` +
      `<span class="lg-cb-go">${hot ? '열기' : '보기'} ›</span></button>`;
  }

  /* 분류 카드 — 여백을 줄인 컴팩트 카드. [유닛 배지·날짜·금액] → 제목 → 라이버 칩 → 1/N·직접 입력 → 적용 */
  function lgCommonCardHtml(e, done){
    const d = lgCommonDraftFor(e);
    const cu = lgCommonUnitInfo(e);
    const amount = Math.abs(LC.valueIn(e, lgCur()));
    const focus = e.id === lgCommonFocus;
    const chips = d.keys.map(k => {
      const info = lgLiverInfo(k);
      return `<button type="button" class="lg-cc-chip on" data-ccchip="${esc(k)}" aria-pressed="true"><i class="dot" style="background:${esc(info.color)}"></i>${esc(info.name)}</button>`;
    }).join('');
    const search = d.search ? `<div class="lg-cc-search">
        <input type="text" class="lg-cc-in" data-ccsearch="${esc(e.id)}" placeholder="라이버 이름 검색" autocomplete="off" enterkeyhint="search">
        <div class="lg-cc-res" data-ccres="${esc(e.id)}"></div>
      </div>` : '';
    let pv = '';
    if (d.mode === 'manual' && d.keys.length) {
      const vals = LC.fitSplits(d.amounts, d.keys, amount) || {};
      const sum = d.keys.reduce((s, k) => s + (Number(vals[k]) || 0), 0);
      const diff = Math.round((amount - sum) * 100) / 100;
      pv = diff === 0 ? `합계 ${LC.money(sum, lgCur())}` : `합계 ${LC.money(sum, lgCur())} · ${diff > 0 ? '남음' : '넘음'} ${LC.money(Math.abs(diff), lgCur())}`;
    } else if (d.keys.length) {
      const each = amount / d.keys.length;
      pv = d.keys.map(k => `${lgLiverInfo(k).name.split(' ').slice(-1)[0]} ${LC.money(each, lgCur())}`).join(' · ');
    }
    const man = (d.mode === 'manual' && d.keys.length >= 2) ? `<div class="lg-cc-mans">${d.keys.map(k => {
      const info = lgLiverInfo(k);
      return `<label><span><i class="dot" style="background:${esc(info.color)}"></i>${esc(info.name)}</span>
        <input type="number" inputmode="decimal" min="0" step="1" class="lg-cc-in" data-ccamt="${esc(k)}" value="${d.amounts[k] === undefined ? '' : esc(String(d.amounts[k]))}" aria-label="${esc(info.name)} 금액"></label>`;
    }).join('')}</div>` : '';
    return `<div class="lg-cc${focus ? ' focus' : ''}${done ? ' done' : ''}" data-cccard="${esc(e.id)}">
      <div class="lg-cc-h">
        ${cu.label ? `<span class="lg-cc-unit">${esc(cu.label)}</span>` : `<span class="lg-cc-unit">${done ? '공통' : '유닛'}</span>`}
        <span class="lg-cc-date">${esc(String(e.date).slice(5).replace('-', '.'))}</span>
        <span class="lg-cc-amt">${esc((e.kind === 'sale' ? '-' : '') + LC.money(amount, lgCur()))}</span>
      </div>
      <div class="lg-cc-title">${esc(e.title || '이름 없는 기록')}</div>
      <div class="lg-cc-chips">${chips}<button type="button" class="lg-cc-chip more" data-ccmore="${esc(e.id)}">＋ 다른 라이버</button></div>
      ${search}${man}
      <div class="lg-cc-foot">
        <div class="lg-cc-seg" role="group" aria-label="나누는 방법">
          <button type="button" data-ccmode="even" class="${d.mode !== 'manual' ? 'on' : ''}">1/N</button>
          <button type="button" data-ccmode="manual" class="${d.mode === 'manual' ? 'on' : ''}">직접 입력</button>
        </div>
        <button type="button" class="lg-cc-go" data-ccapply="${esc(e.id)}">적용</button>
      </div>
      ${pv ? `<div class="lg-cc-pv" data-ccpv="${esc(e.id)}">${esc(pv)}</div>` : ''}
    </div>`;
  }

  function openCommonClassSheet(focusId){
    if (!sheetBody || !LC) return;
    lgCommonDraft = new Map();
    lgCommonFocus = focusId || '';
    const paint = () => {
      const todo = lgCommonUnassigned();
      const done = lgCommonClassified();
      sheetBody.innerHTML = sheetHeadHtml('공통 굿즈 분류하기', todo.length ? `${todo.length}건 미분류` : '모두 분류했어요') +
        `<div class="lg-cc-wrap">` +
        (todo.length
          ? todo.map(e => lgCommonCardHtml(e, false)).join('')
          : `<div class="lg-cc-empty">미분류 유닛 굿즈가 없어요.<br>유닛 굿즈를 <b>공통 굿즈 (나중에 분류)</b>로 넣어 두면 여기서 한 번에 나눌 수 있어요.</div>`) +
        `</div>` +
        (done.length ? `<details class="lg-cc-donebox"><summary>분류 완료된 공통 굿즈 ${done.length}건 보기</summary><div class="lg-cc-wrap">${done.map(e => lgCommonCardHtml(e, true)).join('')}</div></details>` : '');
      bind();
    };
    const entryOf = id => ledgerEntries.find(x => x.id === id);
    const redrawCard = id => {
      const e = entryOf(id);
      const old = sheetBody.querySelector(`[data-cccard="${id}"]`);
      if (!e || !old) return;
      const box = document.createElement('div');
      box.innerHTML = lgCommonCardHtml(e, !e.unassignedCommon);
      old.replaceWith(box.firstElementChild);
    };
    /* 검색 결과를 카드 안 목록에만 그린다 — 입력 중에 시트를 다시 그리면 포커스가 날아간다 */
    const paintResults = (id) => {
      const e = entryOf(id);
      const res = sheetBody.querySelector(`[data-ccres="${id}"]`);
      const inp = sheetBody.querySelector(`[data-ccsearch="${id}"]`);
      if (!e || !res || !inp) return;
      const d = lgCommonDraftFor(e);
      const q = inp.value.trim();
      const list = (q ? dictSearch(q, 'liver') : []).slice(0, 8).filter(l => !d.keys.includes(lgKeyForDictLiver(l)));
      res.innerHTML = list.length
        ? list.map(l => {
            const key = lgKeyForDictLiver(l);
            const info = lgLiverInfo(key);
            return `<button type="button" class="lg-cc-chip" data-ccadd="${esc(key)}"><i class="dot" style="background:${esc(info.color)}"></i>${esc(info.name)}</button>`;
          }).join('')
        : `<span class="lg-cc-none">${q ? '찾는 라이버가 없어요' : '이름을 입력해 주세요'}</span>`;
    };
    const apply = id => {
      const e = entryOf(id);
      if (!e) return;
      const d = lgCommonDraftFor(e);
      const keys = d.keys.filter(Boolean);
      if (!keys.length) { toast('누구한테 넣을지 먼저 골라 주세요'); return; }
      const total = Math.abs(Number(e.amount) || 0);
      let splits = null;
      if (keys.length >= 2) {
        const base = d.mode === 'manual' && Object.keys(d.amounts || {}).length ? d.amounts : lgEvenAmounts(keys, total);
        splits = LC.fitSplits(base, keys, total);
      }
      const rec = LC.normEntry(Object.assign({}, e, {
        unassignedCommon: false,
        livers: keys,
        splits,
        commonUnit: e.commonUnit || lgCommonGuessUnit(keys),
        updatedAt: new Date().toISOString()
      }));
      if (!rec) return;
      const at = ledgerEntries.findIndex(x => x.id === rec.id);
      if (at >= 0) ledgerEntries[at] = rec; else ledgerEntries.push(rec);
      ledgerEntries = LC.sortEntries(ledgerEntries);
      lgCommonDraft.delete(id);
      saveLedger();
      const names = keys.map(k => lgLiverInfo(k).name.split(' ').slice(-1)[0]).join('·');
      toast(`${names}에게 배정했어요`);
      paint();
      renderLedgerPage();
    };
    const bind = () => {
      sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });
      const open = sheetBody.querySelector('[data-ccsearch]');
      if (open) open.focus();
    };
    sheetBody.onclick = ev => {
      const t = ev.target.closest('[data-ccchip],[data-ccmore],[data-ccmode],[data-ccapply],[data-ccadd]');
      if (!t || !sheetBody.contains(t)) return;
      if (t.dataset.ccchip && !t.classList.contains('more')) {
        const card = t.closest('[data-cccard]');
        const e = entryOf(card && card.dataset.cccard);
        if (!e) return;
        const d = lgCommonDraftFor(e);
        const k = t.dataset.ccchip;
        d.keys = d.keys.includes(k) ? d.keys.filter(x => x !== k) : d.keys.concat(k);
        if (d.amounts) delete d.amounts[k];
        redrawCard(e.id);
        return;
      }
      if (t.dataset.ccmore) {
        const e = entryOf(t.dataset.ccmore);
        if (!e) return;
        const d = lgCommonDraftFor(e);
        d.search = !d.search;
        redrawCard(e.id);
        return;
      }
      if (t.dataset.ccadd) {
        const card = t.closest('[data-cccard]');
        const e = entryOf(card && card.dataset.cccard);
        if (!e) return;
        const d = lgCommonDraftFor(e);
        if (!d.keys.includes(t.dataset.ccadd)) d.keys = d.keys.concat(t.dataset.ccadd);
        d.search = false;
        redrawCard(e.id);
        return;
      }
      if (t.dataset.ccmode) {
        const card = t.closest('[data-cccard]');
        const e = entryOf(card && card.dataset.cccard);
        if (!e) return;
        const d = lgCommonDraftFor(e);
        const mode = t.dataset.ccmode === 'manual' ? 'manual' : 'even';
        if (mode === d.mode) return;
        d.mode = mode;
        if (mode === 'manual') {
          const total = Math.abs(Number(e.amount) || 0);
          d.amounts = Object.keys(d.amounts || {}).length ? LC.fitSplits(d.amounts, d.keys, total) : lgEvenAmounts(d.keys, total);
        }
        redrawCard(e.id);
        return;
      }
      if (t.dataset.ccapply) { apply(t.dataset.ccapply); return; }
    };
    sheetBody.oninput = ev => {
      const srch = ev.target.closest('[data-ccsearch]');
      if (srch) { paintResults(srch.dataset.ccsearch); return; }
      const inp = ev.target.closest('[data-ccamt]');
      if (!inp) return;
      const card = inp.closest('[data-cccard]');
      const e = entryOf(card && card.dataset.cccard);
      if (!e) return;
      const d = lgCommonDraftFor(e);
      d.amounts[inp.dataset.ccamt] = Math.max(0, Number(inp.value) || 0);
      const pv = sheetBody.querySelector(`[data-ccpv="${e.id}"]`);
      if (!pv) return;
      const total = Math.abs(Number(e.amount) || 0);
      const vals = LC.fitSplits(d.amounts, d.keys, total) || {};
      const sum = d.keys.reduce((s, k) => s + (Number(vals[k]) || 0), 0);
      const diff = Math.round((total - sum) * 100) / 100;
      pv.textContent = diff === 0 ? `합계 ${LC.money(sum, lgCur())}` : `합계 ${LC.money(sum, lgCur())} · ${diff > 0 ? '남음' : '넘음'} ${LC.money(Math.abs(diff), lgCur())}`;
    };
    paint();
    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
  }

  /* ── 환율 ───────────────────────────────────────────── */
  function lgRateFor(date){
    const cache = ledgerMeta.rates || {};
    if (Number(cache[date]) > 0) return Number(cache[date]);
    const keys = Object.keys(cache).filter(k => k <= date).sort();
    if (keys.length) return Number(cache[keys[keys.length - 1]]);
    return 0;
  }
  function lgUsdRateFor(date){
    const cache = ledgerMeta.usdRates || {};
    if (Number(cache[date]) > 0) return Number(cache[date]);
    const keys = Object.keys(cache).filter(k => k <= date).sort();
    if (keys.length) return Number(cache[keys[keys.length - 1]]);
    return 0;
  }
  /* 그날 환율 — frankfurter(무료, 과거 환율·주말은 직전 영업일).
     USD 기준으로 KRW·JPY를 한 번에 받아 원/엔·원/달러를 같이 채운다. 실패하면 기본값 */
  async function lgFetchRate(date){
    const cachedJpy = lgRateFor(date);
    const cachedUsd = lgUsdRateFor(date);
    if (cachedJpy > 0 && cachedUsd > 0 && (ledgerMeta.rates || {})[date] && (ledgerMeta.usdRates || {})[date]) {
      return {rate: cachedJpy, usdRate: cachedUsd, cached: true};
    }
    const day = date > TODAY ? 'latest' : date;
    /* api.frankfurter.app 은 .dev 로 301(리다이렉트에 CORS 헤더가 없어 브라우저에서 막힌다) — .dev 를 먼저 쓴다 */
    const urls = [
      `https://api.frankfurter.dev/v1/${day}?from=USD&to=KRW,JPY`,
      `https://api.frankfurter.app/${day}?from=USD&to=KRW,JPY`
    ];
    for (let i = 0; i < urls.length; i++) {
      try {
        const res = await fetch(urls[i], {cache: 'force-cache'});
        if (!res.ok) throw new Error('http ' + res.status);
        const js = await res.json();
        const krwPerUsd = js && js.rates ? Number(js.rates.KRW) : 0;   /* 원/달러 */
        const jpyPerUsd = js && js.rates ? Number(js.rates.JPY) : 0;   /* 엔/달러 */
        if (!(krwPerUsd > 0) || !(jpyPerUsd > 0)) throw new Error('no rate');
        const jpyKrw = krwPerUsd / jpyPerUsd;                          /* 원/엔 */
        const rates = Object.assign({}, ledgerMeta.rates || {}, {[date]: jpyKrw});
        const usdRates = Object.assign({}, ledgerMeta.usdRates || {}, {[date]: krwPerUsd});
        if (js.date && js.date !== date) { rates[js.date] = jpyKrw; usdRates[js.date] = krwPerUsd; }  /* 주말 → 직전 영업일 */
        ledgerMeta.rates = rates;
        ledgerMeta.usdRates = usdRates;
        saveLedgerMeta(true);
        return {rate: jpyKrw, usdRate: krwPerUsd, cached: false};
      } catch (e) { /* 다음 주소로 */ }
    }
    return {rate: cachedJpy || LC.DEFAULT_JPY_KRW, usdRate: cachedUsd || LC.DEFAULT_USD_KRW, err: true};
  }

  /* ── 화면: 가계부 탭 ─────────────────────────────────── */
  function renderLedgerPage(){
    const el = $('ledgerPage');
    if (!el) return;
    if (!LC) {
      el.innerHTML = '<div class="page-empty">가계부 계산기를 불러오지 못했어요. 앱을 완전히 닫았다 다시 열어 주세요.</div>';
      return;
    }
    const v = S.ledger.view;
    el.innerHTML =
      `<div id="lgBody">${v === 'calendar' ? lgCalShellHtml() : lgChartHtml()}</div>` +
      lgDockHtml(v);
    bindLedgerPage(el);
    if (v === 'calendar') renderLedgerCal();
  }

  /* 하단 탭바 바로 위 플로팅 알약 — 아이콘만: [차트 | 달력] + 우하단 지출 추가(+) */
  const LG_ICON_CHART =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="4" y="12.4" width="3.6" height="8" rx="1.1"/><rect x="10.2" y="7.4" width="3.6" height="13" rx="1.1"/><rect x="16.4" y="3.8" width="3.6" height="16.6" rx="1.1"/></svg>';
  const LG_ICON_CAL =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.4" y="5" width="17.2" height="15.4" rx="3.2"/><path d="M8 2.8v3.8M16 2.8v3.8M3.4 9.6h17.2"/><path d="M7.8 13.4h2M11 13.4h2M14.2 13.4h2M7.8 16.6h2M11 16.6h2"/></svg>';
  /* 공통 굿즈 분류하기 — 작은 상자 두 개 아이콘 */
  const LG_ICON_BOX =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.2 20 7.4v9.2l-8 4.2-8-4.2V7.4l8-4.2Z"/><path d="m4.2 7.6 7.8 4.1 7.8-4.1M12 11.7v9"/></svg>';
  /* 가계부 달력 헤더의 배송 대기 — 작은 플랫 트럭 아이콘 */
  const TRUCK_ICON =
    '<svg class="truck" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2.6 6.4h9.2c.4 0 .7.3.7.7v6.6H2.6a.7.7 0 0 1-.7-.7V7.1c0-.4.3-.7.7-.7Z" fill="currentColor"/><path d="M12.9 9.3h3.5c.2 0 .5.1.6.3l2.9 2.9c.2.2.3.4.3.6v.6c0 .3-.3.6-.6.6h-6.7V9.3Z" fill="currentColor" opacity=".68"/><circle cx="6.4" cy="16.3" r="1.75" fill="currentColor"/><circle cx="17" cy="16.3" r="1.75" fill="currentColor"/></svg>';
  function lgDockHtml(v){
    /* 알약은 화면 가로 정중앙, ＋는 오른쪽 끝 — 둘을 따로 띄운다 (390px에서 좌우 대칭) */
    return `<div class="lg-dock" role="group" aria-label="가계부 보기 전환·지출 추가">
      <div class="lg-seg lg-dock-seg" role="group" aria-label="가계부 보기">
        <button type="button" data-lgview="chart" class="${v === 'chart' ? 'on' : ''}" aria-pressed="${v === 'chart'}" aria-label="통계 차트" title="통계 차트">${LG_ICON_CHART}</button>
        <button type="button" data-lgview="calendar" class="${v === 'calendar' ? 'on' : ''}" aria-pressed="${v === 'calendar'}" aria-label="달력 보기" title="달력 보기">${LG_ICON_CAL}</button>
      </div>
      <button type="button" class="lg-fab" id="lgAddTop" aria-label="지출 추가" title="지출 추가">＋</button>
    </div>`;
  }

  /* ① 통계 차트 */
  function lgChartHtml(){
    const L = S.ledger;
    const entries = LC.filterEntries(ledgerEntries, {
      period: L.period, today: TODAY, cats: L.cats, places: L.places, noShip: L.noShip
    });
    const both = lgSums(entries);
    const total = lgPrimary(both);
    const other = lgOther(both);
    const rows = lgGroups(entries);
    const activeFilters = L.cats.length + L.places.length + (L.noShip ? 1 : 0);

    const filterPanel = !L.filterOpen ? '' :
      `<div class="lg-filter">
        <div class="lg-frow"><span class="fgl">금액</span>
          <div class="lg-switch" role="group" aria-label="금액 기준">
            <button type="button" data-lgmode="expense" class="${!L.net ? 'on' : ''}">총 지출</button>
            <button type="button" data-lgmode="net" class="${L.net ? 'on' : ''}">순지출 <small>판매 차감</small></button>
          </div>
        </div>
        <div class="lg-frow"><span class="fgl">묶어보기</span>
          <div class="lg-switch" role="group" aria-label="묶어보기">
            <button type="button" data-lgby="liver" class="${!L.byUnit ? 'on' : ''}">라이버별</button>
            <button type="button" data-lgby="unit" class="${L.byUnit ? 'on' : ''}">유닛별</button>
          </div>
        </div>
        <div class="lg-frow"><span class="fgl">보기</span>
          <div class="lg-chips">
            <button type="button" class="cpill${L.noShip ? ' on' : ''}" data-lgnoship="1" aria-pressed="${L.noShip ? 'true' : 'false'}">배송비 제외</button>
          </div>
        </div>
        <div class="lg-frow"><span class="fgl">카테고리</span>
          <div class="lg-chips">${lgCats().map(c => `<button type="button" class="cpill ${L.cats.includes(c) ? 'on' : ''}" data-lgcat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        </div>
        <div class="lg-frow"><span class="fgl">구매처</span>
          <div class="lg-chips">${lgPlaces().map(p => `<button type="button" class="cpill ${L.places.includes(p) ? 'on' : ''}" data-lgplace="${esc(p)}">${esc(p)}</button>`).join('')}</div>
        </div>
      </div>`;

    const donut = rows.length && total > 0
      ? lgDonutSvg(rows, total, other)
      : `<div class="lg-donut-empty">${ledgerEntries.length ? '이 기간에 쓴 기록이 없어요' : '아직 기록이 없어요.<br>＋ 로 첫 지출을 넣어 보세요'}</div>`;

    const head = L.byUnit ? '유닛별 지출' : '라이버별 지출';
    const list = rows.length
      ? rows.map(r => lgRowHtml(r, total, other)).join('')
      : `<div class="lg-empty-row">${ledgerEntries.length ? '기간이나 필터를 바꿔 보세요' : '기록을 넣으면 최애별로 나눠 보여 드려요'}</div>`;

    return `<div class="lg-toolbar">
        <div class="lg-period" role="group" aria-label="기간">
          <button type="button" data-lgperiod="month" class="${L.period === 'month' ? 'on' : ''}">이번 달</button>
          <button type="button" data-lgperiod="year" class="${L.period === 'year' ? 'on' : ''}">올해</button>
          <button type="button" data-lgperiod="all" class="${L.period === 'all' ? 'on' : ''}">전체</button>
        </div>
        <button type="button" class="lg-filter-btn${L.filterOpen ? ' on' : ''}" id="lgFilterBtn">필터${activeFilters ? `<i>${activeFilters}</i>` : ''}<span class="lg-far">▾</span></button>
      </div>
      ${filterPanel}
      <div class="lg-card">
        <div class="lg-card-top">
          <span>${esc(lgPeriodLabel())} ${L.net ? '순지출' : '지출'}${L.byUnit ? ' · 유닛별' : ''}</span>
          <div class="lg-cur" role="group" aria-label="통화 바꾸기">
            ${LC.CUR.map(c => `<button type="button" data-lgcur="${c}" class="${lgCur() === c ? 'on' : ''}" aria-pressed="${lgCur() === c}" aria-label="${c === 'JPY' ? '엔화' : c === 'KRW' ? '원화' : '달러'}">${LC.SYMBOL[c]}</button>`).join('')}
          </div>
        </div>
        <div class="lg-total">${esc(lgMoney(total))}</div>
        <div class="lg-total-sub">약 ${esc(LC.money(lgOther(both), lgOtherCur()))} · ${entries.length}건</div>
        ${donut}
      </div>
      ${lgCommonBarHtml()}
      <div class="lg-list-sec">
        <div class="lg-list-head"><h3>${esc(head)}</h3><span>${L.byUnit ? '라이버를 유닛으로 묶었어요' : '지출순'}</span></div>
        <div class="lg-rows">${list}</div>
      </div>`;
  }

  function lgDonutSvg(rows, total, other){
    const arcs = LC.donut(rows);
    const C = 2 * Math.PI * 46;
    let svg = '';
    arcs.forEach(a => {
      const len = (a.end - a.start) * C;
      const gap = a.pct >= 4 ? Math.min(2.4, len * 0.14) : 0;
      const dash = Math.max(0.6, len - gap);
      svg += `<circle cx="60" cy="60" r="46" fill="none" stroke="${esc(lgLiverInfo(a.key).color)}" stroke-width="17"
        stroke-dasharray="${dash.toFixed(2)} ${(C - dash).toFixed(2)}"
        stroke-dashoffset="${(-a.start * C).toFixed(2)}" transform="rotate(-90 60 60)"/>`;
    });
    return `<div class="lg-donut">
      <svg viewBox="0 0 120 120" role="img" aria-label="최애별 지출 비율">
        <circle cx="60" cy="60" r="46" fill="none" stroke="var(--bg2)" stroke-width="17"/>
        ${svg}
      </svg>
      <div class="lg-donut-mid">
        <span>${arcs.length}명 합산</span>
        <b>${esc(LC.shortAmount(total, lgCur()))}</b>
      </div>
    </div>`;
  }

  function lgRowHtml(r, total, otherTotal){
    const info = lgLiverInfo(r.key);
    const pct = total > 0 ? (Math.max(0, r.value) / total) * 100 : 0;
    const open = S.ledger.openBucket !== null && S.ledger.openBucket !== undefined && S.ledger.openBucket === r.key;
    const otherCur = lgOtherCur();
    const approx = total > 0 ? otherTotal * (Math.max(0, r.value) / total) : 0;
    const av = `<i style="background:${esc(info.color)}">${esc((info.name || '?').slice(0, 1))}</i>` +
      (info.avatar ? `<img src="${esc(info.avatar)}" alt="" referrerpolicy="no-referrer" onerror="if(!this.dataset.r){this.dataset.r=1;setTimeout(()=>{this.src=this.src},600)}else{this.style.display='none'}">` : '');
    /* 상세 내역은 이 행(라이버·유닛)의 몫만 보여 준다 — 예전에는 기록 총액이 그대로 찍혔다.
       라이버별이면 그 라이버의 몫(직접 입력했으면 직접 넣은 금액), 유닛별이면 유닛에 든 라이버 몫의 합.
       칸을 누르면 여는 수정 시트는 원래 입력한 총액을 그대로 연다(data-lgedit). */
    let detail = '';
    if (open) {
      const valueOf = e => LC.valueIn(e, lgCur());
      const lines = r.entries.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || b.id || '').localeCompare(String(a.createdAt || a.id || ''))).map(e => {
        const n = e.livers.length;
        const shares = LC.liverShares(e, valueOf);
        const extras = LC.extraValueIn(e, lgCur(), {excludeShipping: S.ledger.noShip});
        let value = 0;
        let inUnit = 0;
        if (r.key === LC.COMMON_KEY) {
          /* 공통 굿즈 (미분류) — 본품 + 부대비용 합계를 그대로 한 줄에 */
          value = valueOf(e) + extras.total;
        } else if (r.key === '') {
          /* 기타 — 라이버 없는 본품 + 모든 부대비용(배송비·수수료)이 여기로 온다 */
          value = (n ? 0 : valueOf(e)) + extras.total;
        } else {
          shares.forEach(s => {
            const k = S.ledger.byUnit ? lgUnitKey(s.key) : lgCanonKey(s.key);
            if (k === r.key) { value += s.value; inUnit++; }
          });
        }
        const frac = n && inUnit ? (S.ledger.byUnit ? inUnit / n : 1 / n) : 1;
        return {e, n, inUnit, frac, split: !!e.splits, value, extras};
      });
      const shown = lines.map(l => Math.round(l.value));
      /* 반올림 오차는 금액이 가장 큰 지출 줄에 모아 — 지출 합(또는 순지출)이 행 금액과 정확히 맞는다 */
      const saleSum = lines.reduce((a, l, i) => a + (l.e.kind === 'sale' ? shown[i] : 0), 0);
      const base = lines.reduce((a, l, i) => a + (l.e.kind === 'sale' ? 0 : shown[i]), 0) - (lgMode() === 'net' ? saleSum : 0);
      const gap = Math.round(r.value) - base;
      if (gap && lines.length) {
        let pick = -1;
        lines.forEach((l, i) => {
          if (l.e.kind === 'sale') return;
          if (pick < 0 || Math.abs(shown[i]) > Math.abs(shown[pick])) pick = i;
        });
        if (pick < 0) pick = 0;
        shown[pick] += gap;
      }
      detail = `<div class="lg-detail">${lines.map((l, i) => `
        <button type="button" class="lg-dline" data-lgedit="${esc(l.e.id)}">
          <span class="d">${esc(l.e.date.slice(5).replace('-', '.'))}</span>
          <span class="t">${esc(l.e.title || '이름 없는 기록')}${l.e.kind === 'sale' ? ' <b class="sale">판매</b>' : ''}${!l.split && l.frac < 1 ? ` <i class="lg-share" title="${l.n}명이 나눠 낸 금액">${l.inUnit || 1}/${l.n}</i>` : (l.split ? ' <i class="lg-share" title="직접 입력한 금액">직접</i>' : '')}${l.extras.ship ? ' <i class="lg-share" title="현지·해외 배송비">+배송비</i>' : ''}${l.extras.fee ? ' <i class="lg-share" title="수수료">+수수료</i>' : ''}</span>
          <span class="a">${esc((l.e.kind === 'sale' ? '-' : '') + LC.money(Math.abs(shown[i]), lgCur()))}</span>
        </button>`).join('')}
        <div class="lg-dmore">${r.count}건${r.value > 0 && r.sale > 0 ? ` · 판매 ${esc(LC.money(r.sale, lgCur()))} 차감` : ''}</div>
      </div>`;
    }
    return `<div class="lg-rblock${open ? ' open' : ''}">
      <button type="button" class="lg-row" data-lgbucket="${esc(r.key)}" aria-expanded="${open}">
        <span class="lg-av">${av}</span>
        <span class="lg-rmain">
          <span class="lg-rname">${esc(info.name)}</span>
          <span class="lg-rsub">약 ${esc(LC.money(approx, otherCur))} · ${r.count}건</span>
          <span class="lg-gauge"><i style="width:${Math.max(2, Math.min(100, pct)).toFixed(1)}%;background:${esc(info.color)}"></i></span>
        </span>
        <span class="lg-ramt">
          <b>${esc(lgMoney(r.value))}</b>
          <em>${pct > 0 && pct < 1 ? '&lt;1' : Math.round(pct)}%</em>
        </span>
      </button>
      ${detail}
    </div>`;
  }

  /* ② 달력 보기 — 뼈대(#lgCalInner)는 그대로 두고 내용만 갈아끼운다.
     스와이프가 transform 을 걸어 둔 요소가 사라지지 않아서 반쯤 밀린 채 멈추지 않는다. */
  function lgCalShellHtml(){
    return `<div class="lg-cal-sticky-scope"><div class="lg-cal-head">
        <div class="lg-mnav">
          <button type="button" class="ym-btn" id="lgPrevM" aria-label="이전">‹</button>
          <button type="button" class="lg-ym" id="lgYmBtn" aria-label="연·월 선택"><b id="lgYmLabel"></b></button>
          <button type="button" class="ym-btn" id="lgNextM" aria-label="다음">›</button>
          <div class="seg zoom-pill lg-zoom" id="lgZoomSeg" role="group" aria-label="월 보기 · 연 보기">
            <button type="button" class="mode-btn" data-lgzoom="month" aria-pressed="true">月</button>
            <button type="button" class="mode-btn" data-lgzoom="year" aria-pressed="false">年</button>
          </div>
        </div>
        <div class="lg-cal-sub">
          <span class="lg-cal-total" id="lgCalTotal"></span>
          <button type="button" class="lg-cpill" id="lgCommonPill" aria-label="미분류 공통 굿즈" hidden></button>
          <button type="button" class="lg-ship" id="lgShipBtn" aria-label="배송 대기" hidden></button>
        </div>
      </div>
      <div class="lg-calbox" id="lgCalBox"><div id="lgCalInner" class="lg-cal"></div></div>
      <div class="lg-cal-foot"><span id="lgTodayLegend"></span></div></div>
      <div id="lgDayBox"></div>`;
  }

  /* 달력 쪽이 보는 목록 — '배송비 제외' 를 켜면 배송비 건을 빼고 센다 */
  function lgCalEntries(){
    return S.ledger.noShip ? ledgerEntries.filter(e => !LC.isShipEntry(e)) : ledgerEntries;
  }
  /* 헤더·배송 줄·달력 본체·그날 내역을 한 번에 맞춘다 (DOM 은 유지) */
  function renderLedgerCal(){
    const inner = $('lgCalInner');
    if (!inner) return;
    const L = S.ledger;
    const yearView = L.lgZoom === 'year';
    const ym = L.calMonth;
    const year = String(ym).slice(0, 4);

    inner.className = yearView ? 'lg-year' : 'lg-cal';
    inner.innerHTML = yearView ? lgYearHtml(year) : lgMonthHtml();

    const label = $('lgYmLabel');
    if (label) label.textContent = yearView ? `${year}년` : String(ym).replace('-', '.');
    const ymBtn = $('lgYmBtn');
    if (ymBtn) ymBtn.setAttribute('aria-label', yearView ? `${year}년 — 연·월 선택` : `${String(ym).replace('-', '.')} — 연·월 선택`);

    const seg = $('lgZoomSeg');
    if (seg) seg.querySelectorAll('[data-lgzoom]').forEach(b => {
      const on = b.dataset.lgzoom === (yearView ? 'year' : 'month');
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    /* 달력 아래 범례의 '오늘' 자리 — 이번 달(연 보기면 올해)을 보고 있으면 조용한 `● 오늘`,
       다른 달·해로 넘어가면 같은 자리가 `↺ 오늘` 돌아가기 버튼으로 바뀐다(v125 — 연월 바 슬롯 제거). */
    const todayLegend = $('lgTodayLegend');
    if (todayLegend) {
      const atNow = yearView ? year === TODAY.slice(0, 4) : ym === TODAY.slice(0, 7);
      todayLegend.innerHTML = atNow
        ? `<span class="lg-today-now" aria-hidden="true"><i></i>오늘</span>`
        : `<button type="button" class="lg-today on" id="lgTodayBtn" aria-label="오늘로 돌아오기" title="오늘로 돌아오기"><span class="lg-today-ico" aria-hidden="true">↺</span>오늘</button>`;
    }

    const totalEl = $('lgCalTotal');
    if (totalEl) {
      const scope = lgCalEntries().filter(e => e.date && (yearView ? String(e.date).slice(0, 4) === year : String(e.date).slice(0, 7) === ym));
      const sum = LC.sums(scope, lgValue, 'net').total;
      totalEl.innerHTML = `${yearView ? esc(year + '년') : Number(ym.slice(5, 7)) + '월'} 합계 <b>${esc(lgMoney(sum))}</b>`;
    }

    /* 월 합계 오른쪽의 작은 '미분류 N' 알약 — 미분류 건이 있을 때만 */
    const cPill = $('lgCommonPill');
    if (cPill) {
      const todo = lgCommonUnassigned();
      cPill.hidden = !todo.length;
      cPill.innerHTML = todo.length ? `미분류 <b>${todo.length}</b>` : '';
      cPill.setAttribute('aria-label', `미분류 공통 굿즈 ${todo.length}건 — 분류하기`);
      cPill.title = '공통 굿즈 분류하기';
    }

    const shipBtn = $('lgShipBtn');
    if (shipBtn) {
      /* 작은 플랫 트럭 + 숫자만 — 달력 헤더 줄에 붙어 한 줄을 차지하지 않는다 */
      const pending = LC.pendingShipments(ledgerEntries);
      shipBtn.hidden = !pending.length;
      shipBtn.className = 'lg-ship' + (pending.length ? ' on' : '');
      shipBtn.innerHTML = TRUCK_ICON + `<b>${pending.length}</b>`;
      shipBtn.setAttribute('aria-label', `배송 대기 ${pending.length}건 — 발송 예정 굿즈 열기`);
      shipBtn.title = '발송 예정 굿즈';
    }

    const dayBox = $('lgDayBox');
    if (dayBox) dayBox.innerHTML = yearView ? '' : lgDayHtml();
  }

  /* 월 보기 — 날짜 칸(금액·라이버 색 점) */
  function lgMonthHtml(){
    const L = S.ledger;
    const ym = L.calMonth;
    const grid = LC.monthGrid(ym);
    const dm = LC.dayMap(lgCalEntries(), lgValue);
    const day = L.day && L.day.slice(0, 7) === ym ? L.day : '';
    const dow = ['일', '월', '화', '수', '목', '금', '토'];

    const cells = grid.map(ds => {
      if (!ds) return '<span class="lg-cell out"></span>';
      const info = dm[ds];
      const val = info ? info.value : 0;
      const dots = info ? lgDayDots(info.entries) : '';
      const cls = ['lg-cell'];
      if (ds === TODAY) cls.push('today');
      if (ds === day) cls.push('sel');
      if (val) cls.push('has');
      return `<button type="button" class="${cls.join(' ')}" data-lgdate="${ds}" aria-label="${ds}">
        <span class="d">${Number(ds.slice(8, 10))}</span>
        ${val ? `<span class="amt${val < 0 ? ' neg' : ''}">${esc(LC.shortAmount(val, lgCur()))}</span>` : ''}
        ${dots ? `<span class="dots">${dots}</span>` : ''}
      </button>`;
    }).join('');

    return `<div class="lg-dow">${dow.map((d, i) => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${d}</span>`).join('')}</div>
      <div class="lg-grid">${cells}</div>`;
  }

  /* 연 보기 — 12개월 잔디 히트맵(지출액에 따라 농도). 월 이름 → 그 달, 칸 → 그날 */
  function lgYearHtml(year){
    const L = S.ledger;
    const dm = LC.dayMap(lgCalEntries(), lgValue);
    let peak = 0;
    Object.keys(dm).forEach(ds => {
      if (ds.slice(0, 4) !== year) return;
      peak = Math.max(peak, Math.max(0, dm[ds].value));
    });
    const shade = val => {
      if (!(val > 0)) return '';
      const ratio = peak > 0 ? val / peak : 0;
      const pct = ratio >= 0.62 ? 100 : ratio >= 0.32 ? 72 : ratio >= 0.12 ? 44 : 26;
      return `background:color-mix(in srgb,var(--accent) ${pct}%,transparent)`;
    };
    let h = '<div class="grass-months">';
    for (let m = 1; m <= 12; m++) {
      const mk = `${year}-${LC.pad2(m)}`;
      const lead = new Date(Number(year), m - 1, 1).getDay();
      const last = new Date(Number(year), m, 0).getDate();
      let cells = '', total = 0;
      for (let i = 0; i < lead; i++) cells += '<div class="g-cell empty"></div>';
      for (let d = 1; d <= last; d++) {
        const ds = `${mk}-${LC.pad2(d)}`;
        const info = dm[ds];
        const val = info ? Math.max(0, info.value) : 0;
        total += val;
        const cls = ['g-cell'];
        if (ds === TODAY) cls.push('today');
        const tip = `${Number(m)}월 ${d}일 · ${info ? info.count + '건 ' + LC.money(info.value, lgCur()) : '기록 없음'}`;
        cells += `<div class="${cls.join(' ')}" data-lgyday="${ds}" style="${shade(val)}" title="${esc(tip)}" aria-label="${esc(tip)}"></div>`;
      }
      h += `<div class="gm-card"><div class="gm-title" data-lgym="${mk}" role="button" tabindex="0" aria-label="${year}년 ${m}월 달력 열기">${m}월<i class="gm-go" aria-hidden="true">›</i><span>${total ? esc(LC.shortAmount(total, lgCur())) : ''}</span></div><div class="gm-grid">${cells}</div></div>`;
    }
    h += '</div>';
    h += `<div class="grass-legend"><span>칸을 누르면 그날 지출 · 월 이름을 누르면 그 달 달력</span>` +
      `<div class="grass-scale">적음 <i style="background:var(--line)"></i>` +
      `<i style="background:color-mix(in srgb,var(--accent) 44%,transparent)"></i>` +
      `<i style="background:color-mix(in srgb,var(--accent) 72%,transparent)"></i>` +
      `<i style="background:var(--accent)"></i> 많음</div></div>`;
    return h;
  }

  /* 그날 내역 — 월 보기 아래 */
  function lgDayHtml(){
    const L = S.ledger;
    const ym = L.calMonth;
    const day = L.day && L.day.slice(0, 7) === ym ? L.day : '';
    if (!day) return '<div class="lg-day-hint">날짜를 누르면 그날 내역이 열려요</div>';
    const dm = LC.dayMap(lgCalEntries(), lgValue);
    const dayEntries = dm[day] ? dm[day].entries.slice().sort((a, b) => String(b.createdAt || b.id).localeCompare(String(a.createdAt || a.id))) : [];
    const dow = ['일', '월', '화', '수', '목', '금', '토'];
    const dayLabel = `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일 (${dow[new Date(day + 'T00:00:00').getDay()]})`;
    const cards = dayEntries.length ? dayEntries.map(e => lgEntryCardHtml(e)).join('') : '<div class="lg-empty-row">이 날은 기록이 없어요</div>';
    const sum = dayEntries.reduce((s, e) => s + (e.kind === 'sale' ? -1 : 1) * lgValue(e), 0);
    return `<div class="lg-day">
        <div class="lg-day-head"><b>${esc(dayLabel)} 내역</b><span>${dayEntries.length}건 · ${esc(lgMoney(sum))}</span></div>
        ${cards}
        <button type="button" class="lg-add-date" data-lgadd="${esc(day)}">＋ 이 날짜에 지출 추가</button>
      </div>`;
  }

  /* 스와이프/화살표로 넘긴 뒤 남은 인라인 스타일을 지운다 */
  function clearLgSlide(){
    const el = $('lgCalInner');
    if (!el) return;
    el.style.transition = '';
    el.style.transform = '';
    el.style.opacity = '';
    el.style.willChange = '';
  }


  function lgDayDots(entries){
    const seen = [];
    /* 미분류 유닛 공통 굿즈는 회색 점 하나 — 어느 라이버 색도 아직 없다 */
    if (entries.some(e => e.unassignedCommon)) seen.push('');
    entries.forEach(e => {
      (e.livers.length ? e.livers : ['']).forEach(k => {
        if (seen.length >= 4 || seen.includes(k)) return;
        seen.push(k);
      });
    });
    return seen.map(k => `<i style="background:${esc(lgLiverInfo(k).color)}"></i>`).join('');
  }

  function lgEntryCardHtml(e){
    const isCommon = !!e.unassignedCommon;
    const cUnit = isCommon ? lgCommonUnitInfo(e).label : '';
    const info = isCommon ? '' : e.livers.map(k => lgLiverInfo(k).name).filter(Boolean).join(' · ');
    const ship = e.shipMonth ? ` · ${e.shipMonth} 발송${e.arrived ? ' (도착)' : ''}` : '';
    /* 부대비용은 필터에 따라 — '배송비 제외'면 배송비 몫을 빼고 수수료만 보여 준다 */
    const exAll = LC.extraValueIn(e, lgCur(), {excludeShipping: false});
    const ex = LC.extraValueIn(e, lgCur(), {excludeShipping: S.ledger.noShip});
    const sub = isCommon
      ? [cUnit, ship].filter(Boolean).join('')
      : [info, ship].filter(Boolean).join('');
    const costBits = [];
    if (exAll.ship) costBits.push(`배송비 ${esc(LC.money(exAll.ship, lgCur()))}`);
    if (exAll.fee) costBits.push(`수수료 ${esc(LC.money(exAll.fee, lgCur()))}`);
    const costLine = costBits.length
      ? `본품 ${esc(LC.money(LC.valueIn(e, lgCur()), lgCur()))} + ${costBits.join(' + ')}${S.ledger.noShip && exAll.ship ? ' (합계에서 제외)' : ''}`
      : '';
    const amt = (e.kind === 'sale' ? '-' : '') + lgMoney(LC.valueIn(e, lgCur()) + ex.total);
    return `<div class="lg-entry${e.kind === 'sale' ? ' sale' : ''}">
      <div class="lg-e-top">
        ${e.place ? `<span class="lg-tag">${esc(e.place)}</span>` : ''}
        ${e.category ? `<span class="lg-tag cat">${esc(e.category)}</span>` : ''}
        ${isCommon ? '<span class="lg-tag common">유닛 공통 (미분류)</span>' : ''}
        ${e.kind === 'sale' ? '<span class="lg-tag sale">판매</span>' : ''}
        ${e.localShipping || e.intlShipping ? '<span class="lg-tag cost">+배송비</span>' : ''}
        ${e.fee ? '<span class="lg-tag cost">+수수료</span>' : ''}
        ${e.orderNo ? `<span class="lg-oid">주문 ${esc(e.orderNo)}</span>` : ''}
      </div>
      <div class="lg-e-title">${esc(e.title || '이름 없는 기록')}</div>
      ${sub ? `<div class="lg-e-sub">${esc(sub)}</div>` : ''}
      ${costLine ? `<div class="lg-e-cost">${costLine}</div>` : ''}
      <div class="lg-e-foot">
        <span>${e.groupTotal ? `공구 총 ${esc(LC.money(lgConvert(e.groupTotal, e.cur), lgCur()))} 중 내가 낸 금액` : (e.note ? esc(e.note) : '')}</span>
        <b>${esc(amt)}</b>
      </div>
      <div class="lg-e-act">
        ${isCommon ? `<button type="button" class="classify" data-lgclass="${esc(e.id)}">분류하기</button>` : ''}
        <button type="button" data-lgedit="${esc(e.id)}">수정</button>
        <button type="button" data-lgdel="${esc(e.id)}" class="del">삭제</button>
      </div>
    </div>`;
  }

  /* ── 이벤트 연결 ─────────────────────────────────────── */
  function bindLedgerPage(el){
    el.onclick = e => {
      const t = e.target.closest('button, [data-lgview], [data-lgym], [data-lgyday]');
      if (!t || !el.contains(t)) return;
      if (t.dataset.lgview) { S.ledger.view = t.dataset.lgview; rerenderLedger(); return; }
      if (t.dataset.lgperiod) { S.ledger.period = t.dataset.lgperiod; rerenderLedger(); return; }
      if (t.id === 'lgFilterBtn') { S.ledger.filterOpen = !S.ledger.filterOpen; rerenderLedger(); return; }
      if (t.dataset.lgmode) { S.ledger.net = t.dataset.lgmode === 'net'; rerenderLedger(); return; }
      if (t.dataset.lgby) { S.ledger.byUnit = t.dataset.lgby === 'unit'; S.ledger.openBucket = null; rerenderLedger(); return; }
      if (t.dataset.lgnoship !== undefined) { S.ledger.noShip = !S.ledger.noShip; rerenderLedger(); return; }
      if (t.dataset.lgcat !== undefined) {
        const c = t.dataset.lgcat;
        S.ledger.cats = S.ledger.cats.includes(c) ? S.ledger.cats.filter(x => x !== c) : S.ledger.cats.concat(c);
        rerenderLedger(); return;
      }
      if (t.dataset.lgplace !== undefined) {
        const p = t.dataset.lgplace;
        S.ledger.places = S.ledger.places.includes(p) ? S.ledger.places.filter(x => x !== p) : S.ledger.places.concat(p);
        rerenderLedger(); return;
      }
      if (t.dataset.lgcur) {
        if (!LC.CUR.includes(t.dataset.lgcur) || t.dataset.lgcur === lgCur()) return;
        S.ledger.cur = t.dataset.lgcur; rerenderLedger(); return;
      }
      if (t.dataset.lgbucket !== undefined) {
        const k = t.dataset.lgbucket;
        S.ledger.openBucket = S.ledger.openBucket === k ? null : k;   /* 기타('')가 닫힘(null)과 섞이지 않게 */
        rerenderLedger(); return;
      }
      if (t.id === 'lgAddTop') { openLedgerSheet(null, S.ledger.view === 'calendar' ? (S.ledger.day || TODAY) : TODAY); return; }
      if (t.id === 'lgCommonBtn' || t.id === 'lgCommonPill') { openCommonClassSheet(); return; }
      if (t.dataset.lgclass) { openCommonClassSheet(t.dataset.lgclass); return; }
      if (t.dataset.lgdate) {
        S.ledger.day = S.ledger.day === t.dataset.lgdate ? '' : t.dataset.lgdate;
        saveLedgerView(); renderLedgerCal(); return;
      }
      /* 연 보기의 날짜 칸 → 그날이 열린 월 보기로 */
      if (t.dataset.lgyday) {
        const ds = t.dataset.lgyday;
        S.ledger.calMonth = ds.slice(0, 7);
        S.ledger.day = ds;
        S.ledger.lgZoom = 'month';
        saveLedgerView(); clearLgSlide(); renderLedgerCal(); return;
      }
      /* 연 보기의 '3월 ›' → 그 달 월 보기로 */
      if (t.dataset.lgym) {
        S.ledger.calMonth = t.dataset.lgym;
        S.ledger.day = '';
        S.ledger.lgZoom = 'month';
        saveLedgerView(); clearLgSlide(); renderLedgerCal(); return;
      }
      if (t.dataset.lgzoom) {
        const z = t.dataset.lgzoom === 'year' ? 'year' : 'month';
        if (z === S.ledger.lgZoom) return;
        S.ledger.lgZoom = z;
        S.ledger.day = '';
        saveLedgerView(); clearLgSlide(); renderLedgerCal(); return;
      }
      if (t.id === 'lgYmBtn') { openLgYmPicker(); return; }
      if (t.id === 'lgPrevM' || t.id === 'lgNextM') {
        const step = (S.ledger.lgZoom === 'year' ? 12 : 1) * (t.id === 'lgNextM' ? 1 : -1);
        S.ledger.calMonth = LC.addMonth(S.ledger.calMonth, step);
        S.ledger.day = '';
        saveLedgerView(); clearLgSlide(); renderLedgerCal(); return;
      }
      /* '오늘' — 보고 있던 배율(月·年)은 그대로 두고 오늘이 속한 달·해로 돌아가 오늘을 고른다 */
      if (t.id === 'lgTodayBtn') {
        S.ledger.calMonth = TODAY.slice(0, 7);
        S.ledger.day = TODAY;
        saveLedgerView(); clearLgSlide(); renderLedgerCal(); return;
      }
      if (t.id === 'lgShipBtn') { openShipSheet(); return; }
      if (t.dataset.lgadd) { openLedgerSheet(null, t.dataset.lgadd); return; }
      if (t.dataset.lgedit) { const rec = ledgerEntries.find(x => x.id === t.dataset.lgedit); if (rec) openLedgerSheet(rec); return; }
      if (t.dataset.lgdel) { removeLedgerEntry(t.dataset.lgdel, t); return; }
    };
    /* 연 보기 월 카드는 div 라서 Enter/Space 로도 열리게 */
    el.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const t = e.target.closest && e.target.closest('[data-lgym]');
      if (!t || !el.contains(t)) return;
      e.preventDefault();
      t.click();
    };
  }

  function removeLedgerEntry(id, btn){
    if (!id) return;
    if (btn && btn.dataset.armed !== '1') {
      btn.dataset.armed = '1';
      btn.textContent = '한 번 더';
      btn.style.color = 'var(--sun)';
      setTimeout(() => { if (btn.isConnected) { btn.dataset.armed = ''; btn.textContent = '삭제'; btn.style.color = ''; } }, 3200);
      return;
    }
    ledgerEntries = ledgerEntries.filter(e => e.id !== id);
    const gone = ledgerMeta.gone || (ledgerMeta.gone = {});
    gone[id] = new Date().toISOString();                 // 다른 기기가 옛 사본으로 되살리지 않게
    ledgerMeta.deletedLedgerIds = Object.keys(gone);
    saveLedger();
    if (S.ledger.openBucket !== null && S.ledger.openBucket !== undefined) {
      const still = ledgerEntries.some(e => (e.livers.includes(S.ledger.openBucket)
        || (!e.livers.length && !e.unassignedCommon && S.ledger.openBucket === '')
        || (e.unassignedCommon && S.ledger.openBucket === LC.COMMON_KEY)));
      if (!still) S.ledger.openBucket = null;
    }
    renderLedgerPage();
    toast('기록을 지웠어요');
  }

  /* ── 지출/판매 입력 시트 ─────────────────────────────── */
  function openLedgerSheet(entry, presetDate){
    if (!sheetBody) return;
    const nowIso = new Date().toISOString();
    const d = entry ? Object.assign({}, entry) : {
      id: '', date: presetDate || TODAY, title: '', amount: '', cur: lgCur(),
      rate: lgRateFor(presetDate || TODAY) || LC.DEFAULT_JPY_KRW,
      usdRate: lgUsdRateFor(presetDate || TODAY) || LC.DEFAULT_USD_KRW,
      kind: 'expense', livers: [], category: '굿즈', place: '',
      shipMonth: '', arrived: false, note: '', orderNo: '', groupTotal: 0,
      unassignedCommon: false, commonUnit: '',
      createdAt: '', updatedAt: ''
    };
    d.livers = Array.isArray(d.livers) ? d.livers.slice() : [];
    if (!(Number(d.usdRate) > 0)) d.usdRate = LC.DEFAULT_USD_KRW;
    let rateTouched = !!entry;
    let rateMsg = '';

    const cur = LC.CUR.includes(d.cur) ? d.cur : 'JPY';
    /* 기본 카테고리 칩은 굿즈·보이스·음반·티켓·멤버십 5개 — 배송비류는 위 부대비용 칸과 겹쳐 뺐다.
       예전 기록(현지배송비·해외배송비)을 수정할 때는 그 칩을 하나 더 보여 준다. */
    const catChips = lgCats().filter(c => !LC.SHIP_CATS.includes(c));
    if (d.category && LC.SHIP_CATS.includes(d.category) && !catChips.includes(d.category)) catChips.push(d.category);
    const placeChips = lgPlaces();

    sheetBody.innerHTML =
      sheetHeadHtml(entry ? '지출 수정' : '지출 추가', '') +
      `<div class="lg-form">
        <div class="lg-switch wide" id="lgKind" role="group" aria-label="지출/판매">
          <button type="button" data-kind="expense" class="${d.kind !== 'sale' ? 'on' : ''}">지출</button>
          <button type="button" data-kind="sale" class="${d.kind === 'sale' ? 'on' : ''}">판매 <small>순지출에서 빼요</small></button>
        </div>
        ${entry ? '' : `<div class="lg-paste">
          <button type="button" class="lg-paste-toggle" id="lgPasteToggle" aria-expanded="false" aria-controls="lgPasteBox">주문내역 복붙</button>
          <div class="lg-paste-box" id="lgPasteBox" hidden>
            <textarea id="lgPasteText" class="f-in sm" rows="3" placeholder="주문 메일·결제 내역을 그대로 붙여넣어 주세요"></textarea>
            <div class="lg-paste-act"><span id="lgPasteMsg"></span><button type="button" class="btn-mini" id="lgPasteGo">자동 채우기</button></div>
          </div>
        </div>`}
        <div class="form-row">
          <div class="form-group"><label for="lgDate">날짜</label>
            <input id="lgDate" class="f-in sm" type="date" value="${esc(d.date)}"></div>
          <div class="form-group"><label for="lgAmount">금액</label>
            <div class="lg-amt">
              <div class="lg-cur-sw" id="lgCurSw" role="group" aria-label="통화">
                ${LC.CUR.map(c => `<button type="button" data-cur="${c}" class="${cur === c ? 'on' : ''}" aria-label="${c === 'JPY' ? '엔화' : c === 'KRW' ? '원화' : '달러'}">${LC.SYMBOL[c]}</button>`).join('')}
              </div>
              <input id="lgAmount" class="f-in sm" type="number" inputmode="decimal" min="0" step="1" placeholder="0" value="${d.amount === '' ? '' : esc(String(d.amount))}">
            </div>
          </div>
        </div>
        <div class="form-group"><label for="lgTitle">품목</label>
          <input id="lgTitle" class="f-in sm" type="text" value="${esc(d.title || '')}" placeholder="예: 니지타운 마스코트 3종" enterkeyhint="done"></div>

        <div class="lg-shipfee" id="lgShipFee" aria-label="부대비용 (선택)">
          <div class="fee">
            <span class="fee-lbl">현지배송</span>
            <div class="fee-in">
              <input id="lgShipFeeLocal" class="f-in sm" type="number" inputmode="decimal" min="0" step="1" placeholder="0" aria-label="현지배송비"
                value="${d.localShipping ? esc(String(d.localShipping.amount)) : ''}">
              <button type="button" class="curbtn" data-feecur="local" aria-label="현지배송비 통화">${LC.SYMBOL[(d.localShipping && d.localShipping.currency) || 'JPY'] || '¥'}</button>
            </div>
          </div>
          <div class="fee">
            <span class="fee-lbl">해외배송</span>
            <div class="fee-in">
              <input id="lgShipFeeIntl" class="f-in sm" type="number" inputmode="decimal" min="0" step="1" placeholder="0" aria-label="해외배송비"
                value="${d.intlShipping ? esc(String(d.intlShipping.amount)) : ''}">
              <button type="button" class="curbtn" data-feecur="intl" aria-label="해외배송비 통화">${LC.SYMBOL[(d.intlShipping && d.intlShipping.currency) || 'USD'] || '$'}</button>
            </div>
          </div>
          <div class="fee">
            <span class="fee-lbl">수수료</span>
            <div class="fee-in">
              <input id="lgShipFeeFee" class="f-in sm" type="number" inputmode="decimal" min="0" step="1" placeholder="0" aria-label="수수료"
                value="${d.fee ? esc(String(d.fee.amount)) : ''}">
              <button type="button" class="curbtn" data-feecur="fee" aria-label="수수료 통화">${LC.SYMBOL[(d.fee && d.fee.currency) || cur] || '¥'}</button>
            </div>
          </div>
        </div>

        <div class="form-group">
          <div class="fg-head"><label>라이버</label>
            <div class="lg-splitmode" id="lgSplitMode" role="group" aria-label="나누는 방법" hidden>
              <button type="button" data-splitmode="even">1/N</button>
              <button type="button" data-splitmode="manual">직접 입력</button>
            </div>
          </div>
          <div class="cf-chips" id="lgLvSel"></div>
          <div class="lg-splitbox" id="lgSplitBox" hidden></div>
          <div class="lg-lv-search">
            <input id="lgLvSearch" class="f-in sm" type="text" placeholder="라이버 이름 검색 (예: 마나 · 히바리)" autocomplete="off">
            <div class="lg-lv-list" id="lgLvList"></div>
          </div>
          <div class="lg-lv-new" id="lgLvNewBox" hidden>
            <input id="lgLvNewName" class="f-in sm" type="text" placeholder="라이버 이름">
            <input id="lgLvNewColor" type="color" value="${esc(paletteColor('new'))}" aria-label="라이버 색">
            <button type="button" id="lgLvNewSave" class="cc-btn yes">추가</button>
            <button type="button" id="lgLvNewCancel" class="cc-btn">✕</button>
          </div>
        </div>

        <div class="form-group"><label>카테고리</label>
          <div class="lg-chips" id="lgCatChips">
            ${catChips.map(c => `<button type="button" class="cpill ${d.category === c ? 'on' : ''}" data-cat-v="${esc(c)}">${esc(c)}</button>`).join('')}
            <button type="button" class="cpill lg-chip-plus" data-chip-add="cat">＋</button>
          </div>
          <div class="lg-chip-add" id="lgCatAdd" hidden><input class="f-in sm" id="lgCatAddIn" placeholder="카테고리 이름"><button type="button" class="cc-btn yes" data-chip-save="cat">추가</button></div>
        </div>

        <details class="memo-more" id="lgMore"${d.place ? ' open' : ''}>
          <summary>추가 옵션 <span class="mm-sub">구매처 · 공구 · 발송 예정월 · 메모</span></summary>
          <div class="mm-body">
            <div class="form-group"><label>구매처 <span class="fg-opt">비워도 돼요</span></label>
              <div class="lg-chips" id="lgPlaceChips">
                ${placeChips.map(c => `<button type="button" class="cpill ${d.place === c ? 'on' : ''}" data-place-v="${esc(c)}">${esc(c)}</button>`).join('')}
                <button type="button" class="cpill lg-chip-plus" data-chip-add="place">＋</button>
              </div>
              <input id="lgPlaceFree" class="f-in sm lg-place-free" type="text" list="lgPlaceList" autocomplete="off"
                placeholder="직접 입력 (라쿠텐 · 메루카리 · 훗타운 …)" value="${placeChips.includes(d.place) ? '' : esc(d.place || '')}">
              <datalist id="lgPlaceList">${placeChips.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>
              <div class="lg-chip-add" id="lgPlaceAdd" hidden><input class="f-in sm" id="lgPlaceAddIn" placeholder="구매처 이름"><button type="button" class="cc-btn yes" data-chip-save="place">추가</button></div>
            </div>
            <div class="form-group"><label for="lgGroupTotal">공구 총액 <span class="fg-opt">내가 낸 금액만 위에 넣어요</span></label>
              <div class="lg-group">
                <input id="lgGroupTotal" class="f-in sm" type="number" inputmode="decimal" min="0" placeholder="총액" value="${d.groupTotal ? esc(String(d.groupTotal)) : ''}">
                <div class="lg-split" id="lgSplit">
                  <button type="button" data-split="2">1/2</button>
                  <button type="button" data-split="3">1/3</button>
                  <button type="button" data-split="4">1/4</button>
                </div>
              </div>
            </div>
            <div class="form-group"><label>발송 예정월 <span class="fg-opt">수주 굿즈</span></label>
              <div class="lg-ship-row">
                <select id="lgShipMonth" class="f-in sm"></select>
                <div class="lg-ship-parts" id="lgShipParts">
                  ${LC.SHIP_PARTS.map((p, i) => `<button type="button" class="cpill" data-part="${i}">${p}</button>`).join('')}
                  <button type="button" class="cpill" data-part="-1">지움</button>
                </div>
              </div>
            </div>
            <div class="form-group"><label for="lgOrder">주문번호</label>
              <input id="lgOrder" class="f-in sm" type="text" value="${esc(d.orderNo || '')}" placeholder="예: SN000014090965" autocomplete="off"></div>
            <div class="form-group"><label>환율 <span class="fg-opt">자동으로 채워요 · 필요할 때만</span></label>
              <div class="lg-rate" id="lgRateRow">
                <span>1엔 =</span>
                <input id="lgRate" class="f-in sm" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(String(d.rate || LC.DEFAULT_JPY_KRW))}">
                <span>원 ·</span>
                <span>1$ =</span>
                <input id="lgUsdRate" class="f-in sm" type="number" inputmode="decimal" min="0" step="1" value="${esc(String(d.usdRate || LC.DEFAULT_USD_KRW))}">
                <span>원</span>
              </div>
            </div>
            <div class="form-group"><label for="lgNote">메모</label>
              <textarea id="lgNote" class="f-in sm" rows="2" placeholder="한 줄 메모">${esc(d.note || '')}</textarea></div>
          </div>
        </details>

        <div class="cf-actions">
          <button type="button" class="btn-primary" id="lgSave">${entry ? '저장' : '추가'}</button>
          <button type="button" class="btn-sec" id="lgCancel" style="width:auto;padding:0 16px;display:inline-flex;align-items:center;margin-top:0">취소</button>
        </div>
        ${entry ? '<button type="button" class="ed-reset" id="lgDelBtn">이 기록 삭제</button>' : ''}
      </div>`;

    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
    sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

    const dateIn = $('lgDate'), amtIn = $('lgAmount'), titleIn = $('lgTitle'), rateIn = $('lgRate'), usdRateIn = $('lgUsdRate');
    const rateMsgEl = $('lgRateMsg');
    const setRateMsg = text => { if (rateMsgEl) rateMsgEl.textContent = text; };

    /* 발송 예정월 select — 이번 달부터 18개월 */
    const shipSel = $('lgShipMonth');
    (function fillShip(){
      const parts = LC.parseShipMonth(d.shipMonth);
      const base = new Date();
      let opts = '<option value="">없음</option>';
      for (let i = 0; i < 18; i++) {
        const dd = new Date(base.getFullYear(), base.getMonth() + i, 1);
        const ym = `${dd.getFullYear()}-${LC.pad2(dd.getMonth() + 1)}`;
        opts += `<option value="${ym}"${parts && parts.ym === ym ? ' selected' : ''}>${ym.replace('-', '.')}</option>`;
      }
      shipSel.innerHTML = opts;
      if (parts) {
        if (!shipSel.value) shipSel.value = parts.ym;
        $('lgShipParts').querySelectorAll('[data-part]').forEach(b => {
          b.classList.toggle('on', Number(b.dataset.part) === parts.part);
        });
      }
    })();

    /* ── 주문내역 복붙 — 파서가 읽은 것만 채우고 나머지는 그대로 둔다 ── */
    function paintCurUI(){
      const sw = $('lgCurSw');
      if (sw) sw.querySelectorAll('[data-cur]').forEach(x => x.classList.toggle('on', x.dataset.cur === d.cur));
    }
    function applyPastedOrder(text){
      const msgEl = $('lgPasteMsg');
      const parsed = LC.parseOrderText(text, LIVER_DICT.livers);
      const done = [];
      if (!text.trim()) { if (msgEl) msgEl.textContent = '붙여넣은 내용이 비어 있어요'; return; }
      if (parsed.date) { dateIn.value = parsed.date; done.push('날짜'); }
      if (parsed.cur) { d.cur = parsed.cur; paintCurUI(); }
      if (parsed.amount > 0) { amtIn.value = String(Math.round(parsed.amount * 100) / 100); done.push('금액'); }
      if (parsed.title) { titleIn.value = parsed.title; done.push('품목'); }
      if (parsed.orderNo) { const o = $('lgOrder'); if (o) o.value = parsed.orderNo; done.push('주문번호'); }
      if (parsed.place) {
        const free = $('lgPlaceFree');
        if (chipsPlaceIncludes(parsed.place)) { d.place = parsed.place; if (free) free.value = ''; }
        else { d.place = ''; if (free) free.value = parsed.place; }
        const box = $('lgPlaceChips');
        if (box) box.querySelectorAll('[data-place-v]').forEach(x => x.classList.toggle('on', x.dataset.placeV === d.place));
        const more = $('lgMore');
        if (more) more.open = true;   /* 접혀 있으면 펼쳐서 채운 구매처를 보여 준다 */
        done.push('구매처');
      }
      const feeLocal = $('lgShipFeeLocal'), feeIntl = $('lgShipFeeIntl');
      const shipCur = LC.CUR.includes(parsed.shipCur) ? parsed.shipCur : (LC.CUR.includes(parsed.cur) ? parsed.cur : 'JPY');
      if (parsed.localShip > 0 && feeLocal) { feeLocal.value = String(parsed.localShip); feeCur.local = shipCur; paintFeeCur('local'); done.push('현지배송비'); }
      if (parsed.intlShip > 0 && feeIntl) { feeIntl.value = String(parsed.intlShip); feeCur.intl = shipCur; paintFeeCur('intl'); done.push('해외배송비'); }
      if (parsed.livers && parsed.livers.length) {
        const keys = [];
        parsed.livers.forEach(l => {
          const ch = (S.channels || []).find(c => c && (
            (l.yt && (c.ytChannelId === l.yt || c.channelId === l.yt))
            || normName(c.ja || '') === normName(l.ja || '')
            || normName(c.name || '') === normName(l.ko || '')
          ));
          const key = ch ? ch.id : 'off:' + l.ja;
          if (!keys.includes(key)) keys.push(key);
        });
        d.livers = keys;
        d.splits = null; splitMode = 'even';
        renderLvSel(); renderLvList();
        done.push(`라이버 ${keys.length}명`);
      }
      if (done.length) {
        if (msgEl) msgEl.textContent = `${done.join(' · ')} 채움 — 확인하고 고쳐 주세요`;
        toast('주문내역에서 ' + done.join(' · ') + '을 채웠어요');
        dateIn.dispatchEvent(new Event('change'));
      } else if (msgEl) {
        msgEl.textContent = '읽을 수 있는 항목이 없었어요 — 직접 넣어 주세요';
      }
    }
    function chipsPlaceIncludes(v){
      return lgPlaces().includes(v);
    }
    const pasteToggle = $('lgPasteToggle');
    if (pasteToggle) {
      pasteToggle.onclick = () => {
        const box = $('lgPasteBox');
        const open = box.hidden;
        box.hidden = !open;
        pasteToggle.classList.toggle('on', open);
        pasteToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) { const ta = $('lgPasteText'); if (ta) ta.focus(); }
      };
      $('lgPasteGo').onclick = () => applyPastedOrder($('lgPasteText').value || '');
    }

    /* 라이버 선택 */
    const selBox = $('lgLvSel'), listBox = $('lgLvList'), searchIn = $('lgLvSearch'), newBox = $('lgLvNewBox');
    /* 나누는 방법 — 1/N(균등) 아니면 라이버별 직접 입력. 고른 라이버가 2명 이상일 때만 세그먼트가 뜨다 */
    let splitMode = (d.splits && Object.keys(d.splits).length) ? 'manual' : 'even';
    function splitInputs(){
      const box = $('lgSplitBox');
      return box ? Array.from(box.querySelectorAll('[data-split-in]')) : [];
    }
    /* 처음 열 때·비어 있을 때는 균등 N분할로 채운다 (센트 단위, 나머지는 마지막) */
    function evenSplits(keys, total){
      const out = {};
      const ks = (keys || []).filter(Boolean);
      if (!ks.length) return out;
      const cents = Math.max(0, Math.round((Number(total) || 0) * 100));
      const each = Math.floor(cents / ks.length);
      ks.forEach((k, i) => { out[k] = (i === ks.length - 1 ? cents - each * (ks.length - 1) : each) / 100; });
      return out;
    }
    function readSplitValues(){
      const vals = {};
      let sum = 0;
      splitInputs().forEach(inp => {
        const v = Math.max(0, Math.round((Number(inp.value) || 0) * 100) / 100);
        vals[inp.dataset.splitIn] = v;
        sum += v;
      });
      return {vals, sum: Math.round(sum * 100) / 100};
    }
    function renderSplitFoot(){
      const foot = $('lgSpSum');
      if (!foot) return;
      const amount = Math.abs(Number(amtIn.value) || 0);
      const {sum} = readSplitValues();
      const diff = Math.round((amount - sum) * 100) / 100;
      if (!amount) { foot.textContent = ''; foot.classList.remove('bad'); return; }
      foot.textContent = diff === 0
        ? `합계 ${LC.money(sum, d.cur)}`
        : `합계 ${LC.money(sum, d.cur)} · ${diff > 0 ? '남음' : '넘음'} ${LC.money(Math.abs(diff), d.cur)}`;
      foot.classList.toggle('bad', diff !== 0);
    }
    function renderSplitUI(){
      const seg = $('lgSplitMode'), box = $('lgSplitBox');
      if (!seg || !box) return;
      const many = d.livers.length >= 2;
      seg.hidden = !many;
      if (!many) {
        splitMode = 'even';
        d.splits = null;
        box.hidden = true;
        box.innerHTML = '';
        return;
      }
      seg.querySelectorAll('[data-splitmode]').forEach(b => {
        const on = b.dataset.splitmode === splitMode;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      if (splitMode !== 'manual') {
        d.splits = null;
        box.hidden = true;
        box.innerHTML = '';
        return;
      }
      const amount = Math.abs(Number(amtIn.value) || 0);
      const hasAll = d.splits && d.livers.every(k => d.splits[k] !== undefined);
      const anyVal = d.splits && Object.keys(d.splits).some(k => Number(d.splits[k]) > 0);
      if (!hasAll) d.splits = anyVal ? (LC.fitSplits(d.splits || {}, d.livers, amount) || {}) : evenSplits(d.livers, amount);
      const vals = d.splits;
      box.hidden = false;
      box.innerHTML = d.livers.map(k => {
        const info = lgLiverInfo(k);
        return `<label class="lg-sp-row">
          <span class="nm"><i style="background:${esc(info.color)}"></i>${esc(info.name)}</span>
          <input class="f-in sm" data-split-in="${esc(k)}" type="number" inputmode="decimal" min="0" step="1" value="${vals[k] === undefined ? '' : esc(String(vals[k]))}" aria-label="${esc(info.name)} 금액">
        </label>`;
      }).join('') +
      `<div class="lg-sp-foot"><span id="lgSpSum"></span><button type="button" id="lgSpFix">총액에 맞추기</button></div>`;
      renderSplitFoot();
      const fix = $('lgSpFix');
      if (fix) fix.onclick = () => {
        const {vals: cur} = readSplitValues();
        d.splits = LC.fitSplits(cur, d.livers, Math.abs(Number(amtIn.value) || 0));
        renderSplitUI();
      };
      box.oninput = () => {
        const {vals: cur} = readSplitValues();
        d.splits = cur;
        renderSplitFoot();
      };
    }
    function renderLvSel(){
      if (d.unassignedCommon) {
        /* 유닛 공통 굿즈(나중에 분류)로 고른 상태 — 라이버 칩 대신 이 한 줄 */
        selBox.innerHTML = `<button type="button" class="cf-chip on" data-lv-common-off="1" style="--ch-c:var(--ink3)"><i class="dot" style="background:var(--ink3)"></i>${esc((d.commonUnit || '유닛') + ' 공통 굿즈')}<span class="x">✕</span></button><span class="cf-hint">차트의 공통 굿즈 분류하기에서 나중에 나눠요</span>`;
        renderSplitUI();
        return;
      }
      selBox.innerHTML = d.livers.length
        ? d.livers.map(k => {
            const info = lgLiverInfo(k);
            return `<button type="button" class="cf-chip on" data-lv-off="${esc(k)}" style="--ch-c:${esc(info.color)}"><i class="dot" style="background:${esc(info.color)}"></i>${esc(info.name)}<span class="x">✕</span></button>`;
          }).join('')
        : '<span class="cf-hint">아직 고르지 않았어요 (기타로 들어갑니다)</span>';
      renderSplitUI();
    }
    function lvCandidates(q){
      const nq = normName(q || '');
      const out = [];
      const seen = new Set();
      /* 사전(dictSearch)에서 이미 이름·별칭으로 걸린 후보는 matched 로 넘어와 필터를 건너뛴다.
         ('메챠'로 찾은 히바치 마나처럼 멤버 객체의 이름에는 그 글자가 없어서, 다시 이름으로
          검사하면 100% 탈락하던 버그) */
      const push = c => {
        if (!c || seen.has(c.key)) return;
        const matched = !!c.matched;
        if (!matched && nq && !normName(c.name + ' ' + (c.ja || '') + ' ' + c.key + ' ' + (c.alias || '')).includes(nq)) return;
        seen.add(c.key);
        out.push({key: c.key, name: c.name, ja: c.ja || '', color: c.color, avatar: c.avatar || '',
          blurb: c.blurb || '', sub: c.sub || ''});
      };
      const addChannel = (c, sub, matched) => push({
        key: c.id, name: lgFullName(c), ja: c.ja || '',
        color: normHex(c.color) || paletteColor(c.id), avatar: c.avatar || '',
        blurb: '내 채널', sub: sub || '', alias: tabName(c) + ' ' + shortName(c), matched: !!matched
      });
      /* 사전 라이버 → 이미 켜 둔 내 채널(같은 유튜브 채널이거나 이름이 같다) */
      const myChannelOf = l => {
        if (!l) return null;
        const names = [l.ja, l.ko, l.en].filter(Boolean).map(normName);
        return S.channels.find(c => {
          if (!c || c.id === 'collab' || isSubChannel(c)) return false;
          if (l.yt && (c.ytChannelId === l.yt || c.channelId === l.yt)) return true;
          return [c.name, c.ja, c.alias].filter(Boolean).map(normName).some(n => names.includes(n));
        }) || null;
      };
      const unitOf = l => (l && l.units && l.units.length ? LIVER_DICT.unitByKey.get(l.units[0]) : null);
      if (nq) {
        /* 유닛 이름(로후마오·볼택션)으로 찾으면 맨 위에 '[유닛] 공통 굿즈 (나중에 분류)' — 미분류로 저장 */
        dictSearch(q, 'unit').slice(0, 2).forEach(u => {
          const key = 'commonunit:' + u.key;
          if (seen.has(key)) return;
          seen.add(key);
          out.push({key, name: `${dictLabel(u, true)} 공통 굿즈`, ja: '', color: normHex(u.color) || paletteColor(key),
            avatar: u.avatar || '', blurb: '나중에 분류', sub: '유닛 공통', matched: true, commonUnit: dictLabel(u, true)});
        });
        /* 유닛 이름으로 찾으면 그 유닛 멤버를 맨 위에 — 내 채널 멤버도 함께 */
        dictSearch(q, 'unit').slice(0, 2).forEach(u => {
          const sub = dictLabel(u, true);
          (u.members || []).forEach(k => {
            const l = LIVER_DICT.liverByKey.get(k);
            if (!l || isRetiredLiver(l)) return;
            const mine = myChannelOf(l);
            if (mine) addChannel(mine, sub, true);
            else push({
              key: 'off:' + l.ja, name: l.ko || l.ja, ja: l.ja,
              color: normHex(l.color) || paletteColor(l.key), avatar: l.avatar || '',
              blurb: '니지산지', sub, matched: true
            });
          });
        });
        const chNames = new Set();
        const chYt = new Set();
        S.channels.forEach(c => {
          if (!c) return;
          [c.name, c.ja, SHORT_NAMES[c.id], c.alias].filter(Boolean).forEach(n => chNames.add(normName(n)));
          if (c.ytChannelId) chYt.add(c.ytChannelId);
          if (c.channelId) chYt.add(c.channelId);
        });
        /* 사전(269명)에서 별칭까지 보고 찾는다 — 별칭으로만 걸린 라이버도 빠지지 않게,
           내 채널에 있는 사람은 그 채널로 보여 준다 */
        dictSearch(q, 'liver').forEach(l => {
          if (isRetiredLiver(l)) return;   /* 졸업생은 검색·추가 후보에서 뺀다 */
          const mine = myChannelOf(l);
          if (mine) { addChannel(mine, unitOf(l) ? dictLabel(unitOf(l), true) : '', true); return; }
          if (chYt.has(l.yt) || chNames.has(normName(l.ja)) || chNames.has(normName(l.ko))) return;
          const unit = unitOf(l);
          push({
            key: 'off:' + l.ja, name: l.ko || l.ja, ja: l.ja,
            color: normHex(l.color) || paletteColor(l.key), avatar: l.avatar || '',
            blurb: '니지산지', sub: unit ? dictLabel(unit, true) : '', matched: true
          });
        });
      }
      S.channels.forEach(c => {
        if (!c || c.id === 'collab' || isSubChannel(c)) return;
        addChannel(c, '');
      });
      Object.keys(ledgerMeta.livers || {}).forEach(k => {
        const m = ledgerMeta.livers[k];
        push({key: k, name: m.name || k, ja: m.ja || '', color: normHex(m.color) || paletteColor(k), avatar: m.avatar || '', blurb: '내가 추가'});
      });

      return out.slice(0, 40);
    }
    function renderLvList(){
      const q = searchIn.value;
      const list = lvCandidates(q);
      const rows = list.length
        ? list.map(c => {
            const on = d.livers.includes(c.key);
            return `<button type="button" class="lg-lv${on ? ' on' : ''}${c.commonUnit ? ' lg-lv-common' : ''}" data-lv="${esc(c.key)}"${c.commonUnit ? ` data-cu="${esc(c.commonUnit)}"` : ''}>
              <span class="lg-lv-av"><i style="background:${esc(c.color)}"></i>${c.avatar ? `<img src="${esc(c.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</span>
              <span class="lg-lv-nm">${esc(c.name)}${c.ja || c.sub ? `<small>${esc([c.ja, c.sub].filter(Boolean).join(' · '))}</small>` : ''}</span>
              <span class="lg-lv-ck">${on ? '✓' : ''}</span>
            </button>`;
          }).join('')
        : `<div class="lg-lv-none">'${esc(q)}' 로 찾은 라이버가 없어요.<br>아래 <b>＋ 새 라이버</b>로 이름과 색을 직접 넣어 주세요.</div>`;
      listBox.innerHTML = rows + '<button type="button" class="lg-lv-newbtn" id="lgLvNewToggle">＋ 새 라이버 이름·색으로 추가</button>';
      const nbtn = $('lgLvNewToggle');
      if (nbtn) nbtn.onclick = () => {
        newBox.hidden = false;
        const nm = $('lgLvNewName');
        if (nm) { nm.value = searchIn.value.trim(); nm.focus(); }
      };
    }
    renderLvSel();
    renderLvList();
    listBox.hidden = true;
    /* 검색 결과는 검색창 바로 아래 드롭다운 — 바깥을 누르면 닫힌다 */
    if (lgLvOutside) document.removeEventListener('pointerdown', lgLvOutside, true);
    lgLvOutside = e => {
      if (!searchIn.isConnected) { document.removeEventListener('pointerdown', lgLvOutside, true); return; }
      const t = e.target;
      if (t && t.closest && t.closest('.lg-lv-search')) return;
      listBox.hidden = true;
    };
    document.addEventListener('pointerdown', lgLvOutside, true);

    selBox.onclick = e => {
      if (e.target.closest('[data-lv-common-off]')) {
        d.unassignedCommon = false;
        d.commonUnit = '';
        renderLvSel(); renderLvList();
        return;
      }
      const b = e.target.closest('[data-lv-off]');
      if (!b) return;
      d.livers = d.livers.filter(k => k !== b.dataset.lvOff);
      renderLvSel(); renderLvList();
    };
    listBox.onclick = e => {
      const b = e.target.closest('[data-lv]');
      if (!b) return;
      const k = b.dataset.lv;
      /* '[유닛] 공통 굿즈 (나중에 분류)' — 라이버 대신 미분류로 둔다 */
      if (k.indexOf('commonunit:') === 0) {
        d.unassignedCommon = true;
        d.commonUnit = b.dataset.cu || '';
        d.livers = [];
        d.splits = null;
        searchIn.value = '';
        listBox.hidden = true;
        renderLvSel(); renderLvList();
        return;
      }
      const adding = !d.livers.includes(k);
      if (adding) d.unassignedCommon = false;   /* 라이버를 직접 골랐으면 미분류를 풀린다 */
      d.livers = adding ? d.livers.concat(k) : d.livers.filter(x => x !== k);
      renderLvSel();
      /* 고른 뒤에는 검색어를 비우고 드롭다운을 닫는다 — 아래 칸이 밀리지 않고 칩만 는다 */
      if (adding) { searchIn.value = ''; listBox.hidden = true; }
      renderLvList();
    };
    searchIn.addEventListener('focus', () => { listBox.hidden = false; });
    searchIn.addEventListener('input', () => { listBox.hidden = false; renderLvList(); });
    searchIn.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const first = lvCandidates(searchIn.value)[0];
      if (first) { d.livers = d.livers.includes(first.key) ? d.livers : d.livers.concat(first.key); searchIn.value = ''; renderLvSel(); renderLvList(); }
    });

    /* 나누는 방법 토글 */
    const splitSeg = $('lgSplitMode');
    if (splitSeg) splitSeg.onclick = e => {
      const b = e.target.closest('[data-splitmode]');
      if (!b) return;
      const next = b.dataset.splitmode === 'manual' ? 'manual' : 'even';
      if (next === splitMode) return;
      splitMode = next;
      if (next === 'manual') d.splits = evenSplits(d.livers, Math.abs(Number(amtIn.value) || 0));
      else d.splits = null;
      renderSplitUI();
    };
    /* 금액을 나중에 고치면 직접 입력한 합계 안내도 따라온다 */
    amtIn.addEventListener('input', () => {
      if (splitMode !== 'manual') return;
      const {sum} = readSplitValues();
      if (!sum && Math.abs(Number(amtIn.value) || 0) > 0) {
        d.splits = evenSplits(d.livers, Math.abs(Number(amtIn.value) || 0));
        renderSplitUI();
      } else renderSplitFoot();
    });

    if ($('lgLvNewCancel')) $('lgLvNewCancel').onclick = () => { newBox.hidden = true; };
    if ($('lgLvNewSave')) $('lgLvNewSave').onclick = () => {
      const nm = ($('lgLvNewName').value || '').trim();
      if (!nm) { toast('이름을 적어 주세요'); return; }
      const color = normHex($('lgLvNewColor').value) || paletteColor(nm);
      const key = 'c:' + normName(nm);
      const off = officialAvatarOf(nm);
      ledgerMeta.livers = Object.assign({}, ledgerMeta.livers || {}, {
        [key]: Object.assign({name: nm, color, updatedAt: new Date().toISOString()},
          off ? {ja: off.ja, avatar: off.avatar} : {})
      });
      if (Array.isArray(ledgerMeta.deletedLedgerLivers)) {
        ledgerMeta.deletedLedgerLivers = ledgerMeta.deletedLedgerLivers.filter(x => x !== key);
      }
      saveLedgerMeta(true);
      if (!d.livers.includes(key)) d.livers.push(key);
      newBox.hidden = true;
      searchIn.value = '';
      renderLvSel(); renderLvList();
      toast(`'${nm}' 라이버를 추가했어요`);
    };

    /* 종류·통화·카테고리·구매처 */
    const kindBox = $('lgKind');
    kindBox.onclick = e => {
      const b = e.target.closest('[data-kind]');
      if (!b) return;
      d.kind = b.dataset.kind === 'sale' ? 'sale' : 'expense';
      kindBox.querySelectorAll('[data-kind]').forEach(x => x.classList.toggle('on', x.dataset.kind === d.kind));
    };
    /* 통화 사이 환산 — 엔·원은 rate(원/엔), 달러는 usdRate(원/달러)로 원을 거쳐 간다 */
    function convertCur(amount, from, to){
      if (from === to) return amount;
      const jpyKrw = Number(rateIn.value) || LC.DEFAULT_JPY_KRW;
      const usdKrw = Number(usdRateIn.value) || LC.DEFAULT_USD_KRW;
      return LC.valueIn({amount, cur: from, rate: jpyKrw, usdRate: usdKrw}, to);
    }
    const roundCur = (v, cur) => cur === 'JPY' || cur === 'USD' ? Math.round(v * 100) / 100 : Math.round(v);
    const curSw = $('lgCurSw');
    curSw.onclick = e => {
      const b = e.target.closest('[data-cur]');
      if (!b) return;
      const next = b.dataset.cur;
      if (next === d.cur) return;
      const prevCur = d.cur;
      const amt = Number(amtIn.value) || 0;
      if (amt > 0) amtIn.value = String(roundCur(convertCur(amt, prevCur, next), next));
      /* 직접 입력한 라이버별 금액도 같은 비율로 바꿔 준다 */
      if (d.splits) {
        const sp = {};
        Object.keys(d.splits).forEach(k => {
          sp[k] = roundCur(convertCur(Number(d.splits[k]) || 0, prevCur, next), next);
        });
        d.splits = sp;
        if (splitMode === 'manual') renderSplitUI();
      }
      d.cur = next;
      curSw.querySelectorAll('[data-cur]').forEach(x => x.classList.toggle('on', x.dataset.cur === d.cur));
    };
    /* 부대비용 — 현지배송·해외배송·수수료를 한 주문 안에 함께 담는다. 비워 두면 저장하지 않는다.
       기본은 현지 ¥·해외 $·수수료 본품 통화, 칸 옆 버튼을 누르면 ¥ → ₩ → $ 로 돈다. */
    const feeCur = {
      local: (d.localShipping && d.localShipping.currency) || 'JPY',
      intl: (d.intlShipping && d.intlShipping.currency) || 'USD',
      fee: (d.fee && d.fee.currency) || cur
    };
    const FEE_KEYS = ['local', 'intl', 'fee'];
    function paintFeeCur(which){
      const b = document.querySelector(`[data-feecur="${which}"]`);
      if (b) b.textContent = LC.SYMBOL[feeCur[which]] || '¥';
    }
    document.querySelectorAll('[data-feecur]').forEach(b => {
      b.onclick = () => {
        const which = FEE_KEYS.includes(b.dataset.feecur) ? b.dataset.feecur : 'local';
        feeCur[which] = LC.CUR[(LC.CUR.indexOf(feeCur[which]) + 1) % LC.CUR.length];
        paintFeeCur(which);
      };
    });
    FEE_KEYS.forEach(paintFeeCur);
    const FEE_INPUT = {local: 'lgShipFeeLocal', intl: 'lgShipFeeIntl', fee: 'lgShipFeeFee'};
    function readCosts(){
      const out = {};
      FEE_KEYS.forEach(k => {
        const inp = $(FEE_INPUT[k]);
        const amt = Math.abs(Number((inp || {}).value) || 0);
        if (amt > 0) out[k] = {amount: Math.round(amt * 100) / 100, currency: feeCur[k]};
      });
      return out;
    }

    const catChipBox = $('lgCatChips'), placeChipBox = $('lgPlaceChips');
    catChipBox.onclick = e => {
      const add = e.target.closest('[data-chip-add]');
      if (add) { $('lgCatAdd').hidden = false; $('lgCatAddIn').focus(); return; }
      const b = e.target.closest('[data-cat-v]');
      if (!b) return;
      d.category = b.dataset.catV;
      catChipBox.querySelectorAll('[data-cat-v]').forEach(x => x.classList.toggle('on', x.dataset.catV === d.category));
    };
    placeChipBox.onclick = e => {
      const add = e.target.closest('[data-chip-add]');
      if (add) { $('lgPlaceAdd').hidden = false; $('lgPlaceAddIn').focus(); return; }
      const b = e.target.closest('[data-place-v]');
      if (!b) return;
      d.place = b.dataset.placeV;
      placeChipBox.querySelectorAll('[data-place-v]').forEach(x => x.classList.toggle('on', x.dataset.placeV === d.place));
      const free = $('lgPlaceFree');
      if (free) free.value = '';
    };
    /* 구매처는 참고 기록 — 칩에 없어도 그냥 타이핑해서 넣을 수 있다 */
    const placeFree = $('lgPlaceFree');
    if (placeFree) placeFree.addEventListener('input', () => {
      if (!placeFree.value.trim()) return;
      placeChipBox.querySelectorAll('[data-place-v]').forEach(x => x.classList.remove('on'));
    });
    function addCustomChip(kind, value){
      const v = (value || '').trim();
      if (!v) return;
      if (kind === 'cat') {
        ledgerMeta.categories = (ledgerMeta.categories || []).concat(v).filter((x, i, a) => a.indexOf(x) === i);
        d.category = v;
        saveLedgerMeta(true);
        catChipBox.innerHTML = lgCats().map(c => `<button type="button" class="cpill ${d.category === c ? 'on' : ''}" data-cat-v="${esc(c)}">${esc(c)}</button>`).join('') + '<button type="button" class="cpill lg-chip-plus" data-chip-add="cat">＋</button>';
        $('lgCatAdd').hidden = true;
      } else {
        ledgerMeta.places = (ledgerMeta.places || []).concat(v).filter((x, i, a) => a.indexOf(x) === i);
        d.place = v;
        saveLedgerMeta(true);
        placeChipBox.innerHTML = lgPlaces().map(c => `<button type="button" class="cpill ${d.place === c ? 'on' : ''}" data-place-v="${esc(c)}">${esc(c)}</button>`).join('') + '<button type="button" class="cpill lg-chip-plus" data-chip-add="place">＋</button>';
        $('lgPlaceAdd').hidden = true;
      }
    }
    ['cat', 'place'].forEach(kind => {
      const box = $(kind === 'cat' ? 'lgCatAdd' : 'lgPlaceAdd');
      const btn = box && box.querySelector('[data-chip-save]');
      if (btn) btn.onclick = () => addCustomChip(kind, $(kind === 'cat' ? 'lgCatAddIn' : 'lgPlaceAddIn').value);
    });
    ['lgCatAddIn', 'lgPlaceAddIn'].forEach(id => {
      const inp = $(id);
      if (!inp) return;
      inp.addEventListener('keydown', e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        addCustomChip(id === 'lgCatAddIn' ? 'cat' : 'place', inp.value);
      });
    });

    /* 공구 분배·발송 예정월 */
    $('lgSplit').onclick = e => {
      const b = e.target.closest('[data-split]');
      if (!b) return;
      const n = Number(b.dataset.split);
      const total = Number($('lgGroupTotal').value) || 0;
      if (!(total > 0)) { toast('공구 총액을 먼저 넣어 주세요'); return; }
      const share = d.cur === 'KRW' ? Math.round(total / n) : Math.round(total / n * 100) / 100;
      amtIn.value = String(share);
    };
    $('lgShipParts').onclick = e => {
      const b = e.target.closest('[data-part]');
      if (!b) return;
      const idx = Number(b.dataset.part);
      if (idx < 0) { shipSel.value = ''; d.shipMonth = ''; }
      $('lgShipParts').querySelectorAll('[data-part]').forEach(x => x.classList.toggle('on', Number(x.dataset.part) === idx && idx >= 0));
    };

    /* 환율 */
    async function refreshRate(){
      const date = dateIn.value || TODAY;
      setRateMsg('환율 불러오는 중…');
      const got = await lgFetchRate(date);
      if (got.rate > 0 && !rateTouched) rateIn.value = String(Math.round(got.rate * 100) / 100);
      if (got.usdRate > 0 && !rateTouched) usdRateIn.value = String(Math.round(got.usdRate));
      setRateMsg(got.err ? '환율 못 불러옴 · 직접 고칠 수 있어요' : `${date.replace(/-/g, '.')} 환율`);
    }
    dateIn.addEventListener('change', () => { refreshRate(); });
    rateIn.addEventListener('input', () => { rateTouched = true; });
    usdRateIn.addEventListener('input', () => { rateTouched = true; });
    setRateMsg('1엔 =');
    if (!entry) refreshRate();

    /* 저장 */
    $('lgSave').onclick = () => {
      const date = dateIn.value || TODAY;
      const title = (titleIn.value || '').trim();
      const amount = Math.abs(Number(amtIn.value) || 0);
      const rate = Number(rateIn.value) || LC.DEFAULT_JPY_KRW;
      const usdRate = Number(usdRateIn.value) || LC.DEFAULT_USD_KRW;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('날짜를 골라 주세요'); return; }
      /* 부대비용(현지·해외배송·수수료)만 있는 기록도 저장 — 본품 + 부대비용 합 > 0 이면 된다 */
      const costs = readCosts();
      if (!(amount > 0) && !Object.keys(costs).length) { toast('금액이나 배송비를 넣어 주세요'); return; }
      if (!title) { toast('품목을 적어 주세요'); return; }
      /* 라이버별 직접 입력 — 합계가 총액과 다르면 총액에 맞춰 바로잡고 알린다 */
      let splits = null;
      if (splitMode === 'manual' && d.livers.length >= 2 && amount > 0) {
        const {vals, sum} = readSplitValues();
        if (!(sum > 0)) { toast('라이버별 금액을 넣어 주세요'); return; }
        splits = LC.fitSplits(vals, d.livers, amount);
        if (Math.abs(sum - amount) > 0.005) toast(`합계를 총액 ${LC.money(amount, d.cur)}에 맞췄어요`);
      }
      const freePlace = (($('lgPlaceFree') || {}).value || '').trim();
      const place = freePlace || d.place || '';
      if (freePlace && !lgPlaces().includes(freePlace)) {
        ledgerMeta.places = (ledgerMeta.places || []).concat(freePlace);
        saveLedgerMeta(true);
      }
      const stamp = new Date().toISOString();
      const rec = LC.normEntry({
        id: d.id || LC.newId(),
        date, title, amount, cur: d.cur, rate, usdRate,
        kind: d.kind, livers: d.unassignedCommon ? [] : d.livers, splits: d.unassignedCommon ? null : splits,
        /* 유닛 공통 굿즈 — 누구한테 넣을지는 나중에 차트의 '공통 굿즈 분류하기'에서 */
        unassignedCommon: !!d.unassignedCommon,
        commonUnit: d.commonUnit || '',
        localShipping: costs.local, intlShipping: costs.intl, fee: costs.fee,
        category: d.category, place,
        shipMonth: shipSel.value ? `${shipSel.value} ${(function(){
          const on = $('lgShipParts').querySelector('[data-part].on');
          return on && Number(on.dataset.part) >= 0 ? LC.SHIP_PARTS[Number(on.dataset.part)] : '상순';
        })()}` : '',
        arrived: !!d.arrived,
        note: ($('lgNote').value || '').trim(),
        orderNo: ($('lgOrder').value || '').trim(),
        groupTotal: Number($('lgGroupTotal').value) || 0,
        createdAt: d.createdAt || stamp,
        updatedAt: stamp
      });
      if (!rec) { toast('기록을 만들지 못했어요'); return; }
      const at = ledgerEntries.findIndex(x => x.id === rec.id);
      if (at >= 0) ledgerEntries[at] = rec; else ledgerEntries.push(rec);
      ledgerEntries = LC.sortEntries(ledgerEntries);
      saveLedger();
      closeSheet();
      S.ledger.day = rec.date;
      S.ledger.calMonth = rec.date.slice(0, 7);
      saveLedgerView();
      renderLedgerPage();
      toast(entry ? '고쳤어요' : '기록했어요');
    };
    $('lgCancel').onclick = closeSheet;
    if ($('lgDelBtn')) {
      $('lgDelBtn').onclick = () => removeLedgerEntry(d.id, $('lgDelBtn'));
    }
  }

  /* ── 배송 대기 시트 ─────────────────────────────────── */
  function openShipSheet(){
    if (!sheetBody) return;
    const list = LC.pendingShipments(ledgerEntries);
    const groups = [];
    list.forEach(e => {
      const key = e.shipMonth || '미정';
      let g = groups.find(x => x.key === key);
      if (!g) { g = {key, items: []}; groups.push(g); }
      g.items.push(e);
    });
    sheetBody.innerHTML =
      sheetHeadHtml('배송 대기', `${list.length}건`) +
      `<div class="lg-ship-list">` +
        (groups.length ? groups.map(g => `
          <div class="lg-ship-g">
            <div class="lg-ship-g-head"><b>${esc(g.key)}</b><span>${g.items.length}건</span></div>
            ${g.items.map(e => {
              const who = e.livers.map(k => lgLiverInfo(k).name).filter(Boolean).join(' · ');
              return `<div class="lg-ship-item">
                <div class="lg-ship-main">
                  <b>${esc(e.title || '이름 없는 기록')}</b>
                  <small>${esc([who, e.orderNo ? '주문 ' + e.orderNo : ''].filter(Boolean).join(' · '))}</small>
                </div>
                <button type="button" class="cc-btn yes${e.arrived ? ' on' : ''}" data-ship-done="${esc(e.id)}">${e.arrived ? '도착 ✓' : '도착'}</button>
              </div>`;
            }).join('')}
          </div>`).join('') : '<div class="page-empty">발송 예정월이 적힌 <b>수주 굿즈</b>가 아직 없어요.</div>') +
      `</div>`;
    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = 0;
    sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });
    sheetBody.querySelectorAll('[data-ship-done]').forEach(b => {
      b.onclick = () => {
        const rec = ledgerEntries.find(x => x.id === b.dataset.shipDone);
        if (!rec) return;
        rec.arrived = !rec.arrived;
        rec.updatedAt = new Date().toISOString();
        saveLedger();
        openShipSheet();
        renderLedgerPage();
      };
    });
  }

  /* ── 전체 렌더 ──────────────────────────────────────── */


  function renderAll(){
    document.querySelectorAll('.cpill[data-cat]').forEach(x => x.classList.toggle('on', x.dataset.cat === S.curCat));
    const allState = S.curFilter === 'all' && !S.fTodo && !S.fStar;
    document.querySelectorAll('[data-watch-f]').forEach(x => {
      const k = x.dataset.watchF;
      x.classList.toggle('on', k === 'all' ? allState : (S.curFilter === k));
    });
    const flagOn = {todo: S.fTodo, star: S.fStar, done: S.doneOnly, shorts: !S.showShorts};
    document.querySelectorAll('[data-flag]').forEach(x => {
      const on = !!flagOn[x.dataset.flag];
      x.classList.toggle('on', on);
      if (x.getAttribute('role') === 'switch') x.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    const starTool = $('toggleStarBtn');
    if (starTool) {
      starTool.classList.toggle('on', S.fStar);
      starTool.hidden = (S.tab === 'series');
    }
    const fltTool = $('toggleFilterBtn');
    const hideFlt = (S.tab === 'series' || S.tab === 'scrap');
    if (fltTool) fltTool.hidden = hideFlt;
    if (hideFlt && $('filterDrawer') && $('filterDrawer').classList.contains('open')) {
      $('filterDrawer').classList.remove('open');
      if (fltTool) fltTool.classList.remove('on');
    }
    const sortWrap = $('seriesSortWrap');
    if (sortWrap) sortWrap.hidden = (S.tab !== 'series' || seriesView() === 'setlist');
    const isSetlistView = (S.tab === 'series' && seriesView() === 'setlist');
    /* 歌 화면에서만 — 상단 왼쪽 ♡(저장한 곡) · 오른쪽 ▶ 🔀 */
    const likeTool = $('toggleLikeSongsBtn');
    if (likeTool) likeTool.hidden = !isSetlistView;
    const slgPlayTool = $('slgPlayBtn'), slgShufTool = $('slgShufBtn');
    if (slgPlayTool) slgPlayTool.hidden = !isSetlistView;
    if (slgShufTool) slgShufTool.hidden = !isSetlistView;
    const tsBtn = $('toggleSearchBtn');
    if (tsBtn) {
      tsBtn.hidden = false;
      tsBtn.classList.toggle('on', isSetlistView ? !!(S.slSearchOpen || (S.slq || '').trim()) : ($('searchDrawer') && $('searchDrawer').classList.contains('open')));
      tsBtn.classList.toggle('has-active', isSetlistView ? !!(S.slq || '').trim() : !!S.query.trim());
    }
    if (isSetlistView && $('searchDrawer') && $('searchDrawer').classList.contains('open')) {
      $('searchDrawer').classList.remove('open');
    }
    const anyFilter = S.curFilter !== 'all' || S.fTodo || S.curCat !== 'all' || !S.showShorts || S.doneOnly || !!S.curHash || !!S.query.trim();
    $('toggleFilterBtn').classList.toggle('has-active', anyFilter);
    renderActiveFilters();
    /* 하단 탭 바 — 지금 화면만 켠다 */
    document.querySelectorAll('.tb-btn').forEach(b => {
      const on = b.dataset.tab === S.tab;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $('zoomMonth').classList.toggle('on', S.zoom === 'month');
    $('zoomYear').classList.toggle('on', S.zoom === 'year');
    $('zoomMonth').setAttribute('aria-pressed', S.zoom === 'month' ? 'true' : 'false');
    $('zoomYear').setAttribute('aria-pressed', S.zoom === 'year' ? 'true' : 'false');
    const zoomPill = $('zoomPill');
    if (zoomPill) zoomPill.hidden = (S.tab === 'series' || S.tab === 'inbox' || S.tab === 'settings' || S.tab === 'ledger');   // 시리즈·탭 화면에서는 月|年 숨김
    syncTimeEl.textContent = S.manifest ? fmtUpdated(S.manifest.updated) : '';
    const chN = $('monthChName');
    if (chN) {
      const c = S.chMap[S.curCh];
      chN.textContent = (S.curCh === 'all' || !c) ? '' : (isSubChannel(c) ? unitLabel(c) : shortName(c));
    }

    renderChips();
    syncHeaderVar();
    renderAnni();
    renderLiveStrip();

    /* 탭 — 방송(月·年) · 시리즈 · 스크랩(月·年) · 보관함 · 설정 */
    const tab = S.tab, zoom = S.zoom;
    const isPage = (tab === 'inbox' || tab === 'settings' || tab === 'ledger');
    const chipsWrap = $('chipsWrap');
    if (chipsWrap) chipsWrap.hidden = isPage;
    const brandSub = $('brandSub');
    if (brandSub) {
      if (tab === 'inbox') brandSub.textContent = '보관함';
      else if (tab === 'settings') brandSub.textContent = '설정';
      else if (tab === 'ledger') brandSub.textContent = '가계부';
      else {
        const c = S.chMap[S.curCh];
        brandSub.textContent = (S.curCh === 'all' || !c) ? '전체' : (isSubChannel(c) ? unitLabel(c) : shortName(c));
      }
    }
    const hasCh = !!S.channels.length;
    /* 우측 하단 ＋ · 방송 달력 '오늘' 자리 — 화면이 바뀔 때마다 같이 맞춘다 */
    syncPageFab(tab, hasCh);
    syncMonthToday(tab);
    const calLike = (tab !== 'series' && !isPage);
    if (calColEl) calColEl.style.display = isPage ? 'none' : '';
    if (inboxPageEl) inboxPageEl.hidden = (tab !== 'inbox');
    if (settingsPageEl) settingsPageEl.hidden = (tab !== 'settings');
    if (ledgerPageEl) ledgerPageEl.hidden = (tab !== 'ledger');
    const gearBtn = $('settingsBtn');
    if (gearBtn) gearBtn.classList.toggle('on', tab === 'settings');
    if (isPage) {
      /* 탭 화면은 달력·목록 없이 그 화면만 */
      $('calBox').style.display = 'none';
      grassBox.style.display = 'none';
      seriesBox.style.display = 'none';
      const sv0 = $('seriesViewSeg');
      if (sv0) sv0.hidden = true;
      $('dayLives').style.display = 'none';
      if (sideColEl) sideColEl.style.display = 'none';
      if (tab === 'inbox') renderInbox();
      if (tab === 'ledger') renderLedgerPage();
      /* 설정 화면은 renderSettingsPage()가 그린다 */
      return;
    }
    $('calBox').style.display = (calLike && zoom === 'month' && hasCh) ? '' : 'none';
    grassBox.style.display = (calLike && zoom === 'year' && hasCh) ? '' : 'none';
    seriesBox.style.display = (tab === 'series' && hasCh) ? '' : 'none';
    const seriesViewEl = $('seriesViewSeg');
    if (seriesViewEl) seriesViewEl.hidden = !(tab === 'series' && hasCh);
    $('dayLives').style.display = (calLike && hasCh) ? '' : 'none';
    if (sideColEl) sideColEl.style.display = (tab === 'series') ? 'none' : '';
    /* 월 이동 줄(‹ 2026.12 › · 月|年)은 시리즈 탭에서만 숨긴다 */
    const mrow = document.querySelector('.month-row');
    if (mrow) mrow.classList.toggle('nav-off', tab === 'series');

    if (!hasCh) { renderEmptyHome(); return; }

    /* 스크랩 탭 — 월 스크랩(달력 + 그 달) / 연 스크랩(잔디 + 월별) */
    if (tab === 'scrap') {
      if (zoom === 'year') {
        const year = S.curMonth.slice(0, 4);
        renderGrass(true);
        renderMemoList(memoEntriesViewed({prefix: year}), {byMonth: true});
      } else {
        const entries = memoEntriesViewed({prefix: S.curMonth});
        renderCalendar(entries.map(e => e.item));
        renderMemoList(entries);
      }
      return;
    }
    if (tab === 'series') { renderSeriesPage(); return; }

    /* 달력 탭 — 月 / 年 */
    if (zoom === 'year') {
      renderGrass();
      renderList(getFiltered(S.curMonth.slice(0, 4)));
    } else {
      const items = getFiltered();
      renderCalendar(items);
      renderList(items);
    }
  }

  /* ── 제스처: 당겨서 새로고침 · 좌우 스와이프로 달/연 이동 ── */
  function atTop(){ return (window.scrollY || document.documentElement.scrollTop || 0) <= 0; }
  function sheetOpen(){ return sheetBack.classList.contains('open'); }

  /* 지금 열려 있는 시트(설정·채널 편집·라이버 선택) — 위에 뜬 것부터 */
  function openSheetEl(){
    if (ymBack && ymBack.classList.contains('open') && ymSheetEl) return ymSheetEl;
    if (editBack && editBack.classList.contains('open') && editSheetEl) return editSheetEl;
    if (pickBack && pickBack.classList.contains('open') && pickSheetEl) return pickSheetEl;
    if (sheetBack.classList.contains('open') && sheetEl) return sheetEl;
    return null;
  }
  function anySheetOpen(){ return !!openSheetEl(); }

  /* 시트를 아래로 밀어 닫기 — v120
     · 손잡이·헤더뿐 아니라 시트 본문 어디를 잡고 내려도 시트가 따라 내려온다.
     · 입력칸(input·textarea·select)·연월 휠 드럼·≡ 정렬 손잡이만 제외.
     · 본문이 스크롤된 상태(scrollTop > 1)에서는 안쪽 스크롤이 먼저 — 맨 위에서만 내려온다.
     · 84px 넘게 내리거나, 짧게 빠르게 튕기면(28px+·0.65px/ms+) 닫힌다. 덜 내리면 탄성 복귀. */
  function initSheetGestures(){
    const NO_DRAG = 'input,textarea,select,option,[contenteditable=""],[contenteditable="true"],.ym-drum,.ch-drag,[data-nodrag]';
    const CLOSE_PX = 84;      // 이만큼 내리면 닫힘
    const FLICK_PX = 28;      // 빠르게 튕길 때의 최소 이동
    const FLICK_V = 0.65;     // px/ms — 이보다 빠르면 튕긴 것으로 본다
    let box = null, sy = 0, sx = 0, dy = 0, axis = null, dragging = false;
    let v = 0, yLast = 0, tLast = 0;

    const reset = el => {
      if (!el) return;
      el.classList.remove('dragging');
      el.style.transition = '';
      el.style.transform = '';
      const back = el.parentElement;
      if (back) back.style.backgroundColor = '';
    };

    /* 지금 시트의 닫기 함수 — 스와이프로 닫을 때도 제대로 된 마무리(정리·재그리기)를 부른다 */
    function closeFor(el){
      const pairs = [[ymSheetEl, closeYearMonthPicker], [editSheetEl, closeEditSheet], [pickSheetEl, closeChannelPicker], [sheetEl, closeSheet]];
      for (const [node, fn] of pairs) {
        if (node && node === el && typeof fn === 'function') { fn(); return true; }
      }
      return false;
    }
    /* 시트 꼭대기인가 — 시트 자신과 손이 닿은 안쪽 스크롤 영역이 모두 맨 위여야 참 */
    function atSheetTop(el, target){
      let n = target;
      while (n && n !== el && n.nodeType === 1) {
        if (n.scrollTop > 1) return false;
        n = n.parentElement;
      }
      return (el.scrollTop || 0) <= 1;
    }

    window.addEventListener('touchstart', e => {
      box = null; dragging = false; axis = null; dy = 0; v = 0;
      if (chSort) return;                                   // ≡ 순서 바꾸기 중
      if (e.touches.length !== 1) return;                   // 두 손가락(확대·축소)은 건드리지 않는다
      const el = openSheetEl();
      if (!el) return;
      const t = e.target;
      if (!(t === el || el.contains(t))) return;
      if (t.closest && t.closest(NO_DRAG)) return;          // 입력칸·휠 드럼·정렬 손잡이
      const p = e.touches[0];
      box = el; sy = p.clientY; sx = p.clientX;
      yLast = p.clientY; tLast = Date.now();
    }, {passive: true});

    window.addEventListener('touchmove', e => {
      if (!box) return;
      if (chSort) { dragging = false; reset(box); box = null; return; }
      if (e.touches.length !== 1) return;
      const p = e.touches[0];
      const dx = p.clientX - sx;
      dy = p.clientY - sy;
      /* 축 잠금 — 처음 움직인 방향이 가로면 시트는 따라오지 않는다(사진 넘기기 등) */
      if (axis === null) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        axis = (Math.abs(dy) > Math.abs(dx) * 1.2) ? 'y' : 'x';
        if (axis === 'x') { box = null; return; }
      }
      if (dy <= 0) { if (dragging) { dragging = false; reset(box); } return; }
      if (!atSheetTop(box, e.target)) { if (dragging) { dragging = false; reset(box); } return; }
      dragging = true;
      box.classList.add('dragging');
      if (e.cancelable) e.preventDefault();
      const d = dy > 140 ? 140 + (dy - 140) * 0.32 : dy;   // 140px 넘으면 저항
      box.style.transform = `translateY(${d}px)`;
      if (box === sheetEl) syncSegDockPos();
      const back = box.parentElement;
      if (back) back.style.backgroundColor = `rgba(0,0,0,${Math.max(0.06, 0.55 - d / 700)})`;   // 내리는 만큼 배경도 옅게
      const now = Date.now(), dt = now - tLast;
      if (dt > 0) v = (p.clientY - yLast) / dt;
      yLast = p.clientY; tLast = now;
    }, {passive: false});

    const finish = () => {
      const el = box, was = dragging, dist = dy, vel = v;
      box = null; dragging = false; axis = null; dy = 0; v = 0;
      if (!el || !was) return;
      el.classList.remove('dragging');
      const flick = vel >= FLICK_V && dist >= FLICK_PX;
      if (dist >= CLOSE_PX || flick) {
        el.style.transition = 'transform 200ms cubic-bezier(.32,.72,.35,1)';
        el.style.transform = 'translateY(102%)';
        setTimeout(() => { reset(el); if (!closeFor(el)) { const b = el.parentElement; if (b) b.classList.remove('open'); } }, 190);
      } else {
        el.style.transition = 'transform 240ms cubic-bezier(.22,.9,.3,1.04)';
        el.style.transform = '';
        setTimeout(() => reset(el), 260);
      }
    };
    window.addEventListener('touchend', finish, {passive: true});
    window.addEventListener('touchcancel', finish, {passive: true});
  }

  async function softRefresh(){
    toast('새로고침 중…');
    /* 세트리스트·공용 시트 곡도 다시 불러온다 — 앱을 껐다 켜지 않아도 최신 (v2.2.18) */
    setlistMap = null; setlistPromise = null;
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) await reg.update();
      }
    } catch (e) {}
    if (S.tab === 'scrap' || S.tab === 'ledger' || S.tab === 'inbox' || S.tab === 'series' || S.tab === 'settings') {
      const labels = {
        scrap: '스크랩',
        ledger: '가계부',
        inbox: '보관함',
        series: '시리즈',
        settings: '설정'
      };
      const label = labels[S.tab] || '페이지';
      syncTimeEl.textContent = `${label} 동기화 중…`;
      if (S.tab === 'series' && builtinEnabled()) {
        try {
          const man = await fetchJSON('data/manifest.json').catch(() => null);
          if (man) S.manifest = man;
          const ids = Array.from(S.loadedCh).filter(id => CATALOG_LIVER_IDS.has(id) && isChannelOn(id));
          await Promise.all(ids.map(id => fetchJSON(`data/channels/${encodeURIComponent(id)}.json`)
            .then(doc => registerItems(doc.items))
            .catch(() => {})));
          const gids = Array.from(S.loadedGuest).filter(id => CATALOG_LIVER_IDS.has(id) && isChannelOn(id));
          await Promise.all(gids.map(id => fetchJSON(`data/guests/${encodeURIComponent(id)}.json`)
            .then(doc => registerItems(doc.items))
            .catch(() => {})));
        } catch (e) {}
      }
      if (driveConnected()) {
        try { await drivePullThenPush(); mergeCustomChannels(); } catch (e) { syncState.err = (e && e.message) || '동기화 실패'; }
      }
      await ensureSetlists().catch(() => {});   /* 새 setlists.json · 공용 시트 곡 반영 (v2.2.18) */
      renderChips();
      renderAll();
      toast(syncState.err ? `동기화 실패 · ${syncState.err}` : `${label} 최신으로 불러왔어요`);
      return;
    }
    let added = 0;
    if (builtinEnabled()) {
      try {
        const man = await fetchJSON('data/manifest.json').catch(() => null);
        if (man) S.manifest = man;
        // 켜 둔 기본 채널의 정적 JSON만 다시 읽는다
        const ids = Array.from(S.loadedCh).filter(id => CATALOG_LIVER_IDS.has(id) && isChannelOn(id));
        await Promise.all(ids.map(id => fetchJSON(`data/channels/${encodeURIComponent(id)}.json`)
          .then(doc => registerItems(doc.items))
          .catch(() => {})));
        // 게스트 JSON도 같이 다시 읽는다 — 채널 JSON만 새로 읽으면 게스트 출연분은 새로고침해도 그대로다
        const gids = Array.from(CATALOG_LIVER_IDS).filter(id => S.loadedGuest.has(id) && isChannelOn(id));
        await Promise.all(gids.map(id => fetchJSON(`data/guests/${encodeURIComponent(id)}.json`)
          .then(doc => registerItems(doc.items))
          .catch(() => {})));
      } catch (e) {}
    }
    // 켜 둔 채널(내장 + 내 채널)만 한 줄로 세워 차례로 확인한다
    const targets = refreshTargets();
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      syncTimeEl.textContent = `${targetName(t)} 최근 방송 확인 중… ${i + 1}/${targets.length}`;
      try { added += await refreshTarget(t); }
      catch (e) { console.warn('pull refresh fail', t.id, e); }
    }
    if (driveConnected()) {
      try { await drivePullThenPush(); mergeCustomChannels(); } catch (e) { syncState.err = (e && e.message) || '동기화 실패'; }
    }
    await ensureSetlists().catch(() => {});   /* 새 setlists.json · 공용 시트 곡 반영 (v2.2.18) */
    renderChips();
    renderAll();
    toast('최신으로 불러왔어요' + (added ? ` · 새 방송 ${added}개` : ''));
  }

  function initGestures(){
    const ptr = $('ptr');
    let startY = 0, dist = 0, pulling = false, active = false;
    let sx = 0, sy = 0, t0 = 0, swipeOn = false, swipeKind = '', axis = null;
    let slideEl = null, animating = false, animStart = 0, suppressClick = false, cleanTimer = 0, snapTimer = 0, swipeSeq = 0;
    const AXIS_LOCK = 8;        // 이만큼 움직였을 때 가로/세로를 한 번만 판정 (가볍게)
    const AXIS_RATIO = 1.04;    // 가로가 세로보다 이만큼만 크면 가로로 잡는다 (예전 1.15 — 비스듬한 스와이프가 안 넘어갔다)
    const SWIPE_MIN = 38;       // 이만큼 밀면 넘어감
    const SWIPE_FLICK = 20;     // 짧게 튕겨도 (FLICK_MS 안에) 이만큼이면 넘어감
    const FLICK_MS = 280;
    /* 네이버 캘린더 정도의 감도 — 손가락보다 적게 따라오는 저항(0.35·최대 44px)에
       넘길 때는 짧은 이동(34px)과 110/130ms 페이드로만 조용히 넘어간다 */
    const FOLLOW = 0.5;
    const FOLLOW_MAX = 48;
    const OUT_MS = 80;
    const IN_MS = 100;
    const SLIDE_PX = 24;
    const EASE = 'cubic-bezier(.22,1,.36,1)';
    const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    function resetPtr(){
      if (ptr) { ptr.style.transform = ''; ptr.classList.remove('on', 'ready'); }
    }
    function clearSlide(el){
      if (!el) return;
      el.style.transition = '';
      el.style.transform = '';
      el.style.opacity = '';
      el.style.willChange = '';
    }
    function swipeTarget(kind, el){
      return kind === 'ledger' ? ($('lgCalInner') || el) : el;
    }

    /* 임계값을 넘겨 놓았을 때 — 밀려 나간 뒤 새 달이 반대쪽에서 미끄러져 들어온다.
       가계부는 #lgCalInner 자체가 스와이프 대상이라 DOM 을 갈아끼워도 요소가 사라지지 않는다. */
    function commitSwipe(el, dx, kind){
      const dir = dx < 0 ? -1 : 1;                       // 손가락이 간 방향
      const shift = () => {
        if (kind === 'ledger') {
          const step = (S.ledger.lgZoom === 'year' ? 12 : 1) * (dir < 0 ? 1 : -1);
          S.ledger.calMonth = LC.addMonth(S.ledger.calMonth, step);
          S.ledger.day = '';
          saveLedgerView();
          renderLedgerCal();                             // 내용만 교체 — #lgCalInner 는 그대로
        } else {
          shiftMonth(S.zoom === 'year' ? (dir < 0 ? 12 : -12) : (dir < 0 ? 1 : -1));
        }
      };

      if (reduceMotion) { clearSlide(el); shift(); animating = false; return; }

      const outPx = SLIDE_PX;
      const token = ++swipeSeq;
      animating = true; animStart = Date.now();
      el.style.willChange = 'transform, opacity';
      el.style.transition = `transform ${OUT_MS}ms ${EASE}, opacity ${OUT_MS}ms linear`;
      el.style.transform = `translate3d(${dir * outPx}px,0,0)`;
      el.style.opacity = '0.55';

      setTimeout(() => {
        if (token !== swipeSeq) return;
        if (kind !== 'ledger') {
          el.style.transition = 'none';
          el.style.transform = `translate3d(${-dir * outPx}px,0,0)`;   // 새 달은 반대편에서 출발
          el.style.opacity = '0.55';
        }
        shift();                                                // 여기서 새 내용이 렌더된다
        const target = swipeTarget(kind, el);
        if (!target || !target.isConnected) { animating = false; clearSlide(el); return; }
        if (kind === 'ledger') {
          target.style.transition = 'none';
          target.style.transform = `translate3d(${-dir * outPx}px,0,0)`;
          target.style.opacity = '0.55';
        }
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (token !== swipeSeq) return;
          target.style.transition = `transform ${IN_MS}ms ${EASE}, opacity ${IN_MS}ms ${EASE}`;
          target.style.transform = 'translate3d(0,0,0)';
          target.style.opacity = '1';
          clearTimeout(cleanTimer);
          cleanTimer = setTimeout(() => {
            if (token !== swipeSeq) return;
            clearSlide(target);
            animating = false;
          }, IN_MS + 40);
        }));
      }, OUT_MS);
    }

    window.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) { pulling = false; swipeOn = false; axis = null; return; }
      const t = e.touches[0];
      cancelSnap();
      suppressClick = false;
      startY = t.clientY; dist = 0; active = false; axis = null; slideEl = null; swipeKind = '';
      if (animating && Date.now() - animStart > 900) {         // 타이머가 끊겨도 풀리게
        animating = false;
        clearSlide($('lgCalInner')); clearSlide($('calBox')); clearSlide(grassBox);
      }
      if (animating) { pulling = false; swipeOn = false; axis = 'lock'; return; }  // 애니메이션 중엔 새 제스처 무시
      pulling = !anySheetOpen() && atTop();
      sx = t.clientX; sy = t.clientY; t0 = Date.now();
      const lgInner = e.target.closest && e.target.closest('#lgCalInner');
      const box = lgInner || (e.target.closest && e.target.closest('#calBox, #grassBox'));
      swipeKind = lgInner ? 'ledger' : (box ? 'cal' : '');
      swipeOn = !!box && !anySheetOpen() && S.tab !== 'series'
        && !(swipeKind === 'ledger' && S.ledger.view !== 'calendar');
      slideEl = swipeOn ? box : null;
    }, {passive: true});

    window.addEventListener('touchmove', e => {
      if (e.touches.length !== 1) return;
      /* 시트가 열려 있으면 시트 스크롤·밀어 닫기만 — 여기서 preventDefault 하지 않는다 */
      if (anySheetOpen()) return;
      const t = e.touches[0];
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;

      /* 축 잠금: 처음 8px 안에서 한 번만 가로/세로를 정하고, 그 뒤 반대축 동작은 무시 */
      if (axis === null) {
        if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return;
        if (swipeOn && Math.abs(dx) > Math.abs(dy) * AXIS_RATIO) {
          axis = 'x';
          suppressClick = true;
          pulling = false; active = false; dist = 0;
          resetPtr();
          if (slideEl) { slideEl.style.transition = 'none'; slideEl.style.willChange = 'transform'; }
        } else {
          axis = 'y';
          swipeOn = false;
          slideEl = null;
        }
      }

      if (axis === 'x') {
        /* 가로 스와이프 중에는 브라우저 세로 스크롤·당겨서 새로고침을 막는다 */
        if (e.cancelable) e.preventDefault();
        if (slideEl) {
          // 손가락을 그대로 따라오지 않고 저항을 준다 — 크게 출렁이지 않게(최대 44px)
          const follow = Math.max(-FOLLOW_MAX, Math.min(FOLLOW_MAX, dx * FOLLOW));
          slideEl.style.transition = 'none';
          slideEl.style.transform = `translate3d(${follow}px,0,0)`;
          slideEl.style.opacity = String(Math.max(0.9, 1 - Math.abs(follow) / 900));
        }
        return;
      }

      /* axis === 'y' — 당겨서 새로고침만 */
      if (pulling && !anySheetOpen() && atTop()) {
        if (dy > 0) {
          dist = Math.min(120, dy * 0.5);
          if (dist > 6) {
            active = true;
            if (ptr) {
              ptr.style.transform = `translateY(${dist}px)`;
              ptr.classList.add('on');
              ptr.classList.toggle('ready', dist >= 64);
            }
            if (e.cancelable) e.preventDefault();
          }
        }
      }
    }, {passive: false});

    window.addEventListener('touchend', e => {
      const go = pulling && active && dist >= 64;
      const dx = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0].clientX - sx : 0;
      const wasX = axis === 'x';
      const el = slideEl, kind = swipeKind;
      const dt = t0 ? Date.now() - t0 : 9999;
      pulling = false; active = false; dist = 0; axis = null; slideEl = null; swipeKind = '';
      resetPtr();

      if (wasX && el) {
        const flick = dt <= FLICK_MS && Math.abs(dx) >= SWIPE_FLICK;
        if (swipeOn && (Math.abs(dx) >= SWIPE_MIN || flick)) {
          swipeOn = false;
          commitSwipe(el, dx, kind);            // 밀려 나간 뒤 다음 달이 들어온다
        } else {
          swipeOn = false;
          /* 임계값 미만 — 제자리로 짧게 튕겨 돌아온다 */
          el.style.transition = reduceMotion ? '' : `transform ${IN_MS}ms ${EASE}, opacity ${IN_MS}ms ${EASE}`;
          el.style.transform = 'translateX(0)';
          el.style.opacity = '1';
          snapTimer = setTimeout(() => { clearSlide(el); }, IN_MS + 50);
        }
      }
      if (suppressClick) setTimeout(() => { suppressClick = false; }, 350);
      if (go) softRefresh();
    }, {passive: true});

    window.addEventListener('touchcancel', () => {
      const el = slideEl, kind = swipeKind;
      pulling = false; active = false; dist = 0; axis = null; swipeOn = false; slideEl = null; swipeKind = '';
      resetPtr();
      if (el) {
        const target = swipeTarget(kind, el);
        if (target) {
          target.style.transition = `transform ${IN_MS}ms ${EASE}, opacity ${IN_MS}ms ${EASE}`;
          target.style.transform = 'translateX(0)';
          target.style.opacity = '1';
          cancelSnap();
          snapTimer = setTimeout(() => clearSlide(target), IN_MS + 50);
        }
      }
    }, {passive: true});

    /* 스와이프로 밀린 뒤 따라오는 탭(날짜 선택)을 막는다 */
    window.addEventListener('click', e => {
      if (!suppressClick) return;
      suppressClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);

    function cancelSnap(){ if (snapTimer) { clearTimeout(snapTimer); snapTimer = 0; } }
  }

  /* ── 이벤트 연결 ────────────────────────────────────── */
  /* 하단 시트 바깥(어두운 배경)을 직접 누르면 바로 닫기.
     시트 안에서 시작한 드래그·스크롤이 배경에서 끝나며 생기는 click 은 무시한다(오동작 방지) */
  function bindBackdropClose(back, closeFn){
    if (!back || typeof closeFn !== 'function') return;
    let fromBack = false, px = 0, py = 0;
    const off = () => { fromBack = false; };
    back.addEventListener('pointerdown', e => {
      if (e.target !== back) { fromBack = false; return; }
      fromBack = true; px = e.clientX; py = e.clientY;
    }, true);
    /* 배경에서 손을 떼며 12px 넘게 끌었으면 스크롤·드래그로 보고 닫지 않는다 */
    back.addEventListener('pointermove', e => {
      if (fromBack && Math.abs(e.clientX - px) + Math.abs(e.clientY - py) > 12) fromBack = false;
    }, true);
    back.addEventListener('pointercancel', off, true);
    back.addEventListener('click', e => {
      if (e.target !== back || !fromBack) { off(); return; }
      off();
      /* 손을 떼는 순간(pointerup)에 닫으면 그 아래 화면이 클릭을 받아 버리므로 click 에서 닫는다 */
      if (!back.classList.contains('open')) return;
      closeFn();
    });
  }
  function bindEvents(){
    bindChipReorder();
    /* 상단 라이버 바 높이가 바뀌면(회전·폰트·칩 줄) 연월 바 sticky 기준도 다시 젠다 */
    window.addEventListener('resize', () => { syncHeaderVar(); });
    window.addEventListener('orientationchange', () => setTimeout(() => { syncHeaderVar(); }, 160));
    watchHeaderSize();
    bindBackdropClose(sheetBack, closeSheet);
    bindBackdropClose(ymBack, closeYearMonthPicker);
    bindBackdropClose(editBack, closeEditSheet);
    bindBackdropClose(pickBack, closeChannelPicker);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (ymBack && ymBack.classList.contains('open')) closeYearMonthPicker();
      else if (sheetBack.classList.contains('open')) closeSheet();
    });

    $('prevM').onclick = () => shiftMonth(S.zoom === 'year' ? -12 : -1);
    $('nextM').onclick = () => shiftMonth(S.zoom === 'year' ? 12 : 1);
    const mlb = $('monthLabel');
    if (mlb) mlb.onclick = () => openYearMonthPicker();

    /* 상태 (전체 · 未 · 完 단일 / 保 · ★ 다중) */
    document.querySelectorAll('[data-watch-f]').forEach(p => {
      p.addEventListener('click', () => {
        const v = p.dataset.watchF;
        S.curFilter = v;
        if (v === 'all') { S.fTodo = false; S.fStar = false; }
        renderAll();
      });
    });
    document.querySelectorAll('[data-flag]').forEach(p => {
      p.addEventListener('click', () => {
        const f = p.dataset.flag;
        if (f === 'todo') S.fTodo = !S.fTodo;
        else if (f === 'star') S.fStar = !S.fStar;
        else if (f === 'done') { S.doneOnly = !S.doneOnly; localStorage.setItem('bg_done_only', S.doneOnly ? '1' : '0'); }
        else if (f === 'shorts') { S.showShorts = !S.showShorts; localStorage.setItem('bg_show_shorts', S.showShorts ? '1' : '0'); }
        renderAll();
      });
    });
    /* 우측 하단 ＋ — 방송 탭은 영상, 스크랩 탭은 새 스크랩 (고른 날짜로 바로) */
    const pageFab = $('pageFab');
    if (pageFab) pageFab.onclick = () => {
      const day = S.selectedDay || TODAY;
      if (S.tab === 'inbox') openClipSheet(null);
      else if (S.tab === 'scrap') openAddForm(day, null, {kind: 'memo'});
      else openVideoAddForm({date: day, target: S.curCh !== 'all' ? S.curCh : ''});
    };
    document.querySelectorAll('.cpill[data-cat]').forEach(p => {
      p.addEventListener('click', () => { S.curCat = p.dataset.cat; renderAll(); });
    });

    const searchDrawer = $('searchDrawer'), filterDrawer = $('filterDrawer');
    const starBtn = $('toggleStarBtn');
    if (starBtn) starBtn.onclick = () => { S.fStar = !S.fStar; renderAll(); };
    const tsBtn = $('toggleSearchBtn'), tfBtn = $('toggleFilterBtn');
    tsBtn.onclick = () => {
      if (S.tab === 'series' && seriesView() === 'setlist') {
        S.slSearchOpen = !S.slSearchOpen;
        tsBtn.classList.toggle('on', S.slSearchOpen);
        renderSetlistBrowse();      /* 검색창이 열리면 칩은 숨고, 접히면 다시 보인다 (v2.2.18) */
        if (S.slSearchOpen) { setTimeout(() => { const q = $('slgQ'); if (q) q.focus(); }, 50); }
        return;
      }
      const open = !searchDrawer.classList.contains('open');
      searchDrawer.classList.toggle('open', open);
      tsBtn.classList.toggle('on', open);
      if (open) { filterDrawer.classList.remove('open'); tfBtn.classList.remove('on'); setTimeout(() => searchInput.focus(), 50); }
      renderActiveFilters();
    };
    tfBtn.onclick = () => {
      const open = !filterDrawer.classList.contains('open');
      filterDrawer.classList.toggle('open', open);
      tfBtn.classList.toggle('on', open);
      if (open) { searchDrawer.classList.remove('open'); tsBtn.classList.remove('on'); }
      renderActiveFilters();
    };

    const searchInput = $('searchInput'), searchClr = $('searchClr');
    let searchTimer = null, searchAllLoaded = false, composing = false;
    function applySearchNow(){
      clearTimeout(searchTimer);
      S.query = searchInput.value;
      searchClr.classList.toggle('show', !!S.query);
      if (S.query.trim() && !searchAllLoaded) {
        searchAllLoaded = true;
        setLoading(true);
        ensureAll().then(() => { setLoading(false); renderAll(); });
      } else {
        renderAll();
      }
    }
    searchInput.addEventListener('compositionstart', () => { composing = true; });
    searchInput.addEventListener('compositionend', () => {
      composing = false;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(applySearchNow, 220);
    });
    searchInput.addEventListener('input', e => {
      searchClr.classList.toggle('show', !!searchInput.value);
      if (composing || (e && e.isComposing)) return;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(applySearchNow, 260);
    });
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        composing = false;
        applySearchNow();
        searchInput.blur();
      }
    });
    searchClr.onclick = () => {
      clearTimeout(searchTimer);
      searchInput.value = '';
      S.query = '';
      searchClr.classList.remove('show');
      renderAll();
    };

    $('randBtn').onclick = () => {
      let pool = getFiltered().filter(x => !isWatched(x.id) && !isUpcoming(x));
      const todoPool = pool.filter(x => isTodo(x.id));
      if (todoPool.length) pool = todoPool;
      if (!pool.length) pool = getFiltered();
      if (!pool.length) return;
      openDetail(pool[Math.floor(Math.random() * pool.length)]);
    };

    /* 요약만 보기 · 쇼츠 숨기기는 필터 드로어의 다중 선택 칩으로 옮겼다 */

    document.querySelectorAll('.tb-btn').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });
    const gearBtn = $('settingsBtn');
    if (gearBtn) gearBtn.onclick = () => setTab('settings');
    $('zoomMonth').onclick = () => setZoom('month');
    $('zoomYear').onclick = () => setZoom('year');

    // 깨진 썸네일은 플레이스홀더로
    document.addEventListener('error', e => {
      const t = e.target;
      if (t && t.tagName === 'IMG' && t.dataset.fallback && t.src !== t.dataset.fallback) {
        t.src = t.dataset.fallback;
      }
    }, true);
  }

  async function setTab(t){
    const TABS = ['cal', 'series', 'scrap', 'inbox', 'ledger', 'settings'];
    S.tab = TABS.includes(t) ? t : 'cal';
    sessionStorage.setItem('bg_tab', S.tab);
    try { localStorage.setItem('bg_tab', S.tab); } catch (_) {}
    if (S.tab === 'inbox') { loadClips(); clipDelPending = ''; S.inboxTried = false; }
    if (S.tab === 'settings') renderSettingsPage();
    if ((S.tab !== 'cal' || S.zoom === 'year') && S.loadedCh.size < allChannelIds().length) {
      setLoading(true);
      try { await ensureScope(S.curCh); } catch (e) {}
      setLoading(false);
    }
    renderAll();
    if (S.tab === 'inbox' || S.tab === 'settings' || S.tab === 'ledger') window.scrollTo({top: 0});
  }
  function setZoom(z){
    S.zoom = z === 'year' ? 'year' : 'month';
    sessionStorage.setItem('bg_zoom', S.zoom);
    renderAll();
    window.scrollTo({top: 0, behavior: 'smooth'});
  }

  /* ── 시작 ───────────────────────────────────────────── */
  function readBootState(){
    S.fav = loadFav();
    S.curCh = sessionStorage.getItem('bg_ch') || (S.fav[0] || 'all');
    // 유닛 달력(S.curCh = 'oriens' 등)도 그대로 기억한다
    if (S.curCh !== 'all' && !S.chMap[S.curCh] && !isPersonal(S.curCh)) S.curCh = S.fav[0] || 'all';
    S.curMonth = sessionStorage.getItem('bg_month') || TODAY.slice(0, 7);
    S.selectedDay = sessionStorage.getItem('bg_day') || '';
    /* 예전 bg_mode(月·年·시리즈·스크랩)도 탭·배율로 옮겨 읽는다 */
    try { localStorage.removeItem('custom_ev_wp_mechatu_overdrive_20261010'); } catch (_) {}
    const legacy = sessionStorage.getItem('bg_mode') || '';
    const tab = sessionStorage.getItem('bg_tab') || localStorage.getItem('bg_tab') || (legacy === 'series' ? 'series' : legacy === 'scrap' ? 'scrap' : 'cal');
    S.tab = ['cal', 'series', 'scrap', 'inbox', 'ledger', 'settings'].includes(tab) ? tab : 'cal';
    const zoom = sessionStorage.getItem('bg_zoom') || (legacy === 'year' ? 'year' : 'month');
    S.zoom = zoom === 'year' ? 'year' : 'month';

    // ?ch=mana,haru 공유 링크
    const params = new URLSearchParams(location.search);
    const chParam = params.get('ch');
    if (chParam) {
      const ids = chParam.split(',').map(s => s.trim()).filter(id => isPersonal(id));
      if (ids.length) {
        S.fav = ids;
        saveFav();
        S.curCh = ids.length === 1 ? ids[0] : 'all';
        const names = ids.map(id => TAB_NAMES[id] || id).join(', ');
        toast(`${names} 최애로 열었어요`);
        try { history.replaceState(null, '', location.pathname); } catch (e) {}
      }
    }
  }

  function showAuthGate(){
    return new Promise(resolve => {
      const gate = document.createElement('div');
      gate.id = 'authGate';
      gate.style.cssText = 'position:fixed;inset:0;z-index:9999;background:var(--bg,#0e1116);color:var(--ink,#f3f5f8);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:28px;text-align:center;';
      gate.innerHTML =
        `<div style="max-width:340px;width:100%;background:var(--card,#181c24);border:1px solid var(--line,rgba(255,255,255,.08));border-radius:20px;padding:28px 22px;box-shadow:0 18px 44px rgba(0,0,0,.35)">` +
          `<div style="font-size:28px;margin-bottom:8px">📅</div>` +
          `<h2 style="margin:0 0 8px;font-size:20px;font-weight:800">아카이브</h2>` +
          `<p style="margin:0 0 20px;font-size:13px;line-height:1.55;color:var(--ink2,#a8b0bd)">내 구글 드라이브에 채널·시청 체크·메모를 자동 저장해요.<br>구글 계정으로 로그인해 주세요.</p>` +
          `<button type="button" id="authGateBtn" class="btn-primary" style="width:100%;padding:13px 16px;font-size:14px;font-weight:700;border-radius:12px">구글 계정으로 시작하기</button>` +
          `<div id="authGateMsg" style="margin-top:12px;font-size:12px;min-height:18px;color:var(--sun,#f5b942)"></div>` +
        `</div>`;
      document.body.appendChild(gate);
      const btn = $('authGateBtn');
      const msg = $('authGateMsg');
      btn.onclick = async () => {
        btn.disabled = true;
        msg.textContent = '구글 계정 연결 중…';
        try {
          await requestToken(true);
          msg.textContent = '드라이브 기록 확인 중…';
          await drivePullThenPush(true);
          gate.remove();
          resolve();
        } catch (e) {
          msg.textContent = (e && e.message) || '연결하지 못했어요. 다시 눌러 주세요.';
          btn.disabled = false;
        }
      };
    });
  }

  async function boot(){
    if (!driveConnected()) {
      setLoading(false);
      await showAuthGate();
    }
    setLoading(true);
    loadChannelOverrides();
    loadSummaries();
    loadClips();
    loadCustomVideos();
    loadLedger();
    loadLedgerMeta();
    loadLedgerView();
    await Promise.all([loadLiverDict(), loadSearchSynonyms(), loadTagRules()]);   /* 라이버 사전·동의어·태그 규칙 */
    /* v125 — 스크랩 사진 색인(IndexedDB)을 먼저 읽고, 옛 저장본의 사진을 옮긴 뒤에 첫 렌더 */
    await loadPhotoIndex();
    try { await migratePhotosToIdb(); } catch (e) { try { console.warn('[archive] 사진 이동 실패', e); } catch (_) {} }

    /* 기본 접속은 빈 화면 — 내 최애가 친구에게 보이지 않는다.
       기본 카탈로그는 ?preset=jjoo 로 직접 열거나, 이미 기록이 있는 내 기기, 내 드라이브 백업으로만 켜진다. */
    const params = new URLSearchParams(location.search);
    const presetParam = (params.get('preset') || '').toLowerCase();
    if (localStorage.getItem(PRESET_KEY) === null) {
      let hasMine = false;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && /^(watched_|todo_|star_|memo_|ts_|custom_ev_|bg_fav_ch)/.test(k)) { hasMine = true; break; }
      }
      if (hasMine) localStorage.setItem(PRESET_KEY, PRESET_JJOO);
    }
    if (presetParam === PRESET_OGU) {
      enableBuiltin(true, PRESET_OGU);
      try {
        const allowSet = new Set(OGU_CHANNEL_IDS);
        const rawFav = JSON.parse(localStorage.getItem('bg_fav_ch') || 'null');
        if (Array.isArray(rawFav)) {
          const cleaned = rawFav.filter(id => allowSet.has(id) || String(id).startsWith('yt_'));
          if (cleaned.length !== rawFav.length) localStorage.setItem('bg_fav_ch', JSON.stringify(cleaned.length ? cleaned : OGU_DEFAULT_FAV));
        }
      } catch (_) {}
    } else if (presetParam === PRESET_JJOO || presetParam === 'builtin' || presetParam === '1') enableBuiltin(true, PRESET_JJOO);

    try {
      if (builtinEnabled()) {
        const [chDoc, man] = await Promise.all([
          fetchJSON('data/channels.json?v=' + APP_VERSION),
          fetchJSON('data/manifest.json?v=' + APP_VERSION).catch(() => null)
        ]);
        const allow = new Set(presetChannelIds());
        S.channels = (chDoc.channels || []).filter(c => allow.has(c.id));
        setCatalogLivers(chDoc.channels || []);
        S.manifest = man;
        S.channels.forEach(c => { if (SHORT_NAMES[c.id]) c.name = SHORT_NAMES[c.id]; S.chMap[c.id] = c; });
      } else {
        S.channels = [];
        S.manifest = null;
      }
      mergeCustomChannels();
      applyChannelOverrides();
    } catch (e) {
      setLoading(false);
      epListEl.innerHTML = '<div class="empty-state">데이터를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</div>';
      console.error(e);
      return;
    }
    readBootState();
    bindEvents();
    ensureSetlists();   /* Setlist 곡 제목 검색 · 상세 패널용 — 백그라운드로 미리 받아 둔다 */
    initGestures();
    wireSegMini();        /* 미니바 버튼(반복 포함)은 재생 전에도 아이콘이 보이게 부팅 때 한 번 연결한다 */
    initSheetGestures();
    initSortGuards();
    try { await ensureScope(S.curCh); } catch (e) { console.warn(e); }
    setLoading(false);
    renderAll();
    if (S.tab === 'settings') renderSettingsPage();
    prefetchRest();
    refreshStaleCustom();
    registerSW();
    subsBooted = true;            /* 여기서부터 켜고 끈 라이버가 공용 시트로 나간다 */
    scheduleSubsSync();
    if (restoreSyncSession()) {
      drivePullThenPush().then(async ch => {
        /* 드라이브 백업이 기본 채널을 켜 두었다면(내 백업) 이 기기에서도 이어서 불러온다 */
        const lacksBuiltin = builtinEnabled() && !S.channels.some(c => presetPersonalIds().includes(c.id));
        if (lacksBuiltin) {
          try {
            const [chDoc, man] = await Promise.all([
              fetchJSON('data/channels.json'),
              fetchJSON('data/manifest.json').catch(() => null)
            ]);
            const allow = new Set(presetChannelIds());
            const builtinList = (chDoc.channels || []).filter(c => allow.has(c.id));
            setCatalogLivers(chDoc.channels || []);
            S.channels = builtinList.concat(S.channels.filter(c => !builtinList.some(b => b.id === c.id)));
            S.channels.forEach(c => { S.chMap[c.id] = c; });
            if (man) S.manifest = man;
            S.fav = loadFav();
            if (S.curCh !== 'all' && !S.chMap[S.curCh]) S.curCh = S.fav[0] || 'all';
            scheduleSubsSync();
            applyChannelOverrides();
            try { await ensureScope(S.curCh); } catch (e) {}
            renderChips();
            renderAll();
          } catch (e) { console.warn('builtin restore fail', e); }
          return;
        }
        if (ch) {
          mergeCustomChannels();
          S.fav = loadFav();
          if (!S.fav.length && customChannels().length) { S.fav = customChannels().map(c => c.id); saveFav(); }
          if (S.curCh !== 'all' && !S.chMap[S.curCh]) S.curCh = S.fav[0] || 'all';
          scheduleSubsSync();
          refreshStaleCustom();
          renderChips(); renderAll();
        }
      }).catch(() => {});
    }
  }

  function registerSW(){
    loadSearchSynonyms();
    loadTagRules();
    const syncKb = () => {
      const el = document.activeElement;
      const isIn = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && !el.readOnly && !el.disabled;
      document.body.classList.toggle('kb-open', !!isIn);
    };
    document.addEventListener('focusin', syncKb);
    document.addEventListener('focusout', () => setTimeout(syncKb, 60));
    if (!('serviceWorker' in navigator)) return;
    let hadCtrl = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadCtrl) location.reload();
      hadCtrl = true;
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
    });
  }

  boot();
})();
