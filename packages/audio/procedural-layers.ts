/**
 * Procedural WebAudio couplings for Novosibirsk 1:1 — Siberian Kino:
 * - Nocturnal / rainy / high-altitude bird gating
 * - Rain ambience (pink-filtered noise + interior cabin muffling)
 * - Wet-tyre road spray hiss (speed x surface wetness)
 * - Wind & gust ambience (10 m wind + altitude shear for bridges & Mi-2 flight)
 * - Mil Mi-2 helicopter 3-blade rotor thump (BVI slap) & twin GTD-350 turbine whine
 * - Regional railway (ED4M / EP2K) rolling bed, 25 m bogie rail-joint rhythm, horn & crossing bell
 *
 * Zero external binary audio assets. Continuous beds use fixed permanent nodes;
 * one-shot transients obey a strict voice cap per `docs/spec/04-art.md`.
 */

export const MAX_PROCEDURAL_TRANSIENT_VOICES = 10;

export interface BirdGateInput {
  interior?: boolean;
  underground?: boolean;
  /** Local Novosibirsk minute of day [0, 1440). Defaults to 720 (noon) when unspecified. */
  minuteOfDay?: number;
  /** Active rainfall intensity [0, 1]. */
  rainIntensity?: number;
  /** Observer height above ground level in meters. */
  altitudeAgl?: number;
  /** Optional solar altitude in degrees (when provided, silences birds below -4 deg in winter). */
  solarAltitudeDeg?: number;
}

export interface HelicopterSoundFrame {
  /** Normalized rotor speed in [0, 1] (1.0 = nominal 246 RPM -> 12.3 Hz 3-blade pass). */
  rpm: number;
  /** Collective pitch demand in [-1, 1] or [0, 1]. */
  collective?: number;
  /** Whether the GTD-350 turboshafts are running. */
  running?: boolean;
  /** True when the listener is inside the Mi-2 cockpit. */
  occupied?: boolean;
  /** Distance from listener to helicopter in meters (0 when occupied). */
  distanceM?: number;
  /** Vertical climb/descent velocity in m/s (negative descent triggers blade-vortex slap). */
  velocityY?: number;
  /** Horizontal airspeed in m/s. */
  speedMps?: number;
}

export interface RailwaySoundFrame {
  /** Train ground speed in m/s. */
  speedMps: number;
  /** Distance from listener to nearest train car in meters (0 when aboard). */
  distanceM?: number;
  /** True when listener is riding inside a rail coach. */
  aboard?: boolean;
  /** Optional monotonic track chainage / wheel distance in meters for exact 25 m rail-joint sync. */
  wheelDistanceM?: number;
  /** Longitudinal acceleration in m/s^2. */
  accelerationMps2?: number;
  /** Trigger a two-tone Soviet train horn cue (debounced internally). */
  horn?: boolean;
  /** True when a nearby level crossing is sounding its warning bell. */
  crossingActive?: boolean;
  /** Distance to active level crossing in meters. */
  crossingDistanceM?: number;
}

export interface StreetAudioAmbient {
  minuteOfDay?: number;
  solarAltitudeDeg?: number;
  rainIntensity?: number;
  wetness?: number;
  windSpeedMps?: number;
  windGustMps?: number;
  altitudeAgl?: number;
  helicopter?: HelicopterSoundFrame;
  rail?: RailwaySoundFrame;
}

export function finiteClamp(value: number | undefined, min: number, max: number, fallback = min): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function setTargetSafe(param: AudioParam | undefined, target: number, now: number, timeConstant: number): void {
  if (!param) return;
  const safeTarget = Number.isFinite(target) ? target : 0;
  const safeNow = Number.isFinite(now) ? Math.max(0, now) : 0;
  const safeTau = Number.isFinite(timeConstant) ? Math.max(0.005, timeConstant) : 0.05;
  param.setTargetAtTime(safeTarget, safeNow, safeTau);
}

/**
 * Pure predicate deciding whether outdoor songbirds may chirp.
 * Silenced indoors, underground, at night (22:00-04:30), during rain (>= 0.20), and high aloft (> 55 m AGL).
 */
