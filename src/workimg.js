// 真跡照片：載入 → 轉正 → 自動裁出宣紙（去掉照片裡原本的裱綾）→ 給 3D 用的貼圖。
// 作品只裁不拉，比例照原作。
import * as THREE from 'three';
import { WORKS, ROOM_WORKS } from './works-data.js';

const cache = new Map();   // file → { tex, aspect, canvas, crop }

function loadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
}

// 把圖順時針轉 deg 度畫進新 canvas（最長邊 max）
function rotated(im, deg, max) {
  const d = ((deg % 360) + 360) % 360;
  const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
  const w = Math.round(im.naturalWidth * s), h = Math.round(im.naturalHeight * s);
  const c = document.createElement('canvas');
  [c.width, c.height] = (d === 90 || d === 270) ? [h, w] : [w, h];
  const g = c.getContext('2d', { willReadFrequently: true });
  g.translate(c.width / 2, c.height / 2); g.rotate(d * Math.PI / 180);
  g.drawImage(im, -w / 2, -h / 2, w, h);
  return c;
}

// 一維剖面：用 Otsu 找門檻，取最長的「高於門檻」區段
function segment(p) {
  let lo = Infinity, hi = -Infinity;
  for (const v of p) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (hi - lo < 1) return [0, p.length - 1];
  let best = -1, th = (lo + hi) / 2;
  for (let k = 1; k < 64; k++) {
    const t = lo + (hi - lo) * k / 64;
    let na = 0, sa = 0, nb = 0, sb = 0;
    for (const v of p) { if (v < t) { na++; sa += v; } else { nb++; sb += v; } }
    if (!na || !nb) continue;
    const d = sa / na - sb / nb, v = na * nb * d * d;
    if (v > best) { best = v; th = t; }
  }
  let bs = 0, be = p.length - 1, bl = 0, s = -1;
  for (let i = 0; i <= p.length; i++) {
    const on = i < p.length && p[i] >= th;
    if (on && s < 0) s = i;
    if (!on && s >= 0) { if (i - s > bl) { bl = i - s; bs = s; be = i - 1; } s = -1; }
  }
  return [bs, be];
}
const median = a => { a.sort((x, y) => x - y); return a[a.length >> 1]; };

// 兩段裁切（每欄／每列取中位數，不受墨字影響）：
// 1) 去掉背景（木地板偏橘偏暗）：亮度 − 1.5×暖度，留下裱綾＋宣紙
// 2) 在裡面找宣紙（比灰色的裱綾更暖更亮）
function profile(d, w, h, box, fn) {
  const { x0, x1, y0, y1 } = box, cols = [], rows = [];
  const my0 = y0 + ((y1 - y0) >> 2), my1 = y1 - ((y1 - y0) >> 2), mx0 = x0 + ((x1 - x0) >> 2), mx1 = x1 - ((x1 - x0) >> 2);
  for (let x = x0; x <= x1; x++) { const a = []; for (let y = my0; y <= my1; y += 2) a.push(fn(x, y)); cols.push(median(a)); }
  for (let y = y0; y <= y1; y++) { const a = []; for (let x = mx0; x <= mx1; x += 2) a.push(fn(x, y)); rows.push(median(a)); }
  const [a0, a1] = segment(cols), [b0, b1] = segment(rows);
  return { x0: x0 + a0, x1: x0 + a1, y0: y0 + b0, y1: y0 + b1 };
}
export function findPaper(c) {
  // 保守裁切：照片多半是掛軸平放在木地板上。從四邊往內剝掉「暗」的欄／列（木頭綠色通道低），
  // 一碰到亮的掛軸就停，所以不會切進作品裡。
  const w = c.width, h = c.height, d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const G = (x, y) => d[(y * w + x) * 4 + 1];
  const colMed = (x, y0, y1) => { const a = []; for (let y = y0; y <= y1; y += 2) a.push(G(x, y)); return median(a); };
  const rowMed = (y, x0, x1) => { const a = []; for (let x = x0; x <= x1; x += 2) a.push(G(x, y)); return median(a); };
  // 亮的參考：中央區塊的中位數
  const ref = []; for (let y = h * 0.35 | 0; y < h * 0.65; y += 3) for (let x = w * 0.35 | 0; x < w * 0.65; x += 3) ref.push(G(x, y));
  const bright = median(ref);
  let x0 = 0, x1 = w - 1, y0 = 0, y1 = h - 1;
  for (let pass = 0; pass < 2; pass++) {
    const th = bright * 0.78;
    const yy0 = y0 + ((y1 - y0) * 0.1 | 0), yy1 = y1 - ((y1 - y0) * 0.1 | 0);
    while (x0 < x1 - 10 && colMed(x0, yy0, yy1) < th) x0++;
    while (x1 > x0 + 10 && colMed(x1, yy0, yy1) < th) x1--;
    const xx0 = x0 + ((x1 - x0) * 0.1 | 0), xx1 = x1 - ((x1 - x0) * 0.1 | 0);
    while (y0 < y1 - 10 && rowMed(y0, xx0, xx1) < th) y0++;
    while (y1 > y0 + 10 && rowMed(y1, xx0, xx1) < th) y1--;
  }
  const ok = (x1 - x0) > w * 0.1 && (y1 - y0) > h * 0.1;
  if (!ok) { x0 = 0; x1 = w - 1; y0 = 0; y1 = h - 1; }
  const p = 0.003, trimmed = x0 > 0 || y0 > 0 || x1 < w - 1 || y1 < h - 1;
  return { x: x0 / w + (trimmed ? p : 0), y: y0 / h + (trimmed ? p : 0), w: (x1 - x0) / w - (trimmed ? 2 * p : 0), h: (y1 - y0) / h - (trimmed ? 2 * p : 0), ok: ok && trimmed ? 1 : 0 };
}

