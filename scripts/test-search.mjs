/**
 * 곡 검색 읽기 테스트 — 한자 곡명이 한국어 한자음·일본어 독음으로도 걸리는지.
 *
 * Run: npm test  (node scripts/test-search.mjs)
 *
 * data/setlist-search-index.json 은 data/setlists.json 의 모든 고유 곡명·원곡명
 * (한자·가나)에 한국어 한자음과 일본어 독음을 붙인 인덱스다. 세트리스트 카드의
 * 검색 hay 에 이 읽기를 덧붙이므로, 平行線 은 `평행선`·`헤이코센`·`헤이코우센`·
 * `へいこうせん` 어느 쪽으로 쳐도 걸려야 한다.
 */
import fs from 'node:fs';

/* ── 브라우저 없이 services/search.js 를 불러오기 위한 최소 스텁 ── */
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
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, key() { return null; }, length: 0 };
globalThis.fetch = (u) => {
  if (String(u).includes('data/search-synonyms.json')) {
    const txt = fs.readFileSync(new URL('../data/search-synonyms.json', import.meta.url), 'utf8');
    return Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(txt)) });
  }
  return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
};

const { applySongSearchIndex, hashtagQuery, hitSearch, searchTermsCached, songReadingHay, songIndexLoaded, songTitlesMatching, loadSearchSynonyms } =
  await import('../src/services/search.js');

const INDEX = JSON.parse(fs.readFileSync(new URL('../data/setlist-search-index.json', import.meta.url), 'utf8'));
const SETLISTS = JSON.parse(fs.readFileSync(new URL('../data/setlists.json', import.meta.url), 'utf8'));

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

/* ── 인덱스 로드 ─────────────────────────────── */
applySongSearchIndex(INDEX);
ok(songIndexLoaded(), '인덱스 로드');
ok(INDEX.rows.length > 4000, '인덱스 항목 수', String(INDEX.rows.length));

/* 카드 검색 hay 와 같은 모양 — 제목·원곡 + 읽기 */
const hay = (title, orig) => [title, orig || '', songReadingHay(title), songReadingHay(orig)].join(' ');
const hit = (q, title, orig) => hitSearch(hay(title, orig), searchTermsCached(q));

/* ── `#태그` 검색 파싱 (v2.3.4) — `#` 시작이면 태그 이름, `#`만이면 빈 문자열(방어), 아니면 null ── */
{
  ok(hashtagQuery('ASMR') === null && hashtagQuery('朝活') === null && hashtagQuery('') === null && hashtagQuery(null) === null,
    '# 없는 검색어 → null', JSON.stringify(hashtagQuery('ASMR')));
  ok(hashtagQuery('#ASMR') === 'ASMR' && hashtagQuery('#기념') === '기념' && hashtagQuery('#朝活') === '朝活' && hashtagQuery('#멘겐') === '멘겐',
    '#태그 → 태그 이름', String(hashtagQuery('#ASMR')));
  ok(hashtagQuery('#asmr') === 'asmr' && hashtagQuery('  #  ASMR  ') === 'ASMR' && hashtagQuery('＃朝活') === '朝活' && hashtagQuery('##기념') === '기념',
    '# 앞뒤 공백·전각·반복 기호 처리', JSON.stringify(hashtagQuery('  #  ASMR  ')));
  ok(hashtagQuery('#') === '' && hashtagQuery('#   ') === '' && hashtagQuery('＃') === '', '#만 입력 → 빈 문자열(방어)', JSON.stringify(hashtagQuery('#')));
}

