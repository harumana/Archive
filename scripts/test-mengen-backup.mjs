/**
 * 멘겐 백업 목록(data/mengen-backup.json) 읽기·정규화 테스트.
 *
 * 요약 맨 위에 `[멘겐 재생]`·`[다시 보기]` 링크가 붙은 백업 완료 건만 들어 있고
 * (요약만 있는 멘겐 방송 제외), 멤버별 건수·최신순이 맞는지 확인한다.
 *
 * Run: npm test  (node scripts/test-mengen-backup.mjs)
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJSON = rel => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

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
  body: stubEl(), documentElement: stubEl(), head: stubEl(),
};
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const LS = new Map();
globalThis.localStorage = {
  getItem: k => (LS.has(k) ? LS.get(k) : null),
  setItem: (k, v) => { LS.set(k, String(v)); },
  removeItem: k => { LS.delete(k); },
  key: i => Array.from(LS.keys())[i] ?? null,
  get length() { return LS.size; },
};
globalThis.fetch = (u) => {
  const s = String(u);
  if (s.includes('mengen-backup.json')) return Promise.resolve({ ok: true, json: () => Promise.resolve(readJSON('data/mengen-backup.json')) });
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};

const M = await import('../src/services/mengen-backup.js');

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}

/* 1. 정규화 — 잘못된 행 거르기·중복 id 하나만·최신순 */
const norm = M.normalizeMengenBackup({ items: [
  { id: 'OLDROWaaaaa', ch: 'mana', date: '2026-01-02', time: '10:00', url: 'https://www.dailymotion.com/video/old' },
  { id: 'NEWROWbbbbb', ch: 'reo', date: '2026-12-25', time: '21:03', url: 'https://www.dailymotion.com/video/new', updatedAt: '2026-12-28T16:30:00+09:00' },
  { id: 'NEWROWbbbbb', ch: 'reo', date: '2026-12-25', time: '21:03', url: 'https://www.dailymotion.com/video/dup' },
  { id: 'BADURLccccc', ch: 'reo', date: '2026-12-26', url: 'http://insecure.example/x' },
  { id: 'NOURLdddddd', ch: 'reo', date: '2026-12-26' },
  { id: '', url: 'https://example.com/x' },
  null,
] });
ok(norm.items.length === 2, '정규화: 유효한 https 항목 2건만', norm.items.length);
ok(norm.items[0].id === 'NEWROWbbbbb' && norm.items[1].id === 'OLDROWaaaaa', '정규화: 날짜 최신순', norm.items.map(x => x.id));
ok(norm.items[0].time === '21:03' && norm.items[0].url.endsWith('/new'), '정규화: 중복 id 는 첫 항목 유지');
ok(norm.items[0].updatedAt === '2026-12-28T16:30:00+09:00', '정규화: updatedAt(백업일) 유지', norm.items[0].updatedAt);
ok(norm.items[1].updatedAt === '', '정규화: updatedAt 없으면 빈 문자열');

/* 2. 멤버별 건수 — 많은 순 */
const mc = M.backupMemberCounts([{ ch: 'haru' }, { ch: 'reo' }, { ch: 'reo' }, { ch: 'haru' }, { ch: 'reo' }, { ch: '' }]);
ok(mc.length === 2 && mc[0].id === 'reo' && mc[0].count === 3 && mc[1].id === 'haru' && mc[1].count === 2,
  '멤버별 건수: 많은 순', mc);

/* 3. 실제 데이터 파일 — 백업 완료 25건, 멤버 6명(마나4·하루5·타이가3·레오9·리지지2·팍투르즈2) */
ok(M.mengenBackupReady() === false, '로드 전에는 준비 안 됨');
await M.loadMengenBackup();
const items = M.mengenBackupItems();
ok(M.mengenBackupReady() === true, '로드 후 준비됨');
ok(items.length === 25, '실데이터: 멘겐 백업 25건', items.length);
const counts = Object.fromEntries(M.backupMemberCounts(items).map(x => [x.id, x.count]));
ok(counts.mana === 4 && counts.haru === 5 && counts.taiga === 3 && counts.reo === 9 && counts.rhyzygy === 2 && counts.facs === 2,
  '실데이터: 멤버별 건수', counts);
ok(items[0].id === 'GP8DrtCpr0E' && /^https:\/\//.test(items[0].url), '실데이터: 최신 백업이 맨 앞 + https 재생 링크', items[0]);
ok(items.every(x => x.url && x.id && x.date), '실데이터: 모든 행에 id·날짜·재생 링크');
ok(items.every(x => /^\d{4}-\d{2}-\d{2}T/.test(x.updatedAt || '')), '실데이터: 모든 행에 updatedAt(백업일)', items.filter(x => !x.updatedAt).map(x => x.id));

if (fail.length) {
  console.error(`mengen-backup tests FAILED: ${fail.length} failed, ${pass} passed`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`mengen-backup tests passed: ${pass}`);
