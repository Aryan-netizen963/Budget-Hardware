import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { tex, set, studioEnv, glowTexture, makeRng } from './textures.js';

// One hero object per department, all modelled in code.

// Raw materials: steel, copper, pine, concrete block, PVC. The brand's light
// blue appears only where a product would carry paint or a label.
const PINE = new THREE.Color(1.9, 1.62, 1.22);
const M = {
  steel: () => new THREE.MeshStandardMaterial({ color: '#cfd2d6', metalness: 1, roughness: 0.26 }),
  darkSteel: () => new THREE.MeshStandardMaterial({ color: '#3b3f45', metalness: 1, roughness: 0.38 }),
  copper: () => new THREE.MeshStandardMaterial({ color: '#c97d50', metalness: 1, roughness: 0.3 }),
  brass: () => new THREE.MeshStandardMaterial({ color: '#b8964f', metalness: 1, roughness: 0.34 }),
  blue: () => new THREE.MeshStandardMaterial({ color: '#5cb7ff', roughness: 0.4 }),
  pine: () => new THREE.MeshStandardMaterial({ ...set('fine_grained_wood', { rotate: Math.PI / 2 }), color: PINE, roughness: 1 }),
};

function sawBlade() {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  const N = 36;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 0.62) / N) * Math.PI * 2, a2 = ((i + 1) / N) * Math.PI * 2;
    const p = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
    if (i === 0) shape.moveTo(...p(1.0, a0));
    shape.lineTo(...p(1.12, a1));
    shape.lineTo(...p(1.0, a1 + 0.012));
    shape.lineTo(...p(1.0, a2));
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.13, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  // Expansion slots.
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.3;
    const slot = new THREE.Path();
    const r0 = 0.62, r1 = 0.86, w = 0.018;
    const c = Math.cos(a), s = Math.sin(a), nx = -s * w, ny = c * w;
    slot.moveTo(c * r0 + nx, s * r0 + ny); slot.lineTo(c * r1 + nx, s * r1 + ny);
    slot.lineTo(c * r1 - nx, s * r1 - ny); slot.lineTo(c * r0 - nx, s * r0 - ny);
    shape.holes.push(slot);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1, curveSegments: 48 });
  geo.center();
  g.add(new THREE.Mesh(geo, M.steel()));
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 64), M.darkSteel());
  hub.rotation.x = Math.PI / 2;
  g.add(hub);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.014, 8, 96), M.blue());
  ring.position.z = 0.02;
  g.add(ring);
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 6), M.steel());
  nut.rotation.x = Math.PI / 2;
  g.add(nut);
  g.rotation.set(-0.35, 0.5, 0);
  g.userData.spin = (o, dt) => { o.children.forEach((c) => { c.rotation.z -= dt * 1.4; }); };
  return g;
}

