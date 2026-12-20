import { describe, expect, it } from 'vitest';
import { DEFAULTS, type Params } from '../src/params';
import { Weather, nextState, type SeaState } from '../src/game/weather';

describe('weather', () => {
  it('visits the sea states in the requested order of frequency', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const count: Record<string, number> = {};
    let cur: SeaState = 'Fresh breeze';
    for (let i = 0; i < 20000; i++) {
      cur = nextState(cur, rnd);
      count[cur] = (count[cur] ?? 0) + 1;
    }
    const order = ['Fresh breeze', 'Light chop', 'Rough', 'Glassy calm', 'Storm'];
    for (let i = 1; i < order.length; i++) expect(count[order[i - 1]]).toBeGreaterThan(count[order[i]]);
  });
  it('eases between states and never jumps from calm to storm', () => {
    const p = { ...DEFAULTS } as Params;
    let seed = 7;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const msgs: string[] = [];
    const w = new Weather(p, rnd, (m) => msgs.push(m));
    let last = p.waveScale;
    let maxStep = 0;
    for (let i = 0; i < 60 * 3600; i++) {
      w.update(1 / 60);
      maxStep = Math.max(maxStep, Math.abs(p.waveScale - last));
      last = p.waveScale;
    }
    expect(msgs.length).toBeGreaterThan(5);
    expect(maxStep).toBeLessThan(0.01);
  });
});