export function canPlayAmbientBird(input: BirdGateInput = {}): boolean {
  if (input.interior || input.underground) return false;
  const rain = finiteClamp(input.rainIntensity, 0, 1, 0);
  if (rain >= 0.20) return false;
  const agl = finiteClamp(input.altitudeAgl, 0, 10000, 0);
  if (agl > 55) return false;
  if (typeof input.solarAltitudeDeg === 'number' && Number.isFinite(input.solarAltitudeDeg)) {
    if (input.solarAltitudeDeg < -4) return false;
  }
  const rawMinute = input.minuteOfDay ?? 720;
  const minute = Number.isFinite(rawMinute) ? ((rawMinute % 1440) + 1440) % 1440 : 720;
  // Active window: 04:30 (270) .. 22:00 (1320); silent 22:00 .. 04:30 (including 03:00 AM).
  return minute >= 270 && minute < 1320;
}

/**
 * Bounded transient voice tracker that enforces `maxVoices` both via `onended` callbacks and
 * deterministic `AudioContext.currentTime` expiry timestamps (safe even under headless mocks).
 */
export class TransientVoiceLimiter {
  private readonly expiries: number[] = [];

  constructor(readonly maxVoices = MAX_PROCEDURAL_TRANSIENT_VOICES) {}

  private prune(now: number): void {
    const safeNow = Number.isFinite(now) ? now : 0;
    for (let i = this.expiries.length - 1; i >= 0; i--) {
      if (this.expiries[i] <= safeNow) this.expiries.splice(i, 1);
    }
  }

  activeCount(now = 0): number {
    this.prune(now);
    return this.expiries.length;
  }

  acquire(now: number, durationSeconds: number): (() => void) | null {
    const safeNow = Number.isFinite(now) ? Math.max(0, now) : 0;
    const safeDur = Number.isFinite(durationSeconds) ? Math.max(0.01, durationSeconds) : 0.1;
    this.prune(safeNow);
    if (this.expiries.length >= this.maxVoices) return null;
    const expiry = safeNow + safeDur + 0.02;
    this.expiries.push(expiry);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const idx = this.expiries.indexOf(expiry);
      if (idx >= 0) this.expiries.splice(idx, 1);
    };
  }

  reset(): void {
    this.expiries.length = 0;
  }
}

/** Generates a 1-second seamless Paul-Kellet pink-noise buffer (zero external files). */
export function createPinkNoiseBuffer(context: BaseAudioContext, seed = 48271): AudioBuffer {
  const rate = context.sampleRate;
  const length = Math.max(1024, Math.floor(rate));
  const buffer = context.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  let s = seed >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 2147483648) - 1;
  };
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  const fade = Math.min(512, Math.floor(length * 0.02));
  for (let i = 0; i < length; i++) {
    const white = rand();
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
    data[i] = Math.max(-0.98, Math.min(0.98, pink));
  }
  // Cross-fade loop seam so looping produces zero click.
  for (let i = 0; i < fade; i++) {
    const a = i / fade;
    data[i] = data[i] * a + data[length - 1 - i] * (1 - a);
  }
  return buffer;
}

export class WeatherAmbienceAudio {
  private readonly rainBodyFilter: BiquadFilterNode;
  private readonly rainBodyGain: GainNode;
  private readonly rainDropsFilter: BiquadFilterNode;
  private readonly rainDropsGain: GainNode;
  private readonly wetSprayFilter: BiquadFilterNode;
  private readonly wetSprayGain: GainNode;
  private readonly windFilter: BiquadFilterNode;
  private readonly windGain: GainNode;

  private lastRainGain = 0;
  private lastWetTyreGain = 0;
  private lastWindGain = 0;

