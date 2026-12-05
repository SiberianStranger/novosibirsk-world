import { MetroAudio } from './metro-audio';
import { TramAudio } from './tram-audio';
import type { TramFrame } from './tram';
import type { PassengerPresentation } from './passenger';

type Ground = 'paving' | 'grass' | 'asphalt';

type VehicleSound = {
  speed: number;
  rpm: number;
  gear: number;
  engineLoad: number;
  brake: number;
  tireSlip: number;
  surface: 'asphalt' | 'paving' | 'loose';
};
export type StreetAudioStatus = 'off' | 'waiting' | 'playing' | 'unavailable';

const STEP_SOUND = {
  paving: { duration: 0.15, body: 108, texture: 1350, bodyMix: 0.65, grit: 0.36, decay: 63, scuff: 0.42 },
  grass: { duration: 0.23, body: 57, texture: 3800, bodyMix: 0.24, grit: 0.76, decay: 29, scuff: 0.94 },
  asphalt: { duration: 0.19, body: 81, texture: 2450, bodyMix: 0.40, grit: 0.66, decay: 46, scuff: 0.73 },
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
    const grit = texture * (Math.exp(-time * sound.decay) + toe * sound.scuff) * sound.grit;
    const taper = Math.min(1, time / 0.003, (sound.duration - time) / 0.025);
    samples[i] = (heel + grit) * Math.max(0, taper);
  }
  return result;
}

type EngineVoice = {
  motor: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
};

export class StreetAudio {
  private context?: AudioContext;
  private master?: GainNode;
  private traffic?: GainNode;
  private rustleLevel?: GainNode;
  private metro?: MetroAudio;
  private tram?: TramAudio;
  private bed?: AudioBufferSourceNode;
  private tireFilter?: BiquadFilterNode;
  private tireGain?: GainNode;
  private engineWave?: PeriodicWave;
  private engine?: EngineVoice;
  private gear?: number;
  private brake = 0;
  private impactUntil = 0;
  private steps?: Record<Ground, AudioBuffer>;
  private enabled = true;
  private volume = 1;
  private unavailable = false;
  private paused = false;
  private disposed = false;
  private elapsed = 0;
  private birdIn = 14;
  private stepDistance = 0;
  private walking = false;
  private foot = 1;
  private readonly onStateChange: () => void;

  constructor(onStateChange: () => void = () => {}) {
    this.onStateChange = onStateChange;
  }

  get status(): StreetAudioStatus {
    if (!this.enabled || !this.volume) return 'off';
    if (this.unavailable) return 'unavailable';
    return this.context?.state === 'running' && !this.paused ? 'playing' : 'waiting';
  }

  // Call directly from a user gesture so autoplay policies can unlock audio.
  activate(): void {
    if (this.disposed || !this.enabled || !this.volume || typeof window === 'undefined') return;
    if (!this.context) {
      const Audio = window.AudioContext;
      let context: AudioContext | undefined;
      try {
        if (!Audio) throw new Error('Web Audio unavailable');
        context = new Audio();
        this.prepare(context);
      } catch {
        this.unavailable = true;
        if (context) void context.close().catch(() => {});
        this.onStateChange();
        return;
      }
      this.context = context;
      this.unavailable = false;
      context.addEventListener('statechange', this.onStateChange);
      this.applyPlaybackState();
    }
    if (this.context.state !== 'running') {
      void this.context.resume().then(this.onStateChange, this.onStateChange);
    }
    this.onStateChange();
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.applyPlaybackState();
    this.onStateChange();
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    const level = Math.max(0, Math.min(1, volume));
    if (level === this.volume) return;
    this.volume = level;
    this.applyPlaybackState();
    this.onStateChange();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.applyPlaybackState();
    this.onStateChange();
  }

  update(
    dt: number, speed: number, ground: Ground, interior = false, nearbyCars = 0,
    vehicle?: VehicleSound, impact = 0, ride?: PassengerPresentation, tram?: TramFrame, tramDistance = 0,
  ): void {
    const context = this.context;
    if (!context || context.state !== 'running' || this.paused || !this.enabled || !this.volume) return;
    if (!Number.isFinite(dt) || dt <= 0) return;
    const delta = Math.min(dt, 0.1);
    this.elapsed += delta;
    const underground = ride?.scene === 'station' || ride?.scene === 'metro';
    this.metro?.update(delta, ride);
    this.tram?.update(underground ? undefined : tram, tramDistance);
    if (!interior) this.birdIn -= delta;
    if (!interior && this.birdIn <= 0) {
      this.playBird(context);
      this.birdIn = 14 + Math.random() * 23;
    }
    if (this.traffic && Math.floor(this.elapsed * 8) !== Math.floor((this.elapsed - delta) * 8)) {
      const volume = underground ? 0 : interior ? 0.006 : 0.018 + 0.048 * Math.min(1, nearbyCars);
      this.rustleLevel?.gain.setTargetAtTime(underground ? 0 : 0.009, context.currentTime, 0.3);
      this.traffic.gain.setTargetAtTime(volume, context.currentTime, 0.6);
    }

    if (vehicle) this.updateVehicle(context, vehicle, impact);
    else if (this.engine) this.stopVehicle(context);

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
    if (this.context) this.stopVehicle(this.context);
    this.metro?.dispose();
    this.tram?.dispose();
    this.bed?.stop();
    this.master?.disconnect();
    if (this.context) {
      this.context.removeEventListener('statechange', this.onStateChange);
      void this.context.close().catch(() => {});
    }
    this.context = undefined;
    this.master = undefined;
    this.bed = undefined;
    this.traffic = undefined;
    this.rustleLevel = undefined;
    this.metro = undefined;
    this.tram = undefined;
    this.tireFilter = undefined;
    this.tireGain = undefined;
    this.engineWave = undefined;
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
    const air = context.createBuffer(1, context.sampleRate, context.sampleRate);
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
    this.rustleLevel = rustleLevel;
    bed.connect(rustle).connect(rustleLevel).connect(master);

    const roadway = context.createBiquadFilter();
    roadway.type = 'bandpass';
    roadway.frequency.value = 235;
    roadway.Q.value = 0.48;
    this.traffic = context.createGain();
    this.traffic.gain.value = 0.018;
    bed.connect(roadway).connect(this.traffic).connect(master);

    const tires = context.createBiquadFilter();
    tires.type = 'bandpass';
    tires.frequency.value = 220;
    tires.Q.value = 0.65;
    this.tireFilter = tires;
    this.tireGain = context.createGain();
    this.tireGain.gain.value = 0;
    bed.connect(tires).connect(this.tireGain).connect(master);
    this.metro = new MetroAudio(context, bed, master);
    this.tram = new TramAudio(context, master);
    bed.start();
  }

