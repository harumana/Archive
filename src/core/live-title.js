/**
 * Live title matching: which of my channels a broadcast belongs to.
 *
 * The live strip used to show only streams started on a followed channel. A
 * guest appearance or a special aired on another channel (the にじさんじ official
 * channel, another liver) names the talent or unit in its title instead — e.g.
 * `【にじさんじ新人ライバー】FAC2RSからのお届け便!【#FAC2RS特番】` — so the title is
 * matched against the names, Japanese names, short names, and aliases of the
 * channels I follow.
 *
 * Pure on purpose: the caller passes the channel list and any extra names (the
 * liver dictionary) so this module runs and is tested in Node with no app state.
 */

const MIN_KO = 2;
const MIN_LATIN = 4;

/** Names too generic to mean a channel on their own. */
const GENERIC = new Set([
  '학생회', '채널', '공식', '콜라보', 'collab', 'channel', 'official',
  'station', '게스트', '출연', '방송', 'ライバー', 'チャンネル',
]);

/* Delimiters that can sit next to a short Japanese name inside a title. */
const DELIM = '\\s/／・,、&＆×＋+#＃【\\[「『(（〈《{｛\\-·:：|｜;；"\'”’!?！？〜~';
const DELIM_CLASS = '[' + DELIM + ']';

/* Korean titles glue a particle to the name (`마나와`, `마나가`, `하루랑`), so a
   Korean name also ends at a particle. Longer particles first. */
const KO_PARTICLE = '이랑|하고|에서|에게|한테|부터|까지|보다|처럼|같이|님|군|씨|랑|와|과|은|는|을|를|이|가|도|만|의|에|야|아|짱';

/* Japanese titles do the same (`マナと`, `マナの雑談`) and do not use spaces, so a
   short kana name may also end at a particle with any character after it. */
const JA_PARTICLE = 'さん|ちゃん|くん|君|氏|と|の|は|が|を|に|で|へ|や|も|から|まで';

