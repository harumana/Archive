/**
 * Small UI primitives shared by every screen: loading bar and toast messages.
 */

import { $, loadBar } from './dom.js';
import { S } from './store.js';
import { esc } from './utils/format.js';

export function setLoading(on){ loadBar.classList.toggle('on', !!on); }

let toastTimer = null;

export function toast(msg, act){
    const el = $('toast');

    el.classList.toggle('lift', S.tab === 'ledger' || document.body.classList.contains('fab-on'));
    if (act && act.label) {
      el.innerHTML = `<span>${esc(msg)}</span><button type="button" class="toast-act" id="toastAct">${esc(act.label)}</button>`;
      const b = $('toastAct');
      if (b) b.onclick = () => { el.classList.remove('show'); clearTimeout(toastTimer); act.onClick(); };
    } else {
      el.textContent = msg;
    }
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), act && act.label ? 3200 : 1600);
  }
