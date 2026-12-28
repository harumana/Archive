/**
 * 요약 테스트 — 일정(예고·직접 추가)의 `it.summary` 는 일정 메모이므로 방송 요약으로
 * 세지 않는다. 달력 초록 점·리스트 요약 배지·요약 필터에 잡히지 않아야 한다.
 *
 * Run: npm test  (node scripts/test-summary.mjs)
 */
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
globalThis.fetch = () => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });

const { loadSummaries, summaryText, summaryPreviewText, hasSummary, hasPublicSummary, loadPublicSummaryIndex, ensurePublicSummary, publicSummaryRec, itemTitle } = await import('../src/services/summaries.js');
const { summarySectionHtml } = await import('../src/features/summary.js');
const { S } = await import('../src/core/store.js');
const { quoteEdgeColors } = await import('../src/core/utils/color.js');

/* 테스트 채널 — 유닛(리지지)·기본(팍툴즈)·사용자 지정 색 커스텀 채널 */
S.chMap.rhyzygy = { id: 'rhyzygy', name: '리지지', color: '#E4D571' };
S.chMap.facs = { id: 'facs', name: '팍툴즈', color: '#FFBDC2' };
S.chMap.cc_quote = { id: 'cc_quote', name: '커스텀', color: '#FFFFFF', custom: true };

let pass = 0;
const fail = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fail.push(name + (extra ? ' — ' + extra : ''));
}

const sched = { id: 'sched_20261227_0230_mana', ch: 'mana', date: '2026-12-27', time: '02:30',
  title: '24시간 라디오 릴레이 【리토와 마나는 떠들고 싶어!】', summary: '02:30~04:30 마나 × 우사미 리토', isSchedule: true };
const custom = { id: 'custom_ev_1', date: '2026-12-27', title: '직접 추가', summary: '일정 메모', isCustom: true };
const normal = { id: 'yt_normal', ch: 'mana', date: '2026-12-27', title: '일반 방송', summary: '원래 요약 텍스트' };

loadSummaries();
ok(summaryText(sched) === '', '일정 예고: it.summary 를 방송 요약으로 세지 않음', summaryText(sched));
ok(summaryText(custom) === '', '직접 추가 일정: it.summary 를 방송 요약으로 세지 않음', summaryText(custom));
ok(summaryText(normal) === '원래 요약 텍스트', '일반 방송: it.summary 유지', summaryText(normal));
ok(summaryText(null) === '', 'null 안전');

/* 일정에 사용자가 직접 방송 요약을 입력한 경우는 그대로 나와야 한다 */
LS.set('summary_sched_20261227_0230_mana', JSON.stringify({ text: '직접 입력한 방송 요약', updatedAt: '2026-12-18T00:00:00Z', source: 'paste' }));
loadSummaries();
ok(summaryText(sched) === '직접 입력한 방송 요약', '일정: 직접 입력한 방송 요약은 표시', summaryText(sched));

/* 상세 요약 편집창이 일정 메모를 요약 초기값·되돌리기 대상으로 쓰지 않는지 */
const schedHtml = summarySectionHtml(sched);
ok(!schedHtml.includes('02:30~04:30 마나 × 우사미 리토'), '일정 상세 편집창에 일정 메모가 요약 초기값으로 안 들어감');
ok(schedHtml.includes('지우기') && !schedHtml.includes('원래 요약으로'), '일정: 되돌리기 버튼이 아니라 지우기', '');
const customHtml = summarySectionHtml(custom);
ok(customHtml.includes('일정 메모') && customHtml.includes('<h4>메모</h4>'), '직접 추가 일정: 메모 칸으로만 표시');
ok(!customHtml.includes('sumEditBtn') && !customHtml.includes('원래 요약으로'), '직접 추가 일정: 방송 요약 편집 UI 없음');

