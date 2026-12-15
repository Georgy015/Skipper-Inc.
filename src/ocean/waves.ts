import { G, P } from '../params';

/**
 * Gerstner wave set. The SAME numbers drive the GPU surface (ocean.ts) and the CPU
 * queries used by the buoyancy physics, so the boat floats exactly on what you see.
 */
export const NUM_WAVES = 5;

const LENGTHS = [58, 33, 19, 11, 6.5]; // metres
const AMP_RATIO = [1, 0.55, 0.3, 0.16, 0.08];
const DIR_OFFSET_DEG = [0, 18, -25, 40, -55];

export interface WaveSet {
  dirX: Float32Array;
  dirZ: Float32Array;
  k: Float32Array; // wave number
  amp: Float32Array; // amplitude, m
  omega: Float32Array; // angular speed
  q: Float32Array; // steepness factor
}

export const waves: WaveSet = {
  dirX: new Float32Array(NUM_WAVES),
  dirZ: new Float32Array(NUM_WAVES),
  k: new Float32Array(NUM_WAVES),
  amp: new Float32Array(NUM_WAVES),
  omega: new Float32Array(NUM_WAVES),
  q: new Float32Array(NUM_WAVES),
};

/** Call after changing waveScale / choppiness / windDir. */
export function updateWaves(): void {
  const base = (P.windDir * Math.PI) / 180;
  let sumKA = 0;
  for (let i = 0; i < NUM_WAVES; i++) {
    const a = base + (DIR_OFFSET_DEG[i] * Math.PI) / 180;
    waves.dirX[i] = Math.sin(a);
    waves.dirZ[i] = -Math.cos(a);
    waves.k[i] = (2 * Math.PI) / LENGTHS[i];
    waves.amp[i] = P.waveScale * AMP_RATIO[i];
    waves.omega[i] = Math.sqrt(G * waves.k[i]);
    sumKA += waves.k[i] * waves.amp[i];
  }
  // keep the surface from folding over itself: sum(Q*k*A) must stay < 1
  const q = sumKA > 1e-6 ? Math.min(P.choppiness, 0.95 / sumKA) : P.choppiness;
  waves.q.fill(q);
}
updateWaves();

/** Horizontal + vertical displacement of the surface point that rests at (x0, z0). */
function displacement(x0: number, z0: number, t: number, out: [number, number, number]): void {
  let dx = 0;
  let dy = 0;
  let dz = 0;
  for (let i = 0; i < NUM_WAVES; i++) {
    const th = waves.k[i] * (waves.dirX[i] * x0 + waves.dirZ[i] * z0) - waves.omega[i] * t;
    const c = Math.cos(th);
    const qa = waves.q[i] * waves.amp[i];
    dx += qa * waves.dirX[i] * c;
    dz += qa * waves.dirZ[i] * c;
    dy += waves.amp[i] * Math.sin(th);
  }
  out[0] = dx;
  out[1] = dy;
  out[2] = dz;
}

const tmp: [number, number, number] = [0, 0, 0];

/**
 * Surface height above the world point (x, z). Gerstner waves move points sideways,
 * so we invert the mapping with a few fixed-point iterations.
 */
export function waterHeight(x: number, z: number, t: number): number {
  let px = x;
  let pz = z;
  for (let i = 0; i < 3; i++) {
    displacement(px, pz, t, tmp);
    px = x - tmp[0];
    pz = z - tmp[2];
  }
  displacement(px, pz, t, tmp);
  return tmp[1];
}

/** Forward mapping, used by tests and the wake: where does the rest point (x0,z0) end up? */
export function surfacePoint(x0: number, z0: number, t: number): [number, number, number] {
  displacement(x0, z0, t, tmp);
  return [x0 + tmp[0], tmp[1], z0 + tmp[2]];
}