function blockPallet() {
  const g = new THREE.Group();
  const rnd = makeRng(4);
  const wood = M.pine();
  for (let i = 0; i < 5; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.04, 0.22), wood);
    s.position.set(0, -0.5, -0.8 + i * 0.4);
    g.add(s);
  }
  for (const z of [-0.7, 0, 0.7]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.12), wood);
    r.position.set(0, -0.59, z);
    g.add(r);
  }
  const mat = new THREE.MeshStandardMaterial({ map: tex('granular_concrete_diff', { repeat: [1.4, 1.4] }), normalMap: tex('granular_concrete_nor', { srgb: false, repeat: [1.4, 1.4] }), color: new THREE.Color(1.25, 1.27, 1.3), roughness: 0.95 });
  // A hollow concrete block: two cores through its height.
  const outline = new THREE.Shape();
  outline.moveTo(-0.39, -0.19); outline.lineTo(0.39, -0.19); outline.lineTo(0.39, 0.19); outline.lineTo(-0.39, 0.19); outline.closePath();
  for (const cx of [-0.185, 0.185]) {
    const core = new THREE.Path();
    core.moveTo(cx - 0.13, -0.11); core.lineTo(cx - 0.13, 0.11); core.lineTo(cx + 0.13, 0.11); core.lineTo(cx + 0.13, -0.11); core.closePath();
    outline.holes.push(core);
  }
  const geo = new THREE.ExtrudeGeometry(outline, { depth: 0.37, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -0.185, 0);
  const inst = new THREE.InstancedMesh(geo, mat, 18);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  const pal = ['#ffffff', '#f2f0ec', '#e8e6e1', '#f7f5f1'];
  let k = 0;
  for (let y = 0; y < 3; y++) {
    for (let a = 0; a < 2; a++) for (let b = 0; b < 3; b++) {
      const rot = y % 2 ? Math.PI / 2 : 0;
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rot);
      const p = y % 2 ? new THREE.Vector3(-0.4 + a * 0.8 - 0.0, 0, -0.4 + b * 0.4) : new THREE.Vector3(-0.4 + a * 0.8, 0, -0.4 + b * 0.4);
      if (y % 2) p.set(-0.4 + b * 0.4, 0, -0.4 + a * 0.8);
      p.y = -0.29 + y * 0.39;
      m4.compose(p, q, new THREE.Vector3(1, 1, 1));
      inst.setMatrixAt(k, m4);
      inst.setColorAt(k, c.set(pal[(rnd() * pal.length) | 0]).offsetHSL(0, 0, (rnd() - 0.5) * 0.05));
      k++;
    }
  }
  g.add(inst);
  const bag = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.95, 0.24, 4, 0.1), new THREE.MeshStandardMaterial({ color: '#d9d0bf', roughness: 0.92 }));
  bag.position.set(1.05, -0.1, 0.25);
  bag.rotation.set(0, -0.4, -0.18);
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.2, 0.25), M.blue());
  band.position.y = 0.12;
  bag.add(band);
  g.add(bag);
  g.scale.setScalar(0.95);
  g.rotation.set(0.25, -0.6, 0);
  return g;
}

function cableDrum() {
  const g = new THREE.Group();
  const wood = M.pine();
  for (const x of [-0.45, 0.45]) {
    const f = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.07, 64), wood);
    f.rotation.z = Math.PI / 2;
    f.position.x = x;
    g.add(f);
  }
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.86, 32), wood);
  core.rotation.z = Math.PI / 2;
  g.add(core);
  const blue = new THREE.MeshStandardMaterial({ color: '#1d1f22', roughness: 0.42 });
  const red = new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.38 });
  for (let layer = 0; layer < 5; layer++) {
    for (let i = 0; i < 10; i++) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(0.42 + layer * 0.09, 0.042, 10, 64), layer === 4 ? red : blue);
      t.rotation.y = Math.PI / 2;
      t.position.x = -0.38 + i * 0.085 + (layer % 2) * 0.04;
      g.add(t);
    }
  }
  const tail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.1, 0.82, 0), new THREE.Vector3(0.2, 1.05, 0.5), new THREE.Vector3(0.0, 0.7, 1.1), new THREE.Vector3(-0.3, 0.1, 1.3),
  ]), 40, 0.042, 10), red);
  g.add(tail);
  const copper = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 12), M.copper());
  copper.position.set(-0.31, 0.04, 1.33);
  copper.rotation.x = Math.PI / 2.4;
  g.add(copper);
  g.rotation.set(0.2, 0.7, 0);
  return g;
}

function pipework() {
  const g = new THREE.Group();
  const cu = M.copper();
  const path = new THREE.CurvePath();
  const pts = [[-1.2, -0.7, 0], [-0.2, -0.7, 0], [-0.2, 0.5, 0], [0.9, 0.5, 0], [0.9, 0.5, -0.9]].map((p) => new THREE.Vector3(...p));
  for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
  const tube = new THREE.Mesh(new THREE.TubeGeometry(path, 200, 0.075, 20, false), cu);
  g.add(tube);
  // Elbows and couplings at each joint.
  pts.slice(1, -1).forEach((p) => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16), cu);
    s.position.copy(p);
    g.add(s);
  });
  const coupling = (p, axis) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 24), cu);
    c.position.copy(p);
    if (axis === 'x') c.rotation.z = Math.PI / 2;
    if (axis === 'z') c.rotation.x = Math.PI / 2;
    g.add(c);
  };
  coupling(new THREE.Vector3(-0.8, -0.7, 0), 'x');
  coupling(new THREE.Vector3(0.35, 0.5, 0), 'x');
  // Tee with a branch.
  const tee = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(-0.2, -0.1, 0), new THREE.Vector3(-0.2, -0.1, 0.8)), 8, 0.075, 20), cu);
  g.add(tee);
  coupling(new THREE.Vector3(-0.2, -0.1, 0), 'y');
  // Gate valve with a handwheel.
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.3, 24), M.brass());
  body.rotation.x = Math.PI / 2;
  body.position.set(-0.2, -0.1, 0.62);
  g.add(body);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.35, 12), M.steel());
  stem.position.set(-0.2, 0.12, 0.62);
  g.add(stem);
  const wheel = new THREE.Group();
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 12, 48), M.blue()));
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.03), M.blue());
    sp.rotation.z = (i / 3) * Math.PI;
    wheel.add(sp);
  }
  wheel.rotation.x = Math.PI / 2;
  wheel.position.set(-0.2, 0.3, 0.62);
  g.add(wheel);
  g.rotation.set(0.3, -0.5, 0);
  g.userData.spin = (o, dt) => { wheel.rotation.z += dt * 0.9; };
  return g;
}

