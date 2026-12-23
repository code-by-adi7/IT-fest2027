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
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private isPlaying = false;
  private useYouTube = true;
  private ytPlayer: {
    playVideo: () => void;
    pauseVideo: () => void;
    setVolume: (v: number) => void;
    seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  } | null = null;
  private ytReady = false;
  private step = 0;
  private timerId: number | null = null;
  private onStateChange?: (playing: boolean) => void;

  // Driving GTA 6-style A - E - F#m - D progression (Hz)
  private readonly bassProg = [110.0, 82.41, 92.5, 73.42];
  private readonly padChords = [
    [220.0, 277.18, 329.63], // A major
    [164.81, 207.65, 246.94], // E major
    [185.0, 220.0, 277.18], // F#m
    [146.83, 185.0, 220.0], // D major
  ];
  private readonly leadHook = [
    440, 0, 554.37, 659.25, 554.37, 0, 440, 329.63,
    493.88, 0, 440, 329.63, 293.66, 0, 329.63, 440,
  ];

  constructor(onStateChange?: (playing: boolean) => void) {
    this.onStateChange = onStateChange;
    this.initYouTubePlayer();
  }

  private initYouTubePlayer() {
    if (typeof window === 'undefined') return;
    const container = document.createElement('div');
    container.id = 'yt-bg-music';
    // Keep 2x2 inside viewport so Chrome never throttles audio playback
    container.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0.01;pointer-events:none;right:0;bottom:0;z-index:0;';
    document.body.appendChild(container);

    const w = window as unknown as {
      YT?: { Player: new (id: string, opts: Record<string, unknown>) => unknown };
      onYouTubeIframeAPIReady?: () => void;
    };

    const createPlayer = () => {
      if (!w.YT?.Player) return;
      this.ytPlayer = new w.YT.Player('yt-bg-music', {
        videoId: '1CC4ucdhM5c',
        playerVars: {
          autoplay: 0,
          controls: 0,
          start: 52,
          loop: 1,
          playlist: '1CC4ucdhM5c',
          playsinline: 1,
        },
        events: {
          onReady: () => {
            this.ytReady = true;
            // Keep background music subtle (16/100) so car engine sound stays louder
            this.ytPlayer?.setVolume(16);
            if (this.isPlaying && this.useYouTube) {
              this.ytPlayer?.seekTo(52, true);
              this.ytPlayer?.playVideo();
            }
          },
          onError: () => {
            this.useYouTube = false;
            if (this.isPlaying) this.startSynthLoop();
          },
        },
      }) as typeof this.ytPlayer;
    };

    if (w.YT?.Player) {
      createPlayer();
    } else {
      w.onYouTubeIframeAPIReady = createPlayer;
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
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

  private initEngine() {
    if (!this.ctx || !this.masterGain || this.engineOsc1) return;

    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineGain = this.ctx.createGain();

    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'triangle';
    this.engineOsc1.frequency.value = 52;
    this.engineOsc2.frequency.value = 26;

    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 160;
    this.engineFilter.Q.value = 2.5;

    this.engineGain.gain.value = 0.035;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
  }

  public playEngineStart() {
    this.ensureContext();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    // Dedicated loud gain directly to destination so cold-start roar punches through on laptop/phone speakers
    const roarBus = this.ctx.createGain();
    roarBus.gain.value = 0.85;
    roarBus.connect(this.ctx.destination);

    // 1. Starter motor cranking (0.0s - 0.36s)
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.11;
      const crank = this.ctx.createOscillator();
      const cFilter = this.ctx.createBiquadFilter();
      const cGain = this.ctx.createGain();
      crank.type = 'sawtooth';
      crank.frequency.setValueAtTime(125, t);
      crank.frequency.linearRampToValueAtTime(175, t + 0.08);
      cFilter.type = 'bandpass';
      cFilter.frequency.value = 420;
      cGain.gain.setValueAtTime(0.35, t);
      cGain.gain.exponentialRampToValueAtTime(0.01, t + 0.095);
      crank.connect(cFilter);
      cFilter.connect(cGain);
      cGain.connect(roarBus);
      crank.start(t);
      crank.stop(t + 0.1);
    }

    // 2. V8 Cold-Start Bark & Rev (0.34s - 1.75s)
    const catchTime = now + 0.34;
    const o1 = this.ctx.createOscillator();
    const o2 = this.ctx.createOscillator();
    const o3 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const revGain = this.ctx.createGain();

    o1.type = 'sawtooth';
    o2.type = 'square';
    o3.type = 'sawtooth';

    // Fundamental + octave + fifth for aggressive sports exhaust harmonics
    o1.frequency.setValueAtTime(68, catchTime);
    o1.frequency.exponentialRampToValueAtTime(245, catchTime + 0.24);
    o1.frequency.exponentialRampToValueAtTime(72, catchTime + 1.25);

    o2.frequency.setValueAtTime(136, catchTime);
    o2.frequency.exponentialRampToValueAtTime(490, catchTime + 0.24);
    o2.frequency.exponentialRampToValueAtTime(144, catchTime + 1.25);

    o3.frequency.setValueAtTime(102, catchTime);
    o3.frequency.exponentialRampToValueAtTime(367, catchTime + 0.24);
    o3.frequency.exponentialRampToValueAtTime(108, catchTime + 1.25);

    filter.type = 'lowpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(450, catchTime);
    filter.frequency.exponentialRampToValueAtTime(2200, catchTime + 0.22);
    filter.frequency.exponentialRampToValueAtTime(340, catchTime + 1.25);

    revGain.gain.setValueAtTime(0.01, catchTime);
    revGain.gain.linearRampToValueAtTime(0.65, catchTime + 0.14);
    revGain.gain.exponentialRampToValueAtTime(0.001, catchTime + 1.38);

    o1.connect(filter);
    o2.connect(filter);
    o3.connect(filter);
    filter.connect(revGain);
    revGain.connect(roarBus);

    o1.start(catchTime);
    o2.start(catchTime);
    o3.start(catchTime);
    o1.stop(catchTime + 1.4);
    o2.stop(catchTime + 1.4);
    o3.stop(catchTime + 1.4);
  }

  public updateEngine(mph: number, isDecelerating: boolean) {
    if (!this.ctx || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter || !this.engineGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const ratio = Math.min(1, Math.max(0, mph / 150));

    const targetFreq = 50 + ratio * 135;
    const targetFilter = isDecelerating ? 180 + ratio * 380 : 210 + ratio * 680;
    // Keep engine clearly louder than the background music
    const targetVol = mph < 2 ? 0.1 : isDecelerating ? 0.16 : 0.24 + ratio * 0.14;

    this.engineOsc1.frequency.setTargetAtTime(targetFreq, now, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(targetFreq * 0.5, now, 0.08);
    this.engineFilter.frequency.setTargetAtTime(targetFilter, now, 0.08);
    this.engineGain.gain.setTargetAtTime(targetVol, now, 0.09);
  }

  public start() {
    if (this.isPlaying) return;
    this.ensureContext();
    this.isPlaying = true;
    this.onStateChange?.(true);

    if (this.useYouTube && this.ytPlayer && this.ytReady) {
      this.ytPlayer.playVideo();
      return;
    }
    if (!this.useYouTube) {
      this.startSynthLoop();
    }
  }

  private startSynthLoop() {
    if (this.timerId !== null) return;
    const stepMs = 128; // ~117 BPM driving highway pulse
    this.timerId = window.setInterval(() => {
      if (!this.ctx || !this.masterGain || !this.isPlaying) return;
      const now = this.ctx.currentTime;
      const chordIdx = Math.floor(this.step / 16) % this.bassProg.length;

      if (this.step % 2 === 0) {
        this.playBass(this.bassProg[chordIdx], now, 0.2);
      }
      if (this.step % 16 === 0) {
        this.padChords[chordIdx].forEach((freq) => this.playPad(freq, now, 1.9));
      }
      const leadFreq = this.leadHook[this.step % this.leadHook.length];
      if (leadFreq > 0 && this.step % 2 === 0) {
        this.playLead(leadFreq, now, 0.22);
      }
      if (this.step % 4 === 0) {
        this.playKick(now);
      }
      if (this.step % 8 === 4) {
        this.playSnare(now);
      }
      this.step = (this.step + 1) % 64;
    }, stepMs);
  }

  public stop() {
    this.isPlaying = false;
    this.ytPlayer?.pauseVideo();
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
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
