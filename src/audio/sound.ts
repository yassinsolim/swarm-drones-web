const KEY = 'swarm-command-muted';

interface Voice { set(pitch: number, level: number): void }

/** All sound is made here from oscillators and noise. Starts with the first click or key, as browsers require. */
export class Sound {
  muted: boolean;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private swarm!: Voice;
  private racer!: Voice;
  private air!: { gain: GainNode; filter: BiquadFilterNode };

  constructor() {
    let stored: string | null = null;
    try { stored = localStorage.getItem(KEY); } catch { /* Private mode. */ }
    this.muted = stored === '1';
    const start = (): void => {
      if (!this.ctx) this.build();
      if (this.ctx!.state === 'suspended' && !document.hidden) void this.ctx!.resume();
    };
    addEventListener('pointerdown', start);
    addEventListener('keydown', start);
    document.addEventListener('visibilitychange', () => { if (this.ctx) void (document.hidden ? this.ctx.suspend() : this.ctx.resume()); });
  }

  setMuted(on: boolean): void {
    this.muted = on;
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* Private mode. */ }
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0 : 0.6, this.ctx.currentTime, 0.05);
  }

  private build(): void {
    const ctx = (this.ctx = new AudioContext());
    this.master = new GainNode(ctx, { gain: this.muted ? 0 : 0.6 });
    this.master.connect(new DynamicsCompressorNode(ctx, { threshold: -18, ratio: 5 })).connect(ctx.destination);

    const noise = new AudioBuffer({ length: ctx.sampleRate * 2, sampleRate: ctx.sampleRate });
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Many slightly different motors: detuned voices that beat against each other, spread left to right.
    this.swarm = this.motors([1, 1.007, 1.5, 1.513, 2.02, 2.98], 'triangle', 900, 0.11);
    // One racer: blade tone with strong harmonics.
    this.racer = this.motors([1, 1.012, 2.01, 3.02], 'sawtooth', 3200, 0.05);

    const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 500, Q: 0.6 }), gain = new GainNode(ctx, { gain: 0 });
    const wind = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
    wind.connect(filter).connect(gain).connect(this.master);
    wind.start();
    this.air = { gain, filter };
  }

  private motors(ratios: number[], type: OscillatorType, cutoff: number, level: number): Voice {
    const ctx = this.ctx!, sum = new GainNode(ctx, { gain: 0 }), low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: cutoff, Q: 0.4 });
    low.connect(sum).connect(this.master);
    const voices = ratios.map((ratio, i) => {
      const osc = new OscillatorNode(ctx, { type, frequency: 100 * ratio });
      osc.connect(new GainNode(ctx, { gain: 1 / (i + 1) })).connect(new StereoPannerNode(ctx, { pan: ((i / (ratios.length - 1)) * 2 - 1) * 0.6 })).connect(low);
      osc.start();
      return { osc, ratio };
    });
    return {
      set(pitch, loud) {
        for (const { osc, ratio } of voices) osc.frequency.setTargetAtTime(pitch * ratio, ctx.currentTime, 0.06);
        low.frequency.setTargetAtTime(cutoff * (0.6 + pitch / 300), ctx.currentTime, 0.08);
        sum.gain.setTargetAtTime(loud * level, ctx.currentTime, 0.1);
      },
    };
  }

  /** Thrust as a share of hover thrust, speeds in m/s. `race` is null outside FPV mode. */
  update(flying: boolean, speed: number, wind: number, race: { thrust: number; speed: number } | null): void {
    if (!this.ctx) return;
    this.swarm.set(104 + speed * 5, flying ? (race ? 0.35 : 0.8 + Math.min(speed / 14, 0.5)) : 0);
    this.racer.set(race ? 130 + 125 * race.thrust : 130, race ? 0.7 + 0.35 * race.thrust : 0);
    const rush = Math.max(wind / 22, race ? race.speed / 34 : 0), t = this.ctx.currentTime;
    this.air.gain.gain.setTargetAtTime(Math.min(rush, 1) ** 1.6 * 0.3, t, 0.2);
    this.air.filter.frequency.setTargetAtTime(280 + rush * 900, t, 0.2);
  }

  private tone(frequency: number, at: number, length: number, level: number, type: OscillatorType = 'sine', to = frequency): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + at, osc = new OscillatorNode(ctx, { type, frequency }), gain = new GainNode(ctx, { gain: 0 });
    osc.frequency.setValueAtTime(frequency, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + length);
  }

  gate(): void { this.tone(880, 0, 0.5, 0.22); this.tone(1320, 0.07, 0.6, 0.18); this.tone(2640, 0.07, 0.3, 0.05); }
  lap(): void { [660, 880, 1100, 1320].forEach((f, i) => this.tone(f, i * 0.09, 0.7, 0.2)); }
  clip(): void { this.tone(160, 0, 0.3, 0.4, 'square', 50); }
  fail(): void { this.tone(620, 0, 0.9, 0.14, 'triangle', 90); this.tone(470, 0.06, 0.9, 0.12, 'triangle', 70); }
}
