// 大廳的「人生啟示」：把玩家畫的圖樣，和杜彭年作品照片裡「切出來的真跡單字」比形狀，
// 找出最像的那一個字（他親手寫的），再把含有這個字的整幅作品送給玩家。
// 不用任何電腦字型：字庫全部來自作品照片。
// 切字：作品是直行，先找出每一行，再在行裡依空白切成一個個字。
// 比對：兩邊都縮到 N×N 格，用距離場算雙向的平均距離（chamfer），越小越像。
import { WORKS, REMINDERS } from './works-data.js';
import { getWork, inkMask, inkColumns } from './workimg.js';

const N = 40;

// 二值圖 → 距離場（兩趟 3-4 chamfer）
function distanceField(bin) {
  const INF = 1e6, d = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) d[i] = bin[i] ? 0 : INF;
  const at = (x, y) => (x < 0 || y < 0 || x >= N || y >= N) ? INF : d[y * N + x];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
  }
  for (let y = N - 1; y >= 0; y--) for (let x = N - 1; x >= 0; x--) {
    const i = y * N + x;
    d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
  }
  for (let i = 0; i < N * N; i++) d[i] /= 3;
  return d;
}

// 一塊區域裡有墨的地方裁到外框、等比縮進 N×N（留邊）
function normalize(w, h, isInk) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (isInk(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, s = (N - 4) / Math.max(bw, bh);
  const ox = (N - bw * s) / 2, oy = (N - bh * s) / 2;
  const bin = new Uint8Array(N * N);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (isInk(x, y)) {
    const gx = Math.floor(ox + (x - x0) * s), gy = Math.floor(oy + (y - y0) * s);
    if (gx >= 0 && gy >= 0 && gx < N && gy < N) bin[gy * N + gx] = 1;
  }
  // 粗筆畫縮小後會糊成一團：只要有墨就算，再補一圈讓細筆畫連起來
  return { bin, aspect: bw / bh, box: [x0, y0, bw, bh] };
}
const points = bin => { const p = []; for (let i = 0; i < N * N; i++) if (bin[i]) p.push(i); return p; };

// 在一幅作品裡切出單字（像素外框）
function cutChars(w) {
  const { W, H, A } = inkMask(w), boxes = [];
  for (const [c0, c1] of inkColumns(w)) {
    const x0 = Math.round(c0 * W), x1 = Math.round(c1 * W), cw = x1 - x0;
    if (cw < 6) continue;
    const prof = new Float32Array(H);
    for (let y = 0; y < H; y++) { let s = 0; for (let x = x0; x < x1; x++) s += A[y * W + x]; prof[y] = s; }
    // 有墨的區段
    let runs = [], s0 = -1;
    for (let y = 0; y <= H; y++) {
      const on = y < H && prof[y] > cw * 0.03;
      if (on && s0 < 0) s0 = y;
      if (!on && s0 >= 0) { runs.push([s0, y]); s0 = -1; }
    }
    // 太扁的區段（像「三」「二」的一橫）和下一段合併
    const merged = [];
    for (const r of runs) {
      const last = merged[merged.length - 1];
      if (last && (r[0] - last[1] < cw * 0.12 || (last[1] - last[0]) < cw * 0.35 || (r[1] - r[0]) < cw * 0.35) && (r[1] - last[0]) < cw * 1.35) last[1] = r[1];
      else merged.push([...r]);
    }
    // 太長的區段（草書連筆）平均切開
    for (const [a, b] of merged) {
      const len = b - a, n = Math.max(1, Math.round(len / (cw * 0.95)));
      for (let k = 0; k < n; k++) boxes.push([x0, a + (len * k) / n, cw, len / n]);
    }
  }
  return boxes.filter(([, , bw, bh]) => bh > bw * 0.35 && bh < bw * 2.2 && bw > W * 0.02);
}

let INDEX = null;
export function buildIndex() {
  if (INDEX) return INDEX;
  const glyphs = [];
  REMINDERS.forEach((r, k) => {
    const w = getWork(r.file);
    if (!w) return;
    const { W, H, A } = inkMask(w);
    for (const [bx, by, bw, bh] of cutChars(w)) {
      const X = Math.round(bx), Y = Math.round(by), BW = Math.round(bw), BH = Math.round(bh);
      const nm = normalize(BW, BH, (x, y) => A[(Y + y) * W + X + x] > 0.5);
      if (!nm) continue;
      const pts = points(nm.bin);
      if (pts.length < 25) continue;   // 雜點、殘筆
      const [ix, iy, iw, ih] = nm.box;
      const pad = Math.max(iw, ih) * 0.12;
      const rect = [(X + ix - pad) / W, (Y + iy - pad) / H, (iw + pad * 2) / W, (ih + pad * 2) / H];
      glyphs.push({ k, file: r.file, rect, bin: nm.bin, aspect: nm.aspect, pts, df: distanceField(nm.bin) });
    }
  });
  INDEX = glyphs;
  console.log('真跡字庫', glyphs.length, '字');
  return glyphs;
}

// strokes：[[{x,y}, …], …]（紙面座標，y 朝上）。回傳最像的真跡字和送給玩家的作品
export function divine(strokes) {
  const glyphs = buildIndex();
  const all = strokes.flat();
  if (all.length < 2 || !glyphs.length) return pickRandom(glyphs);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of all) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const S = 128, span = Math.max(x1 - x0, y1 - y0, 1e-3), sc = (S - 16) / span;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.lineCap = g.lineJoin = 'round'; g.lineWidth = 9; g.strokeStyle = '#000';
  const ox = (S - (x1 - x0) * sc) / 2, oy = (S - (y1 - y0) * sc) / 2;
  for (const st of strokes) {
    g.beginPath();
    st.forEach((p, i) => { const X = ox + (p.x - x0) * sc, Y = oy + (y1 - p.y) * sc; i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
    if (st.length === 1) g.lineTo(ox + (st[0].x - x0) * sc + 0.5, oy + (y1 - st[0].y) * sc);
    g.stroke();
  }
  const a = g.getImageData(0, 0, S, S).data;
  const nm = normalize(S, S, (x, y) => a[(y * S + x) * 4 + 3] > 110);
  if (!nm) return pickRandom(glyphs);
  const dp = points(nm.bin), ddf = distanceField(nm.bin);
  const scored = glyphs.map(gl => {
    let s1 = 0; for (const i of dp) s1 += gl.df[i];
    let s2 = 0; for (const i of gl.pts) s2 += ddf[i];
    const score = s1 / dp.length + s2 / gl.pts.length + 2.5 * Math.abs(Math.log(nm.aspect / gl.aspect));
    return { gl, score };
  }).sort((p, q) => p.score - q.score);
  // 分數很接近（差 12% 以內）的前幾名裡隨機挑，讓同樣的圖不會永遠得到同一幅
  const top = scored.slice(0, 4).filter(c => c.score <= scored[0].score * 1.12);
  const pick = top[Math.floor(Math.random() * top.length)];
  return result(pick.gl, pick.score, nm.bin);
}

function pickRandom(glyphs) {
  return result(glyphs[Math.floor(Math.random() * glyphs.length)], null, null);
}
function result(gl, score, drawn) {
  const r = REMINDERS[gl.k];
  return { rect: gl.rect, score, drawn, glyph: gl.bin, reminder: r, work: WORKS[r.file], file: r.file };
}
