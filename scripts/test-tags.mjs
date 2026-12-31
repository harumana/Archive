/**
 * 태그 규칙 테스트 — 라디오 방송 제목이 `게임`이 아니라 `잡담`으로 붙는지.
 *
 * Run: npm test  (node scripts/test-tags.mjs)
 *
 * `data/tag-rules.json` 의 talk 키워드에 라디오(한국어·일본어·영어)가 빠져 있어
 * `24시간 라디오 릴레이 【…】` 예고가 기본값 `게임`으로 떨어졌다.
 */
import fs from 'node:fs';

/* ── 브라우저 없이 services/tags.js 를 불러오기 위한 최소 스텁 ── */
const stubEl = () => ({
  id: '', value: '', textContent: '', innerHTML: '', style: {}, dataset: {},
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  setAttribute() {}, getAttribute() { return null; }, appendChild() {},
  addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
  remove() {}, focus() {}, click() {}
});
globalThis.document = {
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, createElement: () => stubEl(),
  body: stubEl(), documentElement: stubEl(), head: stubEl()
};
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const LS = new Map();
globalThis.localStorage = {
  getItem: k => (LS.has(k) ? LS.get(k) : null),
  setItem: (k, v) => { LS.set(k, String(v)); },
  removeItem: k => { LS.delete(k); },
  key: i => Array.from(LS.keys())[i] ?? null,
  get length() { return LS.size; }
};
globalThis.fetch = (u) => {
  if (String(u).startsWith('data/tag-rules.json')) {
    const txt = fs.readFileSync(new URL('../data/tag-rules.json', import.meta.url), 'utf8');
    return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(txt)) });
  }
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};

const { loadTagRules, getTags, extractSeriesKey, tagBadgesHtml, cardTagBadgesHtml, visibleTagBadges } = await import('../src/services/tags.js');
await loadTagRules();

const SCHEDULES = JSON.parse(fs.readFileSync(new URL('../data/schedules.json', import.meta.url), 'utf8'));

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

/* ── 12/27 라디오 릴레이 예고 — v2.3.1 부터 잡담이 아닌 독립 `라디오` 태그 ── */
const radio = SCHEDULES.filter(s => s && String(s.id || '').includes('20261227'));
ok(radio.length >= 1, '12/27 라디오 일정 존재', String(radio.length));
radio.filter(sc => !sc.isCustom).forEach(sc => {
  const tags = getTags(sc);
  ok(tags.includes('라디오'), `${sc.id} → 라디오`, JSON.stringify(tags));
  ok(!tags.includes('잡담'), `${sc.id} → 잡담 아님(라디오 독립 태그)`, JSON.stringify(tags));
  ok(!tags.includes('게임'), `${sc.id} → 게임 아님`, JSON.stringify(tags));
});

/* ── 키워드 변형 ── */
const VARIANTS = [
  ['24시간 라디오 릴레이', '라디오'],
  ['H&K 미드나이트 레디오', '레디오'],
  ['深夜ラジオ【雑談】'.replace('雑談', ''), 'ラジオ'],
  ['3C レディオ', 'レディオ'],
  ['Midnight Radio', 'radio']
];
VARIANTS.forEach(([title, label]) => {
  const tags = getTags({ id: 'test_' + label, title, date: '2026-12-27', ch: 'mana' });
  ok(tags.includes('라디오'), `${label} → 라디오`, JSON.stringify(tags));
  ok(!tags.includes('잡담'), `${label} → 잡담 아님`, JSON.stringify(tags));
  ok(!tags.includes('게임'), `${label} → 게임 아님`, JSON.stringify(tags));
});

/* ── 기존 분류 유지 ── */
ok(getTags({ id: 't_game', title: 'APEX 스크림', date: '2026-12-18', ch: 'mana' }).includes('게임'), 'APEX → 게임 유지');
ok(getTags({ id: 't_song', title: '노래방 [호바세]', date: '2026-12-30', ch: 'mana' }).includes('노래'), '노래방 → 노래 유지');
ok(getTags({ id: 't_talk', title: '雑談配信', date: '2026-12-22', ch: 'taiga' }).includes('잡담'), '雑談 → 잡담 유지');

/* ── 커스텀·공용 일정: kind에 맞는 태그만, etc는 태그 없음 ── */
{
  const etcItem = SCHEDULES.find(s => s && s.isCustom && s.kind === 'etc');
  ok(!!etcItem, '공용 etc 일정 존재');
  if (etcItem) {
    const tags = getTags(etcItem);
    ok(Array.isArray(tags) && tags.length === 0, `${etcItem.id} → etc 태그 없음`, JSON.stringify(tags));
    ok(!tags.includes('잡담'), `${etcItem.id} → 잡담 아님`, JSON.stringify(tags));
  }
  const custom = (kind) => ({ id: 'custom_' + kind, isCustom: true, kind, title: '테스트', date: '2026-12-31', ch: 'kanae' });
  ok(getTags(custom('etc')).length === 0, 'isCustom etc → []', JSON.stringify(getTags(custom('etc'))));
  ok(getTags(custom(undefined)).length === 0, 'isCustom kind 없음 → []', JSON.stringify(getTags(custom(undefined))));
  ok(JSON.stringify(getTags(custom('mengen'))) === JSON.stringify(['멘겐']), 'isCustom mengen → 멘겐');
  ok(JSON.stringify(getTags(custom('talk'))) === JSON.stringify(['잡담']), 'isCustom talk → 잡담');
  ok(JSON.stringify(getTags(custom('collab'))) === JSON.stringify(['콜라보']), 'isCustom collab → 콜라보');
  ok(getTags(custom('memo')).length === 0, 'isCustom memo → []', JSON.stringify(getTags(custom('memo'))));
}

/* ── 자동 태그 오탐 정리 회귀 (v2.2.87) ── */
{
  /* catRe 패턴은 전부 정규식으로 컴파일돼야 한다 — 잘못된 패턴 하나(`\bw\`)가
     catRe 전체와 seriesJunk 적재를 막던 회귀를 막는다. */
  const rules = JSON.parse(fs.readFileSync(new URL('../data/tag-rules.json', import.meta.url), 'utf8'));
  Object.keys(rules.catRe || {}).forEach(cat => {
    (rules.catRe[cat] || []).forEach(p => {
      let valid = true;
      try { new RegExp(p); } catch (e) { valid = false; }
      ok(valid, `catRe.${cat} 정규식 유효: ${p}`);
    });
  });
  const reOf = (cat, p) => (rules.catRe[cat] || []).some(x => x === p);
  ok(reOf('collab', '\\bw\\s*\\/'), 'collab w/ 패턴 복원');
  const tagsOf = (id, title, ch, extra) => getTags(Object.assign({ id, title, date: '2026-12-20', ch }, extra || {}));

  /* 콜라보 오탐 — 솔로·시청자 참여·일상 표현 */
  const asmr = tagsOf('nDm2bDjXuGs', '【 ASMR 】15万人記念ASMR🌙いすみと一緒におやすみしよっか【 城瀬いすみ / すぷれあ / にじさんじ 】', 'isumi');
  ok(asmr.includes('ASMR') && asmr.includes('기념'), '이스미 솔로 ASMR → ASMR+기념', JSON.stringify(asmr));
  ok(!asmr.includes('잡담'), '이스미 솔로 ASMR → 잡담 아님(v2.3.1 독립 태그)', JSON.stringify(asmr));
  ok(!asmr.includes('콜라보'), '이스미 솔로 ASMR → 콜라보 아님(と一緒)', JSON.stringify(asmr));

  const gen = tagsOf('reg_gen', '【原神】リンネアと兹白を完凸するぞ！【甲斐田晴/にじさんじ】', 'haru');
  ok(gen.includes('게임'), '원신 完凸 → 게임', JSON.stringify(gen));
  ok(!gen.includes('콜라보'), '원신 完凸 → 콜라보 아님(凸)', JSON.stringify(gen));

  ok(!tagsOf('reg_kanren', '【MV】テスト【フルver.は関連動画から！】', 'mana').includes('콜라보'), '関連動画 → 콜라보 아님(連動)');
  ok(!tagsOf('reg_sanka', '【マリオカートワールド】参加型でみんなとマリカ！！！＃01【神永タイガ / にじさんじ】', 'taiga').includes('콜라보'), '参加型 → 콜라보 아님');
  ok(!tagsOf('reg_shugo', '【お悩み相談】悩める子羊は君かな～？#集合放課後いすみゃに相談し隊【城瀬いすみ / にじさんじ】', 'isumi').includes('콜라보'), '#集合… 해시태그 → 콜라보 아님');
  ok(!tagsOf('reg_uchiage', '【3周年記念】打ち上げ花火を手作りしてみた！', 'mana').includes('콜라보'), '打ち上げ花火 → 콜라보 아님');
  ok(!tagsOf('reg_comma', "【No, I'm not a Human】バッドエンド以外が見てぇ【甲斐田晴/にじさんじ】", 'haru').includes('콜라보'), '", " 패턴 제거 → 영어 제목 콜라보 아님');
  ok(!tagsOf('reg_vs_boss', '【マイクラ】甲斐田晴 VS ウィザー【甲斐田晴/にじさんじ】', 'haru').includes('콜라보'), '게임 보스 VS → 콜라보 아님');
  ok(!tagsOf('reg_vs_ball', '【同時視聴】2026日本シリーズ第2戦 ホークス vs ベイスターズ【榊ネス/にじさんじ】', 'sakakiness').includes('콜라보'), '스포츠 동시시청 vs → 콜라보 아님');
  ok(!tagsOf('reg_maru', '【Fast Food Simulator】バンズで〇×ゲームを始める', 'mana').includes('콜라보'), '〇×ゲーム → 콜라보 아님');
  ok(!tagsOf('reg_kakeru', '【before#21】PUBG▶「12キルドン勝×2」', 'kanae').includes('콜라보'), '×2 → 콜라보 아님');

  /* 콜라보 정탐 — w/ · ft. · × */
  ok(tagsOf('reg_w1', 'グランブルーファンタジー w/夜見れな ルンルン', 'kanae').includes('콜라보'), 'w/게스트 → 콜라보');
  ok(tagsOf('reg_w2', '【 スプラトゥーン3 】ほのぬりみゃすか～ 　w / 篠宮ゆの【 城瀬いすみ / すぷれあ / にじさんじ 】', 'isumi').includes('콜라보'), 'w / 게스트 → 콜라보');
  ok(tagsOf('reg_ft', "Official Live Stream Talk Show ft. EN Livers", 'mana').includes('콜라보'), 'ft. 게스트 → 콜라보');
  const duet = tagsOf('reg_x', '【歌ってみた】8.32 / 伊波ライ × 緋八マナ', 'mana');
  ok(duet.includes('콜라보') && duet.includes('노래'), '이름 × 이름 듀엣 → 콜라보+노래', JSON.stringify(duet));
  ok(tagsOf('reg_guestfield', '雑談【にじさんじ】', 'mana', { guests: ['haru'] }).includes('콜라보'), 'guests 필드 → 콜라보');

  /* 노래 오탐·정탐 */
  ok(!tagsOf('reg_utai', '【APEX】完全な戦犯になりかけるもまさかの大挽回をかまし爆笑する歌衣メイカ【歌衣メイカ/宇佐美リト/一ノ瀬うるは】', 'collab').includes('노래'), '歌衣メイカ → 노래 아님');
  const spla = tagsOf('reg_feat', '【 スプラトゥーン3 】 ガチユルカワ feat.れお【 篠宮ゆの / 皇れお / すぷれあ / にじさんじ 】', 'yuno');
  ok(spla.includes('게임') && !spla.includes('노래'), '스플 feat.れお → 게임, 노래 아님', JSON.stringify(spla));
  ok(!tagsOf('reg_recover', '【ミスの予習】恥ずかしいシチュエーションを全力でリカバーしろ！！', 'mana').includes('노래'), 'リカバー → 노래 아님');
  ok(!tagsOf('reg_utame', '【 雑談 】世界を救うため戻ってきました【甲斐田晴/にじさんじ】', 'haru').includes('노래'), '구うため → 노래 아님(うた)');
  ok(tagsOf('reg_uta_ok', 'メン限 | はつうた', 'kanae').includes('노래'), 'はつうた → 노래 유지');
  ok(tagsOf('reg_cover', '点描の唄 / 戌亥とこ × 甲斐田晴 (cover) 【歌ってみた】', 'haru').includes('노래'), 'cover → 노래');
  ok(tagsOf('reg_ka', '【歌枠】みゃーみゃーずがいっぱいうたいみゃす', 'isumi').includes('노래'), '歌枠 → 노래 유지');

  /* 게임·잡담·멘겐 정규식 복원 */
  ok(tagsOf('reg_lol', '【LoL】大会終了直後のLRとのメイヘムカスタム【葛葉/にじさんじ/切り抜き】', 'kuzuha').includes('게임'), 'LoL → 게임');
  ok(tagsOf('reg_ark', '【ARK】洞窟制覇を目指す！【甲斐田晴/にじさんじ】', 'haru').includes('게임'), 'ARK → 게임');
  ok(tagsOf('reg_ow', '【OW】まさかのMax違い【葛葉/にじさんじ/切り抜き】', 'kuzuha').includes('게임'), 'OW → 게임');
  const gmer = tagsOf('reg_gmers', 'EXゲーマーズで本気トーク！？にじさんじの今と昔を語ろう！', 'chronoir');
  ok(!gmer.includes('게임'), 'EXゲーマーズ(유닛명) → 게임 아님', JSON.stringify(gmer));
  ok(tagsOf('reg_prog', 'プロゲーマーRuyTVさんと本気のDUO', 'kanae').includes('게임'), '프로게이머 → 게임 유지');
  ok(tagsOf('reg_members', '(Members) comfy wanwan tries to be productive', 'sunny').includes('멘겐'), '(Members) → 멘겐');
  const chil = tagsOf('reg_chil', '『チルドレンレコード(Re:boot)』 / 甲斐田晴（Cover）', 'haru');
  ok(chil.includes('노래') && !chil.includes('잡담'), 'チルドレン → 노래만(チル 오탐 없음)', JSON.stringify(chil));
  ok(tagsOf('reg_chill', '夜チルしよー！！', 'taiga').includes('잡담'), '夜チル → 잡담 유지');
}

