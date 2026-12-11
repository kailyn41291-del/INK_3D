// 沒有 Kinect 時，用鍵盤滑鼠做出一副假骨架（格式跟 Kinect v2 一樣），
// 讓後面的動作判斷跑的是同一套程式。
//   F / J 交替：左腳 / 右腳抬起（原地踏步）　按住空白鍵：自動踏步
//   ← / →：肩膀往左 / 右轉　↑ / ↓：往前 / 往後跨出圓圈（踩點模式）
//   滑鼠：右手位置　按住：握拳　U：雙手舉高
const BASE = {
  SpineBase: [0, 0, 0], SpineMid: [0, 0.3, 0], SpineShoulder: [0, 0.55, 0], Neck: [0, 0.62, 0], Head: [0, 0.75, 0],
  ShoulderLeft: [-0.19, 0.5, 0], ElbowLeft: [-0.24, 0.22, 0], WristLeft: [-0.26, 0, 0], HandLeft: [-0.26, -0.07, 0],
  ShoulderRight: [0.19, 0.5, 0], ElbowRight: [0.24, 0.22, 0], WristRight: [0.26, 0, 0], HandRight: [0.26, -0.07, 0],
  HipLeft: [-0.09, -0.03, 0], KneeLeft: [-0.1, -0.45, 0], AnkleLeft: [-0.1, -0.85, 0.02], FootLeft: [-0.1, -0.9, -0.08],
  HipRight: [0.09, -0.03, 0], KneeRight: [0.1, -0.45, 0], AnkleRight: [0.1, -0.85, 0.02], FootRight: [0.1, -0.9, -0.08],
};
const UPPER = /Shoulder(Left|Right)|Elbow|Wrist|Hand/;
const LEG = { KneeLeft: ['L', 0.28, 0.28], AnkleLeft: ['L', 0.22, 0.12], FootLeft: ['L', 0.22, 0.12],
              KneeRight: ['R', 0.28, 0.28], AnkleRight: ['R', 0.22, 0.12], FootRight: ['R', 0.22, 0.12] };

export class BodySim {
  constructor(target = window) {
    this.keys = new Set();
    this.lift = { L: 0, R: 0 };
    this.yaw = 0; this.zoff = 0;
    this.mouse = { u: 0.6, v: 0.4, in: false, down: false };
    target.addEventListener('keydown', e => {
      if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
    });
    target.addEventListener('keyup', e => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
    target.addEventListener('pointermove', e => {
      this.mouse.u = e.clientX / innerWidth; this.mouse.v = e.clientY / innerHeight; this.mouse.in = true;
    });
    document.addEventListener('pointerleave', () => { this.mouse.in = false; this.mouse.down = false; });
    target.addEventListener('pointerdown', e => { if (e.button === 0) this.mouse.down = true; });
    target.addEventListener('pointerup', () => { this.mouse.down = false; });
    target.addEventListener('contextmenu', e => e.preventDefault());
  }

  frame(t, dt) {
    const k = this.keys;
    let tl = k.has('KeyF') ? 1 : 0, tr = k.has('KeyJ') ? 1 : 0;
    if (k.has('Space')) {
      const s = Math.sin(t * Math.PI * 2 * 0.9);   // 每秒約 1.8 步
      tl = Math.max(tl, Math.max(0, s)); tr = Math.max(tr, Math.max(0, -s));
    }
    const e = Math.min(1, dt * 14);
    this.lift.L += (tl - this.lift.L) * e;
    this.lift.R += (tr - this.lift.R) * e;
    const yawT = (k.has('ArrowRight') ? 30 : 0) - (k.has('ArrowLeft') ? 30 : 0);
    this.yaw += (yawT - this.yaw) * Math.min(1, dt * 5);
    const zT = k.has('ArrowUp') ? -0.45 : k.has('ArrowDown') ? 0.45 : 0;
    this.zoff += (zT - this.zoff) * Math.min(1, dt * 4);

    const root = [0, -0.05, 2.5 + this.zoff];
    const yr = this.yaw * Math.PI / 180, c = Math.cos(yr), s = Math.sin(yr);
    const J = {};
    for (const [name, p] of Object.entries(BASE)) {
      let [x, y, z] = p;
      if (UPPER.test(name)) { const nx = x * c - z * s, nz = x * s + z * c; x = nx; z = nz; }
      const lg = LEG[name];
      if (lg) { const l = this.lift[lg[0]]; y += lg[1] * l; z -= lg[2] * l; }
      J[name] = { x: x + root[0], y: y + root[1], z: z + root[2] };
    }
    // 右手跟著滑鼠
    if (this.mouse.in) {
      const sh = J.ShoulderRight;
      const hx = sh.x + this.mouse.u * 0.7 - 0.25, hy = sh.y + (1 - this.mouse.v) * 0.75 - 0.4, hz = sh.z - 0.35;
      J.HandRight = { x: hx, y: hy, z: hz };
      J.WristRight = { x: hx, y: hy - 0.06, z: hz + 0.02 };
      J.ElbowRight = { x: (sh.x + hx) / 2 + 0.05, y: (sh.y + hy) / 2 - 0.1, z: (sh.z + hz) / 2 };
    }
    // U：雙手舉過頭（換季節用）
    if (this.keys.has('KeyU')) {
      for (const s of ['Left', 'Right']) {
        const sh = J['Shoulder' + s], dx = s === 'Left' ? -0.12 : 0.12;
        J['Hand' + s] = { x: sh.x + dx, y: J.Head.y + 0.25, z: sh.z };
        J['Wrist' + s] = { x: sh.x + dx, y: J.Head.y + 0.18, z: sh.z };
        J['Elbow' + s] = { x: sh.x + dx * 1.6, y: sh.y + 0.25, z: sh.z };
      }
    }
    // 一點點抖動，像真的感應器
    for (const j of Object.values(J)) { j.x += (Math.random() - 0.5) * 0.008; j.y += (Math.random() - 0.5) * 0.008; j.z += (Math.random() - 0.5) * 0.008; }
    return { joints: J, handLeft: 'open', handRight: this.mouse.in && this.mouse.down ? 'closed' : 'open' };
  }
}
