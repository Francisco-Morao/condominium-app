/**
 * Utility process (Electron utilityProcess) that "formats" the description of
 * a fault written by a resident (simple markdown: **bold**, *italic*,
 * [link](url)) and returns HTML ready to be inserted into the renderer's DOM.
 *
 * VULN [permissive parser -> feeds DOM-based Script Exec. in the renderer]:
 * this converter does not escape HTML entities nor remove tags already present
 * in the original text — it merely adds tags around markdown patterns. Any
 * <script>, <img onerror=...> or <iframe> written directly in the fault text
 * passes through untouched into the final HTML, which the renderer then inserts
 * via innerHTML (see src/renderer/renderer.js).
 */

process.parentPort.on('message', (e) => {
  const text = (e.data && e.data.text) || '';

  const html = text
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\*(.+?)\*/g, '<i>$1</i>')
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2">$1</a>')
    .replace(/\n/g, '<br>');

  process.parentPort.postMessage({ html });
});
