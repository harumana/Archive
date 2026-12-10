/* 가계부 계산 코어 — 화면과 상관없는 순수 함수만 둔다.
   (집계·정렬·환율·달력 배치·백업 병합) 브라우저에서는 window.LedgerCore,
   테스트(Node)에서는 module.exports 로 같은 객체를 쓴다. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LedgerCore = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  /* 환율 API 가 안 될 때 쓰는 기본값 — 1엔당 원 (100엔 = 836원 근처) */
  const DEFAULT_JPY_KRW = 8.36;
  const CATS = ['굿즈', '보이스', '음반', '티켓', '멤버십', '배송비'];
  const PLACES = ['니지스토어', '번장', '메루메루', '기타'];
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
    if (a >= 1000) {
      const k = a / 1000;
      return sign + '¥' + (k >= 100 ? Math.round(k) : Math.round(k * 10) / 10) + 'k';
    }
    return sign + '¥' + fmtNum(a);
  }

  function money(v, cur) {
    const n = Math.round(Number(v) || 0);
    return (cur === 'KRW' ? '₩' : '¥') + fmtNum(n);
  }

  function rateOf(entry) {
    const r = Number(entry && entry.rate);
    return r > 0 ? r : DEFAULT_JPY_KRW;
  }

  /* 엔트리의 원화 값 */
  function krwOf(entry) {
    if (!entry) return 0;
    const amt = Number(entry.amount) || 0;
    return entry.cur === 'KRW' ? amt : amt * rateOf(entry);
  }

  /* 엔트리의 엔화 값 */
  function yenOf(entry) {
    if (!entry) return 0;
    const amt = Number(entry.amount) || 0;
    if (entry.cur !== 'KRW') return amt;
    const r = rateOf(entry);
    return r > 0 ? amt / r : amt / DEFAULT_JPY_KRW;
  }

  /* 저장·복원할 때 모르는 필드는 버리고 아는 필드만 정리한다 */
  function normEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = String(raw.id || '');
    const date = DATE_RE.test(String(raw.date || '')) ? String(raw.date) : '';
    if (!id || !date) return null;
    const amount = Math.abs(Number(raw.amount) || 0);
    const rate = Number(raw.rate) > 0 ? Number(raw.rate) : 0;
    return {
      id,
      date,
      title: String(raw.title || '').slice(0, 200),
      amount,
      cur: raw.cur === 'KRW' ? 'KRW' : 'JPY',
      rate,
      kind: raw.kind === 'sale' ? 'sale' : 'expense',
      livers: Array.isArray(raw.livers) ? raw.livers.filter(x => typeof x === 'string' && x).slice(0, 20) : [],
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

  /* 라이버별 — 한 건에 여러 명이면 똑같이 나눈다. 라이버가 없으면 ''(기타) */
  function explode(entries, valueOf) {
    const out = [];
    normEntries(entries).forEach(e => {
      const v = Math.abs(Number(valueOf(e)) || 0);
      if (!isFinite(v)) return;
      const keys = e.livers.length ? e.livers : [''];
      const each = v / keys.length;
      keys.forEach(k => out.push({ key: k, value: each, kind: e.kind, entry: e }));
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
      b.count++;
      if (b.entries.indexOf(it.entry) < 0) b.entries.push(it.entry);
    });
    const list = Array.from(map.values()).map(b => Object.assign({}, b, {
      value: mode === 'net' ? b.expense - b.sale : b.expense
    }));
    /* 지출 큰 순서 — 같으면 건수 많은 쪽, 그다음 이름. '기타'(key '')는 금액과 상관없이 항상 맨 아래 */
    list.sort((a, b) => {
      const ea = a.key === '' ? 1 : 0, eb = b.key === '' ? 1 : 0;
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

  function groupByLiver(entries, valueOf, mode) {
    return groupItems(explode(entries, valueOf), mode);
  }

  function groupByUnit(entries, valueOf, mode, unitOf) {
    const items = regroup(explode(entries, valueOf), unitOf);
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
    const gone = Object.assign({}, A.gone || {});
    Object.keys(B.gone || {}).forEach(k => {
      if (!gone[k] || String(B.gone[k]) > String(gone[k])) gone[k] = B.gone[k];
    });
    goneIds(A.deletedLedgerIds).concat(goneIds(B.deletedLedgerIds)).forEach(k => {
      if (!gone[k]) gone[k] = '1970-01-01T00:00:00.000Z';
    });
    const rates = Object.assign({}, A.rates || {});
    Object.keys(B.rates || {}).forEach(k => { if (!(Number(rates[k]) > 0)) rates[k] = B.rates[k]; });
    return {
      version: 1,
      categories: uniq((A.categories || []).concat(B.categories || [])),
      places: uniq((A.places || []).concat(B.places || [])),
      livers,
      gone,
      deletedLedgerIds: Object.keys(gone),
      rates
    };
  }

  function normMeta(m) {
    const src = (m && typeof m === 'object') ? m : {};
    const gone = Object.assign({}, (src.gone && typeof src.gone === 'object' && !Array.isArray(src.gone)) ? src.gone : {});
    goneIds(src.deletedLedgerIds).forEach(id => { if (!gone[id]) gone[id] = '1970-01-01T00:00:00.000Z'; });
    Object.keys(src.gone || {}).forEach(k => { if (!gone[k]) gone[k] = src.gone[k]; });
    return {
      version: 1,
      categories: uniq(src.categories || []),
      places: uniq(src.places || []),
      livers: (src.livers && typeof src.livers === 'object') ? src.livers : {},
      gone,
      deletedLedgerIds: Object.keys(gone),
      rates: (src.rates && typeof src.rates === 'object') ? src.rates : {}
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
    DEFAULT_JPY_KRW, CATS, PLACES, SHIP_PARTS,
    pad2, fmtNum, shortAmount, money,
    rateOf, krwOf, yenOf,
    normEntry, normEntries, sortEntries,
    inPeriod, filterEntries, sums,
    explode, regroup, groupItems, groupByLiver, groupByUnit, withPct,
    donut, dayMap, monthGrid, addMonth,
    parseShipMonth, shipKey, pendingShipments,
    newId, goneIds, mergeEntries, mergeMeta, normMeta, backupFields, readBackup
  };
});
