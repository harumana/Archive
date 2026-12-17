/**
 * URL allow-list for values that end up in an `href`/`src` attribute (always
 * through `esc()`), in `window.open`, or in an export link.
 *
 * Content that reaches these places comes from YouTube RSS, Holodex, X posts,
 * and the user's own entries — all of it outside our control. `esc()` already
 * stops attribute break-out; this stops the other half, a scheme the browser
 * executes (`javascript:`, `vbscript:`, `data:` documents) or a protocol we
 * never meant to link to.
 *
 * Allowed for links: `http:`, `https:`, and the in-app forms `/path`, `./path`,
 * `#fragment`. Everything else — including protocol-relative `//host`, which
 * would silently leave the site — becomes an empty string, so callers can skip
 * rendering the attribute or the click.
 *
 * Images get `safeImgUrl()` on top, which also accepts the inline formats the
 * app itself produces (`data:image/…` placeholders and quote cards) plus `blob:`
 * for locally captured photos.
 */

const CONTROL_RE = /[\u0000-\u001f\u007f]/g;

const DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|svg\+xml)[;,]/i;

const BLOB_RE = /^blob:/i;

function normalize(value){
    return String(value == null ? '' : value).replace(CONTROL_RE, '').trim();
  }

export function safeUrl(value){
    const s = normalize(value);
    if (!s) return '';
    if (s[0] === '#') return s;
    if (s[0] === '/') return s[1] === '/' ? '' : s;      // `//host` 는 외부로 나가는 주소
    if (s.startsWith('./')) return s;
    if (/^https?:\/\//i.test(s)) return s;
    return '';
  }

export function safeImgUrl(value){
    const s = normalize(value);
    if (!s) return '';
    if (DATA_IMAGE_RE.test(s)) return s;
    if (BLOB_RE.test(s)) return s;
    return safeUrl(s);
  }
