const assert = require('node:assert/strict');

// Observe the game's real Web Audio destination. The extra analyser branch sends no output.
function installAudioProbe() {
  const connect = AudioNode.prototype.connect;
  const start = AudioBufferSourceNode.prototype.start;
  let context, analyser, samples;
  const events = { step: 0, brake: 0, impact: 0, door: 0 };
  AudioNode.prototype.connect = function (destination, ...args) {
    if (destination instanceof AudioDestinationNode && !analyser) {
      context = this.context;
      analyser = context.createAnalyser();
      analyser.fftSize = 4096;
      samples = new Float32Array(analyser.fftSize);
      connect.call(this, analyser);
    }
    return connect.call(this, destination, ...args);
  };
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.buffer?.duration < 0.3) events.step++;
    if (this.buffer?.duration >= 0.68 && this.buffer.duration < 0.69) events.door++;
    if (args[2] === 0.095) events.brake++;
    if (args[2] === 0.21) events.impact++;
    return start.apply(this, args);
  };
  window.nskAudioProbe = () => {
    let rms = 0;
    if (analyser) {
      analyser.getFloatTimeDomainData(samples);
      for (const sample of samples) rms += sample * sample;
      rms = Math.sqrt(rms / samples.length);
    }
    return { state: context?.state ?? 'none', rms, ...events };
  };
}

function browserAudio(evaluate, waitFor) {
  const read = () => evaluate('window.nskAudioProbe()');
  return {
    async signal(label, minimum = 0.003) {
      const reading = await waitFor(label, async () => {
        const value = await read();
        return value.state === 'running' && value.rms > minimum && value;
      });
      console.log(`Audio ${label}: RMS ${reading.rms.toFixed(5)}`);
      return reading;
    },
    async event(event, before = 0) {
      const reading = await waitFor(`${event} output`, async () => {
        const value = await read();
        return value[event] > before && value.rms > 0.002 && value;
      });
      assert.equal(reading.state, 'running');
      console.log(`Audio ${event}: RMS ${reading.rms.toFixed(5)}`);
      return reading;
    },
    async muted() {
      await waitFor('muted audio output', async () => {
        const value = await read();
        return value.state === 'running' && value.rms < 0.00001;
      });
    },
    read,
  };
}

module.exports = { browserAudio, installAudioProbe };
