/**
 * Growls and moving chords from code: a buzzing carrier shaped by a table of band levels over time,
 * like a vocoder whose voice is a list of numbers. Tables hold loudness per band, never audio.
 */
import { BUILTIN_SR, rng } from './builtins'

export interface Cell {
  /** carrier notes; none means noise */
  notes: number[]
  /** `bands.length - 1` rows of `frames` characters, one level per character */
  data: string
}
export interface CellOptions {
  bands: number[]; frames: number; seconds: number
  /** extra seconds after the table ends, to cross-fade into the next sound */
  tail?: number
  /** carrier pitch over time as [seconds, midi] points, replacing `notes` */
  pitch?: [number, number][]
  detune?: number
  /** 0 is mono, 1 is as much side as middle */
  width?: number
  seed?: number
}
const N = 2048, HOP = 512
const LEVEL0 = 40, FLOOR = -76 // character 40 is -76 dB, each step 1 dB

const cos = new Float64Array(N / 2), sin = new Float64Array(N / 2), win = new Float64Array(N), rev = new Uint16Array(N)
for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / N); sin[i] = Math.sin((2 * Math.PI * i) / N) }
for (let i = 0, bits = Math.log2(N); i < N; i++) { win[i] = Math.sin((Math.PI * i) / N) ** 2; let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r }
function fft(re: Float64Array, im: Float64Array) {
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } }
  for (let size = 2; size <= N; size *= 2) {
    const half = size / 2, step = N / size
    for (let s = 0; s < N; s += size) for (let k = 0; k < half; k++) {
      const c = cos[k * step], d = -sin[k * step], a = s + k, b = a + half
      const x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y
    }
  }
}

/** One cycle of a pulse with `m` equal harmonics, as a table with a guard point. */
const SIZE = 4096
const cycles = new Map<number, Float32Array>()
function cycle(m: number) {
  let t = cycles.get(m)
  if (!t) {
    t = new Float32Array(SIZE + 1)
    for (let i = 0; i <= SIZE; i++) { const d = Math.sin((Math.PI * i) / SIZE); t[i] = Math.abs(d) < 1e-9 ? 1 : (Math.sin(((2 * m + 1) * Math.PI * i) / SIZE) / d - 1) / (2 * m) }
    cycles.set(m, t)
  }
  return t
}
/** Adds a band-limited pulse train: every harmonic up to 13 kHz at the same level. */
function pulses(out: Float64Array, midi: (t: number) => number, phase: number) {
  let ph = phase, step = 0, t = cycle(1)
  for (let i = 0; i < out.length; i++) {
    if (i % 32 === 0) { const hz = 440 * 2 ** ((midi(i / BUILTIN_SR) - 69) / 12); step = hz / BUILTIN_SR; t = cycle(Math.floor(13000 / hz)) }
    ph += step
    if (ph >= 1) ph -= 1
    const x = ph * SIZE, k = x | 0
    out[i] += t[k] + (t[k + 1] - t[k]) * (x - k)
  }
}
/** All-pass chain: keeps the spectrum but smears each pulse over a few ms, so growls are dense instead of spiky. */
function disperse(x: Float64Array, stages: number) {
  for (let s = 0; s < stages; s++) { const a = 0.55 + (s % 5) * 0.06; let x1 = 0, y1 = 0; for (let i = 0; i < x.length; i++) { const v = x[i], y = x1 + a * (y1 - v); x1 = v; y1 = y; x[i] = y } }
}
function curve(points: [number, number][]) {
  return (t: number) => {
    let i = 0
    while (i < points.length - 1 && points[i + 1][0] <= t) i++
    const a = points[i], b = points[Math.min(i + 1, points.length - 1)]
    return b[0] === a[0] ? a[1] : a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])))
  }
}

