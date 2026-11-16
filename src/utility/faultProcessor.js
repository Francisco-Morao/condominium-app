/**
 * Utility process (Electron utilityProcess) that "formats" the description of
 * a fault written by a resident (simple markdown: **bold**, *italic*,
 * [link](url)) and returns HTML ready to be inserted into the renderer's DOM.
 */

const sanitizeHtml = require('sanitize-html');

function toSafeHtml(rawHtml) {
  return sanitizeHtml(rawHtml, {
    allowedTags: ['b', 'i', 'em', 'strong', 'p', 'br', 'ul', 'ol', 'li', 'code', 'pre'],
    allowedAttributes: {}, // nenhum atributo permitido => elimina onerror, src, href, etc.
  });
}

process.parentPort.on('message', (e) => {
  const text = (e.data && e.data.text) || '';

  const html = text
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\*(.+?)\*/g, '<i>$1</i>')
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2">$1</a>')
    .replace(/\n/g, '<br>');

  process.parentPort.postMessage({ html: toSafeHtml(html) });
});