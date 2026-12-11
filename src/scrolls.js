// 牆上的掛軸：真的裱好的立軸（綾裱、隔水、驚燕、天杆、地軸＋軸頭、吊繩、掛鉤、畫燈）。
// 作品本身是平的，比例照原作，不彎不拉。
// 之後換真跡：在 SLOTS 每一筆加 id（作品編號），workTexture 換成真圖即可。
import * as THREE from 'three';
import { textCanvas } from './world.js';
import { workTexture, photoTexture, glowTexture, rng, SERIF } from './textures.js';
import { takeWork } from './workimg.js';

// 互動用：哪一幅作品掛在哪裡（可以讓它亮起來）、走廊相框
export const scrollLights = new Map();   // file → [mesh]
export const lightScroll = (file, k) => { for (const m of scrollLights.get(file) || []) { m.material.opacity = 0.55 * k; m.visible = k > 0.002; } };
export const photoFrames = [];           // { mesh, w, h }
export const wallScrolls = [];           // { file, group, center: Vector3, room }

const PX = 320;          // 裱綾貼圖：每公尺幾個像素
const WALL_SURF = 0.15;  // 牆厚一半（牆面離牆中線的距離）

// 三種裱法配色
const MOUNTS = [
  { base: '#d6c9ad', pat: 'rgba(150,120,80,0.10)', band: '#6f5236', line: '#c4a465', knob: 0x2a1810 },  // 米黃綾＋茶色隔水，紫檀軸頭
  { base: '#b7c3ba', pat: 'rgba(60,90,70,0.10)', band: '#425a4b', line: '#b4bf9c', knob: 0xa89e8a },   // 淡青綾＋象牙軸頭
  { base: '#a8b1c1', pat: 'rgba(40,55,90,0.10)', band: '#323d56', line: '#a9b4cc', knob: 0x6d8f7c },   // 藍灰綾＋玉軸頭
];

// 款式：pw/ph 作品寬高（公尺）；s 兩側邊；top 天頭；bot 地頭；g 隔水
const TYPES = {
  tall: { pw: 0.6, ph: 1.55, s: 0.08, top: 0.5, bot: 0.28, g: 0.05, hang: 3.25, v: [0.72, 1.6], h: [1.25, 0.85], mid: 1.85, pref: 'v' },
  big:  { pw: 0.95, ph: 2.0, s: 0.11, top: 0.6, bot: 0.32, g: 0.06, hang: 3.9, v: [1.05, 2.1], h: [1.8, 1.2], mid: 2.15, pref: 'h' },
  slim: { pw: 0.3, ph: 1.7, s: 0.05, top: 0.42, bot: 0.24, g: 0.04, hang: 3.25, v: [0.42, 1.7], h: [0.8, 0.55], mid: 1.9, pref: 'v' },   // 對聯一聯
  wide: { pw: 1.7, ph: 0.55, s: 0.13, top: 0.16, bot: 0.16, g: 0.04, hang: 2.75, v: [0.62, 1.3], h: [1.7, 0.8], mid: 1.9, pref: 'h' },  // 橫幅
};

// 牆位：[款式, 牆方向, 牆中線座標, 沿牆位置, 法線方向(+1/-1), 名稱]
// 'X' = 平面 x=常數 的牆；'Z' = 平面 z=常數 的牆。pair = 對聯（兩聯並排）
// 牆位名稱 → 展區
const roomOf = n => n.startsWith('起始') ? 'start' : n.startsWith('走廊') ? 'corridor' : n.startsWith('找回') ? 'self'
  : n.startsWith('D問') ? 'dq' : n.startsWith('大廳') ? 'hall' : n[0];
