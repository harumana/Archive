/**
 * Lightweight rolling-number transition for the ledger totals.
 *
 * Tweens the number toward its new value with an ease-out curve and writes the
 * app's own formatter output on every frame, so the last frame is exactly the
 * text the static render would have produced (won / yen / dollar format stays
 * untouched). `prefers-reduced-motion` skips straight to the final value.
 */

/** element → { raf } of the running transition */
const active = new WeakMap();

function prefersReducedMotion(){
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (e) { return false; }
  }

export function cancelRoll(el){
    const state = active.get(el);
    if (!state) return;
    if (state.raf) cancelAnimationFrame(state.raf);
    active.delete(el);
  }

/**
 * Animate `el.textContent` from `from` to `to`.
 * options.format: v => string (required for currency text)
 * options.duration: ms (default 560, 0 = no animation)
 */
export function rollNumber(el, from, to, options = {}){
    if (!el) return;
    cancelRoll(el);
    const format = options.format || (v => String(Math.round(v)));
    const finalText = format(to);
    const start = Number(from);
    const end = Number(to);
    const settle = () => {
      el.textContent = finalText;
      el.classList.remove('is-rolling');
      el.removeAttribute('aria-label');
    };
    if (!isFinite(start) || !isFinite(end) || start === end || options.duration === 0 || prefersReducedMotion()) {
      settle();
      return;
    }
    const duration = options.duration === undefined ? 560 : options.duration;
    const t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    el.classList.add('is-rolling');
    el.setAttribute('aria-label', finalText);
    el.textContent = format(start);
    const tick = now => {
      if (!el.isConnected) { active.delete(el); return; }
      const t = Math.max(0, Math.min(1, (now - t0) / duration));
      if (t >= 1) {
        active.delete(el);
        settle();
        return;
      }
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = format(start + (end - start) * eased);
      active.set(el, { raf: requestAnimationFrame(tick) });
    };
    active.set(el, { raf: requestAnimationFrame(tick) });
  }