// 墨跡＋朱印的外框（像素），外加紙邊。找不到或差不多整張就回傳 null
function inkBox(c, file) {
  const m = inkMask({ canvas: c, file: file + '#box' }), { W, H, A } = m;
  inkCache.delete(file + '#box');
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const col = new Float32Array(W), row = new Float32Array(H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, r = d[i * 4], g = d[i * 4 + 1];
    const v = A[i] > 0.5 || (r - g > 70 && r > 110 && x > W * 0.02 && x < W * 0.98 && y > H * 0.02 && y < H * 0.98) ? 1 : 0;
    col[x] += v; row[y] += v;
  }
  // 一欄／一列要有一點墨才算（擋掉零星雜點）
  const span = (p, n, len) => { const th = Math.max(2, len * 0.006); let a = 0, b = n - 1; while (a < n && p[a] < th) a++; while (b > a && p[b] < th) b--; return [a, b]; };
  const [x0, x1] = span(col, W, H), [y0, y1] = span(row, H, W);
  if (x1 - x0 < W * 0.15 || y1 - y0 < H * 0.15) return null;
  const mg = Math.max(x1 - x0, y1 - y0) * 0.06;
  const X0 = Math.max(0, Math.round(x0 - mg)), X1 = Math.min(W, Math.round(x1 + mg)), Y0 = Math.max(0, Math.round(y0 - mg)), Y1 = Math.min(H, Math.round(y1 + mg));
  if ((X1 - X0) * (Y1 - Y0) > W * H * 0.94) return null;
  return [X0, Y0, X1 - X0, Y1 - Y0];
}

export async function loadWork(file, base = './works/') {
  if (cache.has(file)) return cache.get(file);
  const info = WORKS[file] || {};
  const im = await loadImage(base + file);
  const small = rotated(im, info.rotate || 0, 320);
  const crop = findPaper(small);
  const full = rotated(im, info.rotate || 0, 1600);
  const out = document.createElement('canvas');
  const sw = crop.w * full.width, sh = crop.h * full.height;
  const s = Math.min(1, 1024 / Math.max(sw, sh));
  out.width = Math.round(sw * s); out.height = Math.round(sh * s);
  out.getContext('2d').drawImage(full, crop.x * full.width, crop.y * full.height, sw, sh, 0, 0, out.width, out.height);
  // 第二刀：照片裡常連著裱綾（同樣是亮的）。用墨跡＋朱印的範圍再裁一次，留一點紙邊
  const box = inkBox(out, file);
  let fin = out;
  if (box) {
    fin = document.createElement('canvas'); fin.width = box[2]; fin.height = box[3];
    fin.getContext('2d').drawImage(out, box[0], box[1], box[2], box[3], 0, 0, box[2], box[3]);
  }
  const tex = new THREE.CanvasTexture(fin);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const r = { tex, aspect: fin.width / fin.height, canvas: fin, crop, box, file, info };
  cache.set(file, r);
  return r;
}

