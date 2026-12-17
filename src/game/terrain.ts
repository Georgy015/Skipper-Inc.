import * as THREE from 'three';

/**
 * The shape of the sea floor and the land, as one analytic height function shared by everything:
 * the island meshes, the water shader (through a baked texture), boat grounding and collisions,
 * and prop placement. Heights are metres relative to the still sea level (positive = land).
 * World axes: +X east, -Z north.
 */

// ---- deterministic noise -------------------------------------------------------------------------

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function vnoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/** 0..1, roughly centred on 0.5. */
export function fbm(x: number, z: number, seed: number, oct = 4): number {
  let v = 0;
  let a = 0.5;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    v += a * vnoise(x, z, seed + i * 17);
    norm += a;
    x = x * 2.03 + 11.7;
    z = z * 2.03 + 5.3;
    a *= 0.5;
  }
  return v / norm;
}

/** 0..1, sharp crests (rock ridges, coral heads). */
export function ridged(x: number, z: number, seed: number, oct = 3): number {
  let v = 0;
  let a = 0.5;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    const n = 1 - Math.abs(2 * vnoise(x, z, seed + i * 31) - 1);
    v += a * n * n;
    norm += a;
    x = x * 2.1 + 3.3;
    z = z * 2.1 + 8.1;
    a *= 0.5;
  }
  return v / norm;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

// ---- features ------------------------------------------------------------------------------------

export interface Island {
  kind: 'island';
  id: string;
  x: number;
  z: number;
  r: number;
  H: number; // peak height, m
  rocky: number; // 0..1, share of the coast that is cliff and boulders
  shelf: number; // width of the shallow lagoon shelf, m
  seed: number;
}
export interface Stack {
  kind: 'stack';
  x: number;
  z: number;
  r: number;
  H: number;
  seed: number;
}
export interface Reef {
  kind: 'reef';
  x: number;
  z: number;
  rx: number;
  rz: number;
  rot: number; // degrees
  top: number; // depth of the reef top (negative = below the surface)
  heads: number; // coral heads / rocks that can break the surface (0..1.5)
  sand: boolean; // sandbar rather than coral
  seed: number;
}
export type Feature = Island | Stack | Reef;

const I = (id: string, x: number, z: number, r: number, H: number, rocky: number, shelf: number, seed: number): Island => ({ kind: 'island', id, x, z, r, H, rocky, shelf, seed });
const S = (x: number, z: number, r: number, H: number, seed: number): Stack => ({ kind: 'stack', x, z, r, H, seed });
const R = (x: number, z: number, rx: number, rz: number, rot: number, top: number, heads: number, seed: number, sand = false): Reef => ({ kind: 'reef', x, z, rx, rz, rot, top, heads, sand, seed });

