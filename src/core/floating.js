/**
 * Floating UI-lite: one shared helper that keeps small popovers, menus, and
 * autocomplete lists inside the viewport.
 *
 * It follows the Floating UI middleware order — offset → flip → shift — with a
 * fixed positioning strategy, so the same code works for a menu under a sticky
 * header and a list inside a scrollable bottom sheet. `padding` (8px by
 * default) is kept from every viewport edge. No dependency: ~120 lines.
 */

const DEFAULT_PADDING = 8;
const DEFAULT_OFFSET = 6;

/** element → cleanup function of the currently open placement */
const cleanups = new WeakMap();

function clamp(v, min, max){ return Math.max(min, Math.min(v, max)); }

function viewportSize(){
    const de = document.documentElement;
    return {
      w: (de && de.clientWidth) || window.innerWidth || 0,
      h: (de && de.clientHeight) || window.innerHeight || 0
    };
  }

/**
 * Place `floating` next to `anchor` and return the resolved placement.
 *
 * options:
 *   side: 'bottom' | 'top'          preferred side (default 'bottom')
 *   align: 'start' | 'end' | 'center'   (default 'start')
 *   offset: gap between anchor and floating (default 6)
 *   padding: viewport inner padding (default 8)
 *   matchWidth: use the anchor's width (default false)
 */
export function positionFloating(anchor, floating, options = {}){
    if (!anchor || !floating) return null;
    const side0 = options.side === 'top' ? 'top' : 'bottom';
    const align = options.align === 'end' ? 'end' : (options.align === 'center' ? 'center' : 'start');
    const offset = options.offset === undefined ? DEFAULT_OFFSET : options.offset;
    const padding = options.padding === undefined ? DEFAULT_PADDING : options.padding;
    const vp = viewportSize();

    const ar = anchor.getBoundingClientRect();
    const st = floating.style;
    st.position = 'fixed';
    st.right = 'auto';
    st.bottom = 'auto';
    st.margin = '0';
    st.maxWidth = Math.max(0, vp.w - padding * 2) + 'px';
    st.width = options.matchWidth ? Math.round(ar.width) + 'px' : '';
    st.left = '0px';
    st.top = '0px';

    const fr = floating.getBoundingClientRect();
    const fw = fr.width;
    const fh = fr.height;

    /* flip: keep the preferred side when the floating box fits there; otherwise
       move to the opposite side when that has more room. */
    const below = vp.h - ar.bottom - offset - padding;
    const above = ar.top - offset - padding;
    let side = side0;
    if (side0 === 'bottom' && fh > below && above > below) side = 'top';
    else if (side0 === 'top' && fh > above && below > above) side = 'bottom';

    /* offset + cross-axis alignment */
    let left;
    if (align === 'end') left = ar.right - fw;
    else if (align === 'center') left = ar.left + (ar.width - fw) / 2;
    else left = ar.left;
    let top = side === 'top' ? ar.top - offset - fh : ar.bottom + offset;

    /* shift: clamp into the viewport with the padding kept on every edge. */
    left = clamp(left, padding, Math.max(padding, vp.w - fw - padding));
    top = clamp(top, padding, Math.max(padding, vp.h - fh - padding));

    st.left = Math.round(left) + 'px';
    st.top = Math.round(top) + 'px';
    floating.dataset.floatSide = side;
    return { side, left, top, width: fw, height: fh };
  }

/**
 * Position now and keep it in place while the page (or a scrollable sheet)
 * scrolls, resizes, or the popover's own content changes size.
 * Returns a cleanup function; `openFloating` stores it for you.
 */
export function bindFloating(anchor, floating, options = {}){
    if (!anchor || !floating) return () => {};
    positionFloating(anchor, floating, options);
    let raf = 0;
    let ro = null;
    function off(){
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
      if (ro) { try { ro.disconnect(); } catch (e) {} ro = null; }
    }
    function update(){
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!anchor.isConnected || !floating.isConnected) { off(); cleanups.delete(floating); return; }
        if (floating.hidden) return;
        positionFloating(anchor, floating, options);
      });
    }
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    if (typeof ResizeObserver === 'function') {
      try {
        ro = new ResizeObserver(update);
        ro.observe(floating);
        ro.observe(anchor);
      } catch (e) { ro = null; }
    }
    return off;
  }

/** Track a popover the caller just un-hid (hidden = false). */
export function openFloating(anchor, floating, options = {}){
    closeFloating(floating);
    const off = bindFloating(anchor, floating, options);
    cleanups.set(floating, off);
    return off;
  }

/** Stop tracking a popover (call when hiding or removing it). */
export function closeFloating(floating){
    if (!floating) return;
    const off = cleanups.get(floating);
    if (!off) return;
    cleanups.delete(floating);
    try { off(); } catch (e) {}
  }