// 一次載入全部（給 main.js 在建場景前 await）
export async function preloadWorks(files, onProgress) {
  let n = 0;
  await Promise.all(files.map(f => loadWork(f).catch(e => console.warn('作品載入失敗', f, e)).finally(() => onProgress && onProgress(++n, files.length))));
}

export const getWork = file => cache.get(file) || null;

// 依展區分配作品（每件只用一次）。pref: 'h' 橫幅、'v' 直幅、'any'
const used = new Set();
export function takeWork(room, pref = 'any') {
  const list = (ROOM_WORKS[room] || []).map(getWork).filter(w => w && !used.has(w.file));
  const want = pref === 'h' ? list.find(w => w.aspect >= 1) : pref === 'v' ? list.find(w => w.aspect < 1) : null;
  let w = want || list[0] || null;
  if (!w) {
    const all = [...cache.values()].sort((a, b) => (useCount.get(a.file) || 0) - (useCount.get(b.file) || 0));
    w = (pref === 'h' ? all.find(x => x.aspect >= 1) : pref === 'v' ? all.find(x => x.aspect < 1) : null) || all[0] || null;
  }
  if (w) { used.add(w.file); useCount.set(w.file, (useCount.get(w.file) || 0) + 1); }
  return w;
}
const useCount = new Map();
// 某展區的作品（可以重複用，給裝置切片用）
export const roomWorks = room => (ROOM_WORKS[room] || []).map(getWork).filter(Boolean);

// ── 從真跡抽出墨跡：紙變透明，只留下筆畫（裝置上的「字」都用這個，不用電腦字型） ──
const inkCache = new Map();
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function inkMask(w) {
  if (inkCache.has(w.file)) return inkCache.get(w.file);
  const c = w.canvas, W = c.width, H = c.height;
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const L = new Float32Array(W * H), red = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    L[i] = 0.3 * r + 0.59 * g + 0.11 * b;
    red[i] = (r - g > 38 && r > 80) ? 1 : 0;   // 朱印、紅色灑金：不算墨
  }
  // 紙的亮度會因為打光不均而變：分 24×24 格，每格取偏亮的值當「紙」，再平滑
  const B = 24, bw = Math.ceil(W / B), bh = Math.ceil(H / B), P = new Float32Array(B * B);
  for (let by = 0; by < B; by++) for (let bx = 0; bx < B; bx++) {
    const a = [];
    for (let y = by * bh; y < Math.min(H, (by + 1) * bh); y += 2) for (let x = bx * bw; x < Math.min(W, (bx + 1) * bw); x += 2) a.push(L[y * W + x]);
    a.sort((p, q) => p - q); P[by * B + bx] = a.length ? a[(a.length * 0.8) | 0] : 200;
  }
  const PS = new Float32Array(B * B);
  for (let by = 0; by < B; by++) for (let bx = 0; bx < B; bx++) {
    let s = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const x = bx + i, y = by + j; if (x >= 0 && y >= 0 && x < B && y < B) { s += P[y * B + x]; n++; } }
    PS[by * B + bx] = s / n;
  }
  const A = new Float32Array(W * H), mx = W * 0.025, my = H * 0.02;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (red[i] || x < mx || y < my || x > W - mx || y > H - my) continue;
    const paper = Math.max(60, PS[Math.min(B - 1, (y / bh) | 0) * B + Math.min(B - 1, (x / bw) | 0)]);
    A[i] = smooth(0.34, 0.6, 1 - L[i] / paper);
  }
  const m = { W, H, A };
  inkCache.set(w.file, m);
  return m;
}

