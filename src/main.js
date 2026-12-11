import * as THREE from 'three';
import { CFG } from './config.js';
import { buildWorld, DOOR_H } from './world.js';
import { buildInstallations } from './installations.js';
import { BodySim } from './body-sim.js';
import { KinectSocket } from './kinect-ws.js';
import { Gestures } from './gestures.js';
import { Ink } from './ink.js';
import { Hud } from './hud.js';
import { createRenderer } from './render.js';
import { preloadWorks } from './workimg.js';
import { WORKS } from './works-data.js';

const canvas = document.getElementById('view');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05070c);
scene.fog = new THREE.Fog(0x05070c, 14, 42);
scene.add(new THREE.HemisphereLight(0x8fa8d8, 0x0a0c12, 0.35));
const camera = new THREE.PerspectiveCamera(65, 1, 0.05, 200);
const view = createRenderer(canvas, scene, camera);

// 先載入真跡照片（轉正、裁切），再建場景
{
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;color:#d8c9a8;font:16px serif;letter-spacing:.2em;background:#05070c;z-index:9';
  document.body.append(el);
  await preloadWorks(Object.keys(WORKS), (n, all) => { el.textContent = `作品載入中　${n} / ${all}`; });
  el.remove();
}
const world = buildWorld(scene);
const inst = buildInstallations(scene, world);

// 小零件（螺帽、吊線頭、光點…）放到第 1 層：主鏡頭看得到，地板反射不畫，省一半效能
camera.layers.enable(1);
scene.updateMatrixWorld(true);
{
  const sph = new THREE.Sphere();
  scene.traverse(o => {
    if (!(o.isMesh || o.isSprite || o.isPoints) || o.isInstancedMesh) return;
    if (o.isSprite || o.isPoints) { o.layers.set(1); return; }
    const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
    sph.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
    if (sph.radius < 0.35) o.layers.set(1);
  });
}

// ── 只畫看得到的東西（不然每一格要畫 900 多次，CPU 忙不過來，會卡頓）──
// 1. 房間：從玩家所在的房間出發，門洞在畫面裡，門後的房間才畫（最多穿 3 道門）。被牆擋住的房間畫了也看不到。
// 2. 距離：霧外面看不到的就不畫。
// 大廳轉換時牆會變透明，那時候全部都畫。
const ROOMS = world.rooms;
const roomIdx = (x, z) => {
  let best = -1, a0 = Infinity;
  ROOMS.forEach((r, i) => { if (x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) { const a = (r.x2 - r.x1) * (r.z2 - r.z1); if (a < a0) { a0 = a; best = i; } } });
  return best;
};
const portals = world.openings.map(o => {
  const cx = (o.x1 + o.x2) / 2, cz = (o.z1 + o.z2) / 2, k = 0.6;
  const [a, b] = o.axis === 'x' ? [roomIdx(cx, cz - k), roomIdx(cx, cz + k)] : [roomIdx(cx - k, cz), roomIdx(cx + k, cz)];
  return { a, b, cx, cz, box: new THREE.Box3(new THREE.Vector3(o.x1 - 0.05, 0, o.z1 - 0.05), new THREE.Vector3(o.x2 + 0.05, DOOR_H, o.z2 + 0.05)) };
}).filter(p => p.a >= 0 && p.b >= 0 && p.a !== p.b);