/* ── 태그 검색 동의어 (v2.3.1) — search.js 기본 묶음 → data/search-synonyms.json 둘 다 ── */
{
  ok(searchTermsCached('도츠마치').includes('凸待ち') && searchTermsCached('도츠마치').includes('역도츠'), '기본 동의어: 도츠마치 → 凸待ち·역도츠', JSON.stringify(searchTermsCached('도츠마치')));
  ok(searchTermsCached('라디오').includes('ラジオ') && searchTermsCached('라디오').includes('radio'), '기본 동의어: 라디오 → ラジオ·radio');
  ok(searchTermsCached('기념').includes('記念') && searchTermsCached('기념').includes('생일') && searchTermsCached('기념').includes('3d'), '기본 동의어: 기념 → 記念·생일·3D', JSON.stringify(searchTermsCached('기념')));
  ok(searchTermsCached('asmr').includes('バイノーラル'), '기본 동의어: asmr → バイノーラル');
  ok(searchTermsCached('우타와쿠').includes('歌枠') && searchTermsCached('노래방').includes('歌枠'), '기본 동의어: 우타와쿠·노래방 → 歌枠');
  ok(searchTermsCached('탄키가타리').includes('弾き語り') && searchTermsCached('기타').includes('弾き語り'), '기본 동의어: 탄키가타리·기타 → 弾き語り');
  ok(searchTermsCached('우탓테미타').includes('歌ってみた') && searchTermsCached('커버').includes('歌ってみた'), '기본 동의어: 우탓테미타·커버 → 歌ってみた');
  ok(searchTermsCached('대회').includes('大会') && searchTermsCached('커스텀').includes('カスタム') && searchTermsCached('스크림').includes('スクリム'), '기본 동의어: 대회·커스텀·스크림 → 大会·カスタム·スクリム');
  ok(searchTermsCached('오프합방').includes('オフコラボ') && searchTermsCached('오프콜라보').includes('オフコラボ'), '기본 동의어: 오프합방·오프콜라보 → オフコラボ');
  ok(searchTermsCached('모동숲').includes('あつ森') && searchTermsCached('동물의숲').includes('あつ森') && searchTermsCached('あつ森').includes('모여봐요동물의숲'), '기본 동의어: あつ森·동물의숲·모동숲');
  ok(searchTermsCached('トモコレ').includes('トモダチコレクション') && searchTermsCached('スタレ').includes('崩壊：スターレイル') && searchTermsCached('マリカ8DX').includes('マリオカート8dx'), '기본 동의어: 줄임말 トモコレ·スタレ·マリカ8DX');
  ok(searchTermsCached('マリカW').includes('マリオカートワールド') && searchTermsCached('時オカ').includes('ゼルダの伝説時のオカリナ') && searchTermsCached('ジャンボリー').includes('スーパーマリオパーティジャンボリー'), '기본 동의어: 줄임말 マリカW·時オカ·ジャンボリー');
}
await loadSearchSynonyms();
{
  ok(searchTermsCached('도츠마치').includes('凸待ち') && searchTermsCached('도츠마치').includes('역도츠'), 'JSON 동의어: 도츠마치 → 凸待ち·역도츠', JSON.stringify(searchTermsCached('도츠마치')));
  ok(searchTermsCached('역도츠').includes('逆凸'), 'JSON 동의어: 역도츠 → 逆凸');
  ok(searchTermsCached('라디오').includes('レディオ') && searchTermsCached('radio').includes('ラジオ'), 'JSON 동의어: 라디오/radio');
  ok(searchTermsCached('기념').includes('記念') && searchTermsCached('생일').includes('誕生日') && searchTermsCached('신규의상').includes('新衣装') && searchTermsCached('周年').includes('기념'), 'JSON 동의어: 기념·生誕祭·誕生日·생일·新衣装·3D', JSON.stringify(searchTermsCached('기념')));
  ok(searchTermsCached('asmr').includes('バイノーラル') && searchTermsCached('囁き').includes('asmr'), 'JSON 동의어: ASMR');
  ok(searchTermsCached('우타와쿠').includes('歌枠') && searchTermsCached('노래방').includes('歌枠') && searchTermsCached('歌枠').includes('노래방') && searchTermsCached('歌枠').includes('カラオケ'), 'JSON 동의어: 우타와쿠·歌枠·노래방', JSON.stringify(searchTermsCached('우타와쿠')));
  ok(searchTermsCached('탄키가타리').includes('弾き語り') && searchTermsCached('기타').includes('弾き語り') && searchTermsCached('弾き語り').includes('기타'), 'JSON 동의어: 탄키가타리·弾き語り·기타', JSON.stringify(searchTermsCached('탄키가타리')));
  ok(searchTermsCached('우탓테미타').includes('歌ってみた') && searchTermsCached('커버').includes('歌ってみた') && searchTermsCached('歌ってみた').includes('officialmv'), 'JSON 동의어: 우탓테미타·歌ってみた·커버', JSON.stringify(searchTermsCached('우탓테미타')));
  ok(searchTermsCached('대회').includes('大会') && searchTermsCached('커스텀').includes('カスタム') && searchTermsCached('스크림').includes('スクリム') && searchTermsCached('大会').includes('대회'), 'JSON 동의어: 대회·大会·커스텀·カスタム·스크림·スクリム', JSON.stringify(searchTermsCached('대회')));
  ok(searchTermsCached('오프합방').includes('オフコラボ') && searchTermsCached('오프콜라보').includes('オフコラボ') && searchTermsCached('オフコラボ').includes('오프합방'), 'JSON 동의어: 오프합방·오프콜라보·オフコラボ', JSON.stringify(searchTermsCached('오프합방')));
  ok(searchTermsCached('모동숲').includes('あつ森') && searchTermsCached('동물의숲').includes('あつ森') && searchTermsCached('あつ森').includes('모여봐요동물의숲') && searchTermsCached('동숲').includes('どうぶつの森'), 'JSON 동의어: あつ森·どうぶつの森·동숲·모동숲·동물의숲·모여봐요동물의숲', JSON.stringify(searchTermsCached('모동숲')));
  ok(searchTermsCached('トモコレ').includes('トモダチコレクション') && searchTermsCached('トモダチコレクション').includes('トモコレ') && searchTermsCached('スタレ').includes('崩壊：スターレイル') && searchTermsCached('崩壊：スターレイル').includes('スタレ'), 'JSON 동의어: トモコレ·スタレ ↔ 原題', JSON.stringify(searchTermsCached('トモコレ')));
  ok(searchTermsCached('マリカ8DX').includes('マリオカート8dx') && searchTermsCached('マリオカート 8DX').includes('マリカ8dx') && searchTermsCached('マリカW').includes('マリオカートワールド') && searchTermsCached('マリオカートワールド').includes('マリカw'), 'JSON 동의어: マリカ8DX·マリカW ↔ 原題', JSON.stringify(searchTermsCached('マリカW')));
  ok(searchTermsCached('時オカ').includes('ゼルダの伝説時のオカリナ') && searchTermsCached('ゼルダの伝説 時のオカリナ').includes('時オカ') && searchTermsCached('ジャンボリー').includes('スーパーマリオパーティジャンボリー') && searchTermsCached('スーパーマリオパーティ ジャンボリー').includes('ジャンボリー'), 'JSON 동의어: 時オカ·ジャンボリー ↔ 原題', JSON.stringify(searchTermsCached('ジャンボリー')));
  /* 실제 검색 — 태그 이름으로 찾으면 그 태그가 붙은 방송 hay 가 걸린다 */
  ok(hit('도츠마치', '【凸待ち】だれか来て', ''), '도츠마치 검색 → 凸待ち 제목 동의어 매칭');
  ok(hit('기념', '【歌枠】3周年記念歌枠', ''), '기념 검색 → 記念 제목');
  ok(!hit('도츠마치', '【歌枠】普通의 노래', ''), '도츠마치 검색 오탐 없음');
}

