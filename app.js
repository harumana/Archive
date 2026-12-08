/* 아카이브 — 최애 방송 편성표 웹앱
   데이터는 data/channels/{id}.json 로 쪼개져 있고, 지금 보는 스코프(최애 + 유닛)만 받아서 그린다. */
(function () {
  'use strict';

  /* ── 상수 ───────────────────────────────────────────── */
  const KIND_LABEL = {mengen:'멘겐', concert:'콘서트', goods:'굿즈/보이스', event:'이벤트', memo:'메모 · 트윗', etc:'일정'};
  const KIND_COLOR = {mengen:'#f59e0b', concert:'#ec4899', goods:'#8b5cf6', event:'#10b981', memo:'#9aa3b2', etc:'#64C8F0'};
  /* 메모 표시용 단색 라인 아이콘 (컬러 이모지 대신 currentColor) */
  const NOTE_ICON = '<svg class="fpill-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3.6H6.7A2.2 2.2 0 0 0 4.5 5.8v12.4a2.2 2.2 0 0 0 2.2 2.2h10.6a2.2 2.2 0 0 0 2.2-2.2V9z"/><path d="M13.9 3.6v3.3a2.1 2.1 0 0 0 2.1 2.1h3.4"/><path d="M8.4 12.4h7.2M8.4 15.9h4.6"/></svg>';
  const CAT_LABEL = {song:'노래', talk:'잡담', game:'게임', collab:'콜라보', mengen:'멘겐'};

  const PERSONAL_IDS = ['mana', 'haru', 'taiga', 'sunny', 'kanae', 'kanato', 'seraph', 'facs'];
  // 나만의 채널을 불러오는 Cloudflare Worker 프록시 (무료)
  const PROXY_BASE = 'https://archive-yt-proxy.hrmnt8687.workers.dev';
  // 기본 카탈로그(니지산지 8명) 프리셋 — 기본 접속은 빈 화면, ?preset=jjoo 또는 설정에서 켜면 복원
  const PRESET_KEY = 'bg_preset';
  const PRESET_JJOO = 'jjoo';
  const DEFAULT_FAV = ['mana', 'haru', 'taiga', 'sunny', 'kanae'];
  const UNIT_MEMBERS = {
    mana: ['mana', 'oriens'], haru: ['haru', 'rofmao', 'vdlz'], taiga: ['taiga', 'rhyzygy'],
    kanae: ['kanae', 'chronoir'], kanato: ['kanato', 'voltaction'], seraph: ['seraph', 'voltaction'],
    sunny: ['sunny'], facs: ['facs']
  };
  const ANNIS = [
    {ch:'mana', md:'06-29', label:'히바치 마나 생일', icon:'🎂'},
    {ch:'mana', md:'03-30', label:'히바치 마나 데뷔일', icon:'🎉'},
    {ch:'haru', md:'10-25', label:'카이다 하루 생일', icon:'🎂'},
    {ch:'haru', md:'04-02', label:'카이다 하루 데뷔일', icon:'🎉'},
    {ch:'taiga', md:'11-22', label:'카미나가 타이가 생일', icon:'🎂'},
    {ch:'taiga', md:'08-27', label:'카미나가 타이가 데뷔일', icon:'🎉'},
    {ch:'sunny', md:'04-06', label:'써니 브리스코 생일', icon:'🎂'},
    {ch:'sunny', md:'02-22', label:'써니 브리스코 데뷔일', icon:'🎉'},
    {ch:'kanae', md:'07-07', label:'카나에 생일', icon:'🎂'},
    {ch:'kanae', md:'05-02', label:'카나에 데뷔일', icon:'🎉'},
    {ch:'kanato', md:'03-25', label:'후우라 카나토 생일', icon:'🎂'},
    {ch:'kanato', md:'07-13', label:'후우라 카나토 데뷔일', icon:'🎉'},
    {ch:'seraph', md:'05-12', label:'세라프 다즐가든 생일', icon:'🎂'},
    {ch:'seraph', md:'07-13', label:'세라프 다즐가든 데뷔일', icon:'🎉'},
    {ch:'facs', md:'11-27', label:'FAC2RS 데뷔일', icon:'🎉'}
  ];
  const SHORT_NAMES = {
    mana:'히바치 마나', haru:'카이다 하루', taiga:'카미나가 타이가', sunny:'써니 브리스코',
    kanae:'카나에', kanato:'후우라 카나토', seraph:'세라프 다즐가든', facs:'FAC2RS',
    voltaction:'볼텍션', chronoir:'크로노아르', rofmao:'로후마오',
    oriens:'오리엔스', rhyzygy:'리지지', vdlz:'VΔLZ',
    speciale:'스페샬레', skm:'3SKM', splare:'스프레아', collab:'합방'
  };
  const TAB_NAMES = {
    mana:'마나', haru:'하루', taiga:'타이가', sunny:'써니',
    kanae:'카나에', kanato:'카나토', seraph:'세라프', facs:'FAC2RS'
  };

  const pad2 = n => String(n).padStart(2, '0');
  function todayStr(){
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  const TODAY = todayStr();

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
    fTodo: false, fStar: false, fMemo: sessionStorage.getItem('bg_memo') === '1',
    showShorts: localStorage.getItem('bg_show_shorts') !== '0',
    doneOnly: localStorage.getItem('bg_done_only') === '1',
    selectedDay: '', grassMode: localStorage.getItem('bg_grass_mode') || 'all',
    expandedSeries: {}, mode: 'month'
  };

  /* ── DOM ────────────────────────────────────────────── */
  const $ = id => document.getElementById(id);
  const chipsEl = $('chips'), calGridEl = $('calGrid'), epListEl = $('epList');
  const monthLabelEl = $('monthLabel'), listTitleEl = $('listTitle'), listCountEl = $('listCount');
  const syncTimeEl = $('syncTime'), sheetBack = $('sheetBack'), sheetBody = $('sheetBody');
  const sheetEl = $('sheet'), editBack = $('editBack'), editBody = $('editBody'), editSheetEl = $('editSheet');
  const pickBack = $('pickBack'), pickBody = $('pickBody'), pickSheetEl = $('pickSheet');
  const grassBox = $('grassBox'), seriesBox = $('seriesBox'), statStripEl = $('statStrip');
  const anniStripEl = $('anniStrip'), hashBarEl = $('hashBar'), loadBar = $('loadBar');

  function setLoading(on){ loadBar.classList.toggle('on', !!on); }

  let toastTimer = null;
  function toast(msg){
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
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
    if (!PERSONAL_IDS.includes(pid) || S.loadedGuest.has(pid)) return Promise.resolve();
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
  function builtinEnabled(){ return localStorage.getItem(PRESET_KEY) === PRESET_JJOO; }
  function enableBuiltin(silent){
    localStorage.setItem(PRESET_KEY, PRESET_JJOO);
    if (!silent) toast('기본 채널(니지산지 8명)을 불러왔어요');
  }
  function disableBuiltin(){
    localStorage.setItem(PRESET_KEY, 'none');  // 다음 방문에도 꺼진 채로 (재이전 방지)
    S.channels = S.channels.filter(c => !PERSONAL_IDS.includes(c.id));
    PERSONAL_IDS.forEach(id => { delete S.chMap[id]; S.loadedCh.delete(id); });
    S.fav = S.fav.filter(id => !PERSONAL_IDS.includes(id));
    if (S.curCh !== 'all' && PERSONAL_IDS.includes(S.curCh)) S.curCh = S.fav[0] || 'all';
    saveFav();
  }

  /* ── 나만의 채널 (친구 채널 · 이 브라우저에만) ───────────
     추가한 채널과 방송 목록은 localStorage 에만 저장한다.
     저장소·깃허브에는 어떤 채널 데이터도 올라가지 않는다. */
  function customChannels(){
    try {
      const arr = JSON.parse(localStorage.getItem('bg_custom_ch') || '[]');
      return Array.isArray(arr) ? arr.filter(c => c && c.id && c.channelId) : [];
    } catch (e) { return []; }
  }
  function saveCustomChannels(arr){
    localStorage.setItem('bg_custom_ch', JSON.stringify(arr));
    scheduleSync();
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
  const isPersonal = id => PERSONAL_IDS.includes(id) || customIds().includes(id);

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
      isCustomCh: true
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

  /* 니지산지 공식 이미지 컬러 — 공식 사이트 라이버 페이지 배경색 기준
     (にじさんじ Wiki 'カラーコードまとめ' 2026-12 확인). 키는 라이버 이름(일본어·영어).
     표에 없는 채널만 프사에서 색을 뽑는다. */
  const OFFICIAL_COLORS = {
    'Aadya（アディア）':'#D4AF37','Aia Amare':'#FFFEF7','Alban Knox':'#FF5F00','Aster Arcadia':'#6662A4',
    'Claude Clawmark':'#7D3CAF','Doppio Dropscythe':'#A50082','Elira Pendora':'#95C8D8',
    'Enna Alouette':'#858ED1','Finana Ryugu':'#35D9AD','Freodore':'#AA0037','Fulgur Ovid':'#FF0000',
    'Hex Haywire':'#007199','Ike Eveland':'#348EC7','Kaelix Debonair':'#CDCD00',
    'Klara Charmwood':'#DFCDBF','Kotoka Torahime':'#DC6B9A','Kunai Nakasato':'#3C6E64',
    'Kyo Kaneko':'#00AFCC','Luca Kaneshiro':'#D4AF37','Maria Marionette':'#E55A9B',
    'Meloco Kyoran':'#A09BD8','Millie Parfait':'#FEBC87','Mysta Rias':'#C3552B',
    'Nina Kosaka':'#660000','Noor（ヌール）':'#D31717','Petra Gurin':'#FFAE42','Pomu Rainpuff':'#258E70',
    'Rei7':'#4BB3CE','Reimu Endou':'#B90B4A','Ren Zotto':'#429B76','Rosemi Lovelock':'#DC3753',
    'Ryoma Barrenwort':'#952D22','Scarle Yonaguni':'#E60012','Seible':'#0A44AA',
    'Shu Yamino':'#A660A7','Sonny Brisko':'#FFF321','Uki Violeta':'#B600FF',
    'Vantacrow Bringer':'#8728E1','Ver Vermillion':'#D5345E','Vezalius Bandage':'#C34196',
    'Victoria Brightshield':'#D7D2EB','Vihaan（ビハン）':'#1F3A31','Vox Akuma':'#960018',
    'Yu Q. Wilson':'#F5EB28','Yugo Asuma':'#1F51FF','Zeal Ginjoka':'#007328','えま★おうがすと':'#B32F51',
    'える':'#E2364F','でびでび・でびる':'#444C7D','ぷりん・らら・もーど':'#FFCEF1','ぽめろ・ぱんち':'#FFEEA0','ましろ爻':'#1E2232',
    'アクシア・クローネ':'#00A6FE','アズラ セシリア':'#1B486F','アミシア ミシェラ':'#45E101','アルス・アルマル':'#7FD6E2',
    'アンジュ・カトリーナ':'#C83C35','イ シウ':'#811528','イ ロハ':'#FDFF7A','イブラヒム':'#7CA1F0','ウィフィ':'#A7FFF4',
    'エクス・アルビオ':'#5C9BBC','エトナ クリムソン':'#DC143C','エリー・コニファー':'#DAFFF9','オ ジユ':'#F1F4F4',
    'オリバー・エバンス':'#BCC37E','カエン':'#FE8114','ガオン':'#F9E072','ギルザレンⅢ世':'#002FA7',
    'グウェル・オス・ガール':'#F04B2D','シア エカフィラ':'#F2F680','シェリン・バーガンディ':'#6C2735','シスカ レオンタイン':'#FFDFA0',
    'シスター・クレア':'#DFC6A8','シン ギル':'#B0C4C7','シン ユヤ':'#7ACFAD','ジョー・力一':'#D598DD','セフィナ':'#C92235',
    'セラフ・ダズルガーデン':'#DC3C41','ゼア コルネリア':'#FBEC5D','ソ ナギ':'#7C86DE','ソフィア・ヴァレンタイン':'#C8C3DC',
    'タカ ラジマン':'#303764','チェ アラ':'#FF6064','デレム カド':'#F6D4DF','ドーラ':'#A83E4A','ナ セラ':'#FEECF3',
    'ナギサ アルシニア':'#CC338B','ナラ ハラマウン':'#26C2CD','ニュイ・ソシエール':'#D24E5F','ハ ユン':'#B14D4D',
    'ハクレン':'#C8FFFF','ハナ マキア':'#FFEFD5','ハン チホ':'#645E5D','バン ハダ':'#DDBC0B','ヒョナ エラティオラ':'#800020',
    'フミ':'#F4E49D','フレン・E・ルスタリオ':'#EC1D2F','ベルモンド・バンデラス':'#683D46','ボンニフィエール プラナジャ':'#00FFCD',
    'ミカ メラティカ':'#DDBFF8','ミユ オッタフィア':'#FFAB75','ミラン・ケストレル':'#2C35BD','ミン スゥーハ':'#5AC8FF',
    'メリッサ・キンレンカ':'#D3F377','モイラ':'#91ABD0','ヤン ナリ':'#FAD1D6','ユ ルリ':'#FDEFEC','ライ ガリレイ':'#7DF9FF',
    'ライラ アルストロエメリア':'#F78181','ラトナ・プティ':'#F36C21','リクサ ディレンドラ':'#FF0103','リゼ・ヘルエスタ':'#42FFFF',
    'リュ ハリ':'#96CEEB','リュール・ファクトゥール':'#FFBDC2','ルイス・キャミー':'#E86A74','ルンルン':'#D8E9FC',
    'レイン・パターソン':'#F74848','レオス・ヴィンセント':'#234A87','レザ アファンルナ':'#765CB8','レヨン':'#558E8D',
    'レヴィ・エリファ':'#FF5A00','ロビュスト・ファクトゥール':'#AED8F9','ローレン・イロアス':'#C10E49','ローロー':'#FE8114',
    '一橋綾人':'#9FCEC9','七瀬すず菜':'#9DD9B9','三枝明那':'#F03C32','不破湊':'#BF69F4','久遠千歳':'#FBD5F1',
    '九里詠太':'#CC8F7A','五十嵐梨花':'#FF8C3C','五木左京':'#F3A4A9','伊波ライ':'#DCFF50','伏見ガク':'#FFCB5B',
    '佐伯イッテツ':'#8C4664','倉持めると':'#EB4682','健屋花那':'#FF2FA2','先斗寧':'#5A7DFF','八朔ゆず':'#FCCA4D',
    '出雲霞':'#A9D6E3','剣持刀也':'#A590AF','加賀美ハヤト':'#B9ADB9','勇気ちひろ':'#7BB3EE','北小路ヒスイ':'#38B48B',
    '北見遊征':'#FF6E1E','十河ののは':'#7DC7B0','千凛あゆむ':'#543298','卯月コウ':'#F9E97A','叢雲カゲツ':'#6EB487',
    '叶':'#ABD3D8','司賀りこ':'#FFE36C','名伽尾アズマ':'#F7A57D','周央サンゴ':'#EF8468','四季凪アキラ':'#235AAA',
    '城瀬いすみ':'#E5E2F6','塚原大地':'#4A4A5C','壱百満天原サロメ':'#CD3796','夕陽リリ':'#BFFFFF','夜牛詩乃':'#BD81D4',
    '夜見れな':'#F7265A','夢月ロア':'#D8368D','夢追翔':'#AC324B','天ヶ瀬むゆ':'#FA5578','天宮こころ':'#C5EDFF',
    '奈羅花':'#A02655','宇佐美リト':'#FAC31E','宇志海いちご':'#FFCACE','安土桃':'#F295CE','家長むぎ':'#FF899D',
    '小々波いるか':'#4270B2','小柳ロウ':'#5A5FAA','小清水透':'#CDA5FF','小野町春香':'#FF336E','山田龍一郎':'#82ACC8',
    '山神カルタ':'#384B5A','弦月藤士郎':'#B43246','御伽原江良':'#FFBE5C','御子神琴音':'#D0669A','愛園愛美':'#F98FB7',
    '戌亥とこ':'#92F3A4','成瀬鳴':'#E06489','文野環':'#EBDDB4','早乙女ベリー':'#DF6D7C','早瀬走':'#AA7BE8',
    '明楽レイ':'#A9CEEC','星導ショウ':'#A58CDC','星川サラ':'#FAB80D','春崎エアル':'#4B5F9E','月ノ美兎':'#E43F3B',
    '月見しずく':'#E354AF','朝日南アカネ':'#B7282E','本間ひまわり':'#FBE340','来栖夏芽':'#8AD1EF','東堂コハク':'#EA930A',
    '栞葉るり':'#2887FF','桜凛月':'#C57FC7','梢桃音':'#FFC6E2','森中花咲':'#C8F39A','椎名唯華':'#F1C8DE',
    '榊ネス':'#C2AAE6','樋口楓':'#FBAF71','水面まどか':'#FF8184','海夜叉神':'#7DC5ED','海妹四葉':'#FFE632',
    '渋谷ハジメ':'#D7FAD7','渚トラウト':'#77B6C2','渡会雲雀':'#192332','瀬戸美夜子':'#C4FF2B','物述有栖':'#81D4E2',
    '猫屋敷美紅':'#FF8C73','獅子堂あかり':'#FFD728','珠乃井ナナ':'#63AED9','甲斐田晴':'#4DD7E3','男虎':'#442657',
    '町田ちま':'#80C8EF','白砂あやね':'#54A2E5','白雪巴':'#6E3FE7','皇れお':'#EEB1CC','相羽ういは':'#324CAC',
    '矢車りね':'#FEECD8','石神のぞみ':'#E6325F','社築':'#B6C6F2','神永タイガ':'#E4D571','神田笑一':'#F4D35B',
    '空星きらめ':'#44DDF4','立伝都々':'#C31E5A','竜胆尊':'#745BFF','童田明治':'#E34E4F','笹木咲':'#EF9AAF',
    '篠宮ゆの':'#AAD9F4','綺沙良':'#846FC7','緋八マナ':'#64C8F0','緑仙':'#5DCCAB','舞元啓介':'#094078',
    '花畑チャイカ':'#40CF84','花籠つばさ':'#818FBF','葉加瀬冬雪':'#EEFFFF','葉山舞鈴':'#72D5CE','葛葉':'#ACA7BB',
    '蝸堂みかる':'#FFE673','西園チグサ':'#3A8FB7','語部紡':'#07A4E3','赤城ウェン':'#FF8C9B','赤羽葉子':'#CA636C',
    '轟京子':'#E66186','遠北千南':'#FCC5DC','郡道美玲':'#A20063','酒寄颯馬':'#BA6EA5','鈴原るる':'#FFADBB',
    '鈴木勝':'#7B788A','鈴谷アキ':'#F2F9C3','鈴鹿詩子':'#FA4F62','鏑木ろこ':'#198CAA','長尾景':'#625DA1',
    '闇夜乃モルル':'#EC4676','雨森小夜':'#756F7D','雪城眞尋':'#B4E9FF','雪汝':'#85AFE9','雲母たまこ':'#FFD264',
    '静凛':'#745399','風楽奏斗':'#F0F0F5','飛鳥ひな':'#FAD8DC','魁星':'#0C6F72','魔使マオ':'#C93965',
    '魔界ノりりむ':'#EF6F94','鷹宮リオン':'#CC3D7B','黒井しば':'#585C82','黛灰':'#086776',
  };
  function normName(s){
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[\s\u3000·・,./\\|()\[\]{}'"“”‘’\-–—_~〜!！?？:：+＋&＆#]/g, '');
  }
  /* 이름 → 공식 색. ① 표에 정확히 있는 이름 ② 아카이브 채널(유닛 달력 포함) 이름 ③ 채널 제목에 들어 있는 이름 */
  function officialColorFor(...names){
    const list = names.filter(Boolean).map(normName).filter(Boolean);
    if (!list.length) return '';
    for (const k of list) if (OFFICIAL_COLORS_BY_NORM[k]) return OFFICIAL_COLORS_BY_NORM[k];
    for (const k of list) {
      const mine = (S.channels || []).find(c => {
        if (!c || !c.color) return false;
        return [c.ja, c.name, c.alias, SHORT_NAMES[c.id]].filter(Boolean).map(normName).includes(k);
      });
      if (mine) return mine.color;   // 유닛·그룹 달력은 아카이브와 같은 색으로
    }
    for (const [k, hex] of OFFICIAL_COLOR_LIST) {
      if (k.length < 3) continue;
      if (list.some(n => n.includes(k))) return hex;
    }
    return '';
  }
  const OFFICIAL_COLOR_LIST = Object.keys(OFFICIAL_COLORS).map(k => [normName(k), OFFICIAL_COLORS[k]]);
  const OFFICIAL_COLORS_BY_NORM = OFFICIAL_COLOR_LIST.reduce((m, x) => { if (x[0]) m[x[0]] = x[1]; return m; }, {});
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
  const SYNC_KEY_RE = /^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|bg_)/;
  const syncState = { token: '', exp: 0, fileId: '', scopeIdx: 0, lastSaved: 0, busy: false, err: '', gis: null };

  function driveConnected(){ return !!syncState.token && Date.now() < syncState.exp - 30000; }

  function savePayload(){
    const out = {
      version: 1,
      updatedAt: new Date().toISOString(),
      preset: builtinEnabled() ? PRESET_JJOO : '',
      customChannels: customChannels(),
      summaries: localSummaries(),
      tags: loadTags(),
      keys: {}
    };
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k === TOKEN_KEY) continue;
      if (SYNC_KEY_RE.test(k)) out.keys[k] = localStorage.getItem(k);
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
            try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ t: syncState.token, e: syncState.exp, s: syncState.scopeIdx })); } catch (e) {}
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
      if (!newer) return;
      const merged = Object.assign({}, rec, {title: rec.title || (S.items.get(id) ? (S.items.get(id).koTitle || S.items.get(id).title) : '')});
      try {
        localStorage.setItem(SUM_PREFIX + id, JSON.stringify(merged));
        sumMap[id] = merged;
        changed = true;
      } catch (e) {}
    });
    const keys = remote.keys || {};
    let tagsFromKeys = false;
    Object.keys(keys).forEach(k => {
      if (!SYNC_KEY_RE.test(k) || k === 'bg_custom_ch' || k === 'bg_fav_ch' || k === 'bg_preset') return;
      if (localStorage.getItem(k) === null) {
        localStorage.setItem(k, keys[k]);
        changed = true;
        if (k === TAG_KEY) tagsFromKeys = true;
      }
    });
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
    try {
      const local = customChannels();
      const byId = new Map(local.map(c => [c.channelId, c]));
      (remote.customChannels || []).forEach(c => {
        if (c && c.channelId && !byId.has(c.channelId)) { byId.set(c.channelId, c); changed = true; }
      });
      if (changed) localStorage.setItem('bg_custom_ch', JSON.stringify(Array.from(byId.values())));
    } catch (e) {}
    if (!localStorage.getItem(PRESET_KEY) && remote.preset) { localStorage.setItem(PRESET_KEY, PRESET_JJOO); changed = true; }
    if (changed) { loadSummaries(); loadTags(true); }   // keys 로 들어온 summary_* · bg_tags 도 메모리에 반영
    return changed;
  }

  async function drivePullThenPush(){
    if (!driveConnected()) return false;
    const remote = await downloadDrive();
    mergeRemote(remote);
    await uploadDrive(savePayload());
    syncState.err = '';
    return true;
  }

  async function drivePush(){
    if (!driveConnected() || syncState.busy) return false;
    syncState.busy = true;
    try { await uploadDrive(savePayload()); syncState.err = ''; return true; }
    catch (e) { syncState.err = (e && e.message) || '저장 실패'; return false; }
    finally { syncState.busy = false; }
  }

  let syncTimer = null;
  function scheduleSync(){
    if (!driveConnected()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { drivePush(); }, 4000);
  }

  function restoreSyncSession(){
    let raw = null;
    try { raw = sessionStorage.getItem(TOKEN_KEY); } catch (e) {}
    if (!raw) return false;
    try {
      const o = JSON.parse(raw);
      if (o && o.t && o.e && Date.now() < o.e - 30000) {
        syncState.token = o.t; syncState.exp = o.e; syncState.scopeIdx = o.s || 0;
        return true;
      }
    } catch (e) {}
    return false;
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

  function mergeCustomChannels(){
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
    unitOf(ch).forEach(id => ids.add(id));
    linkedUnits(ch).forEach(id => ids.add(id));
    return allChannelIds().filter(id => ids.has(id));
  }

  async function ensureScope(ch){
    await Promise.all(scopeChannels(ch).map(loadChannel));
    if (ch !== 'all' && PERSONAL_IDS.includes(ch)) await loadGuest(ch);
  }
  async function ensureAll(){ await Promise.all(allChannelIds().map(loadChannel)); }

  /* 유휴 시간에 나머지 채널을 미리 받아 둔다 → '전체'가 즉시 열린다 */
  function prefetchRest(){
    if (!S.channels.length) return;
    const idle = window.requestIdleCallback || (cb => setTimeout(cb, 400));
    const rest = allChannelIds().filter(id => !S.loadedCh.has(id));
    const guests = PERSONAL_IDS.filter(id => !S.loadedGuest.has(id));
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
    const h = Number(m[1]) % 24, min = m[2];
    const ap = h >= 12 ? 'PM' : 'AM';
    let h12 = h % 12;
    if (h12 === 0 && ap === 'PM') h12 = 12;
    if (h12 === 0 && ap === 'AM') h12 = 12;
    return `${ap} ${h12}:${min}`;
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
    if (it && it.customImg) return it.customImg;
    if (it && it.isCustom) return customFallbackThumb(it);
    return `https://i.ytimg.com/vi/${encodeURIComponent(it.id)}/mqdefault.jpg`;
  }
  function ytUrlOf(it){
    if (it.isCustom) return it.url || '';
    return `https://www.youtube.com/watch?v=${encodeURIComponent(it.id)}`;
  }

  function getCustomItems(){
    const arr = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('custom_ev_')) {
        try {
          const obj = JSON.parse(localStorage.getItem(k) || 'null');
          if (obj && obj.id) arr.push(obj);
        } catch (e) {}
      }
    }
    return arr;
  }
  function allItems(){
    const base = Array.from(S.items.values());
    return getCustomItems().length ? base.concat(getCustomItems()) : base;
  }
  function findItemById(id){
    const local = S.items.get(id);
    if (local) return local;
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
  function normSummaryRec(v){
    if (v == null) return null;
    if (typeof v === 'string') {
      const t = v.trim();
      return t ? {text: t, updatedAt: '', source: '', title: ''} : null;
    }
    if (typeof v !== 'object') return null;
    const raw = v.text != null ? v.text : (v.summary != null ? v.summary : (v.body != null ? v.body : ''));
    const text = String(raw || '').trim();
    if (!text) return null;
    return {
      text,
      updatedAt: String(v.updatedAt || v.updated_at || v.savedAt || ''),
      source: String(v.source || ''),
      title: String(v.title || '')
    };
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
  function setSummary(id, text, source){
    const rec = normSummaryRec({text: text, updatedAt: new Date().toISOString(), source: source || 'paste'});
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
      if (!rec || !rec.text) return;
      const it = S.items.get(id);
      out[id] = {
        text: rec.text,
        updatedAt: rec.updatedAt || '',
        source: rec.source || '',
        title: (it && (it.koTitle || it.title)) || rec.title || '',
        ch: (it && it.ch) || '',
        date: (it && it.date) || ''
      };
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
    if ('isUnit' in patch) { if (patch.isUnit) cur.isUnit = true; else delete cur.isUnit; }
    if ('group' in patch) { const g = String(patch.group || '').trim().slice(0, 30); if (g) cur.group = g; else delete cur.group; }
    if ('members' in patch) { const m = (patch.members || []).filter(Boolean).slice(0, 20); if (m.length) cur.members = m; else delete cur.members; }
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

  function shortName(c){ return (c && (c.alias || SHORT_NAMES[c.id] || c.name)) || ''; }
  function tabName(c){ return (c && (c.alias || TAB_NAMES[c.id] || c.name)) || ''; }

  function isChannelOn(id){ return (S.fav || []).includes(id); }

  /* 이 채널을 볼 때 함께 보여줄 채널들 (기본은 UNIT_MEMBERS, 내가 고르면 그 목록) */
  function unitOf(ch){
    const c = S.chMap[ch];
    if (c && Array.isArray(c.members) && c.members.length) return [ch].concat(c.members.filter(x => x !== ch));
    return (UNIT_MEMBERS[ch] || [ch]).slice();
  }
  /* 나를 "함께 볼 멤버"로 지정한 채널들 (+ 나를 유닛·그룹으로 지정한 내 채널들) */
  function linkedUnits(memberId){
    const out = new Set();
    S.channels.forEach(c => {
      if (c.id === memberId) return;
      if (Array.isArray(c.members) && c.members.includes(memberId)) { out.add(c.id); return; }
      if (c.group) {
        const sub = channelByToken(c.group);
        if (sub && sub.id === memberId) out.add(c.id);
      }
    });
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
    const explicit = (c && (c.group || (c.custom ? '' : c.unit))) ? String(c.group || c.unit) : '';
    const toks = explicit.split(/\s*[·・|,]\s*/).map(s => s.trim()).filter(Boolean);
    if (toks.length) return toks;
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
    if (S.curCh === 'all') {
      // 전체: 켜둔 채널(내 최애)의 영상 + 그 채널들이 엮인 유닛·합방만
      if (isChannelOn(it.ch)) return true;
      const meta = S.chMap[it.ch];
      if (meta && meta.isUnit && Array.isArray(meta.members) && meta.members.some(isChannelOn)) return true;
      if (meta && meta.group) {
        const sub = channelByToken(meta.group);
        if (sub && isChannelOn(sub.id)) return true;
      }
      const related = PERSONAL_IDS.filter(pid => unitOf(pid).includes(it.ch));
      if (related.some(isChannelOn)) return true;
      if (Array.isArray(it.guests) && it.guests.some(isChannelOn)) return true;
      return false;
    }
    const list = unitOf(S.curCh);
    if (list && list.includes(it.ch)) return true;
    if (it.ch === S.curCh) return true;
    if (linkedUnits(S.curCh).includes(it.ch)) return true;   // 이 멤버와 연결해 둔 유닛 채널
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
  function chLabel(it){
    if (it.ch === 'collab' && Array.isArray(it.guests) && it.guests.length) {
      return '합방 · ' + it.guests.map(g => TAB_NAMES[g] || SHORT_NAMES[g] || g).slice(0, 2).join(', ');
    }
    return it.chName || shortName(chObj(it));
  }

  function isShort(it){
    const t = (it.title || '').toLowerCase();
    if (t.includes('#short')) return true;
    const p = (it.duration || '').split(':').map(Number);
    return p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) && (p[0] * 60 + p[1]) <= 65;
  }
  function isUpcoming(it){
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
  const UNIT_CH_IDS = ['oriens', 'rofmao', 'vdlz', 'rhyzygy', 'chronoir', 'voltaction', 'speciale', 'skm', 'splare'];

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

  /* 제목 키워드 — 일본어·한국어·영어 방송 제목에 맞춰 넓게 */
  const CAT_KW = {
    mengen: ['メン限', 'メンバー限定', 'メンバーシップ限定', 'メンバーシップ', 'メンシプ', '会員限定', '멘겐', '멤버십', '멤버 한정', 'members only', 'members-only'],
    song: [
      '歌枠', '歌ってみた', '歌配信', '歌い手', 'うた', '弾き語り', '弾いてみた', 'カラオケ', 'karaoke', 'singing', '노래', '노래방', '커버', 'カバー', 'music', '音楽', '演奏', 'リサイタル', 'セッション', 'concert', '콘서트',
      'official mv', '踊ってみた', '踊っ', '歌詞', 'アカペラ', 'acapella', '合唱', '歌唱', '楽曲', 'オリジナル曲', '試聴', 'xfd', 'ダンス', 'ボカロ', '歌', 'アルバム', 'シングル', 'remix', 'リミックス', 'feat'
    ],
    talk: [
      '雑談', 'ざつだん', '朝活', '夜活', 'まったり', 'ゆるり', 'ゆったり', 'のんびり', '癒し', 'チル', 'おはよう', 'はなし', 'おしゃべり', 'おやつ', 'お茶', 'カフェ', '카페', '점심', '아침',
      '昼夜逆転', '初配信', '記念配信', '記念', '기념', '告知', 'お知らせ', 'おしらせ', '報告', '振り返り', '反省会', '質問', '相談', 'マシュマロ', 'ましゅまろ', '凸待ち', 'お披露目', '新衣装', '新ビジュアル', '新ボイス',
      '3d', 'アフタートーク', 'after talk', '同時視聴', '동시시청', 'リアクション', 'reaction', '리액션', '作業配信', '作業用', '手料理', '料理', '食べ', 'ご飯', 'ごはん', '試食', '買い物', '散歩',
      'フリートーク', 'free talk', 'トーク', 'ラジオ', 'radio', 'vlog', '브이로그', '잡담', '소통', '일상', '먹방', '쿡방', '요리', '회고', '근황', '생일', '誕生日', 'anniversary', '記念日',
      '視聴者参加', 'アンケート', 'クイズ', '퀴즈', '読み聞かせ', '朗読', '座談会', '인사', '挨拶', '인터뷰', 'インタビュー', '특별', '特別番組', 'お祝い', '축하',
      '수다', '썰', '티키타카', '일기', '日記', 'ボイス', 'グッズ', 'goods', 'お菓子', '뉴스', 'news', 'ニュース', '공지', '선물', 'プレゼント', '모의고사', '종강', '개강', '출근', '퇴근',
      '会議', '회의', 'お便り', '연하장', '年賀状', '初めまして', 'はじめまして', '드라이브', '리뷰', 'review', '소개', '紹介', 'おすすめ', '추천', '이야기', 'リラックス', 'asmr'
    ],
    game: [
      'マインクラフト', 'マイクラ', '마크', '원신', '젤다', '마리오', '마리카', 'マリカ', 'マリパ', '포켓몬', 'ポケモン', 'ぽこあ', 'ぽこ あ', '스플래툰', 'スプラ', 'スプラトゥーン', '에이펙스', 'apex', 'ヴァロ', 'valorant', '발로란트',
      'スト6', 'ストリートファイター', '스파6', '雀魂', 'じゃんたま', '작혼', '麻雀', 'マージャン', 'デッドバイデイライト', 'dbd', 'gta', 'minecraft', 'roblox', 'ロブロックス', 'カービィ', '커비', 'ホラゲ', 'ホラー', '호러',
      'ダンガンロンパ', 'モンハン', 'モンスターハンター', '몬헌', 'あつ森', 'あつまれ', 'スマブラ', '大乱闘', 'テトリス', '테트리스', 'シャドバ', 'シャドウバース', 'ポケモンunite', 'スイカゲーム', 'ウマ娘', '프로세카', 'プロセカ', 'ブルアカ', '블루아카', 'アークナイツ', '명일방주', 'にじark',
      'ゲーム', '게임', '実況', '初見プレイ', '初見', '神ゲー', 'クリア', '게이머', 'ゲーマー', 'pcゲーム', 'インディーゲーム', 'steam', '스팀', '롤', '배그', '콘솔', '닌텐도', '스위치', 'オーバーウォッチ', '오버워치', '명조', '스타레일', '리그오브레전드', '하스스톤', '던파', '메이플', '보드게임',
      'ボードゲーム', 'パズル', 'パーティゲーム', 'アクションゲーム', 'rpg', '脱出ゲーム', '謎解き', 'マリオパーティ', '桃鉄', 'ドンキーコング', 'どうぶつの森', '牧場', '牧場物語', 'サバイバル', 'ローグライク', 'ローグライト',
      'among us', 'amongus', 'phasmophobia', 'content warning', 'lethal company', 'lethal', 'subnautica', 'stardew', 'terraria', 'tekken', '鉄拳', 'street fighter', 'overwatch', 'fortnite', '포르나이트', 'genshin', 'honkai', 'split fiction', 'it takes two', 'モンスト', 'パワプロ', 'ウイイレ', 'efootball', 'ark survival',
      'バイオハザード', 'biohazard', 'silent hill', 'サイレントヒル', 'deadlock', 'elden', 'エルデン', 'ピクミン', '피크민', '漢字', '폴아웃', 'ポケモンgo', 'ポケスリ', 'ポケモンスリープ', 'サンドボックス', 'クラフト', 'イカ祭り', 'スプラ', 'フォートナイト', 'レゴ', 'レトロゲーム', 'ファミコン', 'switch', 'ps5',
      'sekiro', 'liminal', 'powerwash', 'aion2', 'パチスロ', 'スロット', 'カジノ', '포커', '人狼', '마피아', 'ボンバーマン', 'ぷよぷよ', 'テイルズ', 'ドラクエ', 'ドラゴンクエスト', 'ファイナルファンタジー', 'ff14', 'ff7', 'ワイルズ', 'エルデンリング', '테일즈', '던전', '図鑑', 'スカッシュ', 'サーモンラン', 'ぷにぷに', 'サカつく', 'ホロウナイト', 'メガテン', 'ペルソナ', 'バトロワ'
    ],
    collab: [
      'コラボ', '합방', 'オフコラボ', 'にじクアドラ', '相方', '対決', '대결', '打ち上げ', 'くろなん', 'ろふまお', '凸待ち', '凸', '合流', '集合', '共演', 'ゲスト', 'guest', '連動', '共同', '協力', 'でんぺ',
      '顔合わせ', 'スクリム', 'チーム', '팀', '対談', '대담', '합동', '연합', 'と一緒', '와 함께', '같이', 'collab', '콜라보', '참가', '参加型', '同時配信', '동시방송', '서버', '×'
    ]
  };
  const CAT_RE = {
    song: [/\bmv\b/, /\bsing\b/, /\bsong\b/, /\bcover\b/, /\bdj\b/],
    talk: [/\bchat\b/, /\btalk\b/, /\bvlog\b/, /\b3d\b/, /\basmr\b/],
    game: [/\bapex\b/, /\blol\b/, /\bark\b/, /\brepo\b/, /\blethal\b/, /\bdbd\b/, /\bgta\b/, /\brpg\b/, /\bfps\b/, /\bgame\b/, /\bplay\b/, /\bow\b/],
    collab: [/\bvs\.?\b/, /\bw\//, /\bft\.?\b/],
    mengen: [/\bmembers?\b/]
  };

  const autoTagCache = new Map();
  function baseTagsOf(it){
    const t = ((it.title || '') + ' ' + (it.koTitle || '')).toLowerCase();
    const hit = c => (CAT_KW[c] || []).some(k => t.includes(k)) || (CAT_RE[c] || []).some(re => re.test(t));
    const has = {};
    CAT_ORDER.forEach(c => { has[c] = hit(c); });
    const chMeta = S.chMap[it.ch];
    const isUnitCh = UNIT_CH_IDS.includes(it.ch) || !!(chMeta && chMeta.isUnit);
    if (it.ch === 'collab' || (Array.isArray(it.guests) && it.guests.length > 0) || (isUnitCh && !has.mengen)) has.collab = true;
    // 내용 태그가 하나도 안 잡히면 게임(멤버십·내 채널은 잡담)으로 둔다
    if (!has.song && !has.talk && !has.game && !has.collab) has[has.mengen || it.isCustomCh ? 'talk' : 'game'] = true;
    return CAT_ORDER.filter(c => has[c]).map(c => CAT_LABEL[c]);
  }

  /* 시리즈 이름도 태그로 — 같은 이름이 2번 이상 나오는 것만 진짜 시리즈다 */
  const SERIES_JUNK = ['雑談', 'ざつだん', '歌枠', '歌ってみた', '歌配信', '弾き語り', '弾いてみた', '踊ってみた', 'カバー', 'ゲーム', 'ゲーム実況', '実況', 'コラボ', 'メン限', 'メンバー限定', 'メンバーシップ', '同時視聴', '朝活', '夜活', '凸待ち', '切り抜き', 'きりぬき', '演奏切り抜き', 'shorts', 'short', 'ショート', '告知', 'お知らせ', 'おしらせ', '記念', '記念配信', '振り返り', '初配信', 'おはよう', '잡담', '노래', '게임', '커버', '멘겐', '멤버십', '기념', '생일', '誕生日', '연하장', '年賀状', 'アニメ', '애니', 'pv', '티저', '티저pv', '리액션', 'リアクション', '동시시청', '雑談配信', 'おしゃべり'];
  const SERIES_JUNK_NORM = new Set(SERIES_JUNK.map(normTagKey));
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
  function seriesFreqMap(){
    const n = S.items.size + getCustomItems().length;
    if (seriesFreqCache.n === n) return seriesFreqCache.map;
    const map = {};
    allItems().forEach(it => {
      if (it.isCustom) return;
      const raw = extractSeriesKey(it);
      if (raw) map[raw] = (map[raw] || 0) + 1;
    });
    seriesFreqCache = { n, map };
    return map;
  }
  function seriesTagOf(it){
    if (it.isCustom) return '';
    const raw = extractSeriesKey(it);
    if (!raw) return '';
    if ((seriesFreqMap()[raw] || 0) < 2) return '';
    const k = String(raw)
      .replace(/[#＃][^\s#＃]+/g, ' ')
      .replace(/[（(][^)）]*[)）]/g, ' ')
      .replace(/[『』「」]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!k || k.length > 20) return '';
    const n = normTagKey(k);
    if (n.length < 2) return '';
    if (BASE_NORM.has(n) || SERIES_JUNK_NORM.has(n) || channelNameNorms().has(n)) return '';
    return k;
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
  /* 화면에 보여줄 태그 — 내가 고친 태그가 있으면 그것, 없으면 자동 태그 */
  function getTags(it){
    const mine = getUserTags(it.id);
    return mine ? mine.slice() : autoTags(it);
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
    if (/メン限|メンバー限定|メンバーシップ限定|メンバーシップ|멘겐|멤버십\s*한정|멤버\s*한정|멤버한정/.test(raw)) return '멘겐 (멤버십 한정)';
    if (raw.includes('朝活')) return '아사카츠 (아침방송)';
    const m = /^【([^】]+)】/.exec(raw);
    if (m) {
      const k = m[1].replace(/[#＃]\s*[0-9０-９]+.*/g, '').replace(/[（(][^)）]*[)）]/g, '').trim();
      if (k.length >= 2) return k;
    }
    const clean = raw.replace(/[#＃]\s*[0-9０-９]+/g, '').trim();
    if (/에덴|elden ring/i.test(clean)) return 'ELDEN RING';
    if (/원신|原神/.test(clean)) return '원신';
    if (/fields of mistria/i.test(clean)) return 'Fields of Mistria';
    if (/vsf renovation/i.test(clean)) return 'VSF RENOVATION';
    if (/surgetown/i.test(clean)) return 'SurgeTown';
    if (/にじクアドラ/.test(clean)) return '에이펙스/롤 #にじクアドラ';
    return '';
  }

  /* ── 필터 ───────────────────────────────────────────── */
  function getBaseMonthItems(){
    return allItems().filter(it => {
      if (!it.date || !it.date.startsWith(S.curMonth)) return false;
      if (!matchItem(it)) return false;
      if (!S.showShorts && isShort(it)) return false;
      return true;
    });
  }
  function getFiltered(){
    const q = S.query.trim().toLowerCase();
    return allItems().filter(it => {
      if (!q && !S.curHash && (!it.date || !it.date.startsWith(S.curMonth))) return false;
      if ((q || S.curHash) && !it.date) return false;
      if (!matchItem(it)) return false;
      if (!S.showShorts && isShort(it)) return false;
      if (S.doneOnly && !(summaryText(it) || it.status === 'done')) return false;
      if (S.curFilter === 'watched' && !isWatched(it.id)) return false;
      if (S.curFilter === 'unwatched' && (isWatched(it.id) || isUpcoming(it))) return false;
      if (S.fTodo && !isTodo(it.id)) return false;
      if (S.fStar && !isStar(it.id)) return false;
      if (S.curCat !== 'all' && !tagKeysOf(it).has(S.curCat)) return false;
      if (S.curHash && !extractHashtags(getMemo(it.id)).includes(S.curHash)) return false;
      if (q) {
        const hay = [it.title, it.koTitle, it.summary, summaryText(it), getMemo(it.id), getTags(it).join(' '), (it.bullets || []).join(' ')].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  /* ── 내 메모 · 트윗 캡처 ───────────────────────────────
     '📝' 모드는 지금 보는 라이버 안에서
       ① 직접 추가한 메모·트윗(kind === 'memo')
       ② 방송에 남긴 한줄 후기(memo_)
     를 날짜순으로 모아 보여준다. S.curFilter === 'memo' 가 그 상태. */
  function isMemoMode(){ return !!S.fMemo; }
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
        note, imgs, url: it.url || '', custom: !!it.isCustom
      });
    });
    out.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    return out;
  }
  function memoEntriesViewed(){
    let list = memoEntries();
    const q = S.query.trim().toLowerCase();
    if (q) list = list.filter(e => [e.title, e.note, e.url].join(' ').toLowerCase().includes(q));
    if (S.curHash) list = list.filter(e => extractHashtags(e.note).includes(S.curHash));
    /* 시청 상태·보관 필터도 메모 모아보기에 그대로 */
    if (S.curFilter === 'watched') list = list.filter(e => isWatched(e.id));
    if (S.curFilter === 'unwatched') list = list.filter(e => !isWatched(e.id) && !isUpcoming(e.item || {}));
    if (S.fTodo) list = list.filter(e => isTodo(e.id));
    if (S.fStar) list = list.filter(e => isStar(e.id));
    return list;
  }
  function memoShotsOf(it){
    if (!it || !it.isCustom) return [];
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
    if (c && c.avatar) return `<span class="av has-img" style="--c:${esc(col)}"><i class="av-fb">${esc(avatarText(c))}</i><img src="${esc(c.avatar)}" alt="" loading="lazy"></span>`;
    return `<span class="av" style="--c:${esc(col)}">${esc(avatarText(c))}</span>`;
  }
  function renderChips(){
    const favs = S.fav.map(id => S.chMap[id]).filter(Boolean);
    const list = favs.slice();
    if (S.curCh !== 'all' && S.chMap[S.curCh] && !list.some(c => c.id === S.curCh)) list.push(S.chMap[S.curCh]);

    const parts = [`<button type="button" class="avchip${S.curCh === 'all' ? ' on' : ''}" data-ch="all" style="--c:#8b93a3">` +
      `<span class="av av-all">전체</span><span class="av-nm">전체</span></button>`];
    list.forEach(c => {
      parts.push(
        `<button type="button" class="avchip${S.curCh === c.id ? ' on' : ''}${isSubChannel(c) ? ' sub' : ''}" data-ch="${esc(c.id)}" style="--c:${esc(c.color)}" title="${esc(shortName(c))}">` +
        avHtml(c) + `<span class="av-nm">${esc(chipName(c))}</span></button>`
      );
    });
    parts.push(`<button type="button" class="avchip av-more" id="chMoreBtn" style="--c:#8b93a3" aria-label="라이버 순서·편집">` +
      `<span class="av">⋯</span><span class="av-nm">정렬</span></button>`);
    chipsEl.innerHTML = parts.join('');
    chipsEl.querySelectorAll('.avchip[data-ch]').forEach(btn => {
      btn.addEventListener('click', () => switchChannel(btn.dataset.ch));
    });
    const moreBtn = $('chMoreBtn');
    if (moreBtn) moreBtn.addEventListener('click', openChannelPicker);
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

  /* ── 통계 / 기념일 / 해시태그 ────────────────────────── */
  function renderStats(){
    const base = getBaseMonthItems();
    const total = base.length;
    const watched = base.filter(x => isWatched(x.id)).length;
    const todo = base.filter(x => isTodo(x.id)).length;
    const star = base.filter(x => isStar(x.id)).length;
    const pct = total ? Math.round(watched / total * 100) : 0;
    statStripEl.innerHTML =
      `<span><b>${Number(S.curMonth.slice(5))}월</b> ${total}건</span>` +
      `<span>完 <b>${watched}</b></span>` +
      `<span>保 <b>${todo}</b></span>` +
      `<span class="st-heart">♥ <b>${star}</b></span>` +
      `<div class="stat-bar"><div class="stat-fill" style="width:${pct}%"></div></div>` +
      `<span>${pct}%</span>` +
      `<button type="button" class="card-shot-btn" id="openCardBtn">요약 카드</button>`;
    const btn = $('openCardBtn');
    if (btn) btn.onclick = () => openSummaryCardSheet();
  }

  function renderAnni(){
    const pool = ANNIS.filter(a => {
      if (S.curCh === 'all') return isChannelOn(a.ch);
      return a.ch === S.curCh || unitOf(S.curCh).includes(a.ch) || linkedUnits(S.curCh).includes(a.ch);
    });
    if (!pool.length) { anniStripEl.style.display = 'none'; return; }
    const now = new Date(TODAY + 'T00:00:00');
    let best = null;
    pool.forEach(a => {
      const y = Number(TODAY.slice(0, 4));
      let dt = new Date(`${y}-${a.md}T00:00:00`);
      if (dt < now) dt = new Date(`${y + 1}-${a.md}T00:00:00`);
      const diff = Math.round((dt - now) / 86400000);
      if (!best || diff < best.diff) best = Object.assign({diff}, a);
    });
    if (!best) { anniStripEl.style.display = 'none'; return; }
    anniStripEl.style.display = '';
    const dTxt = best.diff === 0 ? '오늘!' : `D-${best.diff}`;
    anniStripEl.innerHTML =
      `<span>${best.icon} 다가오는 기념일 · <b>${esc(best.label)}</b> (${best.md.replace('-', '/')})</span>` +
      `<b>${dTxt}</b>`;
  }

  function renderHashBar(){
    const counts = {};
    allItems().forEach(it => {
      if (!matchItem(it)) return;
      extractHashtags(getMemo(it.id)).forEach(tag => { counts[tag] = (counts[tag] || 0) + 1; });
    });
    const tags = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
    const hashGroup = $('hashGroup');
    if (!tags.length) {
      if (S.curHash) S.curHash = '';
      if (hashGroup) hashGroup.style.display = 'none';
      hashBarEl.style.display = 'none';
      return;
    }
    if (hashGroup) hashGroup.style.display = '';
    hashBarEl.style.display = '';
    hashBarEl.innerHTML = tags.map(t =>
      `<button type="button" class="hpill${S.curHash === t ? ' on' : ''}" data-htag="${esc(t)}">${esc(t)} ${counts[t]}</button>`
    ).join('');
    hashBarEl.querySelectorAll('[data-htag]').forEach(btn => {
      btn.addEventListener('click', () => {
        S.curHash = S.curHash === btn.dataset.htag ? '' : btn.dataset.htag;
        renderAll();
      });
    });
  }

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
      let h = `<div class="dl-head"><b>${mm}/${dd} · 메모 ${rows.length}개</b>` +
        `<button type="button" class="dl-add-btn" id="dlMemoAddBtn">＋ 새 메모</button></div>`;
      if (!rows.length) {
        h += '<div class="dl-empty">이 날 메모가 아직 없어요.</div>';
      } else {
        h += '<div class="dl-grid">' + rows.map(r => {
          const note = r.note != null ? r.note : (r.isCustom ? (r.summary || '') : getMemo(r.id));
          const title = r.title || r.koTitle || '메모';
          return `<div class="dl-memo" data-mid="${esc(r.id)}"><b>${esc(title)}</b>` +
            `<span>${esc((note || '').replace(/\s+/g, ' ').slice(0, 80) || '사진만 있는 메모')}</span></div>`;
        }).join('') + '</div>';
      }
      el.innerHTML = h;
      const addBtn = $('dlMemoAddBtn');
      if (addBtn) addBtn.onclick = () => openAddForm(ds, null, {kind: 'memo'});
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
    const dayAnnis = ANNIS.filter(a => a.md === md && (S.curCh === 'all' || a.ch === S.curCh || unitOf(S.curCh).includes(a.ch) || linkedUnits(S.curCh).includes(a.ch)));
    const anniStr = dayAnnis.map(a => ` ${a.icon} ${a.label}`).join('');
    let html = `<div class="dl-head"><b>${mm}/${dd} · ${list.length}개${esc(anniStr)}</b><button type="button" class="dl-add-btn" id="dlAddBtn">+ 이 날 추가</button></div>`;
    if (!list.length) {
      html += '<div class="dl-empty">잡힌 일정이 없어요.</div>';
      el.innerHTML = html;
      const ab = $('dlAddBtn');
      if (ab) ab.onclick = () => openAddForm(ds);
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
      if (S.curCh === 'all' || unitOf(S.curCh).length > 1 || linkedUnits(S.curCh).length) html += `<div class="dl-name">${esc(chLabel(it))}</div>`;
      html += `<div class="dl-title">${it.isCustom ? '[' + esc(KIND_LABEL[it.kind] || '일정') + '] ' : ''}${esc(it.koTitle || it.title)}</div>`;
      html += `</div>`;
    });
    html += '</div>';
    el.innerHTML = html;
    const ab = $('dlAddBtn');
    if (ab) ab.onclick = () => openAddForm(ds);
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
      if (!it.date) return;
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
      const dayAnni = ANNIS.find(a => a.md === md && (S.curCh === 'all' || a.ch === S.curCh || unitOf(S.curCh).includes(a.ch) || linkedUnits(S.curCh).includes(a.ch)));
      const cls = ['day-cell'];
      if (dow === 0) cls.push('sun');
      if (dow === 6) cls.push('sat');
      if (ds === TODAY) cls.push('today');
      if (list.length) cls.push('has');

      const cover = coverOf(list);
      const hasDone = list.some(x => x.status === 'done');
      const hasStar = list.some(x => isStar(x.id));
      const hasMemo = dayHasMemo(list);

      html += `<div class="${cls.join(' ')}" data-day="${ds}">`;
      html += `<div class="day-num"><span class="d">${d}</span>`;
      if (list.length > 1) html += `<span class="cnt-badge">${list.length}</span>`;
      else if (dayAnni) html += `<span style="font-size:10px">${dayAnni.icon}</span>`;
      html += `</div>`;
      if (cover) {
        html += `<div class="thumb-stack">`;
        html += `<img src="${thumbSrc(cover)}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">`;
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

  /* ── 연간 잔디 ──────────────────────────────────────── */
  function renderGrass(){
    const year = (S.curMonth || TODAY.slice(0, 7)).slice(0, 4);
    monthLabelEl.textContent = `${year}년`;
    const ch = S.chMap[S.curCh];
    const baseCol = S.curCh === 'all' ? '#64C8F0' : ((ch && ch.color) || '#64C8F0');
    const yearItems = allItems().filter(it => {
      if (!it.date || !it.date.startsWith(year + '-')) return false;
      if (!matchItem(it)) return false;
      if (!S.showShorts && isShort(it)) return false;
      return true;
    });
    const byDay = {};
    yearItems.forEach(it => { (byDay[it.date] = byDay[it.date] || []).push(it); });

    let h = `<div class="grass-head"><b>${year}년 잔디</b>` +
      `<div class="seg">` +
      `<button type="button" class="mode-btn${S.grassMode === 'all' ? ' on' : ''}" id="gmAll">방송</button>` +
      `<button type="button" class="mode-btn${S.grassMode === 'watched' ? ' on' : ''}" id="gmWatch">내 시청</button>` +
      `</div></div>`;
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
        const cnt = S.grassMode === 'watched' ? list.filter(x => isWatched(x.id)).length : list.length;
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
      h += `<div class="gm-card"><div class="gm-title">${m}월<span>${mCount}</span></div><div class="gm-grid">${cells}</div></div>`;
    }
    h += `</div>`;
    h += `<div class="grass-legend"><span>칸을 누르면 그날 방송이 아래에 떠요</span>` +
      `<div class="grass-scale">적음 <i style="background:var(--line)"></i>` +
      `<i style="background:color-mix(in srgb,${baseCol} 42%,transparent)"></i>` +
      `<i style="background:color-mix(in srgb,${baseCol} 72%,transparent)"></i>` +
      `<i style="background:${baseCol}"></i> 많음</div></div>`;
    grassBox.innerHTML = h;

    $('gmAll').onclick = () => { S.grassMode = 'all'; localStorage.setItem('bg_grass_mode', 'all'); renderAll(); };
    $('gmWatch').onclick = () => { S.grassMode = 'watched'; localStorage.setItem('bg_grass_mode', 'watched'); renderAll(); };
    grassBox.querySelectorAll('[data-gday]').forEach(el => {
      el.addEventListener('click', () => {
        S.selectedDay = el.dataset.gday;
        sessionStorage.setItem('bg_day', S.selectedDay);
        grassBox.querySelectorAll('.g-cell.sel').forEach(c => c.classList.remove('sel'));
        el.classList.add('sel');
        renderDayLives(yearItems, S.selectedDay);
      });
    });
    renderDayLives(yearItems, S.selectedDay || TODAY);
  }

  /* ── 시리즈 ─────────────────────────────────────────── */
  function renderSeries(){
    const pool = allItems().filter(it => {
      if (!matchItem(it)) return false;
      if (!S.showShorts && isShort(it)) return false;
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
    const list = Object.values(groups).filter(g => g.items.length >= 2)
      .sort((a, b) => (b.items[0].date || '').localeCompare(a.items[0].date || ''));

    if (!list.length) {
      seriesBox.innerHTML = '<div class="empty-state">묶을 수 있는 2화 이상 시리즈가 없어요.</div>';
      return;
    }
    seriesBox.innerHTML = list.map(g => {
      const ch = chObj({ch: g.ch});
      const eps = g.items.slice().sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
      const doneCnt = eps.filter(x => isWatched(x.id)).length;
      const pct = Math.round(doneCnt / eps.length * 100);
      const isOpen = !!S.expandedSeries[g.key];
      let html = `<div class="sr-card">`;
      html += `<div class="sr-head" data-skey="${esc(g.key)}">`;
      html += `<span class="sr-title">${esc(shortName(ch))} · ${esc(g.title)}</span>`;
      html += `<span class="sr-meta">${doneCnt}/${eps.length}화 ${isOpen ? '▴' : '▾'}</span>`;
      html += `</div>`;
      html += `<div class="sr-bar"><div class="sr-fill" style="width:${pct}%"></div></div>`;
      if (isOpen) {
        html += `<div class="sr-eps">` + eps.map(ep => {
          const w = isWatched(ep.id);
          return `<div class="sr-ep" data-vid="${esc(ep.id)}">` +
            `<span class="sr-ep-t">${w ? '✓ ' : '○ '}${esc(ep.koTitle || ep.title)}</span>` +
            `<span class="sr-ep-d">${esc((ep.date || '').slice(5).replace('-', '/'))}</span>` +
            `</div>`;
        }).join('') + `</div>`;
      }
      html += `</div>`;
      return html;
    }).join('');

    seriesBox.querySelectorAll('[data-skey]').forEach(el => {
      el.addEventListener('click', () => {
        const k = el.dataset.skey;
        S.expandedSeries[k] = !S.expandedSeries[k];
        renderSeries();
      });
    });
    seriesBox.querySelectorAll('[data-vid]').forEach(el => {
      el.addEventListener('click', () => {
        const it = findItemById(el.dataset.vid);
        if (it) openDetail(it);
      });
    });
  }

  /* ── 목록 ───────────────────────────────────────────── */
  function renderList(items){
    const sorted = items.slice().sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
    listCountEl.textContent = `${sorted.length}건`;
    listTitleEl.textContent = S.curHash ? `${S.curHash} 모아보기` : (S.query.trim() ? '검색 결과' : `${Number(S.curMonth.slice(5))}월 목록`);

    if (!sorted.length) {
      epListEl.innerHTML = '<div class="empty-state">조건에 맞는 기록이 없어요.</div>';
      return;
    }
    epListEl.innerHTML = sorted.map(it => {
      const title = it.koTitle || it.title;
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
        : (upcoming ? `<span class="tag up">예정</span>` : ((it.status === 'done' || sum) ? `<span class="tag done">요약</span>` : ''));
      const catHtml = tagBadgesHtml(tags.slice(0, 3));
      return `<div class="ep-card" data-vid="${esc(it.id)}">` +
        `<div class="ep-thumb"><img src="${thumbSrc(it)}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy" decoding="async">` +
        (dStr ? `<span class="dur">${esc(dStr)}</span>` : '') +
        `</div>` +
        `<div class="ep-meta">` +
        `<div class="ep-top"><span class="ep-ch">${esc(chLabel(it))}</span>` +
        `<span>${esc((it.date || '').slice(5).replace('-', '/'))}${tStr ? ' ' + esc(tStr) : ''}</span>` +
        tagHtml + catHtml +
        (todo ? `<span class="tag todo">保</span>` : '') +
        `</div>` +
        `<div class="ep-title">${esc(title)}</div>` +
        (memo ? `<div class="ep-memo">💬 ${esc(memo)}</div>` : (sum ? `<div class="ep-sum">${esc(sum)}</div>` : '')) +
        `</div>` +
        `<div class="ep-btns">` +
          `<button type="button" class="mini-act star${star ? ' on' : ''}" data-star="${esc(it.id)}" aria-label="또 볼 것 · 레전드" title="또 볼 것">♥</button>` +
          `<button type="button" class="mini-act todo${todo ? ' on' : ''}" data-todo="${esc(it.id)}" aria-label="꼭 볼 것" title="꼭 볼 것">保</button>` +
          `<button type="button" class="mini-act chk${watched ? ' on' : ''}" data-chk="${esc(it.id)}" aria-label="시청 완료" title="시청 완료">完</button>` +
        `</div>` +
        `</div>`;
    }).join('');

    epListEl.querySelectorAll('[data-star]').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); toggleStar(btn.dataset.star); renderAll(); });
    });
    epListEl.querySelectorAll('[data-todo]').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); toggleTodo(btn.dataset.todo); renderAll(); });
    });
    epListEl.querySelectorAll('[data-chk]').forEach(btn => {
      btn.addEventListener('click', e => { e.stopPropagation(); toggleWatched(btn.dataset.chk); renderAll(); });
    });
    epListEl.querySelectorAll('.ep-card').forEach(card => {
      card.addEventListener('click', () => {
        const it = findItemById(card.dataset.vid);
        if (it) openDetail(it);
      });
    });
  }

  /* ── 메모 모아보기 목록 ────────────────────────────── */
  function renderMemoList(entries){
    const q = S.query.trim();
    listCountEl.textContent = `${entries.length}건`;
    listTitleEl.textContent = S.curHash ? `${S.curHash} 모아보기` : (q ? '메모 검색 결과' : '내 메모 · 트윗');
    if (!entries.length) {
      epListEl.innerHTML =
        '<div class="empty-state">아직 모은 메모가 없어요.<br>달력의 빈 날짜를 누르거나 <b>＋ 새 메모</b>로 트윗 캡처를 남겨 보세요.</div>';
      return;
    }
    const DOW = ['일','월','화','수','목','금','토'];
    let lastDay = '';
    epListEl.innerHTML = entries.map(e => {
      let head = '';
      if (e.date !== lastDay) {
        lastDay = e.date;
        const dt = new Date(e.date + 'T00:00:00');
        const dow = isNaN(dt.getTime()) ? '' : ` (${DOW[dt.getDay()]})`;
        head = `<div class="memo-day">${esc(e.date.replace(/-/g, '.'))}${dow}</div>`;
      }
      const ch = e.ch ? (S.chMap[e.ch] ? chLabel({ch: e.ch}) : e.ch) : '';
      const kindTag = e.custom
        ? `<span class="tag custom">${esc(KIND_LABEL.memo)}</span>`
        : '<span class="tag cat">한줄 후기</span>';
      const tags = extractHashtags(e.note).slice(0, 4)
        .map(t => `<span class="tag cat">${esc(t)}</span>`).join('');
      /* 태그는 아래 칩으로 보여주니 본문에서는 빼고 읽기 쉽게 */
      const noteBody = tags ? (e.note || '').replace(/#[0-9A-Za-z가-힣ぁ-んァ-ヶ一-龥_]+/g, '').replace(/[ \t]+$/gm, '').trim() : (e.note || '');
      const linkTxt = e.url ? e.url.replace(/^https?:\/\//, '').slice(0, 42) : '';
      const shots = (e.imgs && e.imgs.length)
        ? `<div class="mc-shots">` + e.imgs.slice(0, 2).map(src => `<img src="${esc(src)}" alt="" loading="lazy">`).join('') +
          (e.imgs.length > 2 ? `<span class="more">+${e.imgs.length - 2}</span>` : '') + `</div>`
        : (e.custom ? '' : `<div class="mc-shots"><img src="${thumbSrc(e.item)}" data-fallback="${PLACEHOLDER}" alt="" loading="lazy"></div>`);
      const body = `<div class="mc-top">${ch ? `<span class="mc-ch">${esc(ch)}</span>` : ''}${kindTag}</div>` +
        `<div class="mc-title">${esc(e.title)}</div>` +
        (noteBody ? `<div class="mc-note">${esc(noteBody)}</div>` : '') +
        (tags ? `<div class="mc-tags">${tags}</div>` : '') +
        (linkTxt ? `<div class="mc-link">🔗 ${esc(linkTxt)}</div>` : '');
      return head + `<div class="memo-card" data-mid="${esc(e.id)}"><div style="min-width:0">${body}</div>${shots}</div>`;
    }).join('');
    epListEl.querySelectorAll('.memo-card').forEach(card => {
      card.addEventListener('click', () => {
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
      `제목: ${it.koTitle || it.title}`,
      `채널: ${chLabel(it)}`,
      `날짜: ${it.date}${tStr ? ' ' + tStr : ''}${dStr ? ' (' + dStr + ')' : ''}`
    ];
    if (url) lines.push(`링크: ${url}`);
    lines.push('');
    lines.push("내용 빠짐없이 정리해주고, 앱 '요약 붙여넣기' 칸에 넣기 좋게 써줘.");
    lines.push(`내 드라이브 archive-backup.json 의 summaries["${it.id}"] 에도 같이 넣어줘.`);
    return lines.join('\n');
  }

  /* 상세 화면의 방송 요약 — 붙여넣기·직접 입력 칸까지 */
  function summarySectionHtml(it){
    if (it.isCustom) {
      return it.summary ? `<div class="note-box"><h4>메모</h4><p style="white-space:pre-wrap">${esc(it.summary)}</p></div>` : '';
    }
    const rec = summaryRec(it.id);
    const sum = summaryText(it);
    const rich = !rec && it.status === 'done';
    let h = `<div class="note-box sum-box" id="sumBox">` +
      `<h4><span>방송 요약</span><button type="button" class="sum-edit-btn" id="sumEditBtn">${sum ? '고치기' : '＋ 요약 붙여넣기'}</button></h4>`;
    if (sum) h += `<p class="sum-text">${esc(sum)}</p>`;
    else h += `<p class="sum-empty">아직 요약이 없어요. 피클에게 받은 요약을 아래 칸에 붙여넣으면 이 방송에 저장돼요.</p>`;
    if (rich && it.bullets && it.bullets.length) h += `<ul class="note-list">` + it.bullets.map(b => `<li>${esc(b)}</li>`).join('') + `</ul>`;
    if (rich && it.quotes && it.quotes.length) h += it.quotes.map(q => `<div class="q-item"><div class="q-ja">${esc(q.ja)}</div><div class="q-ko">${esc(q.ko)}</div></div>`).join('');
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

  /* ── 상세 시트 ──────────────────────────────────────── */
  function openDetail(it){
    if (tagEditOpenId && tagEditOpenId !== it.id) tagEditOpenId = '';
    const ch = chObj(it);
    const watched = isWatched(it.id);
    const todo = isTodo(it.id);
    const star = isStar(it.id);
    const memo = getMemo(it.id);
    const tsVal = getTs(it.id);
    const ytUrl = ytUrlOf(it);
    const mainTitle = it.koTitle || it.title;
    const tStr = fmtTime(it.time);
    const dStr = fmtDur(it.duration);
    const catBadges = tagBadgesHtml(getTags(it));
    const tagOpen = tagEditOpenId === it.id;

    let h = `<div class="sheet-head">` +
      `<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">` +
      `<span class="tag" style="background:${esc(ch.color)};color:#0b1116;padding:2px 7px;border-radius:6px">${esc(chLabel(it))}</span>` +
      (it.isCustom ? `<span class="tag custom">${esc(KIND_LABEL[it.kind] || '일정')}</span>` : '') +
      (isUpcoming(it) ? `<span class="tag up">예정</span>` : '') +
      catBadges +
      `<button type="button" class="tag-edit-btn${tagOpen ? ' on' : ''}" id="tagEditBtn" aria-expanded="${tagOpen ? 'true' : 'false'}" aria-label="태그 수정">✎ 태그</button>` +
      `<span style="font-size:12px;color:var(--ink3)">${esc(it.date)}${tStr ? ' · ' + esc(tStr) : ''}${dStr ? ' · ' + esc(dStr) : ''}</span>` +
      `</div>` +
      `<button type="button" class="sheet-close" id="closeSheet">✕</button></div>`;
    if (tagOpen) h += tagEditBoxHtml(it, getTags(it), Array.isArray(getUserTags(it.id)));

    const imgFit = it.customImg ? 'object-fit:contain;background:#0e1014' : '';
    h += `<div class="hero-thumb"><img src="${thumbSrc(it)}" data-fallback="${PLACEHOLDER}" alt="" style="${imgFit}"></div>`;
    /* 사진을 여러 장 담은 메모·트윗은 아래에 이어서 */
    if (it.isCustom) {
      const shots = memoShotsOf(it).slice(1);
      if (shots.length) h += `<div class="img-gallery">` + shots.map(src => `<img src="${esc(src)}" alt="">`).join('') + `</div>`;
    }
    h += `<h3 class="sheet-title">${esc(mainTitle)}</h3>`;
    if (it.koTitle && it.title && it.koTitle !== it.title) h += `<p class="sheet-rawtitle">${esc(it.title)}</p>`;
    else h += `<div style="height:6px"></div>`;

    /* 액션 두 줄: 윗줄은 [방송 보러가기][복사], 아랫줄은 [未|完][保][♥][피클에게 보내기] */
    const canCopy = !it.isCustom || !!ytUrl;
    let topParts = '';
    const topLink = it.isCustom
      ? (ytUrl ? `<a class="btn-link" href="${esc(ytUrl)}" target="_blank" rel="noopener">링크 열기</a>` : '')
      : `<a class="btn-yt" href="${esc(ytUrl)}" target="_blank" rel="noopener">▶ 방송 보러가기</a>`;
    topParts += topLink;
    if (canCopy) topParts += `<button type="button" class="btn-copy" id="copyBtn">📋 복사</button>`;
    if (it.isCustom) {
      topParts += `<button type="button" class="btn-watch" id="editCustomBtn">수정</button>`;
      topParts += `<button type="button" class="btn-danger" id="delCustomBtn">삭제</button>`;
    }

    let bottomParts = '';
    /* 시청 상태: 未 | 完 2칸 세그먼트 — 본 뒤에는 자연스럽게 完을 누르게 */
    bottomParts += `<div class="watch-seg" id="watchSeg" role="group" aria-label="시청 상태">` +
      `<button type="button" class="ws-btn${watched ? '' : ' on'}" data-watch="0" aria-label="미시청" aria-pressed="${watched ? 'false' : 'true'}">未</button>` +
      `<button type="button" class="ws-btn done${watched ? ' on' : ''}" data-watch="1" aria-label="시청 완료" aria-pressed="${watched ? 'true' : 'false'}">完</button>` +
      `</div>`;
    bottomParts += `<button type="button" class="btn-watch state${todo ? ' todo-on' : ''}" id="todoBtn" title="保 · 꼭 볼 것" aria-label="꼭 볼 것" aria-pressed="${todo ? 'true' : 'false'}">保</button>`;
    bottomParts += `<button type="button" class="btn-watch state${star ? ' star-on' : ''}" id="starBtn" title="♥ · 또 볼 것" aria-label="또 볼 것 · 레전드" aria-pressed="${star ? 'true' : 'false'}">♥</button>`;
    if (canCopy) bottomParts += `<button type="button" class="btn-copy pickle" id="pickleBtn">💌 피클에게 보내기</button>`;

    h += `<div class="sheet-actions">` +
      (topParts ? `<div class="act-row top${topLink ? '' : ' end'}">${topParts}</div>` : '') +
      `<div class="act-row bottom">${bottomParts}</div>` +
      `</div>`;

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

    $('closeSheet').onclick = closeSheet;
    const watchSeg = $('watchSeg');
    if (watchSeg) {
      watchSeg.querySelectorAll('[data-watch]').forEach(b => {
        b.onclick = () => {
          const want = b.dataset.watch === '1';
          if (want !== isWatched(it.id)) { toggleWatched(it.id); openDetail(it); renderAll(); }
        };
      });
    }
    $('todoBtn').onclick = () => { toggleTodo(it.id); openDetail(it); renderAll(); };
    $('starBtn').onclick = () => { toggleStar(it.id); openDetail(it); renderAll(); };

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
      renderHashBar();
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
        closeSheet();
        renderAll();
      };
    }
  }

  /* ── 월간 요약 카드 ─────────────────────────────────── */
  async function openSummaryCardSheet(){
    if (S.loadedCh.size < allChannelIds().length) {
      setLoading(true);
      sheetBody.innerHTML = '<div class="scope-loading">이번 달 기록을 모으는 중…</div>';
      sheetBack.classList.add('open');
      try { await ensureAll(); } catch (e) {}
      setLoading(false);
    }
    const [y, m] = S.curMonth.split('-').map(Number);
    const base = allItems().filter(it => it.date && it.date.startsWith(S.curMonth) && (S.showShorts || !isShort(it)));
    const watchedList = base.filter(x => isWatched(x.id));
    const starList = base.filter(x => isStar(x.id));
    const pct = base.length ? Math.round(watchedList.length / base.length * 100) : 0;

    const cv = document.createElement('canvas');
    cv.width = 900; cv.height = 1040;
    const ctx = cv.getContext('2d');

    ctx.fillStyle = '#0e1117'; ctx.fillRect(0, 0, 900, 1040);
    ctx.fillStyle = '#64C8F0'; ctx.fillRect(0, 0, 900, 10);
    ctx.fillStyle = '#f3f5f8'; ctx.font = '800 44px Pretendard, sans-serif';
    ctx.fillText(`${y}년 ${m}월 덕질 아카이브`, 56, 88);
    ctx.fillStyle = '#8b94a5'; ctx.font = '600 22px Pretendard, sans-serif';
    ctx.fillText(`기록일 ${TODAY}`, 56, 126);

    ctx.fillStyle = '#171b24';
    ctx.beginPath(); ctx.roundRect(56, 160, 788, 140, 20); ctx.fill();
    const stats = [
      ['전체 방송', `${base.length}건`],
      ['시청 완료', `${watchedList.length}건`],
      ['달성률', `${pct}%`],
      ['레전드', `★ ${starList.length}`]
    ];
    stats.forEach((st, i) => {
      const x = 96 + i * 192;
      ctx.fillStyle = '#8b94a5'; ctx.font = '600 20px Pretendard, sans-serif';
      ctx.fillText(st[0], x, 212);
      ctx.fillStyle = i === 3 ? '#fbbf24' : '#ffffff'; ctx.font = '800 38px Pretendard, sans-serif';
      ctx.fillText(st[1], x, 266);
    });

    ctx.fillStyle = '#f3f5f8'; ctx.font = '800 26px Pretendard, sans-serif';
    ctx.fillText(`${m}월 시청 잔디`, 56, 360);
    const byDay = {};
    watchedList.forEach(x => { byDay[x.date] = (byDay[x.date] || 0) + 1; });
    const firstDow = new Date(y, m - 1, 1).getDay();
    const lastDay = new Date(y, m, 0).getDate();
    for (let d = 1; d <= lastDay; d++) {
      const idx = firstDow + d - 1;
      const col = idx % 7, row = Math.floor(idx / 7);
      const ds = `${S.curMonth}-${pad2(d)}`;
      const c = byDay[ds] || 0;
      ctx.fillStyle = c === 0 ? '#1d222d' : (c === 1 ? '#2e6b87' : (c === 2 ? '#4aa3cb' : '#64C8F0'));
      ctx.beginPath(); ctx.roundRect(56 + col * 48, 386 + row * 48, 40, 40, 8); ctx.fill();
    }

    ctx.fillStyle = '#f3f5f8'; ctx.font = '800 26px Pretendard, sans-serif';
    ctx.fillText('라이버별 완료 현황', 440, 360);
    const chCounts = PERSONAL_IDS.filter(isChannelOn).map(pid => {
      const ch = S.chMap[pid] || {color: '#64C8F0'};
      const cnt = watchedList.filter(it => {
        const list = unitOf(pid);
        return (list && list.includes(it.ch)) || it.ch === pid || (Array.isArray(it.guests) && it.guests.includes(pid));
      }).length;
      return {name: tabName(ch), color: ch.color, cnt};
    }).sort((a, b) => b.cnt - a.cnt);
    const maxCnt = Math.max(1, ...chCounts.map(x => x.cnt));
    chCounts.forEach((row, i) => {
      const ry = 396 + i * 38;
      ctx.fillStyle = '#cbd5e1'; ctx.font = '700 19px Pretendard, sans-serif';
      ctx.fillText(row.name, 440, ry + 18);
      ctx.fillStyle = '#1d222d';
      ctx.beginPath(); ctx.roundRect(530, ry + 3, 250, 18, 9); ctx.fill();
      if (row.cnt > 0) {
        ctx.fillStyle = row.color;
        ctx.beginPath(); ctx.roundRect(530, ry + 3, Math.max(18, 250 * row.cnt / maxCnt), 18, 9); ctx.fill();
      }
      ctx.fillStyle = '#ffffff'; ctx.font = '700 18px Pretendard, sans-serif';
      ctx.fillText(`${row.cnt}`, 796, ry + 18);
    });

    ctx.fillStyle = '#f3f5f8'; ctx.font = '800 26px Pretendard, sans-serif';
    ctx.fillText('이번 달 레전드 ★', 56, 730);
    const picks = starList.slice(0, 4);
    if (!picks.length) {
      ctx.fillStyle = '#64748b'; ctx.font = '600 20px Pretendard, sans-serif';
      ctx.fillText('아직 ★ 표시한 방송이 없어요.', 56, 776);
    } else {
      picks.forEach((p, i) => {
        const py = 766 + i * 54;
        const ch = chObj(p);
        ctx.fillStyle = '#fbbf24'; ctx.font = '700 20px Pretendard, sans-serif';
        ctx.fillText('★', 56, py);
        ctx.fillStyle = '#e2e8f0'; ctx.font = '700 20px Pretendard, sans-serif';
        const txt = `[${tabName(ch)}] ${(p.koTitle || p.title)}`.slice(0, 38);
        ctx.fillText(txt, 88, py);
        const memo = getMemo(p.id);
        if (memo) {
          ctx.fillStyle = '#94a3b8'; ctx.font = '500 17px Pretendard, sans-serif';
          ctx.fillText(memo.slice(0, 44), 88, py + 24);
        }
      });
    }

    ctx.fillStyle = '#475569'; ctx.font = '600 18px Pretendard, sans-serif';
    ctx.fillText('아카이브 🎀', 56, 996);

    const dataUrl = cv.toDataURL('image/png');
    sheetBody.innerHTML =
      `<div class="sheet-head"><b style="font-size:15.5px">${m}월 덕질 요약 카드</b>` +
      `<button type="button" class="sheet-close" id="closeSheet">✕</button></div>` +
      `<img class="card-preview" src="${dataUrl}" alt="요약 카드">` +
      `<a class="btn-primary" style="display:block;text-align:center" href="${dataUrl}" download="archive-card-${S.curMonth}.png">이미지로 저장하기</a>` +
      `<p style="font-size:11px;color:var(--ink3);text-align:center;margin:8px 0 0">저장이 안 되면 카드를 길게 눌러 '사진에 저장'을 눌러 주세요.</p>`;
    sheetBack.classList.add('open');
    $('closeSheet').onclick = closeSheet;
  }

  /* ── 이미지 압축 ──────────────────────────────────────
     긴 변 maxSide 이하 JPEG 로 줄인다 (기본 1000px / 0.72) —
     localStorage·archive-backup.json 이 감당할 수 있는 크기로. */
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
  function compressImageFile(file, maxSide, quality){
    const side = maxSide || 1000, q = quality || 0.72;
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
    const dt = (editItem && editItem.date) || defaultDate || S.selectedDay || TODAY;
    const tm = (editItem && editItem.time) || '';
    const chVal = (editItem && editItem.ch) || (S.curCh !== 'all' ? S.curCh : 'mana');
    const kindVal = (editItem && editItem.kind) || o.kind || (isMemoMode() ? 'memo' : 'mengen');
    const titleVal = (editItem && editItem.title) || '';
    const urlVal = (editItem && editItem.url) || '';
    const memoVal = (editItem && editItem.summary) || '';
    const MAX_IMGS = 4;
    let imgs = editItem ? memoShotsOf(editItem).slice() : [];

    const chOpts = S.channels.filter(c => isPersonal(c.id))
      .map(c => `<option value="${c.id}"${chVal === c.id ? ' selected' : ''}>${esc(shortName(c))}</option>`).join('');
    const kindOpts = Object.keys(KIND_LABEL)
      .map(k => `<option value="${k}"${kindVal === k ? ' selected' : ''}>${esc(KIND_LABEL[k])}</option>`).join('');

    sheetBody.innerHTML =
      `<div class="sheet-head"><b style="font-size:15.5px" id="fHeadTitle">${editItem ? '일정 수정' : '새 일정'}</b>` +
      `<button type="button" class="sheet-close" id="closeSheet">✕</button></div>` +
      `<div class="form-row">` +
        `<div class="form-group"><label>날짜</label><input type="date" id="fDate" class="f-in" value="${esc(dt)}"></div>` +
        `<div class="form-group" id="fTimeWrap"><label>시간</label><input type="time" id="fTime" class="f-in" value="${esc(tm)}"></div>` +
      `</div>` +
      `<div class="form-row">` +
        `<div class="form-group"><label>라이버</label><select id="fCh" class="f-in">${chOpts}</select></div>` +
        `<div class="form-group"><label>구분</label><select id="fKind" class="f-in">${kindOpts}</select></div>` +
      `</div>` +
      `<div class="form-group"><label id="fTitleLb">제목</label><input type="text" id="fTitle" class="f-in" placeholder="예: 마나 멘겐 / 크리스마스 콘서트" value="${esc(titleVal)}"></div>` +
      `<div class="form-group"><label>트윗 캡처 / 사진 <span style="font-weight:600;color:var(--ink3)">(여러 장 가능)</span></label>` +
        `<div class="img-pick-box">` +
          `<div class="img-add-row">` +
            `<div class="img-list" id="fImgList"></div>` +
            `<label class="img-pick-btn" for="fImg">사진 고르기</label>` +
            `<span class="img-hint" id="fImgHint"></span>` +
          `</div>` +
          `<input type="file" id="fImg" accept="image/*" multiple>` +
        `</div>` +
      `</div>` +
      `<div class="form-group"><label>트윗 · 참고 링크</label><input type="url" id="fUrl" class="f-in" placeholder="https://x.com/..." value="${esc(urlVal)}"></div>` +
      `<div class="form-group"><label id="fMemoLb">메모</label><textarea id="fMemo" class="f-in" placeholder="메모">${esc(memoVal)}</textarea></div>` +
      `<div class="form-group"><label>#태그</label><input type="text" id="fTags" class="f-in" placeholder="#태그 (선택 · 메모에 함께 저장돼요)" value=""></div>` +
      `<button type="button" class="btn-primary" id="fSave">${editItem ? '저장' : '추가'}</button>`;

    sheetBack.classList.add('open');
    $('closeSheet').onclick = closeSheet;

    /* 사진 여러 장 — 클라이언트 캔버스로 긴 변 1000px JPEG 로 줄여 담는다 */
    function renderImgs(){
      const listEl = $('fImgList');
      const hintEl = $('fImgHint');
      if (!listEl) return;
      listEl.innerHTML = imgs.map((src, i) =>
        `<div class="img-thumb"><img src="${esc(src)}" alt="">` +
        `<button type="button" class="img-del" data-del="${i}" aria-label="사진 빼기">✕</button></div>`
      ).join('');
      listEl.querySelectorAll('[data-del]').forEach(b => {
        b.onclick = () => { imgs.splice(Number(b.dataset.del), 1); renderImgs(); };
      });
      if (hintEl) hintEl.textContent = imgs.length ? `${imgs.length}/${MAX_IMGS}장` : '긴 변 1000px로 줄여 저장해요';
    }
    renderImgs();

    const fImg = $('fImg');
    fImg.onchange = async () => {
      const files = Array.from(fImg.files || []);
      fImg.value = '';
      for (const file of files) {
        if (imgs.length >= MAX_IMGS) { toast(`사진은 ${MAX_IMGS}장까지 담을 수 있어요`); break; }
        try { imgs.push(await compressImageFile(file, 1000, 0.72)); } catch (e) {}
      }
      renderImgs();
    };

    /* 종류에 따라 라벨·칸을 바꿔 메모·트윗 폼으로 */
    const fKindSel = $('fKind');
    function syncKind(){
      const isMemo = fKindSel.value === 'memo';
      const headEl = $('fHeadTitle');
      if (headEl) headEl.textContent = editItem ? '일정 수정' : (isMemo ? '새 메모 · 트윗' : '새 일정');
      $('fTitleLb').textContent = isMemo ? '제목 · 한줄 메모' : '제목';
      $('fTitle').placeholder = isMemo ? '예: 새 앨범 티저 트윗 / 방송에서 말한 것' : '예: 마나 멘겐 / 크리스마스 콘서트';
      $('fMemoLb').textContent = isMemo ? '함께 남길 메모' : '메모';
      $('fMemo').placeholder = isMemo ? '기억해 둘 내용을 적어 두세요' : '메모';
      $('fTimeWrap').style.display = isMemo ? 'none' : '';
    }
    fKindSel.onchange = syncKind;
    syncKind();

    $('fSave').onclick = async () => {
      const date = $('fDate').value;
      const kind = $('fKind').value;
      const rawTitle = $('fTitle').value.trim();
      const tagRaw = $('fTags').value.trim();
      const summary = [$('fMemo').value.trim(), tagRaw].filter(Boolean).join('\n');
      if (!date) { $('fDate').focus(); return; }
      if (!rawTitle && !(kind === 'memo' && (summary || imgs.length))) { $('fTitle').focus(); return; }
      const title = rawTitle || (summary.split('\n')[0] || '').slice(0, 60) || '메모';
      const id = (editItem && editItem.id) || ('c_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
      const obj = {
        id, isCustom: true, ch: $('fCh').value,
        kind, date,
        time: $('fTime').value, title,
        url: $('fUrl').value.trim(),
        summary,
        customImg: imgs[0] || '', imgs: imgs.slice(), status: 'done'
      };
      const ok = await saveCustomItem(obj);
      if (!ok) {
        toast('사진이 커서 저장하지 못했어요. 사진 수를 줄여 다시 시도해 주세요.');
        return;
      }
      S.selectedDay = date; sessionStorage.setItem('bg_day', S.selectedDay);
      S.curMonth = date.slice(0, 7); sessionStorage.setItem('bg_month', S.curMonth);
      closeSheet();
      renderAll();
      toast(kind === 'memo' ? '메모를 저장했어요' : '일정을 저장했어요');
    };
  }

  /* 직접 추가한 일정·메모 저장 — 용량이 모자라면 사진을 한 번 더 줄여 재시도 */
  async function saveCustomItem(obj){
    const key = 'custom_ev_' + obj.id;
    try {
      localStorage.setItem(key, JSON.stringify(obj));
      return true;
    } catch (e) {
      try {
        const small = [];
        for (const src of (obj.imgs || [])) small.push(await shrinkDataUrl(src, 640, 0.55));
        const retry = Object.assign({}, obj, {imgs: small, customImg: small[0] || ''});
        localStorage.setItem(key, JSON.stringify(retry));
        return true;
      } catch (e2) { return false; }
    }
  }

  /* ── 설정 · 내 최애 · 백업 ──────────────────────────── */
  function saveFav(){
    localStorage.setItem('bg_fav_ch', JSON.stringify(S.fav));
    scheduleSync();
  }
  function loadFav(){
    try {
      const raw = JSON.parse(localStorage.getItem('bg_fav_ch') || 'null');
      if (Array.isArray(raw)) {
        const ids = raw.filter(id => isPersonal(id));
        if (ids.length) return ids;
      }
    } catch (e) {}
    if (!builtinEnabled()) return [];
    return DEFAULT_FAV.slice();
  }

  function shareUrl(){
    const base = location.origin + location.pathname;
    return `${base}?ch=${S.fav.join(',')}`;
  }

  function ccRowHtml(c){
    const cache = customCache(c.channelId);
    const n = cache ? (cache.count != null ? cache.count : cache.items.length) : 0;
    const when = cache ? fmtUpdated(cache.fetchedAt) : '';
    return `<div class="cc-item" data-cc="${esc(c.id)}">` +
      `<span class="cc-dot" style="background:${esc(c.color || '#9B8CFF')}"></span>` +
      `<span class="cc-nm"><b>${esc(c.name)}</b><small>${cache ? `전체 ${n}개 · ${esc(when)}` : '아직 불러오지 못했어요'}</small></span>` +
      `<button type="button" class="cc-btn" data-cc-edit="${esc(c.id)}" title="이름·색 바꾸기">✎</button>` +
      `<button type="button" class="cc-btn" data-cc-refresh="${esc(c.id)}" title="최신 50개만 빠르게 확인">↻</button>` +
      `<button type="button" class="cc-btn wide" data-cc-full="${esc(c.id)}" title="처음부터 전체 기간 다시 받기">전체</button>` +
      `<button type="button" class="cc-btn del" data-cc-del="${esc(c.id)}" title="삭제">✕</button>` +
    `</div>`;
  }

  function openAddChannelSheet(){
    openSettingsSheet();
    setTimeout(() => {
      const sec = sheetBody.querySelector('details[data-sec="ch"]');
      if (sec) sec.open = true;
      const i = $('ccInput');
      if (i) { i.focus(); i.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    }, 160);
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
  /* mode: 'toggle' = 최애 켜기/끄기 · 'pick' = 그 라이버로 이동 */
  function chRowHtml(c, on, idx, count, mode){
    const units = unitTagHtml(c.id);
    const ck = on
      ? `<button type="button" class="ch-ck on" data-off="${esc(c.id)}" aria-label="${esc(shortName(c))} 끄기" title="끄기">✓</button>`
      : `<span class="ch-ck"></span>`;
    const act = mode === 'pick'
      ? (on ? ` data-pick="${esc(c.id)}"` : ` data-on="${esc(c.id)}"`)
      : ` data-fav="${esc(c.id)}" aria-pressed="${on ? 'true' : 'false'}"`;
    return `<div class="ch-row${on ? ' on' : ''}" data-row="${esc(c.id)}" data-onrow="${on ? '1' : '0'}">` +
      `<div class="ch-pick" role="button" tabindex="0"${act}>` +
        `<span class="ch-dot" style="background:${esc(c.color || '#64C8F0')}"></span>` +
        `<span class="ch-nm"><span class="ch-nm-t">${esc(shortName(c))}</span>${units}</span>` +
        ck +
      `</div>` +
      (on ? `<button type="button" class="ch-drag" data-drag="${esc(c.id)}" aria-label="순서 변경 · 꾹 눌러 위아래로">≡</button>` : '') +
      `<button type="button" class="ch-edit" data-ch-edit="${esc(c.id)}" aria-label="${esc(shortName(c))} 편집">✎</button>` +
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
        `<span class="ch-nm"><span class="ch-nm-t">${esc(unitLabel(u))}</span></span>` +
        (cnt ? `<span class="ch-cnt">${cnt}개</span>` : '') +
        `<span class="ch-ck">${cur ? '✓' : ''}</span>` +
      `</div></div>`;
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
      b.onclick = () => { closeChannelPicker(); switchChannel(b.dataset.pick); };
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

  /* ── 라이버 선택 시트 (⋯ 정렬) ─────────────────────── */
  function renderChannelPicker(){
    if (!pickBody) return;
    const mine = S.fav.map(id => S.chMap[id]).filter(Boolean);
    const rest = S.channels.filter(c => !S.fav.includes(c.id) && (isPersonal(c.id) || c.custom) && !isSubChannel(c));
    const units = relatedSubChannels(mine);
    pickBody.innerHTML = sheetHeadHtml('라이버', `${mine.length}명 표시 중 · 꾹 눌러 순서 변경`) +
      `<div class="pick-all-row"><button type="button" class="pick-all${S.curCh === 'all' ? ' on' : ''}" data-ch-all="1">` +
        `<span class="pick-allav">전체</span><span class="pick-allnm">전체 라이버</span>` +
        `<span class="ch-ck">${S.curCh === 'all' ? '✓' : ''}</span></button></div>` +
      `<div class="ch-list sorted">${mine.map((c, i) => chRowHtml(c, true, i, mine.length, 'pick')).join('')}</div>` +
      `<p class="pick-hint">≡ 손잡이나 행을 꾹 눌러 위아래로 끌면 순서가 바뀌어요 · ✓ 를 누르면 꺼져요</p>` +
      (rest.length ? `<div class="ch-sub">꺼진 채널 <em>탭하면 켜져요</em></div><div class="ch-list">${rest.map(c => chRowHtml(c, false, -1, mine.length, 'pick')).join('')}</div>` : '') +
      (units.length ? `<div class="ch-sub">유닛 달력 <em>탭하면 그 유닛 방송만 봐요</em></div><div class="ch-list">${units.map(subRowHtml).join('')}</div>` : '') +
      `<button type="button" class="btn-sec" id="pickAdd" style="width:100%;margin-top:12px">＋ 채널 추가</button>`;
    pickBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeChannelPicker; });
    pickBody.querySelectorAll('[data-ch-all]').forEach(b => { b.onclick = () => { closeChannelPicker(); switchChannel('all'); }; });
    bindChRows(pickBody, renderChannelPicker);
    const add = $('pickAdd');
    if (add) add.onclick = () => { closeChannelPicker(); openAddChannelSheet(); };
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
  }

  /* ── 채널 편집 시트 ────────────────────────────────── */
  let editOrigin = 'settings';
  function closeEditSheet(){
    if (editBack) editBack.classList.remove('open');
    if (editSheetEl) { editSheetEl.style.transform = ''; editSheetEl.style.transition = ''; }
  }

  function openChannelEdit(id){
    const c = S.chMap[id] || S.channels.find(x => x.id === id);
    if (!c || !editBody) return;
    editOrigin = (pickBack && pickBack.classList.contains('open')) ? 'picker' : 'settings';
    const baseName = c._baseName || c.name || '';
    const picked = new Set(unitOf(id).filter(x => x !== id));
    const others = S.channels.filter(x => x.id !== id && x.id !== 'collab');
    const memberChips = others.filter(o => !isSubChannel(o));
    const unitChips = others.filter(o => isSubChannel(o));
    const isCustomCh = !!c.custom;
    const grpSuggest = [];
    subChannels().forEach(u => {
      if (u.id === id) return;
      const l = unitLabel(u);
      if (l && !grpSuggest.some(g => normKey(g) === normKey(l))) grpSuggest.push(l);
    });
    const chipHtml = o => `<button type="button" class="cchip${picked.has(o.id) ? ' on' : ''}" data-mem="${esc(o.id)}" aria-pressed="${picked.has(o.id) ? 'true' : 'false'}">${esc(isSubChannel(o) ? unitLabel(o) : shortName(o))}</button>`;
    const curColor = /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#64C8F0';
    const unitToggle = {t: "이 채널을 '유닛 · 그룹 달력'으로 보여주기", e: "켜면 라이버 목록 아래 유닛 달력에도 이 채널이 따로 보여요."};
    editBody.innerHTML = sheetHeadHtml('채널 편집', '') +
      `<div class="ed-hero"><span class="ed-av${c.avatar ? ' has-img' : ''}" id="edAv" style="--c:${esc(curColor)}">${c.avatar ? `<i class="av-fb">${esc(avatarText(c))}</i><img src="${esc(c.avatar)}" alt="">` : esc(avatarText(c))}</span>` +
        `<div class="ed-hero-t"><b id="edNameShown">${esc(shortName(c))}</b>` +
        `<small>${esc(c.ytName || c.handle || baseName)}</small></div></div>` +
      `<label class="ed-label" for="edName">이름(별칭) <span>비우면 기본 이름</span></label>` +
      `<input class="ed-input" id="edName" maxlength="40" value="${esc(c.alias || '')}" placeholder="${esc(baseName)}" autocomplete="off">` +
      `<label class="ed-label" for="edColorHex">채널 색 <span>컬러코드를 직접 넣어도 돼요</span></label>` +
      `<div class="ed-colors"><input type="color" id="edColor" value="${esc(curColor.toLowerCase())}" aria-label="채널 색">` +
        COLOR_PRESETS.map(p => `<button type="button" class="ed-sw" data-sw="${p}" style="background:${p}" aria-label="${p}"></button>`).join('') +
      `</div>` +
      `<div class="ed-hex-row">` +
        `<input class="ed-input ed-hex" id="edColorHex" maxlength="7" value="${esc(curColor.toUpperCase())}" placeholder="#64C8F0" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="컬러코드 직접 입력">` +
        `<button type="button" class="ed-auto" id="edColorAuto">${officialColorFor(c.ja, c.name, c.ytName, c.handle, c.alias, c.id) ? '공식 색 적용' : '프사 색 자동'}</button>` +
      `</div>` +
      (isCustomCh
        ? `<label class="ed-label" for="edGroup">유닛 · 그룹 <span>이름 옆에 붙는 뱃지 · 비우면 표시 안 해요</span></label>` +
          `<input class="ed-input" id="edGroup" maxlength="30" value="${esc(c.group || '')}" placeholder="예: Oriens, FAC2RS, 내 채널" autocomplete="off">` +
          (grpSuggest.length
            ? `<div class="ed-grp-chips">${grpSuggest.slice(0, 12).map(g => `<button type="button" class="cchip" data-grp="${esc(g)}">${esc(g)}</button>`).join('')}</div>`
            : '')
        : '') +
      `<div class="ed-group">` +
        `<div class="ed-gt"><b>이 채널 방송을 다른 달력에도 같이 띄우기</b>` +
          `<span>고른 달력에서도 이 채널 방송이 함께 떠요. 누르면 켜지고, 다시 누르면 꺼져요.</span></div>` +
        (memberChips.length ? `<div class="ed-gt-sub">라이버</div><div class="cc-members" id="edMembers">${memberChips.map(chipHtml).join('')}</div>` : '') +
        (unitChips.length ? `<div class="ed-gt-sub">유닛 · 그룹 달력</div><div class="cc-members" id="edUnits">${unitChips.map(chipHtml).join('')}</div>` : '') +
        (memberChips.length || unitChips.length ? '' : '<div class="cc-sub">같이 띄울 달력이 아직 없어요. 아래에서 채널을 먼저 추가해 주세요.</div>') +
        `<button type="button" class="ed-add-ch" id="edAddCh">＋ 채널 추가해서 같이 띄우기</button>` +
        (isCustomCh
          ? `<label class="ed-unit"><input type="checkbox" id="edUnit"${(c.isUnit ? ' checked' : '')}>` +
              `<span>${esc(unitToggle.t)}<em>${esc(unitToggle.e)}</em></span></label>`
          : '') +
      `</div>` +
      `<div class="ed-actions"><button type="button" class="btn-primary" id="edSave">저장</button>` +
        `<button type="button" class="btn-sec" id="edCancel">취소</button></div>` +
      (isCustomCh
        ? `<button type="button" class="ed-del" id="edDel">채널 삭제</button>`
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
    editBody.querySelectorAll('[data-mem]').forEach(chip => {
      chip.onclick = () => {
        const mid = chip.dataset.mem;
        if (picked.has(mid)) picked.delete(mid); else picked.add(mid);
        chip.classList.toggle('on', picked.has(mid));
        chip.setAttribute('aria-pressed', picked.has(mid) ? 'true' : 'false');
      };
    });
    const grpInp = $('edGroup');
    editBody.querySelectorAll('[data-grp]').forEach(b => {
      b.onclick = () => {
        if (!grpInp) return;
        grpInp.value = grpInp.value.trim() === b.dataset.grp ? '' : b.dataset.grp;
        editBody.querySelectorAll('[data-grp]').forEach(x => x.classList.toggle('on', x === b && !!grpInp.value));
      };
    });
    if ($('edAddCh')) $('edAddCh').onclick = () => { closeEditSheet(); openAddChannelSheet(); };
    const edDelBtn = $('edDel');
    if (edDelBtn) {
      let once = false;
      edDelBtn.onclick = () => {
        if (!once) {
          once = true;
          edDelBtn.textContent = '정말 삭제할까요? 등록된 방송 기록도 지워져요';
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
      const patch = {
        alias: (nameInp && nameInp.value) || '',
        color: normHex(hexInp && hexInp.value) || normHex(colorInp && colorInp.value) || curColor,
        members: Array.from(picked)
      };
      // '유닛 · 그룹 달력으로 보여주기'는 내 채널에서만 — 기본 채널은 켜져 있으면 '전체'에도 늘 함께 뜬다
      if (unitCb) patch.isUnit = !!unitCb.checked;
      if (grpInp) patch.group = grpInp.value;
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
  function openSettingsSheet(){
    const prevOpen = {};
    sheetBody.querySelectorAll('details.set-sec').forEach(d => { prevOpen[d.dataset.sec] = d.open; });
    const prevScroll = sheetEl ? sheetEl.scrollTop : 0;
    const personal = S.channels.filter(c => isPersonal(c.id) || c.custom);
    const cc = customChannels();
    const mine = S.fav.map(id => S.chMap[id]).filter(Boolean);
    const rest = personal.filter(c => !S.fav.includes(c.id));
    const rowsHtml = mine.map((c, i) => chRowHtml(c, true, i, mine.length, 'toggle')).join('') +
      (rest.length ? `<div class="ch-sub">꺼진 채널</div>` + rest.map(c => chRowHtml(c, false, -1, mine.length, 'toggle')).join('') : '');

    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|bg_)/.test(k)) keys.push(k);
    }
    const watchedCnt = keys.filter(k => k.startsWith('watched_')).length;
    const total = S.manifest ? S.manifest.total : allItems().length;
    const up = (S.manifest && S.manifest.updated) || '';

    const favBody =
      `<p class="set-desc">고른 라이버만 달력에 떠요. <b>≡</b> 손잡이나 행을 꾹 눌러 위아래로 끌면 순서가 바뀌고, 그 순서대로 <b>전체 달력의 대표 썸네일</b>이 잡혀요. 이름 옆 뱃지를 누르면 그 유닛 달력만 볼 수 있어요. <b>✎</b>로 이름·색·같이 띄울 달력을 정해요.</p>` +
      `<div class="ch-list sorted">${rowsHtml || '<div class="cc-sub">아직 채널이 없어요. 아래 <b>채널 관리</b>에서 추가해요.</div>'}</div>`;

    const chBody =
      `<p class="set-desc">유튜브 핸들(@name)이나 채널 주소를 넣으면 <b>처음 영상부터 전체 기간</b>을 달력에 추가해요. <b>↻</b> 최신 50개, <b>전체</b> 처음부터 다시 받기, <b>✎</b> 이름·색·유닛 뱃지·같이 띄울 달력 정하기. 추가한 목록은 이 브라우저와 내 드라이브에만 저장돼요.</p>` +
      `<div class="share-row"><input id="ccInput" placeholder="@handle 또는 채널 주소" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" id="ccAdd">추가</button></div>` +
      `<div class="cc-msg" id="ccMsg"></div>` +
      (cc.length ? `<div class="cc-list">${cc.map(ccRowHtml).join('')}</div>` : '') +
      (builtinEnabled()
        ? `<div class="ss-div"></div><button type="button" class="btn-sec" id="presetOff" style="width:100%">기본 채널 화면에서 숨기기</button>`
        : '');

    const driveBody =
      `<p class="set-desc">내 구글 계정에 채널 목록·별칭·색·순서·시청 체크·한줄 후기·설정을 자동 저장해요. 다른 기기에서 같은 계정으로 연결하면 그대로 복원되고, <b>이 기기에 있는 기록은 지우지 않고 합칩니다</b>. (영상 목록은 용량이 커서 저장하지 않고 다시 받아요)</p>` +
      (driveConnected()
        ? `<div class="drive-state"><b>● 연결됨</b><small>${syncState.lastSaved ? esc(fmtUpdated(new Date(syncState.lastSaved).toISOString())) + ' 저장' : '곧 첫 저장'}</small></div>` +
          `<div class="cc-ask" style="margin-top:8px"><button type="button" class="cc-btn yes" id="driveNow">지금 동기화</button><button type="button" class="cc-btn no" id="driveOff">연결 해제</button></div>`
        : `<button type="button" class="btn-primary" id="driveOn" style="display:block;width:100%;text-align:center">구글 계정으로 연결</button>`) +
      `<div class="cc-msg" id="driveMsg">${esc(syncState.err || '')}</div>`;

    const backupBody =
      `<p class="set-desc">지금 내 최애 조합으로 열리는 링크예요.</p>` +
      `<div class="share-row"><input id="shareUrl" readonly value="${esc(shareUrl())}"><button type="button" id="shareCopy">링크 복사</button></div>` +
      `<button type="button" class="btn-sec" id="shareNative" style="display:none">공유하기</button>` +
      `<div class="ss-div"></div>` +
      `<p class="set-desc">체크·찜·★·한줄 후기·별칭·순서·태그·직접 추가한 일정을 파일로 내보내거나 다시 불러와요. 기존 미니앱에서 내보낸 archive-backup 파일도 복원돼요.</p>` +
      `<a class="btn-primary" id="exportBtn" style="display:block;text-align:center" download="archive-backup-${TODAY}.json">JSON 파일로 백업 내보내기</a>` +
      `<label class="btn-sec" for="importFile">백업 파일에서 복원하기</label>` +
      `<input type="file" id="importFile" accept="application/json,.json" style="display:none">` +
      `<div id="backupMsg" style="font-size:12px;color:var(--done);text-align:center;margin-top:8px"></div>`;

    const dataBody =
      `<div class="meta-list">` +
        `<div><span>마지막 갱신</span><b>${esc(fmtUpdated(up) || '-')}</b></div>` +
        `<div><span>전체 방송</span><b>${total}건</b></div>` +
        `<div><span>내가 본 방송</span><b>${watchedCnt}건</b></div>` +
        `<div><span>내가 고친 태그</span><b>${userTagCount()}건</b></div>` +
        `<div><span>켜 둔 채널</span><b>${S.fav.length}개</b></div>` +
      `</div>` +
      `<button type="button" class="btn-sec" id="dataRefresh" style="width:100%;margin-top:10px">지금 새로고침 <small style="font-weight:600;color:var(--ink3)">· 내 라이버 최근 방송까지</small></button>`;

    sheetBody.innerHTML =
      sheetHeadHtml('설정', '') +
      setSec('fav', '내 라이버', `${S.fav.length}명`, favBody, prevOpen.fav !== false) +
      setSec('ch', '채널 관리', cc.length ? `${cc.length}개 추가됨` : '', chBody, !!prevOpen.ch) +
      setSec('drive', '구글 드라이브 동기화', driveConnected() ? '연결됨' : '기기 바뀜 대비', driveBody, !!prevOpen.drive) +
      setSec('backup', '공유 · 백업', '', backupBody, !!prevOpen.backup) +
      setSec('data', '데이터', '', dataBody, !!prevOpen.data);

    sheetBack.classList.add('open');
    sheetEl.style.transform = '';
    sheetEl.scrollTop = prevScroll;
    sheetBody.querySelectorAll('[data-sheet-close]').forEach(b => { b.onclick = closeSheet; });

    const payload = {};
    keys.forEach(k => { payload[k] = localStorage.getItem(k); });
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
    $('exportBtn').href = URL.createObjectURL(blob);

    bindChRows(sheetBody, () => openSettingsSheet());

    /* ── 기본 채널 프리셋 ── */
    if ($('presetOff')) $('presetOff').onclick = () => { disableBuiltin(); closeSheet(); renderChips(); renderAll(); toast('기본 채널을 숨겼어요 (기록은 그대로)'); };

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
        renderChips(); renderAll(); openSettingsSheet();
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
        await drivePullThenPush();
        mergeCustomChannels();
        renderChips(); renderAll(); openSettingsSheet();
        toast('드라이브와 동기화했어요');
      } catch (e) {
        setDriveMsg((e && e.message) || '동기화 실패', 'var(--sun)');
        if (btn) btn.disabled = false;
      }
    };
    if ($('driveOff')) $('driveOff').onclick = () => {
      syncState.token = ''; syncState.exp = 0; syncState.fileId = '';
      try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) {}
      openSettingsSheet();
      toast('드라이브 연결을 끊었어요 (구글 쪽 권한은 계정에서 해제)');
    };

    /* ── 나만의 채널: 추가 · 최신화 · 삭제 ── */
    const ccInput = $('ccInput');
    const ccMsg = $('ccMsg');
    const setCcMsg = (t, col) => { if (!ccMsg) return; ccMsg.textContent = t || ''; ccMsg.style.color = col || 'var(--ink3)'; };

    const addCustomChannel = async () => {
      const raw = (ccInput.value || '').trim();
      if (!raw) { setCcMsg('핸들(@name)이나 채널 주소를 넣어 주세요'); return; }
      const btn = $('ccAdd');
      if (btn) btn.disabled = true;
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
          if (btn) btn.disabled = false;
          return;
        }
        const dup = S.channels.find(c => c.ytChannelId && c.ytChannelId === chId);
        if (dup) {
          setCcMsg(`이미 아카이브에 있는 채널이에요 (${shortName(dup)}).`);
          if (btn) btn.disabled = false;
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
          emoji: '⭐', color, unitLabel: '내 채널', custom: true,
          addedAt: new Date().toISOString()
        };
        saveCustomChannels(customChannels().concat([rec]));
        mergeCustomChannels();
        const { items, saved } = storeCustomChannel(rec, got);
        registerItems(items);
        if (!S.fav.includes(rec.id)) S.fav = S.fav.concat([rec.id]);
        saveFav();
        toast(`${rec.name} 추가 완료 · 전체 ${items.length}개` + (got.truncated ? ' (일부만)' : '') + (saved ? '' : ' · 저장 공간 부족'));
        closeSheet();
        await switchChannel(rec.id);
      } catch (e) {
        setCcMsg((e && e.message) || '추가하지 못했어요.', 'var(--sun)');
        if (btn) btn.disabled = false;
      }
    };
    if (ccInput) ccInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addCustomChannel(); } });
    if ($('ccAdd')) $('ccAdd').onclick = addCustomChannel;

    sheetBody.querySelectorAll('[data-cc-refresh]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.ccRefresh;
        const c = customChannels().find(x => x.id === id);
        if (!c) return;
        b.disabled = true;
        setCcMsg(`${c.name} 최신 영상 확인 중…`);
        try {
          const res = await refreshCustomChannel(c, false);
          S.loadedCh.add(c.id);
          closeSheet();
          renderAll();
          toast(`${c.name} 최신화 · 새 영상 ${res.added}개 (전체 ${res.total}개)`);
        } catch (e) {
          setCcMsg((e && e.message) || '최신화하지 못했어요.', 'var(--sun)');
          b.disabled = false;
        }
      };
    });

    sheetBody.querySelectorAll('[data-cc-full]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.ccFull;
        const c = customChannels().find(x => x.id === id);
        if (!c) return;
        b.disabled = true;
        setCcMsg(`${c.name} 전체 기간 다시 받는 중…`);
        try {
          const res = await refreshCustomChannel(c, true, d => {
            if (d && d.collected) setCcMsg(`${c.name} 전체 기간 다시 받는 중… ${d.collected}개`);
          });
          S.loadedCh.add(c.id);
          closeSheet();
          renderAll();
          toast(`${c.name} 전체 ${res.total}개 다시 받았어요`);
        } catch (e) {
          setCcMsg((e && e.message) || '다시 받지 못했어요.', 'var(--sun)');
          b.disabled = false;
        }
      };
    });

    sheetBody.querySelectorAll('[data-cc-edit]').forEach(b => {
      b.onclick = () => openChannelEdit(b.dataset.ccEdit);
    });

    sheetBody.querySelectorAll('[data-cc-del]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.ccDel;
        const c = customChannels().find(x => x.id === id);
        const row = b.closest('.cc-item');
        if (!c || !row) return;
        const ask = document.createElement('span');
        ask.className = 'cc-ask';
        ask.innerHTML = '<button type="button" class="cc-btn del yes">삭제</button>' +
                        '<button type="button" class="cc-btn no">취소</button>';
        b.replaceWith(ask);
        ask.querySelector('.no').onclick = () => { openSettingsSheet(); };
        ask.querySelector('.yes').onclick = () => {
          if (!deleteCustomChannel(id)) return;
          toast(`${c.name} 삭제했어요`);
          closeSheet();
          renderChips();
          renderAll();
        };
      };
    });

    $('shareCopy').onclick = async () => {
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
      closeSheet();
      await softRefresh();
    };

    const imp = $('importFile');
    imp.onchange = () => {
      if (!imp.files || !imp.files[0]) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const obj = JSON.parse(r.result);
          let cnt = 0;
          Object.keys(obj).forEach(k => {
            if (/^(watched_|todo_|star_|memo_|ts_|summary_|custom_ev_|bg_)/.test(k)) {
              localStorage.setItem(k, obj[k]);
              cnt++;
            }
          });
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
          const msg = $('backupMsg');
          msg.style.color = 'var(--done)';
          msg.textContent = `${cnt}개 기록을 복원했어요!`;
          loadChannelOverrides();
          loadSummaries();
          loadTags(true);
          mergeCustomChannels();
          applyChannelOverrides();
          try {
            const fav = JSON.parse(localStorage.getItem('bg_fav_ch') || 'null');
            if (Array.isArray(fav) && fav.length) S.fav = fav;
          } catch (e) {}
          renderChips();
          renderAll();
        } catch (e) {
          const msg = $('backupMsg');
          msg.style.color = 'var(--sun)';
          msg.textContent = '올바른 백업 파일이 아니에요.';
        }
      };
      r.readAsText(imp.files[0]);
    };
  }

  function closeSheet(){
    tagEditOpenId = '';
    sheetBack.classList.remove('open');
    if (sheetEl) { sheetEl.style.transition = ''; sheetEl.style.transform = ''; }
  }

  /* ── 연·월 휠 피커 ─────────────────────────────────────── */
  const YM_ITEM_H = 44;
  const ymBack = $('ymBack'), ymBody = $('ymBody'), ymSheetEl = $('ymSheet');
  let ymPick = null;   // {year, month}

  function availableYears(){
    const cy = new Date().getFullYear();
    let min = 0;
    S.items.forEach(it => {
      const y = Number(String(it.date || '').slice(0, 4));
      if (y && (!min || y < min)) min = y;
    });
    // 데이터가 있는 해부터, 그것보다 과거까지 훑을 수 있게 8년 치는 항상 열어 둔다
    min = Math.min(min || cy, cy - 8);
    const curY = Number(S.curMonth.slice(0, 4)) || cy;
    const max = Math.max(cy, curY);
    const out = [];
    for (let y = Math.min(min, curY); y <= max; y++) out.push(y);
    return out;
  }

  function ymDrumHtml(id, items, sel){
    return `<div class="ym-drum" id="${id}" role="listbox">` +
      `<div class="ym-pad"></div>` +
      items.map(it => `<button type="button" class="ym-item${it.v === sel ? ' on' : ''}" role="option" aria-selected="${it.v === sel ? 'true' : 'false'}" data-v="${it.v}">${esc(it.label)}</button>`).join('') +
      `<div class="ym-pad"></div></div>`;
  }

  function openYearMonthPicker(){
    if (!ymBack || !ymBody) return;
    const years = availableYears();
    const curY = Number(S.curMonth.slice(0, 4)) || new Date().getFullYear();
    const curM = Number(S.curMonth.slice(5, 7)) || (new Date().getMonth() + 1);
    ymPick = {year: years.includes(curY) ? curY : years[years.length - 1], month: curM};
    const months = Array.from({length: 12}, (_, i) => ({v: i + 1, label: `${i + 1}월`}));
    ymBody.innerHTML = sheetHeadHtml('연 · 월 선택', '') +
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
      S.curMonth = `${ymPick.year}-${pad2(ymPick.month)}`;
      sessionStorage.setItem('bg_month', S.curMonth);
      closeYearMonthPicker();
      renderAll();
      window.scrollTo({top: 0, behavior: 'smooth'});
    };
  }

  function closeYearMonthPicker(){
    if (ymBack) ymBack.classList.remove('open');
  }

  /* ── 월 이동 / 모드 ────────────────────────────────── */
  function shiftMonth(delta){
    const [y, m] = S.curMonth.split('-').map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    S.curMonth = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`;
    sessionStorage.setItem('bg_month', S.curMonth);
    renderAll();
  }

  /* 켜 둔 필터를 한 줄 칩으로 — × 로 바로 해제 */
  function renderActiveFilters(){
    const el = $('activeFilters');
    if (!el) return;
    const chips = [];
    if (S.curFilter === 'unwatched') chips.push(['미시청', 'watch']);
    else if (S.curFilter === 'watched') chips.push(['시청완료', 'watch']);
    if (S.fTodo) chips.push(['保 보류', 'todo']);
    if (S.fStar) chips.push(['♥ 레전드', 'star']);
    if (S.fMemo) chips.push(['메모 · 트윗', 'memo']);
    if (S.doneOnly) chips.push(['요약만', 'done']);
    if (!S.showShorts) chips.push(['쇼츠 숨김', 'shorts']);
    if (S.curCat !== 'all') chips.push([CAT_LABEL[S.curCat] || S.curCat, 'cat']);
    if (S.curHash) chips.push([S.curHash, 'hash']);
    if (S.query.trim()) chips.push([`“${S.query.trim().slice(0, 12)}”`, 'query']);
    if (!chips.length) { el.hidden = true; el.innerHTML = ''; return; }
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
        else if (k === 'memo') { S.fMemo = false; sessionStorage.setItem('bg_memo', '0'); }
        else if (k === 'done') { S.doneOnly = false; localStorage.setItem('bg_done_only', '0'); }
        else if (k === 'shorts') { S.showShorts = true; localStorage.setItem('bg_show_shorts', '1'); }
        else if (k === 'cat') S.curCat = 'all';
        else if (k === 'hash') S.curHash = '';
        else if (k === 'query') { S.query = ''; const si = $('searchInput'); if (si) si.value = ''; const sc = $('searchClr'); if (sc) sc.classList.remove('show'); }
        renderAll();
      };
    });
  }

  /* ── 전체 렌더 ──────────────────────────────────────── */
  function renderAll(){
    document.querySelectorAll('.cpill[data-cat]').forEach(x => x.classList.toggle('on', x.dataset.cat === S.curCat));
    document.querySelectorAll('[data-watch-f]').forEach(x => x.classList.toggle('on', x.dataset.watchF === S.curFilter));
    const flagOn = {todo: S.fTodo, star: S.fStar, memo: S.fMemo, done: S.doneOnly, shorts: !S.showShorts};
    document.querySelectorAll('[data-flag]').forEach(x => x.classList.toggle('on', !!flagOn[x.dataset.flag]));
    const memoPill = $('memoPill');
    if (memoPill) { memoPill.classList.toggle('on', S.fMemo); memoPill.setAttribute('aria-pressed', S.fMemo ? 'true' : 'false'); }
    $('toggleSearchBtn').classList.toggle('has-active', !!S.query.trim());
    const anyFilter = S.curFilter !== 'all' || S.fTodo || S.fStar || S.fMemo || S.curCat !== 'all' || !S.showShorts || S.doneOnly || !!S.curHash || !!S.query.trim();
    $('toggleFilterBtn').classList.toggle('has-active', anyFilter);
    renderActiveFilters();
    $('modeMonth').classList.toggle('on', S.mode === 'month');
    $('modeYear').classList.toggle('on', S.mode === 'year');
    $('modeSeries').classList.toggle('on', S.mode === 'series');
    syncTimeEl.textContent = S.manifest ? fmtUpdated(S.manifest.updated) : '';
    const chN = $('monthChName');
    if (chN) {
      const c = S.chMap[S.curCh];
      chN.textContent = (S.curCh === 'all' || !c) ? '' : (isSubChannel(c) ? unitLabel(c) : shortName(c));
    }

    renderChips();
    renderStats();
    renderAnni();
    renderHashBar();
    const memoMode = isMemoMode();
    const memoBtn = $('memoAddBtn');
    if (memoBtn) memoBtn.hidden = !memoMode;
    let items;
    if (memoMode) {
      const all = memoEntriesViewed();
      /* 달력에는 메모가 있는 날의 실제 항목(사진·썸네일)을 그린다 */
      const calItems = all.filter(x => (x.date || '').startsWith(S.curMonth)).map(x => x.item).filter(Boolean);
      $('calBox').style.display = (S.mode === 'month' && S.channels.length) ? '' : 'none';
      grassBox.style.display = 'none';
      seriesBox.style.display = 'none';
      $('dayLives').style.display = S.channels.length ? '' : 'none';
      if (!S.channels.length) renderEmptyHome();
      else { renderCalendar(calItems); renderMemoList(all); }
      return;
    }
    items = getFiltered();
    $('calBox').style.display = (S.mode === 'month' && S.channels.length) ? '' : 'none';
    grassBox.style.display = (S.mode === 'year' && S.channels.length) ? '' : 'none';
    seriesBox.style.display = (S.mode === 'series' && S.channels.length) ? '' : 'none';
    $('dayLives').style.display = (!S.channels.length || S.mode === 'series') ? 'none' : '';
    if (S.mode === 'year') renderGrass();
    else if (S.mode === 'series') renderSeries();
    else renderCalendar(items);
    if (!S.channels.length) renderEmptyHome();
    else renderList(items);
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

  /* 시트를 아래로 밀어 닫기 — 본문이 꼭대기일 때만 시트가 따라 내려온다 */
  function initSheetGestures(){
    let el = null, sy = 0, lastDy = 0, dragging = false;

    const reset = box => { if (box) { box.style.transition = ''; box.style.transform = ''; box.classList.remove('dragging'); } };

    window.addEventListener('touchstart', e => {
      el = null; dragging = false; lastDy = 0;
      if (chSort) return;
      if (e.touches.length !== 1) return;
      if (e.target.closest && e.target.closest('.ym-drum')) return;   // 휠 피커는 드럼이 직접 스크롤한다
      const box = openSheetEl();
      if (!box) return;
      if (!(e.target === box || box.contains(e.target))) return;
      el = box; sy = e.touches[0].clientY;
    }, {passive: true});

    window.addEventListener('touchmove', e => {
      if (chSort) return;   // 라이버 순서를 끌어 옮기는 중에는 시트가 따라오지 않는다
      if (!el || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - sy;
      lastDy = dy;
      if (el.scrollTop > 0) { if (dragging) { dragging = false; reset(el); } return; }
      if (dy <= 0) { if (dragging) { dragging = false; reset(el); } return; }
      dragging = true;
      el.classList.add('dragging');
      if (e.cancelable) e.preventDefault();
      const d = dy > 140 ? 140 + (dy - 140) * 0.35 : dy;
      el.style.transform = `translateY(${d}px)`;
    }, {passive: false});

    const finish = () => {
      const box = el, dy = lastDy, was = dragging;
      el = null; dragging = false; lastDy = 0;
      if (!box || !was) return;
      box.classList.remove('dragging');
      const back = box.parentElement;
      if (dy >= 80) {
        box.style.transition = 'transform 190ms cubic-bezier(.3,.9,.4,1)';
        box.style.transform = 'translateY(100%)';
        setTimeout(() => { reset(box); if (back) back.classList.remove('open'); }, 190);
      } else {
        box.style.transition = 'transform 220ms cubic-bezier(.3,.8,.3,1)';
        box.style.transform = '';
        setTimeout(() => reset(box), 240);
      }
    };
    window.addEventListener('touchend', finish, {passive: true});
    window.addEventListener('touchcancel', finish, {passive: true});
  }

  async function softRefresh(){
    toast('새로고침 중…');
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) await reg.update();
      }
    } catch (e) {}
    let added = 0;
    if (builtinEnabled()) {
      try {
        const man = await fetchJSON('data/manifest.json').catch(() => null);
        if (man) S.manifest = man;
        // 켜 둔 기본 채널의 정적 JSON만 다시 읽는다
        const ids = Array.from(S.loadedCh).filter(id => PERSONAL_IDS.includes(id) && isChannelOn(id));
        await Promise.all(ids.map(id => fetchJSON(`data/channels/${encodeURIComponent(id)}.json`)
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
    renderChips();
    renderAll();
    toast('최신으로 불러왔어요' + (added ? ` · 새 방송 ${added}개` : ''));
  }

  function initGestures(){
    const ptr = $('ptr');
    let startY = 0, dist = 0, pulling = false, active = false;
    let sx = 0, sy = 0, swipeOn = false, axis = null;
    let slideEl = null, animating = false, animStart = 0, suppressClick = false, cleanTimer = 0, snapTimer = 0;
    const AXIS_LOCK = 10;   // 이만큼 움직였을 때 가로/세로를 한 번만 판정
    const SWIPE_MIN = 48;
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

    /* 임계값을 넘겨 놓았을 때 — 밀려 나간 뒤 새 달이 반대쪽에서 미끄러져 들어온다 */
    function commitSwipe(el, dx){
      const dir = dx < 0 ? -1 : 1;                       // 손가락이 간 방향
      const shift = () => { shiftMonth(S.mode === 'year' ? (dx < 0 ? 12 : -12) : (dx < 0 ? 1 : -1)); };

      if (reduceMotion) { clearSlide(el); shift(); return; }

      const outPx = Math.max(70, Math.min(150, Math.abs(dx) * 0.8));
      animating = true; animStart = Date.now();
      el.style.willChange = 'transform, opacity';
      el.style.transition = 'transform 140ms cubic-bezier(.4,0,.7,.35), opacity 140ms ease-out';
      el.style.transform = `translateX(${dir * outPx}px)`;
      el.style.opacity = '0.3';

      setTimeout(() => {
        el.style.transition = 'none';
        el.style.transform = `translateX(${-dir * outPx}px)`;   // 새 달은 반대편에서 출발
        el.style.opacity = '0.3';
        void el.offsetWidth;
        shift();                                                // 여기서 새 달이 렌더된다
        requestAnimationFrame(() => {
          el.style.transition = 'transform 180ms cubic-bezier(.2,.8,.3,1), opacity 180ms ease-out';
          el.style.transform = 'translateX(0)';
          el.style.opacity = '1';
          clearTimeout(cleanTimer);
          cleanTimer = setTimeout(() => { clearSlide(el); animating = false; }, 220);
        });
      }, 140);
    }

    window.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) { pulling = false; swipeOn = false; axis = null; return; }
      const t = e.touches[0];
      cancelSnap();
      suppressClick = false;
      startY = t.clientY; dist = 0; active = false; axis = null; slideEl = null;
      if (animating && Date.now() - animStart > 900) animating = false;   // 타이머가 끊겨도 풀리게
      if (animating) { pulling = false; swipeOn = false; axis = 'lock'; return; }  // 애니메이션 중엔 새 제스처 무시
      pulling = !anySheetOpen() && atTop();
      sx = t.clientX; sy = t.clientY;
      const box = e.target.closest && e.target.closest('#calBox, #grassBox');
      swipeOn = !!box && !anySheetOpen() && S.mode !== 'series';
      slideEl = swipeOn ? box : null;
    }, {passive: true});

    window.addEventListener('touchmove', e => {
      if (e.touches.length !== 1) return;
      /* 시트가 열려 있으면 시트 스크롤·밀어 닫기만 — 여기서 preventDefault 하지 않는다 */
      if (anySheetOpen()) return;
      const t = e.touches[0];
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;

      /* 축 잠금: 처음 10px 안에서 한 번만 가로/세로를 정하고, 그 뒤 반대축 동작은 무시 */
      if (axis === null) {
        if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return;
        if (swipeOn && Math.abs(dx) > Math.abs(dy) * 1.15) {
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
          // 손가락을 부드럽게 따라오되 화면 밖으로는 나가지 않게
          const max = Math.min(window.innerWidth * 0.35, 150);
          const follow = Math.max(-max, Math.min(max, dx * 0.55));
          slideEl.style.transition = 'none';
          slideEl.style.transform = `translateX(${follow}px)`;
          slideEl.style.opacity = String(Math.max(0.78, 1 - Math.abs(follow) / 400));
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
      const el = slideEl;
      pulling = false; active = false; dist = 0; axis = null; slideEl = null;
      resetPtr();

      if (wasX && el) {
        if (swipeOn && Math.abs(dx) >= SWIPE_MIN) {
          swipeOn = false;
          commitSwipe(el, dx);            // 밀려 나간 뒤 다음 달이 들어온다
        } else {
          swipeOn = false;
          /* 임계값 미만 — 제자리로 튕겨 돌아온다 */
          el.style.transition = reduceMotion ? '' : 'transform 0.2s ease, opacity 0.2s ease';
          el.style.transform = 'translateX(0)';
          el.style.opacity = '1';
          snapTimer = setTimeout(() => { clearSlide(el); }, 220);
        }
      }
      if (suppressClick) setTimeout(() => { suppressClick = false; }, 350);
      if (go) softRefresh();
    }, {passive: true});

    window.addEventListener('touchcancel', () => {
      const el = slideEl;
      pulling = false; active = false; dist = 0; axis = null; swipeOn = false; slideEl = null;
      resetPtr();
      if (el) { el.style.transition = 'transform 0.2s ease, opacity 0.2s ease'; el.style.transform = 'translateX(0)'; el.style.opacity = '1'; cancelSnap(); snapTimer = setTimeout(() => clearSlide(el), 220); }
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
  function bindEvents(){
    $('openSetBtn').onclick = () => openSettingsSheet();
    sheetBack.addEventListener('click', e => { if (e.target === sheetBack) closeSheet(); });
    if (ymBack) ymBack.addEventListener('click', e => { if (e.target === ymBack) closeYearMonthPicker(); });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (ymBack && ymBack.classList.contains('open')) closeYearMonthPicker();
      else if (sheetBack.classList.contains('open')) closeSheet();
    });

    $('prevM').onclick = () => shiftMonth(S.mode === 'year' ? -12 : -1);
    $('nextM').onclick = () => shiftMonth(S.mode === 'year' ? 12 : 1);
    const mlb = $('monthLabel');
    if (mlb) mlb.onclick = () => openYearMonthPicker();

    /* 시청 상태 (단일) */
    document.querySelectorAll('[data-watch-f]').forEach(p => {
      p.addEventListener('click', () => { S.curFilter = p.dataset.watchF; renderAll(); });
    });
    /* 표시 · 보관 (다중) */
    document.querySelectorAll('[data-flag]').forEach(p => {
      p.addEventListener('click', () => {
        const f = p.dataset.flag;
        if (f === 'todo') S.fTodo = !S.fTodo;
        else if (f === 'star') S.fStar = !S.fStar;
        else if (f === 'memo') setMemoMode(!S.fMemo);
        else if (f === 'done') { S.doneOnly = !S.doneOnly; localStorage.setItem('bg_done_only', S.doneOnly ? '1' : '0'); }
        else if (f === 'shorts') { S.showShorts = !S.showShorts; localStorage.setItem('bg_show_shorts', S.showShorts ? '1' : '0'); }
        renderAll();
      });
    });
    /* 달력 위 메모 아이콘 — 바로 메모 모아보기 */
    const memoPill = $('memoPill');
    if (memoPill) memoPill.onclick = () => { setMemoMode(!S.fMemo); renderAll(); };
    const memoAdd = $('memoAddBtn');
    if (memoAdd) memoAdd.onclick = () => openAddForm(S.selectedDay || TODAY, null, {kind: 'memo'});
    document.querySelectorAll('.cpill[data-cat]').forEach(p => {
      p.addEventListener('click', () => { S.curCat = p.dataset.cat; renderAll(); });
    });

    const searchDrawer = $('searchDrawer'), filterDrawer = $('filterDrawer');
    const tsBtn = $('toggleSearchBtn'), tfBtn = $('toggleFilterBtn');
    tsBtn.onclick = () => {
      const open = !searchDrawer.classList.contains('open');
      searchDrawer.classList.toggle('open', open);
      tsBtn.classList.toggle('on', open);
      if (open) { filterDrawer.classList.remove('open'); tfBtn.classList.remove('on'); setTimeout(() => searchInput.focus(), 50); }
    };
    tfBtn.onclick = () => {
      const open = !filterDrawer.classList.contains('open');
      filterDrawer.classList.toggle('open', open);
      tfBtn.classList.toggle('on', open);
      if (open) { searchDrawer.classList.remove('open'); tsBtn.classList.remove('on'); }
    };

    const searchInput = $('searchInput'), searchClr = $('searchClr');
    let searchTimer = null, searchAllLoaded = false;
    searchInput.addEventListener('input', () => {
      S.query = searchInput.value;
      searchClr.classList.toggle('show', !!S.query);
      renderAll();
      clearTimeout(searchTimer);
      if (S.query.trim() && !searchAllLoaded) {
        searchTimer = setTimeout(async () => {
          searchAllLoaded = true;
          setLoading(true);
          await ensureAll();
          setLoading(false);
          renderAll();
        }, 350);
      }
    });
    searchClr.onclick = () => {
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

    $('modeMonth').onclick = () => setMode('month');
    $('modeYear').onclick = () => setMode('year');
    $('modeSeries').onclick = () => setMode('series');

    // 깨진 썸네일은 플레이스홀더로
    document.addEventListener('error', e => {
      const t = e.target;
      if (t && t.tagName === 'IMG' && t.dataset.fallback && t.src !== t.dataset.fallback) {
        t.src = t.dataset.fallback;
      }
    }, true);
  }

  function setMemoMode(on){
    S.fMemo = !!on;
    sessionStorage.setItem('bg_memo', S.fMemo ? '1' : '0');
    if (S.fMemo && S.mode !== 'month') { S.mode = 'month'; sessionStorage.setItem('bg_mode', 'month'); }
  }

  async function setMode(m){
    S.mode = m;
    sessionStorage.setItem('bg_mode', m);
    if (m !== 'month' && S.fMemo) setMemoMode(false);
    if (m !== 'month' && S.loadedCh.size < allChannelIds().length) {
      setLoading(true);
      try { await ensureScope(S.curCh); } catch (e) {}
      setLoading(false);
    }
    renderAll();
  }

  /* ── 시작 ───────────────────────────────────────────── */
  function readBootState(){
    S.fav = loadFav();
    S.curCh = sessionStorage.getItem('bg_ch') || (S.fav[0] || 'all');
    // 유닛 달력(S.curCh = 'oriens' 등)도 그대로 기억한다
    if (S.curCh !== 'all' && !S.chMap[S.curCh] && !isPersonal(S.curCh)) S.curCh = S.fav[0] || 'all';
    S.curMonth = sessionStorage.getItem('bg_month') || TODAY.slice(0, 7);
    S.selectedDay = sessionStorage.getItem('bg_day') || '';
    const mode = sessionStorage.getItem('bg_mode') || 'month';
    S.mode = ['month', 'year', 'series'].includes(mode) ? mode : 'month';
    S.fMemo = sessionStorage.getItem('bg_memo') === '1' && S.mode === 'month';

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

  async function boot(){
    setLoading(true);
    loadChannelOverrides();
    loadSummaries();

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
    if (presetParam === PRESET_JJOO || presetParam === 'builtin' || presetParam === '1') enableBuiltin(true);

    try {
      if (builtinEnabled()) {
        const [chDoc, man] = await Promise.all([
          fetchJSON('data/channels.json'),
          fetchJSON('data/manifest.json').catch(() => null)
        ]);
        S.channels = chDoc.channels || [];
        S.manifest = man;
        S.channels.forEach(c => { S.chMap[c.id] = c; });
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
    initGestures();
    initSheetGestures();
    initSortGuards();
    try { await ensureScope(S.curCh); } catch (e) { console.warn(e); }
    setLoading(false);
    renderAll();
    prefetchRest();
    refreshStaleCustom();
    registerSW();
    if (restoreSyncSession()) {
      drivePullThenPush().then(async ch => {
        /* 드라이브 백업이 기본 채널을 켜 두었다면(내 백업) 이 기기에서도 이어서 불러온다 */
        const lacksBuiltin = builtinEnabled() && !S.channels.some(c => PERSONAL_IDS.includes(c.id));
        if (lacksBuiltin) {
          try {
            const [chDoc, man] = await Promise.all([
              fetchJSON('data/channels.json'),
              fetchJSON('data/manifest.json').catch(() => null)
            ]);
            const builtinList = chDoc.channels || [];
            S.channels = builtinList.concat(S.channels.filter(c => !builtinList.some(b => b.id === c.id)));
            S.channels.forEach(c => { S.chMap[c.id] = c; });
            if (man) S.manifest = man;
            S.fav = loadFav();
            if (S.curCh !== 'all' && !S.chMap[S.curCh]) S.curCh = S.fav[0] || 'all';
            applyChannelOverrides();
            try { await ensureScope(S.curCh); } catch (e) {}
            renderChips();
            renderAll();
          } catch (e) { console.warn('builtin restore fail', e); }
          return;
        }
        if (ch) { mergeCustomChannels(); renderChips(); renderAll(); }
      }).catch(() => {});
    }
  }

  function registerSW(){
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  boot();
})();