// 依作品比例算出這幅掛軸的尺寸（作品只縮放、不變形）
function fitType(T, work) {
  if (!work) return T;
  const a = work.aspect, [bw, bh] = a >= 1 ? T.h : T.v;
  let pw = bw, ph = bw / a;
  if (ph > bh) { ph = bh; pw = bh * a; }
  const top = a >= 1 ? Math.min(T.top, 0.25) : T.top, bot = a >= 1 ? Math.min(T.bot, 0.18) : T.bot;
  const hang = T.mid + ph / 2 + T.g + top;
  return { ...T, pw, ph, top, bot, hang };
}
const SLOTS = [
  // 起始點
  ['tall', 'X', -6, -0.5, 1, '起始-1'], ['tall', 'X', 6, -0.5, -1, '起始-2'],
  ['wide', 'Z', 3, 0, -1, '起始-橫'], ['tall', 'Z', -4, -4.3, 1, '起始-3'], ['tall', 'Z', -4, 4.3, 1, '起始-4'],
  // A 文學作品
  ['tall', 'Z', -5.5, -11, -1, 'A-1'], ['tall', 'Z', -5.5, -7.8, -1, 'A-2'], ['tall', 'Z', -5.5, -4.5, -1, 'A-3'],
  ['tall', 'Z', -18.5, -11, 1, 'A-4'], ['wide', 'Z', -18.5, -7.3, 1, 'A-橫'], ['tall', 'Z', -18.5, -3.8, 1, 'A-5'],
  ['tall', 'X', -13, -8.3, 1, 'A-6'], ['pair', 'X', -13, -12, 1, 'A-聯'], ['tall', 'X', -13, -15.7, 1, 'A-7'],
  ['tall', 'X', -2, -7, -1, 'A-8'], ['tall', 'X', -2, -15.5, -1, 'A-9'],
  // B 紀念集
  ['tall', 'Z', -4.5, 4.6, -1, 'B-1'], ['big', 'Z', -4.5, 8.5, -1, 'B-中堂1'], ['tall', 'Z', -4.5, 12.4, -1, 'B-2'],
  ['tall', 'Z', -19, 4.6, 1, 'B-3'], ['big', 'Z', -19, 8.5, 1, 'B-中堂2'], ['tall', 'Z', -19, 12.4, 1, 'B-4'],
  ['tall', 'X', 14, -7.6, -1, 'B-5'], ['pair', 'X', 14, -11.8, -1, 'B-聯'], ['tall', 'X', 14, -16, -1, 'B-6'],
  ['tall', 'X', 2, -6.6, 1, 'B-7'], ['tall', 'X', 2, -15.8, 1, 'B-8'],
  // C 書法 A 系列
  ['tall', 'X', 2, -26.2, 1, 'C-1'], ['pair', 'Z', -30, 7.6, 1, 'C-聯'], ['tall', 'Z', -20, 7.6, -1, 'C-2'],
  // 問題房間・找回自己
  ['tall', 'Z', -30, 11.5, 1, '找回-1'], ['tall', 'Z', -20, 11.5, -1, '找回-2'],
  // D 書法 B 系列
  ['tall', 'Z', -25, -8.4, 1, 'D-1'], ['tall', 'X', -2, -20.78, -1, 'D-2'],
  // 問題房間（D）
  ['big', 'Z', -30, -10.25, 1, 'D問-中堂'], ['tall', 'X', -13, -27.5, 1, 'D問-1'], ['tall', 'X', -7.5, -27.5, -1, 'D問-2'],
  // 回憶走廊（左牆＝生平、右牆＝家庭；和生平牌、相框穿插）
  ['tall', 'X', -2, -12.9, 1, '走廊-1'], ['tall', 'X', -2, -18.6, 1, '走廊-2'], ['tall', 'X', -2, -28.7, 1, '走廊-3'],
  ['tall', 'X', 2, -15.1, -1, '走廊-4'], ['tall', 'X', 2, -24.1, -1, '走廊-5'], ['tall', 'X', 2, -30.4, -1, '走廊-6'],
  // 大廳
  ['big', 'Z', -43, -10, 1, '大廳-1'], ['big', 'Z', -43, -6, 1, '大廳-2'], ['big', 'Z', -43, 6, 1, '大廳-3'], ['big', 'Z', -43, 10, 1, '大廳-4'],
  ['tall', 'X', -13, -34.8, 1, '大廳-5'], ['pair', 'X', -13, -39.2, 1, '大廳-聯1'],
  ['tall', 'X', 13, -34.8, -1, '大廳-6'], ['pair', 'X', 13, -39.2, -1, '大廳-聯2'],
  ['tall', 'Z', -31.5, -8, -1, '大廳-7'], ['tall', 'Z', -31.5, 8, -1, '大廳-8'],
];

