import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GroundedSkybox } from 'three/addons/objects/GroundedSkybox.js';
import { createKit, buildHouse, applyState, patchOverride, soilSite, clamp01, ease } from './house.js';
import { landscapeEnv, landscapeBackdrop } from './textures.js';

// A real house in raw materials, on a disc of red Lesotho soil, standing in a
// real 360° photograph of the Drakensberg plateau on the Lesotho border. At the
// end the landscape falls dark and the windows light up.

const STUDIO = '#eef2f6';
const NIGHT = '#081625';

const range = (p, a, b) => clamp01((p - a) / (b - a));

export function stateAt(p) {
  const lift = range(p, 0.57, 0.6) * (1 - range(p, 0.675, 0.705));
  return {
    found: range(p, 0.115, 0.18),
    slab: range(p, 0.18, 0.235),
    walls: range(p, 0.255, 0.405),
    trusses: range(p, 0.42, 0.49),
    sheets: range(p, 0.48, 0.555),
    lift,
    xray: lift,
    conduits: range(p, 0.59, 0.655),
    pipes: range(p, 0.615, 0.67),
    paint: range(p, 0.71, 0.775),
    finish: range(p, 0.745, 0.805),
    garden: range(p, 0.785, 0.84),
    lights: range(p, 0.875, 0.95),
  };
}

const KEYS = [
  [0.0, [0.01, 41, 6.5], [0, 0, 1.2]],
  [0.07, [0.01, 37, 10], [0, 0, 1]],
  [0.16, [16, 12, 19], [0, 0.3, 1]],
  [0.235, [12, 9, 17], [0, 0.6, 0.5]],
  [0.33, [-16, 9, 15], [0, 1.3, 0]],
  [0.405, [-17, 11, 8], [0, 2, 0]],
  [0.48, [15, 13, -13], [0, 2.6, 0]],
  [0.555, [17, 10, 13], [0, 2.4, 0]],
  [0.63, [12, 17, 20], [0, 1.4, -0.5]],
  [0.7, [8, 11, 17], [0, 1.6, 0]],
  [0.775, [11, 5, 15], [0, 2, 0.5]],
  [0.845, [4, 3.4, 15], [-0.5, 2, 1.5]],
  [0.93, [-14, 7, 19], [0.5, 1.8, 0]],
  [1.0, [-18, 9.5, 23.5], [1, 1.4, -1]],
];

const GrainShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.028 }, uVig: { value: 0.14 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uGrain, uVig; varying vec2 vUv;
    float rand(vec2 co){ return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      c.rgb += (rand(vUv * 1000.0 + uTime) - 0.5) * uGrain;
      float d = distance(vUv, vec2(0.5));
      c.rgb *= mix(1.0, smoothstep(0.95, 0.3, d), uVig);
      gl_FragColor = c;
    }`,
};

export async function initStory({ canvas, labelsEl, quality, reduced, onFrame }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(quality.dpr);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const bg = new THREE.Color(STUDIO);
  scene.background = bg;
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 400);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  // The photographed landscape, projected so its ground meets the site.
  let landscape = null;
  landscapeBackdrop(quality.small).then((map) => {
    landscape = new GroundedSkybox(map, 2.4, 140);
    landscape.position.y = 2.4 - 0.04;
    scene.add(landscape);
  });
  landscapeEnv(renderer).then((env) => { scene.environment = env; });

  const key = new THREE.DirectionalLight('#fff4e6', 2.6);
  key.position.set(-14, 26, 16);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(quality.shadow);
  key.shadow.radius = 5;
  key.shadow.blurSamples = 12;
  Object.assign(key.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 90 });
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.03;
  const fill = new THREE.HemisphereLight('#ffffff', '#cdd6e0', 1.1);
  scene.add(key, fill);

  const ground = soilSite(15, 27);
  scene.add(ground);

  const kit = createKit();
  const house = buildHouse({ width: 12.4, depth: 8.4, storeys: 1, roof: 'gable', pitch: 24, finish: 'paint', stoep: true, seed: 5 }, kit);
  house.group.position.z = -0.9;
  scene.add(house.group);
  // Setting-out lines in white lime, the way they're marked on a real site.
  const planMat = new THREE.LineBasicMaterial({ color: '#fbfaf7', transparent: true, depthWrite: false });
  const plan = new THREE.LineSegments(house.planGeo, planMat);
  plan.renderOrder = 2;
  house.group.add(plan);
  const planCount = house.planGeo.attributes.position.count;

  /* post */
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  let gtao = null;
  if (quality.high) {
    gtao = new GTAOPass(scene, camera, 1, 1);
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 1;
    gtao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.5, scale: 1.2, samples: 16 });
    gtao.updatePdMaterial({ radius: 6, rings: 2, samples: 12 });
    patchOverride(gtao.normalMaterial, kit.U);
    // The sky dome is not geometry: keep it out of the AO depth pass.
    const hideSky = gtao.overrideVisibility.bind(gtao);
    gtao.overrideVisibility = () => { hideSky(); if (landscape) landscape.visible = false; };
    composer.addPass(gtao);
  }
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 0.82);
  bloom.enabled = false;
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grain = new ShaderPass(GrainShader);
  composer.addPass(grain);

  const posCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...k[1])), false, 'centripetal');
  const tgtCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...k[2])), false, 'centripetal');
  const camAt = (p, outPos, outTgt) => {
    let i = 0;
    while (i < KEYS.length - 2 && p > KEYS[i + 1][0]) i++;
    const t = clamp01((p - KEYS[i][0]) / (KEYS[i + 1][0] - KEYS[i][0]));
    const s = t * t * (3 - 2 * t) * 0.35 + t * 0.65;
    const u = (i + s) / (KEYS.length - 1);
    posCurve.getPoint(u, outPos);
    tgtCurve.getPoint(u, outTgt);
  };

  /* plan labels */
  const mk = (cls, text) => { const el = document.createElement('div'); el.className = cls; el.textContent = text; labelsEl.appendChild(el); return el; };
  const planLabels = [
    ...house.labels.dims.map((d) => ({ p: d.p.clone().add(house.group.position), el: mk('lbl lbl-dim' + (d.vertical ? ' is-v' : ''), d.text) })),
    ...house.labels.rooms.map((r) => ({ p: r.p.clone().add(house.group.position), el: mk('lbl lbl-room', r.text) })),
  ];

  /* sizing */
  let W = 1, H = 1, aspect = 1;
  const resize = () => {
    W = canvas.clientWidth; H = canvas.clientHeight; aspect = W / H;
    renderer.setSize(W, H, false);
    composer.setSize(W, H);
    if (gtao) gtao.setSize(W * quality.dpr, H * quality.dpr);
    bloom.resolution.set(W * quality.bloom, H * quality.bloom);
    camera.aspect = aspect;
    camera.fov = aspect < 0.8 ? 44 : aspect < 1.2 ? 38 : 32;
    if (aspect >= 1.15 && W >= 900) camera.setViewOffset(W, H, -W * 0.17, 0, W, H);
    else if (aspect < 0.9) camera.setViewOffset(W, H, 0, H * 0.2, W, H);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  /* frame */
  const pos = new THREE.Vector3(), tgt = new THREE.Vector3(), v = new THREE.Vector3();
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', (e) => { pointer.x = e.clientX / innerWidth - 0.5; pointer.y = e.clientY / innerHeight - 0.5; }, { passive: true });
  const cStudio = new THREE.Color(STUDIO), cNight = new THREE.Color(NIGHT);
  const fillDay = new THREE.Color('#ffffff'), fillNight = new THREE.Color('#4f7fb8');
  const groundDay = new THREE.Color('#cdd6e0');

  let progress = 0, shown = 0, introT = reduced ? 1 : 0, last = performance.now(), active = true, running = false, time = 0;

  const frame = (now) => {
    running = active;
    if (!active) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    shown = reduced ? progress : shown + (progress - shown) * (1 - Math.exp(-dt * 5.5));
    if (Math.abs(progress - shown) < 1e-5) shown = progress;
    introT = Math.min(1, introT + dt / 2.4);
    const p = shown;
    const st = stateAt(p);
    applyState(house, st, kit);

    const planOpacity = 0.85 * (1 - range(p, 0.26, 0.31));
    plan.visible = planOpacity > 0.01;
    planMat.opacity = planOpacity;
    plan.geometry.setDrawRange(0, Math.floor(planCount * ease(introT) / 2) * 2);

    // Studio lights down, model lights up.
    const night = ease(range(p, 0.835, 0.93));
    bg.copy(cStudio).lerp(cNight, night);
    if (landscape) landscape.material.color.setScalar(THREE.MathUtils.lerp(1, 0.06, night));
    key.intensity = THREE.MathUtils.lerp(2.6, 0.15, night);
    fill.intensity = THREE.MathUtils.lerp(1.1, 0.35, night);
    fill.color.copy(fillDay).lerp(fillNight, night);
    fill.groundColor.copy(groundDay).lerp(cNight, night);
    scene.environmentIntensity = THREE.MathUtils.lerp(0.55, 0.12, night);
    bloom.enabled = st.lights > 0.02;
    bloom.strength = st.lights * 0.7;
    if (gtao) gtao.blendIntensity = 1 - st.xray * 0.7;
    grain.uniforms.uTime.value = reduced ? 0 : time % 10;

    camAt(p, pos, tgt);
    if (aspect < 1) pos.sub(tgt).multiplyScalar(1 + (1 - aspect) * 1.15).add(tgt);
    pointer.sx += (pointer.x - pointer.sx) * 0.05;
    pointer.sy += (pointer.y - pointer.sy) * 0.05;
    if (!reduced) {
      const heroSwing = (1 - range(p, 0, 0.08)) * Math.sin(now * 0.00012) * 0.18;
      v.copy(pos).sub(tgt).applyAxisAngle(THREE.Object3D.DEFAULT_UP, heroSwing - pointer.sx * 0.12);
      pos.copy(tgt).add(v);
      pos.y += pointer.sy * 1.2;
    }
    camera.position.copy(pos);
    camera.lookAt(tgt);
    camera.updateMatrixWorld();

    composer.render();

    const op = clamp01((introT - 0.7) * 4) * planOpacity;
    planLabels.forEach((l) => {
      if (op <= 0.01) { if (l.on) { l.el.style.opacity = 0; l.on = false; } return; }
      v.copy(l.p).project(camera);
      l.el.style.transform = `translate3d(${((v.x + 1) / 2) * W}px,${((1 - v.y) / 2) * H}px,0)`;
      l.el.style.opacity = op;
      l.on = true;
    });

    onFrame && onFrame(p, st);
  };

  new IntersectionObserver(([e]) => {
    active = e.isIntersecting && !document.hidden;
    if (active && !running) { last = performance.now(); requestAnimationFrame(frame); }
  }).observe(canvas);
  document.addEventListener('visibilitychange', () => {
    active = !document.hidden && canvas.getBoundingClientRect().bottom > 0;
    if (active && !running) { last = performance.now(); requestAnimationFrame(frame); }
  });

  // Compile every state up front so the first scroll doesn't stutter.
  applyState(house, { found: 1, slab: 1, walls: 1, trusses: 1, sheets: 1, lift: 0, xray: 0.5, conduits: 1, pipes: 1, paint: 1, finish: 1, garden: 1, lights: 1 }, kit);
  bloom.enabled = true;
  await renderer.compileAsync(scene, camera);
  house.parts.blocks.material = kit.mats.blockGhost;
  await renderer.compileAsync(scene, camera);
  composer.render();
  bloom.enabled = false;

  return {
    setProgress(p) { progress = p; },
    stats: house.stats,
    start() { last = performance.now(); if (!running) requestAnimationFrame(frame); },
  };
}
