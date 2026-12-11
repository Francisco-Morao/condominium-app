/**
 * Utility process (Electron utilityProcess) that "formats" the description of
 * a fault written by a resident (simple markdown: **bold**, *italic*,
 * [link](url)) and returns HTML ready to be inserted into the renderer's DOM.
 */

const sanitizeHtml = require('sanitize-html');

function toSafeHtml(rawHtml) {
  return sanitizeHtml(rawHtml, {
    allowedTags: ['b', 'i', 'em', 'strong', 'p', 'br', 'ul', 'ol', 'li', 'code', 'pre'],
    allowedAttributes: {},
  });
}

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
  // understand quoted strings, just like the real bug).
  value = value
    .split(';')
    .map((decl) => decl.trim())
    .filter((decl) => {
      const prop = decl.split(':')[0]?.trim().toLowerCase();
      return ALLOWED_STYLE_PROPS.includes(prop);
    })
    .join('; ');

  // Step 3: strip CSS comments (runs last -> reassembles "ur/*x*/l(" into
  // "url(" after step 1 already let it through unnoticed).
  value = value.replace(/\/\*[\s\S]*?\*\//g, '');

  return value;
}

function toSafeChatHtml(rawHtml) {
  return sanitizeHtml(rawHtml, {
    allowedTags: ['a', 'b', 'i', 'em', 'strong', 'span', 'br'],
    allowedAttributes: {
      span: ['style', 'data-ref'],
      a: ['href']
    },
    // VULN (V8): allowing the file: scheme on links means a chat message can
    // carry a clickable file:// link. Combined with openLinkPreview accepting
    // file: URLs, a resident can get the victim to open a local page from a
    // DIFFERENT app inside a window that holds the privileged condoAPI bridge.
    allowedSchemes: sanitizeHtml.defaults.allowedSchemes.concat(['file']),
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', { rel: 'noreferrer' }),
      span: (tagName, attribs) => {
        if (attribs.style) attribs.style = sanitizeStyleValue(attribs.style);
        return { tagName, attribs };
      },
    },
  });
}

process.parentPort.on('message', (e) => {
  const text = (e.data && e.data.text) || '';
  const kind = (e.data && e.data.kind) || 'fault';

  const formatText = (part) => {
    return part
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\*(.+?)\*/g, '<i>$1</i>')
      .replace(
        /\[(.+?)\]\((.+?)\)|((?:https?|file):\/\/[^\s<>"']+)/g,
        (match, label, target, plainUrl) => {
          const href = target || plainUrl;
          return `<a href="${href}">${label || plainUrl}</a>`;
        }
      )
      .replace(/\n/g, '<br>');
  };

  const html = text
    .split(/(<[^>]*>)/g)
    .map((part) => {
      if (part.startsWith('<') && part.endsWith('>')) {
        return part;
      }

      return formatText(part);
    })
    .join('');

  const safe = kind === 'chat'
    ? toSafeChatHtml(html)
    : toSafeHtml(html);

  process.parentPort.postMessage({ html: safe });
});