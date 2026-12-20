/**
 * Channel presets (`?preset=jjoo`, `?preset=ogu`).
 * A preset decides which built-in channels, favourite defaults, and catalog
 * scope the app boots with.
 */

import { DEFAULT_FAV, JJOO_CHANNEL_IDS, OGU_CHANNEL_IDS, OGU_DEFAULT_FAV, OGU_PERSONAL_IDS, PERSONAL_IDS, PRESET_JJOO, PRESET_KEY, PRESET_OGU } from './constants.js';
import { toast } from './ui.js';
import { store } from './storage.js';

/* If localStorage is full the write below can fail — keep the preset for this
   session so the app still opens with its channels instead of a blank screen. */
let memPreset = '';

export function activePreset(){
    let v = null;
    try { v = store.getItem(PRESET_KEY); } catch (e) { v = null; }
    if (!v) v = memPreset;
    return (v === PRESET_JJOO || v === PRESET_OGU) ? v : '';
  }

export function presetChannelIds(){
    const p = activePreset();
    if (p === PRESET_OGU) return OGU_CHANNEL_IDS;
    if (p === PRESET_JJOO) return JJOO_CHANNEL_IDS;
    return [];
  }

export function presetPersonalIds(){
    const p = activePreset();
    if (p === PRESET_OGU) return OGU_PERSONAL_IDS;
    if (p === PRESET_JJOO) return PERSONAL_IDS;
    return [];
  }

export function presetDefaultFav(){
    const p = activePreset();
    if (p === PRESET_OGU) return OGU_DEFAULT_FAV;
    if (p === PRESET_JJOO) return DEFAULT_FAV;
    return [];
  }

export function builtinEnabled(){ return !!activePreset(); }

export function isOguUser(){ return activePreset() === PRESET_OGU; }

export function enableBuiltin(silent, name){
    const target = (name === PRESET_OGU || name === PRESET_JJOO) ? name : (activePreset() || PRESET_JJOO);
    memPreset = target;
    try { store.setItem(PRESET_KEY, target); } catch (e) {}
    if (!silent) toast(target === PRESET_OGU ? '전용 채널 프리셋을 불러왔어요' : '기본 채널(니지산지 8명)을 불러왔어요');
  }
