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

describe('boat feel', () => {
  beforeEach(() => {
    resetParams();
    P.waveScale = 0;
    P.windSpeed = 0;
    updateWaves();
  });

  it('floats level in flat water', () => {
    const b = new BoatPhysics();
    sim(b, 15, 0, 0);
    expect(Math.abs(b.pos.y)).toBeLessThan(0.3);
    expect(Math.abs(b.pitch * DEG)).toBeLessThan(1);
    expect(Math.abs(b.roll * DEG)).toBeLessThan(1);
    console.log('rest y', b.pos.y.toFixed(3), 'submerged', b.submerged);
  });

  it('accelerates to a sensible top speed and planes', () => {
    const b = new BoatPhysics();
    let t = sim(b, 6, 1, 0);
    console.log('6s', (b.forwardSpeed * MS_TO_KN).toFixed(1), 'kn');
    t = sim(b, 50, 1, 0, t);
    const kn = b.forwardSpeed * MS_TO_KN;
    console.log('top', kn.toFixed(1), 'kn pitch', (b.pitch * DEG).toFixed(1), 'planing', b.planing.toFixed(2), 'y', b.pos.y.toFixed(2));
    expect(kn).toBeGreaterThan(18);
    expect(kn).toBeLessThan(30);
    expect(b.pitch * DEG).toBeGreaterThan(0);
    expect(b.pitch * DEG).toBeLessThan(10);
  });

  it('turns towards the wheel and banks inwards', () => {
    const b = new BoatPhysics();
    let t = sim(b, 30, 0.7, 0);
    const h0 = b.heading;
    const kn = b.forwardSpeed * MS_TO_KN;
    t = sim(b, 5, 0.7, 1, t);
    let dh = b.heading - h0;
    if (dh < -Math.PI) dh += 2 * Math.PI;
    console.log('speed', kn.toFixed(1), 'kn; after 5s hard starboard: heading +', (dh * DEG).toFixed(0), 'deg, roll', (b.roll * DEG).toFixed(1), 'speed', (b.forwardSpeed * MS_TO_KN).toFixed(1));
    expect(dh).toBeGreaterThan(0.3); // heading grows clockwise = starboard
    expect(b.roll).toBeGreaterThan(0); // starboard side down
    void t;
  });

  it('rides in waves without flipping', () => {
    P.waveScale = 1.2;
    P.windSpeed = 10;
    updateWaves();
    const b = new BoatPhysics();
    let t = sim(b, 10, 0.6, 0);
    let maxRoll = 0;
    let maxPitch = 0;
    for (let i = 0; i < 40; i++) {
      t = sim(b, 1, 0.6, i % 8 < 4 ? 0.3 : -0.3, t);
      maxRoll = Math.max(maxRoll, Math.abs(b.roll));
      maxPitch = Math.max(maxPitch, Math.abs(b.pitch));
      expect(Number.isFinite(b.pos.y)).toBe(true);
    }
    console.log('rough: max roll', (maxRoll * DEG).toFixed(1), 'max pitch', (maxPitch * DEG).toFixed(1), 'comfort', b.comfort.toFixed(0));
    expect(maxRoll * DEG).toBeLessThan(35);
    expect(maxPitch * DEG).toBeLessThan(30);
  });
});
