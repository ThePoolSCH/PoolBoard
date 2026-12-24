/** Sounds of the default song. Drums and growls are synthesised from tables of numbers; no recordings. */
import { BUILTIN_SR, rng } from './builtins'
import { renderCell } from './formantSynth'
import { SONG_BAR, SONG_DRUMS, SONG_TAIL } from './songInfo'
import { BANDS, CELLS } from './songTables'

const NOISE_BANDS = [[250, 500], [500, 1000], [1000, 2000], [2000, 4000], [4000, 8000], [8000, 16000]]
/** Centre of each loudness measurement, in seconds. */
const TIMES = [3, 9, 15, 31, 43, 55, 71, 87, 103, 119, 135, 157, 187, 247, 307, 367].map((t) => t / 1000)
const ramp = (xs: number[], ys: number[], t: number) => {
  let i = 0
  while (i < xs.length - 2 && xs[i + 1] <= t) i++
  return ys[i] + (ys[i + 1] - ys[i]) * Math.min(1, Math.max(0, (t - xs[i]) / (xs[i + 1] - xs[i])))
}
interface Hit { len: number; pitch: [number[], number[]]; tone: [number[], number[]]; noise: number[][]; seed: number; /** level of the second harmonic */ second?: number; partials?: [hz: number, level: number, decay: number][] }
/** A swept sine plus six bands of noise, each following its own loudness curve (dB at TIMES). */
function hit(h: Hit): Float32Array[] {
  const n = Math.round(h.len * BUILTIN_SR), x = new Float32Array(n), ms = (v: number) => v / 1000
  let ph = 0
  const pt = h.pitch[0].map(ms), at = h.tone[0].map(ms)
  for (let i = 0; i < n; i++) {
    const t = i / BUILTIN_SR
    ph += (2 * Math.PI * ramp(pt, h.pitch[1], t)) / BUILTIN_SR
    x[i] = (Math.sin(ph) + (h.second ?? 0) * Math.sin(2 * ph)) * ramp(at, h.tone[1], t)
    for (const [hz, level, decay] of h.partials ?? []) x[i] += Math.sin(2 * Math.PI * hz * t) * level * Math.exp(-t / decay)
  }
  NOISE_BANDS.forEach(([lo, hi], b) => {
    const r = rng(h.seed * 31 + b), f0 = Math.sqrt(lo * hi), g = Math.tan((Math.PI * f0) / BUILTIN_SR), k = (hi - lo) / f0, a = 1 / (1 + g * (g + k)), y = new Float32Array(n)
    let s1 = 0, s2 = 0, sum = 0
    for (let i = 0; i < n; i++) { const hp = (r() - (g + k) * s1 - s2) * a, bp = g * hp + s1; s1 = g * hp + bp; const lp = g * bp + s2; s2 = g * bp + lp; y[i] = bp; sum += bp * bp }
    const norm = 1 / Math.sqrt(sum / n)
    for (let i = 0; i < n; i++) x[i] += y[i] * norm * 10 ** (ramp(TIMES, h.noise[b], i / BUILTIN_SR) / 20)
  })
  for (let i = 0; i < n; i++) x[i] *= Math.min(1, i / 20, (n - i) / 400)
  return [x, x]
}
const kick = () => hit({ len: SONG_DRUMS.kick.seconds, seed: 1, second: 0.13, pitch: [[0, 4, 10, 16, 24, 32, 45, 60, 80, 110, 240], [420, 215, 188, 150, 112, 88, 77, 64, 57, 53.5, 52]],
  tone: [[0, 4, 9, 16, 48, 80, 120, 150, 182, 205, 240], [0.12, 0.31, 0.5, 0.53, 0.56, 0.5, 0.47, 0.45, 0.22, 0.03, 0]],
  noise: [
    [-21, -22, -33, -40, -44, -46, -49, -52, -55, -57, -59, -61, -63, -70, -76, -80],
    [-18, -28, -38, -47, -49, -51, -54, -56, -58, -60, -62, -64, -66, -70, -76, -80],
    [-24, -34, -42, -49, -51, -53, -55, -57, -59, -60, -62, -63, -65, -70, -76, -80],
    [-27, -35, -39, -45, -46, -47, -48, -50, -52, -53, -55, -56, -58, -64, -70, -76],
    [-25, -34, -38, -43, -44, -45, -45, -46, -47, -47, -48, -49, -50, -56, -64, -72],
    [-27, -34, -38, -41, -43, -44, -44, -45, -46, -46, -47, -48, -49, -56, -64, -72],
  ] })
