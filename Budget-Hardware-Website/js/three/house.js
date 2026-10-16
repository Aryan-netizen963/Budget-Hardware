import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, tex, set, triplanar, glowTexture } from './textures.js';

// A house built the way a Maseru builder would: strip footings, a surface bed,
// sandstone walls laid one block at a time in running bond, timber trusses,
// IBR sheeting, then services and finishes. Every block is a real instance,
// so the materials list is counted from the model rather than guessed.

export const MOD = 0.4;        // block + joint, along the wall
export const COURSE = 0.2;     // block + joint, vertically
const T = 0.19;                // exterior wall thickness
const TI = 0.11;               // interior wall thickness
const FOOT_W = 0.6, FOOT_H = 0.16;
export const SLAB_TOP = 0.28;
const SLAB2 = 0.2;             // suspended slab between storeys
const OV = 0.5;                // eave overhang
const GOV = 0.3;               // gable overhang
const RAFTER_H = 0.114, RAFTER_W = 0.038;

const snap = (v, m = MOD) => Math.round(v / m) * m;
export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const ease = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const easeBack = (t) => { t = clamp01(t); const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
// Sequential reveal: item i of n, k items overlapping at any time.
const stagger = (p, i, n, k = 3) => clamp01((p * (n + k) - i) / k);

// Tints multiplied over the cement-block scan, so no two blocks match.
// Face stone warms the same scan to Lesotho sandstone.
const CARD = ['#eef2f6', '#e4e9ee', '#dde2e7', '#f2f5f8', '#e8ecf0'];
const STONE = ['#f6d9a8', '#ecca92', '#f8e0b4', '#e2c08a', '#f0d29e'];
const BOARD = ['#dfe3e7', '#d7dbe0', '#e4e8ec'];

/* ------------------------------------------------------------------ kit -- */

function patchBlock(mat, U, depth) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aDelay;
        attribute float aPaint;
        uniform float uBuild, uW, uPaintH, uDrop;
        ${depth ? '' : 'varying float vPainted; varying vec3 vLoc; varying vec3 vScl; varying vec3 vWP; varying vec3 vNL; varying vec2 vOff;'}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float bt = clamp((uBuild * (1.0 + uW) - aDelay) / uW, 0.0, 1.0);
        float be = 1.0 - pow(1.0 - bt, 3.0);
        float painted = aPaint * step(instanceMatrix[3][1], uPaintH);
        ${depth ? '' : `vPainted = painted;
        vLoc = position;
        vNL = normal;
        vScl = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vWP = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
        vOff = fract(instanceMatrix[3].xz * 7.13 + instanceMatrix[3].y * 3.7);`}
        transformed *= max(be, 0.0001) * (1.0 + painted * 0.005);
        transformed.y += (1.0 - be) * uDrop / length(instanceMatrix[1].xyz);`);
    if (!depth) {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform vec3 uPaintColor, uMortar;
          uniform sampler2D uBlockMap, uPlasterMap;
          varying float vPainted; varying vec3 vLoc; varying vec3 vScl; varying vec3 vWP; varying vec3 vNL; varying vec2 vOff;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          // Project the scans in world space so their scale is true on every
          // face, and draw a 10 mm mortar joint around each block face.
          vec3 an = abs(vNL);
          vec2 lp, sc, wuv;
          if (an.x > 0.5) { lp = vLoc.zy; sc = vScl.zy; wuv = vWP.zy; }
          else if (an.y > 0.5) { lp = vLoc.xz; sc = vScl.xz; wuv = vWP.xz; }
          else { lp = vLoc.xy; sc = vScl.xy; wuv = vWP.xy; }
          vec2 ed = (0.5 - abs(lp)) * sc;
          float joint = (1.0 - smoothstep(0.0028, 0.0052, min(ed.x, ed.y))) * (1.0 - vPainted);
          vec3 blk = texture2D(uBlockMap, wuv * 0.9 + vOff).rgb;
          vec3 pls = texture2D(uPlasterMap, wuv * 0.45).rgb;
          vec3 block = diffuseColor.rgb * blk * 1.45;
          block = mix(block, uMortar * (0.75 + blk * 0.45), joint);
          diffuseColor.rgb = mix(block, uPaintColor * mix(vec3(0.92), pls * 1.15, 0.45), vPainted);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.86, vPainted);`);
    }
  };
  mat.customProgramCacheKey = () => (depth ? 'block-depth' : 'block');
}

// The AO pass renders every mesh with one override material; give it the same
// block-drop so ambient occlusion only appears under blocks already laid.
export function patchOverride(mat, U) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        #ifdef USE_INSTANCING
        attribute float aDelay;
        uniform float uBuild, uW, uDrop;
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        float bt = clamp((uBuild * (1.0 + uW) - aDelay) / uW, 0.0, 1.0);
        float be = 1.0 - pow(1.0 - bt, 3.0);
        transformed *= max(be, 0.0001);
        transformed.y += (1.0 - be) * uDrop / length(instanceMatrix[1].xyz);
        #endif`);
  };
  mat.customProgramCacheKey = () => 'block-override';
}

// Pale structural pine from a darker scan: lift it in linear space.
const PINE = new THREE.Color(1.9, 1.62, 1.22);

