import * as THREE from 'three';
import '@fontsource/andika/700.css';

/**
 * Canvas-rendered text textures for letters and sight words.
 *
 * Font: Andika — designed for beginning readers (single-storey a and g, clear
 * l/I distinction). Letters are white with a thick dark keyline and soft
 * shadow, so they read against any background, bright nebula included.
 */
export const LETTER_FONT = 'Andika';
const cache = new Map<string, THREE.CanvasTexture>();

export async function loadFonts() {
  await document.fonts.load(`700 200px ${LETTER_FONT}`);
}

export function textTexture(text: string, opts: { w?: number; h?: number; size?: number; ink?: string } = {}) {
  const key = `${text}|${opts.w}|${opts.h}|${opts.size}|${opts.ink}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const w = opts.w ?? 256, h = opts.h ?? 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const size = opts.size ?? h * 0.78;
  g.font = `700 ${size}px ${LETTER_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  // Centre on the x-height band so 'g'/'p' and 'd'/'t' sit at the same visual centre.
  const m = g.measureText('x');
  const xh = m.actualBoundingBoxAscent;
  const y = h / 2 + xh / 2;
  g.lineJoin = 'round';
  g.shadowColor = 'rgba(0, 4, 20, 0.85)';
  g.shadowBlur = size * 0.12;
  g.strokeStyle = opts.ink ?? '#06102a';
  g.lineWidth = size * 0.13;
  g.strokeText(text, w / 2, y);
  g.shadowBlur = 0;
  g.fillStyle = '#ffffff';
  g.fillText(text, w / 2, y);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

/** Sight-word plate: the word on a dark glass lozenge, gold keyline. */
export function wordPlateTexture(word: string) {
  const key = `plate|${word}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const w = 512, h = 224;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const r = 70;
  g.beginPath();
  g.roundRect(12, 12, w - 24, h - 24, r);
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(30, 18, 60, 0.92)');
  grad.addColorStop(1, 'rgba(8, 6, 26, 0.92)');
  g.fillStyle = grad;
  g.fill();
  g.lineWidth = 8;
  g.strokeStyle = 'rgba(255, 205, 110, 0.95)';
  g.stroke();
  let size = 150;
  g.font = `700 ${size}px ${LETTER_FONT}`;
  while (g.measureText(word).width > w - 90 && size > 60) { size -= 6; g.font = `700 ${size}px ${LETTER_FONT}`; }
  g.textAlign = 'center';
  const xh = g.measureText('x').actualBoundingBoxAscent;
  g.lineJoin = 'round';
  g.lineWidth = size * 0.12;
  g.strokeStyle = '#05081c';
  g.strokeText(word, w / 2, h / 2 + xh / 2);
  g.fillStyle = '#fff6dc';
  g.fillText(word, w / 2, h / 2 + xh / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}
