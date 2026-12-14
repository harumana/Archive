/**
 * Hidden livers on the live sheet.
 *
 * `All Streams` can hide the streams of livers I do not want to see. A favourite
 * still comes first: a stream whose title matched one of my channels belongs to
 * `Favorites` and stays there, whatever the hidden list says.
 *
 * Pure on purpose — the caller passes the list from `S.blockedLive` (persisted as
 * the `bg_blocked_livers` array, so the Drive backup carries it) and the test
 * runs this module in Node with no app state.
 */

/** A stored list as channel ids: trimmed, non-empty, no duplicates. */
export function normalizeBlocked(raw){
  const out = [];
  const seen = new Set();
  (Array.isArray(raw) ? raw : []).forEach(v => {
    const id = String(v == null ? '' : v).trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    out.push(id);
  });
  return out;
}

/** True when this channel id is on the hidden list. */
export function isLiveBlocked(list, chId){
  const id = String(chId == null ? '' : chId).trim();
  return !!id && normalizeBlocked(list).includes(id);
}

/** The list with this channel added, or taken off when it is already on it. */
export function toggleLiveBlock(list, chId){
  const id = String(chId == null ? '' : chId).trim();
  const cur = normalizeBlocked(list);
  if (!id) return cur;
  return cur.includes(id) ? cur.filter(x => x !== id) : cur.concat(id);
}

/**
 * The streams `All Streams` may show.
 *
 * @param {Array} items  live/upcoming items
 * @param {Array} blocked  hidden channel ids
 * @param {Function} [isFav]  item → true when it belongs to my strip; those are
 *   never hidden, because a favourite was named in the title
 * @returns {Array} the kept items, in the order they came in
 */
export function visibleLiveStreams(items, blocked, isFav){
  const list = Array.isArray(items) ? items : [];
  const set = new Set(normalizeBlocked(blocked));
  if (!set.size) return list.slice();
  return list.filter(x => {
    if (!x) return false;
    if (isFav && isFav(x)) return true;
    return !set.has(String(x.chId == null ? '' : x.chId).trim());
  });
}
