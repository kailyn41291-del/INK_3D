// 各區裝置（立體版）。作品都是佔位，真作品到了換貼圖就好。
import * as THREE from 'three';
import { RoundedBoxGeometry } from '../lib/addons/geometries/RoundedBoxGeometry.js';
import { WALL_H, textCanvas } from './world.js';
import { Batch, porcelainTexture } from './materials.js';
import { QUALITY } from './render.js';
import { buildWallScrolls, lightScroll, photoFrames, wallScrolls } from './scrolls.js';
import { takeWork, loadWork, getWork, roomWorks, inkTexture, cropTexture, inkRect, inkColumns, columnRect } from './workimg.js';
import { divine, buildIndex } from './oracle.js';
import { WORKS } from './works-data.js';
import {
  workTexture, scrollTexture, photoTexture, glowTextTexture, glowTexture,
  inkTreeTexture, seasonTreeTextures, inkWashTexture, landscapeTexture, rng, SERIF,
} from './textures.js';

const ADD = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
const HIGH = QUALITY === 'high';

// ── 共用的小工具 ──
// 作品塞進 bw×bh 的框（只縮放不變形）；沒有真跡就用佔位圖
const fitWork = (w, bw, bh) => { if (!w) return [bw, bh]; let x = bw, y = bw / w.aspect; if (y > bh) { y = bh; x = bh * w.aspect; } return [x, y]; };
const lit = (map, strength = 1, extra = {}) => new THREE.MeshStandardMaterial({
  map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: strength, roughness: 0.85, envMapIntensity: 0.3, ...extra,
});
const basicGlow = (color, k = 1, extra = {}) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), ...extra });

// 彎曲的平面（紙、字片）
function bentPlane(w, h, bend, segX = 12, segY = 1) {
  const g = new THREE.PlaneGeometry(w, h, segX, segY);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / (w / 2); p.setZ(i, bend * (1 - u * u)); }
  g.computeVertexNormals();
  return g;
}

// 柔邊光束（體積光的假做法）
function beamMaterial(color, strength = 0.35) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, strength: { value: strength } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec2 vUv;
      void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 color; uniform float strength; varying vec3 vN; varying vec3 vV; varying vec2 vUv;
      void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.2); float a = f * pow(vUv.y, 0.8) * strength; gl_FragColor = vec4(color * a, 1.0); }`,
    ...ADD, side: THREE.DoubleSide,
  });
}

// 水底光紋
function causticMaterial(color = 0x6fc8ff) {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, color: { value: new THREE.Color(color) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float time; uniform vec3 color; varying vec2 vUv;
      float caustic(vec2 p){
        vec2 i = p; float c = 1.0; float inten = 0.005;
        for (int n = 0; n < 4; n++) {
          float t = time * (1.0 - (3.5 / float(n + 1)));
          i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
          c += 1.0 / length(vec2(p.x / (sin(i.x + t) / inten), p.y / (cos(i.y + t) / inten)));
        }
        c /= 4.0; c = 1.17 - pow(c, 1.4); return pow(abs(c), 8.0);
      }
      void main(){
        vec2 p = mod(vUv * 18.0, 6.28318) - 250.0;
        float v = caustic(p);
        float fade = smoothstep(0.5, 0.15, length(vUv - 0.5));
        gl_FragColor = vec4(color * v * fade * 0.9, 1.0);
      }`,
    ...ADD,
  });
}

