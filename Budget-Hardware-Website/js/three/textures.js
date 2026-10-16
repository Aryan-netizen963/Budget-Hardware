import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

// Photo-scanned CC0 materials from Poly Haven, recompressed to WebP, plus a
// studio HDRI for reflections. Materials render at once and sharpen as their
// maps arrive.

const BASE = new URL('../../images/textures/', import.meta.url).href;
const loader = new THREE.TextureLoader();
const cache = new Map();

export function tex(name, { srgb = true, repeat = null, rotate = 0 } = {}) {
  const key = `${name}|${repeat}|${rotate}`;
  if (cache.has(key)) return cache.get(key);
  const t = loader.load(BASE + name + '.webp');
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  if (rotate) { t.center.set(0.5, 0.5); t.rotation = rotate; }
  cache.set(key, t);
  return t;
}

// One material set: colour, normal and roughness maps of the same scan.
export const set = (id, opts = {}) => ({
  map: tex(`${id}_diff`, opts),
  normalMap: tex(`${id}_nor`, { ...opts, srgb: false }),
  roughnessMap: tex(`${id}_rough`, { ...opts, srgb: false }),
});

let hdrPromise = null;
export function studioEnv(renderer) {
  hdrPromise ||= new RGBELoader().loadAsync(BASE + 'studio_small_09_1k.hdr');
  return hdrPromise.then((hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromEquirectangular(hdr).texture;
    pmrem.dispose();
    return env;
  });
}

// The Drakensberg plateau (Poly Haven, CC0): a 1k HDR for light and
// reflections, and the tonemapped panorama as the visible backdrop.
let landPromise = null;
export function landscapeEnv(renderer) {
  landPromise ||= new RGBELoader().loadAsync(BASE + 'drakensberg_1k.hdr');
  return landPromise.then((hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromEquirectangular(hdr).texture;
    pmrem.dispose();
    return env;
  });
}

export function landscapeBackdrop(small) {
  return loader.loadAsync(BASE + (small ? 'drakensberg_2k.webp' : 'drakensberg_4k.webp')).then((t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  });
}

// World-space projection for materials on large or oddly sized boxes (slabs,
// footings, ground), so the scan keeps its real scale instead of stretching
// over each face.
export function triplanar(mat, scale) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTri = { value: scale };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTriP;\nvarying vec3 vTriN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTriP = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTriN = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTriP;\nvarying vec3 vTriN;\nuniform float uTri;')
      .replace('#include <map_fragment>', `
        vec3 tw = pow(abs(vTriN), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
        #ifdef USE_MAP
          diffuseColor *= texture2D(map, vTriP.zy * uTri) * tw.x + texture2D(map, vTriP.xz * uTri) * tw.y + texture2D(map, vTriP.xy * uTri) * tw.z;
        #endif`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          roughnessFactor *= (texture2D(roughnessMap, vTriP.zy * uTri) * tw.x + texture2D(roughnessMap, vTriP.xz * uTri) * tw.y + texture2D(roughnessMap, vTriP.xy * uTri) * tw.z).g;
        #endif`);
  };
  mat.customProgramCacheKey = () => `tri-${scale}`;
  return mat;
}

// Soft radial pool of light, used additively under windows at night.
export function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeRng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