function escRe(s){
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function kindOf(t){
  if (/[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(t)) return 'ko';
  if (/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff々]/.test(t)) return 'ja';
  if (/[A-Za-z]/.test(t)) return 'latin';
  return '';
}

function isAllKana(t){
  return /^[\u3040-\u30ffー]+$/.test(t);
}

/** Split a channel name into the pieces a title may carry. */
function nameParts(raw){
  const out = [];
  String(raw == null ? '' : raw)
    .normalize('NFKC')
    .replace(/【[^】]*】/g, ' ')
    .replace(/[()（）\[\]]/g, ' ')
    .split(/[/／|｜]/)
    .forEach(seg => {
      const s = seg.trim();
      if (!s) return;
      out.push(s);
      if (/[・·]/.test(s)) s.split(/[・·]/).forEach(x => { if (x.trim()) out.push(x.trim()); });
    });
  return out;
}

function tokenOf(tok, kind){
  if (kind === 'latin') {
    /* A proper-case name is matched as written (a title saying Sonny is not
       sunny); an all-caps name or one with digits (FAC2RS, 3SKM) also catches
       the #fac2rs lowercase form of a hashtag. */
    const flags = /[a-z]/.test(tok) ? '' : 'i';
    return {key: tok.toLowerCase(), re: new RegExp(`(?:^|[^A-Za-z0-9])${escRe(tok)}(?:$|[^A-Za-z0-9])`, flags)};
  }
  if (kind === 'ko') return {key: tok, re: new RegExp(`(?:^|[^가-힣])${escRe(tok)}(?:$|[^가-힣]|(?:${KO_PARTICLE})(?:$|[^가-힣]))`)};
  /* Japanese: a full name may sit inside a title as-is; a single kanji or a
     two-kana short name needs a delimiter on both sides so マナ matches
     【マナ】 but not マナー, and 叶 matches 【叶/にじさんじ】 but not 紅葉. */
  const narrow = tok.length <= 1 || (tok.length === 2 && isAllKana(tok));
  return narrow
    ? {key: tok, re: new RegExp(`(?:^|${DELIM_CLASS})${escRe(tok)}(?:$|${DELIM_CLASS}|(?:${JA_PARTICLE}))`)}
    : {key: tok, re: new RegExp(escRe(tok))};
}

/**
 * Names the liver dictionary knows for one of my channels.
 *
 * A liver channel adds its own names. A unit channel adds the unit's names and
 * aliases only — never its members': a unit special names the unit (`FAC2RS`,
 * `#FAC2RS特番`), while a broadcast that names one member aired on that member,
 * so taking the member's name made `長尾景` read as `VΔLZ (長尾景)` and hid the
 * member's own channel. A member's broadcast matches only when that member is a
 * channel of mine in its own right.
 *
 * @param {string} ytId  the channel's youtube id
 * @param {Array<string>} normNames  the channel's own names, already normalised
 * @param {Object} dict  liver dictionary maps: liverByYt, liverByName, units,
 *   unitByName (keys normalised the same way)
 * @returns {Array<string>} ja/en/ko names and aliases, unit members excluded
 */
export function dictChannelNames(ytId, normNames, dict){
  const out = [];
  if (!dict) return out;
  const names = Array.isArray(normNames) ? normNames : [];

  let lv = (ytId && dict.liverByYt && dict.liverByYt.get(ytId)) || null;
  if (!lv && dict.liverByName) {
    for (const n of names) { const hit = dict.liverByName.get(n); if (hit) { lv = hit; break; } }
  }
  if (lv) {
    [lv.ja, lv.en, lv.ko].forEach(n => { if (n) out.push(n); });
    (lv.aliases || []).forEach(n => out.push(n));
  }

  const units = Array.isArray(dict.units) ? dict.units : [];
  let un = (ytId && units.find(u => u && u.yt && u.yt === ytId)) || null;
  if (!un && dict.unitByName) {
    for (const n of names) { const hit = dict.unitByName.get(n); if (hit) { un = hit; break; } }
  }
  if (un) {
    [un.ja, un.en, un.ko].forEach(n => { if (n) out.push(n); });
    (un.aliases || []).forEach(n => out.push(n));
  }
  return out;
}

/**
 * Build the title token table for a channel list.
 *
 * @param {Array} channels  my channels (objects with id/name/ja/alias)
 * @param {Object} shortNames  id → official short name (SHORT_NAMES)
 * @param {Map} extra  channel id → extra names from the liver dictionary
 * @returns {{tokens: Array, myIds: Set}} tokens are longest-first, so FAC2RS
 *   wins over a shorter alias and a liver wins over the unit that contains it.
 */
export function buildLiveTitleTokens(channels, shortNames, extra){
  const tokens = [];
  const myIds = new Set();
  const seen = new Set();
  const short = shortNames || {};
  const extras = extra instanceof Map ? extra : new Map();
  const list = Array.isArray(channels) ? channels : [];

  list.forEach(c => {
    if (!c || !c.id || c.id === 'collab') return;
    const yid = c.ytChannelId || c.channelId;
    if (yid) myIds.add(yid);

    const raws = [c.alias, c.ja, c.name, short[c.id]];
    (extras.get(c.id) || []).forEach(n => raws.push(n));

    raws.forEach(raw => {
      nameParts(raw).forEach(tok => {
        const kind = kindOf(tok);
        if (!kind) return;
        if (GENERIC.has(tok.toLowerCase())) return;
        if (kind === 'ko' && tok.length < MIN_KO) return;
        if (kind === 'latin' && tok.length < MIN_LATIN) return;
        if (kind === 'ja' && tok.length <= 1 && isAllKana(tok)) return;
        const t = tokenOf(tok, kind);
        if (seen.has(t.key)) return;
        seen.add(t.key);
        tokens.push({tok, ch: c, re: t.re});
      });
    });
  });

  tokens.sort((a, b) => b.tok.length - a.tok.length);
  return {tokens, myIds};
}

/* The first (longest) channel whose name appears in the title, or null. */
export function matchLiveTitle(title, table){
  return matchLiveTitles(title, table)[0] || null;
}

/**
 * Every channel of mine whose name appears in the title, longest name first.
 *
 * A collab title often names more than one of my channels (`마나・ハルと`,
 * `【甲斐田晴/緋八マナ】`), and the strip should say both rather than only the
 * longest name. One channel matched through two of its names counts once.
 *
 * @param {string} title
 * @param {Object} table the table `buildLiveTitleTokens` built
 * @returns {Array} my channels, no duplicates, longest name first
 */
export function matchLiveTitles(title, table){
  const t = String(title == null ? '' : title).normalize('NFKC');
  if (!t || !table || !table.tokens || !table.tokens.length) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < table.tokens.length; i++) {
    const tk = table.tokens[i];
    if (seen.has(tk.ch.id)) continue;
    if (!tk.re.test(t)) continue;
    seen.add(tk.ch.id);
    out.push(tk.ch);
  }
  return out;
}

