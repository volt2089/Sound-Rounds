// AudioWorkletProcessor for sample-accurate stereo peak, RMS, and momentary loudness metering
class OrbitaMeterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._peakL = 0;
    this._peakR = 0;
    this._sumSqL = 0;
    this._sumSqR = 0;
    this._samples = 0;
    this._reportInterval = Math.max(128, Math.floor(sampleRate / 30)); // ~30 Hz updates
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];

    if (input && input.length > 0) {
      const ch0 = input[0];
      const ch1 = input.length > 1 ? input[1] : input[0];
      const len = ch0 ? ch0.length : 0;

      // Pass-through audio identically
      if (output && output.length > 0) {
        for (let c = 0; c < output.length; c++) {
          const src = input[c] || input[0];
          if (src) {
            output[c].set(src);
          }
        }
      }

      for (let i = 0; i < len; i++) {
        const sL = ch0[i];
        const sR = ch1 ? ch1[i] : sL;
        const absL = sL < 0 ? -sL : sL;
        const absR = sR < 0 ? -sR : sR;
        if (absL > this._peakL) this._peakL = absL;
        if (absR > this._peakR) this._peakR = absR;
        this._sumSqL += sL * sL;
        this._sumSqR += sR * sR;
      }

      this._samples += len;
      if (this._samples >= this._reportInterval) {
        const rmsL = Math.sqrt(this._sumSqL / this._samples);
        const rmsR = Math.sqrt(this._sumSqR / this._samples);
        const meanPower = (this._sumSqL + this._sumSqR) / (2 * this._samples);
        const lufs = meanPower > 1e-10 ? -0.691 + 10 * Math.log10(meanPower) : -100;

        this.port.postMessage({
          peakL: this._peakL,
          peakR: this._peakR,
          rmsL,
          rmsR,
          lufs,
        });

        this._peakL = 0;
        this._peakR = 0;
        this._sumSqL = 0;
        this._sumSqR = 0;
        this._samples = 0;
      }
    }

    return true;
  }
}

registerProcessor('orbita-meter-processor', OrbitaMeterProcessor);
