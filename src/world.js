// 照手繪平面圖蓋的建築：牆、門框、踢腳燈條、天花格樑、反光石材地板、碰撞。
// 各區裝置在 installations.js。單位：公尺。x 往右、-z 往前（平面圖的上方）。
import * as THREE from 'three';
import { Reflector } from '../lib/addons/objects/Reflector.js';
import { makeMaterials, worldUV, Batch } from './materials.js';
import { QUALITY } from './render.js';

export const WALL_H = 6;     // 牆高
export const DOOR_H = 3;     // 門洞高
export const T = 0.3;        // 牆厚

export const FONT = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';

export function textCanvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildWorld(scene) {
  const M = makeMaterials();
  const MW = { trim: M.trim.clone(), ledWarm: M.ledWarm.clone() };
  const colliders = [];
  const paintables = [];
  const doors = [];
  const rooms = [];
  const openings = [];   // 門洞（給 main.js 判斷從哪個房間看得到哪個房間）
  const wallGeos = [];
  const deco = new Batch();
  const box = new THREE.BoxGeometry(1, 1, 1);

  // 牆面（全部合成一個 mesh，世界座標 UV）
  function addWall(x1, x2, z1, z2, y1, y2) {
    const g = new THREE.BoxGeometry(x2 - x1, y2 - y1, z2 - z1);
    g.translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    wallGeos.push(worldUV(g, 3));
    if (y1 < 0.01) {
      colliders.push({ minX: x1, maxX: x2, minZ: z1, maxZ: z2 });
      // 踢腳板＋燈條、頂部線板
      const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2, w = x2 - x1 + 0.001, d = z2 - z1 + 0.001;
      const along = w > d;
      const sx = (k) => along ? w : w + k, sz = (k) => along ? d + k : d;
      deco.add(box, MW.trim, cx, 0.09, cz, 0, 0, 0, sx(0.06), 0.18, sz(0.06));
      deco.add(box, MW.ledWarm, cx, 0.2, cz, 0, 0, 0, sx(0.07), 0.018, sz(0.07));
      deco.add(box, MW.trim, cx, WALL_H - 0.12, cz, 0, 0, 0, sx(0.12), 0.24, sz(0.12));
    }
  }
  // 門框：兩側門柱＋門楣，內側一圈燈
  function portal(axis, fixed, a, b) {
    const t = T + 0.16, f = 0.16;
    if (axis === 'x') {
      deco.add(box, MW.trim, a - f / 2, DOOR_H / 2, fixed, 0, 0, 0, f, DOOR_H + f, t);
      deco.add(box, MW.trim, b + f / 2, DOOR_H / 2, fixed, 0, 0, 0, f, DOOR_H + f, t);
      deco.add(box, MW.trim, (a + b) / 2, DOOR_H + f / 2, fixed, 0, 0, 0, b - a + f * 2, f, t);
      deco.add(box, MW.ledWarm, (a + b) / 2, DOOR_H - 0.01, fixed, 0, 0, 0, b - a, 0.02, 0.05);
    } else {
      deco.add(box, MW.trim, fixed, DOOR_H / 2, a - f / 2, 0, 0, 0, t, DOOR_H + f, f);
      deco.add(box, MW.trim, fixed, DOOR_H / 2, b + f / 2, 0, 0, 0, t, DOOR_H + f, f);
      deco.add(box, MW.trim, fixed, DOOR_H + f / 2, (a + b) / 2, 0, 0, 0, t, f, b - a + f * 2);
      deco.add(box, MW.ledWarm, fixed, DOOR_H - 0.01, (a + b) / 2, 0, 0, 0, 0.05, 0.02, b - a);
    }
  }
  function run(axis, fixed, a, b, holes, fn) {
    const lo = Math.min(a, b) - T / 2, hi = Math.max(a, b) + T / 2;
    const ds = holes.map(d => [Math.min(...d), Math.max(...d)]).sort((p, q) => p[0] - q[0]);
    let cur = lo;
    for (const [d0, d1] of ds) {
      if (d0 > cur) fn(cur, d0, 0, WALL_H);
      fn(d0, d1, DOOR_H, WALL_H);
      portal(axis, fixed, d0, d1);
      openings.push(axis === 'x' ? { axis, x1: d0, x2: d1, z1: fixed - T / 2, z2: fixed + T / 2 }
                                 : { axis, x1: fixed - T / 2, x2: fixed + T / 2, z1: d0, z2: d1 });
      cur = d1;
    }
    if (hi > cur) fn(cur, hi, 0, WALL_H);
  }
  const wallX = (z, xa, xb, holes = []) => run('x', z, xa, xb, holes, (a, b, y1, y2) => addWall(a, b, z - T / 2, z + T / 2, y1, y2));
  const wallZ = (x, za, zb, holes = []) => run('z', x, za, zb, holes, (a, b, y1, y2) => addWall(x - T / 2, x + T / 2, a, b, y1, y2));
  const room = (name, x1, x2, z1, z2) => rooms.push({ name, x1, x2, z1, z2 });

  // 起始點
  wallX(3, -6, 6); wallZ(-6, -4, 3); wallZ(6, -4, 3); wallX(-4, -6, 6, [[-2, 2]]);
  room('起始點', -6, 6, -4, 3);
  // 回憶走廊
  wallZ(-2, -31.5, -4, [[-11.5, -9], [-23.5, -21.5]]);
  wallZ(2, -31.5, -4, [[-12, -9.5], [-23, -21]]);
  room('回憶走廊', -2, 2, -31.5, -4);
  // A 文學作品
  wallX(-5.5, -13, -2); wallX(-18.5, -13, -2); wallZ(-13, -18.5, -5.5);
  room('主題展區 A・文學作品', -13, -2, -18.5, -5.5);
  // B 紀念集
  wallX(-4.5, 2, 14); wallX(-19, 2, 14); wallZ(14, -19, -4.5);
  room('主題展區 B・紀念集', 2, 14, -19, -4.5);
  // D 書法 B 系列＋問題房間
  wallX(-20, -13, -2); wallX(-30, -13, -2); wallZ(-13, -30, -20);
  wallZ(-7.5, -30, -25); wallX(-25, -13, -7.5, [[-11.5, -9.5]]);
  room('展區 D・書法 B 系列', -13, -2, -30, -20);
  room('問題房間・寫給回不去的地方', -13, -7.5, -30, -25);
  // C 書法 A 系列＋問題房間「找回自己」
  wallX(-20, 2, 14); wallX(-30, 2, 14); wallZ(14, -30, -20); wallZ(9, -30, -20, [[-26, -24]]);
  room('展區 C・書法 A 系列', 2, 14, -30, -20);
  room('問題房間・找回自己', 9, 14, -30, -20);
  // 大廳
  wallX(-43, -13, 13); wallZ(-13, -43, -31.5); wallZ(13, -43, -31.5); wallX(-31.5, -13, 13, [[-2, 2]]);
  room('大廳', -13, 13, -43, -31.5);

  const walls = new THREE.Mesh(mergeAll(wallGeos), M.wall);
  walls.castShadow = walls.receiveShadow = true;
  scene.add(walls);
  paintables.push(walls);

  // 天花：深色板＋格樑（大廳中間留一個圓形天井）
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(30, 50), M.ceiling);
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0.5, WALL_H + 0.3, -20);
  scene.add(ceil);
  for (let x = -12; x <= 13; x += 2.4) deco.add(box, MW.trim, x, WALL_H + 0.1, -20, 0, 0, 0, 0.16, 0.4, 46);
  for (let z = -42; z <= 2; z += 2.4) deco.add(box, MW.trim, 0.5, WALL_H + 0.1, z, 0, 0, 0, 28, 0.4, 0.16);

  // 地板：鏡面反射＋上面一層半透明石材
  let mirror = null;
  if (QUALITY === 'high') {
    mirror = new Reflector(new THREE.PlaneGeometry(40, 60), {
      textureWidth: Math.round(innerWidth * 0.5), textureHeight: Math.round(innerHeight * 0.5), color: 0x8a8a8a, multisample: 0,
    });
    mirror.rotation.x = -Math.PI / 2; mirror.position.set(0.5, -0.002, -20);
    mirror.userData.noAO = true;
    scene.add(mirror);
  }
  const fg = new THREE.PlaneGeometry(40, 60);
  fg.attributes.uv.array.forEach((v, i, a) => { a[i] = v * (i % 2 ? 60 : 40) / 2.4; });
  const floor = new THREE.Mesh(fg, M.floor);
  if (!mirror) { M.floor.transparent = false; M.floor.opacity = 1; }
  floor.rotation.x = -Math.PI / 2; floor.position.set(0.5, 0, -20);
  floor.receiveShadow = true; floor.renderOrder = -1; floor.userData.ao = true;
  scene.add(floor);

  // 問題房間的門
  const doorMat = (label) => new THREE.MeshStandardMaterial({
    roughness: 0.45, metalness: 0.1, emissive: 0x220806, emissiveIntensity: 1, envMapIntensity: 0.6,
    map: textCanvas(256, 340, (g, w, h) => {
      g.fillStyle = '#7e2417'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#d6b25e'; g.lineWidth = 4; g.strokeRect(16, 16, w - 32, h - 32);
      g.lineWidth = 1.5; g.strokeRect(26, 26, w - 52, h - 52);
    }),
  });
  function door(axis, fixed, a, b, label) {
    const th = 0.12;
    const m = new THREE.Mesh(new THREE.BoxGeometry(axis === 'x' ? b - a : th, DOOR_H, axis === 'x' ? th : b - a), doorMat(label));
    m.position.set(axis === 'x' ? (a + b) / 2 : fixed, DOOR_H / 2, axis === 'x' ? fixed : (a + b) / 2);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    // 兩面的門把
    for (const side of [-1, 1]) {
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 12), M.brass);
      if (axis === 'x') knob.position.set((b - a) * 0.3, 0, side * 0.09);
      else knob.position.set(side * 0.09, 0, (b - a) * 0.3);
      m.add(knob);
    }
    const collider = axis === 'x'
      ? { minX: a, maxX: b, minZ: fixed - th / 2, maxZ: fixed + th / 2 }
      : { minX: fixed - th / 2, maxX: fixed + th / 2, minZ: a, maxZ: b };
    colliders.push(collider);
    paintables.push(m);
    const d = { mesh: m, collider, axis, width: b - a, start: m.position.clone(), ink: 0, need: 1.0, open: false, t: 0, label };
    m.userData.door = d;
    doors.push(d);
  }
  door('x', -25, -11.5, -9.5, '問題房間');
  door('z', 9, -26, -24, '找回自己');

  const decoMeshes = deco.build(scene);

  function update(dt) {
    for (const d of doors) {
      if (!d.open && d.ink >= d.need) { d.open = true; d.collider.disabled = true; }
      if (d.open && d.t < 1) {
        d.t = Math.min(1, d.t + dt * 0.6);
        const e = d.t * d.t * (3 - 2 * d.t);
        if (d.axis === 'x') d.mesh.position.x = d.start.x - e * d.width;
        else d.mesh.position.z = d.start.z + e * d.width;
      }
    }
  }

  // ── 大廳轉換：從大廳中心往外一圈掃過去，掃過的牆／天花／線板變成發光的透視線框 ──
  const SCAN = { r: { value: -1 }, c: { value: new THREE.Vector2(0, -37.5) } };
  const scanHead = 'uniform float uScanR;\nuniform vec2 uScanC;\nvarying vec3 vScanW;\n';
  const scanVert = sh => {
    sh.uniforms.uScanR = SCAN.r; sh.uniforms.uScanC = SCAN.c;
    sh.vertexShader = scanHead + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vScanW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  };
  // 實體：掃過就不見，掃描前緣亮一條光
  function scanSolid(mat) {
    mat.onBeforeCompile = sh => {
      scanVert(sh);
      sh.fragmentShader = scanHead + sh.fragmentShader
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  float sd = distance(vScanW.xz, uScanC) - uScanR;\n  if (uScanR > 0.0 && sd < 0.0) discard;')
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  if (uScanR > 0.0) gl_FragColor.rgb += vec3(0.85, 0.82, 1.0) * 0.9 * smoothstep(0.5, 0.0, sd);');
    };
    mat.customProgramCacheKey = () => 'scanSolid';
  }
  // 線框／幽靈面：只在掃過的地方出現，越靠近前緣越亮
  function scanGhost(mat, base, boost) {
    mat.onBeforeCompile = sh => {
      scanVert(sh);
      sh.fragmentShader = scanHead + sh.fragmentShader
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  float sd = distance(vScanW.xz, uScanC) - uScanR;\n  if (uScanR <= 0.0 || sd > 0.0) discard;')
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n  gl_FragColor.rgb *= ${base.toFixed(2)} + ${boost.toFixed(2)} * smoothstep(-2.5, 0.0, sd);`);
    };
    mat.customProgramCacheKey = () => 'scanGhost' + base;
  }
  [M.wall, M.ceiling, MW.trim, MW.ledWarm].forEach(scanSolid);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xd8d0ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
  scanGhost(lineMat, 0.45, 1.6);
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0xb8b0e8, transparent: true, opacity: 0.03, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  scanGhost(ghostMat, 1.0, 0.6);
  const scanGroup = new THREE.Group(); scanGroup.visible = false; scene.add(scanGroup);
  const addEdges = (geo, matrix) => {
    const e = new THREE.EdgesGeometry(geo, 25); if (matrix) e.applyMatrix4(matrix);
    const l = new THREE.LineSegments(e, lineMat); l.frustumCulled = false; scanGroup.add(l);
  };
  addEdges(walls.geometry);
  const ghost = new THREE.Mesh(walls.geometry, ghostMat); ghost.frustumCulled = false; scanGroup.add(ghost);
  for (const m of decoMeshes) if (m.material === MW.trim) addEdges(m.geometry, m.matrixWorld);
  for (const d of doors) { d.mesh.updateMatrixWorld(); addEdges(d.mesh.geometry, d.mesh.matrixWorld); }
  // 天花：每 2.4 公尺一條格線
  {
    const pts = [];
    for (let x = -12; x <= 13; x += 2.4) pts.push(x, WALL_H, 3, x, WALL_H, -43);
    for (let z = -42; z <= 2; z += 2.4) pts.push(-13.5, WALL_H, z, 14.5, WALL_H, z);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const l = new THREE.LineSegments(g, lineMat); l.frustumCulled = false; scanGroup.add(l);
  }
  for (const d of doors) scanSolid(d.mesh.material);
  function setFade(e) {
    SCAN.r.value = e <= 0.001 ? -1 : e * 50;
    scanGroup.visible = e > 0.001;
  }

  const block = (x, z, hw, hd = hw) => colliders.push({ minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd });

  return { M, colliders, paintables, doors, rooms, openings, floorMat: M.floor, setFade, update, block, mirror, decoMeshes, spawn: { x: 0, z: 1, yaw: 0 } };
}

function mergeAll(list) {
  const out = new THREE.BufferGeometry();
  const geos = list.map(g => g.index ? g.toNonIndexed() : g);
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  for (const k of ['position', 'normal', 'uv']) {
    const size = k === 'uv' ? 2 : 3, arr = new Float32Array(n * size);
    let o = 0; for (const g of geos) { arr.set(g.attributes[k].array, o); o += g.attributes[k].array.length; }
    out.setAttribute(k, new THREE.BufferAttribute(arr, size));
  }
  return out;
}
