export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private muted = false;
  private ambientStarted = false;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.45;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.ambientStarted && this.ctx && this.masterGain) {
      this.startAmbientBed();
    }
  }

  private startAmbientBed(): void {
    if (!this.ctx || !this.masterGain) return;
    this.ambientStarted = true;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // Soft pink/brown noise for calming sea breeze
      data[i] = (last + 0.025 * white) / 1.025;
      last = data[i];
      data[i] *= 2.8;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.6;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.18;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();
    this.windFilter = filter;
    this.windGain = gain;
  }

  setClarity(clarity: number): void {
    if (!this.ctx || !this.windFilter || !this.windGain) return;
    const now = this.ctx.currentTime;
    const targetFreq = 360 + Math.max(0, Math.min(1, clarity)) * 1650;
    this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.35);
    this.windGain.gain.setTargetAtTime(0.22 - clarity * 0.07, now, 0.35);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, this.ctx.currentTime, 0.05);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  playTone(freq: number, duration = 0.45, gainPeak = 0.22, type: OscillatorType = 'sine'): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gainPeak, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.05);
  }

  playCollect(kind: 'ring' | 'lantern' | 'wisp' | 'storm'): void {
    const notes: Record<typeof kind, number[]> = {
      ring: [523.25, 659.25, 783.99],
      lantern: [392.0, 493.88, 587.33],
      wisp: [659.25, 880.0, 1046.5],
      storm: [293.66, 440.0, 587.33, 880.0],
    };
    const chord = notes[kind];
    chord.forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.65, 0.14, 'triangle'), idx * 55);
    });
  }

  playPulse(): void {
    this.playTone(220, 0.5, 0.18, 'sine');
    setTimeout(() => this.playTone(330, 0.45, 0.12, 'triangle'), 45);
  }

  playModeSwitch(): void {
    this.playTone(440, 0.18, 0.12, 'triangle');
  }

  playDayCleared(): void {
    [261.63, 329.63, 392.0, 493.88, 587.33, 783.99].forEach((f, i) => {
      setTimeout(() => this.playTone(f, 1.4, 0.14, 'triangle'), i * 95);
    });
  }
}