/* ── 핵심 케이스 ─────────────────────────────── */
const CASES = [
  ['평행선', '平行線'], ['헤이코센', '平行線'], ['헤이코우센', '平行線'], ['へいこうせん', '平行線'],
  ['평행', '平行線'], ['平行線', '平行線'],
  ['수평선', '水平線'], ['잔혹한 천사의 테제', '残酷な天使のテーゼ'], ['잔코쿠나텐시노테제', '残酷な天使のテーゼ'],
  ['밤에 달리다', '夜に駆ける'], ['요루니카케루', '夜に駆ける'],
  ['괴수의 하나우타', '怪獣の花唄'], ['만찬가', '晩餐歌'], ['군청', '群青'], ['봄을 알리다', '春を告げる'],
  ['카나데', '奏'], ['카에데', '楓'], ['백일', '白日'], ['감전', '感電'], ['꽃에 망령', '花に亡霊'],
  ['파랑과 여름', '青と夏'], ['점묘의 노래', '点描の唄'], ['쏘아올린 불꽃', '打上花火'], ['홍련화', '紅蓮華'],
  ['구렌게', '紅蓮華'], ['불꽃', '炎'], ['회회기담', '廻廻奇譚'], ['신시대', '新時代'], ['오도리코', '踊り子'],
  ['사랑을 전하고 싶다든가', '愛を伝えたいだとか'], ['마법의 융단', '魔法の絨毯'], ['벚꽃', '桜'], ['눈의 꽃', '雪の華'],
  ['천본앵', '千本桜'], ['메리골드', 'マリーゴールド'], ['레몬', 'Lemon'], ['아이돌', 'アイドル'],
  /* 나루(릴레이) 한국어 의역 제목 — work/naru-setlist-ko.json 병합분 */
  ['밤을 달리다', '夜に駆ける'], ['괴물', '怪物'], ['축복', '祝福'], ['용자', '勇者'],
  ['벚꽃비', '桜ノ雨 / Sakura no Ame'], ['꿈등롱', '夢灯籠 / Dream Lantern']
];
CASES.forEach(([q, title]) => ok(hit(q, title, ''), `${q} → ${title}`));

