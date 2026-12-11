/* 가계부 계산 코어 — 화면과 상관없는 순수 함수만 둔다.
   (집계·정렬·환율·달력 배치·백업 병합) 브라우저에서는 window.LedgerCore,
   테스트(Node)에서는 module.exports 로 같은 객체를 쓴다. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LedgerCore = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* 환율 API 가 안 될 때 쓰는 기본값 — 1엔당 원·100엔 = 836원 근처, 1달러 = 1,450원 근처 */
  const DEFAULT_JPY_KRW = 8.36;
  const DEFAULT_USD_KRW = 1450;
  /* 다루는 통화 — 엔(¥)·원(₩)·달러($). 기록마다 cur 하나와 두 환율(rate=원/엔, usdRate=원/달러)을 가진다 */
  const CUR = ['JPY', 'KRW', 'USD'];
  const SYMBOL = {JPY: '¥', KRW: '₩', USD: '$'};
  const CATS = ['굿즈', '보이스', '음반', '티켓', '멤버십', '배송비', '현지배송비', '해외배송비'];
  /* 배송비로 보는 카테고리 — 필터의 '배송비 제외' 가 이 셋을 뺀다 */
  const SHIP_CATS = ['배송비', '현지배송비', '해외배송비'];
  function isShipEntry(entry){
    return !!entry && SHIP_CATS.indexOf(String(entry.category || '')) >= 0;
  }
  const PLACES = ['니지스토어', '번장', '메루메루', '기타'];
  /* 유닛 공통 굿즈(아직 누구 몫인지 정하지 않은 건)를 모으는 묶음 키.
     라이버 키·기타('')와 섞이지 않는 sentinel 이고, 차트에서는 '기타' 바로 위 한 줄로 선다. */
  const COMMON_KEY = '__common';
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  const pad2 = n => String(n).padStart(2, '0');

  /* 콤마 찍기 — Intl 이 없는 환경(테스트·구형 웹뷰)에서도 같은 결과가 나오게 직접 만든다 */
  function fmtNum(v) {
    const n = Math.round(Number(v) || 0);
    const s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (n < 0 ? '-' : '') + s;
  }

  /* 1000 단위는 k, 원화 1만 단위는 만 — 달력 칸에 들어갈 짧은 금액 */
  function shortAmount(v, cur) {
    const n = Number(v) || 0;
    const sign = n < 0 ? '-' : '';
    const a = Math.abs(n);
    if (cur === 'KRW') {
      if (a >= 10000) {
        const m = a / 10000;
        return sign + '₩' + (m >= 10 ? Math.round(m) : Math.round(m * 10) / 10) + '만';
      }
      return sign + '₩' + fmtNum(a);
    }
    if (cur === 'USD') {
      if (a >= 1000) {
        const k = a / 1000;
        return sign + '$' + (k >= 10 ? Math.round(k) : Math.round(k * 10) / 10) + 'k';
      }
      return sign + '$' + (Math.round(a * 100) / 100);
    }
    if (a >= 1000) {
      const k = a / 1000;
      return sign + '¥' + (k >= 100 ? Math.round(k) : Math.round(k * 10) / 10) + 'k';
    }
    return sign + '¥' + fmtNum(a);
  }

  function money(v, cur) {
    const n = Math.round(Number(v) || 0);
    return (SYMBOL[cur] || '¥') + fmtNum(n);
  }

  function rateOf(entry) {
    const r = Number(entry && entry.rate);
    return r > 0 ? r : DEFAULT_JPY_KRW;
  }
  /* 원/달러 — 기록에 담긴 그날 환율, 없으면 기본값 */
  function usdRateOf(entry) {
    const r = Number(entry && entry.usdRate);
    return r > 0 ? r : DEFAULT_USD_KRW;
  }
  function curOf(entry) {
    const c = entry && entry.cur;
    return CUR.indexOf(c) >= 0 ? c : 'JPY';
  }

  /* 엔트리의 원화 값 */
  function krwOf(entry) {
    if (!entry) return 0;
    const amt = Number(entry.amount) || 0;
    const c = curOf(entry);
    if (c === 'KRW') return amt;
    if (c === 'USD') return amt * usdRateOf(entry);
    return amt * rateOf(entry);
  }

  /* 엔트리의 엔화 값 */
  function yenOf(entry) {
    if (!entry) return 0;
    const amt = Number(entry.amount) || 0;
    const c = curOf(entry);
    if (c === 'JPY') return amt;
    if (c === 'USD') return amt * usdRateOf(entry) / rateOf(entry);
    const r = rateOf(entry);
    return r > 0 ? amt / r : amt / DEFAULT_JPY_KRW;
  }

  /* 엔트리의 달러 값 */
  function usdOf(entry) {
    if (!entry) return 0;
    const amt = Number(entry.amount) || 0;
    const c = curOf(entry);
    const u = usdRateOf(entry);
    if (c === 'USD') return amt;
    if (c === 'JPY') return u > 0 ? amt * rateOf(entry) / u : amt;
    return u > 0 ? amt / u : amt;
  }

  /* 그 기록을 보고 싶은 통화로 */
  function valueIn(entry, cur) {
    if (cur === 'KRW') return krwOf(entry);
    if (cur === 'USD') return usdOf(entry);
    return yenOf(entry);
  }

  /* ── 부대비용(현지배송비·해외배송비·수수료) — 한 주문 안에 함께 담는 선택 필드 ──
     { amount, currency } 모양이고, 없으면 그냥 생략한다. 금액은 기록의 통화·환율로 환산한다. */
  function normCostPart(part) {
    if (!part || typeof part !== 'object' || Array.isArray(part)) return null;
    const amount = Math.abs(Number(part.amount) || 0);
    if (!(amount > 0)) return null;
    const c = CUR.indexOf(part.currency) >= 0 ? part.currency : (CUR.indexOf(part.cur) >= 0 ? part.cur : '');
    return {amount: Math.round(amount * 100) / 100, currency: c || 'JPY'};
  }
  function normCosts(raw) {
    const out = {};
    const l = normCostPart(raw && raw.localShipping);
    const i = normCostPart(raw && raw.intlShipping);
    const f = normCostPart(raw && raw.fee);
    if (l) out.localShipping = l;
    if (i) out.intlShipping = i;
    if (f) out.fee = f;
    return out;
  }
  /* 그 기록의 부대비용 합 — 표시 통화로. excludeShipping 이면 배송비 두 가지를 뺀다 */
  function extraValueIn(entry, cur, opt) {
    const o = opt || {};
    const ref = {rate: rateOf(entry), usdRate: usdRateOf(entry)};
    const conv = part => part ? valueIn({amount: part.amount, cur: part.currency, rate: ref.rate, usdRate: ref.usdRate}, cur) : 0;
    const ship = o.excludeShipping ? 0 : conv(entry && entry.localShipping) + conv(entry && entry.intlShipping);
    const fee = conv(entry && entry.fee);
    return {ship, fee, total: ship + fee};
  }
  /* 한 주문의 합계 = 본품 + 배송비(필터 시 제외) + 수수료 */
  function entryTotals(entry, cur, opt) {
    const goods = valueIn(entry, cur);
    const ex = extraValueIn(entry, cur, opt);
    return {goods, ship: ex.ship, fee: ex.fee, extras: ex.total, total: goods + ex.total};
  }
  function entryTotalIn(entry, cur, opt) {
    return entryTotals(entry, cur, opt).total;
  }

  const centsOf = v => Math.round((Number(v) || 0) * 100);

  /* 직접 입력한 라이버별 금액 { 'mana': 1200, 'haru': 800 } — 고른 라이버만, 양수만 남긴다.
     라이버가 2명 미만이면 나눌 것이 없으므로 null. */
  function normSplits(raw, livers) {
    const keys = Array.isArray(livers) ? livers.filter(x => typeof x === 'string' && x) : [];
    if (keys.length < 2) return null;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const out = {};
    keys.forEach(k => {
      const n = Number(raw[k]);
      if (isFinite(n) && n > 0) out[k] = Math.round(n * 100) / 100;
    });
    return Object.keys(out).length ? out : null;
  }

  /* 나눈 금액을 총액에 정확히 맞춘다(센트 단위). 남는 차이는 마지막 라이버가 갖고,
     모자라면 뒤에서부터 0 밑으로 내려가지 않게 깎는다. */
  function fitSplits(amounts, keys, total) {
    const ks = (Array.isArray(keys) ? keys : []).filter(Boolean);
    const out = {};
    if (!ks.length) return out;
    const cents = ks.map(k => Math.max(0, centsOf(amounts && amounts[k])));
    let all = centsOf(total);
    if (!(all > 0)) all = 0;
    const sum = cents.reduce((a, b) => a + b, 0);
    let diff = all - sum;
    if (diff > 0) {
      cents[cents.length - 1] += diff;
    } else if (diff < 0) {
      let cut = -diff;
      for (let i = cents.length - 1; i >= 0 && cut > 0; i--) {
        const take = Math.min(cents[i], cut);
        cents[i] -= take;
        cut -= take;
      }
    }
    ks.forEach((k, i) => { out[k] = cents[i] / 100; });
    return out;
  }

  /* 저장·복원할 때 모르는 필드는 버리고 아는 필드만 정리한다.
     splits 는 고른 라이버별 직접 입력 금액(기록 통화 기준) — 없으면 넣지 않는다. */
  function normEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = String(raw.id || '');
    const date = DATE_RE.test(String(raw.date || '')) ? String(raw.date) : '';
    if (!id || !date) return null;
    const amount = Math.abs(Number(raw.amount) || 0);
    const rate = Number(raw.rate) > 0 ? Number(raw.rate) : 0;
    const usdRate = Number(raw.usdRate) > 0 ? Number(raw.usdRate) : 0;
    const livers = Array.isArray(raw.livers) ? raw.livers.filter(x => typeof x === 'string' && x).slice(0, 20) : [];
    const out = {
      id,
      date,
      title: String(raw.title || '').slice(0, 200),
      amount,
      cur: CUR.indexOf(raw.cur) >= 0 ? raw.cur : 'JPY',
      rate,
      usdRate,
      kind: raw.kind === 'sale' ? 'sale' : 'expense',
      livers,
      category: String(raw.category || '').slice(0, 40),
      place: String(raw.place || '').slice(0, 40),
      shipMonth: String(raw.shipMonth || '').slice(0, 40),
      arrived: !!raw.arrived,
      note: String(raw.note || '').slice(0, 500),
      orderNo: String(raw.orderNo || '').slice(0, 60),
      groupTotal: Number(raw.groupTotal) > 0 ? Number(raw.groupTotal) : 0,
      createdAt: String(raw.createdAt || ''),
      updatedAt: String(raw.updatedAt || '')
    };
    /* 유닛 공통 굿즈 — 아직 특정 라이버로 배정하지 않은 유닛 굿즈. true 일 때만 남긴다.
       commonUnit 은 'ROF-MAO' 같은 유닛 표기(선택) — 분류 뒤에도 어느 유닛 건이었는지 남긴다. */
    if (raw.unassignedCommon) out.unassignedCommon = true;
    const commonUnit = String(raw.commonUnit || '').slice(0, 40);
    if (commonUnit) out.commonUnit = commonUnit;
    const splits = normSplits(raw.splits, livers);
    if (splits) out.splits = splits;
    const costs = normCosts(raw);
    if (costs.localShipping) out.localShipping = costs.localShipping;
    if (costs.intlShipping) out.intlShipping = costs.intlShipping;
    if (costs.fee) out.fee = costs.fee;
    return out;
  }

  function normEntries(list) {
    if (!Array.isArray(list)) return [];
    return list.map(normEntry).filter(Boolean);
  }

  function byDateDesc(a, b) {
    const d = String(b.date || '').localeCompare(String(a.date || ''));
    if (d) return d;
    return String(b.createdAt || b.id || '').localeCompare(String(a.createdAt || a.id || ''));
  }

  function sortEntries(list) {
    return list.slice().sort(byDateDesc);
  }

  /* 기간 — month: 이번 달, year: 올해, all: 전체 */
  function inPeriod(date, period, today) {
    const d = String(date || '');
    const t = String(today || '');
    if (period === 'month') return !!d && d.slice(0, 7) === t.slice(0, 7);
    if (period === 'year') return !!d && d.slice(0, 4) === t.slice(0, 4);
    return true;
  }

  function filterEntries(entries, opt) {
    const o = opt || {};
    const cats = o.cats || [];
    const places = o.places || [];
    return normEntries(entries).filter(e => {
      if (!inPeriod(e.date, o.period || 'all', o.today)) return false;
      if (cats.length && !cats.includes(e.category)) return false;
      if (places.length && !places.includes(e.place)) return false;
      if ((o.noShip || o.excludeShipping) && isShipEntry(e)) return false;   /* 배송비 제외 */
      return true;
    });
  }

  /* 지출·판매 합계. mode='net' 이면 판매를 빼고 돌려준다 */
  function sums(entries, valueOf, mode) {
    let expense = 0, sale = 0;
    normEntries(entries).forEach(e => {
      const v = Math.abs(Number(valueOf(e)) || 0);
      if (e.kind === 'sale') sale += v; else expense += v;
    });
    return {
      expense,
      sale,
      net: expense - sale,
      total: mode === 'net' ? expense - sale : expense,
      count: entries.length
    };
  }

  /* 한 기록을 라이버별 몫으로 쪼갠다.
     splits(직접 입력)가 있으면 그 금액의 비율대로, 없으면 N등분. 라이버가 없으면 ''(기타).
     비율로 나누는 이유: 화면 통화(엔/원)나 환율이 달라져도 입력한 비중이 그대로 유지된다. */
  function liverShares(entry, valueOf) {
    const e = entry || {};
    const v = Math.abs(Number(valueOf ? valueOf(e) : e.amount) || 0);
    const keys = Array.isArray(e.livers) ? e.livers.filter(Boolean) : [];
    const list = keys.length ? keys : [''];
    const sp = (e.splits && typeof e.splits === 'object' && !Array.isArray(e.splits)) ? e.splits : null;
    if (!isFinite(v)) return list.map(k => ({ key: k, value: 0 }));
    if (!sp || keys.length < 2) return list.map(k => ({ key: k, value: v / list.length }));
    const w = keys.map(k => Math.max(0, Number(sp[k]) || 0));
    const wsum = w.reduce((a, b) => a + b, 0);
    if (!(wsum > 0)) return list.map(k => ({ key: k, value: v / list.length }));
    return keys.map((k, i) => ({ key: k, value: v * w[i] / wsum }));
  }

  /* 그 라이버가 이 기록에서 맡는 금액 하나 */
  function splitItemForLiver(entry, key, valueOf) {
    const hit = liverShares(entry, valueOf).find(x => x.key === key);
    return hit ? hit.value : 0;
  }

  /* 라이버별 — 한 건에 여러 명이면 직접 입력한 금액이 있으면 그 비율대로, 없으면 똑같이 나눈다.
     미분류 유닛 공통 굿즈(unassignedCommon)는 라이버 대신 COMMON_KEY 한 묶음으로 보낸다
     (본품·부대비용 모두) — 총 지출·월 합계·달력 합계에는 그대로 들어가 있다. */
  function explode(entries, valueOf, opt) {
    const o = opt || {};
    const out = [];
    normEntries(entries).forEach(e => {
      if (e.unassignedCommon) {
        const v = Math.abs(Number(valueOf ? valueOf(e) : e.amount) || 0);
        if (isFinite(v)) out.push({key: COMMON_KEY, value: v, kind: e.kind, entry: e});
        const extra = o.extrasOf ? Math.abs(Number(o.extrasOf(e)) || 0) : extraValueIn(e, o.cur || 'JPY', o).total;
        if (extra > 0) out.push({key: COMMON_KEY, value: extra, kind: e.kind, entry: e, extra: true});
        return;
      }
      const shares = liverShares(e, valueOf);
      const bySplits = !!(e.splits && typeof e.splits === 'object');
      shares.forEach(s => {
        if (bySplits && !(s.value > 0)) return;   /* 직접 입력에서 0인 사람은 행을 만들지 않는다 */
        out.push({ key: s.key, value: s.value, kind: e.kind, entry: e });
      });
      /* 부대비용(배송비·수수료)은 라이버 몫이 아니라 '기타'('')로 모은다 */
      const extra = o.extrasOf ? Math.abs(Number(o.extrasOf(e)) || 0) : extraValueIn(e, o.cur || 'JPY', o).total;
      if (extra > 0) out.push({ key: '', value: extra, kind: e.kind, entry: e, extra: true });
    });
    return out;
  }

  /* key 를 바꿔 다시 묶을 수 있게 (라이버 → 유닛) */
  function regroup(items, keyFn) {
    if (!keyFn) return items;
    return items.map(it => Object.assign({}, it, { key: keyFn(it.key) || '' }));
  }

  function groupItems(items, mode) {
    const map = new Map();
    items.forEach(it => {
      let b = map.get(it.key);
      if (!b) {
        b = { key: it.key, expense: 0, sale: 0, count: 0, entries: [] };
        map.set(it.key, b);
      }
      if (it.kind === 'sale') b.sale += it.value; else b.expense += it.value;
      /* 보유 기록 수 — 같은 기록이 여러 조각(라이버 몫·부대비용)으로 들어와도 한 번만 센다 */
      if (b.entries.indexOf(it.entry) < 0) { b.entries.push(it.entry); b.count++; }
    });
    const list = Array.from(map.values()).map(b => Object.assign({}, b, {
      value: mode === 'net' ? b.expense - b.sale : b.expense
    }));
    /* 지출 큰 순서 — 같으면 건수 많은 쪽, 그다음 이름.
       맨 아래 두 줄은 금액과 상관없이 '공통 굿즈 (미분류)'(COMMON_KEY) → '기타'(key '') 순서 */
    const rank = k => k === '' ? 2 : (k === COMMON_KEY ? 1 : 0);
    list.sort((a, b) => {
      const ea = rank(a.key), eb = rank(b.key);
      if (ea !== eb) return ea - eb;
      return (b.value - a.value) || (b.count - a.count) || String(a.key).localeCompare(String(b.key));
    });
    return withPct(list);
  }

  function withPct(list) {
    const total = list.reduce((s, b) => s + Math.max(0, b.value), 0);
    return list.map(b => Object.assign({}, b, {
      pct: total > 0 ? (Math.max(0, b.value) / total) * 100 : 0
    }));
  }

  function groupByLiver(entries, valueOf, mode, opt) {
    return groupItems(explode(entries, valueOf, opt), mode);
  }

  function groupByUnit(entries, valueOf, mode, unitOf, opt) {
    const items = regroup(explode(entries, valueOf, opt), unitOf);
    return groupItems(items, mode);
  }

  /* 도넛 — 12시 방향에서 시계방향으로, 큰 조각부터. start/end 는 0~1 비율 */
  function donut(rows) {
    const pos = rows.filter(r => r.value > 0);
    const total = pos.reduce((s, r) => s + r.value, 0);
    let cursor = 0;
    return pos.map(r => {
      const frac = total > 0 ? r.value / total : 0;
      const seg = Object.assign({}, r, { start: cursor, end: cursor + frac, pct: frac * 100 });
      cursor += frac;
      return seg;
    });
  }

  /* 날짜별 — { '2026-12-10': {value, count, entries} } (판매는 빼고) */
  function dayMap(entries, valueOf) {
    const map = {};
    normEntries(entries).forEach(e => {
      const v = Math.abs(Number(valueOf(e)) || 0);
      const d = e.date;
      if (!map[d]) map[d] = { value: 0, count: 0, entries: [] };
      map[d].value += e.kind === 'sale' ? -v : v;
      map[d].count++;
      map[d].entries.push(e);
    });
    return map;
  }

  /* 'YYYY-MM' 에 개월 수를 더한다 — 연 단위 이동은 12. 넘치면 다음 해로 넘어간다 */
  function addMonth(ym, delta) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
    const now = new Date();
    const y = m ? Number(m[1]) : now.getFullYear();
    const mo = m ? Number(m[2]) - 1 : now.getMonth();
    const d = new Date(y, mo + (Number(delta) || 0), 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }

  /* 그 달 달력 칸 — 일요일 시작, 앞뒤 빈칸은 null */
  function monthGrid(ym) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
    if (!m) return [];
    const y = Number(m[1]), mo = Number(m[2]) - 1;
    const first = new Date(y, mo, 1);
    const days = new Date(y, mo + 1, 0).getDate();
    const lead = first.getDay();
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(null);
    for (let d = 1; d <= days; d++) cells.push(`${y}-${pad2(mo + 1)}-${pad2(d)}`);
    while (cells.length % 7) cells.push(null);
    return cells;
  }

  /* '2027-03 상순' → {ym:'2027-03', part:0} — 못 읽으면 null */
  const SHIP_PARTS = ['상순', '중순', '하순'];
  function parseShipMonth(s) {
    const m = /^(\d{4})-(\d{2})\s*(상순|중순|하순)?/.exec(String(s || ''));
    if (!m) return null;
    return { ym: `${m[1]}-${m[2]}`, part: m[3] ? SHIP_PARTS.indexOf(m[3]) : 0 };
  }
  function shipKey(s) {
    const p = parseShipMonth(s);
    return p ? p.ym + '-' + p.part : '9999-99-9';
  }
  /* 발송 예정월이 적힌 수주 굿즈 중 아직 안 온 것 — 발송 예정 빠른 순 */
  function pendingShipments(entries, today) {
    return normEntries(entries)
      .filter(e => e.shipMonth && !e.arrived && parseShipMonth(e.shipMonth))
      .sort((a, b) => {
        const k = shipKey(a.shipMonth).localeCompare(shipKey(b.shipMonth));
        if (k) return k;
        return String(a.date).localeCompare(String(b.date));
      });
  }

  /* ── 주문 메일/내역 텍스트 파서 ─────────────────────────
     붙여넣은 글에서 날짜·주문번호·금액·통화·배송비·구매처·품목·라이버를 추측한다.
     틀려도 사용자가 눈으로 보고 고치는 것이 전제 — 읽을 수 있는 것만 채우고 나머지는 비운다. */
  const PLACE_HINTS = [
    {re: /(nijisanji|니지산지|にじさんじ|니지스토어|nijistore)/i, place: '니지스토어'},
    {re: /(번개장터|번장|bunjang)/i, place: '번장'},
    {re: /(메루메루|메루카리|메르카리|mercari)/i, place: '메루메루'},
    {re: /(훗타운|hoottown|후타운)/i, place: '훗타운'},
    {re: /(도어조|doorzo)/i, place: '도어조'},
    {re: /(라쿠텐|rakuten)/i, place: '라쿠텐'},
    {re: /(아마존|amazon)/i, place: '아마존'}
  ];
  function numOf(s){ return Number(String(s || '').replace(/[,\s]/g, '')) || 0; }
  function escRe(s){ return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  function parseOrderText(text, livers) {
    const src = String(text || '');
    const out = {date: '', orderNo: '', amount: 0, cur: '', title: '', place: '', localShip: 0, intlShip: 0, shipCur: '', livers: [], lines: []};
    if (!src.trim()) return out;
    const lines = src.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    out.lines = lines;

    /* 날짜 — 2026-12-10 · 2026/12/10 · 2026.12.10 · 2026年12月10日 */
    const dm = src.match(/(\d{4})\s*[-/.년年]\s*(\d{1,2})\s*[-/.월月]\s*(\d{1,2})\s*[일일]?/);
    if (dm) {
      const y = Number(dm[1]), mo = Number(dm[2]), d = Number(dm[3]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) out.date = `${y}-${pad2(mo)}-${pad2(d)}`;
    }

    /* 주문번호 — SN0000… · P1234567890 · 주문번호: ABC-12345 */
    const om = src.match(/\b(SN\d{6,}|P\d{10,}|[A-Z]{2,4}[-_]?\d{8,})\b/)
      || src.match(/(?:주문\s*번호|주문번호|注文番号|受注番号|order\s*(?:no|number))[^0-9A-Za-z]{0,6}([A-Za-z0-9-]{6,})/i);
    if (om) out.orderNo = String(om[1] || om[0]).slice(0, 60);

    /* 금액 — 통화별로 모으고, 합계/총액 줄과 배송비 줄을 따로 센다 */
    const moneyIn = line => {
      const rows = [];
      let m;
      let re = /[¥￥]\s*([\d,]+(?:\.\d+)?)/g;
      while ((m = re.exec(line))) rows.push({cur: 'JPY', v: numOf(m[1])});
      re = /([\d,]+(?:\.\d+)?)\s*円/g;
      while ((m = re.exec(line))) rows.push({cur: 'JPY', v: numOf(m[1])});
      re = /[₩]\s*([\d,]+(?:\.\d+)?)/g;
      while ((m = re.exec(line))) rows.push({cur: 'KRW', v: numOf(m[1])});
      re = /([\d,]+(?:\.\d+)?)\s*원/g;
      while ((m = re.exec(line))) rows.push({cur: 'KRW', v: numOf(m[1])});
      re = /\$\s*([\d,]+(?:\.\d+)?)/g;
      while ((m = re.exec(line))) rows.push({cur: 'USD', v: numOf(m[1])});
      return rows.filter(x => x.v > 0);
    };
    const SHIP_RE = /(送料|배송비|배송\s*비|配送料|shipping)/i;
    const INTL_RE = /(海外|国際|국제|해외|EMS|배대지|international)/i;
    const TOTAL_RE = /(合計|총액|총\s*금액|합계|お支払い|결제\s*금액|(^|[^a-z])total)/i;
    const SUBTOTAL_RE = /(소계|小計|sub\s*total|subtotal)/i;
    const items = [];
    lines.forEach(line => {
      const money = moneyIn(line);
      if (!money.length) return;
      const top = money.reduce((a, b) => (b.v > a.v ? b : a), money[0]);
      if (SHIP_RE.test(line)) {
        if (INTL_RE.test(line)) out.intlShip = Math.max(out.intlShip, top.v);
        else out.localShip = Math.max(out.localShip, top.v);
        out.shipCur = out.shipCur || top.cur;
        return;
      }
      if (TOTAL_RE.test(line) && !SUBTOTAL_RE.test(line)) items.push({cur: top.cur, v: top.v, total: true});
      else items.push({cur: top.cur, v: top.v, total: false});
    });

    const totalRow = items.find(x => x.total);
    if (totalRow) { out.cur = totalRow.cur; out.amount = totalRow.v; }
    if (!out.amount && items.length) {
      /* 합계 줄이 없으면 같은 통화의 품목 금액을 더한다 (가장 많이 나온 통화) */
      const byCur = {};
      items.forEach(x => { byCur[x.cur] = (byCur[x.cur] || 0) + x.v; });
      const best = Object.keys(byCur).sort((a, b) => byCur[b] - byCur[a])[0];
      out.cur = best || '';
      out.amount = best ? byCur[best] : 0;
    }
    out.shipCur = out.shipCur || out.cur;
    /* 합계에 배송비가 들어 있으면 본품 금액에서 빼 둔다 (통화가 다르면 그대로 둔다) */
    if ((out.shipCur || out.cur) === out.cur) {
      const ship = (out.localShip || 0) + (out.intlShip || 0);
      if (ship > 0) out.amount = Math.max(0, Math.round((out.amount - ship) * 100) / 100);
    }

    /* 구매처 */
    const place = PLACE_HINTS.find(x => x.re.test(src));
    if (place) out.place = place.place;

    /* 품목 — '상품명/품목' 라벨 뒤, 없으면 의미 있는 첫 줄 */
    const label = src.match(/(?:상품명|품목|商品名|商品|제품명|item|product)\s*[:：]?\s*(.+)/i);
    const skip = line => {
      if (line.length < 3 || line.length > 80) return true;
      if (/^[\d\s,.\-/:]+$/.test(line)) return true;
      if (moneyIn(line).length && line.replace(/[¥￥₩$,.\d\s]/g, '').length < 2) return true;
      if (SHIP_RE.test(line) && line.replace(/[¥￥₩$,.\d\s]/g, '').length < 10) return true;
      if (/^(주문|결제|배송|合計|ご注文|お支払い|주문번호|注文番号)/.test(line)) return true;
      return false;
    };
    if (label && label[1] && !skip(label[1].trim())) out.title = label[1].trim().slice(0, 200);
    if (!out.title) {
      const cand = lines.find(l => !skip(l));
      if (cand) out.title = cand.slice(0, 200);
    }

    /* 라이버 — 사전의 한글·일본어·영문·별칭과 대조 (긴 이름부터, 최대 3명) */
    const dict = Array.isArray(livers) ? livers : [];
    const hits = [];
    dict.forEach(l => {
      const names = [l.ko, l.ja, l.en].concat(l.aliases || []).filter(x => typeof x === 'string' && x);
      names.forEach(name => {
        const n = name.trim();
        if (n.length < 2) return;
        let found = false;
        if (/^[A-Za-z0-9 ._-]+$/.test(n)) {
          found = new RegExp('(^|[^A-Za-z0-9])' + escRe(n) + '($|[^A-Za-z0-9])', 'i').test(src);
        } else if (/[가-힣]/.test(n)) {
          found = new RegExp('(^|[^가-힣])' + escRe(n) + '($|[^가-힣])').test(src);
        } else {
          found = src.indexOf(n) >= 0;
        }
        if (found) hits.push({l, len: n.length, name: n});
      });
    });
    hits.sort((a, b) => b.len - a.len);
    const picked = [];
    hits.forEach(h => {
      if (picked.length >= 3) return;
      if (picked.some(p => p.l.key === h.l.key)) return;
      picked.push(h);
    });
    out.livers = picked.map(p => ({key: p.l.key, ja: p.l.ja, ko: p.l.ko, en: p.l.en, matched: p.name}));
    return out;
  }

  let idSeq = 0;
  function newId(now) {
    const t = now || Date.now();
    idSeq = (idSeq + 1) % 46656;              /* 같은 밀리초에 여러 건을 넣어도 안 겹치게 */
    return 'lg' + t.toString(36) + idSeq.toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* 묘비 목록 — {id: 시각} 맵이나 [id, …] 배열 어느 쪽이 와도 읽는다 */
  function goneIds(gone) {
    if (!gone) return [];
    if (Array.isArray(gone)) return gone.filter(x => typeof x === 'string' && x);
    if (gone instanceof Set) return Array.from(gone);
    return Object.keys(gone);
  }

  /* 백업 병합 — id 가 같으면 더 새로 고친(updatedAt) 쪽을 쓴다.
     어느 한쪽이 비었거나 ledger 가 없는 옛 백업이어도 있는 쪽 기록은 지우지 않는다.
     지우기는 사용자가 지운 묘비(deletedLedgerIds)로만 일어난다. */
  function mergeEntries(local, remote, gone) {
    const by = new Map();
    normEntries(local).forEach(e => by.set(e.id, e));
    normEntries(remote).forEach(e => {
      const cur = by.get(e.id);
      if (!cur) { by.set(e.id, e); return; }
      if (String(e.updatedAt || '') > String(cur.updatedAt || '')) by.set(e.id, e);
    });
    goneIds(gone).forEach(id => by.delete(id));
    return sortEntries(Array.from(by.values()));
  }

  function uniq(list) {
    const out = [];
    (list || []).forEach(x => { if (x && !out.includes(x)) out.push(x); });
    return out;
  }

  function mergeMeta(a, b) {
    const A = a || {}, B = b || {};
    const livers = Object.assign({}, A.livers || {});
    Object.keys(B.livers || {}).forEach(k => {
      const cur = livers[k], add = B.livers[k];
      if (!cur) { livers[k] = add; return; }
      if (String((add && add.updatedAt) || '') > String((cur && cur.updatedAt) || '')) livers[k] = add;
    });
    const deletedLedgerLivers = uniq((A.deletedLedgerLivers || []).concat(B.deletedLedgerLivers || []));
    deletedLedgerLivers.forEach(k => { delete livers[k]; });
    const gone = Object.assign({}, A.gone || {});
    Object.keys(B.gone || {}).forEach(k => {
      if (!gone[k] || String(B.gone[k]) > String(gone[k])) gone[k] = B.gone[k];
    });
    goneIds(A.deletedLedgerIds).concat(goneIds(B.deletedLedgerIds)).forEach(k => {
      if (!gone[k]) gone[k] = '1970-01-01T00:00:00.000Z';
    });
    const rates = Object.assign({}, A.rates || {});
    Object.keys(B.rates || {}).forEach(k => { if (!(Number(rates[k]) > 0)) rates[k] = B.rates[k]; });
    const usdRates = Object.assign({}, A.usdRates || {});
    Object.keys(B.usdRates || {}).forEach(k => { if (!(Number(usdRates[k]) > 0)) usdRates[k] = B.usdRates[k]; });
    return {
      version: 1,
      categories: uniq((A.categories || []).concat(B.categories || [])),
      places: uniq((A.places || []).concat(B.places || [])),
      livers,
      deletedLedgerLivers,
      gone,
      deletedLedgerIds: Object.keys(gone),
      rates,
      usdRates
    };
  }

  function normMeta(m) {
    const src = (m && typeof m === 'object') ? m : {};
    const gone = Object.assign({}, (src.gone && typeof src.gone === 'object' && !Array.isArray(src.gone)) ? src.gone : {});
    goneIds(src.deletedLedgerIds).forEach(id => { if (!gone[id]) gone[id] = '1970-01-01T00:00:00.000Z'; });
    Object.keys(src.gone || {}).forEach(k => { if (!gone[k]) gone[k] = src.gone[k]; });
    const deletedLedgerLivers = uniq(src.deletedLedgerLivers || []);
    const livers = Object.assign({}, (src.livers && typeof src.livers === 'object') ? src.livers : {});
    deletedLedgerLivers.forEach(k => { delete livers[k]; });
    return {
      version: 1,
      categories: uniq(src.categories || []),
      places: uniq(src.places || []),
      livers,
      deletedLedgerLivers,
      gone,
      deletedLedgerIds: Object.keys(gone),
      rates: (src.rates && typeof src.rates === 'object') ? src.rates : {},
      usdRates: (src.usdRates && typeof src.usdRates === 'object') ? src.usdRates : {}
    };
  }

  /* 드라이브 백업에 실리는 두 필드 — ledger / ledgerMeta */
  function backupFields(entries, meta) {
    const m = normMeta(meta);
    return {
      ledger: sortEntries(normEntries(entries)),
      ledgerMeta: {
        version: 1,
        categories: m.categories,
        places: m.places,
        livers: m.livers,
        deletedLedgerLivers: m.deletedLedgerLivers,
        deletedLedgerIds: m.deletedLedgerIds
      }
    };
  }

  /* 백업에서 읽기 — ledger/ledgerMeta 가 없으면 빈 값 */
  function readBackup(remote) {
    const r = remote || {};
    return {
      entries: sortEntries(normEntries(r.ledger)),
      meta: normMeta(r.ledgerMeta)
    };
  }

  return {
    DEFAULT_JPY_KRW, DEFAULT_USD_KRW, CUR, SYMBOL, CATS, SHIP_CATS, isShipEntry, COMMON_KEY, PLACES, SHIP_PARTS,
    pad2, fmtNum, shortAmount, money,
    rateOf, usdRateOf, curOf, krwOf, yenOf, usdOf, valueIn,
    normCostPart, normCosts, extraValueIn, entryTotals, entryTotalIn,
    normEntry, normEntries, normSplits, fitSplits, sortEntries,
    inPeriod, filterEntries, sums,
    liverShares, splitItemForLiver, explode, regroup, groupItems, groupByLiver, groupByUnit, withPct,
    donut, dayMap, monthGrid, addMonth,
    parseShipMonth, shipKey, pendingShipments,
    newId, goneIds, mergeEntries, mergeMeta, normMeta, backupFields, readBackup,
    parseOrderText
  };
});
