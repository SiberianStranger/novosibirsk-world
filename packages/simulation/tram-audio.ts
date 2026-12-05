import type { TramFrame } from './tram';

export class TramAudio {
  private readonly level: GainNode;
  private readonly traction: OscillatorNode;
  private readonly joint: AudioBuffer;
  private id?: string;
  private stamp = 0;

  constructor(private readonly context: AudioContext, private readonly master: AudioNode) {
    this.level = context.createGain();
    this.level.gain.value = 0;
    this.traction = context.createOscillator();
    this.traction.type = 'triangle';
    this.traction.frequency.value = 33;
    this.traction.connect(this.level).connect(master);
    this.traction.start();
    this.joint = context.createBuffer(1, Math.ceil(.16 * context.sampleRate), context.sampleRate);
    const sample = this.joint.getChannelData(0);
    let noise = 9127;
    for (let i = 0; i < sample.length; ++i) {
      noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
      const t = i / context.sampleRate;
      const diffuse = noise / 2147483648 - 1;
      sample[i] = (.24 * diffuse + .51 * Math.sin(2*Math.PI*101*t) + .19 * Math.sin(2*Math.PI*282*t)) *
        Math.min(1, t/.003) * Math.exp(-34*t);
    }
  }

  update(frame?: TramFrame, distance = 0) {
    const now = this.context.currentTime;
    const speed = frame?.speed ?? 0;
    const gain = frame ? Math.max(0, 1 - distance / 58) ** 2 : 0;
    this.traction.frequency.setTargetAtTime(32 + speed * 6.7, now, .06);
    this.level.gain.setTargetAtTime(gain * Math.min(.046, speed * .0044), now, .05);
    if (frame && frame.id === this.id && gain > 0 && frame.joint > this.stamp) {
      const hits = Math.min(4, frame.joint - this.stamp);
      for (let i=0; i<hits; ++i) {
        const source = this.context.createBufferSource();
        const attack = this.context.createGain();
        source.buffer = this.joint;
        source.playbackRate.value = .89 + (frame.joint % 5) * .045;
        attack.gain.value = gain * Math.min(.44, speed*.047);
        source.connect(attack).connect(this.master);
        source.onended = () => { source.disconnect(); attack.disconnect(); };
        source.start(now + i*.017);
      }
    }
    this.id = frame?.id;
    this.stamp = frame?.joint ?? 0;
  }

  reset() {
    this.level.gain.setValueAtTime(0, this.context.currentTime);
    this.id = undefined;
  }

  dispose() {
    this.traction.stop();
    this.traction.disconnect();
    this.level.disconnect();
  }
}
