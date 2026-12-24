export class BreathControl {
  private low = 0;
  private gain = 1;
  private hissSeconds = 0;
  private treble = 1;

  process(x: Float32Array, rate: number, enabled: boolean, softTone = false) {
    // Work within received PCM blocks, with no additional playback queue.
    const step = Math.max(1, Math.round(rate / 100));
    const alpha = 1 - Math.exp(-2 * Math.PI * 3200 / rate);
    const attack = 1 - Math.exp(-1 / (rate * 0.003));
    const release = 1 - Math.exp(-1 / (rate * 0.018));
    for (let i = 0; i < x.length; i += step) {
      const end = Math.min(i + step, x.length);
      let energy = 0, diff = 0;
      for (let j = i; j < end; j++) {
        energy += x[j] ** 2;
        if (j > i) diff += (x[j] - x[j - 1]) ** 2;
      }
      const db = 10 * Math.log10(energy / (end - i) + 1e-12);
      const quiet = enabled ? Math.min(1, Math.max(0, (-34 - db) / 20)) : 0;
      const hiss = Math.min(1, Math.max(0, (diff / (energy + 1e-10) - 0.025) / 0.22));
      // Let short fricatives through before attenuating sustained hiss.
      const duration = (end - i) / rate;
      this.hissSeconds = softTone && hiss > 0.22 && db > -61
        ? Math.min(0.20, this.hissSeconds + duration)
        : Math.max(0, this.hissSeconds - 2 * duration);
      const onset = softTone ? Math.max(0, Math.min(1, (0.15 - this.hissSeconds) / 0.07))
        * Math.min(1, Math.max(0, (db + 59) / 12)) * Math.min(1, hiss * 3) : 0;
      const floor = softTone ? Math.min(1, Math.max(0, (-56 - db) / 16)) : 0;
      const volume = (1 - quiet * (1 - onset) * (0.15 + 0.32 * hiss)) * (1 - 0.84 * floor);
      const high = enabled ? 1 - hiss * (1 - 0.85 * onset) * (0.24 + 0.48 * quiet) : 1;
      for (let j = i; j < end; j++) {
        this.low += alpha * (x[j] - this.low);
        this.gain += (volume - this.gain) * (volume > this.gain ? attack : release);
        this.treble += (high - this.treble) * attack;
        x[j] = (x[j] + (this.low - x[j]) * (1 - this.treble)) * this.gain;
      }
    }
  }
}
