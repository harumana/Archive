/**
 * Text utilities: normalisation, kana-to-hangul transliteration, search-term
 * expansion, and synonym-aware matching used by the search and filter layers.
 */

export function ytVideoIdOf(q){
    const s = String(q || '').trim();
    if (!s) return '';
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    const m = s.match(/(?:youtu\.be\/|[?&]v=|youtube\.com\/(?:shorts|live|embed|v)\/|\/v\/)([A-Za-z0-9_-]{11})/i);
    return m ? m[1] : '';
  }

const KANA_BASE = {
    'ア':'아','イ':'이','ウ':'우','エ':'에','オ':'오','カ':'카','キ':'키','ク':'쿠','ケ':'케','コ':'코',
    'サ':'사','シ':'시','ス':'스','セ':'セ','ソ':'소','タ':'타','チ':'치','ツ':'츠','テ':'테','ト':'토',
    'ナ':'나','ニ':'니','ヌ':'누','ネ':'네','ノ':'노','ハ':'하','ヒ':'히','フ':'후','ヘ':'헤','ホ':'호',
    'マ':'마','ミ':'미','ム':'무','メ':'메','モ':'モ','ヤ':'야','ユ':'유','ヨ':'요','ラ':'라','リ':'리',
    'ル':'루','レ':'레','ロ':'로','ワ':'와','ヲ':'오','ヰ':'이','ヱ':'에','ガ':'가','ギ':'기','グ':'구',
    'ゲ':'게','ゴ':'고','ザ':'자','ジ':'지','ズ':'즈','ゼ':'제','ゾ':'조','ダ':'다','ヂ':'지','ヅ':'즈',
    'デ':'데','ド':'도','バ':'바','ビ':'비','ブ':'부','ベ':'베','ボ':'보','パ':'파','ピ':'피','プ':'푸',
    'ペ':'페','ポ':'포','ヴ':'부','ァ':'아','ィ':'이','ゥ':'우','ェ':'에','ォ':'오','ャ':'야','ュ':'유',
    'ョ':'요','ヮ':'와','ヵ':'카','ヶ':'케','ヽ':'','ヾ':'',
    'あ':'아','い':'이','う':'우','え':'에','お':'오','か':'카','き':'키','く':'쿠','け':'케','こ':'코',
    'さ':'사','し':'시','す':'스','せ':'세','そ':'소','た':'타','ち':'치','つ':'츠','て':'테','と':'토',
    'な':'나','に':'니','ぬ':'누','ね':'네','の':'노','は':'하','ひ':'히','ふ':'후','へ':'헤','ほ':'호',
    'ま':'마','み':'미','む':'무','め':'메','も':'모','や':'야','ゆ':'유','よ':'요','ら':'라','り':'리',
    'る':'루','れ':'레','ろ':'로','わ':'와','を':'오','が':'가','ぎ':'기','ぐ':'구','げ':'게','ご':'고',
    'ざ':'자','じ':'지','ず':'즈','ぜ':'제','ぞ':'조','だ':'다','ぢ':'지','づ':'즈','で':'데','ど':'도',
    'ば':'바','び':'비','ぶ':'부','べ':'베','ぼ':'보','ぱ':'파','ぴ':'피','ぷ':'푸','ぺ':'페','ぽ':'포',
    'ぁ':'아','ぃ':'이','ぅ':'우','ぇ':'에','ぉ':'오','ゃ':'야','ゅ':'유','ょ':'요','ゔ':'부'
  };

