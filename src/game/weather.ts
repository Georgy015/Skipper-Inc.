import type { Params } from '../params';

export type SeaState = 'Glassy calm' | 'Light chop' | 'Fresh breeze' | 'Rough' | 'Storm';

export const PRESETS: Record<SeaState, Partial<Params>> = {
  'Glassy calm': { waveScale: 0.12, choppiness: 0.4, windSpeed: 1, cloudCover: 0.15 },
  'Light chop': { waveScale: 0.35, choppiness: 0.6, windSpeed: 4, cloudCover: 0.3 },
  'Fresh breeze': { waveScale: 0.7, choppiness: 0.7, windSpeed: 8, cloudCover: 0.4 },
  Rough: { waveScale: 1.4, choppiness: 0.85, windSpeed: 14, cloudCover: 0.8 },
  Storm: { waveScale: 2.6, choppiness: 0.95, windSpeed: 22, cloudCover: 1 },
};

/** Calmest to wildest: the weather moves up and down this scale, mostly one step at a time. */
const ORDER: SeaState[] = ['Glassy calm', 'Light chop', 'Fresh breeze', 'Rough', 'Storm'];

/** How often each sea state comes round: fresh breeze most, then light chop, rough, glassy calm, storm. */
export const WEIGHTS: Record<SeaState, number> = { 'Fresh breeze': 40, 'Light chop': 26, Rough: 16, 'Glassy calm': 11, Storm: 7 };

const ARRIVES: Record<SeaState, string> = {
  'Glassy calm': 'The wind has dropped: glassy calm.',
  'Light chop': 'The sea is settling into a light chop.',
  'Fresh breeze': 'A fresh breeze is blowing in.',
  Rough: 'The sea is getting rough. Take care out there.',
  Storm: 'Storm warning! Heavy seas rolling in.',
};

const NUMERIC = ['waveScale', 'choppiness', 'windSpeed', 'cloudCover'] as const;

/** Picks the next sea state: any state but the current one, with nearby states far more likely. */
export function nextState(cur: SeaState, rnd: () => number): SeaState {
  const ci = ORDER.indexOf(cur);
  let total = 0;
  const w = ORDER.map((s, i) => {
    if (i === ci) return 0;
    const d = Math.abs(i - ci);
    const v = WEIGHTS[s] * (d === 1 ? 1 : d === 2 ? 0.2 : 0.04);
    total += v;
    return v;
  });
  let r = rnd() * total;
  for (let i = 0; i < ORDER.length; i++) {
    r -= w[i];
    if (r <= 0 && w[i] > 0) return ORDER[i];
  }
  return ORDER[(ci + 1) % ORDER.length];
}

/** Weather that drifts between sea states: it holds each for a few minutes, then eases into the next. */
export class Weather {
  state: SeaState = 'Fresh breeze';
  auto = true;
  private from: Partial<Params> = {};
  private to: SeaState = 'Fresh breeze';
  private blend = 1; // 1 = arrived
  private hold = 120;
  private sinceApply = 0;

  constructor(private readonly p: Params, private readonly rnd: () => number = Math.random, private readonly onArrive: (msg: string, state: SeaState) => void = () => {}) {}

  /** Jump straight to a sea state (testing) and stop the automatic changes. */
  setManual(s: SeaState): void {
    this.auto = false;
    this.state = s;
    this.to = s;
    this.blend = 1;
    Object.assign(this.p, PRESETS[s]);
  }

  setAuto(): void {
    this.auto = true;
    this.hold = 60;
  }

  /** Advances the weather; returns true when the sea parameters changed enough to refresh the scene. */
  update(dt: number): boolean {
    if (!this.auto) return false;
    let changed = false;
    if (this.blend >= 1) {
      this.hold -= dt;
      if (this.hold <= 0) {
        const next = nextState(this.state, this.rnd);
        this.to = next;
        this.from = {};
        for (const k of NUMERIC) this.from[k] = this.p[k];
        this.blend = 0;
        this.onArrive(ARRIVES[next], next);
      }
    } else {
      this.blend = Math.min(1, this.blend + dt / 45);
      const e = this.blend * this.blend * (3 - 2 * this.blend);
      for (const k of NUMERIC) this.p[k] = (this.from[k] as number) + ((PRESETS[this.to][k] as number) - (this.from[k] as number)) * e;
      changed = true;
      if (this.blend >= 1) {
        this.state = this.to;
        this.hold = this.state === 'Storm' ? 90 + this.rnd() * 60 : 150 + this.rnd() * 150;
      }
    }
    if (!changed) return false;
    this.sinceApply += dt;
    if (this.sinceApply < 1.2 && this.blend < 1) return false;
    this.sinceApply = 0;
    return true;
  }
}
