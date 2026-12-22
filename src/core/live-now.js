/**
 * Unified "live right now" state — the one place the rest of the app asks
 * whether an item is live, so every indicator (top LIVE strip pill, channel
 * rail red dot, calendar day cell `LIVE` badge, daily panel / list card
 * `LIVE` tag) treats YouTube live streams and external `isLive: true` items
 * (TwitCasting …) the same way and drops the mark as soon as the stream ends.
 *
 * `features/live.js` publishes the ids currently live from the Holodex live
 * list (my strip, schedule-linked lives, visible `All Streams` minus hidden
 * livers) plus external `isLive: true` items. Items that carry `isLive: true`
 * themselves (TwitCasting entries in `data/channels/*.json`, schedule entries
 * in `data/schedules.json`) are live without waiting for a publish.
 *
 * Pure state on purpose: `services`/`core` can read it without importing the
 * live feature.
 */

let liveIds = new Set();

/** Publish the set of item ids that are live now. Returns true when it changed. */
export function setLiveNowIds(ids){
  const next = new Set();
  (ids || []).forEach(id => { if (id) next.add(String(id)); });
  let changed = next.size !== liveIds.size;
  if (!changed) {
    for (const id of next) { if (!liveIds.has(id)) { changed = true; break; } }
  }
  liveIds = next;
  return changed;
}

/** Ids of YouTube/external items currently live (for tests and callers that need the set). */
export function liveNowIds(){ return liveIds; }

/** Is this calendar/list item live right now — external `isLive: true` or in today's live set? */
export function isItemLive(it){
  if (!it) return false;
  if (it.isLive === true) return true;
  return !!(it.id && liveIds.has(String(it.id)));
}