  constructor(
    private readonly context: AudioContext,
    pinkBed: AudioBufferSourceNode,
    whiteBed: AudioBufferSourceNode,
    master: AudioNode,
  ) {
    // 1. Warm rainfall body + cabin roof muffle (lowpass)
    this.rainBodyFilter = context.createBiquadFilter();
    this.rainBodyFilter.type = 'lowpass';
    this.rainBodyFilter.frequency.value = 920;
    this.rainBodyGain = context.createGain();
    this.rainBodyGain.gain.value = 0;
    pinkBed.connect(this.rainBodyFilter).connect(this.rainBodyGain).connect(master);

    // 2. High-frequency outdoor raindrop patter on asphalt & leaves
    this.rainDropsFilter = context.createBiquadFilter();
    this.rainDropsFilter.type = 'bandpass';
    this.rainDropsFilter.frequency.value = 2150;
    this.rainDropsFilter.Q.value = 0.65;
    this.rainDropsGain = context.createGain();
    this.rainDropsGain.gain.value = 0;
    whiteBed.connect(this.rainDropsFilter).connect(this.rainDropsGain).connect(master);

    // 3. Wet-tyre water-film shear hiss (vehicle speed x surface wetness)
    this.wetSprayFilter = context.createBiquadFilter();
    this.wetSprayFilter.type = 'bandpass';
    this.wetSprayFilter.frequency.value = 3100;
    this.wetSprayFilter.Q.value = 0.78;
    this.wetSprayGain = context.createGain();
    this.wetSprayGain.gain.value = 0;
    whiteBed.connect(this.wetSprayFilter).connect(this.wetSprayGain).connect(master);

    // 4. Wind & gust rushing ambience (scales with wind speed, gusts & altitude)
    this.windFilter = context.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 260;
    this.windFilter.Q.value = 0.85;
    this.windGain = context.createGain();
    this.windGain.gain.value = 0;
    pinkBed.connect(this.windFilter).connect(this.windGain).connect(master);
  }

  update(params: {
    rainIntensity: number;
    wetness: number;
    vehicleSpeedMps: number;
    nearbyTraffic: number;
    windSpeedMps: number;
    windGustMps: number;
    altitudeAgl: number;
    interior: boolean;
    underground: boolean;
  }): void {
    const now = this.context.currentTime;
    if (params.underground) {
      this.lastRainGain = 0;
      this.lastWetTyreGain = 0;
      this.lastWindGain = 0;
      setTargetSafe(this.rainBodyGain.gain, 0, now, 0.18);
      setTargetSafe(this.rainDropsGain.gain, 0, now, 0.15);
      setTargetSafe(this.wetSprayGain.gain, 0, now, 0.10);
      setTargetSafe(this.windGain.gain, 0, now, 0.18);
      return;
    }

    const rain = finiteClamp(params.rainIntensity, 0, 1, 0);
    const wetness = finiteClamp(params.wetness, 0, 1, rain);
    const speed = Math.abs(finiteClamp(params.vehicleSpeedMps, -120, 120, 0));
    const traffic = finiteClamp(params.nearbyTraffic, 0, 1, 0);
    const windBase = finiteClamp(params.windSpeedMps, 0, 50, 2.5);
    const windGust = finiteClamp(params.windGustMps, 0, 35, 0);
    const agl = finiteClamp(params.altitudeAgl, 0, 2000, 0);

    // Rain ambience: muffled lowpass on cabin roof when inside a vehicle, crisp patter outdoors.
    const bodyLevel = rain * (params.interior ? 0.068 : 0.088);
    const dropsLevel = rain * rain * (params.interior ? 0.008 : 0.056);
    setTargetSafe(this.rainBodyFilter.frequency, params.interior ? 430 + 140 * rain : 820 + 480 * rain, now, 0.22);
    setTargetSafe(this.rainBodyGain.gain, bodyLevel, now, 0.25);
    setTargetSafe(this.rainDropsFilter.frequency, 1850 + 720 * rain, now, 0.22);
    setTargetSafe(this.rainDropsGain.gain, dropsLevel, now, 0.22);
    this.lastRainGain = bodyLevel + dropsLevel;

    // Wet-tyre hiss: combines own driven vehicle spray + nearby wet traffic tyre wash.
    const speedFactor = speed <= 0.6 ? 0 : Math.min(1, (speed - 0.6) / 20);
    const ownWetHiss = wetness * speedFactor * (params.interior ? 0.082 : 0.115);
    const ambientWetTraffic = wetness > 0.12 ? wetness * traffic * (params.interior ? 0.012 : 0.038) : 0;
    const totalWetHiss = Math.min(0.16, ownWetHiss + ambientWetTraffic);
    setTargetSafe(
      this.wetSprayFilter.frequency,
      (params.interior ? 2150 : 2750) + 1250 * speedFactor,
      now,
      0.12,
    );
    setTargetSafe(this.wetSprayGain.gain, totalWetHiss, now, 0.11);
    this.lastWetTyreGain = totalWetHiss;

    // Wind & gust rushing: increases with altitude (bridges & Mi-2 flight) and gusts.
    const altitudeShear = Math.min(2.15, Math.pow(Math.max(1.5, agl) / 10, 0.24));
    const effectiveWind = (windBase + windGust * 1.25) * (agl > 4 ? altitudeShear : 1);
    const windNorm = Math.min(1, Math.max(0, (effectiveWind - 1.2) / 18));
    const windLevel = windNorm * (params.interior ? 0.034 : 0.105);
    setTargetSafe(
      this.windFilter.frequency,
      (params.interior ? 175 : 225) + 310 * windNorm + Math.min(140, agl * 0.9),
      now,
      0.28,
    );
    setTargetSafe(this.windFilter.Q, 0.72 + 0.95 * Math.min(1, windGust / 6), now, 0.28);
    setTargetSafe(this.windGain.gain, windLevel, now, 0.26);
    this.lastWindGain = windLevel;
  }

