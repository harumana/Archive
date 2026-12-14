/**
 * Cached DOM handles for the static shell defined in `index.html`.
 * Modules import these instead of re-querying the document on every render.
 */

export const $ = id => document.getElementById(id);

export const chipsEl = $('chips'), calGridEl = $('calGrid'), epListEl = $('epList');

export const monthLabelEl = $('monthLabel'), listTitleEl = $('listTitle'), listCountEl = $('listCount');

export const syncTimeEl = $('syncTime'), sheetBack = $('sheetBack'), sheetBody = $('sheetBody');

export const sheetEl = $('sheet'), editBack = $('editBack'), editBody = $('editBody'), editSheetEl = $('editSheet');

export const pickBack = $('pickBack'), pickBody = $('pickBody'), pickSheetEl = $('pickSheet');

export const grassBox = $('grassBox'), seriesBox = $('seriesBox');

export const anniStripEl = $('anniStrip'), loadBar = $('loadBar');

export const calColEl = $('calCol'), sideColEl = $('sideCol');

export const inboxPageEl = $('inboxPage'), settingsPageEl = $('settingsPage'), ledgerPageEl = $('ledgerPage');
