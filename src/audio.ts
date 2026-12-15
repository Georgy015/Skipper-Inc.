/** Tiny synthesised outboard drone so throttle changes can be felt, not just seen. */
export class EngineAudio {
  private ctx?: AudioContext;
  private osc?: OscillatorNode;
  private osc2?: OscillatorNode;
  private gain?: GainNode;
  private filter?: BiquadFilterNode;
  private noiseGain?: GainNode;
  muted = false;

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.osc = ctx.createOscillator();
    this.osc.type = 'sawtooth';
    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'square';
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.osc.connect(this.filter);
    this.osc2.connect(this.filter);
    this.filter.connect(this.gain).connect(ctx.destination);
    this.osc.start();
    this.osc2.start();

    // water rush: looped white noise
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 900;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0;
    src.connect(nf).connect(this.noiseGain).connect(ctx.destination);
    src.start();
  }

  toggleMute(): void {
    this.muted = !this.muted;
  }

  update(rpm: number, speed: number, slam: number): void {
    if (!this.ctx || !this.osc || !this.osc2 || !this.gain || !this.filter || !this.noiseGain) return;
    const now = this.ctx.currentTime;
    const f = 38 + rpm * 85;
    this.osc.frequency.setTargetAtTime(f, now, 0.08);
    this.osc2.frequency.setTargetAtTime(f * 0.5, now, 0.08);
    this.filter.frequency.setTargetAtTime(180 + rpm * 700, now, 0.1);
    const v = this.muted ? 0 : 0.05 + rpm * 0.09;
    this.gain.gain.setTargetAtTime(v, now, 0.1);
    this.noiseGain.gain.setTargetAtTime(this.muted ? 0 : Math.min(0.12, speed * 0.006 + slam * 0.1), now, 0.1);
  }
}