/* ── 크레딧 괄호 【…】 안 `/`와 `&` → 콜라보 (12/27, v2.2.100) ──
 * 두 명 이상 이름이 `/`(또는 `／`)와 `&`(또는 `＆`)로 함께 적힌 맨 끝 크레딧 괄호는 합동 방송.
 * `/` 없는 괄호 · `・` 만 쓰는 이름 · 괄호 밖의 `&` 는 잡지 않는다. */
{
  const T = (id, title, ch, extra) => getTags(Object.assign({ id, title, date: '2026-12-20', ch }, extra || {}));

  /* 참 — 사용자가 본 xGPef2-kBSA 와 같은 꼴 */
  const paddle = T('xGPef2-kBSA', '【告知あり】船を漕げ！前へ進め！PADDLE PADDLE PADDLE【 ざぶぅん/ 緋八マナ & 伊波ライ】', 'mana');
  ok(paddle.includes('콜라보'), 'xGPef2-kBSA 【 ざぶぅん/ 緋八マナ & 伊波ライ】 → 콜라보', JSON.stringify(paddle));
  ok(!paddle.includes('잡담'), 'xGPef2-kBSA 告知あり → 잡담 아님(v2.3.1)', JSON.stringify(paddle));
  ok(T('cc_amp_slash', '【歌ってみた】Happy Halloween / Junky 【叶＆魔界ノりりむ/にじさんじ】', 'kanae').includes('콜라보'),
    '전각 ＆ + / 크레딧 → 콜라보');
  ok(T('cc_slash_first', '【APEX】今一番アツいゲーム【にじさんじ / 緋八マナ with 星導ショウ & 叢雲カゲツ】', 'mana').includes('콜라보'),
    '【にじさんじ / … & …】 → 콜라보');
  ok(T('cc_fullwidth', '【爆弾解除】解除しろ！【にじさんじ/ 緋八マナ ＆ Vezalius Bandage】', 'mana').includes('콜라보'),
    '전각 ＆ 만 있어도 / 와 함께면 콜라보');
  ok(T('cc_unit_slash', '【桃鉄】東西ヒーロー合同演習【にじさんじ / Oriens&Dytica】', 'mana').includes('콜라보'),
    '유닛 두 개 크레딧 → 콜라보');
  ok(T('cc_koTitle', '【雑談】たのしい', 'mana', { koTitle: '【告知あり】雑談【 ざぶぅん/ 緋八マナ & 伊波ライ】' }).includes('콜라보'),
    'koTitle 끝 크레딧 → 콜라보');

  /* 거짓 — `/` 없는 일반 괄호 · `・` 단독 · 괄호 밖 `&` */
  const neg = [
    ['cc_qna', '【Q＆A】質問募集！【甲斐田晴/にじさんじ】', 'haru'],
    ['cc_poppy', '【Poppy Playtime １＆２】怖いの苦手だけど実況【甲斐田晴/にじさんじ】', 'haru'],
    ['cc_pikabui', '【ピカブイ＆PUBG】まぜこぜ企画【甲斐田晴/にじさんじ】', 'haru'],
    ['cc_douji', '【同時視聴＆リアクション】映画見るぞ【甲斐田晴/にじさんじ】', 'haru'],
    ['cc_pocky', '【ポッキー＆プリッツの日】雑談【甲斐田晴/にじさんじ】', 'haru'],
    ['cc_nakagumi', '【にじさんじ/ベルモンド・バンデラス】歌枠', 'kanae'],
    ['cc_nakaten', '【 ざぶぅん / 緋八マナ・伊波ライ】雑談', 'mana'],
    ['cc_single', '【にじさんじ/緋八マナ】朝のおしゃべり', 'mana'],
    ['cc_not_trailing', '【A/B & C】雑談【にじさんじ/叶】', 'kanae'],
    ['cc_amp_outside', '【雑談】マナ & ライ【にじさんじ/緋八マナ】', 'mana']
  ];
  neg.forEach(([id, title, ch]) => {
    const tags = T(id, title, ch);
    ok(!tags.includes('콜라보'), `${id} → 콜라보 아님`, JSON.stringify(tags));
  });

  /* 실데이터 전수 — 맨 끝 크레딧에 / 와 & 가 같이 있는 23,320건 중 48건 모두 콜라보 */
  const { S } = await import('../src/core/store.js');
  const meta = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8'));
  const chArr = meta.channels || meta;
  S.channels = chArr;
  for (const c of chArr) S.chMap[c.id] = c;
  const all = [];
  for (const f of fs.readdirSync(new URL('../data/channels', import.meta.url))) {
    if (!f.endsWith('.json')) continue;
    const d = JSON.parse(fs.readFileSync(new URL(`../data/channels/${f}`, import.meta.url), 'utf8'));
    (d.items || []).forEach(it => all.push(it));
  }
  S.items = new Map(all.map(it => [it.id, it]));
  const CR_RE = /【([^】]*[/／][^】]*[&＆][^】]*|[^】]*[&＆][^】]*[/／][^】]*)】\s*$/;
  let matched = 0; const miss = [];
  all.forEach(it => {
    if (it.isShort || it.isCustom) return;
    if (!(CR_RE.test(it.title || '') || CR_RE.test(it.koTitle || ''))) return;
    matched++;
    if (!getTags(it).includes('콜라보')) miss.push(`${it.ch} ${it.id} ${(it.title || '').slice(0, 40)}`);
  });
  ok(matched >= 48 && miss.length === 0, `크레딧 콜라보 실데이터 전수 (${matched - miss.length}/${matched})`, miss.slice(0, 5).join(' | '));
  const paddleReal = all.find(it => it.id === 'xGPef2-kBSA');
  ok(!!paddleReal && getTags(paddleReal).includes('콜라보'), '실데이터 xGPef2-kBSA → 콜라보', paddleReal ? JSON.stringify(getTags(paddleReal)) : 'item 없음');
}

/* ── 아사카츠 朝活 태그 (12/26) ── */
{
  const rules = JSON.parse(fs.readFileSync(new URL('../data/tag-rules.json', import.meta.url), 'utf8'));
  ok(!(rules.seriesJunk || []).includes('朝活'), 'seriesJunk 에서 朝活 제거');
  const T = (id, title, ch, time, extra) => getTags(Object.assign({ id, title, ch, time, date: '2026-12-20' }, extra || {}));

  /* 레오 【 雑談 】おはよ、クリスマスの朝らしいぜ 06:30 — 아침 인사 + 아침 시간대 */
  const reoOhayo = T('reo_ohayo', '【 雑談 】おはよ、クリスマスの朝らしいぜ【 皇れお  / にじさんじ 】', 'reo', '06:30');
  ok(reoOhayo.includes('잡담') && reoOhayo.includes('朝活'), '레오 【雑談】おはよ 06:30 → 잡담+朝活', JSON.stringify(reoOhayo));
  ok(reoOhayo.indexOf('朝活') === reoOhayo.indexOf('잡담') + 1, '朝活 은 잡담 바로 옆', JSON.stringify(reoOhayo));

  /* 타이가 【朝活#５３】、마나 【朝活雑談】…【ニチアサ！緋八マン！】 */
  const taiga = T('taiga_asakatsu', '【朝活#５３】朝活配信！🎅✉　〜12月25日(金)〜　 【神永タイガ / にじさんじ】', 'taiga', '07:10');
  ok(taiga.includes('잡담') && taiga.includes('朝活'), '타이가 【朝活#５３】 → 잡담+朝活', JSON.stringify(taiga));
  const manaAsa = T('mana_asakatsu', '【朝活雑談】ラジオ明けガチ眠雑談「１時間限定」【にじさんじ/緋八マナ】', 'mana', '07:00');
  ok(manaAsa.includes('잡담') && manaAsa.includes('朝活'), '마나 【朝活雑談】 → 잡담+朝活', JSON.stringify(manaAsa));
  const manaNichi = T('mana_nichi', '【朝活雑談】あと2か月でクリスマス【ニチアサ！緋八マン！】【にじさんじ/緋八マナ】', 'mana', '06:59');
  ok(manaNichi.includes('朝活'), '마나 니치아사 → 朝活', JSON.stringify(manaNichi));
  const manaKo = T('mana_ko', '해피 할로윈 다음 날입니다만.', 'mana', '07:01', { koTitle: '히바치 마나 니치아사 (11/01)' });
  ok(manaKo.includes('朝活'), '마나 한국어 제목 + koTitle 니치아사 → 朝活', JSON.stringify(manaKo));

  /* 아침 인사가 아예 없는 마나 【朝活】 아침방송 */
  const asaOnly = T('asa_only', '【朝活】今年最後！！！！！！！【にじさんじ/緋八マナ】', 'mana', '07:00');
  ok(asaOnly.includes('朝活'), '제목 【朝活】 키워드 → 朝活', JSON.stringify(asaOnly));

  /* ── 朝活·아사카츠 중복 병기 제거 (12/27, v2.2.100) — 태그 칩에는 朝活 하나만 ── */
  [taiga, manaAsa, manaNichi, manaKo, asaOnly].forEach((tags, i) => {
    ok(tags.includes('朝活') && !tags.includes('아사카츠'), `朝活 태그 하나만(#${i})`, JSON.stringify(tags));
    ok(!tags.some(t => /아사카츠|아침방송/.test(t)), `아사카츠 계열 태그 없음(#${i})`, JSON.stringify(tags));
  });
  ok(taiga.indexOf('朝活') === taiga.indexOf('잡담') + 1, '朝活 은 잡담 바로 옆(아사카츠 없음)', JSON.stringify(taiga));
  /* 시리즈 키는 그대로 — 시리즈 탭 필터·검색이 쓰는 키는 바꾸지 않는다. */
  ok(extractSeriesKey({ id: 'taiga_asakatsu', title: '【朝活#５３】朝活配信！', ch: 'taiga' }) === '아사카츠 (아침방송)',
    '시리즈 키는 아사카츠 (아침방송) 유지');

  /* 게임·노래만 하는 방송(잡담 없음)은 제외 */
  const kanaeGame = T('kanae_game', 'グランブルーファンタジー | 土有利古戦場　本戦2日目　しんまいきくうしの朝は早い　【にじさんじ/叶】', 'kanae', '07:46');
  ok(kanaeGame.includes('게임') && !kanaeGame.includes('朝活'), '게임 전용(아침 朝 단어) → 朝活 아님', JSON.stringify(kanaeGame));
  const songOnly = T('song_only', '【歌枠】朝から歌うぞー！', 'mana', '09:00');
  ok(songOnly.includes('노래') && !songOnly.includes('朝活'), '노래 전용 → 朝活 아님', JSON.stringify(songOnly));
  const evening = T('evening_ohayo', '【雑談】おはようございました！', 'reo', '20:00');
  ok(!evening.includes('朝活'), '저녁 시간대 おはよう → 朝活 아님', JSON.stringify(evening));
  const shortAsa = T('short_asa', '【朝活早口言葉】関西弁なら大成功！？　#shorts', 'taiga', '19:20', { isShort: true });
  ok(!shortAsa.includes('朝活'), '쇼츠 클립 → 朝活 아님', JSON.stringify(shortAsa));

  /* ── 실데이터 검증: 정기 아침방송 라이버(타이가·마나·레오) data/channels 제목 전수 ── */
  const { S } = await import('../src/core/store.js');
  const meta = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8'));
  const chArr = meta.channels || meta;
  S.channels = chArr;
  for (const c of chArr) S.chMap[c.id] = c;
  const readItems = (ch) => JSON.parse(fs.readFileSync(new URL(`../data/channels/${ch}.json`, import.meta.url), 'utf8')).items || [];
  const dataItems = ['taiga', 'mana', 'reo', 'usamirito'].flatMap(readItems);
  S.items = new Map(dataItems.map(it => [it.id, it]));
  const ASA_RE = /朝活|朝カツ|朝雑談|朝配信|朝枠|ニチアサ|아사카츠|니치아사|아침\s*방송|아침\s*잡담|아침\s*활동/i;
  const MW_RE = /おはよ|おはよう|오하요|朝|아침/i;
  for (const ch of ['taiga', 'mana', 'reo']) {
    const items = readItems(ch);
    let want = 0, got = 0;
    const miss = [];
    items.forEach(it => {
      if (it.isShort || it.isCustom) return;
      const raw = (it.title || '') + ' ' + (it.koTitle || '');
      const hm = /^(\d{1,2}):(\d{2})$/.exec(String(it.time || '').trim());
      const mins = hm ? Number(hm[1]) * 60 + Number(hm[2]) : null;
      const morning = mins != null && mins >= 350 && mins <= 539;   // 05:50~08:59
      if (!(ASA_RE.test(raw) || (morning && MW_RE.test(raw)))) return;
      const tags = getTags(it);
      if (!tags.includes('잡담')) return;   // 게임·노래 전용은 朝活 제외 대상
      want++;
      if (tags.includes('朝活')) got++;
      else miss.push(`${it.date} ${it.time} ${(it.title || '').slice(0, 40)}`);
    });
    ok(want > 0 && got === want, `${ch}: 아사카츠 제목 전수 朝活 (${got}/${want})`, miss.slice(0, 5).join(' | '));
    /* 12/27 — 시리즈 태그 아사카츠 는 朝活 과 중복 병기하지 않는다 */
    let dup = 0;
    items.forEach(it => {
      if (it.isShort || it.isCustom) return;
      const tags = getTags(it);
      if (tags.includes('아사카츠') || (tags.includes('朝活') && tags.includes('아사카츠'))) dup++;
    });
    ok(dup === 0, `${ch}: 아사카츠 중복 병기 0건`, String(dup));
  }
  /* 화면에서 보고된 실제 카드 — 마나 12/27 07:00 【朝活雑談】, 타이가 【朝活#５３】 */
  const manaAsaReal = dataItems.find(it => it.id === 'IMA8QE3Sz9g');
  ok(!!manaAsaReal && getTags(manaAsaReal).includes('朝活') && !getTags(manaAsaReal).includes('아사카츠'),
    '마나 IMA8QE3Sz9g 12/27 07:00 → 朝活 하나만', manaAsaReal ? JSON.stringify(getTags(manaAsaReal)) : 'item 없음');
  const taigaAsaReal = dataItems.find(it => it.id === 'nDqzkinUBXM');
  ok(!!taigaAsaReal && getTags(taigaAsaReal).includes('朝活') && !getTags(taigaAsaReal).includes('아사카츠'),
    '타이가 nDqzkinUBXM 12/25 07:10 → 朝活 하나만', taigaAsaReal ? JSON.stringify(getTags(taigaAsaReal)) : 'item 없음');
  /* 게임 전용 아침 시간대 방송은 실제 데이터에서도 朝活 이 안 붙는다 */
  const reoApex = dataItems.find(it => it.ch === 'reo' && it.date === '2026-09-24' && it.time === '05:04');
  ok(!!reoApex && !getTags(reoApex).includes('朝活'), '레오 05:04 APEX 합방 → 朝活 아님', reoApex ? JSON.stringify(getTags(reoApex)) : 'item 없음');
  const manaRing = dataItems.find(it => it.ch === 'mana' && it.date === '2024-10-07' && it.time === '06:01');
  ok(!!manaRing && !getTags(manaRing).includes('朝活'), '마나 リングフィット 06:01 → 朝活 아님', manaRing ? JSON.stringify(getTags(manaRing)) : 'item 없음');
  /* 제목에 아침 글자가 없는 정기 아침방송 (레오 【 雑談 】でたな月曜日 06:31) 도 정기 채널 규칙으로 朝活 */
  const reoMon = dataItems.find(it => it.id === 'pfttFJSeRk0');
  ok(!!reoMon && getTags(reoMon).includes('朝活'), '레오 【雑談】でたな月曜日 06:31 → 朝活(정기 채널)', reoMon ? JSON.stringify(getTags(reoMon)) : 'item 없음');
  /* utter 타-channel afternoon game stream still untouched */
  const kanaeNotLoaded = T('kanae_after', '【APEX】スクリム', 'kanae', '21:00');
  ok(kanaeNotLoaded.includes('게임') && !kanaeNotLoaded.includes('朝活'), '밤 APEX → 朝活 아님', JSON.stringify(kanaeNotLoaded));

  /* ── 朝活 시간대 하한 05:50 · 상한 08:59 (12/27 개정) — 제목에 朝活 없이 아침 인사만 있는 방송 ── */
  const greet = '【雑談】おはようございます';
  const t0430 = T('asa_0430', greet, 'kanae', '04:30');
  ok(t0430.includes('잡담') && !t0430.includes('朝活'), '04:30 아침 인사 → 朝活 아님', JSON.stringify(t0430));
  const t0559 = T('asa_0559', greet, 'kanae', '05:59');
  ok(t0559.includes('잡담') && t0559.includes('朝活'), '05:59 아침 인사 → 朝活', JSON.stringify(t0559));
  const t0600 = T('asa_0600', greet, 'kanae', '06:00');
  ok(t0600.includes('잡담') && t0600.includes('朝活'), '06:00 아침 인사 → 朝活', JSON.stringify(t0600));
  const t0830 = T('asa_0830', greet, 'kanae', '08:30');
  ok(t0830.includes('잡담') && t0830.includes('朝活'), '08:30 아침 인사 → 朝活', JSON.stringify(t0830));
  const t0957 = T('asa_0957', greet, 'mana', '09:57');
  ok(t0957.includes('잡담') && !t0957.includes('朝活'), '09:57 정기 채널 아침 인사 → 朝活 아님', JSON.stringify(t0957));
  const t1146 = T('asa_1146', greet, 'reo', '11:46');
  ok(t1146.includes('잡담') && !t1146.includes('朝活'), '11:46 정기 채널 아침 인사 → 朝活 아님', JSON.stringify(t1146));
  /* 제목에 朝活 이 직접 적힌 방송은 시간 무관 유지 */
  const t0945marked = T('asa_0945_kw', '【朝活】おはよう', 'kanae', '09:45');
  ok(t0945marked.includes('朝活'), '제목 【朝活】 09:45 → 시간 무관 朝活', JSON.stringify(t0945marked));
  const t0300marked = T('asa_0300_kw', '【朝活】深夜だけど朝活', 'mana', '03:00');
  ok(t0300marked.includes('朝活'), '제목 【朝活】 03:00 → 시간 무관 朝活', JSON.stringify(t0300marked));
  /* 후우라 카나토 ZFpRAyPD0TA 05:59 【朝活】早朝ガチピアノ — 실데이터 포함 */
  const kanatoAsa = readItems('kanato').find(it => it.id === 'ZFpRAyPD0TA');
  ok(!!kanatoAsa && kanatoAsa.time === '05:59' && getTags(kanatoAsa).includes('朝活'), '카나토 ZFpRAyPD0TA 05:59 → 朝活', kanatoAsa ? JSON.stringify(getTags(kanatoAsa)) : 'item 없음');
}

