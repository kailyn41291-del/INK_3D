// 程式產生的材質（灰泥牆、石材地板、木頭、黃銅、青花瓷）＋ 合併靜態模型的工具。
import * as THREE from 'three';
import { mergeGeometries } from '../lib/addons/utils/BufferGeometryUtils.js';
import { rng } from './textures.js';

// ── 雜訊 ──
function valueNoise(size, cells, seed) {
  const r = rng(seed), g = [];
  for (let i = 0; i < cells * cells; i++) g.push(r());
  const at = (x, y) => g[((y % cells + cells) % cells) * cells + ((x % cells + cells) % cells)];
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = x / size * cells, fy = y / size * cells, ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
    out[y * size + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  }
  return out;
}
function fbm(size, seed, octaves = [[4, 1], [8, 0.5], [16, 0.25], [32, 0.12], [64, 0.06]]) {
  const h = new Float32Array(size * size);
  octaves.forEach(([cells, amp], i) => { const n = valueNoise(size, cells, seed + i * 17); for (let k = 0; k < h.length; k++) h[k] += n[k] * amp; });
  return h;
}
function canvasFrom(size, fn) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); const img = g.createImageData(size, size);
  fn(img.data, g);
  g.putImageData(img, 0, 0);
  return c;
}
function heightToNormal(h, size, strength) {
  return canvasFrom(size, d => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const l = h[y * size + (x - 1 + size) % size], rr = h[y * size + (x + 1) % size];
      const u = h[((y - 1 + size) % size) * size + x], dn = h[((y + 1) % size) * size + x];
      let nx = (l - rr) * strength, ny = (u - dn) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  });
}
const tex = (canvas, srgb = false, repeat = true) => {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
};

// ── 石材地板：1.2 公尺見方的深色石板，有細紋和接縫（一張貼圖 = 2.4 公尺） ──
function floorTextures() {
  const S = 1024, h = fbm(S, 5);
  const color = canvasFrom(S, d => {
    for (let k = 0; k < S * S; k++) {
      const v = h[k];
      const i = k * 4;
      d[i] = 14 + v * 14; d[i + 1] = 17 + v * 16; d[i + 2] = 24 + v * 20; d[i + 3] = 255;
    }
  });
  const g = color.getContext('2d'), r = rng(8);
  // 石紋
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 26; i++) {
    g.strokeStyle = `rgba(120,135,160,${0.04 + r() * 0.06})`; g.lineWidth = 0.6 + r() * 1.6;
    g.beginPath(); let x = r() * S, y = r() * S; g.moveTo(x, y);
    for (let k = 0; k < 6; k++) { const nx = x + (r() - 0.3) * 260, ny = y + (r() - 0.5) * 260; g.quadraticCurveTo((x + nx) / 2 + (r() - 0.5) * 120, (y + ny) / 2 + (r() - 0.5) * 120, nx, ny); x = nx; y = ny; }
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
  // 接縫
  g.fillStyle = 'rgba(0,0,0,0.85)';
  for (const p of [0, S / 2]) { g.fillRect(p, 0, 3, S); g.fillRect(0, p, S, 3); }
  const rough = canvasFrom(S, d => {
    for (let k = 0; k < S * S; k++) { const v = 70 + h[k] * 60; const i = k * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  });
  const rg = rough.getContext('2d'); rg.fillStyle = '#f0f0f0';
  for (const p of [0, S / 2]) { rg.fillRect(p, 0, 4, S); rg.fillRect(0, p, S, 4); }
  const hh = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) hh[y * S + x] = (x % (S / 2) < 3 || y % (S / 2) < 3) ? 0 : 1;
  return { map: tex(color, true), roughnessMap: tex(rough), normalMap: tex(heightToNormal(hh, S, 2.5)) };
}

function woodTexture() {
  const S = 512, r = rng(3);
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#3a2418'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 140; i++) {
    g.strokeStyle = `rgba(${20 + r() * 40},${10 + r() * 20},${5 + r() * 10},${0.2 + r() * 0.4})`;
    g.lineWidth = 0.5 + r() * 2.5;
    const y = r() * S;
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= S; x += 32) g.lineTo(x, y + Math.sin(x * 0.02 + i) * 4 + (r() - 0.5) * 2);
    g.stroke();
  }
  return tex(c, true);
}

