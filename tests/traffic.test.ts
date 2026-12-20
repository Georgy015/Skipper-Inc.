import { describe, expect, it } from 'vitest';
import { RESCUE_SPOTS } from '../src/game/rescue';
import { depthAt } from '../src/game/terrain';
import { findRoute } from '../src/fx/traffic';

describe('sea traffic routes', () => {
  it('finds deep-water routes between the open-water spots', () => {
    let routes = 0;
    for (let i = 0; i < RESCUE_SPOTS.length; i++) {
      for (let j = i + 1; j < RESCUE_SPOTS.length; j += 3) {
        const a = RESCUE_SPOTS[i];
        const b = RESCUE_SPOTS[j];
        const r = findRoute(a.x, a.z, b.x, b.z);
        if (!r) continue;
        routes++;
        let px = a.x, pz = a.z;
        for (const [x, z] of r) {
          const n = Math.ceil(Math.hypot(x - px, z - pz) / 5);
          for (let s = 0; s <= n; s++) expect(depthAt(px + ((x - px) * s) / n, pz + ((z - pz) * s) / n)).toBeGreaterThan(2.5);
          px = x; pz = z;
        }
      }
    }
    expect(routes).toBeGreaterThan(10);
  });
});