export const FEATURES: Feature[] = [
  // islands with ports and settlements
  I('georgetown', -82, -6, 46, 9, 0.55, 90, 11),
  I('palm', -540, -715, 54, 8, 0.5, 70, 23),
  I('pelican', -322, 588, 26, 9, 0.8, 25, 37),
  I('cutlass', 945, 668, 50, 8, 0.45, 80, 41),
  I('sunset', -1325, 320, 58, 7, 0.4, 120, 53),
  // small uninhabited islets
  I('hermit', -215, -330, 16, 5, 0.9, 16, 61),
  I('spyglass', 520, 230, 20, 6, 0.85, 18, 67),

  // sea stacks and rocky outcrops
  S(-470, -765, 9, 12, 101), S(-505, -782, 7, 9, 102), S(-430, -752, 6, 7, 103),
  S(-345, 535, 8, 10, 104), S(-300, 645, 6, 7, 105),
  S(872, 585, 10, 12, 106), S(850, 715, 9, 10, 107), S(815, 612, 6, 6, 108), S(808, 700, 6, 6, 109),
  S(-1275, 395, 10, 11, 110), S(-1200, 345, 6, 7, 111), S(-1262, 262, 7, 7, 112),
  S(700, -535, 8, 9, 113), S(742, -562, 6, 7, 114), S(676, -505, 7, 8, 115), S(790, -612, 9, 10, 116), S(720, -600, 5, 6, 117), S(655, -560, 5, 5, 118),
  S(150, 130, 7, 8, 119), S(110, -300, 6, 7, 120), S(-20, -175, 5, 5, 121),
  S(815, -420, 8, 9, 122), S(700, -250, 5, 6, 123),

  // reefs, coral plateaus and sandbars
  R(85, -190, 55, 22, 30, -0.9, 0, 201, true),
  R(150, -480, 38, 20, -15, -0.7, 1.0, 202), R(245, -470, 35, 22, 20, -0.7, 1.0, 203), R(255, -385, 30, 18, -40, -0.7, 1.0, 204),
  R(135, -385, 32, 18, 35, -0.7, 1.0, 205), R(190, -525, 40, 16, 0, -0.8, 0.9, 206),
  R(800, -340, 95, 62, 10, -2.4, 1.3, 207),
  R(-405, -640, 75, 22, 25, -0.5, 1.0, 208), R(-385, -775, 62, 20, -25, -0.5, 1.0, 209),
  R(-235, 640, 24, 95, 0, -0.6, 1.0, 210), R(-215, 520, 20, 50, 15, -0.6, 1.0, 211),
  R(820, 590, 22, 55, 0, -0.4, 1.1, 212), R(820, 738, 20, 52, 0, -0.4, 1.1, 213),
  R(-1225, 235, 75, 24, 15, -0.7, 1.0, 214), R(-1360, 420, 60, 22, -20, -0.6, 1.0, 215),
  R(718, -548, 55, 28, -35, -0.6, 0.9, 216), R(690, -585, 30, 18, 0, -0.6, 0.9, 217),
  // long barrier reefs across the sea lanes: each forces a detour round one end
  R(-235, -345, 260, 20, -34, -0.35, 1.2, 230), S(0, -490, 7, 7, 231), S(-450, -199, 8, 8, 232),
  R(-140, 280, 220, 20, 27, -0.35, 1.2, 233), S(-336, 181, 7, 7, 234), S(56, 379, 6, 6, 235),
  R(450, 330, 260, 20, -54, -0.35, 1.2, 236), S(268, 480, 7, 7, 237), S(633, 185, 6, 6, 245),
  R(-630, 150, 300, 20, 77, -0.35, 1.2, 238), S(-699, -142, 7, 8, 239), S(-561, 442, 6, 6, 240),
  R(690, -545, 260, 20, 53, -0.35, 1.2, 241),
  R(500, -235, 200, 18, 64, -0.35, 1.2, 242), S(520, -170, 6, 7, 243), S(590, -285, 6, 6, 244),
  R(330, 300, 60, 30, 45, -1.4, 0, 218, true), R(-700, -200, 70, 35, 10, -1.8, 0, 219, true), R(200, 420, 50, 25, -20, -1.1, 0, 220, true),
];

/** Rough reach of each feature (beyond this it contributes nothing but deep water). */
function reach(f: Feature): number {
  if (f.kind === 'island') return f.r * 1.45 + f.shelf + 120;
  if (f.kind === 'stack') return f.r * 2.1 + 6;
  return Math.max(f.rx, f.rz) * 1.5 + 8;
}
const REACH = FEATURES.map(reach);

export const DEEP = -30;

export interface Sample {
  h: number;
  /** Bottom / surface type: 0 sand, ~0.5 seagrass, 1 coral or rock. */
  bed: number;
}

