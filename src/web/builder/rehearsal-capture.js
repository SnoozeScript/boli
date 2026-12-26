// Same-origin AudioWorklet. AudioContext resamples to the agent's 16 kHz rate.
// Post a 30 ms frame instead of forwarding each 128-sample rendering quantum.
class RehearsalCapture extends AudioWorkletProcessor {
  samples = new Int16Array(480);
  offset = 0;
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      const value = Math.max(-1, Math.min(1, sample));
      this.samples[this.offset++] = Math.round(value < 0 ? value * 32768 : value * 32767);
      if (this.offset === this.samples.length) {
        this.port.postMessage(new Uint8Array(this.samples.buffer));
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("boli-rehearsal", RehearsalCapture);
