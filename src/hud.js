// 除錯面板：骨架、踏步偵測、小地圖。按 H 收起來。
import { CFG } from './config.js';

const BONES = [
  ['Head', 'Neck'], ['Neck', 'SpineShoulder'], ['SpineShoulder', 'SpineMid'], ['SpineMid', 'SpineBase'],
  ['SpineShoulder', 'ShoulderLeft'], ['ShoulderLeft', 'ElbowLeft'], ['ElbowLeft', 'WristLeft'], ['WristLeft', 'HandLeft'],
  ['SpineShoulder', 'ShoulderRight'], ['ShoulderRight', 'ElbowRight'], ['ElbowRight', 'WristRight'], ['WristRight', 'HandRight'],
  ['SpineBase', 'HipLeft'], ['HipLeft', 'KneeLeft'], ['KneeLeft', 'AnkleLeft'], ['AnkleLeft', 'FootLeft'],
  ['SpineBase', 'HipRight'], ['HipRight', 'KneeRight'], ['KneeRight', 'AnkleRight'], ['AnkleRight', 'FootRight'],
];
const MAP = { x0: -15, z0: -45, s: 6.2 };

export class Hud {
  constructor(world) {
    this.world = world;
    this.text = document.getElementById('hud-text');
    this.skel = document.getElementById('skel').getContext('2d');
    this.map = document.getElementById('map').getContext('2d');
    this.cursor = document.getElementById('cursor');
  }

  update(s) {
    const g = s.g;
    const modeName = s.mode === 'step' ? '原地踏步' : '踩點';
    let move = '站著';
    if (g.walking) move = s.mode === 'step' ? `踏步中 ${g.stepRate.toFixed(1)} 步/秒` : (g.zoneDz > 0 ? '跨出圈外 → 前進' : '退出圈外 → 後退');
    this.text.innerHTML = [
      `<b>輸入</b> ${s.source}`,
      `<b>模式</b> ${modeName}（M 切換）`,
      `<b>移動</b> ${g.tracked ? move : '沒有人'}　${g.speed.toFixed(2)} m/s`,
      `<b>步數</b> ${s.steps}`,
      `<b>肩膀</b> ${g.yawDeg.toFixed(0)}°${Math.abs(g.turn) > 0 ? (g.turn > 0 ? '　→ 右轉' : '　← 左轉') : ''}`,
      `<b>手</b> ${g.hand ? (g.hand.closed ? '握拳・寫字中' : '張開') : '放下'}`,
      `<b>所在</b> ${s.room || '—'}`,
    ].join('<br>');

    // 游標
    if (g.hand) {
      this.cursor.style.display = 'block';
      this.cursor.style.left = `${g.hand.u * 100}%`;
      this.cursor.style.top = `${g.hand.v * 100}%`;
      this.cursor.classList.toggle('closed', g.hand.closed);
      this.cursor.classList.toggle('miss', !s.handHit);
    } else this.cursor.style.display = 'none';

    this.drawSkeleton(s.body, g, s.mode);
    this.drawMap(s.player);
  }

  drawSkeleton(body, g, mode) {
    const c = this.skel, W = c.canvas.width, H = c.canvas.height;
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(20,18,15,0.72)'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#b9ae98'; c.font = '12px sans-serif';
    c.fillText('骨架（正面）', 8, 16);
    if (!body) { c.fillText('沒有偵測到人', 70, 110); return; }
    const J = body.joints, hip = J.SpineBase;
    const fx = x => W / 2 + (x - hip.x) * 150, fy = y => 150 - (y - hip.y) * 140;
    c.strokeStyle = '#e9dfc8'; c.lineWidth = 3; c.lineCap = 'round';
    for (const [a, b] of BONES) {
      if (!J[a] || !J[b]) continue;
      c.beginPath(); c.moveTo(fx(J[a].x), fy(J[a].y)); c.lineTo(fx(J[b].x), fy(J[b].y)); c.stroke();
    }
    const hand = (n, st) => { if (!J[n]) return; c.fillStyle = st === 'closed' ? '#e24a33' : '#e9dfc8'; c.beginPath(); c.arc(fx(J[n].x), fy(J[n].y), 6, 0, 7); c.fill(); };
    hand('HandLeft', body.handLeft); hand('HandRight', body.handRight);

    // 抬腳量（紅線 = 算一步的門檻）
    const by = 230, bh = 60, sc = bh / 0.2;
    c.fillStyle = '#b9ae98'; c.fillText('抬腳', 8, by - bh - 6);
    [['L', 20, '左'], ['R', 60, '右']].forEach(([k, x, t]) => {
      const v = Math.max(0, Math.min(0.2, g.lift[k]));
      c.fillStyle = v > CFG.stepUp ? '#e24a33' : '#9c937f';
      c.fillRect(x, by - v * sc, 26, v * sc);
      c.strokeStyle = '#555'; c.lineWidth = 1; c.strokeRect(x, by - bh, 26, bh);
      c.fillStyle = '#b9ae98'; c.fillText(t, x + 8, by + 14);
    });
    c.strokeStyle = '#e24a33'; c.beginPath(); c.moveTo(14, by - CFG.stepUp * sc); c.lineTo(92, by - CFG.stepUp * sc); c.stroke();

    // 俯視：肩膀方向＋踩點圓圈
    const cx = 160, cy = by - 28, r = 26;
    c.fillStyle = '#b9ae98'; c.fillText('俯視', 120, by - bh - 6);
    c.strokeStyle = mode === 'zone' ? '#d9b44a' : '#555'; c.lineWidth = 1.5;
    c.beginPath(); c.arc(cx, cy, r, 0, 7); c.stroke();
    const sc2 = r / CFG.zoneRadius;
    const px = cx + (g.zoneDx || 0) * sc2, py = cy - (g.zoneDz || 0) * sc2;
    const a = g.yawDeg * Math.PI / 180;
    c.strokeStyle = '#e9dfc8'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(px - Math.cos(a) * 14, py - Math.sin(a) * 14); c.lineTo(px + Math.cos(a) * 14, py + Math.sin(a) * 14); c.stroke();
    c.fillStyle = '#b9ae98'; c.fillText('感應器 ↑', cx - 26, by + 14);
  }

  drawMap(p) {
    const c = this.map, W = c.canvas.width, H = c.canvas.height, { x0, z0, s } = MAP;
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(20,18,15,0.72)'; c.fillRect(0, 0, W, H);
    for (const r of this.world.rooms) {
      c.fillStyle = 'rgba(233,223,200,0.07)';
      c.fillRect((r.x1 - x0) * s, (r.z1 - z0) * s, (r.x2 - r.x1) * s, (r.z2 - r.z1) * s);
    }
    for (const w of this.world.colliders) {
      c.fillStyle = w.disabled ? 'transparent' : '#d8ceb8';
      if (this.world.doors.some(d => d.collider === w)) c.fillStyle = w.disabled ? 'transparent' : '#c0442f';
      c.fillRect((w.minX - x0) * s, (w.minZ - z0) * s, Math.max(1, (w.maxX - w.minX) * s), Math.max(1, (w.maxZ - w.minZ) * s));
    }
    const px = (p.x - x0) * s, pz = (p.z - z0) * s;
    c.save(); c.translate(px, pz); c.rotate(-p.yaw);
    c.fillStyle = '#e24a33';
    c.beginPath(); c.moveTo(0, -8); c.lineTo(5, 5); c.lineTo(-5, 5); c.closePath(); c.fill();
    c.restore();
  }
}