const drumKick = () => hit({ len: SONG_DRUMS.kick2.seconds, seed: 2, pitch: [[0, 6, 12, 16, 24, 32, 45, 60, 80, 160], [330, 240, 187, 160, 132, 108, 93, 80, 74, 70]],
  tone: [[0, 5, 11, 16, 24, 32, 48, 64, 100, 118, 160], [0.06, 0.24, 0.53, 0.68, 0.6, 0.51, 0.4, 0.27, 0.17, 0.03, 0]],
  noise: [
    [-26, -16, -22, -34, -38, -43, -46, -48, -50, -53, -56, -60, -66, -74, -80, -80],
    [-26, -18, -32, -42, -45, -47, -50, -52, -55, -57, -59, -61, -66, -74, -80, -80],
    [-23, -24, -35, -42, -46, -48, -52, -54, -56, -58, -61, -64, -68, -74, -80, -80],
    [-21, -22, -28, -39, -43, -45, -47, -49, -51, -54, -57, -60, -66, -74, -80, -80],
    [-17, -17, -23, -33, -38, -41, -43, -45, -46, -48, -52, -56, -62, -70, -80, -80],
    [-23, -23, -30, -36, -37, -38, -39, -40, -42, -45, -48, -52, -58, -66, -76, -80],
  ] })
const snare = () => hit({ len: SONG_DRUMS.snare.seconds, seed: 3, partials: [[331, 0.035, 0.04], [104, 0.075, 0.05]], pitch: [[0, 4, 8, 12, 400], [420, 300, 235, 198, 192]],
  tone: [[0, 5, 11, 24, 50, 64, 90, 110, 130, 400], [0.06, 0.17, 0.4, 0.38, 0.28, 0.24, 0.18, 0.08, 0.008, 0]],
  noise: [
    [-18, -19, -28, -34, -36, -37, -38, -38, -39, -42, -45, -48, -50, -53, -57, -62],
    [-24, -29, -34, -36, -37, -37, -38, -39, -40, -42, -45, -47, -49, -53, -58, -64],
    [-19, -22, -28, -25, -25, -26, -27, -28, -30, -32, -34, -35, -37, -42, -47, -54],
    [-19, -25, -29, -27, -28, -26, -26, -28, -27, -29, -31, -32, -34, -37, -41, -46],
    [-19, -25, -26, -26, -24, -24, -22, -23, -22, -23, -25, -27, -28, -31, -34, -38],
    [-24, -28, -26, -27, -28, -27, -26, -27, -26, -27, -26, -28, -30, -31, -33, -37],
  ] })
const drySnare = () => hit({ len: SONG_DRUMS.snare2.seconds, seed: 4, partials: [[340, 0.04, 0.05], [104, 0.04, 0.05]], pitch: [[0, 4, 8, 12, 300], [368, 246, 215, 194, 190]],
  tone: [[0, 4, 8, 14, 32, 48, 64, 100, 120, 300], [0.04, 0.14, 0.2, 0.26, 0.24, 0.19, 0.08, 0.06, 0.013, 0]],
  noise: [
    [-20, -30, -31, -33, -33, -32, -33, -35, -38, -45, -50, -54, -60, -70, -80, -80],
    [-24, -30, -31, -34, -35, -35, -36, -38, -40, -45, -48, -50, -56, -64, -74, -80],
    [-18, -25, -24, -19, -21, -22, -25, -25, -31, -35, -38, -45, -52, -62, -72, -80],
    [-25, -26, -30, -23, -25, -24, -22, -24, -26, -30, -36, -45, -52, -62, -72, -80],
    [-24, -28, -28, -24, -23, -22, -19, -18, -20, -24, -28, -37, -42, -56, -68, -80],
    [-29, -31, -31, -27, -28, -28, -28, -28, -28, -31, -34, -40, -44, -56, -68, -80],
  ] })
