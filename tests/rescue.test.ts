import { describe, expect, it } from 'vitest';
import { BED_BOX, depthAt } from '../src/game/terrain';
import { PLACES } from '../src/game/missions';
import { RESCUE_SPOTS, makeRescue, rescueTimeLimit } from '../src/game/rescue';
import { COVE_67 } from '../src/data/boats';

describe('rescue spots', () => {
  const STEP = 6;
  const w = Math.round((BED_BOX.x1 - BED_BOX.x0) / STEP);
  const h = Math.round((BED_BOX.z1 - BED_BOX.z0) / STEP);
  const idx = (x: number, z: number) => Math.round((z - BED_BOX.z0) / STEP) * w + Math.round((x - BED_BOX.x0) / STEP);
  const safe = 1.2 + COVE_67.fit.extraDraft;
  const free = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) free[j * w + i] = depthAt(BED_BOX.x0 + i * STEP, BED_BOX.z0 + j * STEP) >= safe ? 1 : 0;
  const seen = new Uint8Array(w * h);
  const queue = [idx(PLACES.georgetown.dock.x, PLACES.georgetown.dock.z)];
  seen[queue[0]] = 1;
  for (let qi = 0; qi < queue.length; qi++) {
    const cx = queue[qi] % w;
    const cz = (queue[qi] / w) | 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      const n = nz * w + nx;
      if (seen[n] || !free[n]) continue;
      seen[n] = 1;
      queue.push(n);
    }
  }
  for (const s of RESCUE_SPOTS) {
    it(`${s.name} is deep and reachable`, () => {
      expect(depthAt(s.x, s.z)).toBeGreaterThan(4);
      expect(depthAt(s.x + 16, s.z)).toBeGreaterThan(3);
      expect(depthAt(s.x - 16, s.z)).toBeGreaterThan(3);
      expect(depthAt(s.x, s.z + 16)).toBeGreaterThan(3);
      expect(depthAt(s.x, s.z - 16)).toBeGreaterThan(3);
      expect(seen[idx(s.x, s.z)]).toBe(1);
    });
  }
  it('time limit grows with distance and offers exist from every port', () => {
    expect(rescueTimeLimit(600)).toBeGreaterThan(rescueTimeLimit(300));
    for (const id of ['georgetown', 'palm', 'pelican', 'cutlass', 'sunset']) {
      const m = makeRescue(id, () => 0.5)!;
      expect(m, id).toBeTruthy();
      expect(m.rescue!.limitSec).toBeGreaterThanOrEqual(40);
    }
  });
});