export function renderCell(cell: Cell, o: CellOptions): Float32Array[] {
  const body = Math.round(o.seconds * BUILTIN_SR), len = body + Math.round((o.tail ?? 0) * BUILTIN_SR), rows = o.bands.length - 1, channels = o.width ? 2 : 1
  const target = (b: number, f: number) => cell.data.charCodeAt(b * o.frames + f) - LEVEL0 + FLOOR
  const centre = o.bands.slice(1).map((hi, i) => Math.sqrt(hi * o.bands[i]))
  const binHz = BUILTIN_SR / N, top = Math.min(N / 2, Math.ceil(o.bands[rows] / binHz) + 2)
  // Where each bin sits between band centres, for smooth gains across frequency.
  const at = Array.from({ length: top + 1 }, (_, k) => {
    const hz = Math.max(k * binHz, 1)
    let i = 0
    while (i < rows - 1 && centre[i + 1] < hz) i++
    const j = Math.min(rows - 1, i + 1), u = i === j ? 0 : Math.min(1, Math.max(0, Math.log(hz / centre[i]) / Math.log(centre[j] / centre[i])))
    return { i, j, u }
  })
  const band = Array.from({ length: top + 1 }, (_, k) => o.bands.findIndex((lo, i) => i < rows && k * binHz >= lo && k * binHz < o.bands[i + 1]))
  const power = win.reduce((s, w) => s + w * w, 0) * N / 2
  const count = N / 2, quiet = cell.notes.length || o.pitch ? 0.02 : 0.3
  // A middle and a side carrier, a few cents apart; `width` sets how much of the side one goes left and right.
  const width = o.width ?? 0
  const carrier = (side: number) => {
    const x = new Float64Array(len), noise = rng((o.seed ?? 5) * 7 + side * 97), cents = ((o.detune ?? 0) / 100) * (side ? 1.7 : 1)
    if (o.pitch) { const f = curve(o.pitch); for (const [d, p] of [[0, 0.1], [1, 0.31]]) pulses(x, (t) => f(t) + (d - side * 0.5) * cents, (p + side * 0.47) % 1) }
    else cell.notes.forEach((m, k) => { for (const d of [-1, 1]) pulses(x, () => m + d * cents, (k * 0.37 + (d + 1) * 0.21 + side * 0.43) % 1) })
    disperse(x, 60)
    for (let i = 0; i < len; i++) x[i] += noise() * quiet
    return x
  }
  const mid = carrier(0), src = [mid]
  if (width) {
    const side = carrier(1), left = new Float64Array(len), right = new Float64Array(len)
    for (let i = 0; i < len; i++) { left[i] = mid[i] + width * side[i]; right[i] = mid[i] - width * side[i] }
    src.splice(0, 1, left, right)
  }
  const y = src.map(() => new Float64Array(len + 2 * N))
  const re = new Float64Array(N), im = new Float64Array(N), energy = [new Float64Array(rows), new Float64Array(rows)], gain = [new Float64Array(rows), new Float64Array(rows)]
  const A = [new Float64Array(count + 1), new Float64Array(count + 1)], B = [new Float64Array(count + 1), new Float64Array(count + 1)]
  for (let f = -N / 2; f < len; f += HOP) {
    // Both channels share one complex transform.
    for (let i = 0; i < N; i++) { const s = f + i, on = s >= 0 && s < len; re[i] = on ? src[0][s] * win[i] : 0; im[i] = on && channels > 1 ? src[1][s] * win[i] : 0 }
    fft(re, im)
    for (let k = 0; k <= count; k++) {
      const j = (N - k) % N
      A[0][k] = (re[k] + re[j]) / 2; B[0][k] = (im[k] - im[j]) / 2; A[1][k] = (im[k] + im[j]) / 2; B[1][k] = (re[j] - re[k]) / 2
    }
    const pos = Math.min(o.frames - 1, Math.max(0, ((f + N / 2) / body) * o.frames - 0.5)), a = Math.floor(pos), b = Math.min(o.frames - 1, a + 1), u = pos - a
    for (let c = 0; c < channels; c++) {
      const E = energy[c].fill(0)
      let sum = 0
      for (let k = 1; k <= top; k++) if (band[k] >= 0) { const e = A[c][k] ** 2 + B[c][k] ** 2; E[band[k]] += e; sum += e }
      for (let r = 0; r < rows; r++) {
        const level = target(r, a) + (target(r, b) - target(r, a)) * u
        gain[c][r] = (level <= FLOOR + 1 ? -120 : level) - 10 * Math.log10(Math.max(E[r], (sum / rows) * 0.02, 1e-9) / power)
      }
      for (let k = 0; k <= count; k++) {
        let g = 0
        if (k <= top && k > 0) { const q = at[k], hz = k * binHz; g = Math.exp((gain[c][q.i] + (gain[c][q.j] - gain[c][q.i]) * q.u) * 0.115129254); if (hz < o.bands[0]) g *= Math.max(0, 1 - (o.bands[0] - hz) / 40) }
        A[c][k] *= g; B[c][k] *= g
      }
    }
    // Back to time: conjugate, transform forward, and read both channels out of the real and imaginary parts.
    for (let k = 0; k <= count; k++) {
      const two = channels > 1, ar = A[0][k], ai = B[0][k], br = two ? A[1][k] : 0, bi = two ? B[1][k] : 0
      re[k] = ar - bi; im[k] = -(ai + br)
      if (k > 0 && k < count) { re[N - k] = ar + bi; im[N - k] = -(br - ai) }
    }
    fft(re, im)
    for (let i = Math.max(0, -f); i < N; i++) { y[0][f + i] += (re[i] / N) * win[i]; if (channels > 1) y[1][f + i] -= (im[i] / N) * win[i] }
  }
  const g = Math.sqrt(1 + width * width) / 1.5
  return y.map((v) => { const x = new Float32Array(len); for (let i = 0; i < len; i++) x[i] = v[i] * g * Math.min(1, i / 130, (len - i) / 200); return x })
}
