import { describe, expect, it } from 'vitest';
import { BED_BOX, depthAt } from '../src/game/terrain';
import { PLACES } from '../src/game/missions';
import { COVE_67, SKIPPER_13 } from '../src/data/boats';

/** The deeper cabin cruiser must still be able to sail to every port by water. */
describe('every port is reachable for every boat', () => {
  const STEP = 6;
  const w = Math.round((BED_BOX.x1 - BED_BOX.x0) / STEP);
  const h = Math.round((BED_BOX.z1 - BED_BOX.z0) / STEP);
  const idx = (x: number, z: number) => Math.round((z - BED_BOX.z0) / STEP) * w + Math.round((x - BED_BOX.x0) / STEP);
  for (const spec of [SKIPPER_13, COVE_67]) {
    it(`${spec.name} (${(1.2 + spec.fit.extraDraft).toFixed(1)} m of water needed)`, () => {
      const safe = 1.2 + spec.fit.extraDraft;
      const free = new Uint8Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) free[j * w + i] = depthAt(BED_BOX.x0 + i * STEP, BED_BOX.z0 + j * STEP) >= safe ? 1 : 0;
      const seen = new Uint8Array(w * h);
      const start = idx(PLACES.georgetown.dock.x, PLACES.georgetown.dock.z);
      const queue = [start];
      seen[start] = 1;
      for (let qi = 0; qi < queue.length; qi++) {
        const c = queue[qi];
        const cx = c % w;
        const cz = (c / w) | 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
          const n = nz * w + nx;
          if (seen[n] || !free[n]) continue;
          seen[n] = 1;
          queue.push(n);
        }
      }
      for (const p of Object.values(PLACES)) expect(seen[idx(p.dock.x, p.dock.z)], p.id).toBe(1);
    });
  }
});