// 回憶走廊的生平牌（左牆＝他的一生，右牆＝他的家）。文字之後可以再潤稿。
const BIO = [
  // [牆 x, z, 年份, 標題, 內文]
  [-2, -5.4, '1923', '林泉少年', '民國十二年十二月十五日，生於山東泗水縣林泉村。父親希河公博學能文、倡辦私塾，母親馮太夫人溫柔賢淑。他在私塾裡讀四書、學古文，一生的敦厚謙和，從這裡開始。'],
  [-2, -14.6, '1949', '離鄉渡海', '抗戰勝利後就讀濟南第一師範。時局動盪，他隨青年學生隊伍一路逃難，幾度險些命喪炮火，民國三十八年自高雄登岸。此後漂泊海外四十餘年，「每於夜闌人靜，懷鄉思親，輒悲傷涕泣」。'],
  [-2, -20.4, '1950', '杏壇五十年', '經同鄉好友王恕堂介紹，民國三十九年二月進入泰北高中任教，民國五十七年接掌教務主任。以深厚的國學根柢與誠懇的態度，讓許多學子如沐春風，為學校打下長遠的基礎。'],
  [-2, -26.9, '1989 — 2006', '安息主懷', '民國七十八年受洗歸主。一生勤習書法，卻從不覺得自己寫得夠好，作品只是厚厚一疊放在書櫃裡。民國九十五年十月二十九日安息，享年八十三歲。'],
  [2, -7.7, '1952', '重逢與成家', '母親王若雯女士隨兄長從青島來台，在台大醫院擔任護士。兩人在幾千里外的台灣重逢、相知相惜，民國四十一年八月二十三日結為連理。'],
  [2, -13.3, '五個孩子', '筱葳・明翰・明遠・明達・明毅', '在最艱困的年代，父母親辛苦撫養五個孩子。家裡再困難，也從不吝惜孩子成長的需要，讓孩子們學會常存感恩的心。'],
  [2, -19.6, '除夕', '山東老家的年菜', '每逢佳節，子女都回到父親家裡。過年時父母親做山東老家的年菜，除夕夜大家擠在一起，談起兒時趣事，其樂融融。全家從兩個人，長成十八口。'],
  [2, -25.8, '2000', '返鄉立碑', '民國八十九年，他帶著祖孫三代、從四歲到七十八歲共十六人回到林泉，為先父母立碑修墓、重修族譜，完成一生最大的心願。'],
];
// 相框群：[牆 x, z, 種子]
const FRAMES = [[-2, -7.6, 1], [-2, -16.8, 2], [-2, -24.9, 3], [-2, -30.4, 4], [2, -5.4, 5], [2, -17.3, 6], [2, -28.0, 7]];

function bioTexture(year, title, body) {
  return textCanvas(900, 1300, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#1d1a17'); gr.addColorStop(1, '#141210');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(214,180,110,0.55)'; g.lineWidth = 3; g.strokeRect(34, 34, w - 68, h - 68);
    g.fillStyle = '#e2bd72'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const big = year.length > 6 ? 96 : 150;
    g.font = `${big}px ${SERIF}`; g.fillText(year, 90, 90 + big);
    g.fillStyle = '#efe6d4'; g.font = `bold 64px ${SERIF}`; g.fillText(title, 92, 160 + big + 40);
    g.fillStyle = 'rgba(226,189,114,0.7)'; g.fillRect(92, 200 + big + 40, 120, 4);
    g.fillStyle = "#d9d0bf"; g.font = `52px ${SERIF}`;
    let y = 300 + big + 40, line = '';
    const maxW = w - 184;
    for (const ch of body) {
      if (g.measureText(line + ch).width > maxW) { g.fillText(line, 92, y); y += 84; line = ''; }
      line += ch;
    }
    if (line) g.fillText(line, 92, y);
  });
}