  private applyPlaybackState(): void {
    if (!this.context || !this.master) return;
    const audible = this.enabled && !this.paused && this.volume > 0;
    const time = this.context.currentTime;
    this.master.gain.cancelScheduledValues(time);
    this.master.gain.setTargetAtTime(audible ? 0.9 * this.volume : 0, time, 0.025);
    if (!audible) {
      this.stopVehicle(this.context);
      this.metro?.reset();
      this.tram?.reset();
      this.walking = false;
      this.stepDistance = 0;
    }
  }

  private updateVehicle(context: AudioContext, vehicle: VehicleSound, impact: number): void {
    const time = context.currentTime;
    const { rpm, gear, engineLoad, brake, tireSlip, surface } = vehicle;
    const speed = Math.abs(vehicle.speed);
    const motor = this.engine ?? this.startEngine(context);
    if (motor) {
      // A four-cylinder, four-stroke engine fires twice per crankshaft revolution.
      motor.motor.frequency.setTargetAtTime(Math.max(650, rpm) / 30, time, 0.065);
      motor.filter.frequency.setTargetAtTime(260 + rpm * 0.085 + engineLoad * 670, time, 0.09);
      motor.gain.gain.setTargetAtTime(0.095 + engineLoad * 0.12 + rpm * 0.000008, time, 0.06);
    }
    const skid = Math.min(1, tireSlip * Math.min(1, speed / 3 + engineLoad * 0.45));
    const braking = brake * Math.min(1, speed / 8);
    const gravel = surface === 'loose';
    this.tireGain?.gain.setTargetAtTime(
      Math.min(0.21, speed * (gravel ? 0.0034 : 0.0016) + skid * 0.15 + braking * 0.036), time, 0.076,
    );
    this.tireFilter?.frequency.setTargetAtTime(
      (gravel ? 450 : surface === 'paving' ? 320 : 235) + 87 * speed / (speed + 4) + 880 * skid, time, 0.11,
    );
    this.tireFilter?.Q.setTargetAtTime(0.65 + skid * (gravel ? 1.3 : 4.2), time, 0.11);
    if (this.gear !== undefined && gear !== this.gear) this.playTransient(context, 680, 0.045, 0.075);
    if (brake > 0.5 && this.brake <= 0.5 && speed > 4) this.playTransient(context, 1180, 0.095, 0.085);
    if (impact > 1.35 && time >= this.impactUntil) {
      this.playTransient(context, 280, 0.21, Math.min(0.55, impact * 0.049));
      this.impactUntil = time + 0.16;
    }
    this.gear = gear;
    this.brake = brake;
  }

  private startEngine(context: AudioContext): EngineVoice | undefined {
    if (!this.master) return;
    this.engineWave ??= context.createPeriodicWave(
      new Float32Array(9), new Float32Array([0, 0.9, 0.58, 0.35, 0.33, 0.22, 0.13, 0.14, 0.08]),
    );
    const motor = context.createOscillator();
    motor.setPeriodicWave(this.engineWave);
    motor.frequency.value = 29;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 300;
    const gain = context.createGain();
    gain.gain.value = 0;
    motor.connect(filter).connect(gain).connect(this.master);
    motor.start();
    this.engine = { motor, filter, gain };
    return this.engine;
  }

  private stopVehicle(context: AudioContext): void {
    const time = context.currentTime;
    const engine = this.engine;
    if (engine) {
      engine.gain.gain.setTargetAtTime(0, time, 0.02);
      engine.motor.stop(time + 0.12);
      engine.motor.onended = () => {
        engine.motor.disconnect();
        engine.filter.disconnect();
        engine.gain.disconnect();
      };
      this.engine = undefined;
    }
    this.tireGain?.gain.setTargetAtTime(0, time, 0.02);
    this.gear = undefined;
    this.brake = 0;
    this.impactUntil = 0;
  }

  private playTransient(context: AudioContext, frequency: number, duration: number, level: number): void {
    const buffer = this.bed?.buffer;
    if (!this.master || !buffer) return;
    const time = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(time, Math.random() * (buffer.duration - duration), duration);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }

  private playStep(context: AudioContext, ground: Ground, speed: number): void {
    if (!this.steps || !this.master) return;
    const source = context.createBufferSource();
    const gain = context.createGain();
    const stereo = context.createStereoPanner();
    source.buffer = this.steps[ground];
    source.playbackRate.value = 0.9 + Math.random() * 0.22;
    gain.gain.value = 0.34 + Math.min(speed, 4) * 0.045;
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
