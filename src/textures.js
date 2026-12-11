// 程式畫的佔位貼圖：作品、老照片、光字、山水…。真作品到了就換成圖檔。
import * as THREE from 'three';
import { textCanvas } from './world.js';

export const SERIF = '"Kaiti TC","BiauKai","STKaiti","Songti TC","Noto Serif TC","PMingLiU",serif';
const FILLER = '春風大雅能容物秋水文章不染塵海納百川有容乃大壁立千仞無欲則剛寧靜致遠淡泊明志上善若水厚德載物';

// 穩定的亂數（同一個種子每次畫得一樣）
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const hash = str => [...str].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

// 直式書法佔位：宣紙底、直排字、朱印
const cache = new Map();
export function workTexture(id, aspect = 0.7, { bg = '#efe6d2', ink = '#1b1612', transparent = false, seal = true } = {}) {
  const key = `${id}|${aspect}|${bg}|${ink}|${transparent}`;
  if (cache.has(key)) return cache.get(key);
  const W = 512, H = Math.round(512 / aspect);
  const r = rng(hash(id));
  const tex = textCanvas(W, H, (g) => {
    if (!transparent) {
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      // 紙紋
      for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(120,100,70,${r() * 0.05})`; g.fillRect(r() * W, r() * H, r() * 40, 1); }
    }
    const size = Math.min(H / 7, W / 2.2);
    const cols = Math.max(1, Math.min(6, Math.floor((W - size) / (size * 1.15))));
    const perCol = Math.floor((H - size * 1.6) / size);
    g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${size}px ${SERIF}`;
    let k = Math.floor(r() * FILLER.length);
    const x0 = W / 2 + (cols - 1) * size * 1.15 / 2;
    for (let c = 0; c < cols; c++) {
      const n = c === cols - 1 ? Math.max(2, Math.floor(perCol * (0.4 + r() * 0.5))) : perCol;
      for (let i = 0; i < n; i++) {
        g.fillText(FILLER[k++ % FILLER.length], x0 - c * size * 1.15, size * 0.9 + i * size);
      }
    }
    if (seal) {
      g.fillStyle = '#b3261e';
      const s = size * 0.45, sx = x0 - (cols - 1) * size * 1.15 - s / 2, sy = H - size * 0.9;
      g.fillRect(sx, sy, s, s);
    }
    if (!transparent) {
      g.fillStyle = 'rgba(60,50,40,0.45)'; g.font = `18px sans-serif`; g.textAlign = 'left';
      g.fillText(`${id}・作品待放`, 12, H - 14);
    }
  });
  cache.set(key, tex);
  return tex;
}

// 背光長軸（回憶走廊）：琥珀色漸層＋年份
export function scrollTexture(title, sub, seed) {
  const r = rng(seed);
  return textCanvas(256, 1024, (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#f5dcae'); gr.addColorStop(0.55, '#e9b86e'); gr.addColorStop(1, '#8a5428');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // 遠山剪影
    g.fillStyle = 'rgba(60,35,20,0.35)';
    g.beginPath(); g.moveTo(0, H);
    let y = H * (0.55 + r() * 0.15);
    for (let x = 0; x <= W; x += 8) { y += (r() - 0.5) * 30; g.lineTo(x, y); }
    g.lineTo(W, H); g.fill();
    g.fillStyle = '#3b2414'; g.textAlign = 'center';
    g.font = `bold 64px ${SERIF}`; g.fillText(title, W / 2, 110);
    g.font = `34px ${SERIF}`;
    [...sub].forEach((ch, i) => g.fillText(ch, W / 2, 200 + i * 44));
  });
}

// 老照片（懸吊方塊）
export function photoTexture(seed) {
  const r = rng(seed);
  return textCanvas(256, 256, (g, W, H) => {
    g.fillStyle = '#d9cbb0'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#6b5a44';
    for (let i = 0; i < 5; i++) { g.globalAlpha = 0.25 + r() * 0.4; g.fillRect(r() * W, r() * H * 0.6 + H * 0.3, 30 + r() * 80, 60 + r() * 120); }
    g.globalAlpha = 0.6; g.beginPath(); g.arc(W * (0.3 + r() * 0.4), H * 0.4, 26, 0, 7); g.fill();
    g.globalAlpha = 1;
    const v = g.createRadialGradient(W / 2, H / 2, W * 0.2, W / 2, H / 2, W * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(40,25,10,0.7)');
    g.fillStyle = v; g.fillRect(0, 0, W, H);
  });
}

// 一行發光的字（地上光字、垂掛金字）
export function glowTextTexture(text, { vertical = false, color = '#ffd58a', size = 96, w = 1024, h = 256 } = {}) {
  return textCanvas(w, h, (g, W, H) => {
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${size}px ${SERIF}`;
    g.shadowColor = color; g.shadowBlur = size * 0.35;
    if (vertical) [...text].forEach((ch, i) => g.fillText(ch, W / 2, size * 0.7 + i * size * 1.05));
    else g.fillText(text, W / 2, H / 2);
  });
}

// 光暈
let glowTex;
export function glowTexture() {
  if (glowTex) return glowTex;
  glowTex = textCanvas(128, 128, (g, W) => {
    const gr = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, W);
  });
  return glowTex;
}

// 光束（上亮下淡）
export function beamTexture() {
  return textCanvas(64, 256, (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, 'rgba(255,240,210,0.9)'); gr.addColorStop(1, 'rgba(255,240,210,0.05)');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  });
}

// 水墨樹（紙燈筒）
export function inkTreeTexture(seed) {
  const r = rng(seed);
  return textCanvas(512, 512, (g, W, H) => {
    g.fillStyle = '#efe3c8'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#1f1a16'; g.lineCap = 'round';
    const branch = (x, y, a, len, w, d) => {
      if (d > 7 || w < 0.6) return;
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      g.globalAlpha = 0.65 + r() * 0.3; g.lineWidth = w;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (r() - 0.5) * len * 0.5, (y + y2) / 2, x2, y2); g.stroke();
      const n = 1 + (r() < 0.7 ? 1 : 0) + (r() < 0.3 ? 1 : 0);
      for (let i = 0; i < n; i++) branch(x2, y2, a + (r() - 0.5) * 1.3, len * (0.6 + r() * 0.2), w * 0.62, d + 1);
    };
    branch(W * (0.35 + r() * 0.3), H, -Math.PI / 2 + (r() - 0.5) * 0.4, H * 0.28, 22, 0);
    g.globalAlpha = 1;
  });
}

// 地上圓形水墨
export function inkWashTexture(seed) {
  const r = rng(seed);
  return textCanvas(512, 512, (g, W) => {
    g.fillStyle = '#e6dcc6'; g.beginPath(); g.arc(W / 2, W / 2, W / 2 - 2, 0, 7); g.fill();
    for (let i = 0; i < 60; i++) {
      const x = W * (0.15 + r() * 0.7), y = W * (0.35 + r() * 0.3), rr = 10 + r() * 60;
      const gr = g.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, `rgba(20,18,16,${0.15 + r() * 0.2})`); gr.addColorStop(1, 'rgba(20,18,16,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill();
    }
  });
}

// 大廳轉換後的遠景山水（青藍）
export function landscapeTexture() {
  const r = rng(99);
  return textCanvas(4096, 1024, (g, W, H) => {
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#060a18'); sky.addColorStop(0.55, '#173a5c'); sky.addColorStop(0.75, '#3d7d93'); sky.addColorStop(1, '#0b1a2a');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,240,220,${r() * 0.8})`; g.fillRect(r() * W, r() * H * 0.45, 2, 2); }
    const layers = ['#24577a', '#1b4565', '#123350', '#0b2238'];
    layers.forEach((col, li) => {
      g.fillStyle = col;
      g.beginPath(); g.moveTo(0, H);
      let y = H * (0.5 + li * 0.08);
      const pts = [];
      for (let x = 0; x <= W; x += 16) {
        y += (r() - 0.5) * 40;
        y = Math.max(H * (0.3 + li * 0.06), Math.min(H * (0.85), y));
        pts.push([x, y]);
      }
      pts[pts.length - 1][1] = pts[0][1];   // 首尾接起來
      for (const [x, yy] of pts) g.lineTo(x, yy);
      g.lineTo(W, H); g.fill();
      // 山腳的霧
      const mist = g.createLinearGradient(0, H * (0.55 + li * 0.08), 0, H * (0.7 + li * 0.08));
      mist.addColorStop(0, 'rgba(160,210,220,0)'); mist.addColorStop(1, 'rgba(160,210,220,0.18)');
      g.fillStyle = mist; g.fillRect(0, H * (0.55 + li * 0.08), W, H * 0.15);
    });
  });
}

// 四季的墨樹：同一棵樹（同一個種子），枝頭加上 0 雪、1 花、2 葉、3 紅葉
export function seasonTreeTextures(seed) {
  const r = rng(seed);
  const segs = [], tips = [];
  const branch = (x, y, a, len, w, d) => {
    if (d > 7 || w < 0.6) { tips.push([x, y]); return; }
    const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
    segs.push([x, y, x + (r() - 0.5) * len * 0.5, (y + y2) / 2, x2, y2, w, 0.65 + r() * 0.3]);
    if (d >= 3) tips.push([x2, y2]);
    const n = 1 + (r() < 0.7 ? 1 : 0) + (r() < 0.3 ? 1 : 0);
    for (let i = 0; i < n; i++) branch(x2, y2, a + (r() - 0.5) * 1.3, len * (0.6 + r() * 0.2), w * 0.62, d + 1);
  };
  const W = 512, H = 512;
  branch(W * (0.35 + r() * 0.3), H, -Math.PI / 2 + (r() - 0.5) * 0.4, H * 0.28, 22, 0);
  const bgs = ['#e9edf2', '#f3e6d6', '#eae6cf', '#f2e2c6'];
  const dots = [
    { n: 2.2, col: ['#ffffff', '#f4f7fb'], s: [3, 9], a: 0.95, dy: -2 },          // 冬：枝上積雪
    { n: 3.5, col: ['#f5a3b5', '#fbc8d2', '#e8708c'], s: [3, 8], a: 0.85, dy: 0 },  // 春：花
    { n: 5, col: ['#2f5a3a', '#3f7a48', '#1f3d28'], s: [4, 10], a: 0.6, dy: 0 },    // 夏：濃墨的葉
    { n: 2.5, col: ['#d8541f', '#e88a2a', '#b23218'], s: [3, 8], a: 0.85, dy: 0 },  // 秋：紅葉
  ];
  return dots.map((D, si) => textCanvas(W, H, g => {
    g.fillStyle = bgs[si]; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#1f1a16'; g.lineCap = 'round';
    for (const [x, y, qx, qy, x2, y2, w, al] of segs) { g.globalAlpha = al; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(qx, qy, x2, y2); g.stroke(); }
    const rr = rng(seed * 31 + si);
    for (const [x, y] of tips) for (let k = 0; k < D.n; k++) {
      if (rr() > 0.85) continue;
      g.globalAlpha = D.a * (0.6 + rr() * 0.4);
      g.fillStyle = D.col[(rr() * D.col.length) | 0];
      const s = D.s[0] + rr() * (D.s[1] - D.s[0]);
      g.beginPath(); g.ellipse(x + (rr() - 0.5) * 22, y + (rr() - 0.5) * 18 + D.dy, s, s * (si === 0 ? 0.55 : 0.8), rr() * 3, 0, 7); g.fill();
    }
    if (si === 0) { g.fillStyle = '#ffffff'; for (let k = 0; k < 160; k++) { g.globalAlpha = 0.5 + rr() * 0.5; g.beginPath(); g.arc(rr() * W, rr() * H, 1 + rr() * 2.5, 0, 7); g.fill(); } }
    g.globalAlpha = 1;
  }));
}
