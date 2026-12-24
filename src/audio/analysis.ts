/** Offline analysis: fundamental pitch, transients, waveform peaks. */
export function mono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]
  const out = new Float32Array(channels[0].length)
  for (const c of channels) for (let i = 0; i < out.length; i++) out[i] += c[i] / channels.length
  return out
}

/** YIN on one frame. Returns Hz, or 0 when unvoiced. */
export function yin(x: Float32Array, at: number, sampleRate: number, min = 60, max = 1100): number {
  const maxLag = Math.floor(sampleRate / min), minLag = Math.floor(sampleRate / max), win = maxLag
  if (at + win + maxLag >= x.length) return 0
  const d = new Float32Array(maxLag + 1)
  let run = 0, energy = 0
  for (let i = 0; i < win; i++) energy += x[at + i] ** 2
  if (energy / win < 1e-5) return 0
  for (let lag = 1; lag <= maxLag; lag++) {
    let s = 0
    for (let i = 0; i < win; i += 2) { const v = x[at + i] - x[at + i + lag]; s += v * v }
    run += s
    d[lag] = run ? (s * lag) / run : 1
  }
  for (let lag = minLag; lag < maxLag; lag++) {
    if (d[lag] < 0.15) {
      while (lag + 1 < maxLag && d[lag + 1] < d[lag]) lag++
      const a = d[lag - 1], b = d[lag], c = d[lag + 1], den = a - 2 * b + c
      return sampleRate / (lag + (den ? (a - c) / (2 * den) : 0))
    }
  }
  return 0
}

/** Median voiced pitch as a fractional MIDI note, or null if the sound has no clear pitch. */
export function detectRoot(channels: Float32Array[], sampleRate: number): number | null {
  const x = mono(channels)
  const frames = Math.min(60, Math.floor(x.length / 1024))
  const notes: number[] = []
  for (let i = 0; i < frames; i++) {
    const hz = yin(x, Math.floor((i / frames) * x.length), sampleRate)
    if (hz) notes.push(69 + 12 * Math.log2(hz / 440))
  }
  if (notes.length < Math.max(2, frames * 0.2)) return null
  return notes.sort((a, b) => a - b)[notes.length >> 1]
}

/** Transient positions as fractions of the sound. sensitivity 0..1 */
export function detectOnsets(channels: Float32Array[], sampleRate: number, sensitivity = 0.5): number[] {
  const x = mono(channels), hop = Math.round(sampleRate * 0.005), n = Math.floor(x.length / hop)
  if (n < 4) return []
  // Log energy of the signal and of its first difference (emphasises consonants and hits).
  const feat = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let e = 0, h = 0
    for (let k = i * hop + 1; k < (i + 1) * hop; k++) { e += x[k] ** 2; h += (x[k] - x[k - 1]) ** 2 }
    feat[i] = Math.log10(1e-5 + e / hop) + Math.log10(1e-6 + h / hop)
  }
  const W = 4
  const flux = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let before = 0, after = 0
    for (let k = 1; k <= W; k++) { before += feat[Math.max(0, i - k)]; after += feat[Math.min(n - 1, i + k - 1)] }
    flux[i] = Math.max(0, (after - before) / W)
  }
  const threshold = 1.8 - sensitivity * 1.6, gap = Math.round(0.06 / 0.005)
  const out: number[] = []
  let last = -gap
  for (let i = 1; i < n - 1; i++) {
    if (flux[i] < threshold || flux[i] < flux[i - 1] || flux[i] <= flux[i + 1] || i - last < gap) continue
    let isPeak = true
    for (let k = Math.max(0, i - W); k <= Math.min(n - 1, i + W); k++) if (flux[k] > flux[i]) { isPeak = false; break }
    if (isPeak) { last = i; if (i > 3) out.push((i * hop) / x.length) }
  }
  return out
}

const BLOCK = 64
const peakCache = new WeakMap<AudioBuffer, Float32Array>()
/** Interleaved min/max per 64 samples, for drawing. */
function peaks(b: AudioBuffer): Float32Array {
  let p = peakCache.get(b)
  if (p) return p
  const n = Math.ceil(b.length / BLOCK)
  p = new Float32Array(n * 2)
  for (let c = 0; c < b.numberOfChannels; c++) {
    const x = b.getChannelData(c)
    for (let i = 0; i < n; i++) {
      let lo = p[i * 2], hi = p[i * 2 + 1]
      for (let k = i * BLOCK, e = Math.min(x.length, k + BLOCK); k < e; k++) { const v = x[k]; if (v < lo) lo = v; if (v > hi) hi = v }
      p[i * 2] = lo; p[i * 2 + 1] = hi
    }
  }
  peakCache.set(b, p)
  return p
}
/** Draws seconds [t0, t1) of a buffer into a box. */
export function drawWave(g: CanvasRenderingContext2D, b: AudioBuffer, t0: number, t1: number, x: number, y: number, w: number, h: number) {
  const mid = y + h / 2, amp = h / 2, s0 = t0 * b.sampleRate, per = ((t1 - t0) * b.sampleRate) / w
  if (per < BLOCK * 2) {
    const d = b.getChannelData(0)
    g.beginPath()
    const step = Math.max(1, Math.floor(per / 8))
    for (let i = Math.max(0, Math.floor(s0)); i <= Math.min(d.length - 1, s0 + per * w); i += step) g.lineTo(x + (i - s0) / per, mid - d[i] * amp)
    g.stroke()
    return
  }
  const p = peaks(b), n = p.length / 2
  g.beginPath()
  for (let px = 0; px < w; px++) {
    const a = Math.floor((s0 + px * per) / BLOCK), e = Math.max(a + 1, Math.floor((s0 + (px + 1) * per) / BLOCK))
    if (a >= n || e <= 0) continue
    let lo = 0, hi = 0
    for (let i = Math.max(0, a); i < Math.min(n, e); i++) { lo = Math.min(lo, p[i * 2]); hi = Math.max(hi, p[i * 2 + 1]) }
    g.rect(x + px, mid - hi * amp, 1, Math.max(1, (hi - lo) * amp))
  }
  g.fill()
}
