// Procedural materials so the app needs no image assets.
import * as THREE from 'three';

export function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

export function rng(seed) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function wood(base = [78, 44, 22], repeat = [1, 1], seed = 7) {
  return canvasTexture(256, 256, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = `rgb(${base})`; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const k = 0.65 + r() * 0.7;
      g.strokeStyle = `rgba(${base.map(v => v * k | 0)},${0.25 + r() * 0.4})`;
      g.lineWidth = 0.5 + r() * 2.5;
      const x = r() * w, bend = (r() - 0.5) * 14;
      g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + bend, h / 3, x - bend, 2 * h / 3, x, h); g.stroke();
    }
  }, repeat);
}

export function herringbone(repeat) {
  return canvasTexture(512, 512, (g) => {
    const r = rng(3), L = 128, W = 32;
    g.fillStyle = '#3a2413'; g.fillRect(0, 0, 512, 512);
    const plank = (x, y, w, h) => {
      const k = 0.8 + r() * 0.4;
      for (const dx of [-512, 0, 512]) for (const dy of [-512, 0, 512]) {
        g.fillStyle = `rgb(${120 * k | 0},${76 * k | 0},${40 * k | 0})`;
        g.fillRect(x + dx + 1, y + dy + 1, w - 2, h - 2);
      }
    };
    // basket-weave parquet: tiles seamlessly
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) {
      if ((i + j) % 2) plank(i * L, j * L + k * W, L, W);
      else plank(i * L + k * W, j * L, W, L);
    }
  }, repeat);
}

export function plaster(repeat) {
  return canvasTexture(256, 256, (g, w, h) => {
    const r = rng(11);
    g.fillStyle = '#cdbb98'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = r() > 0.5 ? '#ffffff0c' : '#3b2a1008';
      g.fillRect(r() * w, r() * h, 1 + r() * 5, 1 + r() * 5);
    }
  }, repeat);
}