function evalIsland(f: Island, x: number, z: number, out: Sample): void {
  const u = (x - f.x) / f.r;
  const v = (z - f.z) / f.r;
  const wu = u + 0.22 * (fbm(u * 1.3 + 3.1, v * 1.3, f.seed, 3) - 0.5) * 2;
  const wv = v + 0.22 * (fbm(u * 1.3, v * 1.3 + 7.7, f.seed + 1, 3) - 0.5) * 2;
  const rho = Math.hypot(wu, wv) * (1 + 0.3 * (fbm(u * 2.4, v * 2.4, f.seed + 2, 3) - 0.5) * 2);
  const t = 1 - rho;
  const rk = smooth(0.42, 0.62, fbm(u * 1.8 + 9.1, v * 1.8 - 4.2, f.seed + 3, 3) + (f.rocky - 0.5) * 0.5);
  if (t > 0) {
    const beach = 1.7 * smooth(0, 0.16, t);
    const body = fbm(u * 3.2, v * 3.2, f.seed + 4, 4);
    const interior = f.H * Math.pow(smooth(0.1, 0.85, t), 1.15) * (0.65 + 0.7 * body);
    const detail = 0.12 * f.H * ridged(u * 5, v * 5, f.seed + 5, 3) * smooth(0.1, 0.4, t);
    let h = beach + interior + detail;
    const cliff = rk * (3.5 + 5 * ridged(u * 6, v * 6, f.seed + 6, 3)) * smooth(0, 0.05, t) * (1 - 0.5 * smooth(0.2, 0.6, t));
    h = Math.max(h * (1 - 0.6 * rk), cliff);
    out.h = h;
    out.bed = rk > 0.5 && h > 2.5 ? 1 : 0;
    return;
  }
  const s = -t * f.r; // metres offshore
  const W = mix(f.shelf, 5, rk);
  const d = 0.022 * Math.min(s, W);
  const drop = 26 * Math.pow(smooth(W, W + 90, s), 1.4);
  // boulders and ledges in the shallows of rocky coasts
  const debris = rk * 2.4 * smooth(0.55, 0.85, ridged(x * 0.06, z * 0.06, f.seed + 7, 3)) * (1 - smooth(0, 45, s));
  out.h = -(d + drop) + debris;
  const grass = smooth(0.58, 0.66, fbm(x * 0.05, z * 0.05, f.seed + 8, 3));
  out.bed = rk > 0.5 && s < 35 ? 1 : s < W + 30 ? 0.5 * grass : 0;
}

function evalStack(f: Stack, x: number, z: number, out: Sample): void {
  const u = (x - f.x) / f.r;
  const v = (z - f.z) / f.r;
  const rho = Math.hypot(u, v) * (1 + 0.45 * (fbm(u * 2.6, v * 2.6, f.seed, 3) - 0.5) * 2);
  const prof = 1 - smooth(0.15, 1.0, rho);
  const jag = 0.65 + 0.7 * ridged(u * 3.2 + 5, v * 3.2, f.seed + 1, 3);
  out.h = f.H * prof * jag - 1.4 - 24 * smooth(0.9, 2.0, rho);
  out.bed = 1;
}

