import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createKit, buildHouse, applyState, disposeHouse, soilSite, clamp01 } from './house.js';
import { studioEnv } from './textures.js';

const WA = 'https://wa.me/26622320101?text=';
const range = (t, a, b) => clamp01((t - a) / (b - a));
// Decimal point, thin space between thousands: 1 953 blocks, 12.4 m.
const nf = (d) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const int = (n) => nf(0).format(Math.ceil(n - 1e-9)).replace(/,/g, ' ');
const dec = (n) => nf(1).format(Math.ceil(n * 10 - 1e-9) / 10).replace(/,/g, ' ');
const m = (n) => `${dec(n)} m`;
const ROOF_NAME = { gable: 'pitched roof', mono: 'mono-pitch roof', flat: 'flat concrete roof' };

/* ---------------- rates ----------------
   Concrete, 25 MPa with 19 mm stone, per m³: 7 bags cement, 0.65 m³ sand, 0.65 m³ stone.
   Class II mortar, 1 bag : 200 L sand, per m³: 5.5 bags cement, 1.1 m³ sand.
   Plaster, 1 bag : 150 L sand, per m³: 7 bags cement, 1.05 m³ sand.
   Mortar per m² of wall, full bedding: 0.02 m³ for 190 mm block, 0.012 m³ for 90 mm.
   Plaster 15 mm thick, plus 15 % for dubbing out.
   Paint: 2 coats at 8 m²/L outside, 9 m²/L inside. Sealer 6 m²/L.
   Waste: 5 % on blocks and concrete, 10 % on mortar, plaster, battens and paint. */
const R = {
  concBags: 7, concSand: 0.65, concStone: 0.65,
  mortBags: 5.5, mortSand: 1.1,
  plasBags: 7, plasSand: 1.05,
  mortExt: 0.02, mortInt: 0.012,
  plaster: 0.015 * 1.15,
  wasteBlock: 1.05, wasteConc: 1.05, wasteMort: 1.1,
};

