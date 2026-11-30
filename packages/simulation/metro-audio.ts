import type { PassengerPresentation } from './passenger';

function filteredNoise(context: AudioContext, noise: AudioBufferSourceNode, master: GainNode,
  frequency: number, resonance: number) {
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = resonance;
  const gain = context.createGain();
  gain.gain.value = 0;
  noise.connect(filter).connect(gain).connect(master);
  return { filter, gain };
}

export class MetroAudio {
  private readonly air;
  private readonly rails;
  private readonly motor;
  private readonly motorGain;
  private readonly door;
  private previous?: { scene: PassengerPresentation['scene']; platformOrTrain: boolean; doorsOpen: boolean; elapsed: number; remaining: number };
  private speed = 0;

  constructor(private readonly context: AudioContext, noise: AudioBufferSourceNode, private readonly master: GainNode) {
    this.air = filteredNoise(context, noise, master, 320, 0.6);
    this.rails = filteredNoise(context, noise, master, 180, 1.1);
    this.motor = context.createOscillator();
    this.motor.type = 'triangle';
    this.motor.frequency.value = 44;
    this.motorGain = context.createGain();
    this.motorGain.gain.value = 0;
    this.motor.connect(this.motorGain).connect(master);
    this.motor.start();

    // Short pneumatic release and mechanical stop, generated from the same noise source.
    const rate = context.sampleRate;
    this.door = context.createBuffer(1, Math.ceil(rate * 0.68), rate);
    const samples = this.door.getChannelData(0);
    const hiss = noise.buffer!.getChannelData(0);
    let pressure = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = i / rate;
      pressure += (hiss[i] - pressure) * 0.22;
      const travel = Math.min(1, t / 0.08) * Math.exp(-5 * t);
      const stop = Math.max(0, t - 0.52);
      samples[i] = pressure * travel * 0.45
        + (t >= 0.52 ? Math.sin(stop * 590) * Math.exp(-60 * stop) * 0.33 : 0);
    }
  }

  update(dt: number, ride?: PassengerPresentation): void {
    const underground = ride?.scene === 'station' || ride?.scene === 'metro';
    if (!underground) {
      if (this.previous) this.reset();
      return;
    }

    const time = this.context.currentTime;
    const elapsed = ride.state.elapsed;
    const remaining = ride.metroJourney?.remainingMeters ?? 0;
    const previous = this.previous;
    const moving = ride.metroJourney?.phase === 'departing' || ride.metroJourney?.phase === 'en-route'
      || ride.metroJourney?.phase === 'approaching';
    if (moving && previous?.scene === 'metro' && elapsed > previous.elapsed) {
      const metersPerSecond = (previous.remaining - remaining) / (elapsed - previous.elapsed);
      this.speed = Math.min(30, Math.max(0, metersPerSecond));
    } else if (!moving) {
      this.speed = 0;
    }
    const movement = Math.min(1, this.speed / 18);
    const tunnel = ride.scene === 'metro';
    const alpha = Math.max(0.06, dt);
    this.air.gain.gain.setTargetAtTime(tunnel ? 0.05 + movement * 0.07 : 0.06, time, 0.25);
    this.air.filter.frequency.setTargetAtTime(tunnel ? 360 + 540 * movement : 280, time, 0.18);
    this.rails.gain.gain.setTargetAtTime(0.14 * movement, time, alpha);
    this.rails.filter.frequency.setTargetAtTime(125 + 300 * movement, time, alpha);
    this.motorGain.gain.setTargetAtTime(0.032 * Math.sqrt(movement), time, 0.15);
    this.motor.frequency.setTargetAtTime(41 + 86 * movement, time, 0.16);

    const platformOrTrain = ride.state.zone !== 'passage';
    if (platformOrTrain && previous?.platformOrTrain && previous.doorsOpen !== ride.doorsOpen) {
      this.playDoor(ride.doorsOpen, tunnel);
    }
    this.previous = { scene: ride.scene, platformOrTrain, doorsOpen: ride.doorsOpen, elapsed, remaining };
  }

  reset(): void {
    this.previous = undefined;
    this.speed = 0;
    const time = this.context.currentTime;
    for (const node of [this.air.gain, this.rails.gain, this.motorGain]) {
      node.gain.setTargetAtTime(0, time, 0.08);
    }
  }

  dispose(): void {
    this.motor.stop();
  }

  private playDoor(open: boolean, cabin: boolean): void {
    const source = this.context.createBufferSource();
    source.buffer = this.door;
    source.playbackRate.value = open ? 0.9 : 1.08;
    const gain = this.context.createGain();
    gain.gain.value = cabin ? 0.42 : 0.24;
    source.connect(gain).connect(this.master);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start();
  }
}
