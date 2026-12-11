// 從骨架判斷動作。骨架可以來自 Kinect v2，也可以來自鍵盤滑鼠模擬，格式一樣：
//   body = { joints: { SpineBase:{x,y,z}, KneeLeft:{...}, ... }, handLeft:'open'|'closed'|..., handRight }
// Kinect 座標：x = 觀眾的右邊、y = 上、z = 離感應器的距離（公尺）
import { CFG } from './config.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Gestures {
  constructor() {
    this.mode = 'step';   // 'step' 原地踏步 / 'zone' 踩點
    this.calibrate();
    this.speed = 0;
    this.stepCount = 0;
    this.cursor = { u: 0.5, v: 0.5 };
    this.fist = { closed: false, n: 0 };
  }

  calibrate() {
    this.base = { L: null, R: null };
    this.armed = { L: true, R: true };
    this.lastSide = null;
    this.steps = [];
    this.z0 = null;
    this.x0 = null;
  }

  update(body, dt, now) {
    const out = { tracked: !!body, speed: 0, walking: false, turn: 0, yawDeg: 0, lift: { L: 0, R: 0 }, stepRate: 0, zoneDz: 0, zoneDx: 0, hand: null };
    if (!body) {
      this.speed *= Math.exp(-dt * 6);
      out.speed = this.speed;
      return out;
    }
    const J = body.joints;
    const hip = J.SpineBase;

    // ── 原地踏步：膝蓋＋腳踝相對骨盆抬高，左右交替才算一步 ──
    for (const s of ['L', 'R']) {
      const k = J[s === 'L' ? 'KneeLeft' : 'KneeRight'], a = J[s === 'L' ? 'AnkleLeft' : 'AnkleRight'];
      if (!k || !a || !hip) continue;
      const h = ((k.y - hip.y) + (a.y - hip.y)) / 2;
      if (this.base[s] == null) this.base[s] = h;
      // 基準線：往下馬上跟，往上慢慢飄（站姿改變時會自己校正）
      const rate = h < this.base[s] ? CFG.baseDown : CFG.baseUp;
      this.base[s] += (h - this.base[s]) * Math.min(1, dt * rate);
      const lift = h - this.base[s];
      out.lift[s] = lift;
      if (this.armed[s] && lift > CFG.stepUp) {
        this.armed[s] = false;
        if (this.lastSide !== s) { this.lastSide = s; this.steps.push(now); this.stepCount++; }
      } else if (!this.armed[s] && lift < CFG.stepDown) {
        this.armed[s] = true;
      }
    }
    this.steps = this.steps.filter(t => now - t < 2.5);

    let target = 0;
    if (this.mode === 'step') {
      const n = this.steps.length, last = this.steps[n - 1];
      if (n >= CFG.stepsToStart && now - last < CFG.stepTimeout) {
        const rate = (n - 1) / Math.max(0.3, last - this.steps[0]);
        out.stepRate = rate;
        target = clamp(rate * CFG.metersPerStep, CFG.minSpeed, CFG.maxSpeed);
        out.walking = true;
      }
    } else {
      // ── 踩點：站在圓圈中間不動，往前跨出去就前進，往後退出去就後退 ──
      if (this.z0 == null) { this.z0 = hip.z; this.x0 = hip.x; }
      const dz = this.z0 - hip.z;          // 往感應器走 = 正
      out.zoneDz = dz; out.zoneDx = hip.x - this.x0;
      if (dz > CFG.zoneRadius) { target = CFG.zoneForward; out.walking = true; }
      else if (dz < -CFG.zoneRadius) { target = -CFG.zoneBack; out.walking = true; }
    }
    const k = 1 - Math.exp(-dt * (target === 0 ? CFG.stopEase : CFG.goEase));
    this.speed += (target - this.speed) * k;
    out.speed = this.speed;

    // ── 轉肩膀 = 轉向 ──
    const sl = J.ShoulderLeft, sr = J.ShoulderRight;
    if (sl && sr) {
      const yaw = Math.atan2(sr.z - sl.z, sr.x - sl.x) * 180 / Math.PI;   // 正 = 往右轉
      out.yawDeg = yaw;
      const a = Math.abs(yaw);
      if (a > CFG.turnDead) out.turn = Math.min(1, (a - CFG.turnDead) / CFG.turnFull) * CFG.turnMax * Math.sign(yaw);
    }

    // ── 手：舉起來的那隻手當游標，握拳 = 落筆 ──
    const pick = (side) => {
      const h = J['Hand' + side], s = J['Shoulder' + side], mid = J.SpineMid;
      if (!h || !s || !mid) return null;
      const raised = (mid.z - h.z) > CFG.handForward || h.y > mid.y + 0.05;
      if (!raised) return null;
      const rx = h.x - s.x, ry = h.y - s.y;
      const u = side === 'Right' ? (rx + 0.25) / 0.7 : (rx + 0.45) / 0.7;
      const v = 1 - (ry + 0.4) / 0.75;
      return { u: clamp(u, 0, 1), v: clamp(v, 0, 1), state: body['hand' + side], side };
    };
    const h = pick('Right') || pick('Left');
    if (h) {
      const kk = 1 - Math.exp(-dt * CFG.cursorEase);
      this.cursor.u += (h.u - this.cursor.u) * kk;
      this.cursor.v += (h.v - this.cursor.v) * kk;
      // Kinect 的握拳判斷會閃，連續幾格才算數
      const want = h.state === 'closed';
      if (want !== this.fist.closed) {
        this.fist.n++;
        if (this.fist.n >= (want ? CFG.fistOnFrames : CFG.fistOffFrames)) { this.fist.closed = want; this.fist.n = 0; }
      } else this.fist.n = 0;
      out.hand = { u: this.cursor.u, v: this.cursor.v, closed: this.fist.closed, side: h.side };
    } else {
      this.fist.closed = false; this.fist.n = 0;
    }
    return out;
  }
}
