/**
 * 채널 편집 시트 유닛 배지(unitTagHtml) 중복 표시 회귀 테스트.
 *
 * 재현: 渚トラウト 채널 그룹을 `ATELIER FLOS · Speciale` 로 넣으면 예전에는
 * `c.group` 통문자열을 그대로 배지로 넣고 `unitTokensOf(c)` 의 `Speciale` 을 또 넣어
 * `ATELIER FLOS · Speciale` 배지 + `Speciale` 배지가 나란히 표시됐다.
 * 규칙:
 *  - `c.group` 은 `· ・ | ,` 구분자로 쪼개 토큰별로 배지 하나씩(매칭되는 유닛은 링크 버튼,
 *    아니면 이름표 span) — `ATELIER FLOS`, `Speciale` 각 1번.
 *  - 단일 유닛·여러 유닛·구분자 변형에서도 같은 유닛이 두 번 나오지 않는다(normKey 중복 제거).
 *  - 공백 포함 이름(`ATELIER FLOS`)은 쪼개지 않고 통째로 이름표 하나.
 *  - 그룹이 없는 채널은 카탈로그 기본 유닛(하루 ROF-MAO·VΔLZ) 그대로, 유닛 채널 자신은 자기 배지 없음.
 *
 * Run: npm test  (node scripts/test-channel-unit-tags.mjs)
 */
import fs from 'node:fs';

const stubEl = (id) => ({
  id: id || '', value: '', textContent: '', innerHTML: '', hidden: false, style: {}, dataset: {},
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  setAttribute() {}, getAttribute() { return null; }, appendChild() {},
  addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
  remove() {}, focus() {}, click() {}
});
const els = new Map();
globalThis.document = {
  getElementById: id => {
    if (!els.has(id)) els.set(id, stubEl(id));
    return els.get(id);
  },
  querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, createElement: () => stubEl(),
  body: stubEl(), documentElement: stubEl(), head: stubEl()
};
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
const LS = new Map();
globalThis.localStorage = {
  getItem: k => (LS.has(k) ? LS.get(k) : null),
  setItem: (k, v) => { LS.set(k, String(v)); }, removeItem: k => { LS.delete(k); },
  key: i => Array.from(LS.keys())[i] ?? null,
  get length() { return LS.size; }
};
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node-test' }, configurable: true });
globalThis.fetch = () => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });

const DATA_DIR = new URL('../data/', import.meta.url);
const channelsDoc = JSON.parse(fs.readFileSync(new URL('channels.json', DATA_DIR), 'utf8'));

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + extra : ''));
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

LS.set('bg_preset', 'jjoo');
/* 渚トラウト는 jjoo 프리셋 밖 공식 채널 — 이 기기 채널 목록에 더해 둔 상태(bg_catalog_ch_jjoo) */
LS.set('bg_catalog_ch_jjoo', JSON.stringify(['nagisatrout']));
LS.set('bg_ch_override', JSON.stringify({
  nagisatrout: { group: 'ATELIER FLOS · Speciale' }
}));

const JU = await import('../src/core/constants.js');
const { S } = await import('../src/core/store.js');
const chanSvc = await import('../src/services/channels.js');
const { unitTagHtml } = await import('../src/features/channels.js');

chanSvc.setCatalogLivers(channelsDoc.channels);
const allow = new Set(JU.JJOO_CHANNEL_IDS);
chanSvc.catalogExtraIds().forEach(id => { if (chanSvc.catalogChannelById(id)) allow.add(id); });
S.channels = channelsDoc.channels.filter(c => allow.has(c.id));
S.channels.forEach(c => { if (JU.SHORT_NAMES[c.id]) c.name = JU.SHORT_NAMES[c.id]; S.chMap[c.id] = c; });
chanSvc.loadChannelOverrides();
chanSvc.applyChannelOverrides();

