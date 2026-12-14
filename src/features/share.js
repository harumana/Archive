/**
 * Sharing helpers: clipboard copy, share payloads, and the request handed to Pickle.
 */

import { fmtDur, fmtTime, ytUrlOf } from '../core/utils/format.js';
import { chLabel } from '../services/channel-model.js';
import { itemTitle } from '../services/summaries.js';

export async function copyText(text){
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

export function copyPayload(it){
    const url = ytUrlOf(it);
    const head = `[${it.date}${it.time ? ' ' + fmtTime(it.time) : ''} · ${chLabel(it)}] ${it.title}`;
    return url ? `${head}\n${url}` : head;
  }

export function pickleRequest(it){
    const url = ytUrlOf(it);
    const tStr = fmtTime(it.time);
    const dStr = fmtDur(it.duration);
    const lines = [
      '이 방송 요약해줘.',
      '',
      `제목: ${itemTitle(it)}`,
      `채널: ${chLabel(it)}`,
      `날짜: ${it.date}${tStr ? ' ' + tStr : ''}${dStr ? ' (' + dStr + ')' : ''}`
    ];
    if (url) lines.push(`링크: ${url}`);
    lines.push('');
    lines.push('내용 빠짐없이 정리해줘.');
    lines.push(`그리고 내 드라이브 archive-backup.json 의 summaries["${it.id}"] 에 바로 넣어줘.`);
    lines.push("koTitle 에는 한국어 제목, text 에는 정리한 본문(어록 줄은 '│ ' 로 시작)을 넣고 updatedAt 은 지금 시각으로 맞춰줘.");
    return lines.join('\n');
  }