export function createKit({ paint = '#f4f2ee' } = {}) {
  const U = {
    uBuild: { value: 1 },
    uW: { value: 0.05 },
    uDrop: { value: 1.6 },
    uPaintH: { value: -10 },
    uPaintColor: { value: new THREE.Color(paint) },
    uMortar: { value: new THREE.Color('#9d9b97') },
    uBlockMap: { value: tex('granular_concrete_diff') },
    uPlasterMap: { value: tex('plastered_wall_02_diff') },
  };
  const blockNormal = tex('granular_concrete_nor', { srgb: false });
  const block = new THREE.MeshStandardMaterial({ roughness: 0.93, normalMap: blockNormal, normalScale: new THREE.Vector2(0.7, 0.7) });
  patchBlock(block, U, false);
  const blockGhost = new THREE.MeshStandardMaterial({ roughness: 0.93, transparent: true, opacity: 0.2, depthWrite: false });
  patchBlock(blockGhost, U, false);
  const blockDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  patchBlock(blockDepth, U, true);

  const concrete = new THREE.MeshStandardMaterial({
    map: tex('granular_concrete_diff'), roughnessMap: tex('granular_concrete_rough', { srgb: false }),
    color: new THREE.Color(1.32, 1.3, 1.26), roughness: 1,
  });
  triplanar(concrete, 0.5);
  const wood = set('fine_grained_wood', { rotate: Math.PI / 2 });
  const roofSet = set('corrugated_iron_02', { repeat: [1, 3] });

  const mats = {
    block, blockGhost, blockDepth, concrete,
    timber: new THREE.MeshStandardMaterial({ ...wood, color: PINE, roughness: 1 }),
    roof: new THREE.MeshStandardMaterial({ ...roofSet, color: new THREE.Color(1.45, 1.62, 1.85), metalness: 0.45, roughness: 0.85, side: THREE.DoubleSide }),
    trim: new THREE.MeshStandardMaterial({ color: '#2b2f34', metalness: 0.6, roughness: 0.42 }),
    glass: new THREE.MeshStandardMaterial({
      color: '#9fb8c8', roughness: 0.03, metalness: 0.1, transparent: true, opacity: 0.38,
      emissive: '#ffe9c4', emissiveIntensity: 0, envMapIntensity: 1.6,
    }),
    door: new THREE.MeshStandardMaterial({ ...wood, color: new THREE.Color(1.2, 1.0, 0.8), roughness: 1 }),
    conduit: new THREE.MeshStandardMaterial({ color: '#5cb7ff', emissive: '#5cb7ff', emissiveIntensity: 0.5, roughness: 0.45 }),
    copper: new THREE.MeshStandardMaterial({ color: '#c97d50', metalness: 1, roughness: 0.32 }),
    pvc: new THREE.MeshStandardMaterial({ color: '#9aa2aa', roughness: 0.6 }),
    geyser: new THREE.MeshStandardMaterial({ color: '#f1f1ef', metalness: 0.2, roughness: 0.35 }),
    bulb: new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4e2').multiplyScalar(3) }),
    aloe: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }),
    rock: new THREE.MeshStandardMaterial({ color: '#8d8a83', roughness: 0.95 }),
    rebar: new THREE.LineBasicMaterial({ color: '#4b3a30', transparent: true }),
    pool: new THREE.MeshBasicMaterial({
      map: glowTexture(), color: '#ffe6bf', transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }),
  };
  return { U, mats };
}

export function setKitColors(kit, { paint }) {
  if (paint) kit.U.uPaintColor.value.set(paint);
}

/* ----------------------------------------------------------- geometry -- */

// A timber member from p0 to p1. Box length runs along local z, then is
// rotated about x, so members must lie in a plane of constant x.
function member(p0, p1, w = RAFTER_W, h = RAFTER_H) {
  const d = new THREE.Vector3().subVectors(p1, p0);
  const len = d.length();
  const g = new THREE.BoxGeometry(w, h, len);
  const a = Math.atan2(-d.y, d.z);
  const m = new THREE.Matrix4().makeRotationX(a);
  m.setPosition(new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5));
  g.applyMatrix4(m);
  return g;
}

function box(w, h, d, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

// IBR profile: a trapezoid rib every 190 mm.
function sheetGeometry(width, length) {
  const g = new THREE.PlaneGeometry(width, length, 60, 1);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  const ribs = width / 0.19;
  for (let i = 0; i < pos.count; i++) {
    const f = ((pos.getX(i) / width + 0.5) * ribs) % 1;
    const y = f < 0.14 ? f / 0.14 : f < 0.3 ? 1 : f < 0.44 ? 1 - (f - 0.3) / 0.14 : 0;
    pos.setY(i, y * 0.022);
  }
  g.computeVertexNormals();
  return g;
}

function aloeGeometry(rnd) {
  // Aloe polyphylla, Lesotho's spiral aloe: five ranks of leaves twisting
  // around the centre.
  const leaves = [];
  const N = 70;
  const tip = new THREE.Color('#8a6346'), base = new THREE.Color('#5f7d5c'), mid = new THREE.Color('#86a07c');
  for (let i = 0; i < N; i++) {
    const f = i / N;
    const len = 0.16 + f * 0.3;
    const g = new THREE.ConeGeometry(0.06 + f * 0.035, len, 3, 1);
    g.translate(0, len / 2, 0);
    g.scale(1, 1, 0.42);
    const col = [];
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const t = p.getY(k) / len;
      const c = base.clone().lerp(mid, Math.min(1, t * 1.6));
      if (t > 0.85) c.lerp(tip, (t - 0.85) / 0.15);
      col.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const tilt = 0.15 + f * 1.15;
    const ang = i * (Math.PI * 2 / 5 + 0.075);
    g.rotateX(tilt);
    g.rotateY(ang);
    g.translate(Math.sin(ang) * f * 0.06, 0.02 + (1 - f) * 0.1, Math.cos(ang) * f * 0.06);
    leaves.push(g);
  }
  const m = mergeGeometries(leaves);
  const s = 1 + rnd() * 0.5;
  m.scale(s, s * 0.9, s);
  return m;
}

// Rounded-corner tube along a Manhattan polyline.
function routeTube(points, radius) {
  const pts = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i === 0 || i === points.length - 1) { pts.push(p.clone()); continue; }
    const a = new THREE.Vector3().subVectors(p, points[i - 1]);
    const b = new THREE.Vector3().subVectors(points[i + 1], p);
    const r = Math.min(0.12, a.length() / 2.2, b.length() / 2.2);
    pts.push(p.clone().addScaledVector(a.normalize(), -r));
    pts.push(p.clone().addScaledVector(b.normalize(), r));
  }
  const path = new THREE.CurvePath();
  for (let i = 0; i < pts.length - 1; i++) {
    if (pts[i].distanceTo(pts[i + 1]) > 1e-4) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
  }
  let len = 0;
  for (let i = 0; i < pts.length - 1; i++) len += pts[i].distanceTo(pts[i + 1]);
  const g = new THREE.TubeGeometry(path, Math.max(8, Math.ceil(len * 14)), radius, 6, false);
  return g;
}

function subtract(intervals, voids) {
  let out = intervals;
  for (const [va, vb] of voids) {
    const next = [];
    for (const [a, b] of out) {
      if (vb <= a || va >= b) { next.push([a, b]); continue; }
      if (va > a) next.push([a, va]);
      if (vb < b) next.push([vb, b]);
    }
    out = next;
  }
  return out.filter(([a, b]) => b - a > 0.03);
}

/* -------------------------------------------------------------- house -- */