const normalHtml = summarySectionHtml(normal);
ok(normalHtml.includes('원래 요약 텍스트'), '일반 방송: 원래 요약이 편집창에 유지');
const normalRec = { id: 'yt_normal2', ch: 'mana', date: '2026-12-27', title: '일반 방송2', summary: '원래 요약2' };
LS.set('summary_yt_normal2', JSON.stringify({ text: '내가 고친 요약', updatedAt: '2026-12-18T00:00:00Z', source: 'paste' }));
loadSummaries();
const normalRecHtml = summarySectionHtml(normalRec);
ok(normalRecHtml.includes('원래 요약으로'), '일반 방송: 원래 요약이 있으면 되돌리기 가능');
const schedRecHtml = summarySectionHtml(sched);
ok(schedRecHtml.includes('지우기') && !schedRecHtml.includes('원래 요약으로'), '일정: 요약을 직접 입력해도 되돌리기 대상 없음');

/* 공용 요약 — 인덱스는 부팅 때 한 번, 본문은 상세를 열 때 지연 로딩 */
const pub = { id: 'ytPubl1cAAA', ch: 'mana', date: '2026-12-19', title: '원문 제목' };
const pubLocal = { id: 'ytLocal1111', ch: 'mana', date: '2026-12-19', title: '로컬 우선' };
const fetched = [];
globalThis.fetch = (url) => {
  fetched.push(String(url));
  if (String(url) === 'data/summaries/index.json') {
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([pub.id, pubLocal.id]) });
  }
  if (String(url) === 'data/summaries/ytPubl1cAAA.json') {
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({
      ch: 'mana', date: '2026-12-19', title: '원문 제목', koTitle: '한글 공용 제목',
      text: '[한줄 요약]\n공용 요약 본문이다.', quotes: ['「テスト」 — 테스트'],
      updatedAt: '2026-12-20T00:00:00+09:00', source: 'pickle'
    }) });
  }
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};
ok(hasSummary(pub) === false, '공용 인덱스 전에는 요약 없음');
await loadPublicSummaryIndex();
ok(hasPublicSummary(pub.id) === true, '공용 인덱스 로드');
ok(hasSummary(pub) === true, '본문 없이 인덱스만으로 요약 있음(초록 점)');
ok(summaryText(pub) === '', '지연 로딩 전 본문은 비어 있음', summaryText(pub));
ok(itemTitle(pub) === '원문 제목', '지연 로딩 전에는 원제 표시', itemTitle(pub));
const pubBefore = summarySectionHtml(pub);
ok(pubBefore.includes('공용 요약을 불러오는 중'), '상세 요약칸에 로딩 문구');
ok(!hasSummary({ id: pub.id, isSchedule: true }), '일정에는 공용 id 가 겹쳐도 요약으로 안 셈');
await ensurePublicSummary(pub.id);
ok(summaryText(pub) === '[한줄 요약]\n공용 요약 본문이다.', '상세 열면 공용 본문 로드', summaryText(pub));
ok(itemTitle(pub) === '한글 공용 제목', '로드 후 공용 koTitle 사용', itemTitle(pub));
ok(!!publicSummaryRec(pub.id), '메모리 캐시 보관');
const pubAfter = summarySectionHtml(pub);
ok(pubAfter.includes('공용 요약 본문이다.'), '상세 요약칸에 공용 본문 표시');
ok(!pubAfter.includes('sumClear'), '로컬 기록 없는 공용 요약에는 지우기 버튼 없음');
const before = fetched.filter(u => u.includes('ytPubl1cAAA')).length;
await ensurePublicSummary(pub.id);
ok(fetched.filter(u => u.includes('ytPubl1cAAA')).length === before, '두 번째 호출은 메모리 캐시');

/* 로컬(내가 고친) 요약이 있으면 공용보다 우선 */
LS.set('summary_ytLocal1111', JSON.stringify({ text: '내가 고친 요약', updatedAt: '2026-12-19T00:00:00+09:00', source: 'paste', koTitle: '내 제목' }));
loadSummaries();
ok(summaryText(pubLocal) === '내가 고친 요약', '로컬 요약 우선');
ok(itemTitle(pubLocal) === '내 제목', '로컬 koTitle 우선');
ok(hasSummary(pubLocal) === true, '로컬 요약 있음');

/* 공용 요약의 quotes 배열(본문 밖 어록) — 채널 색 어록 박스로 표시 */
ok((pubAfter.match(/class="q-item"/g) || []).length === 1, '공용 요약 quotes 배열도 어록 박스로 표시');
ok(pubAfter.includes('<div class="q-ja">「テスト」</div>') && pubAfter.includes('<div class="q-ko">테스트</div>'), '문자열 quotes 는 원문·번역 쌍으로 나뉨');