const KANA_DIGRAPH = {
    'キャ':'캬','キュ':'큐','キョ':'쿄','シャ':'샤','シュ':'슈','ショ':'쇼','チャ':'차','チュ':'추','チョ':'초',
    'ニャ':'냐','ニュ':'뉴','ニョ':'뇨','ヒャ':'햐','ヒュ':'휴','ヒョ':'효','ミャ':'먀','ミュ':'뮤','ミョ':'묘',
    'リャ':'랴','リュ':'류','リョ':'료','ギャ':'갸','ギュ':'규','ギョ':'교','ジャ':'자','ジュ':'주','ジョ':'조',
    'ビャ':'뱌','ビュ':'뷰','ビョ':'뵤','ピャ':'퍄','ピュ':'퓨','ピョ':'표','ファ':'파','フィ':'피','フェ':'페',
    'フォ':'포','ティ':'티','ディ':'디','デュ':'듀','トゥ':'투','ドゥ':'두','ツィ':'치','ウィ':'위','ウェ':'웨',
    'ウォ':'워','シェ':'셰','ジェ':'제','チェ':'체','ツェ':'체','スィ':'시','ズィ':'지','ヴァ':'바','ヴィ':'비',
    'ヴェ':'베','ヴォ':'보','きゃ':'캬','きゅ':'큐','きょ':'쿄','しゃ':'샤','しゅ':'슈','しょ':'쇼',
    'ちゃ':'차','ちゅ':'추','ちょ':'초','にゃ':'냐','にゅ':'뉴','にょ':'뇨','りゃ':'랴','りゅ':'류','りょ':'료',
    'じゃ':'자','じゅ':'주','じょ':'조','びゃ':'뱌','びゅ':'뷰','びょ':'뵤','ぴゃ':'퍄','ぴゅ':'퓨','ぴょ':'표'
  };

function _addCoda(ch, jong){
    const code = String(ch || '').charCodeAt(0) - 0xAC00;
    if (!(code >= 0 && code < 11172)) return '';
    if (code % 28) return '';
    return String.fromCharCode(0xAC00 + Math.floor(code / 28) * 28 + jong);
  }

function _kanaConv(src, jong){
    const s = String(src || '');
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const two = s.slice(i, i + 2);
      if (KANA_DIGRAPH[two]) { out += KANA_DIGRAPH[two]; i++; continue; }
      const c = s[i];
      if (c === 'ン' || c === 'ん') {
        const t = _addCoda(out.slice(-1), jong);
        out = t ? out.slice(0, -1) + t : out + (jong === 4 ? '은' : '응');
        continue;
      }
      if (c === 'ッ' || c === 'っ' || c === 'ー' || c === '・' || c === 'ｰ') continue;
      out += (KANA_BASE[c] != null ? KANA_BASE[c] : c);
    }
    return out;
  }

const _kanaCache = new Map();

export function kanaToHangul(src){
    const s = String(src || '');
    if (!/[\u3040-\u30ff]/.test(s)) return s;
    const hit = _kanaCache.get(s);
    if (hit != null) return hit;
    const v = _kanaConv(s, 4);
    if (_kanaCache.size > 4000) _kanaCache.clear();
    _kanaCache.set(s, v);
    return v;
  }

export function kanaToHangulCoda(src){
    const s = String(src || '');
    if (!/[\u3040-\u30ff]/.test(s)) return s;
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const two = s.slice(i, i + 2);
      if (KANA_DIGRAPH[two] && two !== 'ル') { out += KANA_DIGRAPH[two]; i++; continue; }
      const c = s[i];
      if (c === 'ル' || c === 'る') {
        const t = _addCoda(out.slice(-1), 8);
        if (t) { out = out.slice(0, -1) + t; continue; }
        out += '루';
        continue;
      }
      out += (KANA_BASE[c] != null ? KANA_BASE[c] : c);
    }
    return out;
  }

export function kanaToHangulAlt(src){
    const s = String(src || '');
    if (!/[\u3040-\u30ff]/.test(s)) return s;
    return _kanaConv(s, 21);
  }

const _JUNG_SAME = {0:2,2:0,4:6,6:4,5:7,7:5,8:12,12:8,13:17,17:13,1:3,3:1};

function hangulLoose(s){
    let out = '';
    const src = String(s || '');
    for (let i = 0; i < src.length; i++) {
      const code = src.charCodeAt(i) - 0xAC00;
      if (!(code >= 0 && code < 11172)) { out += src[i]; continue; }
      let cho = Math.floor(code / 588), jung = Math.floor((code % 588) / 28), jong = code % 28;
      if (_JUNG_SAME[jung] != null) jung = _JUNG_SAME[jung];
      if (jong === 4) jong = 21;
      out += String.fromCharCode(0xAC00 + (cho * 21 + jung) * 28 + jong);
    }
    return out;
  }

const _looseCache = new Map();

export function hangulLooseCached(s){
    const k = String(s || '');
    const hit = _looseCache.get(k);
    if (hit != null) return hit;
    const v = hangulLoose(k);
    if (_looseCache.size > 4000) _looseCache.clear();
    _looseCache.set(k, v);
    return v;
  }

export const KANA_RE = /[\u3040-\u30ff\u31f0-\u31ff]/;
