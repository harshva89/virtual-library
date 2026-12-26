// Book-surface assets (spine / front / back). Replace these functions to plug in generated or supplied art.
import { canvasTexture } from './textures.js';

const CLOTH = ['#6e1f1f', '#1f3d5c', '#24503a', '#5a3a1e', '#43214a', '#7a5a23', '#2d2d33', '#8a3b22', '#1d4a4a', '#6b6346'];

export function bookColor(key) {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CLOTH[h % CLOTH.length];
}

/** Draws gilt bands, title and author on a spine rectangle (reads top to bottom). */
export function drawSpine(g, x, y, w, h, book) {
  g.fillStyle = '#d9b56a';
  for (const by of [0.05, 0.08, 0.9, 0.93]) g.fillRect(x + 1, y + h * by, w - 2, Math.max(1, h * 0.008));
  g.save();
  g.translate(x + w / 2, y + h * 0.11);
  g.rotate(Math.PI / 2);
  g.textBaseline = 'middle';
  g.fillStyle = '#f5e4b8';
  const size = Math.max(9, Math.min(w * 0.58, h * 0.09));
  g.font = `bold ${size}px Georgia`;
  g.fillText(clip(g, book.title, h * 0.54), 0, 0);
  g.font = `${size * 0.8}px Georgia`;
  g.textAlign = 'right';
  g.fillText(clip(g, book.author.split(' ').pop(), h * 0.22), h * 0.77, 0);
  g.restore();
}

function clip(g, text, max) {
  if (g.measureText(text).width <= max) return text;
  while (text.length > 1 && g.measureText(text + '…').width > max) text = text.slice(0, -1);
  return text + '…';
}

function wrap(g, text, x, y, width, lineH, maxLines) {
  let line = '', lines = 0;
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > width && line) {
      if (++lines === maxLines) { g.fillText(line + ' …', x, y, width); return y + lineH; }
      g.fillText(line, x, y, width); y += lineH; line = word;
    } else line = next;
  }
  g.fillText(line, x, y, width);
  return y + lineH;
}

export function spineTexture(b) {
  const w = Math.max(64, Math.round(b.t / b.h * 768));
  return canvasTexture(w, 768, (g) => {
    g.fillStyle = bookColor(b.key); g.fillRect(0, 0, w, 768);
    drawSpine(g, 0, 0, w, 768, { title: b.title, author: b.authors[0] });
  });
}

export function placeholderCover(b) {
  return canvasTexture(512, 768, (g) => {
    g.fillStyle = bookColor(b.key); g.fillRect(0, 0, 512, 768);
    g.strokeStyle = '#d9b56a'; g.lineWidth = 6; g.strokeRect(28, 28, 456, 712);
    g.fillStyle = '#f5e4b8'; g.textAlign = 'center';
    g.font = 'bold 46px Georgia';
    wrap(g, b.title, 256, 220, 400, 58, 6);
    g.font = 'italic 30px Georgia'; g.fillText(b.authors[0], 256, 660, 420);
  });
}

export function backTexture(b) {
  return canvasTexture(512, 768, (g) => {
    g.fillStyle = bookColor(b.key); g.fillRect(0, 0, 512, 768);
    g.fillStyle = '#f5e4b8'; g.font = 'bold 30px Georgia';
    let y = wrap(g, b.title, 44, 70, 424, 38, 3) + 20;
    g.font = '21px Georgia';
    wrap(g, b.description || 'No synopsis is recorded for this book.', 44, y, 424, 29, Math.floor((660 - y) / 29));
    const isbn = b.edition.isbn13 || b.edition.isbn10;
    if (isbn) { g.fillStyle = '#fff'; g.fillRect(300, 690, 170, 44); g.fillStyle = '#111'; g.font = '17px monospace'; g.fillText(isbn, 310, 718); }
  });
}
