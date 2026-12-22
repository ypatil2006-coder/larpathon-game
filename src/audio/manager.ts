/**
 * Pure Web Audio API calm procedural soundscape (zero external audio downloads!).
 * Unlocks safely on the first user gesture and never throws in headless browsers.
 */
const PENTATONIC_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
// Nostalgic warm C-major / F-Lydian chord progression evoking quiet solo felt-piano ambience
const CHORD_PROGRESSION_HZ: number[][] = [
  [174.61, 220.0, 261.63, 329.63], // Fmaj7
  [164.81, 196.0, 246.94, 293.66], // Em7
  [146.83, 174.61, 220.0, 329.63], // Dm9
  [130.81, 196.0, 246.94, 293.66], // Cmaj9
  [110.0, 164.81, 196.0, 261.63],  // Am7
  [174.61, 220.0, 261.63, 392.0],  // Fmaj9
];
// Sparse contemplative felt-piano melody pool (C4–E5 range)
const MELODY_PHRASES_HZ: number[][] = [
  [523.25, 493.88, 392.0, 329.63],
  [440.0, 523.25, 392.0, 293.66],
  [329.63, 392.0, 440.0, 523.25, 493.88],
  [587.33, 523.25, 440.0, 392.0],
  [659.25, 523.25, 493.88, 392.0],
];
const SPARKLE_HZ = [1174.66, 1318.51, 1479.98, 1760.0, 1975.53, 2349.32];

/** Generates a warm, velvety stereo hall impulse response for nostalgic felt-piano reverb. */
function createWarmHallImpulse(ctx: AudioContext, seconds = 3.6): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, 2.8) * (1 - Math.exp(-i / (ctx.sampleRate * 0.015)));
      const white = Math.random() * 2 - 1;
      // Gentle damping keeps reverb cozy and warm, never metallic or hissy
      lp = lp * 0.68 + white * 0.32;
      data[i] = lp * env * 0.85;
    }
  }
  return impulse;
}

