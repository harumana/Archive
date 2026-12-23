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

if (fail.length) {
  console.error(`태그 테스트 실패 ${fail.length}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`태그 테스트 통과 — ${pass}건`);
