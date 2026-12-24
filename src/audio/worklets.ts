/** Small DSP processors Web Audio has no node for. Loaded from a Blob so no extra URL is needed. */
const CODE = `
class Crusher extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [
    { name: 'bits', defaultValue: 8, minValue: 1, maxValue: 16, automationRate: 'k-rate' },
    { name: 'down', defaultValue: 1, minValue: 1, maxValue: 64, automationRate: 'k-rate' }] }
  constructor() { super(); this.held = []; this.count = 0 }
  process([input], [output], p) {
    const levels = 2 ** (p.bits[0] - 1), down = p.down[0]
    if (!input.length) return true
    let count = this.count
    for (let c = 0; c < output.length; c++) {
      const x = input[c] || input[0], y = output[c]
      let held = this.held[c] || 0; count = this.count
      for (let i = 0; i < y.length; i++) {
        count += 1
        if (count >= down) { count -= down; held = Math.round(x[i] * levels) / levels }
        y[i] = held
      }
      this.held[c] = held
    }
    this.count = count
    return true
  }
}
registerProcessor('pb-crusher', Crusher)

/* Look-ahead peak limiter: the output never exceeds the ceiling. */
class Limiter extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [
    { name: 'gain', defaultValue: 0, minValue: -24, maxValue: 24, automationRate: 'k-rate' },
    { name: 'ceiling', defaultValue: -0.5, minValue: -24, maxValue: 0, automationRate: 'k-rate' },
    { name: 'release', defaultValue: 0.1, minValue: 0.01, maxValue: 1, automationRate: 'k-rate' }] }
  constructor() { super(); this.n = 128; this.buf = [new Float32Array(128), new Float32Array(128)]; this.need = new Float32Array(128).fill(1); this.pos = 0; this.env = 1; this.sum = 128; this.avg = new Float32Array(128).fill(1); this.port.onmessage = () => {} }
  process([input], [output], p) {
    const pre = 10 ** (p.gain[0] / 20), top = 10 ** (p.ceiling[0] / 20), rel = 1 - Math.exp(-1 / (p.release[0] * sampleRate)), N = this.n
    for (let i = 0; i < output[0].length; i++) {
      let peak = 0
      for (let c = 0; c < output.length; c++) {
        const s = input.length ? (input[c] || input[0])[i] * pre : 0
        const old = this.buf[c][this.pos]
        this.buf[c][this.pos] = s
        output[c][i] = old
        const a = Math.abs(s); if (a > peak) peak = a
      }
      this.need[this.pos] = peak > top ? top / peak : 1
      // smallest gain needed by anything still inside the look-ahead window
      let m = 1
      for (let k = 0; k < N; k++) if (this.need[k] < m) m = this.need[k]
      this.env = m < this.env ? m : this.env + (m - this.env) * rel
      // moving average turns the gain step into a ramp that completes before the peak leaves
      this.sum += this.env - this.avg[this.pos]; this.avg[this.pos] = this.env
      const g = this.sum / N
      for (let c = 0; c < output.length; c++) output[c][i] = Math.max(-top, Math.min(top, output[c][i] * g))
      this.pos = (this.pos + 1) % N
    }
    return true
  }
}
registerProcessor('pb-limiter', Limiter)

class Recorder extends AudioWorkletProcessor {
  constructor() { super(); this.on = true; this.port.onmessage = () => { this.on = false } }
  process([input]) { if (input.length) this.port.postMessage(input.map((c) => c.slice())); return this.on }
}
registerProcessor('pb-recorder', Recorder)
`
const loaded = new WeakMap<BaseAudioContext, Promise<void>>()
export function loadWorklets(ctx: BaseAudioContext): Promise<void> {
  let p = loaded.get(ctx)
  if (!p) {
    const url = URL.createObjectURL(new Blob([CODE], { type: 'text/javascript' }))
    loaded.set(ctx, (p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url))))
  }
  return p
}
