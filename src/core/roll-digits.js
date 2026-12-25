/**
 * Odometer-style digit rolling for short count labels ("2965종 · 4235곡").
 *
 * No dependency and no network: every digit becomes a 0–9 column clipped to
 * one line, and a change only rewrites the column's `--d` offset so the browser
 * animates it like a mechanical counter (number-flow style), with a small
 * per-digit stagger. Non-digit text stays plain.
 *
 * Safety: the first render, an empty/cleared label, or `prefers-reduced-motion`
 * write plain text (`textContent`), so the final number is always shown even if
 * the animation is skipped or anything in here throws. The final frame is the
 * exact label text; screen readers get it from `.rd-sr` / `aria-label`.
 */

const STAGGER_MS = 34;
const DURATION_MS = 560;

function reducedMotion(){
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (e) { return false; }
  }

/* "2965종 · 4235곡" → [{t:'d',v:'2965'},{t:'s',v:'종 · '},{t:'d',v:'4235'},{t:'s',v:'곡'}] */
function splitTokens(text){
    const out = [];
    const re = /\d+/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push({t: 's', v: text.slice(last, m.index)});
      out.push({t: 'd', v: m[0]});
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({t: 's', v: text.slice(last)});
    return out;
  }

function renderPlain(el, text){
    el.textContent = text;
    el.removeAttribute('aria-label');
  }

/* Build the odometer columns from `prev` digits to `next` digits and roll. */
function mountRoll(el, prev, next){
    const prevRuns = splitTokens(prev).filter(t => t.t === 'd').map(t => t.v);
    const tokens = splitTokens(next);
    const root = document.createElement('span');
    root.className = 'rd';
    root.setAttribute('aria-hidden', 'true');
    const slots = [];
    let runIdx = -1;
    tokens.forEach(tok => {
      if (tok.t === 's') {
        const s = document.createElement('span');
        s.className = 'rd-s';
        s.textContent = tok.v;
        root.appendChild(s);
        return;
      }
      runIdx++;
      const prevRun = prevRuns[runIdx] || '';
      for (let i = 0; i < tok.v.length; i++) {
        const slot = document.createElement('span');
        slot.className = 'rd-slot';
        const col = document.createElement('span');
        col.className = 'rd-col';
        for (let k = 0; k < 10; k++) {
          const n = document.createElement('i');
          n.textContent = String(k);
          col.appendChild(n);
        }
        const to = Number(tok.v[i]);
        /* Same-length run: roll this digit from its old value. A run that grew
           or shrank aligns from the right, and a new leading digit rolls up
           from 0. */
        const prevCh = prevRun ? prevRun[Math.max(0, prevRun.length - (tok.v.length - i))] : '';
        const from = /\d/.test(prevCh) ? Number(prevCh) : 0;
        col.style.setProperty('--d', String(from));
        col.style.transitionDuration = DURATION_MS + 'ms';
        slot.appendChild(col);
        root.appendChild(slot);
        slots.push({col: col, from: from, to: to});
      }
    });
    const sr = document.createElement('span');
    sr.className = 'rd-sr';
    sr.textContent = next;
    el.replaceChildren(root, sr);
    el.setAttribute('aria-label', next);

    let changed = 0;
    slots.forEach(s => { if (s.from !== s.to) s.col.style.transitionDelay = (changed++ * STAGGER_MS) + 'ms'; });
    /* Two frames so the starting digits are painted (and transitioned from). */
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        slots.forEach(s => { if (s.from !== s.to) s.col.style.setProperty('--d', String(s.to)); });
      });
    });
  }

/**
 * Write `text` into `el`, rolling the digits when the label was already showing
 * a different value. Safe to call on every render.
 *
 * `prevText` lets a caller pass the last label when the host element itself was
 * re-created (a page re-render replaces `#slgCount`): the fresh element still
 * starts from the previous digits and rolls to the new ones. Without it the
 * element remembers its own previous text.
 */
export function rollDigits(el, text, prevText){
    if (!el) return;
    const next = String(text == null ? '' : text);
    const st = el.__rd || (el.__rd = {text: null});
    const prev = (typeof prevText === 'string') ? prevText : st.text;
    st.text = next;
    if (prev === next) { renderPlain(el, next); el.setAttribute('data-rd-text', next); return; }
    el.setAttribute('data-rd-text', next);
    if (prev == null || prev === '' || next === '' || reducedMotion()) {
      renderPlain(el, next);
      return;
    }
    try {
      mountRoll(el, prev, next);
    } catch (e) {
      renderPlain(el, next);
    }
  }