const labelsOf = html => [...html.matchAll(/<(span|button)\b[^>]*class="unit-tag[^"]*"[^>]*>([^<]*)<\/\1>/g)].map(m => m[2]);
const tagCount = html => (html.match(/class="unit-tag/g) || []).length;
const withGroup = (id, group) => {
  const c = S.chMap[id];
  const before = c.group;
  c.group = group;
  const html = unitTagHtml(id);
  c.group = before;
  return html;
};

/* ── 1. 제보 재현 — 渚トラウト `ATELIER FLOS · Speciale` ─────────────── */
{
  const html = unitTagHtml('nagisatrout');
  ok(eq(labelsOf(html), ['ATELIER FLOS', 'Speciale']), '1-1 배지 = ATELIER FLOS · Speciale 각 1번', JSON.stringify(labelsOf(html)));
  ok(tagCount(html) === 2, '1-2 배지 총 2개', tagCount(html));
  ok(!html.includes('ATELIER FLOS · Speciale'), '1-3 통문자열 배지 없음', html);
  ok(html.includes('<span class="unit-tag">ATELIER FLOS</span>'), '1-4 ATELIER FLOS 는 이름표 span');
  ok(html.includes('class="unit-tag link" data-unit="speciale"'), '1-5 Speciale 은 유닛 링크 버튼', html);
}

/* ── 2. 구분자 변형 — 모두 같은 두 배지 ─────────────────────────────── */
{
  const vars = [
    'ATELIER FLOS·Speciale', 'ATELIER FLOS ・ Speciale', 'ATELIER FLOS | Speciale',
    'ATELIER FLOS, Speciale', 'ATELIER FLOS ,  Speciale'
  ];
  vars.forEach((g, i) => {
    const html = withGroup('nagisatrout', g);
    ok(eq(labelsOf(html), ['ATELIER FLOS', 'Speciale']) && tagCount(html) === 2,
      `2-${i + 1} 구분자 변형 ${JSON.stringify(g)}`, JSON.stringify(labelsOf(html)));
  });
}

/* ── 3. 단일 유닛 그룹 — 기존 normKey 중복 제거 회귀 ────────────────── */
{
  const html = withGroup('taiga', 'RhyZyGy');
  ok(eq(labelsOf(html), ['RhyZyGy']), '3-1 단일 유닛은 1개', JSON.stringify(labelsOf(html)));
  ok(tagCount(html) === 1, '3-2 단일 유닛 중복 없음', tagCount(html));
  ok(html.includes('data-unit="rhyzygy"'), '3-3 RhyZyGy 링크 버튼', html);
}

/* ── 4. 여러 유닛 나열 ───────────────────────────────────────────────── */
{
  const html = withGroup('taiga', 'RhyZyGy · ChroNoiR');
  ok(eq(labelsOf(html), ['RhyZyGy', 'ChroNoiR']), '4-1 두 유닛 각 1번', JSON.stringify(labelsOf(html)));
  ok(tagCount(html) === 2, '4-2 배지 총 2개', tagCount(html));
  ok(!html.includes('RhyZyGy · ChroNoiR'), '4-3 통문자열 배지 없음', html);
}

/* ── 5. 매칭 없는 공백 포함 이름은 통째로 이름표 하나 ───────────────── */
{
  const html = withGroup('sunny', 'ATELIER FLOS');
  ok(eq(labelsOf(html), ['ATELIER FLOS']), '5-1 공백 포함 이름 통째로', JSON.stringify(labelsOf(html)));
  ok(html.includes('<span class="unit-tag">ATELIER FLOS</span>') && !html.includes('data-unit='), '5-2 링크 버튼 아님', html);
}

/* ── 6. 같은 토큰을 반복해도 한 번만 ────────────────────────────────── */
{
  const html = withGroup('nagisatrout', 'Speciale · Speciale');
  ok(eq(labelsOf(html), ['Speciale']) && tagCount(html) === 1, '6-1 반복 토큰 중복 제거', JSON.stringify(labelsOf(html)));
}

/* ── 7. 그룹 없는 채널의 카탈로그 기본 유닛 유지(하루 ROF-MAO·VΔLZ) ── */
{
  const html = unitTagHtml('haru');
  ok(eq(labelsOf(html).slice().sort(), ['ROF-MAO', 'VΔLZ']), '7-1 하루 기본 유닛 두 개', JSON.stringify(labelsOf(html)));
  ok(tagCount(html) === 2, '7-2 기본 유닛 중복 없음', tagCount(html));
}

/* ── 8. 유닛 채널 자신은 자기 배지를 달지 않는다 ────────────────────── */
{
  const html = unitTagHtml('speciale');
  ok(labelsOf(html).length === 0, '8-1 Speciale 채널 자기 배지 없음', JSON.stringify(labelsOf(html)));
  const htmlSelf = withGroup('speciale', 'Speciale');
  ok(labelsOf(htmlSelf).length === 0, '8-2 자기 이름을 그룹으로 넣어도 자기 배지 없음', JSON.stringify(labelsOf(htmlSelf)));
}

if (fail.length) {
  console.error(`\n유닛 배지 테스트 실패 ${fail.length}건 / 통과 ${pass}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`유닛 배지 테스트 통과 ${pass}건`);