function paintTin() {
  const g = new THREE.Group();
  const tin = new THREE.MeshStandardMaterial({ color: '#cfd2d6', metalness: 1, roughness: 0.3, side: THREE.DoubleSide });
  const prof = [[0, -0.75], [0.62, -0.75], [0.66, -0.72], [0.66, 0.6], [0.69, 0.64], [0.69, 0.7], [0.62, 0.7], [0.62, 0.62]].map(([x, y]) => new THREE.Vector2(x, y));
  g.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 64), tin));
  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.665, 0.665, 0.9, 64, 1, true), M.blue());
  label.position.y = -0.08;
  g.add(label);
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.668, 0.668, 0.08, 64, 1, true), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 }));
  stripe.position.y = 0.2;
  g.add(stripe);
  const paint = new THREE.Mesh(new THREE.CircleGeometry(0.62, 64), new THREE.MeshStandardMaterial({ color: '#f4f3ef', roughness: 0.08 }));
  paint.rotation.x = -Math.PI / 2;
  paint.position.y = 0.6;
  g.add(paint);
  // A drip over the rim.
  const drip = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.4, 6, 12), paint.material);
  drip.position.set(0.665, 0.42, 0.12);
  g.add(drip);
  const arc = new THREE.EllipseCurve(0, 0, 0.68, 0.6, 0, Math.PI).getPoints(40).map((p) => new THREE.Vector3(p.x, p.y + 0.55, 0));
  const handle = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc), 60, 0.018, 8), M.steel());
  handle.rotation.x = -0.4;
  g.add(handle);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 0.04, 64), tin);
  lid.position.set(-0.55, -0.73, 0.95);
  lid.rotation.set(0, 0, 0);
  g.add(lid);
  g.rotation.set(0.5, 0.4, 0);
  g.scale.setScalar(1.02);
  return g;
}

function hardHat() {
  const g = new THREE.Group();
  const yellow = new THREE.MeshStandardMaterial({ color: '#f6f6f4', roughness: 0.22 });
  const prof = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * (Math.PI / 2);
    prof.push(new THREE.Vector2(Math.sin(a) * 0.82, Math.cos(a) * 0.78 + 0.02));
  }
  prof.push(new THREE.Vector2(0.84, 0.0), new THREE.Vector2(0.86, -0.04));
  const shell = new THREE.Mesh(new THREE.LatheGeometry(prof, 72), yellow);
  shell.material.side = THREE.DoubleSide;
  g.add(shell);
  // Brim: wider at the front.
  const brimShape = new THREE.Shape();
  brimShape.absellipse(0, 0.14, 0.93, 1.06, 0, Math.PI * 2);
  const hole = new THREE.Path();
  hole.absellipse(0, 0, 0.8, 0.8, 0, Math.PI * 2, true);
  brimShape.holes.push(hole);
  const brim = new THREE.Mesh(new THREE.ExtrudeGeometry(brimShape, { depth: 0.04, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 64 }), yellow);
  brim.rotation.x = Math.PI / 2;
  brim.position.y = 0.0;
  g.add(brim);
  const ridge = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.045, 12, 64, Math.PI), yellow);
  ridge.rotation.y = Math.PI / 2;
  ridge.position.y = 0.02;
  ridge.scale.y = 0.98;
  g.add(ridge);
  const strip = new THREE.Mesh(new THREE.CylinderGeometry(0.825, 0.83, 0.08, 72, 1, true), new THREE.MeshStandardMaterial({ color: '#c9cdd2', metalness: 0.9, roughness: 0.18 }));
  strip.position.y = 0.12;
  g.add(strip);
  g.position.y = -0.3;
  g.rotation.set(0.32, -0.5, 0.06);
  const wrap = new THREE.Group();
  wrap.add(g);
  return wrap;
}