// 裱綾：底色＋暗花＋上下隔水＋包住作品的細金邊（局條）
function mountTexture(T, W, H, c, seed) {
  const r = rng(seed);
  return textCanvas(Math.round(W * PX), Math.round(H * PX), (g, w, h) => {
    g.fillStyle = c.base; g.fillRect(0, 0, w, h);
    // 暗花（小菱紋）
    g.strokeStyle = c.pat; g.lineWidth = 1;
    const step = 14;
    for (let y = 0; y < h + step; y += step) for (let x = (y / step % 2) * step / 2; x < w + step; x += step) {
      g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x + 4, y); g.lineTo(x, y + 4); g.lineTo(x - 4, y); g.closePath(); g.stroke();
    }
    // 布紋
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.04})`; g.fillRect(0, r() * h, w, 1); }
    const px = m => m * PX;
    const pTop = px(T.top + T.g), pH = px(T.ph), pX = px(T.s), pW = px(T.pw);
    // 隔水
    g.fillStyle = c.band;
    g.fillRect(0, px(T.top), w, px(T.g));
    g.fillRect(0, pTop + pH, w, px(T.g));
    // 局條（細金邊）
    g.strokeStyle = c.line; g.lineWidth = Math.max(2, px(0.006));
    g.strokeRect(pX - px(0.008), pTop - px(0.008), pW + px(0.016), pH + px(0.016));
    // 上下邊緣稍暗（布邊）
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.18)'); gr.addColorStop(0.04, 'rgba(0,0,0,0)');
    gr.addColorStop(0.96, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.18)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

// 牆上柔和的影子、畫燈打在牆上的光
let shadowTex, washTex;
function softRect(edge) {
  return textCanvas(128, 256, (g, w, h) => {
    const id = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = Math.min(x, w - 1 - x) / (w * edge), dy = Math.min(y, h - 1 - y) / (h * edge * 0.5);
      const a = Math.min(1, dx) * Math.min(1, dy);
      const i = (y * w + x) * 4; id.data[i] = id.data[i + 1] = id.data[i + 2] = 255; id.data[i + 3] = a * a * (3 - 2 * a) * 255;
    }
    g.putImageData(id, 0, 0);
  });
}
function washTexture() {
  return textCanvas(256, 256, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, 0, 0, w / 2, 0, h);
    gr.addColorStop(0, 'rgba(255,214,160,1)'); gr.addColorStop(0.45, 'rgba(255,200,140,0.35)'); gr.addColorStop(1, 'rgba(255,190,130,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

export function buildWallScrolls(scene, deco, M) {
  shadowTex = shadowTex || softRect(0.22);
  washTex = washTex || washTexture();
  const flat = new (deco.constructor)();   // 不投影子的影子片、光片
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: shadowTex, transparent: true, opacity: 0.55, depthWrite: false });
  const washMat = new THREE.MeshBasicMaterial({ map: washTex, color: new THREE.Color(0.16, 0.13, 0.1), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x2a1c13, roughness: 0.45, envMapIntensity: 0.5 });
  const cordMat = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.8 });
  const lampLed = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.82, 0.6).multiplyScalar(2.2) });
  const perMount = MOUNTS.map(c => ({
    band: new THREE.MeshStandardMaterial({ color: c.band, roughness: 0.8, envMapIntensity: 0.3 }),
    knob: new THREE.MeshStandardMaterial({ color: c.knob, roughness: 0.4, envMapIntensity: 0.4 }),
  }));
  const knobGeo = new THREE.LatheGeometry([[0, 0], [0.026, 0], [0.03, 0.012], [0.03, 0.04], [0.024, 0.055], [0.012, 0.062], [0, 0.063]].map(([a, b]) => new THREE.Vector2(a, b)), 20);

  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const put = (batch, geo, mat, base, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const g = geo.clone();
    g.applyMatrix4(mtx.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
    g.applyMatrix4(base);
    batch.addGeo(g, mat);
  };
  const cyl = (rt, rb, h, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg);
  const box = new THREE.BoxGeometry(1, 1, 1), plane = new THREE.PlaneGeometry(1, 1);

  const out = [];
  let seed = 1;
  function scroll(T, cx, cz, ry, along, name, mi, work = null, washW = 1.1, washX = 0) {
    const c = MOUNTS[mi], pm = perMount[mi];
    const W = T.pw + T.s * 2, H = T.top + T.g * 2 + T.ph + T.bot;
    const g = new THREE.Group();
    // 掛鉤點在 (0,0,0)，裱綾上緣在 hang 高度，往下垂
    g.position.set(cx, T.hang, cz); g.rotation.y = ry; g.translateX(along);
    scene.add(g); g.updateMatrixWorld();
    const base = g.matrixWorld;

    // 裱綾＋作品
    const mount = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.004),
      new THREE.MeshStandardMaterial({ map: mountTexture(T, W, H, c, seed++), roughness: 0.75, envMapIntensity: 0.35, emissive: 0xffffff, emissiveIntensity: 0.04 }));
    mount.material.emissiveMap = mount.material.map;
    mount.position.set(0, -H / 2, 0.018); mount.castShadow = mount.receiveShadow = true; g.add(mount);
    const tex = work ? work.tex : workTexture(name, T.pw / T.ph);
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(T.pw, T.ph),
      new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.16, roughness: 0.9, envMapIntensity: 0.25 }));
    paper.position.set(0, -(T.top + T.g + T.ph / 2), 0.0206); paper.receiveShadow = true; g.add(paper);
    paper.userData.work = work ? work.file : name;
    if (work) {
      const hl = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.9, H + 0.9), new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffc070, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      hl.position.set(0, -H / 2, 0.008); hl.visible = false; hl.userData.noAO = true; g.add(hl);
      if (!scrollLights.has(work.file)) scrollLights.set(work.file, []);
      scrollLights.get(work.file).push(hl);
      wallScrolls.push({ file: work.file, group: g, center: new THREE.Vector3(0, -H / 2, 0).applyMatrix4(g.matrixWorld), room: roomOf(name) });
    }

    // 天杆（半圓木條）
    put(deco, new THREE.CylinderGeometry(0.013, 0.013, W + 0.01, 14, 1, false, 0, Math.PI), darkWood, base, 0, -0.006, 0.018, 0, 0, Math.PI / 2);
    // 驚燕（兩條垂帶）
    for (const s of [-1, 1]) put(deco, box, pm.band, base, s * W * 0.22, -T.top * 0.46, 0.0215, 0, 0, 0, 0.022, T.top * 0.92, 0.002);
    // 地軸＋軸頭
    put(deco, cyl(0.022, 0.022, W + 0.02, 20), darkWood, base, 0, -H, 0.024, 0, 0, Math.PI / 2);
    for (const s of [-1, 1]) put(deco, knobGeo, pm.knob, base, s * (W / 2 + 0.008), -H, 0.024, 0, 0, -s * Math.PI / 2);
    // 吊繩（倒 V）＋掛鉤
    const hookY = 0.26;
    for (const s of [-1, 1]) {
      const a = new THREE.Vector3(s * W * 0.32, 0, 0.018), b = new THREE.Vector3(0, hookY, 0.012);
      const d = b.clone().sub(a), len = d.length();
      put(deco, cyl(0.0022, 0.0022, 1, 5), cordMat, base, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, 0, 0, -Math.atan2(d.x, d.y), 1, len, 1);
    }
    put(deco, new THREE.SphereGeometry(0.012, 10, 8), M.brass, base, 0, hookY, 0.012);
    put(deco, box, M.brass, base, 0, hookY + 0.01, 0.003, 0, 0, 0, 0.028, 0.05, 0.006);

    // 畫燈：牆上的座＋彎臂＋燈罩，下緣一條亮光
    const ly = hookY + 0.22, lw = Math.min(0.62, W * 0.7);
    put(deco, box, M.brass, base, 0, ly, 0.006, 0, 0, 0, 0.06, 0.09, 0.012);
    put(deco, cyl(0.007, 0.007, 0.36, 8), M.brass, base, 0, ly + 0.02, 0.18, Math.PI / 2 - 0.35, 0, 0);
    put(deco, new THREE.CylinderGeometry(0.035, 0.035, lw, 18, 1, false, 0, Math.PI), M.brass, base, 0, ly + 0.08, 0.35, 0.9, 0, Math.PI / 2);
    put(deco, box, lampLed, base, 0, ly + 0.055, 0.34, 0.9, 0, 0, lw * 0.95, 0.006, 0.02);

    // 牆上的影子、光
    put(flat, plane, shadowMat, base, 0.02, -H / 2 - 0.04, 0.003, 0, 0, 0, W + 0.16, H + 0.14, 1);
    if (washW > 0) put(flat, plane, washMat, base, washX, -H * 0.42 + 0.3, 0.004, 0, 0, 0, W + washW, H + 0.9, 1);
    out.push(g);
  }

  // 先排「偏好橫幅」的牆位，讓橫幅作品優先掛到寬的位置
  const order = SLOTS.map((sl, i) => [sl, i]).sort((a, b) => (TYPES[b[0][0]]?.pref === 'h') - (TYPES[a[0][0]]?.pref === 'h'));
  for (const [[type, axis, coord, along, n, name], i] of order) {
    const ry = axis === 'X' ? (n > 0 ? Math.PI / 2 : -Math.PI / 2) : (n > 0 ? 0 : Math.PI);
    // 牆面上的原點；沿牆座標是世界座標，換成 group 本地 x（右手方向）的位移
    const x0 = axis === 'X' ? coord + n * WALL_SURF : 0, z0 = axis === 'Z' ? coord + n * WALL_SURF : 0;
    const right = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
    const k = axis === 'X' ? right.z : right.x;
    const mi = i % MOUNTS.length, room = roomOf(name);
    if (type === 'pair') {
      const T = TYPES.slim;
      const ws = [takeWork(room, 'v'), takeWork(room, 'v')];
      const Ts = ws.map(w => fitType(T, w));
      // 對聯：兩聯頂端對齊、中間留空，牆上的光只打一片（兩片光疊在一起看起來像重疊）
      const hang = Math.max(...Ts.map(t => t.hang));
      Ts.forEach(t => { t.hang = hang; });
      const half = Math.max(...Ts.map(t => t.pw / 2 + t.s)) + 0.24;
      [-1, 1].forEach((sg, q) => scroll(Ts[q], x0, z0, ry, along / k + sg * half, `${name}${q ? '下' : '上'}`, mi, ws[q], q ? half * 2 + 0.9 : 0, -half));
    } else {
      const T = TYPES[type], w = takeWork(room, T.pref);
      scroll(fitType(T, w), x0, z0, ry, along / k, name, mi, w);
    }
  }
  // ── 回憶走廊：生平牌 ──
  const panelBack = new THREE.MeshStandardMaterial({ color: 0x14110e, roughness: 0.5, envMapIntensity: 0.5 });
  const wallBase = (wx, z) => {
    const n = wx < 0 ? 1 : -1;
    const o = new THREE.Object3D(); o.position.set(wx + n * WALL_SURF, 0, z); o.rotation.y = n > 0 ? Math.PI / 2 : -Math.PI / 2;
    o.updateMatrixWorld(); return o.matrixWorld.clone();
  };
  for (const [wx, z, year, title, body] of BIO) {
    const base = wallBase(wx, z);
    const W = 1.15, H = 1.66, y = 1.72;
    put(deco, box, panelBack, base, 0, y, 0.03, 0, 0, 0, W + 0.06, H + 0.06, 0.05);
    put(deco, box, M.brass, base, 0, y - H / 2 - 0.05, 0.03, 0, 0, 0, W + 0.06, 0.012, 0.06);
    const tex = bioTexture(year, title, body);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H),
      new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.6, envMapIntensity: 0.3 }));
    face.applyMatrix4(new THREE.Matrix4().makeTranslation(0, y, 0.056).premultiply(base));
    scene.add(face);
    put(flat, plane, shadowMat, base, 0.02, y - 0.04, 0.003, 0, 0, 0, W + 0.24, H + 0.22, 1);
    put(flat, plane, washMat, base, 0, y + 0.2, 0.004, 0, 0, 0, W + 1.0, H + 1.2, 1);
  }

  // ── 回憶走廊：相框群（老照片之後換真的） ──
  const frameMats = [darkWood, M.blackMetal, M.brass, M.wood];
  const matPaper = new THREE.MeshStandardMaterial({ color: 0xe9e2d2, roughness: 0.9, envMapIntensity: 0.2 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, roughness: 0.05, clearcoat: 1, envMapIntensity: 1, depthWrite: false });
  const LAYOUTS = [
    [[-0.38, 2.05, 0.5, 0.62], [0.3, 2.15, 0.62, 0.46], [-0.3, 1.3, 0.62, 0.46], [0.36, 1.45, 0.46, 0.58]],
    [[0, 2.15, 0.8, 0.58], [-0.4, 1.35, 0.42, 0.54], [0.12, 1.3, 0.42, 0.42], [0.55, 1.42, 0.3, 0.4]],
    [[-0.32, 1.8, 0.6, 0.82], [0.32, 2.12, 0.5, 0.4], [0.32, 1.5, 0.5, 0.62]],
  ];
  for (const [wx, z, sd] of FRAMES) {
    const base = wallBase(wx, z);
    const L = LAYOUTS[sd % LAYOUTS.length], r = rng(sd * 7);
    L.forEach(([x, y, w, h], k) => {
      const fm = frameMats[(sd + k) % frameMats.length], f = 0.035, d = 0.035;
      put(deco, box, fm, base, x, y + h / 2 - f / 2, d / 2 + 0.005, 0, 0, 0, w, f, d);
      put(deco, box, fm, base, x, y - h / 2 + f / 2, d / 2 + 0.005, 0, 0, 0, w, f, d);
      put(deco, box, fm, base, x - w / 2 + f / 2, y, d / 2 + 0.005, 0, 0, 0, f, h - f * 2, d);
      put(deco, box, fm, base, x + w / 2 - f / 2, y, d / 2 + 0.005, 0, 0, 0, f, h - f * 2, d);
      put(deco, box, matPaper, base, x, y, 0.012, 0, 0, 0, w - f * 2, h - f * 2, 0.01);
      const pw = w - f * 2 - 0.07, ph = h - f * 2 - 0.07;
      const tex = photoTexture(sd * 20 + k);
      const ph3 = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph),
        new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.7, color: 0xd8cbb0 }));
      ph3.applyMatrix4(new THREE.Matrix4().makeTranslation(x, y, 0.0185).premultiply(base));
      scene.add(ph3);
      photoFrames.push({ mesh: ph3, w: pw, h: ph, z, wx });
      put(flat, plane, glass, base, x, y, 0.03, 0, 0, 0, w - f * 2, h - f * 2, 1);
      put(flat, plane, shadowMat, base, x + 0.015, y - 0.025, 0.003, 0, 0, 0, w + 0.1, h + 0.1, 1);
      r();
    });
    put(flat, plane, washMat, base, 0, 2.1, 0.004, 0, 0, 0, 2.2, 2.6, 1);
  }

  flat.build(scene, { cast: false, receive: false }).forEach(m => { m.userData.noAO = true; m.renderOrder = 1; });
  return out;
}
