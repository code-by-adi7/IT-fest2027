/**
 * GTA 6 / Leonida Trailer-inspired Synth-Rock & Vice City Audio Engine.
 * Includes driving 8th-note bass, analog Juno-style pad chords, lead hook,
 * gated-reverb drums, and RPM-reactive car engine synthesis.
 */
export class ViceRadio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineOsc3: OscillatorNode | null = null;
  private engineOsc4: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineFormant: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private isPlaying = false;
  private bgAudio: HTMLAudioElement | null = null;
  private onStateChange?: (playing: boolean) => void;

  constructor(onStateChange?: (playing: boolean) => void) {
    this.onStateChange = onStateChange;
    if (typeof window !== 'undefined') {
      this.bgAudio = new Audio('/audio/flower-in-a-hurricane.mp3');
      this.bgAudio.loop = true;
      // Keep background music subtle (0.22) so car engine sound stays louder
      this.bgAudio.volume = 0.22;
      this.bgAudio.preload = 'auto';
    }
  }

  private ensureContext() {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.24;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    this.initEngine();
  }

  private makeExhaustCurve(): Float32Array<ArrayBuffer> {
    const samples = 256;
    const buffer = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buffer);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * 2.6);
    }
    return curve;
  }

  private initEngine() {
    if (!this.ctx || !this.masterGain || this.engineOsc1) return;

    // 4-harmonic Ferrari flat-plane V8 / V12 exhaust synth
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc3 = this.ctx.createOscillator();
    this.engineOsc4 = this.ctx.createOscillator();

    const shaper = this.ctx.createWaveShaper();
    shaper.curve = this.makeExhaustCurve();

    this.engineFormant = this.ctx.createBiquadFilter();
    this.engineFormant.type = 'peaking';
    this.engineFormant.frequency.value = 920;
    this.engineFormant.Q.value = 2.2;
    this.engineFormant.gain.value = 5.5;

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineFilter.Q.value = 2.8;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.04;

    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'sawtooth';
    this.engineOsc3.type = 'triangle';
    this.engineOsc4.type = 'sawtooth';

    this.engineOsc1.frequency.value = 88;
    this.engineOsc2.frequency.value = 176;
    this.engineOsc3.frequency.value = 264;
    this.engineOsc4.frequency.value = 132;

    this.engineOsc1.connect(shaper);
    this.engineOsc2.connect(shaper);
    this.engineOsc3.connect(shaper);
    this.engineOsc4.connect(shaper);
    shaper.connect(this.engineFormant);
    this.engineFormant.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
    this.engineOsc3.start();
    this.engineOsc4.start();
  }

  public playEngineStart() {
    this.ensureContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    const roarBus = this.ctx.createGain();
    roarBus.gain.value = 0.9;
    roarBus.connect(this.ctx.destination);

    // 1. High-speed Ferrari starter motor (0.0s - 0.30s)
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.095;
      const crank = this.ctx.createOscillator();
      const cFilter = this.ctx.createBiquadFilter();
      const cGain = this.ctx.createGain();
      crank.type = 'sawtooth';
      crank.frequency.setValueAtTime(195, t);
      crank.frequency.linearRampToValueAtTime(260, t + 0.075);
      cFilter.type = 'bandpass';
      cFilter.frequency.value = 680;
      cGain.gain.setValueAtTime(0.32, t);
      cGain.gain.exponentialRampToValueAtTime(0.01, t + 0.085);
      crank.connect(cFilter);
      cFilter.connect(cGain);
      cGain.connect(roarBus);
      crank.start(t);
      crank.stop(t + 0.09);
    }

    // 2. High-revving Ferrari cold-start bark & F1 flare (0.28s - 1.75s)
    const catchTime = now + 0.28;
    const o1 = this.ctx.createOscillator();
    const o2 = this.ctx.createOscillator();
    const o3 = this.ctx.createOscillator();
    const o4 = this.ctx.createOscillator();
    const shaper = this.ctx.createWaveShaper();
    shaper.curve = this.makeExhaustCurve();
    const filter = this.ctx.createBiquadFilter();
    const revGain = this.ctx.createGain();

    o1.type = 'sawtooth';
    o2.type = 'sawtooth';
    o3.type = 'triangle';
    o4.type = 'sawtooth';

    // Sharp flare to ~7000 RPM equivalent, then settle to snappy Italian idle
    o1.frequency.setValueAtTime(95, catchTime);
    o1.frequency.exponentialRampToValueAtTime(265, catchTime + 0.19);
    o1.frequency.exponentialRampToValueAtTime(96, catchTime + 1.25);

    o2.frequency.setValueAtTime(190, catchTime);
    o2.frequency.exponentialRampToValueAtTime(530, catchTime + 0.19);
    o2.frequency.exponentialRampToValueAtTime(192, catchTime + 1.25);

    o3.frequency.setValueAtTime(285, catchTime);
    o3.frequency.exponentialRampToValueAtTime(795, catchTime + 0.19);
    o3.frequency.exponentialRampToValueAtTime(288, catchTime + 1.25);

    o4.frequency.setValueAtTime(142, catchTime);
    o4.frequency.exponentialRampToValueAtTime(398, catchTime + 0.19);
    o4.frequency.exponentialRampToValueAtTime(144, catchTime + 1.25);

    filter.type = 'lowpass';
    filter.Q.value = 3.6;
    filter.frequency.setValueAtTime(720, catchTime);
    filter.frequency.exponentialRampToValueAtTime(3600, catchTime + 0.18);
    filter.frequency.exponentialRampToValueAtTime(520, catchTime + 1.25);

    revGain.gain.setValueAtTime(0.01, catchTime);
    revGain.gain.linearRampToValueAtTime(0.68, catchTime + 0.11);
    revGain.gain.exponentialRampToValueAtTime(0.001, catchTime + 1.42);

    o1.connect(shaper);
    o2.connect(shaper);
    o3.connect(shaper);
    o4.connect(shaper);
    shaper.connect(filter);
    filter.connect(revGain);
    revGain.connect(roarBus);

    o1.start(catchTime);
    o2.start(catchTime);
    o3.start(catchTime);
    o4.start(catchTime);
    o1.stop(catchTime + 1.45);
    o2.stop(catchTime + 1.45);
    o3.stop(catchTime + 1.45);
    o4.stop(catchTime + 1.45);
  }

  public updateEngine(mph: number, isDecelerating: boolean) {
    if (
      !this.ctx ||
      !this.engineOsc1 ||
      !this.engineOsc2 ||
      !this.engineOsc3 ||
      !this.engineOsc4 ||
      !this.engineFilter ||
      !this.engineFormant ||
      !this.engineGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const speedNorm = Math.min(1, Math.max(0, mph / 150));

    // 6-speed F1 paddle-shift RPM curve
    let rpm = 0.14;
    if (mph >= 2) {
      const gearFloat = speedNorm * 5.2;
      const gearProgress = gearFloat - Math.floor(gearFloat);
      rpm = Math.min(1, 0.32 + gearProgress * 0.56 + speedNorm * 0.16);
    }

    const baseFreq = 62 + rpm * 195;
    const targetFilter = isDecelerating
      ? 380 + rpm * 1100
      : 460 + rpm * 2650;
    const targetVol = mph < 2 ? 0.085 : isDecelerating ? 0.15 : 0.22 + rpm * 0.16;

    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.055);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 2, now, 0.055);
    this.engineOsc3.frequency.setTargetAtTime(baseFreq * 3, now, 0.055);
    this.engineOsc4.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.055);
    this.engineFormant.frequency.setTargetAtTime(750 + rpm * 850, now, 0.07);
    this.engineFilter.frequency.setTargetAtTime(targetFilter, now, 0.065);
    this.engineGain.gain.setTargetAtTime(targetVol, now, 0.075);
  }

  public start(fadeDelayMs = 0) {
    if (this.isPlaying) return;
    this.ensureContext();
    this.isPlaying = true;
    this.onStateChange?.(true);

    if (this.bgAudio) {
      // Must call play() synchronously inside a click/keydown gesture for iOS/Android
      this.bgAudio.volume = fadeDelayMs > 0 ? 0.02 : 0.24;
      const playPromise = this.bgAudio.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {
          this.isPlaying = false;
          this.onStateChange?.(false);
        });
      }
      if (fadeDelayMs > 0) {
        setTimeout(() => {
          if (this.bgAudio && this.isPlaying) {
            this.bgAudio.volume = 0.24;
          }
        }, fadeDelayMs);
      }
    }
  }

  public stop() {
    this.isPlaying = false;
    this.bgAudio?.pause();
    this.onStateChange?.(false);
  }

  public toggle(): boolean {
    if (this.isPlaying) {
      this.stop();
    } else {
      this.start();
    }
    return this.isPlaying;
  }

  public playCollisionThud() {
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);

    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  private playBass(freq: number, time: number, dur: number) {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, time);
    filter.frequency.exponentialRampToValueAtTime(200, time + dur);

    gain.gain.setValueAtTime(0.24, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private playPad(freq: number, time: number, dur: number) {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.value = 950;

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.045, time + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  private playLead(freq: number, time: number, dur: number) {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    gain.gain.setValueAtTime(0.11, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.01);
  }

  private playKick(time: number) {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, time);
    osc.frequency.exponentialRampToValueAtTime(38, time + 0.11);

    gain.gain.setValueAtTime(0.42, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.13);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.14);
  }

  private playSnare(time: number) {
    if (!this.ctx || !this.masterGain) return;
    const bufferSize = this.ctx.sampleRate * 0.12;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.2, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.12);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(time);
  }
}