// 青花瓷紋（燈箱側邊）
export function porcelainTexture(seed = 1) {
  const S = 512, r = rng(seed);
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#eef2f7'; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#1f3c8f'; g.fillStyle = '#1f3c8f'; g.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const x = r() * S, y = r() * S, rad = 20 + r() * 50;
    g.lineWidth = 2 + r() * 3;
    g.beginPath();
    for (let a = 0; a < 6.28 * 2.2; a += 0.1) { const rr = rad * (1 - a / 14); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.stroke();
    for (let k = 0; k < 5; k++) { const a = r() * 6.28; g.beginPath(); g.ellipse(x + Math.cos(a) * rad * 1.2, y + Math.sin(a) * rad * 1.2, 10, 4, a, 0, 7); g.fill(); }
  }
  g.lineWidth = 10; g.strokeRect(10, 10, S - 20, S - 20);
  g.lineWidth = 3; g.strokeRect(26, 26, S - 52, S - 52);
  return tex(c, true);
}

export function makeMaterials() {
  const plasterH = fbm(512, 11, [[8, 1], [16, 0.6], [32, 0.4], [64, 0.25], [128, 0.15]]);
  const plasterN = tex(heightToNormal(plasterH, 512, 6));
  const floor = floorTextures();
  const wood = woodTexture();
  const brushed = tex(heightToNormal(fbm(256, 21, [[4, 0.2], [128, 1]]), 256, 3));

  const M = {
    wall: new THREE.MeshStandardMaterial({ color: 0x232b3c, roughness: 0.9, normalMap: plasterN, normalScale: new THREE.Vector2(0.7, 0.7), envMapIntensity: 0.25 }),
    floor: new THREE.MeshStandardMaterial({ ...floor, roughness: 1, metalness: 0.15, envMapIntensity: 0.6, transparent: true, opacity: 0.82, normalScale: new THREE.Vector2(0.6, 0.6) }),
    trim: new THREE.MeshStandardMaterial({ color: 0x2e2822, roughness: 0.35, metalness: 0.75, envMapIntensity: 0.8 }),
    darkStone: new THREE.MeshStandardMaterial({ color: 0x0f131b, roughness: 0.28, metalness: 0.25, envMapIntensity: 0.7 }),
    wood: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.5, envMapIntensity: 0.5 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd2ad5f, metalness: 1, roughness: 0.28, normalMap: brushed, normalScale: new THREE.Vector2(0.15, 0.15), envMapIntensity: 1.2 }),
    blackMetal: new THREE.MeshStandardMaterial({ color: 0x15171c, metalness: 0.8, roughness: 0.4, envMapIntensity: 0.6 }),
    ceiling: new THREE.MeshStandardMaterial({ color: 0x0b0e15, roughness: 0.95, envMapIntensity: 0.1 }),
    ledWarm: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.62, 0.3).multiplyScalar(2.2) }),
    ledCool: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 0.65, 1.0).multiplyScalar(2.0) }),
    blueGlaze: new THREE.MeshPhysicalMaterial({ color: 0x1d3a8a, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 0.9 }),
    red: new THREE.MeshPhysicalMaterial({ color: 0x9e1f16, roughness: 0.8, sheen: 1, sheenColor: new THREE.Color(0xff6a50), sheenRoughness: 0.5, side: THREE.DoubleSide, transparent: true, opacity: 0.82 }),
    paper: new THREE.MeshStandardMaterial({ color: 0xf1e8d6, roughness: 0.9 }),
  };
  return M;
}

// 依世界座標重算 UV（讓同一張貼圖在大小不同的牆上密度一致）
export function worldUV(geo, scale = 1) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else if (ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv.setXY(i, u / scale, v / scale);
  }
  uv.needsUpdate = true;
  return geo;
}

// 把很多靜態小東西依材質合併成少數幾個 mesh（省效能）
export class Batch {
  constructor() { this.map = new Map(); this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); }
  add(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    this._q.setFromEuler(this._e.set(rx, ry, rz));
    this._m.compose(new THREE.Vector3(x, y, z), this._q, new THREE.Vector3(sx, sy, sz));
    g.applyMatrix4(this._m);
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
    return g;
  }
  addGeo(g, mat) {   // 已經在世界座標的幾何
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
  }
  build(scene, { cast = true, receive = true } = {}) {
    const out = [];
    for (const [mat, list] of this.map) {
      const m = new THREE.Mesh(mergeGeometries(list), mat);
      m.castShadow = cast; m.receiveShadow = receive;
      scene.add(m); out.push(m);
    }
    this.map.clear();
    return out;
  }
}