export function buildHouse(spec, kit) {
  const { mats } = kit;
  const W = spec.width, D = spec.depth, S = spec.storeys, H = spec.wallH || 2.8;
  const rnd = makeRng(spec.seed || 5);
  const roofType = spec.roof;
  const pitch = THREE.MathUtils.degToRad(roofType === 'mono' ? 9 : (spec.pitch || 24));
  const tanP = Math.tan(pitch), cosP = Math.cos(pitch);
  const base = (s) => SLAB_TOP + s * (H + SLAB2);
  const wallTop = base(S - 1) + H;
  const zPlate = D / 2 - T / 2;
  // Underside of the rafters.
  const plane = (z) => roofType === 'gable' ? wallTop + (zPlate - Math.abs(z)) * tanP
    : roofType === 'mono' ? wallTop + (zPlate - z) * tanP
    : wallTop;
  const roofUp = RAFTER_H / cosP + 0.038 + 0.012; // rafter + batten, measured vertically

  const group = new THREE.Group();
  const roofGroup = new THREE.Group();
  group.add(roofGroup);

  // Room layout, snapped to the block module.
  const xi = Math.max(-W / 2 + 3.6, snap(-W / 2 + W * 0.46));
  const xj = snap((xi + W / 2) / 2);
  const zi = snap(-D * 0.08);
  const bathOk = xj - xi >= 1.6;

  /* walls */
  const segs = [];
  const ext = (o) => segs.push(Object.assign({ ext: true, t: T, openings: [], bond: 0 }, o));
  const int = (o) => segs.push(Object.assign({ ext: false, t: TI, openings: [], bond: 1 }, o));
  ext({ name: 'front', dir: 'x', x0: -W / 2, z0: zPlate, len: W, n: [0, 1] });
  ext({ name: 'back', dir: 'x', x0: -W / 2, z0: -zPlate, len: W, n: [0, -1] });
  ext({ name: 'left', dir: 'z', x0: -W / 2 + T / 2, z0: -D / 2 + T, len: D - 2 * T, n: [-1, 0], bond: 1 });
  ext({ name: 'right', dir: 'z', x0: W / 2 - T / 2, z0: -D / 2 + T, len: D - 2 * T, n: [1, 0], bond: 1 });
  const [F, B, L, R] = segs;
  for (let s = 0; s < S; s++) {
    int({ name: 'i1', s, dir: 'z', x0: xi, z0: -D / 2 + T, len: D - 2 * T });
    int({ name: 'i2', s, dir: 'x', x0: xi + TI / 2, z0: zi, len: W / 2 - T - xi - TI / 2 });
    if (bathOk) int({ name: 'i3', s, dir: 'z', x0: xj, z0: -D / 2 + T, len: zi - TI / 2 - (-D / 2 + T) });
  }

  const op = (seg, center, w, sill, head, kind, s) => {
    const a = center - w / 2, b = center + w / 2;
    if (a < 0.3 || b > seg.len - 0.3) return;
    seg.openings.push({ a, b, y0: base(s) + sill, y1: base(s) + head, kind, s });
  };
  const uX = (x) => x + W / 2;               // along front/back
  const uZ = (z) => z - (-D / 2 + T);         // along sides and z-running interior walls
  const livingC = (-W / 2 + xi) / 2;
  const stoepX1 = xi;
  for (let s = 0; s < S; s++) {
    if (s === 0) op(F, uX(livingC), Math.min(2.4, xi + W / 2 - 1.4), 0, 2.2, 'slider', s);
    else op(F, uX(livingC), 1.6, 0.8, 2.2, 'window', s);
    op(F, uX((xi + W / 2) / 2), 1.6, 0.8, 2.2, 'window', s);
    op(B, uX(livingC), 1.6, 1.0, 2.2, 'window', s);
    if (bathOk) op(B, uX((xi + xj) / 2), 0.6, 1.6, 2.2, 'window', s);
    op(B, uX(bathOk ? (xj + W / 2) / 2 : (xi + W / 2) / 2), 1.2, 0.8, 2.2, 'window', s);
    if (s === 0) op(L, uZ(-D / 2 + 1.5), 0.9, 0, 2.2, 'door', s);
    if (D >= 7) op(L, uZ(D / 4), 1.2, 0.8, 2.2, 'window', s);
    op(R, uZ((zi + D / 2) / 2), 1.2, 0.8, 2.2, 'window', s);
    if (zi + D / 2 > 2.6) op(R, uZ((zi - D / 2) / 2), 1.0, 0.8, 2.2, 'window', s);
  }
  for (const seg of segs.filter((g) => !g.ext)) {
    const s = seg.s;
    if (seg.name === 'i1') {
      op(seg, uZ((zi + D / 2) / 2), 0.8, 0, 2.2, 'idoor', s);
      op(seg, uZ((zi - D / 2) / 2), 0.8, 0, 2.2, 'idoor', s);
    }
    if (seg.name === 'i2') op(seg, (bathOk ? (xj + W / 2) / 2 : (xi + W / 2) / 2) - seg.x0, 0.8, 0, 2.2, 'idoor', s);
  }

  // How high each exterior wall may go before it meets the roof.
  const limitFor = (seg) => {
    if (!seg.ext) { const top = base(seg.s) + H; return () => top; }
    if (roofType === 'flat') return () => wallTop + 0.6;
    if (seg.dir === 'x') { const v = plane(seg.z0); return () => v; }
    return (u0, u1) => Math.min(plane(seg.z0 + u0), plane(seg.z0 + u1));
  };
  const worldAt = (seg, u) => seg.dir === 'x' ? [seg.x0 + u, seg.z0] : [seg.x0, seg.z0 + u];

  const inst = [];
  const pushInst = (x, y, z, sx, sy, sz, color, paint, delay, kind = 'block', seg = null) =>
    inst.push({ x, y, z, sx, sy, sz, color, paint, delay, kind, seg });
  const colorFor = (seg) => {
    const pal = !seg.ext ? BOARD : spec.finish === 'face' ? STONE : CARD;
    return new THREE.Color(pal[(rnd() * pal.length) | 0]).offsetHSL(0, (rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.05);
  };
  const concrete = () => new THREE.Color('#d6d4cf').offsetHSL(0, 0, (rnd() - 0.5) * 0.02);

  let blockCount = 0, extBlocks = 0, intBlocks = 0, extArea = 0, intArea = 0, wallRun = 0, bfRun = 0;
  const lintels = [];
  segs.forEach((seg, si) => {
    const limit = limitFor(seg);
    const y0 = seg.ext ? SLAB_TOP : base(seg.s);
    const yMax = seg.ext ? (roofType === 'flat' ? wallTop + 0.6 : Math.max(plane(0), plane(-D / 2), wallTop)) : y0 + H;
    const nC = Math.ceil((yMax - y0) / COURSE - 1e-6);
    if (seg.s === 0 || seg.ext) wallRun += seg.len;
    for (let c = 0; c < nC; c++) {
      const yb = y0 + c * COURSE, yt = yb + COURSE;
      const voids = [];
      for (const o of seg.openings) {
        if (yb < o.y1 - 1e-3 && yt > o.y0 + 1e-3) voids.push([o.a, o.b]);
        else if (Math.abs(yb - o.y1) < 1e-3) voids.push([o.a - 0.2, o.b + 0.2]);
      }
      const off = ((c + seg.bond) % 2) * (MOD / 2);
      for (const [p, q] of subtract([[0, seg.len]], voids)) {
        let u = p;
        while (q - u > 0.03) {
          const next = (Math.floor((u + off) / MOD + 1e-6) + 1) * MOD - off;
          let e = Math.min(next, q);
          if (q - e < 0.1) e = q;
          else if (e - u < 0.1) e = Math.min(next + MOD, q);
          if (yt <= limit(u, e) + 0.02) {
            const uc = (u + e) / 2, len = e - u - 0.001;
            const [x, z] = worldAt(seg, uc);
            const sx = seg.dir === 'x' ? len : seg.t, sz = seg.dir === 'x' ? seg.t : len;
            const paint = seg.ext ? (yb >= SLAB_TOP + 0.6 - 1e-3 ? 1 : 0) : 1;
            pushInst(x, yb + 0.1, z, sx, 0.2, sz, colorFor(seg), paint,
              yb + 0.1 * (si / segs.length) + 0.16 * (uc / seg.len), 'block', seg);
            blockCount++;
            if (seg.ext) extBlocks++; else intBlocks++;
            if (c % 4 === 3) bfRun += e - u; // brickforce every fourth course
            if (seg.ext) extArea += (e - u) * COURSE; else intArea += (e - u) * COURSE;
          }
          u = e;
        }
      }
    }
    for (const o of seg.openings) {
      const a = Math.max(0, o.a - 0.2), b = Math.min(seg.len, o.b + 0.2);
      const [x, z] = worldAt(seg, (a + b) / 2);
      const len = b - a - 0.004;
      lintels.push(b - a);
      pushInst(x, o.y1 + 0.1, z, seg.dir === 'x' ? len : seg.t, 0.2, seg.dir === 'x' ? seg.t : len,
        concrete(), 1, o.y1 + 0.05, 'lintel', seg);
    }
  });
  for (let s = 1; s < S; s++) {
    pushInst(0, base(s) - 0.1, 0, W - 2 * T - 0.01, 0.2, D - 2 * T - 0.01, concrete(), 0, base(s) - 0.15, 'slab');
  }
  if (roofType === 'flat') {
    pushInst(0, wallTop - 0.08, 0, W - 2 * T - 0.01, 0.2, D - 2 * T - 0.01, new THREE.Color('#9a9894'), 0, wallTop, 'slab');
    const cy = wallTop + 0.6 + 0.03;
    pushInst(0, cy, zPlate, W + 0.04, 0.06, T + 0.06, concrete(), 0, cy, 'coping');
    pushInst(0, cy, -zPlate, W + 0.04, 0.06, T + 0.06, concrete(), 0, cy, 'coping');
    pushInst(-W / 2 + T / 2, cy, 0, T + 0.06, 0.06, D - 2 * T, concrete(), 0, cy, 'coping');
    pushInst(W / 2 - T / 2, cy, 0, T + 0.06, 0.06, D - 2 * T, concrete(), 0, cy, 'coping');
  }

  // Normalise build order to 0..1.
  let dMin = Infinity, dMax = -Infinity;
  for (const b of inst) { dMin = Math.min(dMin, b.delay); dMax = Math.max(dMax, b.delay); }
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const aDelay = new Float32Array(inst.length), aPaint = new Float32Array(inst.length);
  const blocks = new THREE.InstancedMesh(geo, mats.block, inst.length);
  const m4 = new THREE.Matrix4();
  inst.forEach((b, i) => {
    m4.makeScale(b.sx, b.sy, b.sz).setPosition(b.x, b.y, b.z);
    blocks.setMatrixAt(i, m4);
    blocks.setColorAt(i, b.color);
    aDelay[i] = (b.delay - dMin) / (dMax - dMin || 1);
    aPaint[i] = b.paint;
  });
  geo.setAttribute('aDelay', new THREE.InstancedBufferAttribute(aDelay, 1));
  geo.setAttribute('aPaint', new THREE.InstancedBufferAttribute(aPaint, 1));
  blocks.customDepthMaterial = mats.blockDepth;
  blocks.castShadow = blocks.receiveShadow = true;
  blocks.frustumCulled = false;
  group.add(blocks);

  /* foundation */
  const footings = [];
  const rebarPts = [];
  const foundSegs = segs.filter((g) => g.ext || g.s === 0);
  for (const seg of foundSegs) {
    const len = seg.len + (seg.dir === 'z' ? seg.t : FOOT_W - T);
    const [cx, cz] = worldAt(seg, seg.len / 2);
    const g = new THREE.BoxGeometry(seg.dir === 'x' ? len : FOOT_W, FOOT_H, seg.dir === 'x' ? FOOT_W : len);
    g.translate(0, FOOT_H / 2, 0);
    const m = new THREE.Mesh(g, mats.concrete);
    m.position.set(cx, -0.02, cz);
    m.receiveShadow = true;
    footings.push(m);
    group.add(m);
    for (const o of [-0.17, 0.17]) {
      if (seg.dir === 'x') rebarPts.push(cx - len / 2, 0.07, cz + o, cx + len / 2, 0.07, cz + o);
      else rebarPts.push(cx + o, 0.07, cz - len / 2, cx + o, 0.07, cz + len / 2);
    }
    const n = Math.floor(len / 0.3);
    for (let k = 0; k <= n; k++) {
      const t = -len / 2 + (k / n) * len;
      if (seg.dir === 'x') rebarPts.push(cx + t, 0.07, cz - 0.2, cx + t, 0.07, cz + 0.2);
      else rebarPts.push(cx - 0.2, 0.07, cz + t, cx + 0.2, 0.07, cz + t);
    }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(rebarPts, 3));
  const rebar = new THREE.LineSegments(rg, mats.rebar);
  group.add(rebar);

  const slabG = new THREE.BoxGeometry(W + 0.12, SLAB_TOP, D + 0.12);
  slabG.translate(0, SLAB_TOP / 2, 0);
  const slab = new THREE.Mesh(slabG, mats.concrete);
  slab.receiveShadow = slab.castShadow = true;
  group.add(slab);
  const slabs = [slab];

  let stoep = null;
  const stoepDepth = 2.6;
  if (spec.stoep) {
    const x0 = -W / 2, x1 = stoepX1, sw = x1 - x0;
    const g = new THREE.BoxGeometry(sw, SLAB_TOP - 0.06, stoepDepth);
    g.translate(0, (SLAB_TOP - 0.06) / 2, 0);
    stoep = new THREE.Mesh(g, mats.concrete);
    stoep.position.set((x0 + x1) / 2, 0, D / 2 + stoepDepth / 2 + 0.06);
    stoep.receiveShadow = stoep.castShadow = true;
    group.add(stoep);
    slabs.push(stoep);
  }

  /* roof */
  const trusses = [], battens = [], sheets = [], trim = [];
  const addTo = (list, g, mat, parent = roofGroup) => {
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    list.push(m);
    parent.add(m);
    return m;
  };
  const zE = D / 2 + OV;
  const gableW = W + 2 * GOV;
  let roofArea = 0, sheetCount = 0, trussCount = 0, battenRun = 0;
  const sheetLens = [];
  const ho = RAFTER_H / 2 / cosP;

  if (roofType === 'gable' || roofType === 'mono') {
    const nT = Math.max(2, Math.round((W - 2 * T) / 1.05) + 1);
    const span = W - 2 * T - 0.12;
    for (let i = 0; i < nT; i++) {
      const x = -span / 2 + (i / (nT - 1)) * span;
      const parts = [];
      const P = (y, z) => new THREE.Vector3(0, y, z);
      if (roofType === 'gable') {
        parts.push(member(P(plane(-zE) + ho, -zE), P(plane(0) + ho, 0)));
        parts.push(member(P(plane(0) + ho, 0), P(plane(zE) + ho, zE)));
        parts.push(member(P(wallTop + RAFTER_H / 2, -zPlate), P(wallTop + RAFTER_H / 2, zPlate)));
        parts.push(member(P(wallTop + RAFTER_H, 0), P(plane(0), 0), RAFTER_W, 0.076));
        for (const sgn of [-1, 1]) {
          const zc = sgn * D * 0.18, zr = sgn * D * 0.3;
          parts.push(member(P(wallTop + RAFTER_H, zc), P(plane(zr), zr), RAFTER_W, 0.076));
          parts.push(member(P(wallTop + RAFTER_H, zc), P(plane(sgn * 0.05), sgn * 0.05), RAFTER_W, 0.076));
        }
      } else {
        parts.push(member(P(plane(-zE) + ho, -zE), P(plane(zE) + ho, zE)));
        parts.push(member(P(wallTop + RAFTER_H / 2, -zPlate), P(wallTop + RAFTER_H / 2, zPlate)));
        for (const f of [-0.5, 0, 0.5]) {
          const z = f * zPlate;
          if (plane(z) - wallTop > 0.3) parts.push(member(P(wallTop + RAFTER_H, z), P(plane(z), z), RAFTER_W, 0.076));
        }
      }
      const g = mergeGeometries(parts);
      g.translate(x, 0, 0);
      addTo(trusses, g, mats.timber);
      trussCount++;
    }
    // Battens across the rafters.
    const bz = [];
    if (roofType === 'gable') {
      for (let k = 0; k < 6; k++) { const z = 0.15 + (k / 5) * (zE - 0.25); bz.push(z, -z); }
    } else {
      for (let k = 0; k < 9; k++) bz.push(-zE + 0.1 + (k / 8) * (2 * zE - 0.2));
    }
    for (const z of bz) {
      const y = plane(z) + RAFTER_H / cosP + 0.019;
      addTo(battens, box(gableW, 0.038, 0.05, 0, y, z), mats.timber);
      battenRun += gableW;
    }
    // Sheets, ridge to eave.
    const sides = roofType === 'gable' ? [1, -1] : [0];
    const sw = 0.762;
    const nS = Math.ceil(gableW / sw);
    for (const side of sides) {
      const Ls = (roofType === 'gable' ? zE : 2 * zE) / cosP + 0.04;
      const sg = sheetGeometry(sw + 0.03, Ls);
      for (let k = 0; k < nS; k++) {
        const g = sg.clone();
        const zm = roofType === 'gable' ? side * zE / 2 : 0;
        const a = roofType === 'gable' ? (side > 0 ? pitch : -pitch) : pitch;
        g.applyMatrix4(new THREE.Matrix4().makeRotationX(a));
        g.translate(-gableW / 2 + sw / 2 + k * sw, plane(zm) + roofUp, zm);
        addTo(sheets, g, mats.roof);
        sheetCount++;
        roofArea += sw * Ls;
        sheetLens.push(Ls);
      }
      sg.dispose();
    }
    // Fascia, barge boards and ridge cap.
    const eaves = roofType === 'gable' ? [zE, -zE] : [zE, -zE];
    for (const z of eaves) {
      const y = plane(z) + roofUp - 0.09;
      addTo(trim, box(gableW, 0.2, 0.025, 0, y, z + Math.sign(z) * 0.01), mats.trim);
    }
    for (const x of [-gableW / 2, gableW / 2]) {
      const segsB = roofType === 'gable' ? [[-zE, 0], [0, zE]] : [[-zE, zE]];
      for (const [za, zb] of segsB) {
        const g = member(new THREE.Vector3(0, plane(za) + roofUp - 0.06, za), new THREE.Vector3(0, plane(zb) + roofUp - 0.06, zb), 0.03, 0.2);
        g.translate(x, 0, 0);
        addTo(trim, g, mats.trim);
      }
    }
    if (roofType === 'gable') {
      addTo(trim, box(gableW, 0.04, 0.34, 0, plane(0) + roofUp + 0.03, 0), mats.roof);
    }
  }

  // Stoep lean-to: posts, beam, rafters, sheets.
  if (spec.stoep) {
    const x0 = -W / 2 - 0.05, x1 = stoepX1 + 0.05, sw = x1 - x0;
    const yHi = SLAB_TOP + H - 0.42;
    const tan8 = Math.tan(THREE.MathUtils.degToRad(8));
    const zW = D / 2, zB = D / 2 + stoepDepth - 0.1, zEnd = zB + 0.25;
    const yAt = (z) => yHi - (z - zW) * tan8;
    const nP = Math.max(2, Math.round(sw / 2.4) + 1);
    for (let k = 0; k < nP; k++) {
      const x = x0 + 0.1 + (k / (nP - 1)) * (sw - 0.2);
      addTo(trusses, box(0.12, yAt(zB) - (SLAB_TOP - 0.06), 0.12, x, (yAt(zB) + SLAB_TOP - 0.06) / 2, zB), mats.timber);
    }
    addTo(trusses, box(sw, 0.15, 0.08, (x0 + x1) / 2, yAt(zB) + 0.075, zB), mats.timber);
    const nR = Math.max(2, Math.round(sw / 0.9) + 1);
    for (let k = 0; k < nR; k++) {
      const x = x0 + 0.05 + (k / (nR - 1)) * (sw - 0.1);
      const g = member(new THREE.Vector3(0, yAt(zW) + 0.06, zW), new THREE.Vector3(0, yAt(zEnd) + 0.06, zEnd), 0.038, 0.114);
      g.translate(x, 0, 0);
      addTo(trusses, g, mats.timber);
    }
    const Ls = (zEnd - zW) / Math.cos(THREE.MathUtils.degToRad(8)) + 0.05;
    const sg = sheetGeometry(0.762 + 0.03, Ls);
    const n = Math.ceil(sw / 0.762);
    for (let k = 0; k < n; k++) {
      const g = sg.clone();
      g.applyMatrix4(new THREE.Matrix4().makeRotationX(THREE.MathUtils.degToRad(8)));
      const zm = (zW + zEnd) / 2;
      g.translate(x0 + 0.381 + k * 0.762, yAt(zm) + 0.14, zm);
      addTo(sheets, g, mats.roof);
      sheetCount++;
      roofArea += 0.762 * Ls;
      sheetLens.push(Ls);
    }
    sg.dispose();
  }

  /* finishes: frames, glass, doors */
  const finishes = [], pools = [];
  for (const seg of segs.filter((g) => g.ext)) {
    for (const o of seg.openings) {
      const w = o.b - o.a, h = o.y1 - o.y0;
      const [x, z] = worldAt(seg, (o.a + o.b) / 2);
      const grp = new THREE.Group();
      grp.position.set(x, (o.y0 + o.y1) / 2, z);
      if (seg.dir === 'z') grp.rotation.y = Math.PI / 2;
      // Local +z must face outward.
      const outward = seg.dir === 'x' ? seg.n[1] : seg.n[0];
      if (outward < 0) grp.rotation.y += Math.PI;
      const parts = [
        box(w, 0.05, 0.07, 0, h / 2 - 0.025, 0), box(w, 0.05, 0.07, 0, -h / 2 + 0.025, 0),
        box(0.05, h, 0.07, -w / 2 + 0.025, 0, 0), box(0.05, h, 0.07, w / 2 - 0.025, 0, 0),
      ];
      if (o.kind === 'slider' || (o.kind === 'window' && w >= 1.4)) parts.push(box(0.045, h, 0.06, 0, 0, 0));
      if (o.kind === 'window' && h > 1) parts.push(box(w, 0.04, 0.06, 0, h / 2 - 0.45, 0));
      const frame = new THREE.Mesh(mergeGeometries(parts), mats.trim);
      frame.castShadow = true;
      grp.add(frame);
      if (o.kind === 'door') {
        const d = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, h - 0.05, 0.045), mats.door);
        d.castShadow = true;
        grp.add(d);
        const hd = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.04), mats.trim);
        hd.position.set(w / 2 - 0.14, 0.05, 0.05);
        grp.add(hd);
      } else {
        const gl = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, h - 0.08, 0.012), mats.glass);
        grp.add(gl);
        if (o.kind === 'window') {
          const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.05, T + 0.08), mats.concrete);
          sill.position.set(0, -h / 2 - 0.025, 0.04);
          sill.castShadow = true;
          grp.add(sill);
        }
      }
      grp.userData.floor = o.s;
      finishes.push(grp);
      group.add(grp);
      if (o.s === 0) {
        const pw = w + 3;
        const pool = new THREE.Mesh(new THREE.PlaneGeometry(pw, 3.6), mats.pool);
        pool.rotation.x = -Math.PI / 2;
        const onStoep = spec.stoep && seg.name === 'front' && x < stoepX1;
        const nx = seg.dir === 'x' ? 0 : seg.n[0], nz = seg.dir === 'x' ? seg.n[1] : 0;
        pool.position.set(x + nx * 1.7, onStoep ? SLAB_TOP - 0.05 : 0.03, z + nz * 1.7);
        if (seg.dir === 'z') pool.rotation.z = Math.PI / 2;
        pool.renderOrder = 3;
        pools.push(pool);
        group.add(pool);
      }
    }
  }

  /* services */
  const conduits = [], bulbs = [], pipes = [];
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const roomsOf = (s) => {
    const yb = base(s);
    const list = [
      { c: [(-W / 2 + xi) / 2, (-D / 2 + D / 2) / 2], name: 'Living' },
      { c: [(xi + W / 2) / 2, (zi + D / 2) / 2], name: 'Bedroom' },
    ];
    if (bathOk) {
      list.push({ c: [(xi + xj) / 2, (zi - D / 2) / 2], name: 'Bath' });
      list.push({ c: [(xj + W / 2) / 2, (zi - D / 2) / 2], name: 'Bedroom' });
    } else list.push({ c: [(xi + W / 2) / 2, (zi - D / 2) / 2], name: 'Bedroom' });
    return list.map((r) => ({ ...r, yb }));
  };
  let dbPoint = null;
  for (let s = 0; s < S; s++) {
    const yb = base(s), yc = yb + H - 0.14;
    const db = V(xi - TI / 2 - 0.05, yb + 1.5, D / 2 - T - 0.9);
    if (s === 0) dbPoint = db.clone();
    const paths = [];
    if (s > 0) paths.push([V(db.x, base(s - 1) + 1.5, db.z), V(db.x, yb + 1.5, db.z)]);
    for (const r of roomsOf(s)) {
      const [rx, rz] = r.c;
      paths.push([db, V(db.x, yc, db.z), V(rx, yc, db.z), V(rx, yc, rz)]);
    }
    paths.push([db, V(db.x, yb + 0.3, db.z), V(-W / 2 + T + 0.05, yb + 0.3, db.z),
      V(-W / 2 + T + 0.05, yb + 0.3, -D / 2 + T + 0.05), V(xi - TI / 2 - 0.05, yb + 0.3, -D / 2 + T + 0.05)]);
    for (const p of paths) {
      const clean = p.filter((v, i) => i === 0 || v.distanceTo(p[i - 1]) > 0.02);
      const g = routeTube(clean, 0.024);
      const m = new THREE.Mesh(g, mats.conduit);
      m.userData.total = g.index.count;
      conduits.push(m);
      group.add(m);
    }
    for (const r of roomsOf(s)) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), mats.bulb);
      b.position.set(r.c[0], yc - 0.06, r.c[1]);
      bulbs.push(b);
      group.add(b);
    }
  }
  const dbBox = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.35), mats.trim);
  dbBox.position.copy(dbPoint);
  bulbs.push(dbBox);
  group.add(dbBox);

  const xb = bathOk ? (xi + xj) / 2 : (xi + W / 2) / 2;
  const kitchenX = -W / 2 + 1.4;
  const backIn = -D / 2 + T + 0.08;
  const gz = -D / 2 + 1.3;
  const geyserY = roofType === 'flat' ? wallTop + 0.45 : Math.min(plane(gz) - 0.35, wallTop + 0.45);
  const plumb = [
    { pts: [V(W / 2 + 2.6, 0.06, zi - 0.7), V(W / 2 - T - 0.06, SLAB_TOP + 0.06, zi - 0.7), V(xb, SLAB_TOP + 0.06, zi - 0.7),
      V(xb, SLAB_TOP + 0.06, backIn), V(xb, SLAB_TOP + 0.9, backIn)], mat: mats.copper, r: 0.02 },
    { pts: [V(xb, SLAB_TOP + 0.06, backIn), V(kitchenX, SLAB_TOP + 0.06, backIn), V(kitchenX, SLAB_TOP + 0.9, backIn)], mat: mats.copper, r: 0.02 },
    { pts: [V(xb + 0.5, geyserY, gz), V(xb + 0.5, geyserY, backIn + 0.08), V(xb + 0.5, SLAB_TOP + 1.25, backIn + 0.08),
      V(kitchenX + 0.15, SLAB_TOP + 1.25, backIn + 0.08), V(kitchenX + 0.15, SLAB_TOP + 0.9, backIn + 0.08)], mat: mats.copper, r: 0.02 },
    { pts: [V(xb - 0.2, SLAB_TOP + 0.45, backIn + 0.04), V(xb - 0.2, 0.12, backIn + 0.04), V(xb - 0.2, 0.12, -D / 2 - 1.8)], mat: mats.pvc, r: 0.045 },
  ];
  for (const p of plumb) {
    const g = routeTube(p.pts, p.r);
    const m = new THREE.Mesh(g, p.mat);
    m.userData.total = g.index.count;
    pipes.push(m);
    group.add(m);
  }
  const geyser = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.1, 20), mats.geyser);
  geyser.rotation.z = Math.PI / 2;
  geyser.position.set(xb + 0.1, geyserY + 0.26, gz);
  geyser.castShadow = true;
  group.add(geyser);

  /* garden */
  const aloes = [];
  const spots = [[W / 2 + 1.3, D / 2 + 1.4], [-W / 2 - 1.2, D / 2 + 3.2], [W / 2 + 2.2, D / 2 + 0.2], [-W / 2 - 1.6, -D / 2 + 1]];
  for (const [x, z] of spots) {
    const a = new THREE.Mesh(aloeGeometry(rnd), mats.aloe);
    a.position.set(x, 0, z);
    a.castShadow = true;
    aloes.push(a);
    group.add(a);
  }

  /* blueprint plan, at ground level */
  const plan = [];
  const L2 = (x0, z0, x1, z1) => plan.push(x0, 0.03, z0, x1, 0.03, z1);
  for (const seg of segs.filter((g) => g.ext || g.s === 0)) {
    const ground = seg.openings.filter((o) => o.s === 0 && o.kind !== 'window');
    const wins = seg.openings.filter((o) => o.s === 0 && o.kind === 'window');
    const extra = seg.dir === 'z' ? seg.t : 0;
    const intervals = subtract([[-extra, seg.len + extra]], ground.map((o) => [o.a, o.b]));
    for (const off of [-seg.t / 2, seg.t / 2]) {
      for (const [a, b] of intervals) {
        if (seg.dir === 'x') L2(seg.x0 + a, seg.z0 + off, seg.x0 + b, seg.z0 + off);
        else L2(seg.x0 + off, seg.z0 + a, seg.x0 + off, seg.z0 + b);
      }
    }
    for (const o of wins) {
      if (seg.dir === 'x') L2(seg.x0 + o.a, seg.z0, seg.x0 + o.b, seg.z0);
      else L2(seg.x0, seg.z0 + o.a, seg.x0, seg.z0 + o.b);
    }
    for (const o of ground) {
      // Door swing: leaf plus quarter arc.
      const w = o.b - o.a;
      const [hx, hz] = worldAt(seg, o.a);
      const inward = seg.ext ? (seg.dir === 'x' ? -seg.n[1] : -seg.n[0]) : 1;
      const steps = 10;
      for (let k = 0; k < steps; k++) {
        const a0 = (k / steps) * Math.PI / 2, a1 = ((k + 1) / steps) * Math.PI / 2;
        if (seg.dir === 'x') L2(hx + Math.cos(a0) * w, hz + inward * Math.sin(a0) * w, hx + Math.cos(a1) * w, hz + inward * Math.sin(a1) * w);
        else L2(hx + inward * Math.sin(a0) * w, hz + Math.cos(a0) * w, hx + inward * Math.sin(a1) * w, hz + Math.cos(a1) * w);
      }
      if (seg.dir === 'x') L2(hx, hz, hx, hz + inward * w); else L2(hx, hz, hx + inward * w, hz);
    }
  }
  if (spec.stoep) {
    const x0 = -W / 2, x1 = stoepX1, z1 = D / 2 + stoepDepth + 0.06;
    L2(x0, D / 2, x0, z1); L2(x0, z1, x1, z1); L2(x1, z1, x1, D / 2);
  }
  // Dimension lines with architectural ticks.
  const dz = D / 2 + (spec.stoep ? stoepDepth : 0) + 1.4, dx = W / 2 + 1.4;
  const tick = (x, z) => L2(x - 0.18, z + 0.18, x + 0.18, z - 0.18);
  L2(-W / 2, dz, W / 2, dz); tick(-W / 2, dz); tick(W / 2, dz);
  L2(-W / 2, D / 2 + 0.25, -W / 2, dz + 0.3); L2(W / 2, D / 2 + 0.25, W / 2, dz + 0.3);
  L2(dx, -D / 2, dx, D / 2); tick(dx, -D / 2); tick(dx, D / 2);
  L2(W / 2 + 0.25, -D / 2, dx + 0.3, -D / 2); L2(W / 2 + 0.25, D / 2, dx + 0.3, D / 2);

  const mm = (v) => Math.round(v * 1000).toLocaleString('en-ZA').replace(/,/g, ' ');
  const labels = {
    dims: [
      { p: V(0, 0.05, dz + 0.55), text: mm(W) },
      { p: V(dx + 0.6, 0.05, 0), text: mm(D), vertical: true },
    ],
    rooms: roomsOf(0).map((r) => ({ p: V(r.c[0], 0.05, r.c[1]), text: r.name })),
  };
  if (spec.stoep) labels.rooms.push({ p: V((-W / 2 + stoepX1) / 2, 0.05, D / 2 + stoepDepth / 2), text: 'Stoep' });

  const ridgeY = roofType === 'gable' ? plane(0) + roofUp : roofType === 'mono' ? plane(-zE) + roofUp : wallTop + 0.66;
  const anchors = {
    footing: V(-W / 2, FOOT_H, D / 2),
    slab: V(W / 2, SLAB_TOP, D / 2),
    wall: V(-W / 2, SLAB_TOP + 1.6, D / 4),
    lintel: V(uX((xi + W / 2) / 2) - W / 2 + 0.9, SLAB_TOP + 2.3, D / 2),
    truss: V(0, roofType === 'flat' ? wallTop : plane(0), 0),
    sheet: V(W / 4, ridgeY - 0.4, D / 4),
    db: dbPoint,
    geyser: geyser.position.clone(),
    window: V((xi + W / 2) / 2, SLAB_TOP + 1.5, D / 2 + 0.1),
    aloe: V(spots[0][0], 0.5, spots[0][1]),
  };

  const footingRun = foundSegs.reduce((a, g) => a + g.len + 0.4, 0);
  const footingM3 = footingRun * FOOT_W * 0.23;
  const stoepArea = spec.stoep ? (stoepX1 + W / 2) * stoepDepth : 0;
  const slabM3 = W * D * 0.085 + (S - 1) * (W * D * 0.17) + stoepArea * 0.085 + (roofType === 'flat' ? W * D * 0.15 : 0);
  const openings = segs.filter((g) => g.ext).flatMap((g) => g.openings);
  const allOpenings = segs.flatMap((g) => g.openings.map((o) => ({ kind: o.kind, w: o.b - o.a, h: o.y1 - o.y0 })));
  const stats = {
    extBlocks, intBlocks,
    brickforceRun: bfRun,
    lintels,
    sheetLens,
    battenRun,
    ridge: roofType === 'gable' ? gableW : 0,
    fasciaRun: roofType === 'flat' ? 0 : 2 * gableW + (spec.stoep ? stoepX1 + W / 2 : 0),
    footingRun, footingM3,
    slabArea: W * D, stoepArea, suspendedArea: (S - 1) * W * D, flatRoofArea: roofType === 'flat' ? W * D : 0,
    openings: allOpenings,
    floorArea: W * D * S,
    blocks: blockCount,
    extArea, intArea,
    paintArea: extArea * (spec.finish === 'paint' ? 1 : 0),
    plasterArea: extArea * (spec.finish === 'paint' ? 2 : 1) + intArea * 2,
    concreteM3: footingM3 + slabM3,
    trusses: trussCount,
    sheets: sheetCount,
    roofArea,
    windows: openings.filter((o) => o.kind === 'window').length,
    doors: openings.filter((o) => o.kind !== 'window').length + segs.filter((g) => !g.ext).reduce((a, g) => a + g.openings.length, 0),
    wallRun,
    courses: Math.round((wallTop - SLAB_TOP) / COURSE),
  };

  const planGeo = new THREE.BufferGeometry();
  planGeo.setAttribute('position', new THREE.Float32BufferAttribute(plan, 3));

  return {
    spec, group, roofGroup, planGeo, labels, anchors, stats,
    dims: { W, D, wallTop, ridgeY, maxTop: Math.max(ridgeY, wallTop + 0.7), stoepDepth: spec.stoep ? stoepDepth : 0 },
    parts: { footings, rebar, slabs, blocks, trusses, battens, sheets, trim, finishes, pools, conduits, bulbs, pipes, geyser, aloes },
  };
}