function evalReef(f: Reef, x: number, z: number, out: Sample): void {
  const a = (f.rot * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const dx = x - f.x;
  const dz = z - f.z;
  const lu = (dx * c + dz * s) / f.rx;
  const lv = (-dx * s + dz * c) / f.rz;
  const rho = Math.hypot(lu, lv) * (1 + 0.35 * (fbm(lu * 2 + 1.7, lv * 2, f.seed, 3) - 0.5) * 2);
  const tp = f.top + 0.8 * (fbm(x * 0.05, z * 0.05, f.seed + 1, 4) - 0.5) * 2;
  const heads = f.heads * 1.3 * Math.pow(ridged(x * 0.11, z * 0.11, f.seed + 2, 2), 3) * (1 - smooth(0.6, 1.0, rho));
  out.h = mix(tp + heads, DEEP, smooth(0.7, 1.3, rho));
  if (f.sand) out.bed = 0;
  else out.bed = 0.72 + 0.28 * fbm(x * 0.2, z * 0.2, f.seed + 3, 2) - (smooth(0.62, 0.7, fbm(x * 0.07, z * 0.07, f.seed + 4, 3)) * 0.72);
}

/** Dredged harbour basins and approach channels (so ports always have a way in). */
export interface Dredge {
  x: number;
  z: number;
  dx: number; // unit direction of the channel, pointing out to sea
  dz: number;
  len: number;
  half: number;
  depth: number;
}
const D = (x: number, z: number, dx: number, dz: number, len = 170, half = 11, depth = 4.5): Dredge => {
  const l = Math.hypot(dx, dz);
  return { x, z, dx: dx / l, dz: dz / l, len, half, depth };
};
export const DREDGES: Dredge[] = [
  D(0, 0, 0.997, 0.07),
  D(-470, -690, 0.94, 0.34, 190),
  D(-285, 560, 0.8, -0.6, 150),
  D(880, 640, -0.98, 0.17, 200),
  D(-1260, 300, 0.96, -0.29, 200),
];

function dredgeDepth(x: number, z: number): number {
  let cut = 0;
  for (const d of DREDGES) {
    const px = x - d.x;
    const pz = z - d.z;
    const t = Math.min(d.len, Math.max(0, px * d.dx + pz * d.dz));
    const dist = Math.hypot(px - d.dx * t, pz - d.dz * t);
    const c = d.depth * (1 - smooth(d.half, d.half + 18, dist)) * (1 - 0.4 * (t / d.len));
    if (c > cut) cut = c;
  }
  return cut;
}

const tmp: Sample = { h: DEEP, bed: 0 };

/** Terrain height and bed type at a world point. */
export function sample(x: number, z: number, out: Sample = { h: DEEP, bed: 0 }): Sample {
  out.h = DEEP;
  out.bed = 0;
  for (let i = 0; i < FEATURES.length; i++) {
    const f = FEATURES[i];
    if (Math.abs(x - f.x) > REACH[i] || Math.abs(z - f.z) > REACH[i]) continue;
    tmp.h = DEEP;
    tmp.bed = 0;
    if (f.kind === 'island') evalIsland(f, x, z, tmp);
    else if (f.kind === 'stack') evalStack(f, x, z, tmp);
    else evalReef(f, x, z, tmp);
    if (tmp.h > out.h) {
      out.h = tmp.h;
      out.bed = tmp.bed;
    }
  }
  if (out.h < 0.3 && out.h > -4.5) {
    const cut = dredgeDepth(x, z);
    if (cut > 0.05 && -cut < out.h) {
      out.h = -cut;
      out.bed = 0;
    }
  }
  return out;
}

const scratch: Sample = { h: 0, bed: 0 };
export function groundHeight(x: number, z: number): number {
  return sample(x, z, scratch).h;
}
/** Water depth in metres (0 on land). */
export function depthAt(x: number, z: number): number {
  return Math.max(0, -groundHeight(x, z));
}
/** Gradient of the height field (rise per metre) towards higher ground. */
export function slopeAt(x: number, z: number, out: { gx: number; gz: number } = { gx: 0, gz: 0 }): { gx: number; gz: number } {
  const e = 0.9;
  out.gx = (groundHeight(x + e, z) - groundHeight(x - e, z)) / (2 * e);
  out.gz = (groundHeight(x, z + e) - groundHeight(x, z - e)) / (2 * e);
  return out;
}

// ---- baked texture for the water shader -----------------------------------------------------------

export const BED_BOX = { x0: -1750, z0: -1350, x1: 1550, z1: 1150, step: 3 };

/** RG half-float texture: R = height (m), G = bed type. Outside the box everything is deep. */
export function bakeBedTexture(): THREE.DataTexture {
  const w = Math.round((BED_BOX.x1 - BED_BOX.x0) / BED_BOX.step);
  const h = Math.round((BED_BOX.z1 - BED_BOX.z0) / BED_BOX.step);
  const data = new Uint16Array(w * h * 2);
  const s: Sample = { h: 0, bed: 0 };
  const half = THREE.DataUtils.toHalfFloat;
  let i = 0;
  for (let j = 0; j < h; j++) {
    const z = BED_BOX.z0 + (j + 0.5) * BED_BOX.step;
    for (let k = 0; k < w; k++) {
      const x = BED_BOX.x0 + (k + 0.5) * BED_BOX.step;
      sample(x, z, s);
      data[i++] = half(Math.max(-30, Math.min(30, s.h)));
      data[i++] = half(Math.max(0, Math.min(1, s.bed)));
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGFormat, THREE.HalfFloatType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
