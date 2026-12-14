/**
 * Application event bus.
 *
 * Keeps the dependency direction one-way: features and services announce what
 * happened ("render", "open tab", "zoom changed") and the app layer decides what
 * to do about it. Nothing below `src/app/` imports the app layer.
 *
 * `emit` is synchronous, so a handler runs in the same tick as the original
 * direct call did. Requests that return a promise (`requestRefresh`) resolve
 * once every handler has settled.
 */

export const EVENTS = Object.freeze({
  RENDER: 'render',
  LEDGER_RENDER: 'ledger:render',
  TAB: 'tab:open',
  ZOOM: 'calendar:zoom',
  REFRESH: 'refresh',
});

/** @type {Map<string, Set<Function>>} */
const listeners = new Map();

/**
 * Subscribe to an event.
 * @param {string} event one of {@link EVENTS}
 * @param {Function} handler
 * @returns {() => void} unsubscribe
 */
export function on(event, handler) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(handler);
  return () => listeners.get(event).delete(handler);
}

/**
 * Notify every subscriber. Handler return values are passed back so callers can
 * await asynchronous work if they need to.
 * @param {string} event
 * @param {*} [payload]
 * @returns {Array<Promise<*>|*>}
 */
export function emit(event, payload) {
  const set = listeners.get(event);
  if (!set || !set.size) return [];
  return [...set].map(handler => handler(payload));
}

/** Ask the app layer to repaint the current screen. */
export function requestRender() {
  emit(EVENTS.RENDER);
}

/** Ask the app layer to repaint the expense tracker. */
export function requestLedgerRender() {
  emit(EVENTS.LEDGER_RENDER);
}

/** Ask the app layer to switch screens. */
export function requestTab(tab) {
  return emit(EVENTS.TAB, tab)[0];
}

/** Ask the app layer to switch the calendar zoom (month / year). */
export function requestZoom(zoom) {
  return emit(EVENTS.ZOOM, zoom)[0];
}

/**
 * Ask the app layer to re-read its data. Resolves when the refresh settles, so
 * callers that used to `await softRefresh()` keep their ordering.
 */
export function requestRefresh() {
  return Promise.all(emit(EVENTS.REFRESH).map(result => Promise.resolve(result)));
}
