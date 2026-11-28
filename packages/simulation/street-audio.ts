type Ground = 'paving' | 'grass' | 'asphalt';

const STEP_SOUND = {
  paving: { duration: 0.16, body: 94, texture: 1450, bodyMix: 0.55, grit: 0.42 },
  grass: { duration: 0.22, body: 68, texture: 3400, bodyMix: 0.3, grit: 0.65 },
  asphalt: { duration: 0.19, body: 78, texture: 2100, bodyMix: 0.42, grit: 0.58 },
} satisfies Record<Ground, Record<string, number>>;

function noise(): number {
  return Math.random() * 2 - 1;
}

function stepBuffer(context: AudioContext, ground: Ground): AudioBuffer {
  const sound = STEP_SOUND[ground];
  const rate = context.sampleRate;
  const result = context.createBuffer(1, Math.ceil(rate * sound.duration), rate);
  const samples = result.getChannelData(0);
  const textureResponse = 1 - Math.exp(-2 * Math.PI * sound.texture / rate);
  let texture = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const time = i / rate;
    texture += (noise() - texture) * textureResponse;
    const heel = Math.sin(2 * Math.PI * sound.body * time) * Math.exp(-time * 44) * sound.bodyMix;
    const toeTime = Math.max(0, time - 0.044);
    const toe = Math.min(1, toeTime / 0.015) * Math.exp(-toeTime * 34);
    const grit = texture * (Math.exp(-time * 59) + toe * 0.7) * sound.grit;
    const taper = Math.min(1, time / 0.003, (sound.duration - time) / 0.025);
    samples[i] = (heel + grit) * Math.max(0, taper);
  }
  return result;
}

export class StreetAudio {
  private context?: AudioContext;
  private master?: GainNode;
  private traffic?: GainNode;
  private bed?: AudioBufferSourceNode;
  private steps?: Record<Ground, AudioBuffer>;
  private enabled = true;
  private paused = false;
  private disposed = false;
  private elapsed = 0;
  private birdIn = 14;
  private stepDistance = 0;
  private walking = false;
  private foot = 1;

  // Call directly from a user gesture so autoplay policies can unlock audio.
  activate(): void {
    if (this.disposed || typeof window === 'undefined') return;
    if (!this.context) {
      const Audio = window.AudioContext;
      if (!Audio) return;
      let context: AudioContext;
      try {
        context = new Audio();
      } catch {
        return;
      }
      this.context = context;
      this.prepare(context);
    }
    if (this.context.state !== 'running') {
      void this.context.resume().catch(() => {
        // A later gesture can retry a browser-blocked resume.
      });
    }
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.applyPlaybackState();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.applyPlaybackState();
  }

  update(dt: number, speed: number, ground: Ground, interior = false, nearbyCars = 0): void {
    const context = this.context;
    if (!context || context.state !== 'running' || this.paused || !this.enabled) return;
    if (!Number.isFinite(dt) || dt <= 0) return;
    const delta = Math.min(dt, 0.1);
    this.elapsed += delta;
    if (!interior) this.birdIn -= delta;
    if (!interior && this.birdIn <= 0) {
      this.playBird(context);
      this.birdIn = 14 + Math.random() * 23;
    }
    if (this.traffic && Math.floor(this.elapsed * 8) !== Math.floor((this.elapsed - delta) * 8)) {
      const volume = interior ? 0.006 : 0.018 + 0.048 * Math.min(1, nearbyCars);
      this.traffic.gain.setTargetAtTime(volume, context.currentTime, 0.6);
    }

    if (!Number.isFinite(speed) || speed < 0.18) {
      this.stepDistance = 0;
      this.walking = false;
      return;
    }
    const stride = speed > 2.5 ? 0.98 : 0.75;
    this.stepDistance += Math.min(speed, 6) * delta;
    if (!this.walking || this.stepDistance >= stride) {
      this.stepDistance %= stride;
      this.walking = true;
      this.playStep(context, ground, speed);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.bed?.stop();
    this.master?.disconnect();
    if (this.context) void this.context.close().catch(() => {});
    this.context = undefined;
    this.master = undefined;
    this.bed = undefined;
    this.traffic = undefined;
    this.steps = undefined;
  }

  private prepare(context: AudioContext): void {
    const master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);
    this.master = master;
    this.steps = {
      paving: stepBuffer(context, 'paving'),
      grass: stepBuffer(context, 'grass'),
      asphalt: stepBuffer(context, 'asphalt'),
    };

    const bed = context.createBufferSource();
    const air = context.createBuffer(1, 4 * context.sampleRate, context.sampleRate);
    const samples = air.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) samples[i] = noise();
    bed.buffer = air;
    bed.loop = true;
    this.bed = bed;

    const rustle = context.createBiquadFilter();
    rustle.type = 'bandpass';
    rustle.frequency.value = 960;
    rustle.Q.value = 0.62;
    const rustleLevel = context.createGain();
    rustleLevel.gain.value = 0.009;
    bed.connect(rustle).connect(rustleLevel).connect(master);

    const roadway = context.createBiquadFilter();
    roadway.type = 'bandpass';
    roadway.frequency.value = 235;
    roadway.Q.value = 0.48;
    this.traffic = context.createGain();
    this.traffic.gain.value = 0.018;
    bed.connect(roadway).connect(this.traffic).connect(master);
    bed.start();
    this.applyPlaybackState();
  }

  private applyPlaybackState(): void {
    if (!this.context || !this.master) return;
    const audible = this.enabled && !this.paused;
    const time = this.context.currentTime;
    this.master.gain.setTargetAtTime(audible ? 0.62 : 0, time, 0.035);
    if (!audible) {
      this.walking = false;
      this.stepDistance = 0;
    }
  }

  private playStep(context: AudioContext, ground: Ground, speed: number): void {
    if (!this.steps || !this.master) return;
    const source = context.createBufferSource();
    const gain = context.createGain();
    const stereo = context.createStereoPanner();
    source.buffer = this.steps[ground];
    source.playbackRate.value = 0.9 + Math.random() * 0.22;
    gain.gain.value = 0.26 + Math.min(speed, 4) * 0.035;
    stereo.pan.value = this.foot * 0.16;
    this.foot *= -1;
    source.connect(gain).connect(stereo).connect(this.master);
    source.start();
    source.onended = () => stereo.disconnect();
  }

  private playBird(context: AudioContext): void {
    if (!this.master) return;
    const stereo = context.createStereoPanner();
    stereo.pan.value = noise() * 0.7;
    stereo.connect(this.master);
    const pitch = 1680 + Math.random() * 470;
    const notes = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < notes; i += 1) {
      const start = context.currentTime + i * 0.12;
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.frequency.setValueAtTime(pitch + i * 120, start);
      oscillator.frequency.exponentialRampToValueAtTime(pitch * 1.43, start + 0.025);
      oscillator.frequency.exponentialRampToValueAtTime(pitch * 0.96, start + 0.085);
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(0.012, start + 0.012);
      envelope.gain.linearRampToValueAtTime(0, start + 0.09);
      oscillator.connect(envelope).connect(stereo);
      oscillator.start(start);
      oscillator.stop(start + 0.09);
      if (i === notes - 1) oscillator.onended = () => stereo.disconnect();
    }
  }
}
