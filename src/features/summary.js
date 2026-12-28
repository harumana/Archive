/**
 * Detail-sheet summary body: quote rendering, colour placement, and section HTML.
 */

import { PLAY_SVG, PLUS_SVG, REQ_SVG } from '../core/icons.js';
import { quoteEdgeColors, splitQuotePair } from '../core/utils/color.js';
import { esc } from '../core/utils/format.js';
import { KANA_RE } from '../core/utils/text.js';
import { safeUrl } from '../core/utils/url.js';
import { chObj } from '../services/channel-model.js';
import { extractReplayUrl, hasPublicSummary, publicSummaryRec, summaryRec, summaryText } from '../services/summaries.js';

/* Shared summaries put quotes under `[어록·하이라이트]` / `[어록]` / `[명언]`
   headings as `• "..."` bullets (or plain quoted lines); older records keep
   them in a `quotes` array as strings or `{ja, ko}` objects. */
const QUOTE_HEADING_RE = /^\s*\[[^\]\n]*(?:어록|하이라이트|명언)[^\]\n]*\]\s*$/;
const HEADING_RE = /^\s*\[[^\]\n]+\]\s*$/;
const QUOTE_BULLET_RE = /^\s*[•·\-*]\s*(.*)$/;
const QUOTE_LEAD_RE = /^\s*["“「『]/;

function quoteFields(q){
    if (typeof q === 'string') {
      const s = q.trim();
      if (!s) return null;
      const pair = splitQuotePair(s);
      return pair ? {ja: pair[0], ko: pair[1]} : {ko: s};
    }
    return (q && typeof q === 'object') ? q : null;
  }

function quoteItemHtml(q, edge){
    const f = quoteFields(q);
    if (!f) return '';
    const orig = f.ja || f.en || '';
    let inner = '';
    if (orig) inner += `<div class="${f.ja ? 'q-ja' : 'q-line'}">${esc(orig)}</div>`;
    if (f.ko) inner += `<div class="${orig ? 'q-ko' : 'q-line'}">${esc(f.ko)}</div>`;
    const style = edge ? ` style="--q-edge:${esc(edge.light)};--q-edge-dark:${esc(edge.dark)}"` : '';
    return `<div class="q-item"${style}>${inner}</div>`;
  }

function quoteListHtml(list, edge){
    return (list || []).map(q => quoteItemHtml(q, edge)).join('');
  }

/* Summary bodies (and the membership 재생 links at their top) are plain text.
   Turn `http(s)://…` runs into anchors so a link can be tapped in the app,
   while every other character — including `<`, `>`, quotes — stays escaped. */
const URL_RE = /https?:\/\/[^\s<>"'`]+/g;
const URL_TAIL_PUNCT_RE = /[.,;:!?]$/;
const URL_CLOSE_PAIRS = { ')': '(', ']': '[', '}': '{' };

function trimUrlTail(raw){
    let url = raw;
    while (url.length) {
      const ch = url[url.length - 1];
      if (URL_TAIL_PUNCT_RE.test(ch)) { url = url.slice(0, -1); continue; }
      const open = URL_CLOSE_PAIRS[ch];
      if (open) {
        const closes = url.split(ch).length - 1;
        const opens = url.split(open).length - 1;
        if (closes > opens) { url = url.slice(0, -1); continue; }
      }
      break;
    }
    return url;
  }

function linkifySummaryText(raw){
    const s = String(raw == null ? '' : raw);
    let out = '';
    let last = 0;
    let m;
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(s))) {
      const url = trimUrlTail(m[0]);
      if (!url) continue;
      const href = safeUrl(url);
      out += esc(s.slice(last, m.index));
      out += href
        ? `<a class="sum-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`
        : esc(url);
      last = m.index + url.length;
      URL_RE.lastIndex = last;
    }
    out += esc(s.slice(last));
    return out;
  }