/* 세트리스트 카드가 실제로 쓰는 경로 — 검색어에 걸린 곡명 집합 */
ok(songTitlesMatching('평행선').has('平行線'), '곡명 집합: 평행선');
ok(songTitlesMatching('헤이코센').has('平行線'), '곡명 집합: 헤이코센');
ok(songTitlesMatching('헤이코우센').has('平行線'), '곡명 집합: 헤이코우센');
ok(songTitlesMatching('へいこうせん').has('平行線'), '곡명 집합: 가나 검색어');
ok(songTitlesMatching('잔혹한 천사의 테제').has('残酷な天使のテーゼ'), '곡명 집합: 한국어 의역');
ok(songTitlesMatching('요네즈 켄시').has('米津玄師'), '아티스트 집합: 요네즈 켄시');
ok(!songTitlesMatching('평행선').has('水平線'), '곡명 집합: 오탐 없음');

/* 원곡 아티스트명 */
ok(hit('요네즈 켄시', '', '米津玄師'), '요네즈 켄시 → 米津玄師');
ok(hit('요네즈켄시', '', '米津玄師'), '요네즈켄시 → 米津玄師');
ok(hit('よねづけんし', '', '米津玄師'), 'よねづけんし → 米津玄師');
ok(hit('みずきなな', '', '水樹奈々'), 'みずきなな → 水樹奈々');

/* 한자 그대로·가나 그대로도 계속 걸린다 */
ok(hit('残酷', '残酷な天使のテーゼ', ''), '한자 부분 검색 유지');
ok(hit('ざんこく', '残酷な天使のテーゼ', ''), '가나 검색 유지');
ok(hit('pure heart', '1/3の純情な感情 / 1/3 Pure Heart Emotion', ''), '로마자 검색 유지');

/* 걸리면 안 되는 것 */
ok(!hit('평행선', '夜に駆ける', ''), '다른 곡은 안 걸림');
ok(!hit('요네즈 켄시', '夜に駆ける', ''), '다른 아티스트는 안 걸림');
ok(!hit('헤이코센', '水平線', ''), '비슷한 독음 오탐 없음');

