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

const { loadTagRules, getTags } = await import('../src/services/tags.js');
await loadTagRules();

const SCHEDULES = JSON.parse(fs.readFileSync(new URL('../data/schedules.json', import.meta.url), 'utf8'));

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

/* ── 12/27 라디오 릴레이 예고 ── */
const radio = SCHEDULES.filter(s => s && String(s.id || '').includes('20261227'));
ok(radio.length >= 3, '12/27 라디오 일정 존재', String(radio.length));
radio.filter(sc => !sc.isCustom).forEach(sc => {
  const tags = getTags(sc);
  ok(tags.includes('잡담'), `${sc.id} → 잡담`, JSON.stringify(tags));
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
  ok(tags.includes('잡담'), `${label} → 잡담`, JSON.stringify(tags));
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
  ok(asmr.includes('잡담'), '이스미 솔로 ASMR → 잡담', JSON.stringify(asmr));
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

if (fail.length) {
  console.error(`태그 테스트 실패 ${fail.length}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`태그 테스트 통과 — ${pass}건`);