  reset(): void {
    const now = this.context.currentTime;
    this.lastRainGain = this.lastWetTyreGain = this.lastWindGain = 0;
    for (const g of [this.rainBodyGain, this.rainDropsGain, this.wetSprayGain, this.windGain]) {
      setTargetSafe(g.gain, 0, now, 0.06);
    }
  }

  stats() {
    return {
      rainGain: Number(this.lastRainGain.toFixed(4)),
      wetTyreGain: Number(this.lastWetTyreGain.toFixed(4)),
      windGain: Number(this.lastWindGain.toFixed(4)),
    };
  }
}

/**
 * Mil Mi-2 helicopter procedural synthesis:
 * - 3-blade 14.56 m main rotor thump (nominal 246 RPM -> 12.3 Hz blade-pass frequency)
 * - Blade-vortex interaction (BVI) slap boost during powered descent
 * - Twin Isotov GTD-350 free-turbine whine (580 -> 1540 Hz)
 */
export class HelicopterAudio {
  private readonly rotorOsc: OscillatorNode;
  private readonly rotorFilter: BiquadFilterNode;
  private readonly rotorGain: GainNode;
  private readonly washFilter: BiquadFilterNode;
  private readonly washModGain: GainNode;
  private readonly washLfo: OscillatorNode;
  private readonly washLfoDepth: GainNode;
  private readonly turbineOsc: OscillatorNode;
  private readonly turbineFilter: BiquadFilterNode;
  private readonly turbineGain: GainNode;

  private lastRotorGain = 0;
  private lastTurbineGain = 0;

  constructor(private readonly context: AudioContext, noiseBed: AudioBufferSourceNode, master: AudioNode) {
    // Rich low-order harmonic wave so 12.3 Hz 3-blade fundamental produces audible 25-98 Hz chest thump.
    const real = new Float32Array(9);
    const imag = new Float32Array([0, 0.45, 0.95, 0.82, 0.56, 0.38, 0.24, 0.15, 0.09]);
    const rotorWave = context.createPeriodicWave(real, imag);

    this.rotorOsc = context.createOscillator();
    this.rotorOsc.setPeriodicWave(rotorWave);
    this.rotorOsc.frequency.value = 12.3;
    this.rotorFilter = context.createBiquadFilter();
    this.rotorFilter.type = 'lowpass';
    this.rotorFilter.frequency.value = 165;
    this.rotorGain = context.createGain();
    this.rotorGain.gain.value = 0;
    this.rotorOsc.connect(this.rotorFilter).connect(this.rotorGain).connect(master);

    // Aerodynamic blade-wash swish amplitude-modulated at blade-pass frequency.
    this.washFilter = context.createBiquadFilter();
    this.washFilter.type = 'bandpass';
    this.washFilter.frequency.value = 210;
    this.washFilter.Q.value = 0.9;
    this.washModGain = context.createGain();
    this.washModGain.gain.value = 0;
    this.washLfo = context.createOscillator();
    this.washLfo.type = 'sine';
    this.washLfo.frequency.value = 12.3;
    this.washLfoDepth = context.createGain();
    this.washLfoDepth.gain.value = 0;
    this.washLfo.connect(this.washLfoDepth).connect(this.washModGain.gain);
    noiseBed.connect(this.washFilter).connect(this.washModGain).connect(master);

    // GTD-350 turboshaft compressor / gearbox whine.
    this.turbineOsc = context.createOscillator();
    this.turbineOsc.type = 'triangle';
    this.turbineOsc.frequency.value = 620;
    this.turbineFilter = context.createBiquadFilter();
    this.turbineFilter.type = 'bandpass';
    this.turbineFilter.frequency.value = 1150;
    this.turbineFilter.Q.value = 2.4;
    this.turbineGain = context.createGain();
    this.turbineGain.gain.value = 0;
    this.turbineOsc.connect(this.turbineFilter).connect(this.turbineGain).connect(master);

    this.rotorOsc.start();
    this.washLfo.start();
    this.turbineOsc.start();
  }