/* ── 게임·시리즈 태그 alias 통일 (12/27, v2.2.90) ── */
{
  /* 시리즈 태그는 2회 이상 나온 시리즈에만 붙으므로, 별칭 변형들을 이 블록 전용 항목으로 채운다. */
  const FIX = [
    ['al_mc1', '【MINECRAFT】建築するぞ【にじさんじ】'],
    ['al_mc2', '【マイクラ】サバイバル【にじさんじ】'],
    ['al_mc3', '【minecraft】まったり【にじさんじ】'],
    ['al_ap1', '【APEX】ランク行くぞ【にじさんじ】'],
    ['al_ap2', '【Apex Legends】4年ぶりのエーペックス【にじさんじ】'],
    ['al_ap3', '【apex】ソロランク【にじさんじ】'],
    ['al_ap4', '【エペ】カスタム【にじさんじ】'],
    ['al_lol1', '【LOL】チーム練習【にじさんじ】'],
    ['al_lol2', '【lol】ランク【にじさんじ】'],
    ['al_lol3', '【League of Legends】ランク【にじさんじ】'],
    ['al_sf1', '【スト6】対戦会【にじさんじ】'],
    ['al_sf2', '【スト６】ランク【にじさんじ】'],
    ['al_sf3', '【STREET FIGHTER 6】対戦会【にじさんじ】'],
    ['al_sf4', '【SF6】ランク【にじさんじ】'],
    ['al_sp1', '【スプラトゥーン3】ガチマッチ【にじさんじ】'],
    ['al_sp2', '【スプラ3】ナワバリ【にじさんじ】'],
    ['al_sp3', '【Splatoon 3】ランク【にじさんじ】'],
    ['al_ltk1', '【#LTK】2v2スクリム【にじさんじ】'],
    ['al_ltk2', '【👑LTK】優勝【にじさんじ】'],
    ['al_rust1', '【#VCRRUST】 Day3【にじさんじ】'],
    ['al_rust2', '【VCR Rust】Day4【にじさんじ】'],
    ['al_k4sen1', '【👑The k4sen】大会【にじさんじ】'],
    ['al_k4sen2', '【The k4sen】練習【にじさんじ】'],
  ];
  const { S } = await import('../src/core/store.js');
  const prevItems = S.items;
  S.items = new Map(FIX.map(([id, title]) => [id, { id, title, ch: 'kanae', time: '21:00', date: '2026-12-20' }]));
  const T = id => getTags(S.items.get(id));
  const SER = tags => tags.filter(t => !['노래', '잡담', '게임', '콜라보', '멘겐', '朝活'].includes(t));
  const has = (id, name) => SER(T(id)).includes(name);

  /* Apex Legends / APEX / apex / エペ → APEX */
  ok(has('al_ap1', 'APEX'), '【APEX】 → APEX', JSON.stringify(T('al_ap1')));
  ok(has('al_ap2', 'APEX') && !has('al_ap2', 'Apex Legends'), '【Apex Legends】 → APEX (장문 표기 없음)', JSON.stringify(T('al_ap2')));
  ok(has('al_ap3', 'APEX'), '【apex】 → APEX', JSON.stringify(T('al_ap3')));
  ok(has('al_ap4', 'APEX'), '【エペ】 → APEX', JSON.stringify(T('al_ap4')));

  /* Minecraft / MINECRAFT / minecraft / マイクラ → Minecraft */
  ok(has('al_mc1', 'Minecraft'), '【MINECRAFT】 → Minecraft', JSON.stringify(T('al_mc1')));
  ok(has('al_mc2', 'Minecraft'), '【マイクラ】 → Minecraft', JSON.stringify(T('al_mc2')));
  ok(has('al_mc3', 'Minecraft'), '【minecraft】 → Minecraft', JSON.stringify(T('al_mc3')));

  /* LOL / lol / League of Legends → LoL */
  ok(has('al_lol1', 'LoL'), '【LOL】 → LoL', JSON.stringify(T('al_lol1')));
  ok(has('al_lol2', 'LoL'), '【lol】 → LoL', JSON.stringify(T('al_lol2')));
  ok(has('al_lol3', 'LoL') && !has('al_lol3', 'League of Legends'), '【League of Legends】 → LoL', JSON.stringify(T('al_lol3')));

  /* スト6 / スト６ / STREET FIGHTER 6 / SF6 → 스토6 */
  ok(has('al_sf1', '스토6'), '【スト6】 → 스토6', JSON.stringify(T('al_sf1')));
  ok(has('al_sf2', '스토6'), '【スト６】 → 스토6', JSON.stringify(T('al_sf2')));
  ok(has('al_sf3', '스토6') && !has('al_sf3', 'STREET FIGHTER 6'), '【STREET FIGHTER 6】 → 스토6', JSON.stringify(T('al_sf3')));
  ok(has('al_sf4', '스토6'), '【SF6】 → 스토6', JSON.stringify(T('al_sf4')));

  /* スプラトゥーン3 / スプラ3 / Splatoon 3 → スプラ3 */
  ok(has('al_sp1', 'スプラ3'), '【スプラトゥーン3】 → スプラ3', JSON.stringify(T('al_sp1')));
  ok(has('al_sp2', 'スプラ3'), '【スプラ3】 → スプラ3', JSON.stringify(T('al_sp2')));
  ok(has('al_sp3', 'スプラ3') && !has('al_sp3', 'Splatoon 3'), '【Splatoon 3】 → スプラ3', JSON.stringify(T('al_sp3')));

  /* #LTK / 👑LTK → LTK, #VCRRUST / VCR Rust → VCR RUST, 👑The k4sen → The k4sen */
  ok(has('al_ltk1', 'LTK'), '【#LTK】 → LTK', JSON.stringify(T('al_ltk1')));
  ok(has('al_ltk2', 'LTK'), '【👑LTK】 → LTK', JSON.stringify(T('al_ltk2')));
  ok(has('al_rust1', 'VCR RUST'), '【#VCRRUST】 → VCR RUST', JSON.stringify(T('al_rust1')));
  ok(has('al_rust2', 'VCR RUST'), '【VCR Rust】 → VCR RUST', JSON.stringify(T('al_rust2')));
  ok(has('al_k4sen1', 'The k4sen'), '【👑The k4sen】 → The k4sen', JSON.stringify(T('al_k4sen1')));
  ok(extractSeriesKey(S.items.get('al_sf1')) === '스토6', 'extractSeriesKey スト6 → 스토6');
  ok(extractSeriesKey(S.items.get('al_k4sen1')) === 'The k4sen', 'extractSeriesKey 👑The k4sen → The k4sen');
  S.items = prevItems;
}

/* ── 클립(切り抜き) 태그 (12/27, v2.2.91) ── */
{
  const T = (id, title, time, extra) => getTags(Object.assign({ id, title, ch: 'kanae', time: time || '21:00', date: '2026-12-20' }, extra || {}));
  const clip1 = T('clip_1', '【にじさんじ/叶/切り抜き】面白いシーン');
  ok(clip1.includes('클립'), '제목 /切り抜き → 클립 태그', JSON.stringify(clip1));
  const clip2 = T('clip_2', '【ChroNoiR公式切り抜き】爆笑シーン');
  ok(clip2.includes('클립'), '公式切り抜き → 클립 태그', JSON.stringify(clip2));
  const clip3 = T('clip_3', '【甲斐田晴切抜き】まとめ');
  ok(clip3.includes('클립'), '切抜き → 클립 태그', JSON.stringify(clip3));
  const normal = T('clip_4', '【雑談】普通の配信');
  ok(!normal.includes('클립'), '일반 방송 → 클립 아님', JSON.stringify(normal));
  const perf = T('clip_5', '【演奏切り抜き】弾き語り Full', '21:00', { duration: '3:20' });
  ok(!perf.includes('클립'), '演奏切り抜き 65초 초과 → 클립 아님', JSON.stringify(perf));
  const shortClip = T('clip_6', '【切り抜き】40초 클립', '21:00', { duration: '0:40' });
  ok(shortClip.includes('클립'), '40초 切り抜き → 클립 태그', JSON.stringify(shortClip));
}

/* ── RhyZyGy 정기연주회 — 본편/애프터토크 표기와 시리즈 묶임 (12/27, v2.2.96) ── */
{
  const RH = JSON.parse(fs.readFileSync(new URL('../data/channels/rhyzygy.json', import.meta.url), 'utf8'));
  const GUEST = JSON.parse(fs.readFileSync(new URL('../data/guests/taiga.json', import.meta.url), 'utf8'));
  const rhOf = id => (RH.items || []).find(it => it.id === id);
  const MAIN = ['bdXdDxOejBI', 'rzWO1khYWks', 'r2ILyoOmbqs', 'SAgFKJ7HhX0'];
  const AFTER = ['Ec5xeSjpJ6E', '9Nd57JzWcBM', 'Ot-iPZQesV8', 'nISVE-pJzHs'];
  MAIN.forEach(id => ok(String((rhOf(id) || {}).koTitle || '').startsWith('[연주회] '), `rhyzygy ${id} koTitle [연주회]`, JSON.stringify(rhOf(id) && rhOf(id).koTitle)));
  AFTER.forEach(id => ok(String((rhOf(id) || {}).koTitle || '').startsWith('[애프터토크] '), `rhyzygy ${id} koTitle [애프터토크]`, JSON.stringify(rhOf(id) && rhOf(id).koTitle)));
  [...MAIN, ...AFTER].forEach(id => {
    const it = rhOf(id), g = (GUEST.items || []).find(x => x.id === id);
    if (g) ok(g.koTitle === it.koTitle, `taiga 게스트 사본 ${id} koTitle 일치`);
  });
  ok(extractSeriesKey(rhOf('Ec5xeSjpJ6E')) === 'CONCERT', 'rhyzygy 【アフタートーク】 → CONCERT 시리즈', extractSeriesKey(rhOf('Ec5xeSjpJ6E')));
  ok(extractSeriesKey(rhOf('bdXdDxOejBI')) === 'CONCERT', 'rhyzygy 【CONCERT】 → CONCERT 시리즈');
  ok(extractSeriesKey(rhOf('nISVE-pJzHs')) === 'CONCERT', 'rhyzygy 12/18 애프터토크 → CONCERT 시리즈');
  ok(extractSeriesKey({ ch: 'collab', title: '【アフタートーク】3D舞台「カタシロReflect」' }) === 'アフタートーク', '다른 채널 【アフタートーク】 는 별도 시리즈 유지');
  const SUM = JSON.parse(fs.readFileSync(new URL('../data/summaries/nISVE-pJzHs.json', import.meta.url), 'utf8'));
  ok(String(SUM.koTitle || '').startsWith('[애프터토크] '), 'nISVE 공용 요약 koTitle [애프터토크]', SUM.koTitle);
}

/* ── v2.3.0: UUMO 멤버십(mengen:true) — 멘겐 태그·시리즈, 채널 한정 시리즈 우선 ── */
{
  const KA = JSON.parse(fs.readFileSync(new URL('../data/channels/kanae.json', import.meta.url), 'utf8'));
  const kOf = id => (KA.items || []).find(it => it.id === id);
  ['nC-3dBQ7Fqk', 'eyM7NK9Ay4k', 'Sz3YPxiUuec'].forEach(id => {
    const it = kOf(id);
    ok(it && it.mengen === true, `kanae 2026 ${id} mengen:true`, JSON.stringify(it && it.mengen));
    ok(it && getTags(it).includes('멘겐'), `kanae 2026 ${id} → 멘겐 태그`, JSON.stringify(it && getTags(it)));
  });
  ok(getTags({ id: 'ex_mengen1', ch: 'kanae', title: '「叶 2nd LIVE 孤独 -solitude-」ライバーカメラ同時視聴会', mengen: true }).includes('멘겐'),
    'mengen:true → 제목 키워드 없어도 멘겐 태그');
  ok(!getTags({ id: 'ex_mengen2', ch: 'kanae', title: '「叶 2nd LIVE 孤独 -solitude-」ライバーカメラ同時視聴会' }).includes('멘겐'),
    'mengen 없으면 같은 제목은 멘겐 아님');
  ok(extractSeriesKey({ ch: 'rhyzygy', mengen: true, title: '【CONCERT】消えるクリスマス楽曲 RhyZyGy 定期演奏会 【神永タイガ｜山田龍一郎（にじさんじ）】' }) === 'CONCERT',
    '멤버십 【CONCERT】 → 채널 한정 시리즈 CONCERT');
  ok(extractSeriesKey({ ch: 'rhyzygy', mengen: true, title: '【アフタートーク】RhyZyGy 定期演奏会 【神永タイガ｜山田龍一郎（にじさんじ）】' }) === 'CONCERT',
    '멤버십 【アフタートーク】 → 채널 한정 시리즈 CONCERT');
  ok(extractSeriesKey({ ch: 'rhyzygy', mengen: true, title: '[メン限]神永タイガのお誕生日プレゼントを当てよう大会' }) === '멘겐',
    '멤버십 일반 방송은 멘겐 시리즈');
  ok(extractSeriesKey({ ch: 'kanae', mengen: true, title: '「叶 2nd LIVE 孤独 -solitude-」ライバーカメラ同時視聴会【にじさんじ/叶】' }) === '멘겐',
    '다른 채널 멤버십은 멘겐 시리즈');
  ok(extractSeriesKey({ ch: 'taiga', mengen: true, title: '【メン限】作業するだけの配信　 【神永タイガ / にじさんじ】' }) === '멘겐',
    '【メン限】 브래킷은 시리즈명이 아니라 멘겐');
}