const tick = () => hit({ len: SONG_DRUMS.tick.seconds, seed: 5, partials: [[406, 0.09, 0.022]], pitch: [[0, 8, 120], [230, 190, 186]], tone: [[0, 6, 12, 24, 40, 70, 120], [0.01, 0.05, 0.07, 0.05, 0.025, 0.006, 0]],
  noise: [
    [-21, -21, -29, -35, -39, -43, -52, -61, -64, -68, -72, -76, -80, -80, -80, -80],
    [-26, -30, -31, -40, -43, -47, -54, -61, -64, -68, -72, -76, -80, -80, -80, -80],
    [-32, -35, -39, -48, -52, -56, -60, -61, -64, -68, -72, -76, -80, -80, -80, -80],
    [-33, -38, -41, -50, -52, -58, -61, -61, -64, -68, -72, -76, -80, -80, -80, -80],
    [-34, -37, -40, -45, -49, -53, -58, -61, -64, -68, -72, -76, -80, -80, -80, -80],
    [-38, -40, -43, -50, -54, -61, -64, -61, -64, -68, -72, -76, -80, -80, -80, -80],
  ] })
const softTick = () => hit({ len: SONG_DRUMS.tick2.seconds, seed: 6, partials: [[338, 0.07, 0.03]], pitch: [[0, 120], [246, 241]], tone: [[0, 6, 14, 28, 50, 80, 120], [0.01, 0.04, 0.06, 0.05, 0.025, 0.006, 0]],
  noise: [
    [-33, -28, -28, -33, -37, -44, -53, -61, -64, -68, -72, -76, -80, -80, -80, -80],
    [-39, -36, -37, -42, -46, -51, -57, -61, -64, -68, -72, -76, -80, -80, -80, -80],
    [-46, -43, -45, -47, -50, -56, -61, -61, -64, -68, -72, -76, -80, -80, -80, -80],
    [-50, -47, -49, -53, -56, -61, -65, -61, -64, -68, -72, -76, -80, -80, -80, -80],
    [-54, -53, -53, -57, -60, -64, -68, -61, -64, -68, -72, -76, -80, -80, -80, -80],
    [-60, -59, -60, -64, -66, -69, -72, -61, -64, -68, -72, -76, -80, -80, -80, -80],
  ] })

/** Pitch curve of a growl: evenly spaced over the bar, quarter semitones above A#0. */
const curveOf = (s: string) => [...s].map((c, i): [number, number] => [(i + 0.5) * (SONG_BAR / s.length), 22 + ((c === ']' ? 92 : c.charCodeAt(0)) - 40) / 4])
const WIDTH: Record<string, number> = { g: 0.27, b: 0.55, t: 0.42, n: 0.25, d: 0.25 }
function cell(id: string) {
  const c = CELLS[id], bands = c.pitch ? BANDS.growl : c.notes.length ? BANDS.chord : BANDS.noise
  const out = renderCell(c, { bands, frames: c.data.length / (bands.length - 1), seconds: SONG_BAR, tail: SONG_TAIL, width: WIDTH[id[0]], detune: c.pitch ? 5 : 9, seed: Number(id.slice(1)), pitch: c.pitch ? curveOf(c.pitch) : undefined })
  return out.length > 1 ? out : [out[0], out[0]] // stereo, so the pan law leaves the level alone
}
const DRUMS: Record<string, () => Float32Array[]> = { kick, kick2: drumKick, snare, snare2: drySnare, tick, tick2: softTick }
export const SONG_KEYS = [...Object.keys(SONG_DRUMS), ...Object.keys(CELLS)]
/** Makes one sound at BUILTIN_SR. `key` as in songSound(). */
export function makeSongSound(key: string): Float32Array[] {
  if (DRUMS[key]) return DRUMS[key]()
  if (!CELLS[key]) throw new Error(`Unknown sound "${key}"`)
  return cell(key)
}
