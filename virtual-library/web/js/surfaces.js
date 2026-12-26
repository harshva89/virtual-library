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
  g.fillStyle = book.ink || '#f5e4b8';
  const titleSize = fitFont(g, book.title, h * 0.54, Math.max(9, Math.min(w * 0.58, h * 0.09)), true);
  g.font = `bold ${titleSize}px Georgia`;
  g.fillText(book.title, 0, 0);
  const authorSize = fitFont(g, book.author.split(' ').pop(), h * 0.22, titleSize * 0.8, false);
  g.font = `${authorSize}px Georgia`;
  g.textAlign = 'right';
  g.fillText(book.author.split(' ').pop(), h * 0.77, 0);
  g.restore();
}

function fitFont(g, text, maxWidth, start, bold = false) {
  let size = Math.max(4, Math.floor(start));
  while (size > 4) {
    g.font = `${bold ? 'bold ' : ''}${size}px Georgia`;
    if (g.measureText(text).width <= maxWidth) break;
    size -= 1;
  }
  return size;
}

function wrapLines(g, text, width) {
  let line = '', lines = 0;
  const result = [];
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > width && line) {
      result.push(line); lines += 1; line = word;
    } else line = next;
  }
  if (line) result.push(line);
  return result;
}

function wrap(g, text, x, y, width, lineH, maxLines = Infinity) {
  const result = wrapLines(g, text, width).slice(0, maxLines);
  for (const line of result) {
    g.fillText(line, x, y, width);
    y += lineH;
  }
  return y;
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
    g.fillStyle = '#f5e4b8'; g.textAlign = 'center';
    let titleSize = 30, titleLines;
    do {
      g.font = `bold ${titleSize}px Georgia`;
      titleLines = wrapLines(g, b.title, 424);
      if (titleLines.length <= 3) break;
      titleSize -= 1;
    } while (titleSize > 4);
    g.font = `bold ${titleSize}px Georgia`;
    let y = 70;
    for (const line of titleLines) { g.fillText(line, 256, y); y += titleSize * 1.25; }
    y += 20;
    const authorSize = fitFont(g, b.authors[0], 424, 27, false);
    g.font = `${authorSize}px Georgia`; g.fillText(b.authors[0], 256, y); y += authorSize * 1.5 + 30;
    const body = b.description || 'No synopsis is recorded for this book.';
    let bodySize = 21, bodyLines, bodyLineH;
    do {
      g.font = `${bodySize}px Georgia`;
      bodyLines = wrapLines(g, body, 424);
      bodyLineH = bodySize * 1.38;
      if (bodyLines.length * bodyLineH <= 660 - y) break;
      bodySize -= 1;
    } while (bodySize > 4);
    g.font = `${bodySize}px Georgia`;
    for (const line of bodyLines) { g.fillText(line, 256, y); y += bodyLineH; }
    const isbn = b.edition.isbn13 || b.edition.isbn10;
    if (isbn) {
      const boxX = 300, boxY = 690, boxW = 170, boxH = 44;
      g.fillStyle = '#fff'; g.fillRect(boxX, boxY, boxW, boxH);
      g.fillStyle = '#111'; g.textAlign = 'center';
      const isbnSize = fitFont(g, isbn, boxW - 12, 17, false);
      g.font = `${isbnSize}px monospace`;
      g.fillText(isbn, boxX + boxW / 2, boxY + boxH * 0.64);
    }
  });
}
