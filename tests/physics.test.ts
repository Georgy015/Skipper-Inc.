import { beforeEach, describe, expect, it } from 'vitest';
import { BoatPhysics } from '../src/boat/physics';
import { surfacePoint, updateWaves, waterHeight } from '../src/ocean/waves';
import { MS_TO_KN, P, resetParams } from '../src/params';

const DEG = 180 / Math.PI;

function sim(b: BoatPhysics, seconds: number, throttle: number, steer: number, t0 = 0): number {
  let t = t0;
  const dt = 1 / 60;
  b.throttle = throttle;
  for (let i = 0; i < seconds * 60; i++) {
    t += dt;
    b.steer += (steer - b.steer) * Math.min(1, dt * 6);
    b.step(dt, t);
  }
  return t;
}

describe('waves', () => {
  beforeEach(() => {
    resetParams();
    P.waveScale = 1.4;
    updateWaves();
  });
  it('waterHeight inverts the Gerstner horizontal displacement', () => {
    for (const [x, z, t] of [[3, -7, 1.2], [120, 44, 9], [-80, 15, 30]]) {
      const [sx, sy, sz] = surfacePoint(x, z, t);
      expect(waterHeight(sx, sz, t)).toBeCloseTo(sy, 3);
    }
  });
});

describe('boat feel (smallest fishing boat)', () => {
  beforeEach(() => {
    resetParams();
    P.waveScale = 0;
    P.windSpeed = 0;
    updateWaves();
  });

  /** Drive through the real control path (lever eases back when W is released). */
  function drive(b: BoatPhysics, seconds: number, throttleDir: number, steer: number, t0: number): number {
    let t = t0;
    const dt = 1 / 60;
    for (let i = 0; i < seconds * 60; i++) {
      t += dt;
      b.control(dt, throttleDir, steer);
      b.step(dt, t);
    }
    return t;
  }

  it('floats level in flat water', () => {
    const b = new BoatPhysics();
    sim(b, 15, 0, 0);
    expect(Math.abs(b.pos.y)).toBeLessThan(0.3);
    expect(Math.abs(b.pitch * DEG)).toBeLessThan(1);
    expect(Math.abs(b.roll * DEG)).toBeLessThan(1);
  });

  it('is slow: ~11-13 kn flat out, displacement hull (no planing)', () => {
    const b = new BoatPhysics();
    sim(b, 60, 1, 0);
    const kn = b.forwardSpeed * MS_TO_KN;
    console.log('top speed', kn.toFixed(1), 'kn; planing', b.planing.toFixed(2));
    expect(kn).toBeGreaterThan(6);
    expect(kn).toBeLessThan(14);
    expect(b.planing).toBeLessThan(0.1);
  });

  it('slows down gradually when W is released', () => {
    const b = new BoatPhysics();
    let t = drive(b, 25, 1, 0, 0);
    const v0 = b.forwardSpeed;
    t = drive(b, 4, 0, 0, t);
    const v4 = b.forwardSpeed;
    t = drive(b, 8, 0, 0, t);
    const v12 = b.forwardSpeed;
    t = drive(b, 15, 0, 0, t);
    const v27 = b.forwardSpeed;
    console.log('coast kn:', [v0, v4, v12, v27].map((v) => (v * MS_TO_KN).toFixed(1)).join(' -> '), '(0s, 4s, 12s, 27s)');
    expect(v4).toBeGreaterThan(v0 * 0.5); // not an instant stop
    expect(v12).toBeLessThan(v0 * 0.6);
    expect(v27).toBeLessThan(v0 * 0.25);
  });

  it('turns slowly and banks into the turn', () => {
    const b = new BoatPhysics();
    let t = drive(b, 25, 1, 0, 0);
    t = drive(b, 6, 1, 1, t);
    const rate = b.w.y;
    console.log('hard starboard at', (b.forwardSpeed * MS_TO_KN).toFixed(1), 'kn: yaw rate', rate.toFixed(2), 'rad/s, roll', (b.roll * DEG).toFixed(1));
    expect(rate).toBeLessThan(-0.12); // clockwise
    expect(rate).toBeGreaterThan(-0.6);
    expect(b.roll).toBeGreaterThan(0);
    void t;
  });
});

describe('never capsizes', () => {
  beforeEach(() => resetParams());
  const scenarios: [string, number, number, number][] = [
    ['rough, full throttle, zig-zag 0.7 s', 1.4, 14, 0.7],
    ['storm, full throttle, zig-zag 1.1 s', 2.8, 22, 1.1],
    ['storm, full throttle, zig-zag 0.4 s', 2.8, 22, 0.4],
    ['storm, half throttle, hold hard over', 2.8, 22, 999],
  ];
  for (const [name, scale, wind, period] of scenarios) {
    it(name, () => {
      P.waveScale = scale;
      P.windSpeed = wind;
      updateWaves();
      const b = new BoatPhysics();
      let t = 0;
      let maxRoll = 0;
      let maxPitch = 0;
      for (let i = 0; i < 60 * 90; i++) {
        t += 1 / 60;
        const steer = period > 100 ? 1 : Math.sin((t / period) * Math.PI) > 0 ? 1 : -1;
        b.control(1 / 60, period > 100 ? 0.5 : 1, steer);
        b.throttle = period > 100 ? 0.5 : 1;
        b.step(1 / 60, t);
        maxRoll = Math.max(maxRoll, Math.abs(b.roll));
        maxPitch = Math.max(maxPitch, Math.abs(b.pitch));
        expect(Number.isFinite(b.pos.y)).toBe(true);
      }
      console.log(name, '-> max roll', (maxRoll * DEG).toFixed(1), 'max pitch', (maxPitch * DEG).toFixed(1), 'comfort', b.comfort.toFixed(0));
      expect(maxRoll * DEG).toBeLessThanOrEqual(P.rollHardDeg + 0.5);
      expect(maxPitch * DEG).toBeLessThanOrEqual(P.pitchHardDeg + 0.5);
    });
  }
});