  update(frame: HelicopterSoundFrame | undefined, underground: boolean): void {
    const now = this.context.currentTime;
    const rpm = frame ? finiteClamp(frame.rpm, 0, 1.15, 0) : 0;
    const dist = frame?.occupied ? 0 : finiteClamp(frame?.distanceM, 0, 2000, 999);
    if (!frame || underground || rpm < 0.02 || dist >= 260) {
      if (this.lastRotorGain > 0 || this.lastTurbineGain > 0) this.reset();
      return;
    }

    const atten = frame.occupied ? 1 : Math.pow(Math.max(0, 1 - dist / 260), 1.85);
    const collective = finiteClamp(frame.collective, -1, 1, 0);
    const load = 0.52 + 0.48 * Math.max(0, (collective + 1) * 0.5);
    const vy = finiteClamp(frame.velocityY, -40, 40, 0);
    const speed = finiteClamp(frame.speedMps, 0, 90, 0);
    // Blade-vortex interaction slap intensifies in moderate descent (-8 .. -1.5 m/s) at forward airspeed.
    const bviSlap = vy < -1.2 && speed > 3 ? Math.min(0.45, (-vy - 1.2) * 0.08) : 0;

    const bpfHz = Math.max(2.5, 12.3 * rpm);
    const thumpLevel = atten * Math.min(0.24, Math.pow(rpm, 1.7) * (0.11 + 0.075 * load + bviSlap * 0.12));
    const washBase = atten * Math.pow(rpm, 1.5) * (0.042 + 0.038 * load);
    const turbineFreq = 460 + 960 * rpm + 145 * Math.max(0, collective);
    const turbineActive = frame.running !== false ? rpm : rpm * 0.45;
    const turbineLevel = atten * Math.pow(turbineActive, 1.4) * (frame.occupied ? 0.024 : 0.034);

    setTargetSafe(this.rotorOsc.frequency, bpfHz, now, 0.07);
    setTargetSafe(this.rotorFilter.frequency, (frame.occupied ? 135 : 180) + 95 * load + 130 * bviSlap, now, 0.09);
    setTargetSafe(this.rotorGain.gain, thumpLevel, now, 0.08);

    setTargetSafe(this.washLfo.frequency, bpfHz, now, 0.07);
    setTargetSafe(this.washFilter.frequency, 165 + 140 * rpm + 90 * bviSlap, now, 0.10);
    setTargetSafe(this.washModGain.gain, washBase, now, 0.09);
    setTargetSafe(this.washLfoDepth.gain, washBase * (0.58 + 0.35 * bviSlap), now, 0.09);

    setTargetSafe(this.turbineOsc.frequency, turbineFreq, now, 0.12);
    setTargetSafe(this.turbineFilter.frequency, turbineFreq, now, 0.12);
    setTargetSafe(this.turbineGain.gain, turbineLevel, now, 0.12);

    this.lastRotorGain = thumpLevel + washBase;
    this.lastTurbineGain = turbineLevel;
  }

  reset(): void {
    const now = this.context.currentTime;
    this.lastRotorGain = 0;
    this.lastTurbineGain = 0;
    for (const g of [this.rotorGain, this.washModGain, this.washLfoDepth, this.turbineGain]) {
      setTargetSafe(g.gain, 0, now, 0.06);
    }
  }

  dispose(): void {
    this.rotorOsc.stop();
    this.washLfo.stop();
    this.turbineOsc.stop();
    this.rotorOsc.disconnect();
    this.washLfo.disconnect();
    this.turbineOsc.disconnect();
  }

  stats() {
    return {
      rotorGain: Number(this.lastRotorGain.toFixed(4)),
      turbineGain: Number(this.lastTurbineGain.toFixed(4)),
    };
  }
}

/**
 * Regional commuter & mainline railway procedural synthesis (ED4M / EP2K):
 * - Continuous steel-wheel rolling rumble & traction motor hum
 * - 25 m rail-panel paired-bogie joint rhythm ("tuk-tuk ... tuk-tuk")
 * - Two-tone Soviet train horn (Taifun ~370/441 Hz) & level-crossing warning bell
 */