// Group lengths into "count × length" notes, rounded up to the stock step.
const lengths = (list, step) => {
  const map = new Map();
  for (const l of list) {
    const k = Math.ceil(l / step - 1e-6) * step;
    map.set(k, (map.get(k) || 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[0] - a[0]).map(([k, c]) => `${c} × ${dec(k)} m`).join(' · ');
};

export function estimate(stats, spec) {
  const s = stats;
  const painted = spec.finish === 'paint';
  const conc = s.concreteM3 * R.wasteConc;
  const mortar = (s.extArea * R.mortExt + s.intArea * R.mortInt) * R.wasteMort;
  const plasterArea = (painted ? s.extArea * 2 : s.extArea) + s.intArea * 2;
  const plaster = plasterArea * R.plaster * R.wasteMort;
  const bagsConc = conc * R.concBags, bagsMort = mortar * R.mortBags, bagsPlas = plaster * R.plasBags;
  const slabArea = s.slabArea + s.stoepArea;

  const groups = [];
  groups.push(['Concrete and foundations', [
    ['Cement, 50 kg', `${int(bagsConc + bagsMort + bagsPlas)} bags`, `${int(bagsConc)} concrete · ${int(bagsMort)} mortar · ${int(bagsPlas)} plaster`],
    ['19 mm stone', `${dec(conc * R.concStone)} m³`, `${dec(conc)} m³ of 25 MPa concrete`],
    ['Concrete sand', `${dec(conc * R.concSand)} m³`, null],
    ['Building and plaster sand', `${dec(mortar * R.mortSand + plaster * R.plasSand)} m³`, null],
    ['Y12 rebar, 6 m', `${int((s.footingRun * 2 * 1.1) / 6)} bars`, `2 bars along ${m(s.footingRun)} of strip footing`],
    ['Ref 193 mesh, 6 × 2.4 m', `${int(slabArea / 12.5)} sheets`, `${dec(slabArea)} m² surface bed`],
    ['250 µm DPM', `${int(slabArea * 1.15)} m²`, 'with laps and upstands'],
  ]]);
  groups.push(['Walls', [
    ['Blocks, 390 × 190 × 190', int(s.extBlocks * R.wasteBlock), `${int(s.extBlocks)} in the model, plus 5 %`],
    ['Blocks, 390 × 190 × 90', int(s.intBlocks * R.wasteBlock), `${int(s.intBlocks)} in the model, plus 5 %`],
    ['Brickforce, 20 m rolls', int((s.brickforceRun * 1.05) / 20), 'every fourth course'],
    ['Precast lintels', int(s.lintels.length), lengths(s.lintels, 0.3)],
  ]]);
  if (spec.roof === 'flat') {
    groups.push(['Roof', [
      ['Torch-on membrane, 10 m²', `${int((s.flatRoofArea * 1.15) / 10)} rolls`, `${dec(s.flatRoofArea)} m² of roof slab`],
    ]]);
  } else {
    const ibr = s.sheetLens;
    groups.push(['Roof', [
      ['Timber trusses', int(s.trusses), spec.roof === 'gable' ? 'at about 1 050 mm centres, 24° pitch' : 'mono-pitch rafters, 9° fall'],
      ['IBR sheeting, 0.5 mm', `${int(ibr.length)} sheets`, lengths(ibr, 0.1)],
      ['Battens, 38 × 38', m(s.battenRun * 1.1), `${int((s.battenRun * 1.1) / 6.6)} lengths of 6.6 m`],
      ['Roof screws', int(Math.ceil((s.roofArea * 6) / 50) * 50), '6 per m²'],
      s.ridge ? ['Ridge capping', m(s.ridge), `${int(s.ridge / 1.8)} pieces of 1.8 m`] : null,
      ['Fascia board', m(s.fasciaRun), null],
    ].filter(Boolean)]);
  }
  const ops = s.openings;
  const group = (list, fmt) => {
    const map = new Map();
    for (const o of list) { const k = fmt(o); map.set(k, (map.get(k) || 0) + 1); }
    return [...map.entries()].map(([k, c]) => `${c} at ${k}`).join(' · ');
  };
  const wins = ops.filter((o) => o.kind === 'window');
  const doors = ops.filter((o) => o.kind !== 'window');
  groups.push(['Windows and doors', [
    ['Windows', int(wins.length), group(wins, (o) => `${dec(o.w)} × ${dec(o.h)} m`)],
    ['Doors', int(doors.length), group(doors, (o) => (o.kind === 'slider' ? `${dec(o.w)} m, sliding` : o.kind === 'idoor' ? `${dec(o.w)} m, interior` : `${dec(o.w)} m, exterior`))],
  ]]);
  const intFaces = s.intArea * 2 + s.extArea;
  const extL = painted ? (s.extArea * 2) / 8 * 1.1 : (s.extArea / 6) * 1.1;
  const intL = (intFaces * 2) / 9 * 1.1;
  groups.push(['Finishes', [
    [painted ? 'Exterior paint' : 'Masonry sealer', `${int(extL / 20)} × 20 L`, `${dec(s.extArea)} m², ${painted ? 'two coats' : 'one coat'}`],
    ['Interior paint', `${int(intL / 20)} × 20 L`, `${dec(intFaces)} m² of plastered wall, two coats`],
  ]]);
  return groups;
}

// The build plays out over BUILD_S seconds whenever a choice changes shape.
const BUILD_S = 2.6;
const stateAt = (t) => ({
  found: range(t, 0, 0.1), slab: range(t, 0.08, 0.16), walls: range(t, 0.14, 0.56),
  trusses: range(t, 0.52, 0.68), sheets: range(t, 0.64, 0.8), lift: 0, xray: 0, conduits: 0, pipes: 0,
  paint: range(t, 0.76, 0.92), finish: range(t, 0.84, 0.97), garden: range(t, 0.9, 1), lights: 0,
});

export async function initPlanner({ quality, reduced }) {
  const canvas = document.getElementById('planCanvas');
  const form = document.getElementById('planForm');
  const listEl = document.getElementById('estimate');
  const areaEl = document.getElementById('estArea');
  const sendEl = document.getElementById('planSend');
  const dimsEl = document.getElementById('planDims');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(quality.dpr);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;

  const key = new THREE.DirectionalLight('#fff4e6', 2.6);
  key.position.set(-14, 24, 16);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(quality.shadow);
  key.shadow.radius = 4;
  key.shadow.blurSamples = 10;
  Object.assign(key.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 80 });
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.03;
  scene.add(key, new THREE.HemisphereLight('#ffffff', '#cdd6e0', 1.1));

  // The house stands on a disc of red soil that fades into the panel.
  scene.add(soilSite(11, 17));
  studioEnv(renderer).then((env) => { scene.environment = env; });

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 400);
  camera.position.set(-22, 16, 26);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.enableZoom = false; // never steal the page's scroll wheel
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 1.3;
  controls.autoRotate = !reduced;
  controls.autoRotateSpeed = 0.5;
  controls.target.set(0, 1.8, 0);
  controls.addEventListener('start', () => { controls.autoRotate = false; });

  const kit = createKit();
  let house = null, spec = null, t = 1, dist = 34, wantDist = 34;

  const read = () => {
    const f = new FormData(form);
    return {
      width: +f.get('width'), depth: +f.get('depth'), storeys: +f.get('storeys'),
      roof: f.get('roof'), pitch: 24, finish: f.get('walls'), stoep: f.get('stoep') === 'on', seed: 5,
    };
  };

  const fitDist = () => {
    if (!spec) return;
    const base = 16 + Math.max(spec.width, spec.depth + (spec.stoep ? 2.6 : 0)) * 1.35 + (spec.storeys - 1) * 4;
    wantDist = base * Math.max(1, Math.pow(1.3 / camera.aspect, 0.85));
  };

  const rebuild = (animate) => {
    spec = read();
    if (house) disposeHouse(house);
    house = buildHouse(spec, kit);
    house.group.position.z = -(house.dims.stoepDepth / 2);
    scene.add(house.group);
    t = animate && !reduced ? 0 : 1;
    applyState(house, stateAt(t), kit);
    controls.target.y = house.dims.wallTop * 0.42;
    fitDist();
    render();
  };

  /* ---------- the list ---------- */
  const prev = new Map();
  const render = () => {
    const groups = estimate(house.stats, spec);
    listEl.innerHTML = groups.map(([title, rows]) => `
      <div class="est-group">
        <h3>${title}</h3>
        <dl>${rows.map(([k, v, note]) => {
          const changed = prev.has(k) && prev.get(k) !== v;
          prev.set(k, v);
          return `<div><dt>${k}${note ? `<small>${note}</small>` : ''}</dt><dd${changed ? ' class="bump"' : ''}>${v}</dd></div>`;
        }).join('')}</dl>
      </div>`).join('');
    const storeyTxt = spec.storeys === 1 ? 'single storey' : 'double storey';
    areaEl.textContent = `${int(house.stats.floorArea)} m² floor area`;
    dimsEl.textContent = `${dec(spec.width)} × ${dec(spec.depth)} m, ${storeyTxt}`;

    const msg = [
      "Hi Budget Hardware, I'm planning a house and would like a quote for these materials.",
      '',
      `House: ${dec(spec.width)} × ${dec(spec.depth)} m, ${storeyTxt}, ${ROOF_NAME[spec.roof]}${spec.stoep ? ', covered stoep' : ''}, ${spec.finish === 'paint' ? 'plastered and painted' : 'face sandstone'}.`,
      ...groups.flatMap(([title, rows]) => ['', `${title}:`, ...rows.map(([k, v, note]) => `- ${k}: ${v}${note && /×/.test(note) ? ` (${note})` : ''}`)]),
    ].join('\n').replace(/ /g, ' ');
    sendEl.href = WA + encodeURIComponent(msg);
  };

  /* ---------- controls ---------- */
  const fillRange = (el) => el.style.setProperty('--fill', `${((el.value - el.min) / (el.max - el.min)) * 100}%`);
  let pending = false;
  form.addEventListener('input', (e) => {
    const el = e.target;
    if (el.type !== 'range') return;
    fillRange(el);
    document.getElementById(el.id === 'pWidth' ? 'oWidth' : 'oDepth').textContent = `${dec(+el.value)} m`;
    if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; rebuild(false); }); }
  });
  form.addEventListener('change', (e) => { if (e.target.type !== 'range') rebuild(true); });
  form.querySelectorAll('input[type="range"]').forEach(fillRange);

  /* ---------- loop ---------- */
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    fitDist();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  rebuild(false);
  await renderer.compileAsync(scene, camera);
  t = reduced ? 1 : 0;

  let active = false, running = false, last = performance.now();
  const v = new THREE.Vector3();
  const frame = (now) => {
    running = active;
    if (!active) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (t < 1) { t = Math.min(1, t + dt / BUILD_S); applyState(house, stateAt(t), kit); }
    dist += (wantDist - dist) * (1 - Math.exp(-dt * 3));
    v.subVectors(camera.position, controls.target).setLength(dist);
    camera.position.copy(controls.target).add(v);
    controls.update(dt);
    renderer.render(scene, camera);
  };
  new IntersectionObserver(([e]) => {
    active = e.isIntersecting;
    if (active && !running) { last = performance.now(); requestAnimationFrame(frame); }
  }).observe(canvas);
}