// 被裁掉的物件：用 userData.cull 記著，不直接改 visible（裝置自己也會開關 visible，兩邊不互相蓋掉）
function makeCullable(o) {
  const st = { own: o.visible, culled: false };
  o.userData.cull = st;
  Object.defineProperty(o, 'visible', { get() { return st.own && !st.culled; }, set(v) { st.own = v; }, configurable: true });
  return st;
}
// 物件在哪個房間：裝置會動（魚在魚缸裡游、書頁飛、第一格才擺到定位），所以跑過第一格才算，之後每秒輪流重算一次
const cullList = [];
const cullBox = new THREE.Box3(), cullSph = new THREE.Sphere();
function placeCullItem(it) {
  cullBox.setFromObject(it.o);
  if (cullBox.isEmpty()) { it.skip = true; return; }
  cullBox.getBoundingSphere(cullSph);
  // 會跑來跑去的（例如飛到眼前的照片）：之後只用距離裁，不用房間裁
  if (it.placed && it.c.distanceTo(cullSph.center) > 0.5) it.dynamic = true;
  it.placed = true;
  it.c.copy(cullSph.center); it.r = cullSph.radius;
  it.skip = cullSph.radius >= 12;   // 大塊合併的牆、地板、天花不裁
  const rooms = [];
  ROOMS.forEach((r, i) => { if (cullBox.max.x > r.x1 + 0.05 && cullBox.min.x < r.x2 - 0.05 && cullBox.max.z > r.z1 + 0.05 && cullBox.min.z < r.z2 - 0.05) rooms.push(i); });
  it.rooms = !it.dynamic && rooms.length && rooms.length <= 2 ? rooms : null;
}
function initCull() {
  for (const o of scene.children) {
    if (o.isLight || o.isCamera) continue;
    let hasLight = false; o.traverse(c => { if (c.isLight) hasLight = true; });
    if (hasLight) continue;   // 燈的數量一變，所有材質要重新編譯，所以有燈的不裁
    const it = { o, st: makeCullable(o), c: new THREE.Vector3(), r: 0, rooms: null, skip: false };
    placeCullItem(it);
    cullList.push(it);
  }
}
let cullReady = false, cullCursor = 0;
const frustum = new THREE.Frustum(), projView = new THREE.Matrix4();
function visibleRooms() {
  projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projView);
  const p = camera.position, vis = new Set();
  const r0 = roomIdx(p.x, p.z);
  if (r0 >= 0) vis.add(r0);
  // 站在門口（或牆厚度裡）：兩邊都算
  for (const q of portals) if (Math.hypot(q.cx - p.x, q.cz - p.z) < 1.5) { vis.add(q.a); vis.add(q.b); }
  let frontier = [...vis];
  for (let depth = 0; depth < 3 && frontier.length; depth++) {
    const next = [];
    for (const r of frontier) for (const q of portals) {
      const other = q.a === r ? q.b : q.b === r ? q.a : -1;
      if (other < 0 || vis.has(other) || !frustum.intersectsBox(q.box)) continue;
      vis.add(other); next.push(other);
    }
    frontier = next;
  }
  return vis.size ? vis : null;   // 不在任何房間裡（不會發生）就全部畫
}
function cull() {
  if (!cullReady) { initCull(); cullReady = true; }
  // 每格重算 1/30 的物件位置（約每秒全部輪一次）
  for (let k = Math.ceil(cullList.length / 30); k > 0 && cullList.length; k--) placeCullItem(cullList[cullCursor++ % cullList.length]);
  const far = scene.fog.far + 2, p = camera.position;
  const vis = inst.hall.t > 0 || window.__noRoomCull ? null : visibleRooms();   // __noRoomCull：除錯用，關掉房間裁切
  for (const it of cullList) {
    if (it.st.own && !it.lastOwn) placeCullItem(it);   // 裝置剛把它打開：馬上重算位置，免得慢一秒才出現
    it.lastOwn = it.st.own;
    if (it.skip) { it.st.culled = false; continue; }
    let out = it.c.distanceTo(p) - it.r > far;
    if (!out && vis && it.rooms) out = !it.rooms.some(i => vis.has(i));
    it.st.culled = out;
  }
}
// 開場先把所有材質編譯好（包括還沒出現的），免得第一次走進某個展區、大廳轉換時卡一下
{
  const hidden = [];
  scene.traverse(o => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  view.renderer.compile(scene, camera);
  hidden.forEach(o => { o.visible = false; });
}
const player = { ...world.spawn, bob: 0 };

const params = new URLSearchParams(location.search);
const sim = new BodySim(window);
const kinect = params.get('ws') ? new KinectSocket(params.get('ws')) : null;
const gest = new Gestures();
const ink = new Ink(camera, world.paintables);
const hud = new Hud(world);

function resize() { view.resize(innerWidth, innerHeight); }
addEventListener('resize', resize);
resize();

addEventListener('keydown', e => {
  if (e.repeat) return;
  if (e.code === 'KeyM') { gest.mode = gest.mode === 'step' ? 'zone' : 'step'; gest.calibrate(); }
  if (e.code === 'KeyC') gest.calibrate();
  if (e.code === 'KeyX') { ink.clear(); inst.hall.reset(); }
  if (e.code === 'KeyH') document.body.classList.toggle('clean');
  if (e.code === 'KeyR') Object.assign(player, world.spawn);
  if (e.code === 'KeyT') inst.hall.on = !inst.hall.on;   // 測試：直接觸發／取消大廳轉換
});

function blocked(x, z) {
  const r = CFG.playerRadius;
  for (const c of world.colliders) {
    if (c.disabled) continue;
    if (x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ) return true;
  }
  return false;
}

function roomAt(x, z) {
  // 問題房間在展區裡面，先找小的
  let best = null;
  for (const r of world.rooms) {
    if (x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) {
      const a = (r.x2 - r.x1) * (r.z2 - r.z1);
      if (!best || a < best.a) best = { name: r.name, a };
    }
  }
  return best?.name;
}

const handRay = new THREE.Raycaster(), handNdc = new THREE.Vector2();
handRay.far = 12;
handRay.layers.enableAll();   // 小東西（相框、書頁）在第 1 層，也要點得到
let prev = performance.now();
function loop(nowMs) {
  const rawDt = (nowMs - prev) / 1000;   // 真正經過的時間（量幀率用）
  const dt = Math.min(0.05, rawDt);       // 動畫用（卡一下不會瞬移）
  prev = nowMs;
  const t = nowMs / 1000;

  let body, source;
  if (kinect && kinect.connected) {
    body = kinect.body(t);
    source = `Kinect（${kinect.fps.toFixed(0)} fps，${kinect.count} 人）`;
  } else {
    body = sim.frame(t, dt);
    source = kinect ? `模擬（Kinect ${kinect.status}）` : '鍵盤滑鼠模擬';
  }

  const g = gest.update(body, dt, t);

  // 轉向
  player.yaw -= g.turn * Math.PI / 180 * dt;
  // 前進（撞牆時沿著牆滑）
  const d = g.speed * dt;
  const dx = -Math.sin(player.yaw) * d, dz = -Math.cos(player.yaw) * d;
  if (!blocked(player.x + dx, player.z)) player.x += dx;
  if (!blocked(player.x, player.z + dz)) player.z += dz;
  // 走路時鏡頭輕微上下
  player.bob += Math.abs(d) * 5.5;
  const bobAmp = 0.025 * Math.min(1, Math.abs(g.speed) / 1.2);
  camera.position.set(player.x, CFG.eyeHeight + Math.sin(player.bob) * bobAmp, player.z);
  camera.rotation.set(0, player.yaw, 0);
  camera.updateMatrixWorld();

  // 手指向的射線（裝置用：聚字、抓書頁、摸魚缸、指相框）
  let ray = null;
  if (g.hand) { handRay.setFromCamera(handNdc.set(g.hand.u * 2 - 1, -(g.hand.v * 2 - 1)), camera); ray = handRay; }
  const J = body?.joints;
  const bothUp = !!(J?.HandLeft && J?.HandRight && J?.Head && J.HandLeft.y > J.Head.y && J.HandRight.y > J.Head.y);
  const room = roomAt(player.x, player.z);
  // 裝置正在用手（例如抓著書頁）時，不要同時在牆上寫字
  const handHit = ink.update(inst.handBusy ? null : g.hand, dt);
  world.update(dt);
  inst.update(t, dt, { body, drawing: !!ink.cur, hand: g.hand, ray, bothUp, room, player, camera, ink, speed: g.speed });

  hud.update({ g, body, mode: gest.mode, source, steps: gest.stepCount, player, room: roomAt(player.x, player.z), handHit });
  prompt(roomAt(player.x, player.z));
  cull();
  view.render(t);
  view.adapt(rawDt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// 降到第 2 級時把地板的鏡面反射關掉（它等於整個場景多畫一次）
view.onTier(tier => {
  if (tier >= 2 && world.mirror) {
    world.mirror.visible = false;
    world.floorMat.transparent = false; world.floorMat.opacity = 1; world.floorMat.needsUpdate = true;
  }
});

// 畫面下方的提示字幕（展品上只放杜彭年的真跡，說明文字一律放在這裡）
const promptEl = document.getElementById('prompt');
let promptKey = '';
function prompt(room) {
  const H = inst.hall, res = H.result;
  let key = '', html = '', op = 1;
  const cap = inst.caption;
  if (res && H.revealText > 0) {
    const w = res.work || {}, src = (w.source || '').replace(/（.*?）/g, '');
    key = 'rev' + res.file + res.rect.join();
    html = `<small>你畫下的，最像他在這幅作品裡寫的這一筆</small><b>${res.reminder.line}</b>${res.reminder.insight}<small>${src ? '出自　' + src + '　・　' : ''}杜彭年　書</small>`;
    op = H.revealText;
  } else if (cap) {
    key = 'cap' + cap.key; html = cap.html; op = cap.op ?? 1;
  } else if (room && room.startsWith('展區 C') && !world.doors.every(d => d.open)) {
    key = 'door'; html = '<small>紅門後是「找回自己」</small>握拳在紅門上寫字，門就會打開';
  }
  if (key !== promptKey) { promptKey = key; promptEl.innerHTML = html; }
  promptEl.style.opacity = key ? op : 0;
}

// 除錯用
window.__game = { player, gest, world, ink, sim, kinect, camera, inst, view, scene };