/* ── v2.3.1: 잡담에서 분리한 독립 태그 · 게임 시리즈 별칭 · 태그 칩 모아보기 ── */
{
  const rules = JSON.parse(fs.readFileSync(new URL('../data/tag-rules.json', import.meta.url), 'utf8'));
  ['記念', '記念配信', '周年', '万人', '誕生日', '生誕祭', 'バースデー', '新衣装', 'お披露目', '3d',
   '同時視聴', 'リアクション', 'ラジオ', 'レディオ', 'radio', 'asmr', '凸待ち', '告知', 'お知らせ', 'おしらせ']
    .forEach(k => ok(!rules.catKw.talk.includes(k), `talk 키워드에서 빠짐: ${k}`));
  ok(rules.subKw && ['기념', '동시시청', '라디오', 'ASMR', '凸待ち', '逆凸', '歌枠', '弾き語り', '歌ってみた', '大会', 'オフコラボ']
    .every(k => Array.isArray(rules.subKw[k]) && rules.subKw[k].length > 0), 'subKw 11종 정의(독립 태그 6 + 노래 세부 3 + 大会·オフコラボ)');
  ok(rules.catKw.game.filter(k => k === 'スプラ').length === 1, 'catKw.game スプラ 중복 제거');
  ok(rules.catKw.collab.includes('逆凸'), 'collab 키워드에 逆凸');
  ['ラジオ', '逆凸'].forEach(k => ok(rules.seriesJunk.includes(k), `seriesJunk 에 ${k} (독립 태그와 겹침 방지)`));

  const T = (id, title, extra) => getTags(Object.assign({ id, title, date: '2026-12-20', ch: 'kanae', time: '21:00' }, extra || {}));
  const has = (tags, k) => tags.includes(k);

  /* 기념 — 잡담에서 빠지고 독립 태그. 잡담은 雑談 같은 잡담 키워드가 함께 있을 때만. */
  const k1 = T('s31_k1', '【歌枠】3周年記念歌枠！！');
  ok(has(k1, '노래') && has(k1, '기념') && !has(k1, '잡담'), '3周年記念歌枠 → 노래+기념(잡담 없음)', JSON.stringify(k1));
  const k2 = T('s31_k2', '【#甲斐田晴新衣装】新しい服を見てもらおうか！');
  ok(has(k2, '기념') && !has(k2, '잡담') && !has(k2, '게임'), '新衣装 → 기념만(잡담·게임 없음)', JSON.stringify(k2));
  const k3 = T('s31_k3', '【3D】新衣装お披露目');
  ok(has(k3, '기념') && !has(k3, '잡담'), '3Dお披露目 → 기념', JSON.stringify(k3));
  const k4 = T('s31_k4', '【雑談】3周年記念雑談');
  ok(has(k4, '잡담') && has(k4, '기념'), '雑談+3周年記念 → 잡담+기념 함께', JSON.stringify(k4));
  const k5 = T('s31_k5', '【誕生日】生誕祭やるぞ');
  ok(has(k5, '기념') && !has(k5, '잡담'), '誕生日·生誕祭 → 기념', JSON.stringify(k5));
  const k6 = T('s31_k6', '【祝100万人】記念配信');
  ok(has(k6, '기념') && !has(k6, '잡담'), '万人記念 → 기념', JSON.stringify(k6));

  /* 동시시청 */
  const d1 = T('s31_d1', '【同時視聴】2026日本シリーズ第2戦');
  ok(has(d1, '동시시청') && !has(d1, '잡담') && !has(d1, '게임'), '同時視聴 → 동시시청만', JSON.stringify(d1));
  const d2 = T('s31_d2', '【同時視聴＆リアクション】映画を見るぞ');
  ok(JSON.stringify(d2) === JSON.stringify(['동시시청']), '同時視聴＆リアクション → 동시시청 하나', JSON.stringify(d2));
  const d3 = T('s31_d3', '【雑談】同時視聴します');
  ok(has(d3, '잡담') && has(d3, '동시시청'), '雑談+同時視聴 → 잡담+동시시청', JSON.stringify(d3));

  /* 라디오 */
  const r1 = T('s31_r1', '深夜ラジオ回');
  ok(has(r1, '라디오') && !has(r1, '잡담') && !has(r1, '게임'), 'ラジオ → 라디오만', JSON.stringify(r1));

  /* ASMR */
  const a1 = T('s31_a1', '【ASMR】耳かき囁き');
  ok(has(a1, 'ASMR') && !has(a1, '잡담'), 'ASMR → ASMR만', JSON.stringify(a1));
  const a2 = T('s31_a2', 'バイノーラル雑談');
  ok(has(a2, '잡담') && has(a2, 'ASMR'), 'バイノーラル雑談 → 잡담+ASMR', JSON.stringify(a2));

  /* 노래 세부 태그 — 歌枠·弾き語り·歌ってみた (# 붙여 표시) */
  const sg1 = T('s31_song1', '【歌枠】みんなで歌う');
  ok(has(sg1, '노래') && has(sg1, '歌枠'), '歌枠 → 노래+歌枠', JSON.stringify(sg1));
  ok(has(T('s31_song2', '【歌配信】のんびり歌う'), '歌枠'), '歌配信 → 歌枠');
  ok(has(T('s31_song3', 'カラオケ行きたい'), '歌枠'), 'カラオケ → 歌枠');
  ok(has(T('s31_song4', 'ギター弾き語り'), '弾き語り'), '弾き語り → 弾き語り');
  const sg5 = T('s31_song5', '【歌ってみた】新曲');
  ok(has(sg5, '노래') && has(sg5, '歌ってみた'), '歌ってみた → 노래+歌ってみた', JSON.stringify(sg5));
  ok(has(T('s31_song6', 'Official MV / 新曲'), '歌ってみた'), 'official mv → 歌ってみた');
  ok(has(T('s31_song7', 'Music Video full'), '歌ってみた'), 'music video → 歌ってみた');

  /* 大会 · オフコラボ */
  ok(has(T('s31_cup1', '【大会】にじさんじ杯 本番'), '大会'), '大会 → 大会 태그');
  ok(has(T('s31_cup2', 'カスタムマッチやるぞ'), '大会'), 'カスタム → 大会 태그');
  ok(has(T('s31_cup3', 'スクリム初日'), '大会'), 'スクリム → 大会 태그');
  const offc = T('s31_offc', '【オフコラボ】初顔合わせ');
  ok(has(offc, '콜라보') && has(offc, 'オフコラボ'), 'オフコラボ → 콜라보+オフコラボ', JSON.stringify(offc));

  /* 凸待ち · 逆凸 — 콜라보와 함께 (표시는 일본어, 검색은 한글 동의어) */
  const t1 = T('s31_t1', '【凸待ち】雑談やる');
  ok(has(t1, '콜라보') && has(t1, '凸待ち') && has(t1, '잡담'), '凸待ち+雑談 → 잡담+콜라보+凸待ち', JSON.stringify(t1));
  const t2 = T('s31_t2', '【凸待ち】だれか来てください');
  ok(has(t2, '콜라보') && has(t2, '凸待ち') && !has(t2, '잡담'), '凸待ち만 → 콜라보+凸待ち', JSON.stringify(t2));
  const g1 = T('s31_g1', '【逆凸】だれかに凸する');
  ok(has(g1, '콜라보') && has(g1, '逆凸') && !has(g1, '잡담'), '逆凸 → 콜라보+逆凸', JSON.stringify(g1));
  const g2 = T('s31_g2', '【#不破湊100万人記念】ガチアポ無し逆凸配信');
  ok(has(g2, '콜라보') && has(g2, '기념') && has(g2, '逆凸') && !has(g2, '잡담'), '100万人記念+逆凸 → 콜라보+기념+逆凸', JSON.stringify(g2));

  /* 告知는 talk 트리거에서 빠짐 — 게임 합방에 잡담이 안 붙는다 */
  const s1 = T('s31_s1', '【告知あり】【APEX】スクリム');
  ok(has(s1, '게임') && !has(s1, '잡담'), '告知あり 게임 → 게임만(잡담 없음)', JSON.stringify(s1));
  const s2 = T('s31_s2', '【お知らせ】新情報まとめ');
  ok(!has(s2, '잡담'), 'お知らせ만 → 잡담 아님', JSON.stringify(s2));

  /* 스파차·スパチャ読み 는 별도 칩 없이 잡담 유지 */
  const sp = T('s31_sp', '【スパチャ読み】ありがとうを読みます');
  ok(has(sp, '잡담') && !has(sp, '게임'), 'スパチャ読み → 잡담 유지', JSON.stringify(sp));

  /* 태그 칩은 누를 수 있는 버튼(data-tag-pick) — 편집 토글(data-tag-base)과 다른 속성 */
  const chipHtml = tagBadgesHtml(['잡담', '기념']);
  ok(chipHtml.includes('data-tag-pick="잡담"') && chipHtml.includes('data-tag-pick="기념"'), '태그 칩에 data-tag-pick');
  ok(!chipHtml.includes('data-tag-base'), '태그 칩에 data-tag-base 없음');
  ok(chipHtml.startsWith('<button type="button"'), '태그 칩은 button');
  /* `#` 접두사 — 카테고리 칩은 그대로, 태그·시리즈 칩만 #을 붙여 보여 준다(키에는 # 없음) */
  ok(chipHtml.includes('>잡담<') && !chipHtml.includes('>#잡담<'), '카테고리 칩(잡담)에는 # 없음');
  ok(chipHtml.includes('>#기념<'), '태그 칩(기념)에는 # 붙여 표시');
  ok(!/data-tag-pick="#/.test(chipHtml), 'data-tag-pick 키에는 # 없음');
  const chipMore = tagBadgesHtml(['노래', '클립', '朝活', 'VCR STORY']);
  ok(chipMore.includes('>노래<') && chipMore.includes('>클립<') && !chipMore.includes('>#노래<') && !chipMore.includes('>#클립<'), '카테고리(노래·클립)에는 # 없음', chipMore);
  ok(chipMore.includes('>#朝活<') && chipMore.includes('>#VCR STORY<'), '그·시리즈(朝活·VCR STORY)에 # 붙임', chipMore);
  ok(chipMore.includes('data-tag-pick="VCR STORY"'), '시리즈 칩 data-tag-pick 키에 # 없음', chipMore);
  /* 피드 카드 표시 칩 — 노래·잡담·게임 숨김, 멘겐·콜라보 배지(무 #), #태그·시리즈, 최대 4개 */
  const cardHtml = cardTagBadgesHtml(['노래', '잡담', '게임', '콜라보', '멘겐', '기념', 'VCR STORY']);
  ok(!cardHtml.includes('data-tag-pick="노래"') && !cardHtml.includes('data-tag-pick="잡담"') && !cardHtml.includes('data-tag-pick="게임"'),
    '피드 카드에서 노래·잡담·게임 칩 숨김', cardHtml);
  ok(cardHtml.includes('data-tag-pick="콜라보"') && cardHtml.includes('>콜라보<') && cardHtml.includes('data-tag-pick="멘겐"') && cardHtml.includes('>멘겐<'),
    '피드 카드 멘겐·콜라보 배지(무 #)', cardHtml);
  ok(cardHtml.includes('>#기념<') && cardHtml.includes('>#VCR STORY<'), '피드 카드 #태그·시리즈 표시', cardHtml);
  const manyHtml = cardTagBadgesHtml(['기념', '朝活', '라디오', 'ASMR', '凸待ち', '逆凸']);
  ok((manyHtml.match(/data-tag-pick=/g) || []).length === 4, '피드 카드 칩 최대 4개', manyHtml);

  /* 시리즈 별칭 — 게임 표기 통일 (실데이터에서 갈라진 표기들을 하나로) */
  const { S } = await import('../src/core/store.js');
  const prevItems = S.items;
  const FIX = [
    ['ga_ow1', '【Overwatch 2】スクリム'], ['ga_ow2', '【OW】練習'], ['ga_ow3', '【オーバーウォッチ】カスタム'],
    ['ga_vg1', '【VCR GTA】Day1'], ['ga_vg2', '【VCRGTA】Day2'], ['ga_vg3', '【#VCRGTA】Day3'],
    ['ga_mh1', '【モンハン】狩り'], ['ga_mh2', '【モンスターハンター】狩り2'], ['ga_mh3', '【몬헌】사냥'],
    ['ga_va1', '【VALORANT】ランク'], ['ga_va2', '【ヴァロ】ランク2'], ['ga_va3', '【발로란트】랭크'],
  ];
  S.items = new Map(FIX.map(([id, title]) => [id, { id, title, ch: 'kanae', time: '21:00', date: '2026-12-20' }]));
  const SER = tags => tags.filter(t => !['노래', '잡담', '게임', '콜라보', '멘겐', '朝活', '클립'].includes(t));
  const ser = id => SER(getTags(S.items.get(id)));
  ok(ser('ga_ow1').includes('OW2') && ser('ga_ow2').includes('OW2') && ser('ga_ow3').includes('OW2') && !ser('ga_ow1').includes('Overwatch 2'),
    'Overwatch 2·OW·オーバーウォッチ → OW2', JSON.stringify([ser('ga_ow1'), ser('ga_ow2'), ser('ga_ow3')]));
  ok(ser('ga_vg1').includes('VCR GTA') && ser('ga_vg2').includes('VCR GTA') && ser('ga_vg3').includes('VCR GTA'),
    'VCR GTA·VCRGTA·#VCRGTA → VCR GTA', JSON.stringify([ser('ga_vg1'), ser('ga_vg2'), ser('ga_vg3')]));
  ok(ser('ga_mh1').includes('モンハン') && ser('ga_mh2').includes('モンハン') && ser('ga_mh3').includes('モンハン'),
    'モンハン·モンスターハンター·몬헌 → モンハン', JSON.stringify([ser('ga_mh1'), ser('ga_mh2'), ser('ga_mh3')]));
  ok(ser('ga_va1').includes('VALORANT') && ser('ga_va2').includes('VALORANT') && ser('ga_va3').includes('VALORANT'),
    'VALORANT·ヴァロ·발로란트 → VALORANT', JSON.stringify([ser('ga_va1'), ser('ga_va2'), ser('ga_va3')]));
  S.items = prevItems;

  /* 실데이터 전수 — 逆凸 20건 전부 콜라보+逆凸 · スパチャ 는 잡담 · 독립 태그 건수 */
  const readItems = (ch) => JSON.parse(fs.readFileSync(new URL(`../data/channels/${ch}.json`, import.meta.url), 'utf8')).items || [];
  const allMap = new Map();
  for (const f of fs.readdirSync(new URL('../data/channels', import.meta.url))) {
    if (!f.endsWith('.json')) continue;
    (JSON.parse(fs.readFileSync(new URL(`../data/channels/${f}`, import.meta.url), 'utf8')).items || []).forEach(it => { if (!allMap.has(it.id)) allMap.set(it.id, it); });
  }
  for (const f of fs.readdirSync(new URL('../data/guests', import.meta.url))) {
    if (!f.endsWith('.json')) continue;
    (JSON.parse(fs.readFileSync(new URL(`../data/guests/${f}`, import.meta.url), 'utf8')).items || []).forEach(it => { if (!allMap.has(it.id)) allMap.set(it.id, it); });
  }
  S.items = allMap;
  const allItems = Array.from(allMap.values()).filter(it => !it.isCustom && !it.isShort);
  const rawOf = it => ((it.title || '') + ' ' + (it.koTitle || ''));
  const gyaku = Array.from(allMap.values()).filter(it => rawOf(it).includes('逆凸'));
  ok(gyaku.length >= 20, '逆凸 실데이터 20건 이상', String(gyaku.length));
  ok(gyaku.every(it => getTags(it).includes('콜라보') && getTags(it).includes('逆凸')), '逆凸 전수 콜라보+逆凸',
    gyaku.filter(it => !(getTags(it).includes('콜라보') && getTags(it).includes('逆凸'))).slice(0, 3).map(it => it.id).join(','));
  const totsu = allItems.filter(it => rawOf(it).includes('凸待ち'));
  ok(totsu.length > 5 && totsu.every(it => getTags(it).includes('凸待ち')), '凸待ち 전수 凸待ち 태그', String(totsu.length));
  const supacha = allItems.filter(it => rawOf(it).includes('スパチャ'));
  ok(supacha.length > 30 && supacha.every(it => getTags(it).includes('잡담')), 'スパチャ 전수 잡담 유지', String(supacha.length));
  const cntOf = { 기념: 0, 동시시청: 0, 라디오: 0, ASMR: 0, '凸待ち': 0, '逆凸': 0, '歌枠': 0, '弾き語り': 0, '歌ってみた': 0, 잡담: 0, 게임: 0 };
  allItems.forEach(it => { const tags = getTags(it); Object.keys(cntOf).forEach(k => { if (tags.includes(k)) cntOf[k]++; }); });
  ok(cntOf.기념 >= 700, '기념 실데이터 건수', String(cntOf.기념));
  ok(cntOf.동시시청 >= 110, '동시시청 실데이터 건수', String(cntOf.동시시청));
  ok(cntOf.라디오 >= 80, '라디오 실데이터 건수', String(cntOf.라디오));
  ok(cntOf.ASMR >= 20, 'ASMR 실데이터 건수', String(cntOf.ASMR));
  ok(cntOf['凸待ち'] >= 12, '凸待ち 실데이터 건수', String(cntOf['凸待ち']));
  ok(cntOf['逆凸'] >= 12, '逆凸 실데이터 건수', String(cntOf['逆凸']));
  ok(cntOf['歌枠'] >= 150, '歌枠 실데이터 건수', String(cntOf['歌枠']));
  ok(cntOf['弾き語り'] >= 170, '弾き語り 실데이터 건수', String(cntOf['弾き語り']));
  ok(cntOf['歌ってみた'] >= 300, '歌ってみた 실데이터 건수', String(cntOf['歌ってみた']));
  /* 告知あり 게임 합방 대표 — xGPef2-kBSA 에 잡담 없음(콜라보만) */
  const paddleReal2 = allMap.get('xGPef2-kBSA');
  ok(!!paddleReal2 && getTags(paddleReal2).includes('콜라보') && !getTags(paddleReal2).includes('잡담'),
    '실데이터 xGPef2-kBSA → 콜라보만(잡담 없음)', paddleReal2 ? JSON.stringify(getTags(paddleReal2)) : 'item 없음');

  /* ── 브래킷 슬래시 회차 꼬리 제거 · VCR 시리즈 표기 통일 ── */
  const E = (id, title) => extractSeriesKey({ id, ch: 'isumi', title, date: '2026-12-20' });
  [' VCR STORY / 5日目 ', ' VCR STORY / ８日目 ', ' VCR STORY / ４日目 ', ' VCR STORY / ３日目 ', ' VCR STORY / 日目 ', ' VCR STORY / 二日目 '].forEach((k, i) => {
    const got = E('s31_vcrd_' + i, `【${k}】なんか`);
    ok(got === 'VCR STORY', `브래킷 슬래시 일차 꼬리 제거 → VCR STORY: ${k}`, got);
  });
  ok(E('s31_vcr_day', '【VCR STORY / Day 5】') === 'VCR STORY', '슬래시 Day 5 꼬리 제거 → VCR STORY', E('s31_vcr_day', '【VCR STORY / Day 5】'));
  ok(E('s31_vcr_03', '【VCRGTA3/#03】強盗犯') === 'VCR GTA3', 'VCRGTA3/#03 → VCR GTA3', E('s31_vcr_03', '【VCRGTA3/#03】強盗犯'));
  ok(E('s31_vcr_2', '【VCR GTA2 / #05】') === 'VCR GTA2', 'VCR GTA2 / #05 → VCR GTA2', E('s31_vcr_2', '【VCR GTA2 / #05】'));
  ok(E('s31_vcr_ep', '【エンドコンテンツ/後編】葛葉と') === 'エンドコンテンツ', 'エンドコンテンツ/後編 → エンドコンテンツ', E('s31_vcr_ep', '【エンドコンテンツ/後編】葛葉と'));
  ok(E('s31_vcr_prev', '【エンドコンテンツ/前編】') === 'エンドコンテンツ', '前編 꼬리 제거', E('s31_vcr_prev', '【エンドコンテンツ/前編】'));
  ok(E('s31_vcr_last', '【エンドコンテンツ/最終回】') === 'エンドコンテンツ', '最終回 꼬리 제거', E('s31_vcr_last', '【エンドコンテンツ/最終回】'));
  ok(E('s31_vcr_re', '【なにか/第3回】') === 'なにか', '第3回 꼬리 제거', E('s31_vcr_re', '【なにか/第3回】'));
  ok(E('s31_vcr_wa', '【なにか/3話】') === 'なにか', '3話 꼬리 제거', E('s31_vcr_wa', '【なにか/3話】'));
  ok(E('s31_vcr_str', '【#ストグラ GTA5/167日目】合コン') === 'ストグラ GTA5', '#ストグラ GTA5/167日目 → ストグラ GTA5', E('s31_vcr_str', '【#ストグラ GTA5/167日目】合コン'));
  ok(E('s31_vstory1', '【#VCRSTORY】メカニックごっこ') === 'VCR STORY', '#VCRSTORY → VCR STORY', E('s31_vstory1', '【#VCRSTORY】メカニックごっこ'));
  ok(E('s31_vstory2', '【VCRSTORY】#12 脚本家') === 'VCR STORY', 'VCRSTORY → VCR STORY', E('s31_vstory2', '【VCRSTORY】#12 脚本家'));
  ok(E('s31_vrust1', '【VCRRUST】Day3') === 'VCR RUST', 'VCRRUST → VCR RUST', E('s31_vrust1', '【VCRRUST】Day3'));
  ok(E('s31_vrust2', '【VCR Rust】Day4') === 'VCR RUST', 'VCR Rust → VCR RUST', E('s31_vrust2', '【VCR Rust】Day4'));
  ok(E('s31_vrust3', '【VCR RUST3】Day1') === 'VCR RUST3', 'VCR RUST3 는 별도 유지(합치지 않음)', E('s31_vrust3', '【VCR RUST3】Day1'));
  ok(E('s31_vgta1', '【#VCRGTA】Day1') === 'VCR GTA', '#VCRGTA → VCR GTA', E('s31_vgta1', '【#VCRGTA】Day1'));
  ok(E('s31_vgta2', '【#VCRGTA2】Day1') === 'VCR GTA2', '#VCRGTA2 → VCR GTA2', E('s31_vgta2', '【#VCRGTA2】Day1'));
  ok(E('s31_vgta3', '【#VCRGTA3】Day1') === 'VCR GTA3', '#VCRGTA3 → VCR GTA3', E('s31_vgta3', '【#VCRGTA3】Day1'));
  /* 동물의 숲 표기 통일 → あつ森 */
  ['【あつまれ どうぶつの森】島づくり', '【あつまれどうぶつの森】島づくり', '【どうぶつの森】島づくり', '【動物の森】島づくり',
   '【コラボ/どうぶつの森】島づくり', '【あつ森 / 雑談】島づくり', '【あつ森】島づくり'].forEach((t, i) => {
    ok(E('s31_atsu' + i, t) === 'あつ森', `동물의 숲 표기 → あつ森: ${t}`, E('s31_atsu' + i, t));
  });
  const atsuItems = Array.from(allMap.values()).filter(it => !it.isCustom && !it.isShort && extractSeriesKey(it) === 'あつ森');
  ok(atsuItems.length >= 70, '実データ あつ森 시리즈 건수', String(atsuItems.length));
  ok(atsuItems.some(it => getTags(it).includes('あつ森')), '実データ あつ森 시리즈 태그', JSON.stringify(atsuItems.slice(0, 2).map(it => [it.id, getTags(it)])));
  /* 최종 줄임말·표기 통일 */
  const SHORT = [
    ['【Apex Legends】', 'APEX'], ['【League of Legends】', 'LoL'], ['【Overwatch 2】', 'OW2'], ['【OW】', 'OW2'],
    ['【スプラトゥーン3】', 'スプラ3'], ['【Splatoon 3】', 'スプラ3'],
    ['【トモダチコレクション わくわく生活】', 'トモコレ'], ['【トモダチコレクションわくわく生活】', 'トモコレ'],
    ['【崩壊：スターレイル】', 'スタレ'], ['【崩壊スターレイル】', 'スタレ'],
    ['【モンスターハンターワイルズ】', 'モンハンワイルズ'], ['【Monster Hunter Wilds】', 'モンハンワイルズ'],
    ['【マリオカート8DX】', 'マリカ8DX'], ['【マリオカート 8DX】', 'マリカ8DX'], ['【マリカ8DX】', 'マリカ8DX'],
    ['【マリオカートワールド】', 'マリカW'], ['【マリオカート ワールド】', 'マリカW'],
    ['【スーパーマリオパーティ ジャンボリー】', 'ジャンボリー'], ['【スーパーマリオパーティジャンボリー】', 'ジャンボリー'], ['【スーパー マリオパーティ ジャンボリー】', 'ジャンボリー'],
    ['【ゼルダの伝説 時のオカリナ】', '時オカ'], ['【ゼルダの伝説 時のオカリナ | #6】', '時オカ'],
    ['【Escape from Tarkov】', 'タルコフ'],
    ['【Detroit: Become Human】', 'Detroit'], ['【Detroit Become Human】', 'Detroit'], ['【Detroit | Become Human】', 'Detroit'],
    ['【R.E.P.O】', 'R.E.P.O.'], ['【REPO】', 'R.E.P.O.'], ['【R.E.P.O.】', 'R.E.P.O.'],
    ['【ぽこ あ ポケモン】', 'ぽこあポケモン'], ['【ぽこあポケモン】', 'ぽこあポケモン'],
    ['【#マリカにじさんじ杯】', 'マリカにじさんじ杯'], ['【 #マリカにじさんじ杯 】', 'マリカにじさんじ杯'],
    ['【#にじさんじスマブラ杯】', 'にじさんじスマブラ杯'],
    ['【桃鉄】', '桃太郎電鉄'], ['【桃太郎電鉄2】', '桃鉄2'], ['【桃鉄2】', '桃鉄2'],
    ['【雀魂-じゃんたま-】', '雀魂'],
    ['【ark】', 'ARK'], ['【ARK】', 'ARK'],
    ['【#にじGTA DAY1】', 'にじGTA'], ['【#にじGTA DAY9】', 'にじGTA'], ['【にじGTA】', 'にじGTA'],
  ];
  SHORT.forEach(([t, want], i) => {
    const got = E('s31_short' + i, t);
    ok(got === want, `줄임말·표기 통일: ${t} → ${want}`, got);
  });
  /* 자동 정규화 — 대소문자·띄어쓰기·콜론만 다른 시리즈는 대표 표기 하나로 (실데이터, 태그 결과로 확인) */
  const seriesTagsOf = re => new Set(Array.from(allMap.values()).filter(it => !it.isCustom && !it.isShort)
    .flatMap(it => getTags(it)).filter(t => re.test(t)));
  const deadTags = seriesTagsOf(/^deadlock$/i);
  ok(deadTags.size === 1 && deadTags.has('Deadlock'), 'Deadlock/DEADLOCK 대소문자 자동 통일 → Deadlock', JSON.stringify([...deadTags]));
  const poeTags = seriesTagsOf(/^poe2$/i);
  ok(poeTags.size === 1, 'PoE2/POE2 대소문자·띄어쓰기 자동 통일', JSON.stringify([...poeTags]));
  const lolAutoTags = seriesTagsOf(/^kzhcupinlol$/i);
  ok(lolAutoTags.size === 1, 'KZHCUPinLoL/KZHCUPinLOL 대소문자 자동 통일', JSON.stringify([...lolAutoTags]));
  const owTags = seriesTagsOf(/^ow2$/i);
  ok(owTags.size === 1 && owTags.has('OW2'), '실데이터 Overwatch 2·OW → OW2', JSON.stringify([...owTags]));
  const splTags = seriesTagsOf(/^スプラ3$/);
  ok(splTags.size === 1, '실데이터 スプラ3 통일', JSON.stringify([...splTags]));
  /* 실데이터 8건 + 트위캐스 2건 — 슬래시 꼬리 시리즈 태그가 깔끔한 이름으로 */
  const VCR_REAL = [
    ['gZfPHhhxZ1E', 'VCR STORY'], ['IbEbHAD01YQ', 'VCR STORY'], ['TgNGrzllIGs', 'VCR STORY'], ['h_UuCeVjdEY', 'VCR STORY'], ['XbOLJIqlfdg', 'VCR STORY'],
    ['eTgSa0VNc0s', 'ストグラ GTA5'], ['854deYXcIu0', 'VCR GTA3'], ['xqqg7SKL0SM', 'エンドコンテンツ']
  ];
  VCR_REAL.forEach(([id, want]) => {
    const it = allMap.get(id);
    ok(!!it && extractSeriesKey(it) === want, `실데이터 ${id} 시리즈 키 → ${want}`, it ? extractSeriesKey(it) : 'item 없음');
  });
  const vcrStoryReal = allMap.get('gZfPHhhxZ1E');
  ok(!!vcrStoryReal && getTags(vcrStoryReal).includes('VCR STORY') && !getTags(vcrStoryReal).some(t => /VCR STORY \//.test(t)),
    '실데이터 VCR STORY / 8日目 → 시리즈 태그 VCR STORY', vcrStoryReal ? JSON.stringify(getTags(vcrStoryReal)) : 'item 없음');
  let slashLeft = 0;
  allItems.forEach(it => { getTags(it).forEach(t => { if (/\s[/／]\s*.*(?:日目|#?\d+[話回]|前編|後編|最終回)$/.test(t)) slashLeft++; }); });
  ok(slashLeft === 0, '실데이터에 슬래시 회차 꼬리 시리즈 태그 0건', String(slashLeft));
}

/* ── v2.3.2: 독립 태그와 겹치는 형식어 시리즈 중복 제거 (#雑談ラジオ 등) ── */
{
  const rules = JSON.parse(fs.readFileSync(new URL('../data/tag-rules.json', import.meta.url), 'utf8'));
  ['雑談ラジオ', '雑談枠', '雑談配信', 'コラボ歌枠', '雑談回', 'コラボ回',
   '歌枠コラボ', '雑談コラボ', 'コラボ雑談', '歌枠配信', 'ラジオ配信', '同時視聴配信', '記念配信']
    .forEach(k => ok((rules.seriesJunk || []).includes(k), `seriesJunk 에 ${k} (형식어 시리즈 중복 방지)`));
  /* 고유 프로그램·시리즈명은 절대 건드리지 않는다 */
  ['3Cラジオ', '深夜ラジオ', '昼めしラジオ', 'にじ24ラジオ', 'ムベンベラジオ']
    .forEach(k => ok(!(rules.seriesJunk || []).includes(k), `고유 시리즈명은 유지: ${k}`));

  const allMap = new Map();
  for (const dir of ['channels', 'guests']) {
    for (const f of fs.readdirSync(new URL(`../data/${dir}`, import.meta.url))) {
      if (!f.endsWith('.json')) continue;
      (JSON.parse(fs.readFileSync(new URL(`../data/${dir}/${f}`, import.meta.url), 'utf8')).items || [])
        .forEach(it => { if (!allMap.has(it.id)) allMap.set(it.id, it); });
    }
  }
  const { S } = await import('../src/core/store.js');
  const meta = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8'));
  const chArr = meta.channels || meta;
  S.channels = chArr;
  for (const c of chArr) S.chMap[c.id] = c;
  S.items = allMap;

  /* 화면에서 보고된 회차 — 상세 시트에 잡담·콜라보·라디오 만, #雑談ラジオ 없음 */
  const target = allMap.get('w--zCML1-8o');
  ok(!!target, '실데이터 w--zCML1-8o 존재');
  if (target) {
    const tags = getTags(target);
    ok(!tags.includes('雑談ラジオ'), 'w--zCML1-8o → #雑談ラジオ 미표시', JSON.stringify(tags));
    ok(tags.includes('라디오') && tags.includes('잡담'), 'w--zCML1-8o → #라디오+잡담 유지', JSON.stringify(tags));
  }

  /* 형식어 시리즈 태그는 실데이터에서 전부 사라지고, 독립 태그는 그대로 남는다 */
  const items = Array.from(allMap.values()).filter(it => !it.isCustom);
  const tagCount = {};
  items.forEach(it => getTags(it).forEach(t => { tagCount[t] = (tagCount[t] || 0) + 1; }));
  ['雑談ラジオ', 'コラボ歌枠', '雑談回', 'コラボ回'].forEach(k => ok(!tagCount[k], `실데이터 형식어 시리즈 태그 ${k} 0건`, String(tagCount[k] || 0)));
  const koibito = allMap.get('sogNKHE_nRk');
  ok(!!koibito && getTags(koibito).includes('歌枠') && getTags(koibito).includes('콜라보') && !getTags(koibito).includes('コラボ歌枠'),
    'コラボ歌枠 9건 → 歌枠+콜라보 유지', koibito ? JSON.stringify(getTags(koibito)) : 'item 없음');
  /* 고유 프로그램명 시리즈 태그는 그대로 */
  const sanC = allMap.get('X09nbvgtRWo');
  ok(!!sanC && getTags(sanC).includes('3Cラジオ'), '3Cラジオ 시리즈 태그 유지', sanC ? JSON.stringify(getTags(sanC)) : 'item 없음');
}


/* ── v2.3.3: #大会·#歌ってみた·#기념 오탐 제외 ── */
{
  let seq = 0;
  const T = (title, ch, extra) => getTags(Object.assign({ id: 'v233_' + (++seq), title, date: '2026-12-20', ch: ch || 'mana' }, extra || {}));

  /* #大会 — 대회 후일담·雑談·朝活 방송은 빼고, 本番·スクリム·カスタム 실제 경기는 유지 */
  [
    '【雑談】大会振り返り＆今後の予定など【にじさんじ / 山田龍一郎】',
    '【雑談】深夜の大会おつ雑談【にじさんじ/風楽奏斗】',
    '【朝活雑談】ゆっくり休むコメヂアン  大会お疲れさまでした！【ニチアサ！緋八マン！】【にじさんじ/緋八マナ】',
    'APEX｜大会お疲れさまでした～！！【にじさんじ/叶】',
    '【雑談】週末のGoogle Playの大会とか、最近あったこととか【甲斐田晴/にじさんじ】',
    '【 雑談 】大会前日の朝もまったりいこうぜッ【 皇れお  / にじさんじ 】',
    'APEX  | 大会終わったねえ～・・。振り返りとか！【にじさんじ/叶】'
  ].forEach((t, i) => {
    const tags = T(t);
    ok(!tags.includes('大会'), `v233 大会 오탐 제외 #${i + 1}`, JSON.stringify(tags));
  });
  ok(T('【雑談】大会振り返り＆今後の予定など').includes('잡담'), 'v233 大会 후일담 → 잡담 유지');
  ok(T('【#にじさんじスマブラ杯 】いよいよ本番！大会同時視聴しつつ雑談調整➡本番【にじさんじ/緋八マナ】').includes('大会'),
    'v233 本番 있으면 大会 유지');
  ok(T('【雑談】VALOカスタム出るぞ！！【にじさんじ/風楽奏斗】').includes('大会'), 'v233 カスタム 실제 경기 → 大会 유지');
  ok(T('APEX スクリム大会').includes('大会'), 'v233 スクリム → 大会 유지');

  /* #歌ってみた — 커버 얘기 방송은 빼고, 실제 커버·Official MV·Music Video 는 유지 */
  [
    '【雑談】歌ってみたが出たりアジトがお披露目されたり…色々したなぁ…【にじさんじ/緋八マナ】',
    '【朝活雑談】新衣装や歌ってみたが出たらしい【ニチアサ！緋八マン！】【にじさんじ/緋八マナ】',
    '【雑談】歌ってみたが出た訳で【にじさんじ/緋八マナ】',
    '【朝活】ざぶぅん歌枠＆歌ってみた感想会【ニチアサ！緋八マン！】【にじさんじ/緋八マナ】',
    '【 朝活 / 雑談 】歌ってみたが出るらしい日の朝【 皇れお  / にじさんじ 】',
    '【Minecraft】歌ってみたの裏話【セラフ・ダズルガーデン/にじさんじ】',
    '【歌ってみた振り返り】ええじゃないか、予告なしで投稿させていただきました【セラフ・ダズルガーデン/にじさんじ】'
  ].forEach((t, i) => {
    const tags = T(t);
    ok(!tags.includes('歌ってみた'), `v233 歌ってみた 오탐 제외 #${i + 1}`, JSON.stringify(tags));
  });
  ok(T('【歌ってみた】Realize / 鈴木このみ 【にじさんじ/緋八マナ】').includes('歌ってみた'), 'v233 【歌ってみた】 실제 커버 유지');
  ok(T('KING-Kanaria / 甲斐田晴(Cover)【歌ってみた】').includes('歌ってみた'), 'v233 실제 커버(끝 【歌ってみた】) 유지');
  ok(T('Official MV 解禁！').includes('歌ってみた'), 'v233 Official MV → 유지');
  ok(T('Music Video 撮影の裏話').includes('歌ってみた'), 'v233 Music Video 있으면 유지');

  /* #기념 — 상품·캠페인 홍보는 빼고, 진짜 기념 방송은 유지 */
  [
    '【開運!?Oriens福袋 2027】グッズ発売記念!これは誰が考えたお守り!?【1/1グッズ発売】',
    'Google Play 大感謝祭 開催記念!える × オリバー・エヴァンス × 佐伯イッテツが挑戦!限定グッズ大放出チャレンジ|Google Play',
    'ChroNoiR 記念グッズ 販売開始！',
    '新作記念ボイス公開！',
    '新グッズ発売記念！グッズ紹介配信',
    'ファミリーマートからの発売を記念して叶が食レポ！ #shorts'
  ].forEach((t, i) => {
    const tags = T(t);
    ok(!tags.includes('기념'), `v233 기념 오탐 제외 #${i + 1}`, JSON.stringify(tags));
  });
  ok(T('【雑談】誕生日、歌ってみたの話【にじさんじ/緋八マナ】').includes('기념'), 'v233 誕生日 → 기념 유지');
  ok(T('セラフ生誕祭 記念配信').includes('기념'), 'v233 生誕祭 → 기념 유지');
  ok(T('デビュー3周年記念配信！').includes('기념'), 'v233 周年 → 기념 유지');
  ok(T('登録者100万人記念カラオケ').includes('기념'), 'v233 万人 → 기념 유지');
  ok(T('新衣装お披露目記念').includes('기념'), 'v233 新衣装·お披露目 → 기념 유지');
  ok(T('【 誕生日記念ボイス 】君と二人の幸せな誕生日、いすみの独占欲が…！？　【 城瀬いすみ / にじさんじ / すぷれあ 】').includes('기념'),
    'v233 誕生日記念ボイス → 기념 유지(誕生日 우선)');

  /* 실데이터 회귀 — 사용자가 보고한 제목들 */
  const allMap = new Map();
  for (const dir of ['channels', 'guests']) {
    for (const f of fs.readdirSync(new URL(`../data/${dir}`, import.meta.url))) {
      if (!f.endsWith('.json')) continue;
      (JSON.parse(fs.readFileSync(new URL(`../data/${dir}/${f}`, import.meta.url), 'utf8')).items || [])
        .forEach(it => { if (!allMap.has(it.id)) allMap.set(it.id, it); });
    }
  }
  const realTag = id => { const it = allMap.get(id); return it ? getTags(it) : null; };
  [['89xSzfFtExM', '大会'], ['1lrPAn-mlq8', '大会'], ['QFCmq08IPIs', '大会'], ['smp72NYFX4c', '大会'], ['g0Bf_Pan3r4', '大会'],
   ['ZF_l2Os7RSY', '歌ってみた'], ['OBbM7lMrERw', '歌ってみた'], ['T6M0vnY5BYo', '歌ってみた'], ['7XsK96ZmPrs', '歌ってみた'],
   ['rtXCJAT6f7M', '기념'], ['b9lb7C9MhzU', '기념'], ['qERjUcXD4vA', '기념']].forEach(([id, tag]) => {
    const tags = realTag(id);
    ok(!!tags && !tags.includes(tag), `v233 실데이터 ${id} → ${tag} 제외`, JSON.stringify(tags));
  });
  ok(!!realTag('_FFGvBM4jKg') && realTag('_FFGvBM4jKg').includes('大会'), 'v233 실데이터 _FFGvBM4jKg 本番 → 大会 유지');
  ok(!!realTag('6dx2MvzUsMU') && realTag('6dx2MvzUsMU').includes('大会'), 'v233 실데이터 6dx2MvzUsMU カスタム → 大会 유지');
  ok(!!realTag('Hl6FSImso1A') && realTag('Hl6FSImso1A').includes('大会'), 'v233 실데이터 Hl6FSImso1A カスタム → 大会 유지');
  ok(!!realTag('pC15FA-FfRc') && realTag('pC15FA-FfRc').includes('기념'), 'v233 실데이터 pC15FA-FfRc 誕生日記念ボイス → 기념 유지');
  ok(!!realTag('30quFnBCcrY') && realTag('30quFnBCcrY').includes('歌ってみた'), 'v233 실데이터 Oriens 【歌ってみた】チキンライス → 유지', JSON.stringify(realTag('30quFnBCcrY')));
  ok(!!realTag('f7bg5fDm0y8') && realTag('f7bg5fDm0y8').includes('歌ってみた'), 'v233 실데이터 마나 【歌ってみた】Rumor → 유지', JSON.stringify(realTag('f7bg5fDm0y8')));
  /* 실데이터 전수: 記念 상품·캠페인 홍보로 뺀 13건 중 노래·잡담·콜라보 등 다른 태그는 그대로 남는다 */
  ok(realTag('qERjUcXD4vA') && !realTag('qERjUcXD4vA').includes('게임'), 'v233 기념 홍보 항목은 기본값 게임으로 떨어지지 않음', JSON.stringify(realTag('qERjUcXD4vA')));
}

/* ── v2.3.4: #ASMR 오탐 가드 + `#태그` 검색(태그 칩 모아보기와 같은 기준) ── */
{
  let seq = 0;
  const T = (title, ch, extra) => getTags(Object.assign({ id: 'v234_' + (++seq), title, date: '2026-12-20', ch: ch || 'mana' }, extra || {}));

  /* #ASMR — 진짜 ASMR·바이노럴 본편은 유지 */
  ok(T('バイノーラル雑談 30分', 'kanae', { duration: '30:00' }).includes('ASMR'), 'v234 바이노럴雑談 30분 → ASMR 유지');
  ok(T('【ASMR】耳かき囁き', 'kanae', { duration: '45:00' }).includes('ASMR'), 'v234 ASMR 45분 → ASMR 유지');
  ok(T('【 ASMR 】初めてのASMR', 'isumi', { duration: '1:59:50' }).includes('ASMR'), 'v234 이스미 ASMR 본편 → ASMR 유지');
  ok(T('【ASMR】highly confidential ASMR trial', 'sunny', { duration: '2:08:33', mengen: true }).includes('ASMR'), 'v234 써니 멘겐 ASMR → ASMR 유지');

  /* #ASMR — 보이스 홍보 PV·보이스 동시시청·클립·쇼츠·3분 편집본은 제외 */
  const pv = T('【PV】「ダークメルヘンASMRボイス -セラフ・ダズルガーデン編-」', 'collab', { duration: '0:42' });
  ok(!pv.includes('ASMR'), 'v234 PV·ボイス → ASMR 제외', JSON.stringify(pv));
  ok(pv.includes('콜라보'), 'v234 PV → 콜라보 유지', JSON.stringify(pv));
  const voice = T('【メン限】ボイス同時視聴！？ささやき＆ホワイトデーボイス。', 'tsubasa', { duration: '1:07:23', mengen: true });
  ok(!voice.includes('ASMR'), 'v234 ボイス同時視聴 → ASMR 제외', JSON.stringify(voice));
  ok(voice.includes('멘겐') && voice.includes('동시시청'), 'v234 ボイス同時視聴 → 멘겐+동시시청 유지', JSON.stringify(voice));
  const clip = T('【耳舐めASMR!?】囁きおじさん地獄銭湯に現る【甲斐田晴/切り抜き】', 'haru', { duration: '2:12' });
  ok(!clip.includes('ASMR') && clip.includes('클립'), 'v234 切り抜き → ASMR 제외, 클립 유지', JSON.stringify(clip));
  const short = T('【 ゆるかわASMR 】納豆パスタを爆音で啜る', 'yuno', { duration: '0:21' });
  ok(!short.includes('ASMR'), 'v234 0:21 쇼츠 → ASMR 제외', JSON.stringify(short));
  const shortTag = T('ASMR挑戦してみた #shorts', 'yuno', { duration: '0:48', isShort: true, ytType: 'short' });
  ok(!shortTag.includes('ASMR'), 'v234 #shorts → ASMR 제외', JSON.stringify(shortTag));
  const edit = T('これはASMRなのか？', 'seitokai', { duration: '3:00' });
  ok(!edit.includes('ASMR') && edit.includes('콜라보'), 'v234 3분 편집본 → ASMR 제외, 콜라보 유지', JSON.stringify(edit));

  /* 실데이터 — 31건 중 오탐 10건 제외·진짜 21건 유지 */
  const allMap = new Map();
  for (const dir of ['channels', 'guests']) {
    for (const f of fs.readdirSync(new URL(`../data/${dir}`, import.meta.url))) {
      if (!f.endsWith('.json')) continue;
      (JSON.parse(fs.readFileSync(new URL(`../data/${dir}/${f}`, import.meta.url), 'utf8')).items || [])
        .forEach(it => { if (!allMap.has(it.id)) allMap.set(it.id, it); });
    }
  }
  const { S } = await import('../src/core/store.js');
  const meta = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8'));
  const chArr = meta.channels || meta;
  S.channels = chArr;
  for (const c of chArr) S.chMap[c.id] = c;
  S.items = allMap;
  const DROP = ['JOuFwtoAEPI', 'jQE4SHlmfN4', 'Prc1DQ2jeBA', 'JrRxfmSi_3c', '6UQwxSqoH5Y',
    'yan7qSwo4p4', 'ELTwhSlU9kg', 'ExcC4k99h14', 'OsLieG-_djk', '-GcjQFIndcI'];
  const KEEP = ['fcoF77gE9Tk', 'tN3CAtBaI4M', 'FFMsbTlvo20', 'jlnUx6Y63sU', '0U9YkfBFQzQ', 'jPEjNJ1DIWU',
    'ZetTLoyH57U', 'i4g67tyzmN4', '9FPfezKatFo', 'KJDRfj4uIso', 'qvoUEzzs0ls', 'A5r4-7USqKg', 'HemS4kJnX14',
    'NLCpXuPOpF8', '-2jfdl2UPTQ', 'WPgfgwNqU3A', 'bJOMX7xoXVA', 'nofrcYMwHes', 'iWnip3etUvk', 'ch5J9QY2VoE', 'nDm2bDjXuGs'];
  DROP.forEach(id => {
    const it = allMap.get(id);
    const tags = it ? getTags(it) : null;
    ok(!!tags && !tags.includes('ASMR'), `v234 실데이터 오탐 ${id} → ASMR 제외`, JSON.stringify(tags));
  });
  KEEP.forEach(id => {
    const it = allMap.get(id);
    const tags = it ? getTags(it) : null;
    ok(!!tags && tags.includes('ASMR'), `v234 실데이터 유지 ${id} → ASMR`, JSON.stringify(tags));
  });
  ok(getTags(allMap.get('JOuFwtoAEPI')).includes('클립') && getTags(allMap.get('JOuFwtoAEPI')).includes('게임'),
    'v234 클립 오탐 → 클립+기본값 게임', JSON.stringify(getTags(allMap.get('JOuFwtoAEPI'))));
  ok(getTags(allMap.get('JrRxfmSi_3c')).includes('콜라보') && getTags(allMap.get('JrRxfmSi_3c')).includes('잡담'),
    'v234 PV 오탐 → 콜라보+잡담 유지', JSON.stringify(getTags(allMap.get('JrRxfmSi_3c'))));
  ok(getTags(allMap.get('ELTwhSlU9kg')).includes('멘겐') && getTags(allMap.get('ELTwhSlU9kg')).includes('동시시청'),
    'v234 보이스 동시시청 오탐 → 멘겐+동시시청 유지', JSON.stringify(getTags(allMap.get('ELTwhSlU9kg'))));

  /* `#태그` 검색 — 태그 칩 모아보기(getTags 실제 태그)와 같은 기준, `#` 없으면 기존 일반 검색 */
  const { hashtagQuery } = await import('../src/services/search.js');
  const { passCommonFilter } = await import('../src/features/filters.js');
  const { itemHasTag } = await import('../src/services/tags.js');
  ok(hashtagQuery('ASMR') === null && hashtagQuery('朝活') === null, 'v234 # 없는 검색어 → 일반 검색(hashtagQuery null)');
  ok(hashtagQuery('#ASMR') === 'ASMR' && hashtagQuery('  #  asmr  ') === 'asmr' && hashtagQuery('＃朝活') === '朝活',
    'v234 #태그 → 앞 기호·공백 제거, 대소문자 유지', String(hashtagQuery('  #  asmr  ')));
  ok(hashtagQuery('#') === '' && hashtagQuery('#   ') === '' && hashtagQuery('') === null, 'v234 #만 입력 → 빈 태그 이름(방어)');
  ok(itemHasTag(allMap.get('nDm2bDjXuGs'), 'asmr') && itemHasTag(allMap.get('nDm2bDjXuGs'), '  ASMR ') && itemHasTag(allMap.get('nDm2bDjXuGs'), '#ASMR'),
    'v234 itemHasTag 대소문자·공백·# 무시');
  ok(itemHasTag(allMap.get('IMA8QE3Sz9g'), '朝活') && itemHasTag(allMap.get('xGPef2-kBSA'), '콜라보') && itemHasTag(allMap.get('ELTwhSlU9kg'), '멘겐'),
    'v234 itemHasTag 朝活·콜라보·멘겐 실제 태그 일치');
  ok(!itemHasTag(allMap.get('nDm2bDjXuGs'), '멘겐') && !itemHasTag(allMap.get('nDm2bDjXuGs'), ''), 'v234 itemHasTag 없는 태그·빈 이름 → false');

  const matchAll = () => true;
  const filt = (id, query) => { S.query = query; return passCommonFilter(allMap.get(id), S.query.trim().toLowerCase(), matchAll); };
  const genuine = 'nDm2bDjXuGs';
  const pvId = 'JrRxfmSi_3c';
  const clipId = 'jQE4SHlmfN4';
  const voiceId = 'ELTwhSlU9kg';
  ok(filt(genuine, '#ASMR') && !filt(pvId, '#ASMR') && !filt(clipId, '#ASMR') && !filt(voiceId, '#ASMR'),
    'v234 #ASMR → 진짜 ASMR만(PV·클립·보이스 동시시청 제외)');
  ok(filt(genuine, '#asmr') && !filt(pvId, '#asmr'), 'v234 #asmr 소문자 → 같은 결과');
  ok(filt(pvId, 'ASMR'), 'v234 # 없는 ASMR → 기존 일반 검색(제목에 ASMR 있는 PV도 걸림)');
  ok(filt(genuine, '#기념') && !filt(clipId, '#기념'), 'v234 #기념 → 기념 태그 방송만');
  ok(filt('IMA8QE3Sz9g', '#朝活') && !filt(genuine, '#朝活'), 'v234 #朝活 → 朝活 태그 방송만');
  ok(filt(voiceId, '#멘겐') && !filt(genuine, '#멘겐'), 'v234 #멘겐 → 멘겐 태그 방송만');
  ok(filt('xGPef2-kBSA', '#콜라보') && !filt(genuine, '#콜라보'), 'v234 #콜라보 → 콜라보 태그 방송만');
  ok(filt(genuine, '#') && filt(pvId, '#') && filt(clipId, '#'), 'v234 #만 입력 → 필터 없음(빈 결과 아님)');
  ok(filt(genuine, '  #  기념 ') && !filt(clipId, '  #  기념 '), 'v234 앞뒤 공백 있는 #기념 → 같은 결과');
  S.query = '';
}

/* ── v2.3.5: #기념 グッズ紹介·ティザーPV 오탐 + #歌ってみた Music Video Teaser/Reaction 오탐 ── */
{
  let seq = 0;
  const T = (title, ch, extra) => getTags(Object.assign({ id: 'v235_' + (++seq), title, date: '2026-12-20', ch: ch || 'mana' }, extra || {}));

  /* #기념 — 진짜 기념 본방은 유지 */
  ok(T('【誕生日記念配信】今年もみんなでお祝い！', 'kanae', { duration: '1:30:00' }).includes('기념'), 'v235 誕生日記念配信 → 기념 유지');
  ok(T('【 #町田ちま7周年 】周年記念歌枠 50曲耐久ッ!!!', 'collab', { duration: '4:58:06' }).includes('기념'), 'v235 7周年記念歌枠 → 기념 유지');
  ok(T('【#五木左京3D】はじめまして3D！本日はよろしくお願い申し上げます！', 'collab', { duration: '1:09:27' }).includes('기념'), 'v235 3Dお披露目 本편 → 기념 유지');
  ok(T('【新衣装お披露目】新ビジュアル公開', 'haru', { duration: '1:00:00' }).includes('기념'), 'v235 新衣装お披露目 → 기념 유지');

  /* #기념 — 周年·お披露目 단어가 섞여도 グッズ紹介·紹介PV·ティザーPV 는 홍보물이라 제외 */
  const g1 = T('「ChroNoiR 8th ANNIVERSARY」グッズ紹介PV', 'chronoir', { duration: '0:31' });
  ok(!g1.includes('기념'), 'v235 ANNIVERSARY グッズ紹介PV → 기념 제외', JSON.stringify(g1));
  ok(g1.includes('잡담') && g1.includes('콜라보') && !g1.includes('게임'), 'v235 グッズ紹介PV → 잡담+콜라보 유지·게임 기본값 없음', JSON.stringify(g1));
  const g2 = T('【グッズ紹介】ライブTシャツ衣装をお披露目するぞ！【甲斐田晴/にじさんじ】', 'haru', { duration: '0:40' });
  ok(!g2.includes('기념') && !g2.includes('게임'), 'v235 【グッズ紹介】…お披露目 → 기념 제외, 게임 기본값 없음', JSON.stringify(g2));
  const g3 = T('【Speciale】3Dお披露目ティザーPV', 'speciale', { duration: '0:30' });
  ok(!g3.includes('기념') && g3.includes('콜라보'), 'v235 3Dお披露目ティザーPV → 기념 제외, 콜라보 유지', JSON.stringify(g3));
  const g4 = T('【グッズ紹介ソング】RELOAD!!!! - 3rd Anniversary ver. -', 'voltaction', { duration: '0:45' });
  ok(!g4.includes('기념'), 'v235 グッズ紹介ソング 3rd Anniversary → 기념 제외', JSON.stringify(g4));
  const g5 = T('【VOLTACTION 2nd Anniversaryグッズ紹介】ニジナイトショッピング', 'voltaction', { duration: '0:40' });
  ok(!g5.includes('기념'), 'v235 2nd Anniversaryグッズ紹介 → 기념 제외', JSON.stringify(g5));
  const g6 = T('「ChroNoiR 8th ANNIVERSARY」ティーザーPV', 'chronoir', { duration: '0:31' });
  ok(!g6.includes('기념'), 'v235 ANNIVERSARY ティーザーPV → 기념 제외', JSON.stringify(g6));

  /* #歌ってみた — Music Video Teaser·Reaction 은 제외, 실제 커버·MV 본편은 유지 */
  const u1 = T('SKI:PHIX - Everlight Chaser [Music Video Reaction]', 'skiphix', { duration: '3:30' });
  ok(!u1.includes('歌ってみた') && u1.includes('노래') && u1.includes('동시시청'), 'v235 [Music Video Reaction] → 歌ってみた 제외, 노래+동시시청 유지', JSON.stringify(u1));
  const u2 = T('SKI:PHIX - Everlight Chaser [Music Video Teaser]', 'skiphix', { duration: '0:30' });
  ok(!u2.includes('歌ってみた') && u2.includes('노래'), 'v235 [Music Video Teaser] → 歌ってみた 제외, 노래 유지', JSON.stringify(u2));
  ok(T('【歌ってみた】Rumor / covered by 緋八マナ', 'mana', { duration: '3:40' }).includes('歌ってみた'), 'v235 【歌ってみた】cover → 유지');
  ok(T('叶「アイ」Music Video', 'kanae', { duration: '3:20' }).includes('歌ってみた'), 'v235 Music Video 본편 → 유지');
  ok(T('#ChroNoiR #リナリア Music Video(Short ver.) #叶 #葛葉 #Shorts', 'chronoir', { duration: '0:52' }).includes('歌ってみた'), 'v235 Music Video Short ver. → 유지');
  ok(T('Shu Yamino × Sonny Brisko「INFINITY」Official Music Video【NIJI ENcounter】', 'collab', { duration: '3:07' }).includes('歌ってみた'), 'v235 Official Music Video 본편 → 유지');

  /* 실데이터 전수 — #기념 8건·#歌ってみた 2건만 제외, 진짜 기념·커버는 유지 */
  const allMap = new Map();
  for (const dir of ['channels', 'guests']) {
    for (const f of fs.readdirSync(new URL(`../data/${dir}`, import.meta.url))) {
      if (!f.endsWith('.json')) continue;
      (JSON.parse(fs.readFileSync(new URL(`../data/${dir}/${f}`, import.meta.url), 'utf8')).items || [])
        .forEach(it => { if (!allMap.has(it.id)) allMap.set(it.id, it); });
    }
  }
  const { S } = await import('../src/core/store.js');
  const meta = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8'));
  const chArr = meta.channels || meta;
  S.channels = chArr;
  S.chMap = {};
  for (const c of chArr) S.chMap[c.id] = c;
  S.items = allMap;
  const realTag = id => { const it = allMap.get(id); return it ? getTags(it) : null; };
  const KINEN_DROP = ['Vj8WEdPZ_sQ', 'jqql2y1b4rA', 'YBOjGIFdKd0', '4PrFqd2ioDY', 'M7FYuiOziAw', '2uqHAHjK1I4', 'WZCnZItjFSU', 'k5zKz5uE_LY'];
  KINEN_DROP.forEach(id => {
    const tags = realTag(id);
    ok(!!tags && !tags.includes('기념'), `v235 실데이터 기념 오탐 ${id} → 기념 제외`, JSON.stringify(tags));
  });
  ok(realTag('M7FYuiOziAw').includes('잡담') && !realTag('M7FYuiOziAw').includes('게임'), 'v235 실데이터 グッズ紹介 → 잡담 유지·게임 기본값 없음', JSON.stringify(realTag('M7FYuiOziAw')));
  ok(realTag('2uqHAHjK1I4').includes('콜라보'), 'v235 실데이터 3Dお披露目ティザーPV → 콜라보 유지', JSON.stringify(realTag('2uqHAHjK1I4')));
  const KINEN_KEEP = ['pC15FA-FfRc', 'FfpESFgqPkk', 'Fvj9GBBiWC8', 'FMxOkyJDNrI', 'JEbBbsqis8E', 'VWrRUzsq6Ug', 'n_UA1fk8DW8', 'VRQcEE3KI-E'];
  KINEN_KEEP.forEach(id => {
    const tags = realTag(id);
    ok(!!tags && tags.includes('기념'), `v235 실데이터 유지 ${id} → 기념`, JSON.stringify(tags));
  });
  const UTATTEMITA_DROP = ['P81JnHnUUqk', 'z_G0dhvziDg'];
  UTATTEMITA_DROP.forEach(id => {
    const tags = realTag(id);
    ok(!!tags && !tags.includes('歌ってみた'), `v235 실데이터 歌ってみた 오탐 ${id} → 歌ってみた 제외`, JSON.stringify(tags));
  });
  ok(realTag('P81JnHnUUqk').includes('동시시청') && realTag('P81JnHnUUqk').includes('노래'), 'v235 실데이터 Reaction → 동시시청+노래 유지', JSON.stringify(realTag('P81JnHnUUqk')));
  const UTATTEMITA_KEEP = ['f7bg5fDm0y8', '30quFnBCcrY', 'SKQFauN1esg', 'qlnzNfkYDvc'];
  UTATTEMITA_KEEP.forEach(id => {
    const tags = realTag(id);
    ok(!!tags && tags.includes('歌ってみた'), `v235 실데이터 유지 ${id} → 歌ってみた`, JSON.stringify(tags));
  });
}

/* ── v2.3.10: #お披露目 · #参加型 분리 · 告知 발표 전용 기본값 잡담 · 중복 배지 헬퍼 ── */
{
  const rules = JSON.parse(fs.readFileSync(new URL('../data/tag-rules.json', import.meta.url), 'utf8'));
  ok(Array.isArray(rules.subKw['お披露目']) && rules.subKw['お披露目'].includes('お披露目'), 'subKw お披露目 정의');
  ok(Array.isArray(rules.subKw['参加型']) && rules.subKw['参加型'].includes('参加型'), 'subKw 参加型 정의');
  ['参加型', '視聴者参加型', '新衣装お披露目', '3Dお披露目', 'にじ3Dお披露目', '3.0お披露目']
    .forEach(k => ok(rules.seriesJunk.includes(k), `seriesJunk 에 ${k}`));
  ok(rules.seriesJunk.includes('お披露目'), 'seriesJunk 에 お披露目(사진 공개 시리즈 잔재 제거)');

  const T = (id, title, extra) => getTags(Object.assign({ id, title, date: '2026-12-20', ch: 'kanae', time: '21:00' }, extra || {}));
  const has = (t, k) => t.includes(k);

  /* #お披露目 — 新衣装·3D·2.0·3.0·にじ3D 가 함께 있을 때만 (お披露目 단독·사진 공개·PV 제외) */
  const o1 = T('v2310_o1', '【新衣装お披露目】お待たせしました');
  ok(has(o1, 'お披露目') && has(o1, '기념'), '新衣装お披露目 → 기념+お披露目', JSON.stringify(o1));
  ok(has(T('v2310_o2', '【3Dお披露目】はじめまして'), 'お披露目'), '3Dお披露目 → お披露目');
  ok(has(T('v2310_o3', '【 2.0お披露目 】おい！？こいつ動くぞ'), 'お披露目'), '2.0お披露目 → お披露目');
  ok(has(T('v2310_o4', '3.0お披露目 | 未来が変わった世界線'), 'お披露目'), '3.0お披露目 → お披露目');
  ok(has(T('v2310_o5', '【にじ3Dお披露目】やりたかったあれ'), 'お披露目'), 'にじ3Dお披露目 → お披露目');
  ok(has(T('v2310_o6', '【 新衣装おひろめリレー 】どう？かわいい？'), 'お披露目'), '新衣装おひろめ → お披露目');
  ok(!has(T('v2310_o7', '【 原神 】完凸ニィロウお披露目配信'), 'お披露目'), 'ニィロウお披露目 → お披露目 아님');
  ok(!has(T('v2310_o8', '【お披露目】煌めき宣材写真公開するぞ'), 'お披露目'), '宣材写真お披露目 → お披露目 아님(기념만)');
  ok(has(T('v2310_o8b', '【お披露目】煌めき宣材写真公開するぞ'), '기념'), '宣材写真お披露目 → 기념 유지');
  ok(!has(T('v2310_o9', '【Speciale】3Dお披露目ティザーPV'), 'お披露目'), '3Dお披露目ティザーPV → お披露目 아님');
  ok(!has(T('v2310_o10', '#3SKM新衣装お披露目 告知PV #3SKM'), 'お披露目'), '新衣装お披露目 告知PV → お披露目 아님');
  /* v2.3.13 — 제목에 `お披露目` 없이 `はじめまして3D` 로만 쓴 3D 데뷔 (五木左京 2026-12-11) */
  const o11 = T('v2313_o11', '【 #五木左京3D 】はじめまして3D！本日はよろしくお願い申し上げます！【にじさんじ / 五木左京】', { ch: 'collab', guests: ['mana'] });
  ok(has(o11, 'お披露目') && has(o11, '기념'), 'はじめまして3D 3D 데뷔 → 기념+お披露目', JSON.stringify(o11));
  ok(!has(T('v2313_o12', '【3D】はじめまして！雑談'), 'お披露目'), 'はじめまして3D 아니면 お披露目 아님');

  /* #参加型 — 독립 태그(게임·노래 등 기본 태그는 유지), 視聴者参加·リスナー参加 포함 */
  const p1 = T('v2310_p1', '【マリオカート8DX】参加型でみんなとマリカ！');
  ok(has(p1, '参加型') && has(p1, '게임'), '参加型 → 게임+参加型', JSON.stringify(p1));
  ok(has(T('v2310_p2', '【雀魂】視聴者参加型！卓を囲もう'), '参加型'), '視聴者参加型 → 参加型');
  ok(has(T('v2310_p3', '【視聴者参加自由！】なんか'), '参加型'), '視聴者参加 → 参加型');
  ok(has(T('v2310_p4', '【Gartic Phone】リスナー参加型!?描いて繋げ'), '参加型'), 'リスナー参加型 → 参加型');
  ok(!has(T('v2310_p5', '【#にじパチ部】告知もあるぞ！スマスロ北斗の拳をリベンジだ！！'), '参加型'), '参加型 아닌 제목 → 参加型 없음');

  /* 告知 발표 전용 — 기본값 게임이 아니라 잡담 */
  const a1 = T('v2310_a1', '【告知】超　重　大　発　表【甲斐田晴/にじさんじ】', { ch: 'haru' });
  ok(has(a1, '잡담') && !has(a1, '게임'), '【告知】超重大発表 → 잡담(게임 아님)', JSON.stringify(a1));
  const a2 = T('v2310_a2', '重大告知 | みなさんにお知らせがあります【にじさんじ/叶】');
  ok(has(a2, '잡담') && !has(a2, '게임'), '重大告知 | … → 잡담', JSON.stringify(a2));
  const a3 = T('v2310_a3', '【6/30 22:00~】重大告知とお土産話！');
  ok(has(a3, '잡담') && !has(a3, '게임'), '重大告知とお土産話 → 잡담', JSON.stringify(a3));
  const a4 = T('v2310_a4', '【告知あり】【APEX】スクリム');
  ok(has(a4, '게임') && !has(a4, '잡담'), '告知あり APEX → 게임 유지', JSON.stringify(a4));
  const a5 = T('v2310_a5', '【#にじパチ部】告知もあるぞ！スマスロ北斗の拳をリベンジだ！！');
  ok(has(a5, '게임') && !has(a5, '잡담'), '告知もあるぞ 게임 → 게임 유지', JSON.stringify(a5));

  /* 중복 배지 헬퍼 — 채널 배지에 이미 보이는 콜라보·종류 배지는 태그 칩에서 숨김(한 헬퍼) */
  const { S } = await import('../src/core/store.js');
  const meta = JSON.parse(fs.readFileSync(new URL('../data/channels.json', import.meta.url), 'utf8'));
  const chArr = meta.channels || meta;
  S.channels = chArr;
  S.chMap = {};
  for (const c of chArr) S.chMap[c.id] = c;
  const allMap = new Map();
  for (const dir of ['channels', 'guests']) {
    for (const f of fs.readdirSync(new URL(`../data/${dir}`, import.meta.url))) {
      if (!f.endsWith('.json')) continue;
      (JSON.parse(fs.readFileSync(new URL(`../data/${dir}/${f}`, import.meta.url), 'utf8')).items || [])
        .forEach(it => { if (!allMap.has(it.id)) allMap.set(it.id, it); });
    }
  }
  S.items = allMap;
  const collabIt = allMap.get('hhsTbUSvurQ');
  ok(!!collabIt && getTags(collabIt).includes('콜라보'), '실데이터 hhsTbUSvurQ 콜라보 태그 유지');
  ok(!visibleTagBadges(getTags(collabIt), collabIt).includes('콜라보'), '콜라보 채널 배지 → 콜라보 칩 중복 제거');
  ok(tagBadgesHtml(getTags(collabIt), collabIt).includes('data-tag-pick="콜라보"') === false, '콜라보 채널 상세 칩에서 콜라보 숨김');
  ok(tagBadgesHtml(getTags(collabIt)).includes('data-tag-pick="콜라보"'), 'it 없이 부르면 기존대로 콜라보 칩');
  ok(cardTagBadgesHtml(getTags(collabIt), collabIt).includes('data-tag-pick="콜라보"') === false, '콜라보 채널 카드에서 콜라보 배지 숨김');
  const unitIt = allMap.get('VtZGLoL-Rlg');
  ok(!!unitIt && unitIt.ch === 'oriens' && getTags(unitIt).includes('콜라보'), '실데이터 Oriens VtZGLoL-Rlg 콜라보 태그 유지');
  ok(!visibleTagBadges(getTags(unitIt), unitIt).includes('콜라보'), '유닛 채널 Oriens → 콜라보 칩 중복 제거');
  const manaCollab = allMap.get('zM7oZxKvqdc');
  ok(!!manaCollab && visibleTagBadges(getTags(manaCollab), manaCollab).includes('콜라보'), '개인 채널 콜라보 방송 → 콜라보 배지 유지');
  const customMengen = { id: 'v2310_cm', isCustom: true, kind: 'mengen', title: '멘겐 일정', date: '2026-12-30', ch: 'kanae' };
  ok(visibleTagBadges(getTags(customMengen), customMengen).length === 0, '커스텀 멘겐 → 종류 배지와 중복인 멘겐 칩 숨김', JSON.stringify(visibleTagBadges(getTags(customMengen), customMengen)));

  /* 실데이터 전수 — お披露目 81건 안팎, 전부 기념 동반·범위 밖(풀돌/사진/PV) 없음 */
  const ohiReal = Array.from(allMap.values()).filter(it => getTags(it).includes('お披露目'));
  ok(ohiReal.length >= 75 && ohiReal.length <= 95, '실데이터 お披露目 건수', String(ohiReal.length));
  ok(ohiReal.every(it => getTags(it).includes('기념')), '実데이터 お披露目 전부 기념 동반');
  const OHI_SCOPE = /新衣装|3D|３Ｄ|2\.0|2\.０|3\.0|3\.０|にじ3D|にじ３D/i;
  const OHI_PROMO = /(?:^|[^a-z])pv(?:[^a-z]|$)|ティザー|ティーザー|teaser/i;
  const ohiBad = ohiReal.filter(it => {
    const raw = (it.title || '') + ' ' + (it.koTitle || '');
    return !(raw.includes('お披露目') || raw.includes('おひろめ') || /はじめまして\s*3D/i.test(raw)) || !OHI_SCOPE.test(raw) || OHI_PROMO.test(it.title || '');
  });
  ok(ohiBad.length === 0, '실데이터 お披露目 범위 밖 0건', ohiBad.slice(0, 3).map(it => it.id).join(','));
  const sakyo3d = allMap.get('JEbBbsqis8E');
  ok(!!sakyo3d && getTags(sakyo3d).includes('お披露目') && getTags(sakyo3d).includes('기념'), '実데이터 五木左京 3Dデビュー(JEbBbsqis8E) → 기념+お披露目', sakyo3d ? JSON.stringify(getTags(sakyo3d)) : '');
  const niles = allMap.get('pwl1kX0a9pY');
  ok(!!niles && !getTags(niles).includes('お披露目'), '実데이터 닐루 풀돌(pwl1kX0a9pY) → お披露目 아님');
  const photo = allMap.get('drrhx_JuaH4');
  ok(!!photo && !getTags(photo).includes('お披露目') && getTags(photo).includes('기념'), '実데이터 宣材写真(drrhx_JuaH4) → お披露目 아님·기념 유지');
  const teaser = allMap.get('2uqHAHjK1I4');
  ok(!!teaser && !getTags(teaser).includes('お披露目'), '実데이터 3Dお披露目ティザーPV(2uqHAHjK1I4) → お披露目 아님');
  const revealReal = allMap.get('yazLkvXBzcQ');
  ok(!!revealReal && getTags(revealReal).includes('お披露目'), '実데이터 마나 3Dお披露目(yazLkvXBzcQ) → お披露目');

  /* 실데이터 전수 — 参加型 89건 안팎, 옛 시리즈(視聴者参加型) 잔재 0 */
  const sankaReal = Array.from(allMap.values()).filter(it => getTags(it).includes('参加型'));
  ok(sankaReal.length >= 80, '실데이터 参加型 건수', String(sankaReal.length));
  ok(sankaReal.every(it => { const raw = (it.title || '') + ' ' + (it.koTitle || ''); return raw.includes('参加型') || raw.includes('視聴者参加') || raw.includes('リスナー参加'); }), '실데이터 参加型 제목 범위 일치');
  const sankaSeriesLeft = Array.from(allMap.values()).filter(it => getTags(it).includes('視聴者参加型'));
  ok(sankaSeriesLeft.length === 0, '실데이터 視聴者参加型 시리즈 잔재 0');
  const sankaNoDup = sankaReal.filter(it => getTags(it).filter(t => t === '参加型').length !== 1);
  ok(sankaNoDup.length === 0, '실데이터 参加型 중복 0', sankaNoDup.slice(0, 3).map(it => it.id).join(','));

  /* 실데이터 전수 — 告知 발표 전용 6건이 게임에서 잡담으로 */
  const ANNOUNCE_TO_TALK = ['V-LOSpNqejs', '9Aj9P7aV6TA', 'jviY6fvnjkM', '4JRBdzw5vx4', 'uMg6spXvLVk', 'k3ZFq3S19ho'];
  ANNOUNCE_TO_TALK.forEach(id => {
    const it = allMap.get(id), tags = it ? getTags(it) : null;
    ok(!!tags && tags.includes('잡담') && !tags.includes('게임'), `실데이터 告知 발표 ${id} → 잡담`, JSON.stringify(tags));
  });
  const STILL_GAME = ['H-GVLT1PdrA', 'bm0Jt6gw_e0', 'oCZbFpcrrCs', 'wB1injFql1Q'];
  STILL_GAME.forEach(id => {
    const it = allMap.get(id), tags = it ? getTags(it) : null;
    ok(!!tags && tags.includes('게임') && !tags.includes('잡담'), `실데이터 告知 게임·기타 ${id} → 게임 유지`, JSON.stringify(tags));
  });
  /* v2.3.12 — 세라프 2023-01-05 수학 공부방(`受験生応援 一緒に数学しよう`)은 게임이 아니라 잡담 */
  const mathTalk = allMap.get('Ah4H8cktI3Q');
  const mathTags = mathTalk ? getTags(mathTalk) : null;
  ok(!!mathTags && mathTags.includes('잡담') && !mathTags.includes('게임'),
    '실데이터 Ah4H8cktI3Q 수학 공부방 → 잡담', JSON.stringify(mathTags));
  ok(!getTags({ id: 'test_math', title: '【受験生応援】一緒に数学しよう。解答・解説もします！', date: '2023-01-05', ch: 'seraph' }).includes('게임'),
    '合成 수학 공부방 → 게임 아님');
  const noLjyo = allMap.get('NoLjyoSx780');
  ok(!noLjyo, 'NoLjyoSx780 데이터에서 제거됨');
}


if (fail.length) {
  console.error(`태그 테스트 실패 ${fail.length}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`태그 테스트 통과 — ${pass}건`);
