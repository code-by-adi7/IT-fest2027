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
  private engineLfo: OscillatorNode | null = null;
  private engineLfoGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineFormant: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private engineMuted = false;
  private smoothMph = 0;
  private driveTime = 0;
  private lastEngineUpdate = 0;
  private engineOutBus: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private nextPopTime = 0;
  private nextWhooshTime = 0;
  private lastGear = 0;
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
      curve[i] = Math.tanh(x * 3.8);
    }
    return curve;
  }

  private initEngine() {
    if (!this.ctx || !this.masterGain || this.engineOsc1) return;

    // Dedicated loud output bus directly to destination so supercar growl punches through
    this.engineOutBus = this.ctx.createGain();
    this.engineOutBus.gain.value = 0.72;
    const bassBoost = this.ctx.createBiquadFilter();
    bassBoost.type = 'lowshelf';
    bassBoost.frequency.value = 140;
    bassBoost.gain.value = 7.5;
    this.engineOutBus.connect(bassBoost);
    bassBoost.connect(this.ctx.destination);

    // Heavy supercar growl: sub-octave + detuned dual-exhaust fundamental + fifth
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc3 = this.ctx.createOscillator();
    this.engineOsc4 = this.ctx.createOscillator();

    const shaper = this.ctx.createWaveShaper();
    shaper.curve = this.makeExhaustCurve();

    this.engineFormant = this.ctx.createBiquadFilter();
    this.engineFormant.type = 'peaking';
    this.engineFormant.frequency.value = 260;
    this.engineFormant.Q.value = 2.0;
    this.engineFormant.gain.value = 6.0;

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 240;
    this.engineFilter.Q.value = 3.2;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.14;

    // Cylinder-pulse LFO for throaty mechanical growl/burble
    this.engineLfo = this.ctx.createOscillator();
    this.engineLfo.type = 'sawtooth';
    this.engineLfo.frequency.value = 18;
    this.engineLfoGain = this.ctx.createGain();
    this.engineLfoGain.gain.value = 95;
    this.engineLfo.connect(this.engineLfoGain);
    this.engineLfoGain.connect(this.engineFilter.frequency);

    this.engineOsc1.type = 'sawtooth'; // Sub-growl
    this.engineOsc2.type = 'sawtooth'; // Core growl
    this.engineOsc3.type = 'sawtooth'; // Detuned twin-pipe growl
    this.engineOsc4.type = 'triangle'; // Harmonic fifth punch

    this.engineOsc1.frequency.value = 36;
    this.engineOsc2.frequency.value = 72;
    this.engineOsc3.frequency.value = 73.4;
    this.engineOsc4.frequency.value = 108;

    this.engineOsc1.connect(shaper);
    this.engineOsc2.connect(shaper);
    this.engineOsc3.connect(shaper);
    this.engineOsc4.connect(shaper);
    shaper.connect(this.engineFormant);
    this.engineFormant.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.engineOutBus);

    this.engineOsc1.start();
    this.engineOsc2.start();
    this.engineOsc3.start();
    this.engineOsc4.start();
    this.engineLfo.start();

    // Speed-reactive wind & tire road-roar noise loop
    const windLen = this.ctx.sampleRate * 2;
    const windBuf = this.ctx.createBuffer(1, windLen, this.ctx.sampleRate);
    const windData = windBuf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < windLen; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.06 * white) / 1.06;
      windData[i] = lastOut * 2.2;
    }
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = windBuf;
    windSrc.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 320;
    this.windFilter.Q.value = 0.7;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.engineOutBus);
    windSrc.start();
  }

  public playPassWhoosh() {
    if (!this.ctx || !this.engineOutBus) return;
    const now = this.ctx.currentTime;
    if (now < this.nextWhooshTime) return;
    this.nextWhooshTime = now + 0.65;

    const len = Math.floor(this.ctx.sampleRate * 0.26);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(920, now);
    bp.frequency.exponentialRampToValueAtTime(210, now + 0.24);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.09);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.engineOutBus);
    src.start(now);
  }

  private playExhaustPop(whenOffset = 0, intensity = 1) {
    if (!this.ctx || !this.engineOutBus) return;
    const t = this.ctx.currentTime + whenOffset;

    // Sharp sub-thump crack
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(165 + Math.random() * 55, t);
    thump.frequency.exponentialRampToValueAtTime(36, t + 0.065);
    thumpGain.gain.setValueAtTime(0.55 * intensity, t);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    thump.connect(thumpGain);
    thumpGain.connect(this.engineOutBus);
    thump.start(t);
    thump.stop(t + 0.08);

    // Snappy exhaust crackle noise burst
    const len = Math.floor(this.ctx.sampleRate * 0.075);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 520 + Math.random() * 480;
    bp.Q.value = 1.4;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.62 * intensity, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.engineOutBus);
    noise.start(t);
  }

  public playEngineStart() {
    this.ensureContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    const roarBus = this.ctx.createGain();
    roarBus.gain.value = 1.0;
    const startBass = this.ctx.createBiquadFilter();
    startBass.type = 'lowshelf';
    startBass.frequency.value = 150;
    startBass.gain.value = 8;
    roarBus.connect(startBass);
    startBass.connect(this.ctx.destination);

    // 1. Heavy starter motor cranking (0.0s - 0.30s)
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.1;
      const crank = this.ctx.createOscillator();
      const cFilter = this.ctx.createBiquadFilter();
      const cGain = this.ctx.createGain();
      crank.type = 'sawtooth';
      crank.frequency.setValueAtTime(105, t);
      crank.frequency.linearRampToValueAtTime(145, t + 0.08);
      cFilter.type = 'lowpass';
      cFilter.frequency.value = 360;
      cGain.gain.setValueAtTime(0.42, t);
      cGain.gain.exponentialRampToValueAtTime(0.01, t + 0.09);
      crank.connect(cFilter);
      cFilter.connect(cGain);
      cGain.connect(roarBus);
      crank.start(t);
      crank.stop(t + 0.095);
    }

    // 2. Heavy supercar cold-start growl & bark (0.28s - 1.85s)
    const catchTime = now + 0.28;
    const o1 = this.ctx.createOscillator();
    const o2 = this.ctx.createOscillator();
    const o3 = this.ctx.createOscillator();
    const o4 = this.ctx.createOscillator();
    const shaper = this.ctx.createWaveShaper();
    shaper.curve = this.makeExhaustCurve();
    const filter = this.ctx.createBiquadFilter();
    const revGain = this.ctx.createGain();

    o1.type = 'sawtooth'; // Deep sub-bass growl
    o2.type = 'sawtooth';
    o3.type = 'sawtooth';
    o4.type = 'triangle';

    o1.frequency.setValueAtTime(44, catchTime);
    o1.frequency.exponentialRampToValueAtTime(112, catchTime + 0.2);
    o1.frequency.exponentialRampToValueAtTime(42, catchTime + 1.35);

    o2.frequency.setValueAtTime(88, catchTime);
    o2.frequency.exponentialRampToValueAtTime(224, catchTime + 0.2);
    o2.frequency.exponentialRampToValueAtTime(84, catchTime + 1.35);

    o3.frequency.setValueAtTime(89.5, catchTime);
    o3.frequency.exponentialRampToValueAtTime(228, catchTime + 0.2);
    o3.frequency.exponentialRampToValueAtTime(85.5, catchTime + 1.35);

    o4.frequency.setValueAtTime(132, catchTime);
    o4.frequency.exponentialRampToValueAtTime(336, catchTime + 0.2);
    o4.frequency.exponentialRampToValueAtTime(126, catchTime + 1.35);

    filter.type = 'lowpass';
    filter.Q.value = 3.4;
    filter.frequency.setValueAtTime(340, catchTime);
    filter.frequency.exponentialRampToValueAtTime(1850, catchTime + 0.18);
    filter.frequency.exponentialRampToValueAtTime(280, catchTime + 1.35);

    revGain.gain.setValueAtTime(0.01, catchTime);
    revGain.gain.linearRampToValueAtTime(0.78, catchTime + 0.11);
    revGain.gain.exponentialRampToValueAtTime(0.001, catchTime + 1.48);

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
    o1.stop(catchTime + 1.5);
    o2.stop(catchTime + 1.5);
    o3.stop(catchTime + 1.5);
    o4.stop(catchTime + 1.5);

    // Cold-start overrun exhaust pops
    this.playExhaustPop(0.72, 0.95);
    this.playExhaustPop(0.91, 0.75);
    this.playExhaustPop(1.12, 0.65);
  }

  public setEngineMuted(muted: boolean) {
    this.engineMuted = muted;
    if (muted && this.ctx && this.engineGain) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  public updateEngine(mph: number, isDecelerating: boolean) {
    if (this.engineMuted) {
      if (this.ctx && this.engineGain) {
        this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      }
      return;
    }
    if (
      !this.ctx ||
      !this.engineOsc1 ||
      !this.engineOsc2 ||
      !this.engineOsc3 ||
      !this.engineOsc4 ||
      !this.engineLfo ||
      !this.engineLfoGain ||
      !this.engineFilter ||
      !this.engineFormant ||
      !this.engineGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const dt = this.lastEngineUpdate > 0 ? Math.min(0.1, Math.max(0.001, now - this.lastEngineUpdate)) : 0.016;
    this.lastEngineUpdate = now;

    // Fast-responding throttle smoothing so RPM reacts immediately to scroll speed
    const blend = mph < this.smoothMph ? 0.38 : 0.45;
    this.smoothMph += (mph - this.smoothMph) * blend;
    const effMph = mph < 2 ? mph : this.smoothMph;

    // Sustained continuous scrolling builds load & shifts progressively up through the 6-speed gearbox
    if (effMph >= 6 && !isDecelerating) {
      this.driveTime = Math.min(6.0, this.driveTime + dt);
    } else {
      this.driveTime = Math.max(0, this.driveTime - dt * 3.5);
    }
    const virtualMph = effMph < 2 ? 0 : Math.min(165, effMph + this.driveTime * 16);

    // 6-speed supercar gear ratios with wide per-gear RPM sweeps & clear shift drops
    let rpm = 0.1;
    let gear = 0;
    if (virtualMph >= 2) {
      const thresholds = [2, 16, 32, 52, 76, 104, 165];
      gear = thresholds.length - 2;
      for (let g = 0; g < thresholds.length - 1; g++) {
        if (virtualMph < thresholds[g + 1]) {
          gear = g;
          break;
        }
      }
      const low = thresholds[gear];
      const high = thresholds[gear + 1];
      const gearProgress = Math.min(1, Math.max(0, (virtualMph - low) / Math.max(1, high - low)));
      const floorRpm = gear === 0 ? 0.18 : 0.28;
      const ceilRpm = gear >= 4 ? 0.76 : 0.92;
      // Subtle organic combustion micro-variation so steady top-gear cruise never sounds like a static tone
      const flutter = Math.sin(now * 5.4) * 0.02 + Math.sin(now * 14.3) * 0.01;
      rpm = Math.min(0.95, Math.max(0.1, floorRpm + gearProgress * (ceilRpm - floorRpm) + flutter));
    }

    // Wide dynamic V8 pitch & filter sweep (54Hz idle -> 153Hz shift peak -> drops on upshift)
    const baseFreq = 42 + rpm * 118;
    const targetFilter = isDecelerating
      ? 160 + rpm * 620
      : 180 + rpm * 1450;
    const targetVol = effMph < 2 ? 0.14 : isDecelerating ? 0.24 : 0.28 + rpm * 0.26;

    const tc = isDecelerating || effMph < 4 ? 0.025 : 0.04;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq * 0.5, now, tc);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq, now, tc);
    this.engineOsc3.frequency.setTargetAtTime(baseFreq * 1.018, now, tc);
    this.engineOsc4.frequency.setTargetAtTime(baseFreq * 1.5, now, tc);
    this.engineLfo.frequency.setTargetAtTime(16 + rpm * 24, now, tc);
    this.engineLfoGain.gain.setTargetAtTime(75 + rpm * 150, now, tc);
    this.engineFormant.frequency.setTargetAtTime(220 + rpm * 340, now, tc);
    this.engineFilter.frequency.setTargetAtTime(targetFilter, now, tc);
    this.engineGain.gain.setTargetAtTime(targetVol, now, tc);

    if (this.windFilter && this.windGain) {
      const windNorm = Math.max(0, (mph - 22) / 128);
      this.windFilter.frequency.setTargetAtTime(260 + windNorm * 980, now, 0.08);
      this.windGain.gain.setTargetAtTime(windNorm * 0.14, now, 0.08);
    }

    // Random exhaust pops on gear shifts, deceleration overrun, or heavy throttle
    const shifted = gear !== this.lastGear && mph > 8;
    this.lastGear = gear;
    if (now >= this.nextPopTime && (shifted || (isDecelerating && mph > 10) || (mph > 35 && Math.random() < 0.06))) {
      this.playExhaustPop(0, 0.65 + Math.random() * 0.45);
      if (isDecelerating && Math.random() < 0.55) {
        this.playExhaustPop(0.09 + Math.random() * 0.08, 0.55 + Math.random() * 0.35);
      }
      this.nextPopTime = now + (isDecelerating ? 0.18 + Math.random() * 0.26 : 0.38 + Math.random() * 0.65);
    }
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