export function buildInstallations(scene, world) {
  const M = world.M;
  const updaters = [];
  // 互動共用：畫面下方字幕（每格重設，誰說話誰設）、手是否正被裝置佔用
  const api = { caption: null, handBusy: false };
  const say = (key, html, op = 1) => { if (!api.caption || op > (api.caption.op ?? 1)) api.caption = { key, html, op }; };
  const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpCol = new THREE.Color();
  const on = fn => updaters.push(fn);
  const deco = new Batch();
  const wires = [];
  const wire = (a, b) => wires.push([a, b]);
  const wireMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.9, roughness: 0.3 });

  const glow = (x, y, z, size, color, op = 0.5, parent = scene) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, opacity: op, ...ADD }));
    s.position.set(x, y, z); s.scale.set(size, size, 1);
    parent.add(s);
    return s;
  };
  const floorGlow = (x, z, w, d, color, op = 0.5) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: glowTexture(), color, opacity: op, ...ADD }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.012, z);
    scene.add(m);
    return m;
  };
  const point = (x, y, z, color, intensity) => { const l = new THREE.PointLight(color, intensity, 0, 1.8); l.position.set(x, y, z); scene.add(l); return l; };
  const spot = (x, y, z, tx, ty, tz, color, intensity, angle = 0.5, shadow = false) => {
    const l = new THREE.SpotLight(color, intensity, 0, angle, 0.6, 1.5);
    l.position.set(x, y, z); l.target.position.set(tx, ty, tz);
    if (shadow && HIGH) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.0005; l.shadow.radius = 4; }
    scene.add(l, l.target);
    return l;
  };
  const shadowy = (o) => { o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; };
  const dust = (cx, cz, w, d, h, n, color = 0xffe6c0) => {
    const r = rng(n + Math.round(cx * 10)), p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { p[i * 3] = cx + (r() - 0.5) * w; p[i * 3 + 1] = r() * h; p[i * 3 + 2] = cz + (r() - 0.5) * d; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTexture(), color, size: 0.035, opacity: 0.6, ...ADD }));
    scene.add(pts);
    const base = p.slice();
    on(t => { for (let i = 0; i < n; i++) { p[i * 3] = base[i * 3] + Math.sin(t * 0.13 + i) * 0.15; p[i * 3 + 1] = (base[i * 3 + 1] + t * 0.04 * (1 + (i % 3))) % h; } g.attributes.position.needsUpdate = true; });
  };

  // 燈箱：有厚度的框＋內縮的發光面
  function lightbox(tex, w, h, depth = 0.12, frameMat = M.blackMetal, strength = 1, twoSided = false) {
    const g = new THREE.Group();
    const f = 0.045;
    const fr = (bw, bh, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, depth), frameMat); m.position.set(x, y, 0); g.add(m); };
    fr(w + f * 2, f, 0, h / 2 + f / 2); fr(w + f * 2, f, 0, -h / 2 - f / 2);
    fr(f, h, -w / 2 - f / 2, 0); fr(f, h, w / 2 + f / 2, 0);
    const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth * 0.6), frameMat); back.position.z = -depth * 0.2; g.add(back);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), lit(tex, strength));
    face.position.z = depth * 0.3; g.add(face);
    if (twoSided) { const bf = face.clone(); bf.position.z = -depth * 0.52; bf.rotation.y = Math.PI; g.add(bf); }
    return shadowy(g);
  }

  // ═════ 起始點 ═════
  {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.25, 0.05, 96), M.darkStone);
    disc.position.set(0, 0.025, 1); disc.receiveShadow = true; scene.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.012, 8, 128), basicGlow(0xffb060, 2.5));
    ring.rotation.x = Math.PI / 2; ring.position.set(0, 0.055, 1); scene.add(ring);
    deco.add(new THREE.TorusGeometry(1.22, 0.02, 8, 128), M.brass, 0, 0.05, 1, Math.PI / 2);
    // 走廊入口上方的展名牌
    const plate = new THREE.Mesh(new RoundedBoxGeometry(6.4, 1.05, 0.12, 3, 0.03), M.darkStone);
    plate.position.set(0, 4.45, -3.78); scene.add(plate);
    const tw = roomWorks('start').concat(roomWorks('A'), roomWorks('C')).sort((a, b) => b.aspect - a.aspect)[0];
    if (tw) {
      const tex = inkTexture(tw, { color: '#ffe2b0', glow: 10, glowColor: '#ffb860', max: 1400 });
      let w = 6, h = w / tex.userData.aspect; if (h > 0.85) { h = 0.85; w = h * tex.userData.aspect; }
      const title = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.3, 1.2, 1.05), ...ADD }));
      title.position.set(0, 4.45, -3.71); scene.add(title);
    }
    deco.add(new THREE.BoxGeometry(6.4, 0.015, 0.02), M.ledWarm, 0, 3.92, -3.72);
    spot(0, 5.8, 3, 0, 0, 1, 0xffd8a8, 40, 0.35);
    on(t => { ring.material.color.setRGB(1, 0.62, 0.3).multiplyScalar(1.8 + Math.sin(t * 2) * 0.8); });
  }

  // ═════ 回憶走廊：光束＋地上年份（牆上的生平牌、掛軸、相框在 scrolls.js） ═════
  {
    // 光束＋地上的字＋燈具
    const beamGeo = new THREE.CylinderGeometry(0.12, 1.1, 5.7, 48, 1, true);
    const bm = beamMaterial(0xffe2b0, 0.12);
    const floorTexts = [], glows = [];
    const YEARS = ['1923　林泉', '1949　渡海', '1950　杏壇', '1952　成家', '1968　教務主任', '1989　受洗', '2000　返鄉'];
    [-6, -10, -14, -18, -22, -26, -30].forEach((z, i) => {
      const b = new THREE.Mesh(beamGeo, bm); b.position.set(0, 2.85, z); b.userData.noAO = true; scene.add(b);
      deco.add(new THREE.CylinderGeometry(0.1, 0.14, 0.25, 24), M.blackMetal, 0, 5.75, z);
      deco.add(new THREE.CircleGeometry(0.1, 24), M.ledWarm, 0, 5.62, z, Math.PI / 2);
      const tx = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65),
        new THREE.MeshBasicMaterial({ map: glowTextTexture(YEARS[i], { size: 120, color: '#fff1d6' }), opacity: 0.8, ...ADD }));
      tx.rotation.x = -Math.PI / 2; tx.position.set(0, 0.015, z);
      scene.add(tx); floorTexts.push(tx);
      glows.push(floorGlow(0, z, 2.6, 2.6, 0xffd9a0, 0.15));
    });
    // ── 互動：走到哪一年，那一段就亮起來，字幕講那一年的故事 ──
    const STORY = [
      '民國十二年，生於山東泗水林泉村。在父親倡辦的私塾裡讀四書、學古文。',
      '時局動盪，隨流亡學生一路逃難，幾度險些命喪炮火，民國三十八年渡海來台。',
      '經同鄉好友介紹進入泰北高中任教，這一教，就是五十年。',
      '與從青島來台的王若雯女士在幾千里外重逢，結為連理。',
      '接掌泰北高中教務主任。一生奉為圭臬的兩件事：「誠以待人」、「公以處事」。',
      '受洗歸主。一生勤習書法，卻總覺得自己寫得不夠好。',
      '帶著祖孫三代十六人回到林泉，為父母立碑修墓，完成一生最大的心願。',
    ];
    const ZS = [-6, -10, -14, -18, -22, -26, -30];
    const glowK = ZS.map(() => 0);
    const follow = new THREE.PointLight(0xffd8a0, 0, 7, 1.6); follow.position.set(0, 3.2, -6); scene.add(follow);
    on((t, dt, ctx) => {
      const p = ctx.player, inC = Math.abs(p.x) < 2.2 && p.z < -4 && p.z > -31.5;
      let act = -1;
      if (inC) ZS.forEach((z, i) => { if (Math.abs(p.z - z) < 2 && (act < 0 || Math.abs(p.z - z) < Math.abs(p.z - ZS[act]))) act = i; });
      ZS.forEach((z, i) => {
        glowK[i] += ((i === act ? 1 : 0) - glowK[i]) * Math.min(1, dt * 2.5);
        floorTexts[i].material.opacity = (inC ? 0.3 : 0.6) + 0.7 * glowK[i] + Math.sin(t * 1.2 + i) * 0.08;
        glows[i].material.opacity = 0.15 + 0.45 * glowK[i];
      });
      if (act >= 0) {
        follow.position.z += (ZS[act] - follow.position.z) * Math.min(1, dt * 3);
        say('year' + act, `<small>${YEARS[act].replace('　', '　・　')}</small>${STORY[act]}`, glowK[act]);
      }
      follow.intensity += ((act >= 0 ? 6 : 0) - follow.intensity) * Math.min(1, dt * 2);
    });

    // ── 互動：手指著相框停一下，照片浮到眼前放大 ──
    const holo = new THREE.Group(); holo.visible = false; scene.add(holo);
    const holoPhoto = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false }));
    const holoBack = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x0d0b09, transparent: true, depthTest: false }));
    holoBack.position.z = -0.002; holoBack.renderOrder = 998; holoPhoto.renderOrder = 999;
    holo.add(holoBack, holoPhoto);
    let hover = null, hoverT = 0, cur = null, k = 0, hold = 0;
    const fromPos = new THREE.Vector3(), fromQ = new THREE.Quaternion();
    on((t, dt, ctx) => {
      const inC = Math.abs(ctx.player.x) < 2.2 && ctx.player.z < -3.5 && ctx.player.z > -31.5;
      let hit = null;
      if (inC && ctx.ray) {
        const h = ctx.ray.intersectObjects(photoFrames.map(f => f.mesh), false)[0];
        if (h && h.distance < 4.5) hit = photoFrames.find(f => f.mesh === h.object);
      }
      if (hit && hit === hover) hoverT += dt; else { hover = hit; hoverT = 0; }
      if (hover && hoverT > 0.45 && cur !== hover) {
        cur = hover; k = 0;
        holoPhoto.material.map = cur.mesh.material.map; holoPhoto.material.needsUpdate = true;
        cur.mesh.getWorldPosition(fromPos); cur.mesh.getWorldQuaternion(fromQ);
      }
      if (cur) {
        hold = hover === cur ? 2.5 : hold - dt;
        const want = hold > 0 ? 1 : 0;
        k += (want - k) * Math.min(1, dt * 4);
        if (want === 0 && k < 0.02) { cur = null; holo.visible = false; return; }
        api.handBusy = true;
        const e = smooth(k), cam = ctx.camera;
        tmpV.set(0, 0, -1.15).applyQuaternion(cam.quaternion).add(cam.position);
        holo.position.lerpVectors(fromPos, tmpV, e);
        holo.quaternion.slerpQuaternions(fromQ, cam.quaternion, e);
        const s = 1 + e * (0.62 / cur.h - 1), w = cur.w * s, h = cur.h * s;
        holoPhoto.scale.set(w, h, 1); holoBack.scale.set(w + 0.05, h + 0.05, 1);
        holoPhoto.material.opacity = holoBack.material.opacity = Math.min(1, k * 3);
        holo.visible = true;
      }
    });
    dust(0, -18, 3.4, 27, 5.5, 260);

    point(0, 5, -12, 0xffc890, 4);
    point(0, 5, -26, 0xffc890, 4);
  }

  // ═════ A 文學作品：漂浮的彎曲壓克力字片 ＋ 垂掛的金色光字 ═════
  {
    const acrylic = new THREE.MeshPhysicalMaterial({ color: 0xd8e6ff, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.16, envMapIntensity: 2.2, side: THREE.DoubleSide, depthWrite: false });
    const slab = (() => { const g = new THREE.BoxGeometry(0.62, 0.92, 0.012, 12, 1, 1); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / 0.31; p.setZ(i, p.getZ(i) + 0.07 * (1 - u * u)); } g.computeVertexNormals(); return g; })();
    const textGeo = bentPlane(0.58, 0.88, 0.07);
    textGeo.translate(0, 0, 0.008);
    const r = rng(11);
    const sheets = [];
    const AW = roomWorks('A');
    for (let i = 0; i < 36; i++) {
      const x = -12 + r() * 8.6, z = -17.6 + r() * 11.2;
      let y = 1.35 + r() * 2.9;
      if (x > -5 && z > -12.5 && z < -8) y = Math.max(y, 2.9);
      const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = r() * Math.PI * 2;
      g.add(new THREE.Mesh(slab, acrylic));
      const aw = AW[i % AW.length];
      const txt = new THREE.Mesh(textGeo, new THREE.MeshBasicMaterial({ map: inkTexture(aw, { rect: inkRect(aw, 0.66, 0.35 + r() * 0.35, r), max: 384 }), color: new THREE.Color(1.25, 1.25, 1.3), side: THREE.DoubleSide, ...ADD }));
      g.add(txt);
      scene.add(g);
      sheets.push({ g, txt, map0: txt.material.map, ry: g.rotation.y, y, ph: r() * 6, d: r() * 0.4, home: new THREE.Vector3(), homeQ: new THREE.Quaternion() });
      wire(new THREE.Vector3(x, y + 0.46, z), new THREE.Vector3(x, WALL_H, z));
    }
    // ── 互動：在空中揮手，散落的字片飛過來拼成一整幅作品，牆上那幅同時亮起來 ──
    const big = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.25, 1.15), ...ADD, opacity: 0 }));
    big.visible = false; scene.add(big);
    let gather = 0, state = 'idle', doneT = 0, round = 0, plan = null, lastHand = null;
    const F = new THREE.Vector3(), FQ = new THREE.Quaternion(), right = new THREE.Vector3(), up = new THREE.Vector3();
    function makePlan() {
      const cands = wallScrolls.filter(w => w.room === 'A');
      const file = cands.length ? cands[round++ % cands.length].file : AW[round++ % AW.length].file;
      const w = getWork(file), a = w.aspect, ta = 0.66;
      // 每一片的比例跟字片一樣（不拉伸作品）：寬 1/cols，高依比例算，排不滿的上下留白
      let cols = 9, rows = 99;
      for (; cols > 1; cols--) { rows = Math.ceil(ta * cols / a); if (cols * rows <= 36) break; }
      rows = Math.ceil(ta * cols / a);
      const fh = a / (ta * cols), y0 = (1 - rows * fh) / 2;
      const tiles = [];
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++)
        tiles.push(inkTexture(w, { rect: [i / cols, y0 + j * fh, 1 / cols, fh], max: 256 }));
      const s = Math.min(2.8 / (cols * 0.6), 2.3 / (rows * 0.9));
      return { file, w, cols, rows, tiles, s, full: inkTexture(w, { max: 1024 }) };
    }
    on((t, dt, ctx) => {
      const p = ctx.player, inA = p.x < -2 && p.x > -13 && p.z < -5.5 && p.z > -18.5;
      // 揮手的速度
      let wave = 0;
      if (ctx.hand && lastHand) wave = (Math.abs(ctx.hand.u - lastHand.u) + Math.abs(ctx.hand.v - lastHand.v)) / Math.max(dt, 1e-3);
      lastHand = ctx.hand ? { u: ctx.hand.u, v: ctx.hand.v } : null;
      if (state === 'idle' && inA && wave > 0.5) {
        if (!plan) plan = makePlan();
        state = 'gather';
        const cam = ctx.camera;
        F.set(0, 0, -3.3).applyQuaternion(cam.quaternion).add(cam.position); F.y = 2.5;
        tmpV.copy(cam.position); tmpV.y = 2.5;
        const m = new THREE.Matrix4().lookAt(tmpV, F, new THREE.Vector3(0, 1, 0)); FQ.setFromRotationMatrix(m);
        right.set(1, 0, 0).applyQuaternion(FQ); up.set(0, 1, 0);
        sheets.forEach((s, i) => { if (i < plan.tiles.length) s.txt.material.map = plan.tiles[i]; });
      }
      if (state === 'gather') {
        if (!inA) state = 'release';
        else if (wave > 0.5) gather = Math.min(1, gather + dt * 0.45);
        else gather = Math.max(0, gather - dt * 0.08);
        if (gather <= 0) state = 'release';
        if (gather >= 1) { state = 'done'; doneT = 0; }
        if (gather < 0.95) say('a-hint', '<small>文學作品</small>繼續揮手，把散落的字聚起來', 0.9);
      }
      if (state === 'done') {
        doneT += dt;
        const k = smooth(doneT / 1.5) * (1 - smooth((doneT - 9) / 1.5));
        big.visible = k > 0.001; big.material.opacity = k * 0.95; big.material.map = plan.full;
        big.position.copy(F); big.quaternion.copy(FQ);
        const bw = plan.cols * 0.6 * plan.s, bh = bw / plan.w.aspect;
        big.scale.set(bw, bh, 1);
        lightScroll(plan.file, k);
        const info = WORKS[plan.file] || {};
        say('a-done', `<b>${info.text ? info.text.slice(0, 28) + (info.text.length > 28 ? '…' : '') : ''}</b>${info.meaning || ''}<small>${(info.source || '').replace(/（.*?）/g, '')}　・　杜彭年　書</small>`, k);
        if (doneT > 10.5) { state = 'release'; lightScroll(plan.file, 0); }
      }
      if (state === 'release') {
        gather = Math.max(0, gather - dt * 0.35);
        if (gather <= 0) { state = 'idle'; sheets.forEach(s => { s.txt.material.map = s.map0; }); plan = makePlan(); }
      }
      if (!inA && state === 'idle' && t % 5 < dt) { /* 平常不做事 */ }
      if (inA && state === 'idle') say('a-hint', '<small>文學作品</small>在空中揮手，把散落的字聚起來', 0.6);

      sheets.forEach((s, i) => {
        // 平常的漂浮
        const hy = s.y + Math.sin(t * 0.5 + s.ph) * 0.05, hr = s.ry + Math.sin(t * 0.25 + s.ph) * 0.3;
        const e = plan && i < plan.tiles.length ? smooth((gather - s.d) / 0.6) : 0;
        if (e <= 0) { s.g.position.y = hy; s.g.rotation.y = hr; s.g.scale.setScalar(1); s.home.copy(s.g.position); s.homeQ.copy(s.g.quaternion); return; }
        const ci = i % plan.cols, ri = Math.floor(i / plan.cols);
        const cw = 0.6 * plan.s, ch = 0.9 * plan.s;
        tmpV.copy(F).addScaledVector(right, (ci - (plan.cols - 1) / 2) * cw).addScaledVector(up, ((plan.rows - 1) / 2 - ri) * ch);
        tmpV2.copy(s.home); tmpV2.y = hy;
        s.g.position.lerpVectors(tmpV2, tmpV, e);
        tmpQ.setFromEuler(new THREE.Euler(0, hr, 0));
        s.g.quaternion.slerpQuaternions(tmpQ, FQ, e);
        s.g.scale.setScalar(1 + (plan.s - 1) * e);
      });
    });

    const beads = [];
    for (let i = 0; i < 8; i++) {
      const aw = AW[(i * 3 + 1) % AW.length], cols = inkColumns(aw);
      const n = 4 + (i % 4);
      const rect = cols.length >= 2 ? columnRect(aw, cols[(i * 2) % cols.length], n, (i % 3) * 0.2) : inkRect(aw, 0.22, 0.5, r);
      const tex = inkTexture(aw, { rect, color: '#ffe0a8', glow: 8, glowColor: '#ffb050', max: 512 });
      const z = -16.8 + i * 1.4, h = Math.min(3.4, 0.42 / tex.userData.aspect);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(h * tex.userData.aspect, h), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.6, 1.4, 1.1), side: THREE.DoubleSide, ...ADD }));
      m.position.set(-12.4, 5.7 - h / 2, z); m.rotation.y = Math.PI / 2;
      scene.add(m);
      wire(new THREE.Vector3(-12.45, 5.7 - h - 0.6, z), new THREE.Vector3(-12.45, WALL_H, z));
      for (let k = 0; k < 26; k++) beads.push([-12.47, 5.7 - (k / 25) * (h + 0.6), z + Math.sin(k * 1.7) * 0.03]);
      for (let k = 0; k < 14; k++) beads.push([-12.3 + r() * 0.1, 5.7 - r() * (h + 1), z + (r() - 0.5) * 0.8]);
    }
    const bead = new THREE.InstancedMesh(new THREE.SphereGeometry(0.018, 8, 6), basicGlow(0xffc970, 3), beads.length);
    const o = new THREE.Object3D();
    beads.forEach((b, i) => { o.position.set(...b); o.updateMatrix(); bead.setMatrixAt(i, o.matrix); });
    scene.add(bead);
    // 中央的閱讀石台
    const bench = new THREE.Mesh(new RoundedBoxGeometry(2.4, 0.45, 0.7, 4, 0.06), M.darkStone);
    bench.position.set(-7.5, 0.225, -12); scene.add(shadowy(bench)); world.block(-7.5, -12, 1.25, 0.4);
    floorGlow(-7.5, -12, 11, 13, 0x6f8fd8, 0.14);
    dust(-7.5, -12, 10, 12, 5.5, 220, 0xcfe0ff);
    point(-7.5, 5, -12, 0x9fb8ff, 6);
    spot(-7.5, 5.8, -9, -7.5, 1.5, -12.5, 0xcfe0ff, 30, 0.7);
  }

  // ═════ B 紀念集：發光地磚＋石台上打開的書，書頁一路飛上去 ═════
  {
    const cx = 8.5, cz = -11.8;
    const n = 9, sp = 0.7;
    const tileGeo = new RoundedBoxGeometry(0.64, 0.04, 0.64, 2, 0.012);
    const tiles = new THREE.InstancedMesh(tileGeo, new THREE.MeshStandardMaterial({ color: 0x9aa6ba, emissive: 0x6f84a8, emissiveIntensity: 0.18, roughness: 0.3, envMapIntensity: 0.6 }), n * n);
    const o = new THREE.Object3D(), col = new THREE.Color(), r = rng(21);
    let k = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      o.position.set(cx + (i - (n - 1) / 2) * sp, 0.02, cz + (j - (n - 1) / 2) * sp); o.updateMatrix();
      tiles.setMatrixAt(k, o.matrix); tiles.setColorAt(k, col.setHSL(0.6, 0.25, 0.55 + r() * 0.4)); k++;
    }
    tiles.receiveShadow = true;
    scene.add(tiles);
    deco.add(new THREE.BoxGeometry(n * sp + 0.2, 0.03, n * sp + 0.2), M.blackMetal, cx, 0.012, cz);

    // 石台＋書
    const ped = new THREE.Mesh(new RoundedBoxGeometry(1.3, 1.0, 1.0, 4, 0.05), M.darkStone);
    ped.position.set(cx, 0.5, cz); scene.add(shadowy(ped));
    world.block(cx, cz, 0.7, 0.55);
    const book = new THREE.Group(); book.position.set(cx, 1.0, cz); scene.add(book);
    const cloth = new THREE.MeshStandardMaterial({ color: 0x5a1712, roughness: 0.75 });
    const BW = roomWorks('B');
    const whitePage = (w, rect, op = 0.86) => new THREE.MeshStandardMaterial({ map: inkTexture(w, { rect, color: '#15110d', bg: '#f6f4ef', max: 512 }), roughness: 0.8, emissive: 0xffffff, emissiveIntensity: 0.22, transparent: true, opacity: op, side: THREE.DoubleSide, envMapIntensity: 0.3, depthWrite: false });
    for (const s of [-1, 1]) {
      const cover = new THREE.Mesh(new RoundedBoxGeometry(0.66, 0.025, 0.9, 2, 0.008), cloth);
      cover.position.set(s * 0.33, 0.02, 0); cover.rotation.z = -s * 0.08; book.add(cover);
      const block = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.05, 0.84), M.paper);
      block.position.set(s * 0.31, 0.06, 0); block.rotation.z = -s * 0.08; book.add(block);
      const page = new THREE.PlaneGeometry(0.6, 0.84, 16, 1);
      const p = page.attributes.position;
      for (let i = 0; i < p.count; i++) { const u = (p.getX(i) + 0.3) / 0.6; p.setZ(i, 0.07 * Math.pow(Math.max(0, 1 - u), 2.2)); }
      page.computeVertexNormals();
      const bw = BW[s > 0 ? 0 : 1];
      const pm = new THREE.Mesh(page, whitePage(bw, inkRect(bw, 0.71, 0.9, r), 1));
      pm.rotation.set(-Math.PI / 2, 0, s > 0 ? 0 : Math.PI);
      pm.position.set(s * 0.31, 0.09, 0);
      book.add(pm);
    }
    shadowy(book);
    spot(cx, 5.8, cz + 0.5, cx, 1, cz, 0xfff0d8, 28, 0.5, true);

    const spiral = new THREE.Group(); spiral.position.set(cx, 0, cz); scene.add(spiral);
    const pageGeo = bentPlane(0.42, 0.58, 0.035, 8, 1);
    const pages = [];
    for (let i = 0; i < 46; i++) {
      const t = i / 45, a = i * 0.62, rad = 0.5 + t * 3.3;
      const bw = BW[i % BW.length];
      const m = new THREE.Mesh(pageGeo, whitePage(bw, inkRect(bw, 0.72, 0.3 + r() * 0.45, r), 0.62 + r() * 0.25));
      m.position.set(Math.cos(a) * rad, 1.4 + t * 4.2, Math.sin(a) * rad);
      m.rotation.set((r() - 0.5) * 0.6, -a + Math.PI / 2 + (r() - 0.5) * 0.5, (r() - 0.5) * 0.4);
      m.castShadow = true;
      spiral.add(m);
      m.userData.work = bw; m.userData.op0 = m.material.opacity;
      pages.push({ m, rx: m.rotation.x, ph: r() * 6 });
    }
    on((t, dt) => { spiral.rotation.y += dt * 0.06; pages.forEach(p => { if (p.m.parent === spiral) p.m.rotation.x = p.rx + Math.sin(t * 0.9 + p.ph) * 0.15; }); });

    // ── 互動：握拳抓住一張飛舞的書頁，它飛到眼前展開成整幅作品，字幕是家人懷念他的話 ──
    const MEM = [
      ['你先走一步，我很快就會去找你喔！', '妻　王若雯'],
      ['彷彿又看到您佝僂著背脊迎出來說：「回來了啊！」', '長女　筱葳'],
      ['因為我長大了，您就老了。您老了，都是為了我們！', '三子　明達'],
      ['爸，你也好好的走，膝蓋不好，慢慢的走。', '么兒　明毅'],
      ['原來「爸爸」是可以不打人、不罵人、還會愛人、讚美人的。', '大媳婦　楊雀'],
      ['好希望您能再拍拍我的肩膀，哪怕只是一下下。', '孫　凱翔'],
      ['少了爺爺開朗微笑的過年，該是怎樣的過年？', '孫　凱捷'],
      ['我有的是時間，爺爺不一樣，他需要「現在」、「此時此刻」。', '孫女　凱蓉'],
      ['我還想要爺爺做便當給我吃，教我〈赤壁賦〉，提醒我要多穿一點。', '孫女　凱薇'],
      ['能在距離家鄉數千里以外的地方與至親的好友相見，是多麼令人興奮的事。', '同鄉摯友　王恕堂'],
      ['一生奉為圭臬者有二，一是「誠以待人」，一是「公以處事」。', '泰北高中'],
      ['母雞孵出來的老鷹，終究還是會飛上天空悠遊翱翔。', '學生　吳火圍'],
    ];
    const fullTex = new Map();
    const pageFull = w => { if (!fullTex.has(w.file)) fullTex.set(w.file, inkTexture(w, { color: '#15110d', bg: '#f6f4ef', max: 900 })); return fullTex.get(w.file); };
    const open = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthTest: false, side: THREE.DoubleSide }));
    open.renderOrder = 999; open.visible = false; scene.add(open);
    let held = null, hk = 0, holdT = 0, wasClosed = false, mem = 0;
    const back = { pos: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
    const startPos = new THREE.Vector3(), startQ = new THREE.Quaternion();
    on((t, dt, ctx) => {
      const p = ctx.player, inB = p.x > 2 && p.x < 14 && p.z < -4.5 && p.z > -19;
      const closed = !!ctx.hand?.closed, press = closed && !wasClosed;
      wasClosed = closed;
      if (inB && !held && ctx.ray) {
        const meshes = pages.map(q => q.m);
        let h = ctx.ray.intersectObjects(meshes, false)[0]?.object;
        if (!h) {   // 沒正好點到：抓離射線最近的一張（Kinect 手不會那麼準）
          let best = 0.55;
          for (const m of meshes) { m.getWorldPosition(tmpV); const d = ctx.ray.ray.distanceToPoint(tmpV); if (d < best && tmpV.distanceTo(ctx.camera.position) < 7) { best = d; h = m; } }
        }
        if (h) api.handBusy = true;
        if (h && press) {
          held = h; hk = 0; holdT = 0;
          back.pos.copy(h.position); back.q.copy(h.quaternion); back.s.copy(h.scale);
          h.getWorldPosition(startPos); h.getWorldQuaternion(startQ);
          scene.attach(h);
          const tx = pageFull(h.userData.work);
          open.material.map = tx; open.material.needsUpdate = true;
          open.userData.aspect = tx.image.width / tx.image.height;
          mem = (mem + 1) % MEM.length;
        }
        if (!h) say('b-hint', '<small>紀念集</small>伸手指向飛舞的書頁，握拳把它接住', 0.6);
      }
      if (held) {
        api.handBusy = true;
        holdT += dt;
        const want = holdT < 8 && inB ? 1 : 0;
        hk += (want - hk) * Math.min(1, dt * 3);
        const e = smooth(hk), cam = ctx.camera;
        tmpV.set(0, -0.05, -1.25).applyQuaternion(cam.quaternion).add(cam.position);
        held.position.lerpVectors(startPos, tmpV, e);
        held.quaternion.slerpQuaternions(startQ, cam.quaternion, e);
        held.material.opacity = held.userData.op0 * (1 - e * 0.95);
        open.visible = e > 0.01;
        open.position.copy(tmpV); open.quaternion.copy(cam.quaternion);
        const a = open.userData.aspect || 0.7;
        let oh = 0.72, ow = oh * a; if (ow > 1.1) { ow = 1.1; oh = ow / a; }
        open.scale.set(ow * (0.3 + 0.7 * e), oh * (0.3 + 0.7 * e), 1);
        open.material.opacity = smooth((hk - 0.4) / 0.6);
        const [q, who] = MEM[mem];
        say('b-mem' + mem, `<b>「${q}」</b><small>— ${who}</small>`, Math.max(0.01, open.material.opacity));
        if (want === 0 && hk < 0.02) {
          spiral.attach(held);
          held.position.copy(back.pos); held.quaternion.copy(back.q); held.scale.copy(back.s);
          held.material.opacity = held.userData.op0; held = null; open.visible = false;
        }
      }
    });

    [[5.6, -9], [5.6, -14.6], [11.4, -9], [11.4, -14.6], [cx, -16.6], [cx, -7.4]].forEach(([x, z], i) => {
      const bw = BW[(i + 2) % BW.length];
      const b = lightbox(inkTexture(bw, { rect: inkRect(bw, 0.717, 1), color: '#15110d', bg: '#f6f4ef', max: 640 }), 0.66, 0.92, 0.14, M.brass, 0.85, true);
      b.position.set(x, 0.62, z); b.lookAt(cx, 0.62, cz);
      scene.add(b);
      deco.add(new THREE.BoxGeometry(0.5, 0.16, 0.22), M.blackMetal, x, 0.08, z, 0, Math.atan2(cx - x, cz - z));
      world.block(x, z, 0.4);
    });
    glow(cx, 0.4, cz, 8, 0xcfe0ff, 0.04);
    dust(cx, cz, 8, 8, 5.5, 200, 0xe8f0ff);
    point(cx, 5, cz, 0xdfe8ff, 4);
  }

  // ═════ C 書法 A 系列：吊掛的多層玻璃＋宣紙燈籠、朱紅紗＋地上圓形水墨 ═════
  {
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xcfe4ff, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.05, envMapIntensity: 1.2, depthWrite: false });
    const glassStack = (x, z, id) => {
      const g = new THREE.Group(); g.position.set(x, 2.45, z); g.rotation.y = -Math.PI / 2;
      const cw = roomWorks('C')[id === 'C-1' ? 0 : 3];
      const tex = inkTexture(cw, { rect: inkRect(cw, 1, 1), max: 640 });
      const pane = new THREE.BoxGeometry(1.7, 1.7, 0.01), txt = new THREE.PlaneGeometry(1.6, 1.6);
      for (let i = 0; i < 12; i++) {
        const m = new THREE.Mesh(pane, glassMat); m.position.z = -i * 0.075; g.add(m);
        const k = 0.32 * Math.pow(1 - i / 13, 1.5);
        const tm = new THREE.Mesh(txt, new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0.8, 0.9, 1.2).multiplyScalar(k), side: THREE.DoubleSide, ...ADD }));
        tm.position.z = -i * 0.075 + 0.006; g.add(tm);
      }
      // 上方吊架
      const rail = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 0.95), M.blackMetal);
      rail.position.set(0, 0.92, -0.41); g.add(rail);
      const led = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.01, 0.9), M.ledCool); led.position.set(0, 0.89, -0.41); g.add(led);
      scene.add(g);
      g.updateMatrixWorld();
      for (const s of [-0.8, 0.8]) { const a = new THREE.Vector3(s, 0.95, -0.41).applyMatrix4(g.matrixWorld); wire(a, a.clone().setY(WALL_H)); }
      glow(x + 0.45, 2.45, z, 3.2, 0x6fa8ff, 0.05);
      floorGlow(x + 0.4, z, 2.4, 2.4, 0x6fa8ff, 0.3);
      world.block(x + 0.4, z, 0.45, 0.85);
      return g;
    };
    const s1 = glassStack(7.5, -27.6, 'C-1'), s2 = glassStack(7.5, -22.4, 'C-2');
    on(t => { s1.position.y = 2.45 + Math.sin(t * 0.5) * 0.03; s2.position.y = 2.45 + Math.sin(t * 0.5 + 2) * 0.03; });

    // 宣紙燈籠＋朱紅紗（會飄的布）
    const silks = [], lanternPapers = [];
    const lantern = (x, z, seed) => {
      deco.add(new THREE.CylinderGeometry(0.75, 0.82, 0.16, 48), M.darkStone, x, 0.08, z);
      deco.add(new THREE.TorusGeometry(0.78, 0.012, 6, 64), M.ledWarm, x, 0.165, z, Math.PI / 2);
      const seasons = seasonTreeTextures(seed);
      const paper = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 3.0, 48, 1, true), lit(inkTreeTexture(seed), 0.45, { side: THREE.DoubleSide }));
      paper.userData.seasons = seasons; lanternPapers.push(paper);
      paper.position.set(x, 1.75, z); scene.add(paper);
      for (const y of [0.25, 1.75, 3.25]) deco.add(new THREE.TorusGeometry(0.565, 0.02, 8, 64), M.wood, x, y, z, Math.PI / 2);
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; deco.add(new THREE.BoxGeometry(0.025, 3.0, 0.025), M.wood, x + Math.cos(a) * 0.565, 1.75, z + Math.sin(a) * 0.565); }
      deco.add(new THREE.CylinderGeometry(0.3, 0.6, 0.18, 48), M.wood, x, 3.34, z);
      glow(x, 1.75, z, 3, 0xffc98a, 0.07);
      const silk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 5.4, 64, 30, true), M.red);
      silk.position.set(x + (x < 5 ? 0.95 : -0.95), 2.7, z); silk.castShadow = true;
      silk.userData.base = silk.geometry.attributes.position.array.slice();
      silk.userData.seed = seed;
      scene.add(silk); silks.push(silk);
      world.block(x, z, 0.8);
    };
    lantern(3.4, -28.9, 1); lantern(5.7, -29.1, 2); lantern(3.6, -20.85, 3); lantern(5.7, -20.85, 4);
    on(t => silks.forEach(s => {
      const p = s.geometry.attributes.position, b = s.userData.base, sd = s.userData.seed;
      for (let i = 0; i < p.count; i++) {
        const x = b[i * 3], y = b[i * 3 + 1], z = b[i * 3 + 2];
        const a = Math.atan2(z, x), fold = 1 + 0.16 * Math.sin(a * 9 + sd + y * 0.6 + t * 0.4) + 0.06 * Math.sin(a * 23 - y * 1.3 + t * 0.7);
        const sway = Math.sin(y * 0.7 + t * 0.6 + sd) * 0.04 * (2.7 - y) / 2.7;
        p.setXYZ(i, x * fold + sway, y, z * fold);
      }
      p.needsUpdate = true; s.geometry.computeVertexNormals();
    }));

    // 地上的圓形水墨毯
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.7, 96), new THREE.MeshStandardMaterial({ map: inkWashTexture(5), roughness: 0.95, transparent: true, opacity: 0.85 }));
    disc.rotation.x = -Math.PI / 2; disc.position.set(5.2, 0.014, -25); disc.receiveShadow = true; disc.userData.ao = true;
    scene.add(disc);
    deco.add(new THREE.TorusGeometry(1.72, 0.02, 8, 128), M.brass, 5.2, 0.02, -25, Math.PI / 2);
    dust(5.5, -25, 6, 9, 5.5, 160);
    const cPoint = point(5.5, 5, -25, 0xffd9a8, 5);
    const cSpot = spot(5.2, 5.8, -25, 5.2, 0, -25, 0xffe2c0, 10, 0.45);
    // ── 互動：雙手舉過頭，換一個季節。燈籠上的墨樹、房間的光、飄落的東西一起變，寫到這個季節的作品會亮 ──
    const SEASONS = [
      { name: '冬', ch: '冬雪', line: '雪落枝頭，萬籟俱寂。', light: 0xcfe0ff, li: 5, fall: 0xffffff, size: 0.05, vy: -0.35 },
      { name: '春', ch: '春花', line: '春風一到，滿樹的花都醒了。', light: 0xffd6e0, li: 6, fall: 0xffb3c6, size: 0.06, vy: -0.25 },
      { name: '夏', ch: '夏荷', line: '夏日綠蔭，螢火在夜裡浮起來。', light: 0xd8ffd0, li: 5, fall: 0xd8ff80, size: 0.045, vy: 0.12 },
      { name: '秋', ch: '秋楓', line: '秋聲滿林，紅葉一片片落下。', light: 0xffc890, li: 6, fall: 0xff8a3a, size: 0.065, vy: -0.3 },
    ];
    // 每個季節找一幅釋文裡有這個季節的作品（牆上掛著的優先）
    // （牆上的掛軸最後才蓋，所以第一次用到時再找）
    let seasonWork = null;
    const findSeasonWorks = () => {
      const walls = wallScrolls.filter(w => w.room === 'C');
      return SEASONS.map((S, i) => {
        const f = walls.find(w => (WORKS[w.file]?.text || '').includes(S.name));
        return (f || walls[i % Math.max(1, walls.length)] || {}).file || null;
      });
    };
    const nf = 220, fp = new Float32Array(nf * 3), fr = rng(77);
    for (let i = 0; i < nf; i++) { fp[i * 3] = 2.4 + fr() * 6.4; fp[i * 3 + 1] = fr() * 5.6; fp[i * 3 + 2] = -29.6 + fr() * 9.2; }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    const fall = new THREE.Points(fg, new THREE.PointsMaterial({ map: glowTexture(), color: 0xffffff, size: 0.05, opacity: 0, ...ADD }));
    scene.add(fall);
    let season = -1, upT = 0, armed = true, flash = 0, sayT = 0;
    const setSeason = k => {
      season = k; flash = 1; sayT = 6;
      lanternPapers.forEach(p => { p.material.map = p.userData.seasons[k]; p.material.emissiveMap = p.material.map; p.material.needsUpdate = true; });
      SEASONS.forEach((S, i) => { if (seasonWork[i]) lightScroll(seasonWork[i], 0); });
    };
    on((t, dt, ctx) => {
      if (!seasonWork) seasonWork = findSeasonWorks();
      const p = ctx.player, inC = p.x > 2 && p.x < 9 && p.z < -20 && p.z > -30;
      if (inC && ctx.bothUp) upT += dt; else upT = 0;
      if (upT > 0.35 && armed) { armed = false; setSeason((season + 1) % 4); }
      if (!ctx.bothUp) armed = true;
      flash = Math.max(0, flash - dt * 1.2);
      const S = SEASONS[Math.max(0, season)];
      if (season >= 0) {
        cPoint.color.lerp(tmpCol.set(S.light), Math.min(1, dt * 1.5));
        cSpot.color.lerp(tmpCol.set(S.light), Math.min(1, dt * 1.5));
        fall.material.color.lerp(tmpCol.set(S.fall), Math.min(1, dt * 2));
        fall.material.opacity += (0.85 - fall.material.opacity) * Math.min(1, dt);
        fall.material.size = S.size;
        const a = fg.attributes.position;
        for (let i = 0; i < nf; i++) {
          let y = a.getY(i) + S.vy * dt * (0.6 + (i % 5) * 0.15);
          if (y < 0) y = 5.6; if (y > 5.6) y = 0;
          a.setY(i, y); a.setX(i, a.getX(i) + Math.sin(t * 0.8 + i) * dt * 0.08);
        }
        a.needsUpdate = true;
        if (seasonWork[season]) lightScroll(seasonWork[season], smooth(1 - flash) * (inC ? 1 : 0));
      }
      cPoint.intensity = 5 + flash * 10; cSpot.intensity = 10 + flash * 14;
      lanternPapers.forEach(pp => { pp.material.emissiveIntensity = 0.45 + flash * 0.9; });
      sayT -= dt;
      if (inC && sayT > 0) {
        const f = seasonWork[season], txt = f ? (WORKS[f].text || '').split(/[，。；]/)[0] : '';
        say('c-season' + season, `<small>${S.ch}</small><b>${S.line}</b>${txt ? `<small>牆上亮起的這幅：「${txt}」</small>` : ''}`, Math.min(1, sayT));
      } else if (inC && t % 12 < 6) say('c-hint', '<small>書法・山水四季</small>雙手舉過頭，換一個季節', 0.5);
    });
  }

  // ═════ D 書法 B 系列：巨大魚缸＋藍白燈箱 ═════
  {
    const cx = -4.75, cz = -27.5, R = 2;
    // 底座：兩層石台＋燈條
    deco.add(new THREE.CylinderGeometry(R + 0.35, R + 0.45, 0.12, 96), M.darkStone, cx, 0.06, cz);
    deco.add(new THREE.CylinderGeometry(R + 0.15, R + 0.25, 0.3, 96), M.darkStone, cx, 0.27, cz);
    deco.add(new THREE.TorusGeometry(R + 0.4, 0.012, 6, 128), M.ledCool, cx, 0.125, cz, Math.PI / 2);
    // 上下金屬環＋直柱
    for (const y of [0.45, 5.45]) {
      deco.add(new THREE.CylinderGeometry(R + 0.06, R + 0.06, 0.18, 96, 1, true), M.brass, cx, y, cz);
      deco.add(new THREE.TorusGeometry(R + 0.06, 0.03, 8, 128), M.brass, cx, y + 0.09, cz, Math.PI / 2);
      deco.add(new THREE.TorusGeometry(R + 0.06, 0.03, 8, 128), M.brass, cx, y - 0.09, cz, Math.PI / 2);
    }
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; deco.add(new THREE.CylinderGeometry(0.03, 0.03, 4.9, 12), M.brass, cx + Math.cos(a) * (R + 0.05), 2.95, cz + Math.sin(a) * (R + 0.05)); }
    // 缸底：沙、石頭、水草
    deco.add(new THREE.CylinderGeometry(R - 0.02, R - 0.02, 0.1, 64), new THREE.MeshStandardMaterial({ color: 0x3a4a52, roughness: 1 }), cx, 0.5, cz);
    const r = rng(31);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x23282e, roughness: 0.9 });
    for (let i = 0; i < 9; i++) {
      const g = new THREE.IcosahedronGeometry(0.18 + r() * 0.22, 1);
      const p = g.attributes.position; for (let k = 0; k < p.count; k++) p.setXYZ(k, p.getX(k) * (0.8 + r() * 0.4), p.getY(k) * (0.6 + r() * 0.3), p.getZ(k) * (0.8 + r() * 0.4));
      g.computeVertexNormals();
      const a = r() * 6.28, rr = 0.6 + r() * 1.1;
      deco.add(g, rockMat, cx + Math.cos(a) * rr, 0.6, cz + Math.sin(a) * rr, 0, r() * 6);
    }
    const weeds = [];
    const weedMat = new THREE.MeshStandardMaterial({ color: 0x2f7a5a, emissive: 0x0a2a1c, roughness: 0.6, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    for (let i = 0; i < 14; i++) {
      const h = 1 + r() * 2;
      const g = new THREE.PlaneGeometry(0.07 + r() * 0.05, h, 1, 14); g.translate(0, h / 2, 0);
      const m = new THREE.Mesh(g, weedMat);
      const a = r() * 6.28, rr = 0.5 + r() * 1.3;
      m.position.set(cx + Math.cos(a) * rr, 0.55, cz + Math.sin(a) * rr); m.rotation.y = r() * 3;
      m.userData.base = g.attributes.position.array.slice(); m.userData.ph = r() * 6;
      scene.add(m); weeds.push(m);
    }
    // 在水裡漂的作品（有厚度的紙板）
    const works = [];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const wk = takeWork('D', 'v'), [fw, fh] = fitWork(wk, 0.95, 1.3);
      const face = lit(wk.tex, 0.6);
      g.add(new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.015), [M.paper, M.paper, M.paper, M.paper, face, face]));
      scene.add(shadowy(g));
      works.push({ g, a: i * 2.1, y: 1.6 + i * 1.0, file: wk.file, face: 0, yaw: 0 });
    }
    // 錦鯉
    const koiGeo = (() => {
      const pts = [[0, -0.2], [0.02, -0.18], [0.04, -0.12], [0.058, -0.04], [0.062, 0.02], [0.055, 0.09], [0.04, 0.14], [0.02, 0.18], [0, 0.2]].map(([a, b]) => new THREE.Vector2(a, b));
      const g = new THREE.LatheGeometry(pts, 16);
      g.rotateZ(-Math.PI / 2); g.scale(1, 1, 0.72);
      return g;
    })();
    const finShape = new THREE.Shape(); finShape.moveTo(0, 0); finShape.quadraticCurveTo(-0.1, 0.09, -0.15, 0.08); finShape.lineTo(-0.11, 0); finShape.lineTo(-0.15, -0.08); finShape.quadraticCurveTo(-0.1, -0.09, 0, 0);
    const tailGeo = new THREE.ShapeGeometry(finShape);
    const finMat = new THREE.MeshStandardMaterial({ color: 0xf2e6da, transparent: true, opacity: 0.75, side: THREE.DoubleSide });
    const fishes = [];
    for (let i = 0; i < 22; i++) {
      const g = koiGeo.clone(), p = g.attributes.position, colors = new Float32Array(p.count * 3);
      const sr = rng(100 + i), c1 = sr() * 0.3 - 0.15, c2 = sr() * 0.3 - 0.15;
      const red = new THREE.Color(sr() < 0.5 ? 0xe2401f : 0xf08a2a), white = new THREE.Color(0xf6f1e8), black = new THREE.Color(0x15130f);
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k), y = p.getY(k);
        let c = white;
        if (y > -0.01 && (Math.abs(x - c1) < 0.07 || Math.abs(x - c2) < 0.05)) c = red;
        if (sr() < 0.02 && y > 0.02) c = black;
        colors.set([c.r, c.g, c.b], k * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const f = new THREE.Group();
      f.add(new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.35, clearcoat: 0.8, emissive: 0x222222 })));
      const tail = new THREE.Mesh(tailGeo, finMat); tail.position.x = -0.19; f.add(tail);
      for (const s of [-1, 1]) { const fin = new THREE.Mesh(tailGeo, finMat); fin.scale.setScalar(0.4); fin.position.set(0.05, -0.03, s * 0.04); fin.rotation.set(s * 1.2, 0, 0); f.add(fin); }
      scene.add(f);
      fishes.push({ f, tail, rad: 0.5 + r() * 1.25, a: r() * 6.28, y: 0.9 + r() * 4, sp: (0.25 + r() * 0.35) * (r() < 0.5 ? 1 : -1), ph: r() * 6 });
    }
    // 氣泡
    const nb = 110, bp = new Float32Array(nb * 3);
    for (let i = 0; i < nb; i++) { const a = r() * 6.28, rr = r() * 1.8; bp[i * 3] = cx + Math.cos(a) * rr; bp[i * 3 + 1] = 0.6 + r() * 4.7; bp[i * 3 + 2] = cz + Math.sin(a) * rr; }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
    scene.add(new THREE.Points(bg, new THREE.PointsMaterial({ map: glowTexture(), color: 0xcfefff, size: 0.05, opacity: 0.8, ...ADD })));
    // 水、玻璃、水面、水裡的光束
    const water = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.04, R - 0.04, 4.75, 96, 1, false),
      new THREE.MeshBasicMaterial({ color: 0x06304f, transparent: true, opacity: 0.5, depthWrite: false }));
    water.position.set(cx, 0.55 + 2.375, cz); scene.add(water);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 5.0, 96, 1, true),
      new THREE.MeshPhysicalMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.06, roughness: 0.02, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.5, side: THREE.DoubleSide, depthWrite: false }));
    glass.position.set(cx, 2.95, cz); scene.add(glass);
    const surf = new THREE.Mesh(new THREE.CircleGeometry(R - 0.04, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.8, 1.2), transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
    surf.rotation.x = -Math.PI / 2; surf.position.set(cx, 5.3, cz); scene.add(surf);
    const wb = beamMaterial(0x7fd0ff, 0.28);
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.45, 4.6, 24, 1, true), wb);
      b.position.set(cx + (r() - 0.5) * 2, 3, cz + (r() - 0.5) * 2); b.rotation.set((r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3); b.userData.noAO = true;
      scene.add(b);
    }
    // 地上的水紋光
    const caus = causticMaterial();
    const cf = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), caus);
    cf.rotation.x = -Math.PI / 2; cf.position.set(cx, 0.014, cz); scene.add(cf);
    const caus2 = causticMaterial(0x9fe8ff);
    const cf2 = new THREE.Mesh(new THREE.CircleGeometry(R - 0.05, 64), caus2);
    cf2.rotation.x = -Math.PI / 2; cf2.position.set(cx, 0.56, cz); scene.add(cf2);
    world.block(cx, cz, R + 0.4);
    point(cx, 4.5, cz + 2.9, 0x7fb8ff, 10);
    spot(cx, 5.9, cz, cx, 0, cz, 0x9fd8ff, 18, 0.45);
    // ── 互動：走近魚缸，錦鯉游到你這一邊；手指著玻璃，泛起漣漪、魚游到手指的地方；缸裡的作品轉向你 ──
    const ripples = [], ringGeo = new THREE.RingGeometry(0.8, 1, 48);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xbfe8ff, ...ADD, opacity: 0, side: THREE.DoubleSide }));
      m.visible = false; scene.add(m); ripples.push({ m, t: 9 });
    }
    let rip = 0, ripT = 0, near = 0, touch = null, touchK = 0;
    fishes.forEach(k => { k.p = new THREE.Vector3(cx + Math.cos(k.a) * k.rad, k.y, cz + Math.sin(k.a) * k.rad); k.dir = new THREE.Vector3(1, 0, 0); });
    on((t, dt, ctx) => {
      const p = ctx.player, dist = Math.hypot(p.x - cx, p.z - cz);
      near += ((dist < 4.8 ? 1 : 0) - near) * Math.min(1, dt * 1.5);
      // 手指著玻璃
      touch = null;
      if (ctx.ray && dist < 5) {
        const h = ctx.ray.intersectObject(glass, false)[0];
        if (h && h.distance < 4.2) touch = h.point;
      }
      touchK += ((touch ? 1 : 0) - touchK) * Math.min(1, dt * 3);
      ripT -= dt;
      if (touch && ripT <= 0) {
        ripT = 0.4;
        const r0 = ripples[rip++ % ripples.length];
        r0.t = 0; r0.m.position.copy(touch);
        tmpV.set(touch.x - cx, 0, touch.z - cz).normalize();
        r0.m.lookAt(tmpV2.copy(touch).add(tmpV));
        r0.m.position.addScaledVector(tmpV, 0.02);
      }
      ripples.forEach(r => {
        r.t += dt;
        const k = r.t / 1.6;
        r.m.visible = k < 1; if (k >= 1) return;
        r.m.scale.setScalar(0.05 + k * 0.6); r.m.material.opacity = (1 - k) * 0.8;
      });
      // 魚：在原本的圈上游，人靠近時往人那一側聚（指著玻璃時往手指處聚）
      const ap = Math.atan2(p.z - cz, p.x - cx);
      fishes.forEach((k, i) => {
        const ox = cx + Math.cos(k.a) * k.rad, oz = cz + Math.sin(k.a) * k.rad, oy = k.y + Math.sin(t * 0.8 + k.ph) * 0.1;
        let ta = ap + ((i % 7) - 3) * 0.16 + Math.sin(t * 0.7 + k.ph) * 0.12, ty = 1.0 + (i % 6) * 0.25 + Math.sin(t + k.ph) * 0.08, tr = R - 0.35 - (i % 3) * 0.15;
        if (touch) { ta = Math.atan2(touch.z - cz, touch.x - cx) + ((i % 5) - 2) * 0.09; ty = touch.y + ((i % 4) - 1.5) * 0.12; tr = R - 0.3; }
        const w = Math.max(near * 0.85, touchK);
        tmpV.set(ox, oy, oz).lerp(tmpV2.set(cx + Math.cos(ta) * tr, ty, cz + Math.sin(ta) * tr), w);
        const prev = tmpV2.copy(k.p);
        k.p.lerp(tmpV, Math.min(1, dt * (1.2 + (i % 3) * 0.3)));
        const v = prev.subVectors(k.p, prev);
        if (v.lengthSq() > 1e-7) k.dir.lerp(v.normalize(), Math.min(1, dt * 4)).normalize();
        k.f.position.copy(k.p);
        k.f.rotation.y = Math.atan2(-k.dir.z, k.dir.x) + Math.sin(t * 4 + k.ph) * 0.08;
        k.tail.rotation.y = Math.sin(t * (8 + 6 * w) + k.ph) * 0.5;
      });
      // 作品轉向玩家
      let show = null;
      works.forEach(w => {
        w.face += ((near > 0.5 ? 1 : 0) - w.face) * Math.min(1, dt * 1.2);
        w.yaw = Math.atan2(p.x - w.g.position.x, p.z - w.g.position.z);
        if (ctx.ray && near > 0.5) { const h = ctx.ray.intersectObject(w.g, true)[0]; if (h) show = w; }
      });
      if (near > 0.3) {
        if (show && show.file && WORKS[show.file]) {
          const info = WORKS[show.file];
          say('d-work' + show.file, `<b>${(info.text || '').split(/[，。；]/).slice(0, 2).join('，')}</b>${info.meaning || ''}`, near);
        } else say('d-hint', '<small>書法・鄉愁</small>手指著魚缸的玻璃，錦鯉會游過來', near * 0.6);
      }
    });

    on((t, dt) => {
      caus.uniforms.time.value = t * 0.5; caus2.uniforms.time.value = t * 0.6;
      works.forEach(w => {
        w.a += dt * 0.12;
        w.g.position.set(cx + Math.cos(w.a) * 0.9, w.y + Math.sin(t * 0.7 + w.a) * 0.12, cz + Math.sin(w.a) * 0.9);
        w.g.rotation.set(Math.sin(t * 0.5 + w.a) * 0.08, -w.a + Math.PI / 2, Math.sin(t * 0.4 + w.a) * 0.06);
        if (w.face > 0.001) { let d = w.yaw - w.g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); w.g.rotation.y += d * w.face; }
      });
      fishes.forEach(k => { k.a += k.sp * dt; });
      const p = bg.attributes.position;
      for (let i = 0; i < nb; i++) { let y = p.getY(i) + dt * 0.45; if (y > 5.25) y = 0.6; p.setY(i, y); }
      p.needsUpdate = true;
      weeds.forEach(w => {
        const q = w.geometry.attributes.position, b = w.userData.base;
        for (let i = 0; i < q.count; i++) { const y = b[i * 3 + 1]; q.setX(i, b[i * 3] + Math.sin(y * 2 + t * 1.2 + w.userData.ph) * 0.08 * y); }
        q.needsUpdate = true;
      });
    });

    // 吊幅：真跡印在薄紗上，從天花板垂下來、離地漂著，慢慢擺（不落地、沒有台座）
    const hangs = [];
    [[-12.0, -21.4, Math.PI / 2], [-12.0, -23.8, Math.PI / 2], [-8.8, -20.9, Math.PI], [-6.6, -21.6, Math.PI], [-9.6, -23.6, Math.PI * 0.8]].forEach(([x, z, ry], i) => {
      const wk = takeWork('D', 'v'), [fw, fh] = fitWork(wk, 0.9, 1.9);
      const g = new THREE.Group(); g.position.set(x, 1.05 + fh / 2 + (i % 2) * 0.25, z); g.rotation.y = ry; scene.add(g);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), lit(wk.tex, 0.7, { side: THREE.DoubleSide }));
      g.add(face);
      // 上下細木桿
      for (const [y, rr] of [[fh / 2 + 0.012, 0.012], [-fh / 2 - 0.016, 0.016]]) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, fw + 0.08, 12), M.wood); rod.rotation.z = Math.PI / 2; rod.position.y = y; g.add(rod);
      }
      shadowy(g); face.castShadow = false;
      g.updateMatrixWorld();
      for (const sx of [-fw / 2 + 0.03, fw / 2 - 0.03]) { const a = new THREE.Vector3(sx, fh / 2 + 0.02, 0).applyMatrix4(g.matrixWorld); wire(a, a.clone().setY(WALL_H)); }
      floorGlow(x, z, 1.6, 1.6, 0x5f8fff, 0.18);
      hangs.push({ g, ry, ph: i * 1.7 });
    });
    on(t => hangs.forEach(h => { h.g.rotation.y = h.ry + Math.sin(t * 0.35 + h.ph) * 0.06; }));
    // 白色半透明的紗片（他的墨跡），一片片從天花板垂下來，填滿魚缸和吊幅之間
    const DW = roomWorks('D'), sr = rng(57), veils = [];
    const veilGeo = bentPlane(0.7, 1.05, 0.05, 8, 1);
    for (let i = 0; i < 22; i++) {
      let x, z, tries = 0;
      do { x = -12.4 + sr() * 9.8; z = -29.4 + sr() * 9; tries++; }
      while (tries < 30 && ((x - cx) ** 2 + (z - cz) ** 2 < (R + 0.8) ** 2 || (x < -7.6 && z < -24.6)));
      const w = DW[i % DW.length], y = 2.2 + sr() * 2.4;
      const m = new THREE.Mesh(veilGeo, new THREE.MeshStandardMaterial({ map: inkTexture(w, { rect: inkRect(w, 0.67, 0.35 + sr() * 0.4, sr), color: '#1b2a44', bg: '#f3f6fb', max: 384 }), roughness: 0.7, emissive: 0xdfe8ff, emissiveIntensity: 0.25, transparent: true, opacity: 0.55 + sr() * 0.25, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 0.3 }));
      m.position.set(x, y, z); m.rotation.y = sr() * Math.PI * 2; scene.add(m);
      wire(new THREE.Vector3(x, y + 0.53, z), new THREE.Vector3(x, WALL_H, z));
      veils.push({ m, ry: m.rotation.y, y, ph: sr() * 6 });
    }
    on(t => veils.forEach(v => { v.m.rotation.y = v.ry + Math.sin(t * 0.3 + v.ph) * 0.25; v.m.position.y = v.y + Math.sin(t * 0.5 + v.ph) * 0.04; }));
  }

  // ═════ 問題房間（D）「寫給回不去的地方」：在牆上寫一個字，字化成天燈升上去 ═════
  {
    const X0 = -13, X1 = -7.5, Z0 = -30, Z1 = -25, CXq = -10.25, CZq = -27.5;
    const inRoom = (x, z, m = 0) => x > X0 - m && x < X1 + m && z > Z0 - m && z < Z1 + m;
    spot(CXq, 5.8, CZq, CXq, 0, CZq, 0xffd0a0, 14, 0.5);
    const roomLight = point(CXq, 4.6, CZq, 0xffb060, 0);
    floorGlow(CXq, CZq, 4, 4, 0xffb060, 0.12);
    // 天燈：上寬下窄的紙燈，裡面一團暖光，四面寫著那個字
    const lanternGeo = new THREE.CylinderGeometry(0.26, 0.19, 0.52, 4, 1, true); lanternGeo.rotateY(Math.PI / 4);
    const rimGeo = new THREE.TorusGeometry(0.135, 0.008, 6, 4); rimGeo.rotateX(Math.PI / 2); rimGeo.rotateY(Math.PI / 4);
    const flames = [];
    const lanterns = [];
    const slot = i => {   // 天花板下的停留位置（散開、有高低）
      const r = rng(900 + i);
      return new THREE.Vector3(X0 + 0.7 + r() * (X1 - X0 - 1.4), 3.9 + r() * 1.5, Z0 + 0.7 + r() * (Z1 - Z0 - 1.4));
    };
    function lanternTexture(img) {
      return textCanvas(512, 256, (g, W, H) => {
        const gr = g.createRadialGradient(W / 2, H * 0.7, 10, W / 2, H * 0.6, W * 0.6);
        gr.addColorStop(0, '#fff1c8'); gr.addColorStop(1, '#f0b46a');
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
        // 四面各寫一次（圓柱的貼圖繞一圈）
        for (let k = 0; k < 4; k++) g.drawImage(img, k * W / 4 + 14, 40, W / 4 - 28, W / 4 - 28);
      });
    }
    function makeLantern(img, from, target) {
      const tex = lanternTexture(img);
      const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.8, side: THREE.DoubleSide, transparent: true, opacity: 0.96 });
      const g = new THREE.Group();
      g.add(new THREE.Mesh(lanternGeo, mat));
      const rim = new THREE.Mesh(rimGeo, M.wood); rim.position.y = -0.26; g.add(rim);
      glow(0, -0.12, 0, 0.9, 0xffa040, 0.5, g);
      g.position.copy(from); scene.add(g);
      const L = { g, from: from.clone(), target, t: 0, ph: Math.random() * 6 };
      lanterns.push(L);
      return L;
    }
    // 之前的人留下的天燈
    const KEY = 'ink3d-lanterns';
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { saved = []; }
    saved.forEach((url, i) => {
      const im = new Image(); im.src = url;
      im.onload = () => { const L = makeLantern(im, slot(i), slot(i)); L.t = 99; };
    });
    const save = url => { try { saved.push(url); while (saved.length > 40) saved.shift(); localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* 存不了就算了 */ } };

    let pending = [], quiet = 0, said = 0;
    on((t, dt, ctx) => {
      const p = ctx.player, here = inRoom(p.x, p.z);
      // 這個房間牆上新寫的筆畫
      for (const m of ctx.ink.strokes) {
        if (m.userData.dq || !m.userData.pts?.length) continue;
        const a = m.userData.pts[0];
        if (inRoom(a.x, a.z, 0.35)) { m.userData.dq = true; pending.push(m); }
      }
      pending = pending.filter(m => m.parent);
      if (pending.length && !ctx.drawing) quiet += dt; else quiet = 0;
      if (pending.length && quiet > 1.6) {
        // 把筆畫投影到牆面上，畫成一張字的圖
        const n = pending[0].userData.n, up = new THREE.Vector3(0, 1, 0), u = new THREE.Vector3().crossVectors(up, n).normalize();
        const all = pending.flatMap(m => m.userData.pts);
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        const c = new THREE.Vector3();
        for (const q of all) { const x = q.dot(u), y = q.y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); c.add(q); }
        c.divideScalar(all.length);
        const S = 128, span = Math.max(x1 - x0, y1 - y0, 0.05), sc = (S - 22) / span;
        const cv = document.createElement('canvas'); cv.width = cv.height = S;
        const g = cv.getContext('2d');
        g.strokeStyle = '#3a1608'; g.lineCap = g.lineJoin = 'round'; g.lineWidth = Math.max(5, 0.09 * sc);
        const ox = (S - (x1 - x0) * sc) / 2, oy = (S - (y1 - y0) * sc) / 2;
        for (const m of pending) {
          g.beginPath();
          m.userData.pts.forEach((q, i) => { const X = ox + (q.dot(u) - x0) * sc, Y = oy + (y1 - q.y) * sc; i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
          g.stroke();
        }
        const url = cv.toDataURL('image/png');
        save(url);
        const from = c.clone().addScaledVector(n, 0.3);
        makeLantern(cv, from, slot(saved.length - 1 + 1000));
        pending.forEach(m => ctx.ink.remove(m));
        pending = []; said = 6;
      }
      // 飛上去、停在天花板下輕輕晃
      lanterns.forEach(L => {
        L.t += dt;
        const k = smooth(L.t / 9);
        L.g.position.lerpVectors(L.from, L.target, k);
        L.g.position.x += Math.sin(t * 0.4 + L.ph) * 0.05 * k;
        L.g.position.y += Math.sin(t * 0.7 + L.ph) * 0.04;
        L.g.rotation.y = t * 0.1 + L.ph;
        L.g.scale.setScalar(Math.min(1, 0.3 + L.t * 0.7));
      });
      roomLight.intensity = Math.min(8, lanterns.length * 0.6);
      said -= dt;
      if (here) {
        if (said > 0) say('dq-sent', '<b>你的字化成一盞天燈，升上去了。</b><small>和之前每一位留下的心意，聚在一起</small>', Math.min(1, said));
        else say('dq-hint', '<small>寫給回不去的地方</small>握拳，在牆上寫一個字，給你想念的人或地方', 0.7);
      }
    });
  }

  // ═════ 問題房間（C）「找回自己」：黃銅管屏風＋彩色玻璃透鏡，鏡裡是玩家自己 ═════
  {
    const self = document.createElement('canvas'); self.width = 256; self.height = 320;
    const selfTex = new THREE.CanvasTexture(self); selfTex.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Group(); scr.position.set(12.9, 0, -25); scr.rotation.y = -Math.PI / 2;
    scene.add(scr); scr.updateMatrixWorld();
    const W = (x, y, z = 0) => new THREE.Vector3(x, y, z).applyMatrix4(scr.matrixWorld);
    const up = new THREE.Vector3(0, 1, 0);
    const tube = (x1, y1, x2, y2, rad = 0.022) => {
      const a = W(x1, y1), b = W(x2, y2), len = a.distanceTo(b);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize()));
      deco.add(new THREE.CylinderGeometry(rad, rad, len, 12), M.brass, mid.x, mid.y, mid.z, e.x, e.y, e.z);
    };
    const knot = (x, y, rad = 0.032) => { const p = W(x, y); deco.add(new THREE.SphereGeometry(rad, 12, 8), M.brass, p.x, p.y, p.z); };
    const lenses = [
      [-2.0, 2.7, 0.32, 0.42, 0x3fbf6a], [-2.0, 1.55, 0.38, 0.3, 0x2f8f8f], [-2.0, 0.62, 0.28, 0.34, 0x6fb8d8],
      [-1.0, 2.4, 0.34, 0.3, 0x4fa86a], [-1.0, 1.15, 0.3, 0.38, 0x7fc8a8],
      [0, 3.35, 0.4, 0.3, 0x8fc8e8], [0, 2.1, 0.3, 0.42, 0x2f9f5a], [0, 0.85, 0.36, 0.3, 0x5fb878],
      [1.0, 2.6, 0.3, 0.4, 0x4f98c8], [1.0, 1.3, 0.36, 0.3, 0x3fa070],
      [2.0, 2.05, 0.32, 0.44, 0x6fd0b0],
    ];
    const top = {};
    const discGeo = new THREE.CircleGeometry(1, 64);
    const domeGeo = new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, 0.55); domeGeo.rotateX(Math.PI / 2);
    lenses.forEach(([x, y, rx, ry, c]) => {
      const lens = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ map: selfTex, color: new THREE.Color(c).multiplyScalar(1.35) }));
      lens.scale.set(rx, ry, 1); lens.position.set(x, y, 0); scr.add(lens);
      const dome = new THREE.Mesh(domeGeo, new THREE.MeshPhysicalMaterial({ color: c, transparent: true, opacity: 0.22, roughness: 0.02, clearcoat: 1, envMapIntensity: 2.5, depthWrite: false }));
      dome.scale.set(rx, ry, 0.35); dome.position.set(x, y, -Math.cos(0.55) * 0.35); scr.add(dome);
      // 橢圓黃銅框
      const pts = []; for (let k = 0; k < 64; k++) { const a = k / 64 * Math.PI * 2; pts.push(W(x + Math.cos(a) * rx, y + Math.sin(a) * ry, 0.01)); }
      deco.addGeo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, 0.028, 8, true), M.brass);
      const hw = rx + 0.13, hh = ry + 0.13;
      tube(x - hw, y - hh, x + hw, y - hh); tube(x - hw, y + hh, x + hw, y + hh);
      tube(x - hw, y - hh, x - hw, y + hh); tube(x + hw, y - hh, x + hw, y + hh);
      for (const [a, b] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]]) knot(x + a, y + b);
      tube(x - rx, y, x - hw, y, 0.012); tube(x + rx, y, x + hw, y, 0.012);
      top[x] = Math.max(top[x] || 0, y + hh);
      glow(x, y, 0.25, Math.max(rx, ry) * 3, c, 0.14, scr);
    });
    for (const [xs, h] of Object.entries(top)) {
      const x = +xs;
      for (const s of [-0.5, 0.5]) {
        tube(x + s, 0.08, x + s, h + 0.1, 0.03); knot(x + s, h + 0.12, 0.045);
        const f = W(x + s, 0.04); deco.add(new THREE.SphereGeometry(0.04, 12, 8), M.blackMetal, f.x, f.y, f.z);
      }
    }
    floorGlow(11.4, -25, 4, 6, 0x4fbf8a, 0.22);
    point(10.5, 4, -25, 0xbfeed8, 4);
    spot(9.5, 5.8, -25, 12.9, 1.8, -25, 0xfff0d8, 45, 0.6, true);
    world.block(12.9, -25, 0.35, 2.8);

    const BONES = [['Head', 'Neck'], ['Neck', 'SpineMid'], ['SpineMid', 'SpineBase'], ['ShoulderLeft', 'ShoulderRight'],
      ['ShoulderLeft', 'ElbowLeft'], ['ElbowLeft', 'HandLeft'], ['ShoulderRight', 'ElbowRight'], ['ElbowRight', 'HandRight'],
      ['HipLeft', 'HipRight'], ['HipLeft', 'KneeLeft'], ['KneeLeft', 'AnkleLeft'], ['HipRight', 'KneeRight'], ['KneeRight', 'AnkleRight']];
    let frame = 0;
    on((t, dt, ctx) => {
      if (frame++ % 2) return;
      const g = self.getContext('2d'), Wd = self.width, H = self.height;
      const bgc = g.createRadialGradient(Wd / 2, H / 2, 10, Wd / 2, H / 2, Wd * 0.8);
      bgc.addColorStop(0, '#4a5858'); bgc.addColorStop(1, '#081010');
      g.fillStyle = bgc; g.fillRect(0, 0, Wd, H);
      const J = ctx.body?.joints;
      if (J?.SpineBase) {
        const hip = J.SpineBase;
        const px = j => Wd / 2 + (j.x - hip.x) * 190, py = j => H * 0.56 - (j.y - hip.y) * 190;
        g.strokeStyle = 'rgba(255,255,250,0.92)'; g.lineCap = 'round'; g.lineJoin = 'round';
        g.shadowColor = '#ffffff'; g.shadowBlur = 18; g.lineWidth = 30;
        for (const [a, b] of BONES) if (J[a] && J[b]) { g.beginPath(); g.moveTo(px(J[a]), py(J[a])); g.lineTo(px(J[b]), py(J[b])); g.stroke(); }
        if (J.Head) { g.fillStyle = 'rgba(255,255,250,0.95)'; g.beginPath(); g.arc(px(J.Head), py(J.Head) - 6, 24, 0, 7); g.fill(); }
        g.shadowBlur = 0;
      }
      selfTex.needsUpdate = true;
    });
  }

  // ═════ 大廳：光環、琉璃吊燈；中間一張紙，畫完空間轉換 ═════
  const hall = { t: 0, on: false, quiet: 0 };
  {
    const cx = 0, cz = -37.5;
    deco.add(new THREE.CylinderGeometry(4.6, 4.7, 0.06, 128), M.darkStone, cx, 0.03, cz);
    deco.add(new THREE.CylinderGeometry(4.2, 4.3, 0.12, 128), M.darkStone, cx, 0.06, cz);
    deco.add(new THREE.TorusGeometry(4.25, 0.015, 6, 192), M.ledWarm, cx, 0.125, cz, Math.PI / 2);
    deco.add(new THREE.TorusGeometry(4.65, 0.02, 6, 192), M.brass, cx, 0.065, cz, Math.PI / 2);

    const rings = [[3.6, 5.1], [2.6, 5.45], [4.6, 4.75]].map(([R, y], i) => {
      const g = new THREE.Group(); g.position.set(cx, y, cz); scene.add(g);
      const body = new THREE.Mesh(new THREE.TorusGeometry(R, 0.07, 16, 192), M.brass); body.rotation.x = Math.PI / 2; g.add(body);
      const led = new THREE.Mesh(new THREE.TorusGeometry(R - 0.075, 0.02, 8, 192), basicGlow(0xffb060, 3)); led.rotation.x = Math.PI / 2; led.position.y = -0.03; g.add(led);
      for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + i; wire(new THREE.Vector3(cx + Math.cos(a) * R, y, cz + Math.sin(a) * R), new THREE.Vector3(cx + Math.cos(a) * R * 0.9, WALL_H, cz + Math.sin(a) * R * 0.9)); }
      shadowy(g);
      return { g, i };
    });
    // 琉璃吊燈
    const r = rng(41);
    const lampGeo = new THREE.LatheGeometry([[0, -0.2], [0.09, -0.17], [0.15, -0.08], [0.16, 0.02], [0.12, 0.12], [0.06, 0.18], [0.05, 0.22], [0, 0.22]].map(([a, b]) => new THREE.Vector2(a, b)), 32);
    const lampMat = new THREE.MeshPhysicalMaterial({ color: 0x5fd0d8, emissive: 0x2fa8b8, emissiveIntensity: 1.6, roughness: 0.1, clearcoat: 1, transparent: true, opacity: 0.92, envMapIntensity: 1.5 });
    const strand = new THREE.CylinderGeometry(0.004, 0.004, 0.42, 4);
    const lanterns = [];
    for (let i = 0; i < 16; i++) {
      const a = r() * 6.28, rad = 1.8 + r() * 3.5, y = 2.6 + r() * 2.2;
      const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
      const g = new THREE.Group(); g.position.set(x, y, z); scene.add(g);
      g.add(new THREE.Mesh(lampGeo, lampMat));
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.06, 16), M.brass); cap.position.y = 0.25; g.add(cap);
      for (let k = 0; k < 10; k++) { const ta = k / 10 * Math.PI * 2; const s = new THREE.Mesh(strand, M.brass); s.position.set(Math.cos(ta) * 0.03, -0.42, Math.sin(ta) * 0.03); g.add(s); }
      const kn = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), M.brass); kn.position.y = -0.22; g.add(kn);
      glow(0, 0, 0, 0.9, 0x5fd0d8, 0.45, g);
      wire(new THREE.Vector3(x, y + 0.28, z), new THREE.Vector3(x, WALL_H, z));
      lanterns.push({ g, y, ph: r() * 6 });
    }

    // 畫畫的紙（木框，吊在空中）
    const panel = new THREE.Group(); panel.position.set(cx, 1.9, cz - 1.3); scene.add(panel);
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), new THREE.MeshStandardMaterial({ color: 0xd9cdb5, emissive: 0xf1e8d6, emissiveIntensity: 0.04, roughness: 0.95, envMapIntensity: 0.12 }));
    paper.userData.paper = true;
    panel.add(paper);
    const frameT = 0.08;
    for (const [w, h, x, y] of [[2.4 + frameT * 2, frameT, 0, 0.8 + frameT / 2], [2.4 + frameT * 2, frameT, 0, -0.8 - frameT / 2], [frameT, 1.6, -1.2 - frameT / 2, 0], [frameT, 1.6, 1.2 + frameT / 2, 0]]) {
      const b = new THREE.Mesh(new RoundedBoxGeometry(w, h, 0.07, 2, 0.015), M.wood); b.position.set(x, y, 0.01); panel.add(b);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.56, 1.76, 0.03), M.blackMetal); back.position.z = -0.03; panel.add(back);
    shadowy(panel); paper.castShadow = false;
    world.paintables.push(paper);
    // 提問（不是展品，是給玩家的題目）
    const q = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.9), new THREE.MeshBasicMaterial({
      map: textCanvas(2048, 368, (g, Wd) => {
        g.fillStyle = '#ffe9c4'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.shadowColor = '#ffb860'; g.shadowBlur = 6;
        g.font = `bold 104px ${SERIF}`; g.fillText('你心中最愛的人，你想給他什麼文字或圖案？', Wd / 2, 120);
        g.font = `70px ${SERIF}`; g.fillStyle = '#cfd8e8'; g.fillText('握拳，在紙上畫一個圖案或一個字', Wd / 2, 270);
      }), ...ADD,
    }));
    q.position.set(0, 1.45, 0); q.material.color.setScalar(0.72); panel.add(q);

    const panelY = panel.position.y;
    const panelWires = [-1, 1].map(s => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1, 4), wireMat); scene.add(m);
      return { m, p: new THREE.Vector3(cx + s * 1.1, panelY + 0.88, cz - 1.33) };
    });
    spot(cx, 5.8, cz + 2.5, cx, 1.9, cz - 1.3, 0xfff2dc, 12, 0.4, true);
    dust(cx, cz, 18, 10, 6, 300);

    // ── 人生啟示：畫完之後，找出最像的字，送一幅他寫的卷軸 ──
    buildIndex();
    const rev = new THREE.Group(); rev.visible = false; scene.add(rev);
    const RZ = cz - 1.0;
    // (1) 左邊：從他作品裡切出來的那一個字（真跡墨光）
    const glyph = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.35, 1.15), ...ADD, opacity: 0 }));
    glyph.position.set(cx - 1.7, 2.1, RZ + 0.3); glyph.rotation.y = 0.3; rev.add(glyph);
    const glyphHalo = glow(cx - 1.7, 2.1, RZ + 0.2, 2.2, 0xffb860, 0, rev);
    // (2) 中間：會往下展開的卷軸（作品只裁不拉：展開時是露出更多，不是拉長）
    const scrollG = new THREE.Group(); scrollG.position.set(cx, 3.25, RZ); rev.add(scrollG);
    const sPaper = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.85, emissive: 0xffffff, emissiveIntensity: 0.45, envMapIntensity: 0.2, side: THREE.DoubleSide }));
    sPaper.position.z = 0.012; scrollG.add(sPaper);
    const sMount = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.01), new THREE.MeshStandardMaterial({ color: 0xb9c2b6, roughness: 0.8, envMapIntensity: 0.3 }));
    scrollG.add(sMount);
    const rollGeo = new THREE.CylinderGeometry(0.03, 0.03, 1, 20); rollGeo.rotateZ(Math.PI / 2);
    const rollMat = new THREE.MeshStandardMaterial({ color: 0x2a1c13, roughness: 0.45 });
    const rollTop = new THREE.Mesh(rollGeo, rollMat), rollBot = new THREE.Mesh(rollGeo, rollMat);
    scrollG.add(rollTop, rollBot);
    const knobGeo = new THREE.SphereGeometry(0.042, 16, 12);
    const knobs = [0, 1, 2, 3].map(() => { const k = new THREE.Mesh(knobGeo, M.brass); scrollG.add(k); return k; });
    // (3) 卷軸上標出這個字的位置
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffa040, opacity: 0, ...ADD }));
    mark.position.z = 0.02; scrollG.add(mark);
    const revLight = new THREE.PointLight(0xffe2b8, 0, 6, 2); revLight.position.set(cx, 2.4, RZ + 1.6); scene.add(revLight);   // 燈不放進 rev：燈的數量一變，所有材質都要重新編譯（會卡一下）

    let curWork = null;
    function prepare(res) {
      hall.result = res;
      curWork = getWork(res.file);
      const gt = inkTexture(curWork, { rect: res.rect, color: '#fff1d8', glow: 14, glowColor: '#ffb860', max: 512 });
      glyph.material.map = gt; glyph.material.needsUpdate = true;
      const ga = gt.userData.aspect; glyph.userData.size = ga > 1 ? [1.25, 1.25 / ga] : [1.25 * ga, 1.25];
      const setTex = wk => {
        curWork = wk;
        sPaper.material.map = wk.tex; sPaper.material.emissiveMap = wk.tex; sPaper.material.needsUpdate = true;
      };
      if (curWork) setTex(curWork); else loadWork(res.file).then(setTex);
    }
    function revealUpdate(rt) {
      const k1 = Math.min(1, rt / 1.2), k2 = Math.min(1, Math.max(0, (rt - 1.0) / 3)), k3 = Math.min(1, Math.max(0, (rt - 3.6) / 1.4));
      const [gw, gh] = glyph.userData.size || [1, 1];
      glyph.material.opacity = k1; glyph.scale.set(gw * (0.7 + 0.3 * k1), gh * (0.7 + 0.3 * k1), 1);
      glyph.position.y = 2.1 + (1 - k1) * -0.3;
      glyphHalo.material.opacity = 0.12 * k1;
      hall.revealText = k3;
      revLight.intensity = 6 * k1;
      // 卷軸大小：作品塞進 1.1 × 2.1 的框
      const a = curWork ? curWork.aspect : 0.5;
      let w = 1.0, h = w / a; if (h > 2.0) { h = 2.0; w = h * a; }
      const u = k2 * k2 * (3 - 2 * k2), hh = Math.max(0.001, h * u);
      // 只露出上面 u 的部分（不拉長作品）
      const pg = sPaper.geometry, pos = pg.attributes.position, uv = pg.attributes.uv;
      // PlaneGeometry 頂點順序：左上、右上、左下、右下
      pos.setXYZ(0, -w / 2, -0.08, 0); pos.setXYZ(1, w / 2, -0.08, 0); pos.setXYZ(2, -w / 2, -0.08 - hh, 0); pos.setXYZ(3, w / 2, -0.08 - hh, 0);
      uv.setXY(0, 0, 1); uv.setXY(1, 1, 1); uv.setXY(2, 0, 1 - u); uv.setXY(3, 1, 1 - u);
      pos.needsUpdate = uv.needsUpdate = true; pg.computeBoundingSphere();
      sMount.scale.set(w + 0.16, hh + 0.2, 1); sMount.position.y = -0.08 - hh / 2;
      rollTop.scale.set(w + 0.24, 1, 1); rollBot.scale.set(w + 0.24, 1, 1);
      rollTop.position.set(0, 0.02, 0.02); rollBot.position.set(0, -0.2 - hh, 0.03);
      knobs[0].position.set(-(w / 2 + 0.14), 0.02, 0.02); knobs[1].position.set(w / 2 + 0.14, 0.02, 0.02);
      knobs[2].position.set(-(w / 2 + 0.14), -0.2 - hh, 0.03); knobs[3].position.set(w / 2 + 0.14, -0.2 - hh, 0.03);
      scrollG.visible = rt > 0.9;
      // 字在卷軸上的位置（展開到那裡才亮）
      const R = hall.result?.rect;
      if (R) {
        const my = R[1] + R[3] / 2;
        mark.position.set((R[0] + R[2] / 2 - 0.5) * w, -0.08 - my * h, 0.02);
        mark.scale.setScalar(Math.max(R[2] * w, R[3] * h) * 2.2);
        mark.material.opacity = u > my ? 0.55 + Math.sin(rt * 3) * 0.15 : 0;
      }
    }
    const strokesOnPaper = () => paper.children.filter(m => m.userData.local && m.userData.local.length).map(m => m.userData.local.map(p => ({ x: p.x, y: p.y })));
    hall.paper = paper;
    hall.reset = () => { hall.on = false; hall.result = null; hall.quiet = 0; paper.userData.ink = 0; };
    hall.rt = 0;

    // 轉換後才出現：遠景山水、布幔、天燈
    const land = new THREE.Mesh(new THREE.CylinderGeometry(90, 90, 60, 96, 1, true), new THREE.MeshBasicMaterial({
      map: (() => { const tx = landscapeTexture(); tx.wrapS = THREE.RepeatWrapping; tx.repeat.x = 2; return tx; })(),
      side: THREE.BackSide, transparent: true, opacity: 0, fog: false, depthWrite: false,
    }));
    land.position.set(0, 14, -20); land.visible = false; scene.add(land);
    const sails = [];
    for (let i = 0; i < 4; i++) {
      const geo = new THREE.PlaneGeometry(9, 4, 24, 10);
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xe8f2ff, emissive: 0x8fb0d0, emissiveIntensity: 0.6, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
      m.position.set(cx + (i - 1.5) * 5, 7.5 + (i % 2) * 1.2, cz + (i % 2 ? -3 : 2));
      m.rotation.set(-Math.PI / 2 + 0.3, 0, (i - 1.5) * 0.4);
      m.userData.base = geo.attributes.position.array.slice();
      m.visible = false; scene.add(m); sails.push(m);
    }
    const nl = 140, lp = new Float32Array(nl * 3), lsp = [];
    for (let i = 0; i < nl; i++) { lp[i * 3] = -16 + r() * 32; lp[i * 3 + 1] = -2 - r() * 10; lp[i * 3 + 2] = -46 + r() * 50; lsp.push(0.4 + r() * 0.6); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    const sky = new THREE.Points(lg, new THREE.PointsMaterial({ map: glowTexture(), color: 0xffb860, size: 0.55, opacity: 0, ...ADD }));
    sky.visible = false; scene.add(sky);

    const fog0 = scene.fog.color.clone(), fog1 = new THREE.Color(0x0e2338);
    const bg0 = scene.background.clone();

    on((t, dt, ctx) => {
      rings.forEach(({ g, i }) => { g.rotation.x = Math.sin(t * 0.3 + i) * 0.05; g.rotation.z = Math.cos(t * 0.25 + i) * 0.05; });
      lanterns.forEach(l => { l.g.position.y = l.y + Math.sin(t * 0.8 + l.ph) * 0.04; });

      if (!hall.on) {
        if (paper.userData.ink >= 1.2 && !ctx.drawing) { hall.quiet += dt; if (hall.quiet > 1.5) hall.on = true; }
        else hall.quiet = 0;
      }
      // 走出大廳 3 秒：轉換收回去（牆變回實體、字幕淡出），下一位玩家進來是原本的大廳
      if (hall.on && ctx.room !== '大廳') { hall.away = (hall.away || 0) + dt; if (hall.away > 3) { hall.reset(); hall.away = 0; } }
      else hall.away = 0;
      if (!rev.visible) revLight.intensity = 0;
      // 剛觸發：認字、準備卷軸（T 鍵測試時沒畫也會隨機給一幅）
      if (hall.on && !hall.result) prepare(divine(strokesOnPaper()));
      if (!hall.on && hall.result && hall.t <= 0) hall.result = null;
      hall.rt = hall.on && hall.t > 0.55 ? hall.rt + dt : Math.max(0, hall.rt - dt * 3);
      rev.visible = hall.rt > 0;
      if (rev.visible) revealUpdate(hall.rt);
      if (hall.on && hall.t < 1) { hall.t = Math.min(1, hall.t + dt / 6); land.visible = sky.visible = true; }
      if (!hall.on && hall.t > 0) hall.t = Math.max(0, hall.t - dt / 2);
      const e = hall.t * hall.t * (3 - 2 * hall.t);
      world.setFade(e);
      wireMat.transparent = e > 0.001; wireMat.opacity = 1 - e;
      land.material.opacity = e;
      scene.fog.color.copy(fog0).lerp(fog1, e);
      scene.fog.far = 42 + e * 160; scene.fog.near = 14 + e * 30;
      scene.background.copy(bg0).lerp(fog1, e);
      panel.position.y = panelY + e * 2.6;
      panelWires.forEach(({ m, p }) => { const y0 = p.y + e * 2.6; m.position.set(p.x, (y0 + WALL_H) / 2, p.z); m.scale.y = Math.max(0.01, WALL_H - y0); });
      q.material.opacity = 1 - e;
      sky.material.opacity = e;
      sails.forEach((m, i) => {
        m.visible = e > 0; m.material.opacity = e * 0.3;
        if (!m.visible) return;
        const p = m.geometry.attributes.position, b = m.userData.base;
        for (let k = 0; k < p.count; k++) p.setZ(k, b[k * 3 + 2] + Math.sin(b[k * 3] * 0.6 + t * 0.8 + i) * 0.5 + Math.cos(b[k * 3 + 1] * 0.8 + t * 0.6) * 0.3);
        p.needsUpdate = true;
      });
      if (e > 0) {
        const p = lg.attributes.position;
        for (let i = 0; i < nl; i++) { let y = p.getY(i) + dt * lsp[i] * e; if (y > 30) y = -2; p.setY(i, y); }
        p.needsUpdate = true;
      }
    });
  }

  // ── 收尾：吊線做成實體細線、靜態裝飾合併 ──
  {
    const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 5), wireMat, wires.length);
    const o = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0);
    wires.forEach(([a, b], i) => {
      const d = b.clone().sub(a), len = d.length();
      o.position.copy(a).add(b).multiplyScalar(0.5);
      o.quaternion.setFromUnitVectors(up, d.normalize());
      o.scale.set(0.0035, len, 0.0035); o.updateMatrix();
      im.setMatrixAt(i, o.matrix);
    });
    im.userData.noAO = true;
    scene.add(im);
  }
  // 每間房間牆上的掛軸
  buildWallScrolls(scene, deco, M);
  deco.build(scene);

  return Object.assign(api, {
    hall,
    update(t, dt, ctx) { api.caption = null; api.handBusy = false; for (const f of updaters) f(t, dt, ctx); },
  });
}