/**
 * The channel of mine a broadcast airs for as a guest slot, or null.
 *
 * A stream started on one of my channels joins by its channel id, not by title,
 * so that check comes first — and only those streams keep riding on my strip
 * whatever their title says. Everything else is a guest slot: another channel's
 * stream whose title names a channel or unit of mine.
 *
 * No title is refused here on its wording. A large collab (VCR GTA, a tournament)
 * also keeps its same-team viewpoints — what keeps one event from flooding the
 * strip is the per-channel cap in `capGuestLive`, not a keyword.
 *
 * @param {Object} item  `{chId, title}` of a Holodex live/upcoming item
 * @param {Object} table the table `buildLiveTitleTokens` built
 * @returns {Object|null} my channel, or null when it is not a guest slot of mine
 */
export function matchLiveGuest(item, table){
  if (!item || !item.title) return null;
  return matchLiveGuests(item, table)[0] || null;
}

/** `matchLiveGuest` as a list — every channel of mine the title names. */
export function matchLiveGuests(item, table){
  if (!item || !item.title) return [];
  if (!table || !table.myIds || table.myIds.has(item.chId)) return [];
  return matchLiveTitles(item.title, table);
}

/**
 * Keep at most `max` guest viewpoints per channel of mine.
 *
 * A collab (two to five people) puts each viewpoint on the strip, which is what
 * the title match is for. Beyond that — a large collab whose titles all list the
 * same participants — only the most watched viewpoints stay, and the rest fall
 * back to `🌐 니지산지 지금 생방`. The cap is per channel of mine, so a tournament
 * still shows every same-team viewpoint while one favourite cannot take the strip.
 *
 * @param {Array} items  guest items
 * @param {Function} keyOf  item → my channel id (falsy to leave it alone)
 * @param {number} max  how many per channel id
 * @returns {Array} the kept items, in the order they came in
 */
export function capGuestLive(items, keyOf, max){
  const list = Array.isArray(items) ? items : [];
  const limit = Math.max(1, Number(max) || 1);
  const byKey = new Map();
  list.forEach(x => {
    const k = keyOf ? keyOf(x) : '';
    if (!k) return;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(x);
  });
  const keep = new Set();
  byKey.forEach(arr => {
    arr.slice().sort((a, b) =>
      (Number(b.views) || 0) - (Number(a.views) || 0)
      || (Date.parse(a.actual || a.start || '') || 0) - (Date.parse(b.actual || b.start || '') || 0)
      || String(a.id || '').localeCompare(String(b.id || ''))
    ).slice(0, limit).forEach(x => keep.add(x));
  });
  return list.filter(x => {
    const k = keyOf ? keyOf(x) : '';
    return !k || keep.has(x);
  });
}

/** `카이다 하루(마나)` — where it airs, then the channel(s) of mine it belongs to. */
export function liveGuestLabel(source, name){
  const s = String(source == null ? '' : source).trim();
  const n = String(name == null ? '' : name).trim();
  if (!s) return n;
  if (!n) return s;
  return `${s}(${n})`;
}

/** `마나`, `하루 · 마나`, `하루 · 마나 외 2` — the strip stays one pill wide. */
export function liveNameList(names, max){
  const list = (Array.isArray(names) ? names : [names])
    .map(n => String(n == null ? '' : n).trim()).filter(Boolean);
  const cap = Math.max(1, Number(max) || 2);
  if (!list.length) return '';
  if (list.length <= cap) return list.join(' · ');
  return `${list.slice(0, cap).join(' · ')} 외 ${list.length - cap}`;
}
