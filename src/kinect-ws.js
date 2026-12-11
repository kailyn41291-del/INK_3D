// 接 Kinect v2 的骨架（Windows 那端用 TouchDesigner 或小程式送過來）。
// 網址加 ?ws=ws://電腦IP:9980 就會連；沒加就用鍵盤滑鼠模擬。
// 格式見「Kinect協定.md」。
export class KinectSocket {
  constructor(url) {
    this.url = url;
    this.status = '連線中';
    this.last = null; this.lastT = -1; this.count = 0; this.id = null; this.fps = 0;
    this._n = 0; this._t0 = performance.now();
    this.connect();
  }

  get connected() { return this.status === '已連線'; }

  connect() {
    let ws;
    try { ws = new WebSocket(this.url); } catch { this.status = '網址錯誤'; return; }
    this.ws = ws;
    ws.onopen = () => { this.status = '已連線'; };
    ws.onclose = () => { this.status = '重新連線中'; setTimeout(() => this.connect(), 2000); };
    ws.onerror = () => {};
    ws.onmessage = e => { try { this.onData(JSON.parse(e.data)); } catch { /* 壞掉的一格就跳過 */ } };
  }

  onData(m) {
    const now = performance.now();
    this._n++;
    if (now - this._t0 > 1000) { this.fps = this._n * 1000 / (now - this._t0); this._n = 0; this._t0 = now; }
    this.lastT = now / 1000;
    const bodies = (m.bodies || []).filter(b => b.joints && b.joints.SpineBase);
    this.count = bodies.length;
    if (!bodies.length) { this.last = null; this.id = null; return; }
    const P = j => Array.isArray(j) ? { x: j[0], y: j[1], z: j[2] } : j;
    // 優先繼續追同一個人；換人時挑站最中間、離 2.5 公尺最近的
    let b = bodies.find(x => x.id != null && x.id === this.id);
    if (!b) {
      const score = x => { const s = P(x.joints.SpineBase); return Math.abs(s.x) + Math.abs(s.z - 2.5) * 0.5; };
      b = bodies.slice().sort((p, q) => score(p) - score(q))[0];
    }
    this.id = b.id;
    const joints = {};
    for (const [k, v] of Object.entries(b.joints)) joints[k] = P(v);
    this.last = { joints, handLeft: b.handLeft || 'unknown', handRight: b.handRight || 'unknown' };
  }

  body(t) { return this.last && t - this.lastT < 0.5 ? this.last : null; }
}
