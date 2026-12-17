/**
 * Image fallback handling for markup that used to carry an inline `onerror`.
 *
 * A Content-Security-Policy without `'unsafe-inline'` blocks inline event
 * handler attributes, so the templates mark the behaviour instead —
 * `data-imgerr="hide"` or `data-imgerr="retry"` — and one capture-phase
 * listener here does the work for every image the app renders later.
 */

const HANDLERS = {
    // 깨진 프사는 빈 엑박 대신 지운다 (채널 이니셜 폴백이 뒤에 있다)
    hide: el => el.remove(),
    // 썸네일은 한 번만 다시 시도하고, 그래도 실패하면 감춘다
    retry: el => {
      if (!el.dataset.r) {
        el.dataset.r = '1';
        setTimeout(() => { el.src = el.src; }, 600);
      } else {
        el.style.display = 'none';
      }
    },
  };

let installed = false;

export function installImgErrorHandler(){
    if (installed) return;
    installed = true;
    document.addEventListener('error', ev => {
      const el = ev.target;
      if (!el || el.tagName !== 'IMG') return;
      const kind = el.getAttribute && el.getAttribute('data-imgerr');
      const handler = kind && HANDLERS[kind];
      if (handler) handler(el);
    }, true);
  }
