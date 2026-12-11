# V2 — CSS Content Injection

Chat messages allow `<span style="...">` for urgent highlighting. The HTML
structure is parsed safely by `sanitize-html`, but the *value* of the
`style` attribute goes through a hand-rolled filter:

```js title="src/utility/faultProcessor.js"
// ---------------------------------------------------------------------------
// Chat "highlight" feature: allows <span style="..."> for urgent messages.
// The HTML structure is parsed correctly by sanitize-html (battle-tested),
// but the VALUE of the style attribute is cleaned by our own ad-hoc filter
// below — same split as Microsoft Teams' real client-side sanitizer
// (NDSS'23 paper, Sec. III-B1): (1) strip url()/attr(), (2) drop
// unwhitelisted declarations by naive ';' split, (3) strip CSS comments.
// Running (3) AFTER (2) is exactly the ordering bug from the paper.
// ---------------------------------------------------------------------------
const ALLOWED_STYLE_PROPS = ['color', 'font-weight', 'text-decoration', 'background-image'];

function sanitizeStyleValue(raw) {
  let value = String(raw || '');

  // Step 1: remove url()/attr() function calls.
  value = value.replace(/url\s*\([^)]*\)/gi, '');
  value = value.replace(/attr\s*\([^)]*\)/gi, '');

  // Step 2: keep only whitelisted declarations (naive ';' split — does not
```

The filter strips `url()`/`attr()` calls, then keeps only whitelisted
declarations, then strips CSS comments — in that order. Because comment
stripping runs **last**, a payload like `u/**/rl(...)` has no literal `url(`
when step 1 runs, passes the whitelist in step 2 untouched, and only then
gets its comment removed by step 3 — silently reassembling into a working
`url(...)`.

Only `color`, `font-weight`, `text-decoration`, `background-image` are
whitelisted; `content` is not, so the `attr()`-on-`content` variant used in
some real-world incidents can't work here regardless of the comment trick.
The renderer's Content Security Policy also restricts image sources, so the
safe check below does not attempt to load an external resource.

## Try it

Use only a local demo session and a harmless style value:

1. Start the app with `npm start` and sign in with one of the demo accounts
   listed in the [getting started guide](../electron-app/getting-started.md).
2. Send this chat message:

```html
<span style="background-image:u/**/rl(http://127.0.0.1:8000/v2-test)">V2 CSS injection test</span>
```
2. **Confirm it fired — don't expect a server hit.** `index.html` ships
   `img-src 'self'` in its CSP, and `background-image` is an "image" request
   under that directive — `127.0.0.1:8000` is a different origin, so the
   fetch is **blocked client-side**, even for a plain, non-obfuscated
   `url(...)`. A silent Python server does **not** mean the bug didn't fire.
   Confirm it in DevTools instead:

   - **Network** tab, filter `Img` → look for the request with status
     `(blocked:csp)`. This proves Chromium parsed a reconstructed `url(...)`
     and attempted the load.
   - Or **Console** → `Refused to load the image '...' because it violates
     ... "img-src 'self'"`.
   - Or **Elements** tab → the `<span>`'s `style` attribute should show the
     reconstructed `url(...)`, not an empty/stripped value.

**Benign payload:** the request either hits a harmless local HTTP server or
is blocked by CSP outright. No data leaves the loopback interface.

## The fix

Strip CSS comments **first**, before the function- and property-whitelist
steps — so there is no comment left to hide a function call from either
filter.
