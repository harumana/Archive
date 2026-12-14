/**
 * Station broadcasts on a unit channel that holds one of my livers.
 *
 * `ChroNoiR`, `VOLTACTION`, `Oriens` and the rest keep a `… Station` stream
 * running around the clock. A unit channel switched off in the channel settings
 * leaves the live strip, which is right for a unit special — but a station is
 * still one of my favourites broadcasting: 카나에 is in `ChroNoiR`, 카나토 in
 * `VOLTACTION`. So a station on a unit channel that one of my livers belongs to
 * stays under `Favorites`, and a unit none of my livers is in (`Speciale` with no
 * member of mine) keeps its station at the bottom of `All Streams`.
 *
 * Pure on purpose: the caller passes my channel ids and the channel catalogue, so
 * this module runs and is tested in Node with no app state.
 */

import { UNIT_MEMBERS } from './constants.js';

/**
 * Unit channel ids whose members include one of my livers.
 *
 * `UNIT_MEMBERS` lists a liver with the units they belong to (`kanae` → `kanae`,
 * `chronoir`, `seitokai`). The liver's own entry is skipped — the caller already
 * counts a channel of mine as mine — and a unit I follow in its own right stays
 * out too, so this set only carries units no channel of mine reaches directly.
 *
 * @param {Array<string>} personalIds  my livers and custom channels
 * @param {Array} channels  every channel in the app, for a custom unit's `members`
 * @returns {Set<string>} unit channel ids (`chronoir`, `voltaction`, …)
 */
export function unitsWithMyLivers(personalIds, channels){
  const mine = new Set((Array.isArray(personalIds) ? personalIds : []).filter(Boolean));
  const out = new Set();
  mine.forEach(id => {
    (UNIT_MEMBERS[id] || []).forEach(u => { if (u && !mine.has(u)) out.add(u); });
  });
  /* A unit I added myself carries its members on the channel record. */
  (Array.isArray(channels) ? channels : []).forEach(c => {
    if (!c || !c.id || mine.has(c.id)) return;
    if (Array.isArray(c.members) && c.members.some(m => mine.has(m))) out.add(c.id);
  });
  return out;
}

/**
 * YouTube ids of those unit channels, for checking a live item's `chId`.
 *
 * @param {Array<string>} personalIds  my livers and custom channels
 * @param {Array} channels  every channel in the app
 * @returns {Set<string>} youtube channel ids, empty when no unit applies
 */
export function stationYtIds(personalIds, channels){
  const units = unitsWithMyLivers(personalIds, channels);
  const out = new Set();
  if (!units.size) return out;
  (Array.isArray(channels) ? channels : []).forEach(c => {
    if (!c || !units.has(c.id)) return;
    const yid = c.ytChannelId || c.channelId;
    if (yid) out.add(yid);
  });
  return out;
}

/**
 * Whether a station broadcast belongs under `Favorites`.
 *
 * Only a station qualifies: a regular broadcast on a unit channel I switched off
 * stays in `All Streams`, as it did before.
 *
 * @param {Object} item  a Holodex live/upcoming item
 * @param {Set<string>} ids  the set `stationYtIds` returned
 * @param {Function} isStation  `isAlwaysOnLive` in the app
 * @returns {boolean}
 */
export function isMineStation(item, ids, isStation){
  if (!item || !item.chId || !ids || !ids.has(item.chId)) return false;
  return isStation ? !!isStation(item) : true;
}