export class RailwayAudio {
  private readonly rollFilter: BiquadFilterNode;
  private readonly rollGain: GainNode;
  private readonly tractionOsc: OscillatorNode;
  private readonly tractionGain: GainNode;
  private readonly jointBuffer: AudioBuffer;

  private travelAccumM = 0;
  private lastJointIndex = 0;
  private lastWheelDistanceM?: number;
  private hornCooldownUntil = 0;
  private bellNextAt = 0;
  private wasStopped = true;
  private lastRollGain = 0;
  private jointCount = 0;
  private hornCount = 0;
  private bellCount = 0;

  constructor(
    private readonly context: AudioContext,
    noiseBed: AudioBufferSourceNode,
    private readonly master: AudioNode,
    private readonly limiter: TransientVoiceLimiter,
  ) {
    this.rollFilter = context.createBiquadFilter();
    this.rollFilter.type = 'bandpass';
    this.rollFilter.frequency.value = 170;
    this.rollFilter.Q.value = 0.85;
    this.rollGain = context.createGain();
    this.rollGain.gain.value = 0;
    noiseBed.connect(this.rollFilter).connect(this.rollGain).connect(master);

    this.tractionOsc = context.createOscillator();
    this.tractionOsc.type = 'triangle';
    this.tractionOsc.frequency.value = 48;
    this.tractionGain = context.createGain();
    this.tractionGain.gain.value = 0;
    this.tractionOsc.connect(this.tractionGain).connect(master);
    this.tractionOsc.start();

    // Pre-bake 0.13 s steel wheel-on-rail joint impact buffer (deterministic LCG).
    const rate = context.sampleRate;
    this.jointBuffer = context.createBuffer(1, Math.ceil(rate * 0.13), rate);
    const samples = this.jointBuffer.getChannelData(0);
    let seed = 19457;
    for (let i = 0; i < samples.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const t = i / rate;
      const white = seed / 2147483648 - 1;
      const body = 0.56 * Math.sin(2 * Math.PI * 118 * t) + 0.24 * Math.sin(2 * Math.PI * 334 * t);
      samples[i] = (0.28 * white + body) * Math.min(1, t / 0.0025) * Math.exp(-38 * t);
    }
  }

  update(dt: number, frame: RailwaySoundFrame | undefined, underground: boolean): void {
    const now = this.context.currentTime;
    if (!frame || underground) {
      if (this.lastRollGain > 0) this.reset();
      return;
    }

    // Level-crossing warning bell (~2.2 Hz metallic chime within 75 m)
    const crossingDist = finiteClamp(frame.crossingDistanceM, 0, 1000, 999);
    if (frame.crossingActive && crossingDist < 75 && now >= this.bellNextAt) {
      const bellAtten = Math.pow(Math.max(0, 1 - crossingDist / 75), 1.6);
      if (bellAtten > 0.03) {
        this.playCrossingBell(now, bellAtten * 0.055);
        this.bellNextAt = now + 0.45;
      }
    }

    const speed = Math.abs(finiteClamp(frame.speedMps, -80, 80, 0));
    const dist = frame.aboard ? 0 : finiteClamp(frame.distanceM, 0, 2000, 999);
    if (dist >= 150) {
      setTargetSafe(this.rollGain.gain, 0, now, 0.10);
      setTargetSafe(this.tractionGain.gain, 0, now, 0.10);
      this.lastRollGain = 0;
      this.lastWheelDistanceM = undefined;
      return;
    }

    const atten = frame.aboard ? 0.88 : Math.pow(Math.max(0, 1 - dist / 150), 1.8);
    const speedNorm = Math.min(1, speed / 24);
    const rollLevel = atten * speedNorm * (frame.aboard ? 0.095 : 0.082);
    const tractionLevel = atten * Math.sqrt(speedNorm) * (frame.aboard ? 0.026 : 0.022);

    setTargetSafe(this.rollFilter.frequency, (frame.aboard ? 140 : 175) + 210 * speedNorm, now, 0.12);
    setTargetSafe(this.rollGain.gain, rollLevel, now, 0.10);
    setTargetSafe(this.tractionOsc.frequency, 44 + 118 * speedNorm, now, 0.12);
    setTargetSafe(this.tractionGain.gain, tractionLevel, now, 0.10);
    this.lastRollGain = rollLevel;

    // Departure / explicit horn cue
    const departing = this.wasStopped && speed > 0.25 && (frame.accelerationMps2 ?? 0) > 0.12;
    if (speed < 0.08) this.wasStopped = true;
    else if (speed > 1.2) this.wasStopped = false;

    if ((frame.horn || departing) && now >= this.hornCooldownUntil && atten > 0.05) {
      this.playHorn(now, atten * (frame.aboard ? 0.048 : 0.072));
      this.hornCooldownUntil = now + 4.5;
    }

    // 25 m rail-panel paired-bogie joint rhythm
    if (speed > 0.8 && atten > 0.04) {
      if (typeof frame.wheelDistanceM === 'number' && Number.isFinite(frame.wheelDistanceM)) {
        if (this.lastWheelDistanceM !== undefined) {
          this.travelAccumM += Math.max(0, Math.min(25, Math.abs(frame.wheelDistanceM - this.lastWheelDistanceM)));
        }
        this.lastWheelDistanceM = frame.wheelDistanceM;
      } else {
        this.travelAccumM += speed * Math.min(0.1, Math.max(0, dt));
      }
      const jointIndex = Math.floor(this.travelAccumM / 25);
      if (jointIndex > this.lastJointIndex) {
        this.lastJointIndex = jointIndex;
        const bogieGapSec = Math.max(0.055, Math.min(0.32, 2.4 / Math.max(2, speed)));
        const hitGain = atten * Math.min(0.34, 0.08 + speedNorm * 0.24);
        this.playJointHit(now, hitGain, 0.96);
        this.playJointHit(now + bogieGapSec, hitGain * 0.86, 1.04);
      }
    }
  }

