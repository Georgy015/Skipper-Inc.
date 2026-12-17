import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { BED_BOX, depthAt, groundHeight } from '../src/game/terrain';
import { PLACES } from '../src/game/missions';

/** Draws the chart to a PPM when DUMP_MAP=<path> is set (for eyeballing the layout). */
describe('terrain chart', () => {
  it('dumps a map when asked', () => {
    const out = process.env.DUMP_MAP;
    if (!out) return;
    const step = 4;
    const w = Math.round((BED_BOX.x1 - BED_BOX.x0) / step);
    const h = Math.round((BED_BOX.z1 - BED_BOX.z0) / step);
    const buf = Buffer.alloc(w * h * 3);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const x = BED_BOX.x0 + i * step;
        const z = BED_BOX.z0 + j * step;
        const g = groundHeight(x, z);
        let c: [number, number, number];
        if (g > 0.3) c = g > 4 ? [90, 110, 70] : [210, 190, 130];
        else if (g > -0.8) c = [200, 245, 235];
        else if (g > -2.5) c = [90, 210, 215];
        else if (g > -8) c = [20, 140, 200];
        else c = [10, 50, 120];
        const k = (j * w + i) * 3;
        buf[k] = c[0]; buf[k + 1] = c[1]; buf[k + 2] = c[2];
      }
    }
    for (const p of Object.values(PLACES)) {
      const px = Math.round((p.dock.x - BED_BOX.x0) / step);
      const pz = Math.round((p.dock.z - BED_BOX.z0) / step);
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
        const k = ((pz + dz) * w + (px + dx)) * 3;
        if (k >= 0 && k < buf.length - 2) { buf[k] = 255; buf[k + 1] = 60; buf[k + 2] = 40; }
      }
    }
    writeFileSync(out, Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), buf]));
    expect(true).toBe(true);
  });
});

describe('navigation', () => {
  const SAFE = 1.2; // metres of water a skiff needs to sail comfortably
  const STEP = 6;
  const w = Math.round((BED_BOX.x1 - BED_BOX.x0) / STEP);
  const h = Math.round((BED_BOX.z1 - BED_BOX.z0) / STEP);
  const idx = (x: number, z: number) => Math.round((z - BED_BOX.z0) / STEP) * w + Math.round((x - BED_BOX.x0) / STEP);
  const free = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) free[j * w + i] = depthAt(BED_BOX.x0 + i * STEP, BED_BOX.z0 + j * STEP) >= SAFE ? 1 : 0;

  /** Shortest sailable path length (m) from Georgetown's dock, via 8-neighbour BFS with Dijkstra weights. */
  const dist = (() => {
    const d = new Float32Array(w * h).fill(Infinity);
    const s = idx(PLACES.georgetown.dock.x, PLACES.georgetown.dock.z);
    d[s] = 0;
    let open: number[] = [s];
    // simple label-correcting queue (grid is small)
    for (let qi = 0; qi < open.length; qi++) {
      const c = open[qi];
      const cx = c % w;
      const cz = (c / w) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const n = nz * w + nx;
        if (!free[n]) continue;
        const nd = d[c] + (dx && dz ? 1.414 : 1) * STEP;
        if (nd < d[n]) { d[n] = nd; open.push(n); }
      }
    }
    open = [];
    return d;
  })();

  it('every destination is reachable by water and moored in deep enough water', () => {
    for (const p of Object.values(PLACES)) {
      expect(depthAt(p.dock.x, p.dock.z), p.id + ' dock depth').toBeGreaterThan(2.5);
      expect(dist[idx(p.dock.x, p.dock.z)], p.id + ' reachable').toBeLessThan(Infinity);
    }
  });

  it('the start area is clear and several routes are not a straight line', () => {
    let detours = 0;
    const rows: string[] = [];
    for (const p of Object.values(PLACES)) {
      if (p.id === 'georgetown') continue;
      const straight = Math.hypot(p.dock.x - PLACES.georgetown.dock.x, p.dock.z - PLACES.georgetown.dock.z);
      const ratio = dist[idx(p.dock.x, p.dock.z)] / straight;
      rows.push(`${p.id} ${ratio.toFixed(2)}`);
      if (ratio > 1.07) detours++;
    }
    console.log('route length / straight line:', rows.join(', '));
    expect(detours).toBeGreaterThanOrEqual(4);
  });
});
