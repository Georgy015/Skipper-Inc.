import { beforeEach, describe, expect, it } from 'vitest';
import { BoatPhysics } from '../src/boat/physics';
import { BOATS, boatById } from '../src/data/boats';
import { updateWaves } from '../src/ocean/waves';
import { DEFAULTS, MS_TO_KN, P } from '../src/params';

const DEG = 180 / Math.PI;

function run(id: string, seconds: number, throttle: number, steer: number, wave = 0) {
  const spec = boatById(id);
  Object.assign(P, DEFAULTS, spec.tune, { waveScale: wave, windSpeed: 0 });
  updateWaves();
  const b = new BoatPhysics(spec);
  let t = 0;
  const dt = 1 / 60;
  b.throttle = throttle;
  let maxRoll = 0;
  let maxPitch = 0;
  for (let i = 0; i < seconds * 60; i++) {
    t += dt;
    b.steer += (steer - b.steer) * Math.min(1, dt * 6);
    b.step(dt, t);
    maxRoll = Math.max(maxRoll, Math.abs(b.roll));
    maxPitch = Math.max(maxPitch, Math.abs(b.pitch));
  }
  return { b, maxRoll: maxRoll * DEG, maxPitch: maxPitch * DEG, knots: b.forwardSpeed * MS_TO_KN };
}

describe('every boat in the fleet', () => {
  beforeEach(() => updateWaves());
  for (const spec of BOATS) {
    it(`${spec.name}: floats level, reaches a sensible top speed and turns without capsizing`, () => {
      const idle = run(spec.id, 8, 0, 0);
      expect(idle.b.pos.y).toBeGreaterThan(-1.2);
      expect(idle.b.pos.y).toBeLessThan(0.6);
      expect(idle.maxRoll).toBeLessThan(5);
      const fast = run(spec.id, 70, 1, 0);
      expect(fast.knots).toBeGreaterThan(8);
      expect(fast.knots).toBeLessThan(45);
      const turn = run(spec.id, 40, 1, 1);
      expect(turn.maxRoll).toBeLessThan(40);
      expect(Math.abs(turn.b.heading)).toBeGreaterThan(0);
      const rough = run(spec.id, 40, 1, 0.4, 1.2);
      expect(rough.maxRoll).toBeLessThan(40);
      process.stdout.write(['STAT', spec.name, 'idle y', idle.b.pos.y.toFixed(2), 'top kn', fast.knots.toFixed(1), 'turn roll', turn.maxRoll.toFixed(1), 'rough roll/pitch', rough.maxRoll.toFixed(1), rough.maxPitch.toFixed(1)].join(' ') + '\n');
    });
  }
});