// rect：[x, y, w, h]（0–1）。color 墨色；bg 底色（不給就透明）；glow 外光暈（px）
export function inkTexture(w, { rect = [0, 0, 1, 1], color = '#ffffff', bg = null, glow = 0, glowColor = color, max = 512 } = {}) {
  const { W, H, A } = inkMask(w);
  const sx = Math.round(rect[0] * W), sy = Math.round(rect[1] * H), sw = Math.max(1, Math.round(rect[2] * W)), sh = Math.max(1, Math.round(rect[3] * H));
  const src = document.createElement('canvas'); src.width = sw; src.height = sh;
  const g = src.getContext('2d'), img = g.createImageData(sw, sh);
  const col = new THREE.Color(color), cr = col.r * 255, cg = col.g * 255, cb = col.b * 255;
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const a = A[(sy + y) * W + sx + x] || 0, o = (y * sw + x) * 4;
    img.data[o] = cr; img.data[o + 1] = cg; img.data[o + 2] = cb; img.data[o + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);
  const s = Math.min(1, max / Math.max(sw, sh)), pad = glow ? Math.round(glow * 1.5) : 0;
  const out = document.createElement('canvas');
  out.width = Math.round(sw * s) + pad * 2; out.height = Math.round(sh * s) + pad * 2;
  const o = out.getContext('2d');
  if (bg) { o.fillStyle = bg; o.fillRect(0, 0, out.width, out.height); }
  if (glow) { o.shadowColor = glowColor; o.shadowBlur = glow; o.drawImage(src, pad, pad, out.width - pad * 2, out.height - pad * 2); o.shadowBlur = 0; }
  o.drawImage(src, pad, pad, out.width - pad * 2, out.height - pad * 2);
  const tex = new THREE.CanvasTexture(out); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  tex.userData = { aspect: out.width / out.height };
  return tex;
}

// 真跡照片的一塊（不拉伸，只裁）
export function cropTexture(w, rect) {
  const c = w.canvas, sx = rect[0] * c.width, sy = rect[1] * c.height, sw = rect[2] * c.width, sh = rect[3] * c.height;
  const out = document.createElement('canvas'), s = Math.min(1, 768 / Math.max(sw, sh));
  out.width = Math.max(1, Math.round(sw * s)); out.height = Math.max(1, Math.round(sh * s));
  out.getContext('2d').drawImage(c, sx, sy, sw, sh, 0, 0, out.width, out.height);
  const tex = new THREE.CanvasTexture(out); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

// 在作品裡找一塊指定比例（寬/高）的區域，墨跡最多的那塊。size：佔可用最大尺寸的比例
export function inkRect(w, aspect, size = 1, rnd = Math.random) {
  const { W, H, A } = inkMask(w);
  let rw = W, rh = W / aspect; if (rh > H) { rh = H; rw = H * aspect; }
  rw *= size; rh *= size;
  let best = null, bs = -1;
  const full = size >= 0.98;
  for (let k = 0; k < (full ? 9 : 14); k++) {
    const x = (W - rw) * (full ? k / 8 : rnd()), y = (H - rh) * (full ? k / 8 : rnd());
    let s = 0;
    for (let yy = y; yy < y + rh; yy += 4) for (let xx = x; xx < x + rw; xx += 4) s += A[(yy | 0) * W + (xx | 0)];
    if (s > bs) { bs = s; best = [x / W, y / H, rw / W, rh / H]; }
  }
  return best;
}

// 直行的字：回傳每一行的 [x0, x1]（0–1），由右到左
export function inkColumns(w) {
  const { W, H, A } = inkMask(w);
  const p = new Float32Array(W);
  for (let x = 0; x < W; x++) { let s = 0; for (let y = 0; y < H; y += 2) s += A[y * W + x]; p[x] = s; }
  const sm = new Float32Array(W), r = Math.max(1, W / 200 | 0);
  for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) if (p[x + k] !== undefined) { s += p[x + k]; n++; } sm[x] = s / n; }
  const mx = Math.max(...sm), th = mx * 0.12, cols = [];
  let s0 = -1;
  for (let x = 0; x <= W; x++) {
    const on = x < W && sm[x] > th;
    if (on && s0 < 0) s0 = x;
    if (!on && s0 >= 0) { if (x - s0 > W * 0.012) cols.push([s0 / W, x / W]); s0 = -1; }
  }
  return cols.reverse();
}

// 一行裡從上面數 n 個字左右的區段（rect，給垂掛的光字用）
export function columnRect(w, col, n, startFrac = 0) {
  const { W, H, A } = inkMask(w);
  const cw = (col[1] - col[0]) * W, pad = cw * 0.18;
  const x0 = Math.max(0, col[0] * W - pad), x1 = Math.min(W, col[1] * W + pad);
  let y = Math.round(H * startFrac);
  // 從起點往下找到第一個有墨的列
  for (; y < H; y++) { let s = 0; for (let x = x0 | 0; x < x1; x++) s += A[y * W + x]; if (s > cw * 0.05) break; }
  const y0 = Math.max(0, y - pad), y1 = Math.min(H, y0 + cw * n * 1.12);
  return [x0 / W, y0 / H, (x1 - x0) / W, (y1 - y0) / H];
}