/* ── 전수 검사: setlists.json 의 모든 한자 곡명·아티스트 ───── */
const KANJI = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const titles = new Set();
const artists = new Set();
Object.values(SETLISTS.videos || {}).forEach(list => (list || []).forEach(s => {
  const t = String((s && s.title) || '').trim();
  const o = String((s && s.orig) || '').trim();
  if (t) titles.add(t);
  if (o) artists.add(o);
}));
const kanjiTitles = [...titles].filter(t => KANJI.test(t));
const kanjiArtists = [...artists].filter(a => KANJI.test(a));
const noKo = kanjiTitles.filter(t => !songReadingHay(t));
const noReadingForOrig = kanjiArtists.filter(a => !songReadingHay(a));
ok(noKo.length === 0, '한자 곡명 전곡 읽기 인덱스', noKo.slice(0, 5).join(', '));
ok(noReadingForOrig.length === 0, '한자 아티스트 전체 읽기 인덱스', noReadingForOrig.slice(0, 5).join(', '));

/* 인덱스만으로 실제 검색이 되는지 — 한자 곡명마다 한국어 읽기 토큰으로 자기 자신이 걸려야 한다 */
const rowOf = new Map(INDEX.rows.map(r => [r[0], r]));
const misses = [];
for (const t of kanjiTitles) {
  const row = rowOf.get(t);
  if (!row) { misses.push(t + ' (행 없음)'); continue; }
  const koTokens = String(row[1] || '').split(/\s+/).filter(Boolean);
  if (!koTokens.length) { misses.push(t + ' (한국어 읽기 없음)'); continue; }
  const first = koTokens[0];
  if (!hit(first, t, '')) misses.push(`${first} → ${t}`);
}
ok(misses.length === 0, '한자 곡명 전곡 한국어 읽기로 검색', misses.slice(0, 8).join(' / '));

/* 같은 검사를 카드가 쓰는 곡명 집합 경로로도 */
const setMisses = kanjiTitles.filter(t => {
  const row = rowOf.get(t);
  const token = String((row && row[1]) || '').split(/\s+/).filter(Boolean)[0];
  return !token || !songTitlesMatching(token).has(t);
});
ok(setMisses.length === 0, '한자 곡명 전곡 곡명 집합으로 검색', setMisses.slice(0, 8).join(' / '));

/* ── 나루 한국어 제목 목록이 전부 인덱스에 들어갔는지 ── */
const NARU_ALL = JSON.parse(fs.readFileSync(new URL('../data/setlist-ko-titles-full.json', import.meta.url), 'utf8'));
const NARU = Array.isArray(NARU_ALL.songs) ? NARU_ALL.songs : [];
const naruMiss = [];
NARU.forEach(e => {
  const ja = String((e && e.ja) || '').trim();
  const kos = [String((e && e.ko) || '').trim(), ...((e && e.aliases) || []).map(k => String(k || '').trim())].filter(Boolean);
  if (!ja || !kos.length) return;
  const row = rowOf.get(ja);
  if (!row) { naruMiss.push(ja + ' (행 없음)'); return; }
  const flat = String(row[1] || '').toLowerCase().replace(/\s+/g, '');
  for (const ko of kos) {
    if (flat.indexOf(ko.toLowerCase().replace(/\s+/g, '')) < 0) naruMiss.push(`${ko} ⊄ ${ja}`);
  }
});
ok(naruMiss.length === 0, '나루 한국어 제목 전곡 병합', naruMiss.slice(0, 6).join(' / '));
ok(NARU.length >= 3500, '나루 목록 크기', String(NARU.length));

/* 읽기 없는 곡(가나·영문만)도 원문으로는 그대로 걸린다 */
ok(hit('残酷な天使のテーゼ', '残酷な天使のテーゼ', ''), '가나 혼합 원문 검색');

/* ── 결과 ─────────────────────────────── */
if (fail.length) {
  console.error('FAILED');
  fail.forEach(f => console.error('  ' + f));
  process.exit(1);
}
console.log(`search readings ok — ${pass} checks, 한자 곡명 ${kanjiTitles.length} · 아티스트 ${kanjiArtists.length}`);
