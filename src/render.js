// 畫面品質：色調映射、環境光、環境遮蔽（AO）、光暈（Bloom）、暗角＋顆粒。
// 網址加 ?q=low 會關掉 AO、反射、影子（給比較弱的電腦）。
import * as THREE from 'three';
import { RoomEnvironment } from '../lib/addons/environments/RoomEnvironment.js';
import { EffectComposer } from '../lib/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../lib/addons/postprocessing/RenderPass.js';
import { GTAOPass } from '../lib/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from '../lib/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../lib/addons/postprocessing/OutputPass.js';
import { ShaderPass } from '../lib/addons/postprocessing/ShaderPass.js';

export const QUALITY = (new URLSearchParams(location.search).get('q') === 'low' || location.hash.includes('low')) ? 'low' : 'high';

const FinishShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, vignette: { value: 0.9 }, grain: { value: 0.035 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time, vignette, grain; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + time) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      c.rgb *= mix(1.0, smoothstep(0.85, 0.2, length(d * vec2(1.0, 0.85))), vignette);
      c.rgb += (h(vUv * 1000.0) - 0.5) * grain;
      gl_FragColor = c;
    }`,
};

export function createRenderer(canvas, scene, camera) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITY === 'high' ? 1.5 : 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = QUALITY === 'high';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // 環境光（給金屬、玻璃、亮面地板反光用）
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));

  let gtao = null;
  if (QUALITY === 'high') {
    gtao = new GTAOPass(scene, camera, 1, 1);
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 0.9;
    gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1.2, samples: 16, distanceFallOff: 1 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    // 只讓實心的東西產生遮蔽：發光片、光暈、透明玻璃都不算
    gtao.overrideVisibility = function () {
      const cache = this._visibilityCache;
      this.scene.traverse(o => {
        cache.set(o, o.userData.cull ? o.userData.cull.own : o.visible);   // 被距離／房間裁掉的物件，記它自己原本的狀態
        if (o.isPoints || o.isLine || o.isSprite || o.userData.noAO) o.visible = false;
        else if (o.material && !Array.isArray(o.material) && o.material.transparent && !o.userData.ao) o.visible = false;
      });
    };
    composer.addPass(gtao);
  }

  // 把壞掉的像素（NaN／無限大）清掉，不然光暈會把它擴散成一大塊黑
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
      void main(){ vec4 c = texture2D(tDiffuse, vUv);
        if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
        gl_FragColor = vec4(min(c.rgb, vec3(40.0)), c.a); }`,
  }));

  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.5, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const finish = new ShaderPass(FinishShader);
  composer.addPass(finish);

  function resize(w, h) {
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function render(t) {
    finish.uniforms.time.value = t % 100;
    composer.render();
  }

  // ── 自動降畫質：每 2 秒看一次幀率，太低就一步步關掉最吃效能的效果（只降不升，避免忽好忽壞）──
  // 1 關環境遮蔽 → 2 解析度 1 倍、關地板鏡面反射 → 3 解析度 0.75 倍、陰影停止更新
  let tier = 0, acc = 0, frames = 0, warm = 0;
  const hooks = [];
  const setPR = pr => {
    const sz = renderer.getSize(new THREE.Vector2());
    renderer.setPixelRatio(pr); composer.setPixelRatio(pr); resize(sz.x, sz.y);
  };
  function adapt(dt) {
    if (dt > 1 || tier >= 3) return;      // 切到別的分頁回來的那一幀不算（要用真正經過的時間，不能用被截短的 dt，不然很卡時量起來像很順）
    warm += dt; if (warm < 4) return;      // 剛進場、載貼圖時不算
    acc += dt; frames++;
    if (acc < 2) return;
    const fps = frames / acc; acc = 0; frames = 0;
    if (fps >= 40) return;
    tier++;
    if (tier === 1 && gtao) gtao.enabled = false;
    if (tier === 2) setPR(1);
    if (tier === 3) { setPR(0.75); renderer.shadowMap.autoUpdate = false; }
    hooks.forEach(h => h(tier));
    console.log(`畫質自動降到第 ${tier} 級（剛才 ${fps.toFixed(0)} fps）`);
  }
  const onTier = h => hooks.push(h);

  return { renderer, composer, bloom, gtao, resize, render, adapt, onTier };
}
