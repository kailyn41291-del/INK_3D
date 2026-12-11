// 空中寫字：手指向牆、握拳就落筆，墨跡貼在牆上。
// 筆畫寬度跟手的速度有關：慢 = 粗、快 = 細，起筆和收筆會收尖。
import * as THREE from 'three';

const MAX_PTS = 1500;
const MAX_STROKES = 300;

export class Ink {
  constructor(camera, paintables) {
    this.camera = camera;
    this.paintables = paintables;
    this.ray = new THREE.Raycaster();
    this.ray.far = 9;
    this.ndc = new THREE.Vector2();
    this.cur = null;
    this.strokes = [];
    // 紙上是黑墨；深色牆和門上是金色的光墨
    const m = color => new THREE.MeshBasicMaterial({
      color, side: THREE.DoubleSide, transparent: true, opacity: 0.94,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.blackMat = m(0x15110e);
    this.goldMat = m(0xffd89a);
    this.idx = [];
    for (let i = 0; i < MAX_PTS - 1; i++) { const a = i * 2; this.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }

  hit(u, v) {
    this.ndc.set(u * 2 - 1, -(v * 2 - 1));
    this.ray.setFromCamera(this.ndc, this.camera);
    return this.ray.intersectObjects(this.paintables, false)[0] || null;
  }

  // 每格呼叫；回傳手指到的牆（可能是 null）
  update(hand, dt) {
    const h = hand ? this.hit(hand.u, hand.v) : null;
    if (!hand || !hand.closed || !h) { this.end(); return h; }
    const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    const p = h.point.clone().addScaledVector(n, 0.012);
    if (this.cur && (this.cur.obj !== h.object || this.cur.n.dot(n) < 0.99)) this.end();
    if (!this.cur) this.begin(h.object, n);
    this.add(p, dt);
    return h;
  }

  begin(obj, n) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PTS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(this.idx);
    g.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(g, obj.userData.paper ? this.blackMat : this.goldMat);
    mesh.frustumCulled = false;
    obj.attach(mesh);   // 墨跡跟著那面牆（門打開時會一起滑走）
    this.cur = { obj, n, mesh, pts: [], local: [], w: 0.03, side: new THREE.Vector3() };
    mesh.userData.local = this.cur.local;
    mesh.userData.pts = this.cur.pts; mesh.userData.n = n.clone(); mesh.userData.born = performance.now();   // 筆畫在那個物件上的本地座標（大廳拿來認字）
    this.strokes.push(mesh);
    if (this.strokes.length > MAX_STROKES) { const old = this.strokes.shift(); old.removeFromParent(); old.geometry.dispose(); }
  }

  add(p, dt) {
    const c = this.cur, pts = c.pts;
    const prev = pts[pts.length - 1];
    if (prev && p.distanceTo(prev) < 0.012) return;
    if (pts.length >= MAX_PTS) { this.end(); return; }
    if (prev) {
      const dist = p.distanceTo(prev);
      const speed = dist / Math.max(dt, 1 / 120);
      const target = Math.max(0.04, Math.min(0.2, 0.2 - speed * 0.05));
      c.w += (target - c.w) * 0.35;
      c.w = Math.min(c.w, 0.04 + pts.length * 0.02);   // 起筆收尖
      const door = c.obj.userData.door;
      if (door) door.ink += dist;
      c.obj.userData.ink = (c.obj.userData.ink || 0) + dist;
      const dir = p.clone().sub(prev);
      c.side.crossVectors(c.n, dir).normalize();
      if (pts.length === 1) this.write(0, prev, c.side, c.w * 0.4);
    }
    pts.push(p);
    c.local.push(c.obj.worldToLocal(p.clone()));
    if (pts.length > 1) {
      this.write(pts.length - 1, p, c.side, c.w);
      c.mesh.geometry.setDrawRange(0, (pts.length - 1) * 6);
    }
  }

  write(i, p, side, w) {
    const a = this.cur.mesh.geometry.attributes.position;
    a.setXYZ(i * 2, p.x + side.x * w / 2, p.y + side.y * w / 2, p.z + side.z * w / 2);
    a.setXYZ(i * 2 + 1, p.x - side.x * w / 2, p.y - side.y * w / 2, p.z - side.z * w / 2);
    a.needsUpdate = true;
  }

  end() {
    const c = this.cur;
    if (!c) return;
    if (c.pts.length > 1) this.write(c.pts.length - 1, c.pts[c.pts.length - 1], c.side, c.w * 0.25);   // 收筆
    else { c.mesh.removeFromParent(); this.strokes.pop(); }
    this.cur = null;
  }

  // 拿掉一筆（天燈帶走的字）
  remove(mesh) {
    const i = this.strokes.indexOf(mesh);
    if (i >= 0) this.strokes.splice(i, 1);
    mesh.removeFromParent(); mesh.geometry.dispose();
  }

  clear() {
    this.end();
    for (const s of this.strokes) { s.removeFromParent(); s.geometry.dispose(); }
    this.strokes = [];
  }
}