function summaryBodyHtml(text, color){
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const blocks = [];
    let buf = [], quotes = [];
    let inQuoteSection = false;
    const flushText = () => {
      while (buf.length && !buf[buf.length - 1].trim()) buf.pop();
      while (buf.length && !buf[0].trim()) buf.shift();
      if (buf.length) blocks.push({t: 'text', lines: buf});
      buf = [];
    };
    const flushQuotes = () => {
      if (quotes.length) blocks.push({t: 'quotes', lines: quotes});
      quotes = [];
    };
    const pushQuote = body => {
      const q = String(body || '').trim();
      if (!q) return;
      flushText();
      quotes.push(q);
    };
    lines.forEach(raw => {
      const bar = raw.match(/^\s*│\s?(.*)$/);
      if (bar) { pushQuote(bar[1]); return; }
      if (QUOTE_HEADING_RE.test(raw)) {
        flushQuotes();
        inQuoteSection = true;
        buf.push(raw);
        return;
      }
      if (inQuoteSection) {
        const body = raw.match(QUOTE_BULLET_RE);
        if (body) { pushQuote(body[1]); return; }
        if (raw.trim() && QUOTE_LEAD_RE.test(raw) && !HEADING_RE.test(raw)) { pushQuote(raw); return; }
        /* blank line, another heading, or ordinary prose closes the block */
        inQuoteSection = false;
      }
      flushQuotes();
      buf.push(raw);
    });
    flushText();
    flushQuotes();
    const edge = quoteEdgeColors(color);
    return blocks.map(b => {
      if (b.t === 'text') return `<p class="sum-text">${linkifySummaryText(b.lines.join('\n'))}</p>`;
      const items = [];
      for (let i = 0; i < b.lines.length; i++) {
        const cur = b.lines[i], nxt = b.lines[i + 1];
        const pair = splitQuotePair(cur);
        if (pair) { items.push({ja: pair[0], ko: pair[1]}); continue; }
        if (KANA_RE.test(cur) && nxt && !KANA_RE.test(nxt)) { items.push({ja: cur, ko: nxt}); i++; continue; }
        items.push({ko: cur});
      }
      return items.map(q => quoteItemHtml(q, edge)).join('');
    }).join('');
  }

export function summarySectionHtml(it){
    if (it.isCustom) {
      return it.summary ? `<div class="note-box"><h4>메모</h4><p style="white-space:pre-wrap">${esc(it.summary)}</p></div>` : '';
    }
    const rec = summaryRec(it.id);
    const pub = !rec ? publicSummaryRec(it.id) : null;
    const sum = summaryText(it);
    const replay = extractReplayUrl(sum);
    const sumBody = replay.text;
    const hasOrigSum = !it.isSchedule && !it.isCustom && !!it.summary;
    const rich = !rec && !pub && it.status === 'done';
    const pending = !sum && !rec && !pub && !it.isSchedule && hasPublicSummary(it.id);
    const shownRec = rec || pub;
    const replayPill = replay.url
      ? `<a class="sum-replay-pill" href="${esc(replay.url)}" target="_blank" rel="noopener noreferrer" aria-label="멘겐 다시 보기 (새 탭)">${PLAY_SVG}<span>다시 보기</span></a>`
      : '';

    let h = `<div class="note-box sum-box" id="sumBox">` +
      `<div class="sum-head"><span class="sum-label">방송 요약</span><span class="sum-tools">` +
      (it.ph ? '' : `<button type="button" class="sum-tool" id="pickleBtn" title="피클에게 이 방송 요약을 부탁하는 글을 복사">${REQ_SVG}<span>요청 복사</span></button>`) +
      `<button type="button" class="sum-tool primary" id="sumEditBtn">${sum ? '요약 편집' : `${PLUS_SVG}<span>요약 입력</span>`}</button>` +
      replayPill +
      `</span></div>`;
    const color = chObj(it).color;
    const body = sumBody ? summaryBodyHtml(sumBody, color) : '';
    if (body) h += body;
    else if (pending) h += `<p class="sum-empty">공용 요약을 불러오는 중…</p>`;
    if (rich && it.bullets && it.bullets.length) h += `<ul class="note-list">` + it.bullets.map(b => `<li>${esc(b)}</li>`).join('') + `</ul>`;
    const edge = quoteEdgeColors(color);
    if (rich && it.quotes && it.quotes.length) {
      h += quoteListHtml(it.quotes, edge);
    } else if (shownRec && Array.isArray(shownRec.quotes) && shownRec.quotes.length && !body.includes('class="q-item"')) {
      /* older shared summaries keep quotes outside `text` */
      h += quoteListHtml(shownRec.quotes, edge);
    }
    h += `</div>`;

    h += `<div class="note-box sum-box sum-edit" id="sumEditBox" style="display:none">` +
      `<h4>요약 붙여넣기 · 직접 입력</h4>` +
      `<textarea id="sumInput" class="f-in sm sum-input" rows="4" placeholder="피클이나 다른 AI에게 받은 요약을 그대로 붙여넣어 주세요">${esc(shownRec ? shownRec.text : (hasOrigSum ? it.summary : ''))}</textarea>` +
      `<div class="note-edit-actions">` +
      `<button type="button" class="btn-mini primary" id="sumSave">저장</button>` +
      `<button type="button" class="btn-mini" id="sumCancel">취소</button>` +
      (rec ? `<button type="button" class="btn-mini" id="sumClear">${hasOrigSum ? '원래 요약으로' : (pub ? '공용 요약으로' : '지우기')}</button>` : '') +
      `</div>` +
      `</div>`;
    return h;
  }