export class CalmAudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private musicGain: GainNode | null = null;
  private chordBus: GainNode | null = null;
  private melodyBus: GainNode | null = null;
  private waterGain: GainNode | null = null;
  private waterFilter: BiquadFilterNode | null = null;
  private sparkleGain: GainNode | null = null;
  private sparkleBus: GainNode | null = null;
  private nextChordAt = 0;
  private nextMelodyAt = 0;
  private nextSparkleAt = 0;
  private chordIdx = 0;
  private phraseIdx = 0;
  private phraseNoteIdx = 0;
  private muted = false;
  private started = false;

  unlock(): void {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;
      const master = ctx.createGain();
      this.masterGain = master;
      master.gain.value = this.muted ? 0 : 0.35;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.knee.value = 6;
      limiter.ratio.value = 8;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      master.connect(limiter);
      limiter.connect(ctx.destination);

      // Gentle breathing air/sea noise bed (lowpass-filtered pink-ish buffer)
      const bufLen = ctx.sampleRate * 3;
      const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < bufLen; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.025 * white) / 1.025;
        data[i] = last * 2.2;
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;

      this.droneFilter = ctx.createBiquadFilter();
      this.droneFilter.type = 'lowpass';
      this.droneFilter.frequency.value = 420;
      this.droneFilter.Q.value = 0.7;

      this.droneGain = ctx.createGain();
      this.droneGain.gain.value = 0.16;

      noiseSrc.connect(this.droneFilter);
      this.droneFilter.connect(this.droneGain);
      this.droneGain.connect(master);
      noiseSrc.start();

      // Warm felt-piano + lush hall reverb bus (audible softly on menu too!)
      const musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 1850;
      musicFilter.Q.value = 0.45;
      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = 0;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.62;
      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.52;
      const reverb = ctx.createConvolver();
      reverb.buffer = createWarmHallImpulse(ctx, 3.6);

      musicFilter.connect(dryGain);
      musicFilter.connect(reverb);
      reverb.connect(wetGain);
      dryGain.connect(this.musicGain);
      wetGain.connect(this.musicGain);
      this.musicGain.connect(master);

      this.chordBus = ctx.createGain();
      this.chordBus.gain.value = 0.14;
      this.chordBus.connect(musicFilter);
      this.melodyBus = ctx.createGain();
      this.melodyBus.gain.value = 0.24;
      this.melodyBus.connect(musicFilter);

      // Boat water swish: looping filtered-noise band whose center and level follow speed
      const waterSrc = ctx.createBufferSource();
      waterSrc.buffer = noiseBuf;
      waterSrc.loop = true;
      this.waterFilter = ctx.createBiquadFilter();
      this.waterFilter.type = 'bandpass';
      this.waterFilter.frequency.value = 650;
      this.waterFilter.Q.value = 0.7;
      this.waterGain = ctx.createGain();
      this.waterGain.gain.value = 0;
      waterSrc.connect(this.waterFilter);
      this.waterFilter.connect(this.waterGain);
      this.waterGain.connect(master);
      waterSrc.start();

      // Carpet sparkle bus for short high glints
      this.sparkleBus = ctx.createGain();
      this.sparkleBus.gain.value = 0.02;
      this.sparkleGain = ctx.createGain();
      this.sparkleGain.gain.value = 0;
      this.sparkleBus.connect(this.sparkleGain);
      this.sparkleGain.connect(master);

      this.nextChordAt = ctx.currentTime + 0.5;
      this.nextMelodyAt = ctx.currentTime + 2.3;
      this.nextSparkleAt = ctx.currentTime + 0.35;
      this.started = true;
    } catch {
      // Ignore Web Audio errors on restricted/headless environments
    }
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.35, this.ctx.currentTime, 0.08);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  updateAmbience(dayFactor: number, activePlay: boolean, mode = '', speedPct = 0): void {
    if (
      !this.ctx ||
      !this.droneFilter ||
      !this.droneGain ||
      !this.musicGain ||
      !this.waterGain ||
      !this.waterFilter ||
      !this.sparkleGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const targetFreq = activePlay ? 360 + dayFactor * 420 : 280 + dayFactor * 220;
    const targetGain = activePlay ? 0.18 : 0.08;
    this.droneFilter.frequency.setTargetAtTime(targetFreq, now, 0.25);
    this.droneGain.gain.setTargetAtTime(targetGain, now, 0.25);

    const rawSpeed = Number.isFinite(speedPct) ? speedPct : 0;
    const speed = Math.min(1, Math.max(0, rawSpeed > 1.5 ? rawSpeed / 100 : rawSpeed));
    const boat = activePlay && mode === 'boat';
    const carpet = activePlay && mode === 'carpet';
    const audible = !this.muted;

    // Gentle felt-piano plays softly on title screen (0.6x) and blooms during flight/sailing (1.0x)
    this.musicGain.gain.setTargetAtTime(activePlay ? 1.0 : 0.6, now, 0.55);

    const lapping = 0.85 + 0.15 * Math.sin(now * 2.4 + dayFactor * 2);
    this.waterFilter.frequency.setTargetAtTime(480 + speed * 1500, now, 0.22);
    this.waterGain.gain.setTargetAtTime(boat ? (0.006 + speed * 0.014) * lapping : 0, now, 0.22);

    this.sparkleGain.gain.setTargetAtTime(carpet ? 0.02 + speed * 0.03 : 0, now, 0.2);

    if (audible) {
      if (now >= this.nextChordAt) {
        const chord = CHORD_PROGRESSION_HZ[this.chordIdx % CHORD_PROGRESSION_HZ.length];
        this.scheduleChord(now + 0.04, chord);
        this.chordIdx = (this.chordIdx + 1) % CHORD_PROGRESSION_HZ.length;
        // Slow unhurried breathing chords (7.4–9.2s apart)
        this.nextChordAt = now + 7.4 + Math.random() * 1.8;
      }
      if (now >= this.nextMelodyAt) {
        const phrase = MELODY_PHRASES_HZ[this.phraseIdx % MELODY_PHRASES_HZ.length];
        const noteHz = phrase[this.phraseNoteIdx % phrase.length];
        // Occasional warm octave-up shimmer note just like nostalgic solo piano cues
        const finalHz = Math.random() < 0.22 ? noteHz * 2 : noteHz;
        this.scheduleFeltPianoNote(now + 0.04, finalHz, 0.42 + Math.random() * 0.24, 3.8 + Math.random() * 1.8, this.melodyBus!);
        this.phraseNoteIdx++;
        if (this.phraseNoteIdx >= phrase.length) {
          this.phraseNoteIdx = 0;
          this.phraseIdx = (this.phraseIdx + 1 + Math.floor(Math.random() * 2)) % MELODY_PHRASES_HZ.length;
          // Pause thoughtfully between phrases so the silence breathes
          this.nextMelodyAt = now + 3.4 + Math.random() * 2.2;
        } else {
          this.nextMelodyAt = now + 1.15 + Math.random() * 1.15;
        }
      }
    }

    if (!carpet) {
      this.nextSparkleAt = now + 0.35;
    } else if (audible && now >= this.nextSparkleAt) {
      const interval = Math.max(0.24, 0.85 - speed * 0.55) + Math.random() * 0.24;
      this.scheduleSparkle(now + 0.03, speed);
      this.nextSparkleAt = now + interval;
    }
  }

  private cleanupOnEnd(osc: OscillatorNode, nodes: AudioNode[]): void {
    osc.onended = () => {
      for (const node of nodes) node.disconnect();
    };
  }

  /** Warm felt upright piano voice: soft wooden hammer transient + gently damped harmonics. */
  private scheduleFeltPianoNote(
    t: number,
    freq: number,
    velocity: number,
    duration: number,
    bus: GainNode,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const noteGain = ctx.createGain();
    noteGain.gain.setValueAtTime(0.0001, t);
    noteGain.gain.linearRampToValueAtTime(velocity, t + 0.018);
    noteGain.gain.exponentialRampToValueAtTime(velocity * 0.42, t + 0.55);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    // Slight per-note warm micro-detune for organic upright-piano character
    const drift = (Math.random() - 0.5) * 3.5;

    const fund = ctx.createOscillator();
    fund.type = 'sine';
    fund.frequency.setValueAtTime(freq, t);
    fund.detune.setValueAtTime(drift, t);

    const h2 = ctx.createOscillator();
    h2.type = 'triangle';
    h2.frequency.setValueAtTime(freq * 2.001, t);
    h2.detune.setValueAtTime(-drift * 0.7, t);
    const h2Gain = ctx.createGain();
    h2Gain.gain.setValueAtTime(0.24 * velocity, t);
    h2Gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(duration * 0.65, 2.2));

    const h3 = ctx.createOscillator();
    h3.type = 'sine';
    h3.frequency.setValueAtTime(freq * 3.002, t);
    const h3Gain = ctx.createGain();
    h3Gain.gain.setValueAtTime(0.07 * velocity, t);
    h3Gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(duration * 0.35, 1.1));

    fund.connect(noteGain);
    h2.connect(h2Gain);
    h2Gain.connect(noteGain);
    h3.connect(h3Gain);
    h3Gain.connect(noteGain);
    noteGain.connect(bus);

    fund.start(t);
    h2.start(t);
    h3.start(t);
    fund.stop(t + duration + 0.08);
    h2.stop(t + duration + 0.08);
    h3.stop(t + duration + 0.08);
    this.cleanupOnEnd(fund, [fund, h2, h3, h2Gain, h3Gain, noteGain]);
  }

  private scheduleChord(t: number, chord: number[]): void {
    const ctx = this.ctx;
    const bus = this.chordBus;
    if (!ctx || !bus) return;
    for (let i = 0; i < chord.length; i++) {
      // Gentle slow rolled arpeggio just like two hands resting softly on warm piano keys
      const t0 = t + i * (0.28 + Math.random() * 0.14);
      this.scheduleFeltPianoNote(t0, chord[i], 0.34 - i * 0.03, 6.2 + Math.random() * 1.4, bus);
    }
  }

  private scheduleSparkle(t: number, speed: number): void {
    const ctx = this.ctx;
    const bus = this.sparkleBus;
    if (!ctx || !bus) return;
    const count = Math.random() < 0.35 + speed * 0.35 ? 2 : 1;
    for (let j = 0; j < count; j++) {
      const t0 = t + j * (0.07 + Math.random() * 0.07);
      const freq = SPARKLE_HZ[Math.floor(Math.random() * SPARKLE_HZ.length)];
      const dur = 0.38 + Math.random() * 0.18 + speed * 0.12;
      const peak = 0.55 + Math.random() * 0.15;
      const osc = ctx.createOscillator();
      const partial = ctx.createOscillator();
      const overGain = ctx.createGain();
      const g = ctx.createGain();
      osc.type = 'sine';
      partial.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      partial.frequency.setValueAtTime(freq * 2.01, t0);
      overGain.gain.value = 0.22;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      partial.connect(overGain);
      overGain.connect(g);
      g.connect(bus);
      osc.start(t0);
      partial.start(t0);
      osc.stop(t0 + dur + 0.05);
      partial.stop(t0 + dur + 0.05);
      this.cleanupOnEnd(osc, [g, overGain, osc, partial]);
    }
  }

  playChime(stepIndex = 0): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freq = PENTATONIC_HZ[Math.abs(stepIndex) % PENTATONIC_HZ.length];

    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const g = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, now);

    const overGain = this.ctx.createGain();
    overGain.gain.value = 0.14;

    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.28, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.05);

    osc.connect(g);
    overtone.connect(overGain);
    overGain.connect(g);
    g.connect(this.masterGain);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 1.1);
    overtone.stop(now + 1.1);
  }

  playExhale(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [196.0, 293.66, 392.0];
    for (let i = 0; i < notes.length; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], now + i * 0.04);
      osc.frequency.exponentialRampToValueAtTime(notes[i] * 1.12, now + 0.85);
      g.gain.setValueAtTime(0.001, now + i * 0.04);
      g.gain.exponentialRampToValueAtTime(0.11, now + 0.14 + i * 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + i * 0.04);
      osc.stop(now + 1.3);
    }
  }

  playModeSwitch(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(329.63, now);
    osc.frequency.exponentialRampToValueAtTime(440.0, now + 0.16);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.14, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  playRouteCleared(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = [261.63, 329.63, 392.0, 523.25, 659.25];
    chord.forEach((f, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      const t0 = now + idx * 0.11;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 1.6);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t0);
      osc.stop(t0 + 1.65);
    });
  }
}
