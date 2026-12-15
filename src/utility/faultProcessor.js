/**
 * Utility process (Electron utilityProcess) that formats chat messages
 * (simple markdown: **bold**, *italic*, [link](url)) and returns HTML ready
 * to be inserted into the renderer's DOM. Used only for chat (chat:format in
 * chat.js) — there is no other caller and no other kind of input.
 */

const sanitizeHtml = require('sanitize-html');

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
    allowedTags: ['a', 'b', 'i', 'em', 'strong', 'span', 'br'], // allow only a few tags, no <script>, <img>, etc.
    allowedAttributes: { 
      span: ['style', 'data-ref'],
      a: ['href']
    }, // allow only style and data-ref on <span>, href on <a>

    // VULN (V8): allowing the file: scheme on links means a chat message can
    // carry a clickable file:// link. Combined with openLinkPreview accepting
    // file: URLs, a resident can get the victim to open a local page from a
    // DIFFERENT app inside a window that holds the privileged condoAPI bridge.
    allowedSchemes: sanitizeHtml.defaults.allowedSchemes.concat(['file']), // default: ['http', 'https', 'mailto', ...] only need to add 'file'

    transformTags: {
      a: sanitizeHtml.simpleTransform('a', { rel: 'noreferrer' }),
      span: (tagName, attribs) => {
        if (attribs.style) attribs.style = sanitizeStyleValue(attribs.style);
        return { tagName, attribs };
      },
    },
  });
}

// Entry point: the main process sends { text } and waits for the reply on
// the same channel (see formatViaUtilityProcess in chat.js).
process.parentPort.on('message', (e) => {
  const text = (e.data && e.data.text) || ''; // should always be a string

  const formatText = (part) => { // apply 4 regex to normal text
    return part
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>') // bold - **text** -> <b>texto</b>
      .replace(/\*(.+?)\*/g, '<i>$1</i>') // italic - *text* -> <i>texto</i>
      .replace(
        // matches "[label](url)" OR a bare http(s)/file link typed as text
        // transforms them into <a href="url">label</a> or <a href="url">url</a>
        /\[(.+?)\]\((.+?)\)|((?:https?|file):\/\/[^\s<>"']+)/g,
        (match, label, target, plainUrl) => {
          const href = target || plainUrl;
          return `<a href="${href}">${label || plainUrl}</a>`;
        }
      ) // links
      .replace(/\n/g, '<br>'); // newlines - \n -> <br>
  };

  // This is a simple markdown-like formatter
  const html = text
    .split(/(<[^>]*>)/g)
    .map((part) => {
      if (part.startsWith('<') && part.endsWith('>')) {
        return part; // already a tag, leave as-is
      }

      return formatText(part); // plain text, apply the markdown rules
    })
    .join('');

  // Final step: strip down to the chat allow-list (data-ref, file: links -
  // see the VULN (V8) comment above).
  const safe = toSafeChatHtml(html);

  // Send the sanitized HTML back to the main process, which will forward it to the renderer.
  process.parentPort.postMessage({ html: safe });
});