  private playJointHit(startTime: number, level: number, rate: number): void {
    const release = this.limiter.acquire(this.context.currentTime, 0.16 + Math.max(0, startTime - this.context.currentTime));
    if (!release) return;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = this.jointBuffer;
    source.playbackRate.value = rate;
    gain.gain.value = finiteClamp(level, 0, 0.45, 0.1);
    source.connect(gain).connect(this.master);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      release();
    };
    source.start(Math.max(this.context.currentTime, startTime));
    this.jointCount++;
  }

  private playHorn(now: number, level: number): void {
    const duration = 0.72;
    const release = this.limiter.acquire(now, duration);
    if (!release) return;
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1280;
    const env = this.context.createGain();
    const peak = finiteClamp(level, 0.001, 0.14, 0.05);
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.055);
    env.gain.setValueAtTime(peak * 0.92, now + duration - 0.14);
    env.gain.linearRampToValueAtTime(0, now + duration);
    filter.connect(env).connect(this.master);

    // Two-tone Soviet locomotive Tyfon minor-third chord (~370 Hz + ~441 Hz)
    const freqs = [370, 441];
    freqs.forEach((freq, idx) => {
      const osc = this.context.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + duration);
      if (idx === freqs.length - 1) {
        osc.onended = () => {
          filter.disconnect();
          env.disconnect();
          release();
        };
      }
    });
    this.hornCount++;
  }

  private playCrossingBell(now: number, level: number): void {
    const duration = 0.28;
    const release = this.limiter.acquire(now, duration);
    if (!release) return;
    const env = this.context.createGain();
    const peak = finiteClamp(level, 0.001, 0.1, 0.035);
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0005, now + duration);
    env.connect(this.master);

    const partials = [1140, 2415];
    partials.forEach((freq, idx) => {
      const osc = this.context.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(env);
      osc.start(now);
      osc.stop(now + duration);
      if (idx === partials.length - 1) {
        osc.onended = () => {
          env.disconnect();
          release();
        };
      }
    });
    this.bellCount++;
  }

  reset(): void {
    const now = this.context.currentTime;
    this.lastRollGain = 0;
    this.lastWheelDistanceM = undefined;
    setTargetSafe(this.rollGain.gain, 0, now, 0.06);
    setTargetSafe(this.tractionGain.gain, 0, now, 0.06);
  }

  dispose(): void {
    this.tractionOsc.stop();
    this.tractionOsc.disconnect();
    this.rollGain.disconnect();
    this.tractionGain.disconnect();
  }

  stats() {
    return {
      rollGain: Number(this.lastRollGain.toFixed(4)),
      jointHits: this.jointCount,
      horns: this.hornCount,
      bells: this.bellCount,
    };
  }
}