const MAKERS = { tools: sawBlade, build: blockPallet, elec: cableDrum, plumb: pipework, paint: paintTin, safety: hardHat };

export async function initRange({ quality, reduced }) {
  const canvas = document.getElementById('rangeCanvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(quality.dpr);
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.8;
  studioEnv(renderer).then((env) => { scene.environment = env; });
  const key = new THREE.DirectionalLight('#ffffff', 2.2);
  key.position.set(-3, 5, 4);
  const rim = new THREE.DirectionalLight('#dcefff', 1.4);
  rim.position.set(4, 2, -4);
  scene.add(key, rim, new THREE.HemisphereLight('#ffffff', '#b9c6d3', 0.9));
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshBasicMaterial({ map: glowTexture(), color: '#0d2034', transparent: true, opacity: 0.22, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -1.25;
  scene.add(shadow);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0.5, 6.4);
  camera.lookAt(0, -0.05, 0);

  const stand = new THREE.Group();
  scene.add(stand);
  const cache = {};
  const get = (k) => (cache[k] ||= MAKERS[k]());

  let current = null, incoming = null, swapT = 1;
  const settle = () => {
    stand.remove(current);
    current.scale.setScalar(1);
    current.rotation.y = 0;
    current = incoming;
    current.scale.setScalar(1);
    incoming = null;
  };
  const show = (k) => {
    const obj = get(k);
    if (incoming) settle();
    if (obj === current) return;
    if (!current) { current = obj; stand.add(obj); return; }
    incoming = obj;
    swapT = 0;
    obj.scale.setScalar(0.0001);
    stand.add(obj);
  };
  show('tools');
  document.addEventListener('range:select', (e) => show(e.detail));

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  // Pointer tilts the stand a little.
  const tilt = { x: 0, y: 0, sx: 0, sy: 0 };
  canvas.parentElement.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    tilt.x = (e.clientX - r.left) / r.width - 0.5;
    tilt.y = (e.clientY - r.top) / r.height - 0.5;
  });
  canvas.parentElement.addEventListener('pointerleave', () => { tilt.x = tilt.y = 0; });

  // Warm every object's shaders up front so switching never stutters.
  Object.keys(MAKERS).forEach((k) => { const o = get(k); if (o !== current) { stand.add(o); o.visible = true; } });
  await renderer.compileAsync(scene, camera);
  Object.keys(MAKERS).forEach((k) => { const o = get(k); if (o !== current) stand.remove(o); });

  const easeBack = (t) => { const c = 1.5; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
  let active = false, running = false, last = performance.now(), time = 0;
  const frame = (now) => {
    running = active;
    if (!active) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    if (incoming) {
      swapT = Math.min(1, swapT + dt / 0.75);
      const out = Math.min(1, swapT * 2.2);
      current.scale.setScalar(Math.max(0.0001, 1 - out * out));
      current.rotation.y += dt * 6 * (1 - out);
      if (swapT > 0.3) incoming.scale.setScalar(Math.max(0.0001, easeBack((swapT - 0.3) / 0.7)));
      if (swapT >= 1) settle();
    }
    if (!reduced) {
      stand.rotation.y += dt * 0.35;
      stand.position.y = Math.sin(time * 1.2) * 0.05;
      [current, incoming].forEach((o) => o && o.userData.spin && o.userData.spin(o, dt));
    }
    tilt.sx += (tilt.x - tilt.sx) * 0.06;
    tilt.sy += (tilt.y - tilt.sy) * 0.06;
    stand.rotation.x = tilt.sy * 0.35;
    stand.rotation.z = -tilt.sx * 0.15;
    shadow.scale.setScalar(1 - stand.position.y * 0.6);
    renderer.render(scene, camera);
  };
  new IntersectionObserver(([e]) => {
    active = e.isIntersecting;
    if (active && !running) { last = performance.now(); requestAnimationFrame(frame); }
  }).observe(canvas);
}