// Red laterite soil, faded out at the edge so the site floats in the studio.
export function soilSite(r0, r1) {
  const soil = set('red_laterite_soil_stones', { repeat: [22, 22] });
  const mat = new THREE.MeshStandardMaterial({ ...soil, roughness: 1, transparent: true, depthWrite: true });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSite;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSite = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSite;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        gl_FragColor.a *= 1.0 - smoothstep(${r0.toFixed(1)}, ${r1.toFixed(1)}, length(vSite));`);
  };
  mat.customProgramCacheKey = () => `site-${r0}-${r1}`;
  const g = new THREE.CircleGeometry(r1, 96);
  g.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = -1;
  return mesh;
}

/* ------------------------------------------------------ build state -- */

// One state object drives every phase, so the scroll story and the planner
// share exactly the same choreography.
export const BUILT = { found: 1, slab: 1, walls: 1, trusses: 1, sheets: 1, lift: 0, xray: 0, conduits: 0, pipes: 0, paint: 1, finish: 1, garden: 1, lights: 0 };

export function applyState(h, s, kit) {
  const P = h.parts, U = kit.U;
  const vis = (m, k) => { m.visible = k > 0.001; return m.visible; };

  P.rebar.visible = s.found > 0.001 && s.slab < 0.98;
  P.rebar.material.opacity = clamp01(s.found * 4);
  const fp = clamp01((s.found - 0.3) / 0.7);
  P.footings.forEach((m, i) => { const k = ease(stagger(fp, i, P.footings.length, 2)); if (vis(m, k)) m.scale.y = k; });
  P.slabs.forEach((m, i) => { const k = ease(stagger(s.slab, i, P.slabs.length, 1.5)); if (vis(m, k)) m.scale.y = k; });

  U.uBuild.value = s.walls;
  P.blocks.visible = s.walls > 0.0005;

  P.trusses.forEach((m, i) => { const k = ease(stagger(s.trusses, i, P.trusses.length, 2.5)); if (vis(m, k)) m.position.y = (1 - k) * 2.4; });
  const bp = clamp01((s.trusses - 0.7) / 0.3);
  P.battens.forEach((m, i) => { const k = ease(stagger(bp, i, P.battens.length, 2)); if (vis(m, k)) m.position.y = (1 - k) * 0.8; });
  P.sheets.forEach((m, i) => { const k = ease(stagger(s.sheets, i, P.sheets.length, 3)); if (vis(m, k)) m.position.y = (1 - k) * 1.4; });
  P.trim.forEach((m) => { m.visible = s.sheets > 0.92; });
  h.roofGroup.position.y = ease(s.lift) * 3.4;

  const xr = ease(s.xray);
  if (xr > 0.002) {
    P.blocks.material = kit.mats.blockGhost;
    kit.mats.blockGhost.opacity = 1 - 0.84 * xr;
  } else P.blocks.material = kit.mats.block;

  const showServices = xr > 0.02;
  P.conduits.forEach((m, i) => {
    const k = stagger(s.conduits, i, P.conduits.length, 2);
    m.visible = showServices && k > 0.001;
    m.geometry.setDrawRange(0, Math.floor((m.userData.total * k) / 3) * 3);
  });
  P.bulbs.forEach((m, i) => {
    const k = clamp01((s.conduits - 0.75 - i * 0.03) * 6);
    m.visible = showServices && k > 0.001;
    m.scale.setScalar(easeBack(k) || 0.0001);
  });
  P.pipes.forEach((m, i) => {
    const k = stagger(s.pipes, i, P.pipes.length, 1.5);
    m.visible = showServices && k > 0.001;
    m.geometry.setDrawRange(0, Math.floor((m.userData.total * k) / 3) * 3);
  });
  const gk = clamp01(s.pipes * 3);
  P.geyser.visible = showServices && gk > 0.001;
  P.geyser.scale.setScalar(easeBack(gk) || 0.0001);

  U.uPaintH.value = s.paint <= 0.001 || h.spec.finish !== 'paint' ? -10 : SLAB_TOP + 0.5 + ease(s.paint) * (h.dims.maxTop + 0.3 - SLAB_TOP);

  P.finishes.forEach((g, i) => { const k = stagger(s.finish, i, P.finishes.length, 2.5); if (vis(g, k)) g.scale.setScalar(Math.max(0.0001, easeBack(k))); });
  P.aloes.forEach((m, i) => { const k = stagger(s.garden, i, P.aloes.length, 4); if (vis(m, k)) m.scale.setScalar(Math.max(0.0001, easeBack(k))); });

  kit.mats.glass.emissiveIntensity = s.lights * 1.7;
  kit.mats.pool.opacity = s.lights * 0.32;
  P.pools.forEach((m) => { m.visible = s.lights > 0.01; });
}

export function disposeHouse(h) {
  h.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  h.planGeo.dispose();
  h.group.removeFromParent();
}