/* [어록·하이라이트] 불릿 — 어록 섹션 안의 줄만 .q-item, 일반 불릿·뒤 텍스트는 그대로 */
const quoteSum = '[한줄 요약]\n줄 요약.\n\n[상세 내용]\n• 일반 요약 불릿은 어록이 아니다.\n\n[어록·하이라이트]\n• "첫 번째 어록"\n• "두 번째 어록"\n\n방송일: 2026-12-20 (KST)';
LS.set('summary_ytQuoteSec1', JSON.stringify({ text: quoteSum, updatedAt: '2026-12-20T00:00:00+09:00', source: 'paste' }));
loadSummaries();
const qh = summarySectionHtml({ id: 'ytQuoteSec1', ch: 'rhyzygy', date: '2026-12-20', title: '어록' });
const rhyEdge = quoteEdgeColors('#E4D571');
ok((qh.match(/class="q-item"/g) || []).length === 2, '[어록·하이라이트] 불릿 두 줄이 어록 박스', String((qh.match(/class="q-item"/g) || []).length));
ok(qh.includes(`--q-edge:${rhyEdge.light};--q-edge-dark:${rhyEdge.dark}`), '유닛 채널 색이 어록 박스 --q-edge/--q-edge-dark 로 전달');
ok(qh.includes('<div class="q-line">&quot;첫 번째 어록&quot;</div>'), '불릿 기호만 떼고 인용문은 남음');
ok(!/q-(?:line|ko)">[^<]*일반 요약 불릿/.test(qh), '일반 요약 불릿은 어록 박스로 안 감');
ok(qh.includes('<p class="sum-text">방송일: 2026-12-20 (KST)</p>'), '어록 블록 뒤 빈 줄 다음 줄은 일반 텍스트');

/* │ 줄 · - 대시 불릿 · 따옴표로 시작하는 일반 인용문 줄 · [명언] 헤더 · 커스텀 채널 색 */
const quoteSum2 = '[어록]\n│ 「바 줄 어록」\n\n[명언]\n- "대시 어록"\n"따옴표 어록"\n';
LS.set('summary_ytQuoteSec2', JSON.stringify({ text: quoteSum2, updatedAt: '2026-12-20T00:00:00+09:00', source: 'paste' }));
loadSummaries();
const qh2 = summarySectionHtml({ id: 'ytQuoteSec2', ch: 'cc_quote', date: '2026-12-20', title: '어록2' });
const ccEdge = quoteEdgeColors('#FFFFFF');
ok((qh2.match(/class="q-item"/g) || []).length === 3, '│ 줄·대시 불릿·일반 인용문 줄 모두 어록 박스', String((qh2.match(/class="q-item"/g) || []).length));
ok(qh2.includes(`--q-edge:${ccEdge.light}`), '커스텀 채널 사용자 색 전달');
ok(ccEdge.light !== '#ffffff' && ccEdge.light !== '#f2f2f2', '하얀 사용자 색은 라이트 테마에서 보이게 보정', ccEdge.light);
ok(quoteEdgeColors('#000000').dark !== '#0d0d0d', '검은 사용자 색은 다크 테마에서 보이게 보정', quoteEdgeColors('#000000').dark);

/* 이전 형식 it.quotes — 문자열도 빈 박스로 두지 않고 원문·번역 쌍으로 */
const lq = summarySectionHtml({ id: 'ytLegacyQ1', ch: 'facs', status: 'done', date: '2026-12-19', title: '이전 어록',
  quotes: ['「사우나 갔더니 개운해」', '「テスト」 — 테스트', { ja: 'おはよう', ko: '좋은 아침' }] });
const facEdge = quoteEdgeColors('#FFBDC2');
ok((lq.match(/class="q-item"/g) || []).length === 3, 'it.quotes 문자열·객체 모두 어록 박스 3개');
ok(!/<div class="q-item"[^>]*><\/div>/.test(lq), 'it.quotes 문자열이 빈 박스로 남지 않음');
ok(lq.includes(`--q-edge:${facEdge.light};--q-edge-dark:${facEdge.dark}`), 'it.quotes 에도 채널 색 전달');
ok(lq.includes('<div class="q-ja">「テスト」</div><div class="q-ko">테스트</div>'), '문자열 어록이 원문·번역으로 나뉨');

/* 요약 본문 https URL → 탭 가능한 링크 (나머지 문자는 전부 이스케이프 유지) */
const linkSum = '[한줄 요약] 테스트 <img src=x onerror=alert(1)> 본문\n자세히 https://www.dailymotion.com/video/k4rH3ZfxQwoF5oO7YOq';
LS.set('summary_ytLink11111', JSON.stringify({ text: linkSum, updatedAt: '2026-12-28T20:00:00+09:00', source: 'pickle' }));
loadSummaries();
const lhSum = summarySectionHtml({ id: 'ytLink11111', ch: 'facs', date: '2026-12-25', title: '링크' });
ok(lhSum.includes('<a class="sum-link" href="https://www.dailymotion.com/video/k4rH3ZfxQwoF5oO7YOq" target="_blank" rel="noopener noreferrer">https://www.dailymotion.com/video/k4rH3ZfxQwoF5oO7YOq</a>'), '본문 https URL 을 새 탭 anchor 로 변환');
ok(lhSum.includes('&lt;img src=x onerror=alert(1)&gt;') && !lhSum.includes('<img'), 'URL 이 아닌 HTML 태그는 그대로 이스케이프(XSS 차단)');
ok(lhSum.includes('target="_blank" rel="noopener noreferrer"'), '외부 링크 새 탭·noopener noreferrer');

const punctSum = '자세히 https://example.com/a. 그리고 (https://example.com/b?x=1&y=2) 끝 javascript:alert(1)';
LS.set('summary_ytLink22222', JSON.stringify({ text: punctSum, updatedAt: '2026-12-28T20:00:00+09:00', source: 'paste' }));
loadSummaries();
const phSum = summarySectionHtml({ id: 'ytLink22222', ch: 'facs', date: '2026-12-25', title: '링크2' });
ok(phSum.includes('>https://example.com/a</a>. '), 'URL 끝 문장부호는 링크 밖으로 뺌');
ok(phSum.includes('href="https://example.com/b?x=1&amp;y=2"') && phSum.includes('</a>) 끝'), '괄호·&amp; 처리와 링크 뒤 닫는 괄호 유지');
ok((phSum.match(/<a /g) || []).length === 2, 'javascript: 스킴은 linkify 안 함', String((phSum.match(/<a /g) || []).length));

/* 멘겐 다시 보기 알약 버튼 — 맨 위 `[멘겐 재생] <url>` / `[다시 보기] <url>` 줄을
   헤더 우측 알약으로 빼고 본문·목록 미리보기에서는 숨긴다. */
const mengSum = '[멘겐 재생] https://www.dailymotion.com/video/k28K3uc9fD6WR1O801I\n[한줄 요약] 크리스마스 미니 노래 방송.\n[상세 내용]\n• 첫 곡.';
LS.set('summary_ytMeng11111', JSON.stringify({ text: mengSum, updatedAt: '2026-12-28T20:00:00+09:00', source: 'pickle' }));
loadSummaries();
const mengIt = { id: 'ytMeng11111', ch: 'reo', date: '2026-12-25', title: '멘겐' };
const mengHtml = summarySectionHtml(mengIt);
const mengView = mengHtml.split('id="sumEditBox"')[0];
ok(mengHtml.includes('<a class="sum-replay-pill" href="https://www.dailymotion.com/video/k28K3uc9fD6WR1O801I" target="_blank" rel="noopener noreferrer"'), '멘겐 재생 URL 을 헤더 알약 버튼으로 (새 탭·noopener noreferrer)', '');
ok(mengHtml.includes('sum-replay-pill') && mengHtml.includes('<svg') && mengHtml.includes('<span>다시 보기</span>'), '알약 버튼은 단색 SVG 삼각형 + 다시 보기 라벨');
const mengBody = (mengHtml.match(/<p class="sum-text">([\s\S]*?)<\/p>/) || [])[1] || '';
ok(mengBody.startsWith('[한줄 요약] 크리스마스 미니 노래 방송.') && !mengBody.includes('dailymotion') && !mengBody.includes('[멘겐 재생]'), '요약 본문 첫 줄이 재생 줄이 아닌 [한줄 요약] 부터', mengBody.slice(0, 60));
ok((mengView.match(/dailymotion\.com/g) || []).length === 1, '재생 URL 은 알약 href 한 곳에만 남음', String((mengView.match(/dailymotion\.com/g) || []).length));
ok(mengHtml.includes('[멘겐 재생] https://www.dailymotion.com/video/k28K3uc9fD6WR1O801I'), '편집창 원문에는 재생 줄이 그대로 남음');
ok(summaryPreviewText(mengIt) === '[한줄 요약] 크리스마스 미니 노래 방송.\n[상세 내용]\n• 첫 곡.', '목록 미리보기 텍스트에서도 재생 줄 숨김', JSON.stringify(summaryPreviewText(mengIt)));

LS.set('summary_ytMeng22222', JSON.stringify({ text: '[다시 보기] https://example.com/replay?a=1&b=2\n본문만', updatedAt: '2026-12-28T20:00:00+09:00', source: 'paste' }));
loadSummaries();
const replayAltHtml = summarySectionHtml({ id: 'ytMeng22222', ch: 'facs', date: '2026-12-25', title: '다시 보기' });
ok(replayAltHtml.includes('class="sum-replay-pill" href="https://example.com/replay?a=1&amp;b=2" target="_blank" rel="noopener noreferrer"'), '[다시 보기] 형식도 알약 버튼으로, URL & 이스케이프');
ok(replayAltHtml.includes('<p class="sum-text">본문만</p>') && !replayAltHtml.split('id="sumEditBox"')[0].includes('[다시 보기]'), '[다시 보기] 줄을 지우고 본문만 표시');

LS.set('summary_ytMeng33333', JSON.stringify({ text: '[멘겐 재생] javascript:alert(1)\n본문', updatedAt: '2026-12-28T20:00:00+09:00', source: 'paste' }));
loadSummaries();
const badSchemeHtml = summarySectionHtml({ id: 'ytMeng33333', ch: 'facs', date: '2026-12-25', title: '비정상 스킴' });
ok(!badSchemeHtml.includes('sum-replay-pill'), 'javascript: 스킴은 알약 버튼을 만들지 않음');
ok(badSchemeHtml.includes('[멘겐 재생] javascript:alert(1)') && !badSchemeHtml.includes('href="javascript:'), '비정상 스킴 줄은 추출하지 않고 평문 유지');

LS.set('summary_ytMeng44444', JSON.stringify({ text: '[한줄 요약] 본문\n[멘겐 재생] https://www.dailymotion.com/video/mid', updatedAt: '2026-12-28T20:00:00+09:00', source: 'paste' }));
loadSummaries();
const midReplayHtml = summarySectionHtml({ id: 'ytMeng44444', ch: 'facs', date: '2026-12-25', title: '중간 줄' });
ok(!midReplayHtml.includes('sum-replay-pill') && midReplayHtml.includes('[한줄 요약] 본문'), '맨 위가 아닌 재생 줄은 알약으로 빼지 않음');

const plainNoReplayHtml = summarySectionHtml({ id: 'ytPlainNoReplay', ch: 'facs', date: '2026-12-25', title: '일반', summary: '[한줄 요약] 일반 요약' });
ok(!plainNoReplayHtml.includes('sum-replay-pill') && plainNoReplayHtml.includes('일반 요약'), '재생 URL 없는 일반 요약은 그대로·알약 버튼 없음');
ok(plainNoReplayHtml.includes('class="sum-tool primary" id="sumEditBtn">요약 편집</button>') && plainNoReplayHtml.includes('sum-tools'), '기존 헤더 도구는 그대로');

if (fail.length) {
  console.error(`요약 테스트 실패 ${fail.length}건`);
  fail.forEach(f => console.error('  ✗ ' + f));
  process.exit(1);
}
console.log(`요약 테스트 통과 — ${pass}건`);
