/** Factory sounds, synthesised from code so the project ships no third-party audio. */
export const BUILTIN_SR = 44100
type Gen = () => Float32Array
export interface Builtin { id: string; name: string; color: string; root?: number; gen: Gen }

const TAU = Math.PI * 2
const secs = (s: number) => new Float32Array(Math.round(s * BUILTIN_SR))
/** Deterministic noise, so renders are repeatable. */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2147483648 - 1 }
}
function peak(x: Float32Array, to = 0.9) {
  let p = 0
  for (const v of x) p = Math.max(p, Math.abs(v))
  if (p) for (let i = 0; i < x.length; i++) x[i] *= to / p
  return x
}
/** two-pole state-variable filter */
function svf(freq: number, q: number) {
  let lo = 0, bp = 0
  const g = Math.tan(Math.PI * Math.min(0.45, freq / BUILTIN_SR)), k = 1 / q, a = 1 / (1 + g * (g + k))
  return (x: number) => {
    const hp = (x - (g + k) * bp - lo) * a
    const b = g * hp + bp; bp = g * hp + b
    const l = g * b + lo; lo = g * b + l
    return { lo: l, bp: b, hp }
  }
}
const kick: Gen = () => {
  const x = secs(0.45); const n = rng(1); let ph = 0
  for (let i = 0; i < x.length; i++) {
    const t = i / BUILTIN_SR
    ph += (TAU * (48 + 170 * Math.exp(-t * 38) + 900 * Math.exp(-t * 400))) / BUILTIN_SR
    x[i] = Math.tanh(1.8 * Math.sin(ph) * Math.exp(-t * 7.5)) + n() * 0.15 * Math.exp(-t * 500)
    x[i] *= Math.min(1, (x.length - i) / 800)
  }
  return peak(x)
}
const snare: Gen = () => {
  const x = secs(0.4); const n = rng(2), f = svf(1800, 0.8), f2 = svf(5200, 0.7)
  for (let i = 0; i < x.length; i++) {
    const t = i / BUILTIN_SR, w = n()
    const body = Math.sin(TAU * (190 * t - 1.2 * Math.exp(-t * 60))) * Math.exp(-t * 22) + 0.6 * Math.sin(TAU * 331 * t) * Math.exp(-t * 30)
    x[i] = Math.tanh(1.5 * (body + (f(w).bp * 0.9 + f2(w).hp * 0.5) * Math.exp(-t * 13))) * Math.min(1, (x.length - i) / 800)
  }
  return peak(x)
}
const clap: Gen = () => {
  const x = secs(0.35); const n = rng(3), f = svf(1300, 1.6)
  for (let i = 0; i < x.length; i++) {
    const t = i / BUILTIN_SR
    const bursts = [0, 0.011, 0.023].reduce((s, o) => s + (t >= o ? Math.exp(-(t - o) * 180) : 0), 0) + (t > 0.03 ? Math.exp(-(t - 0.03) * 17) : 0)
    x[i] = f(n()).bp * bursts
  }
  return peak(x)
}
const hat = (len: number, decay: number, seed: number): Gen => () => {
  const x = secs(len); const n = rng(seed), f = svf(8500, 0.9)
  const partials = [2.0, 3.01, 4.16, 5.43, 6.79, 8.21].map((r) => r * 1120)
  for (let i = 0; i < x.length; i++) {
    const t = i / BUILTIN_SR
    const metal = partials.reduce((s, p) => s + Math.sign(Math.sin(TAU * p * t)), 0) / 6
    x[i] = f(metal * 0.6 + n() * 0.7).hp * Math.exp(-t * decay) * Math.min(1, (x.length - i) / 400)
  }
  return peak(x, 0.7)
}
const riser: Gen = () => {
  const x = secs(6); const n = rng(7)
  let lp = 0, coef = 0
  for (let i = 0; i < x.length; i++) {
    const p = i / x.length
    if (i % 64 === 0) coef = 1 - Math.exp((-TAU * 250 * 2 ** (p * 5)) / BUILTIN_SR)
    lp += coef * (n() - lp)
    x[i] = (lp * (1 - p * 0.4) + Math.sin(TAU * (600 * p + 1560 * p * p)) * 0.12) * p * p
  }
  return peak(x, 0.8)
}
const impact: Gen = () => {
  const x = secs(2.6); const n = rng(9); let ph = 0, l = 0
  for (let i = 0; i < x.length; i++) {
    const t = i / BUILTIN_SR
    ph += (TAU * (32 + 60 * Math.exp(-t * 6))) / BUILTIN_SR
    l += (0.02 + 0.3 * Math.exp(-t * 5)) * (n() - l)
    x[i] = Math.tanh(1.4 * Math.sin(ph) * Math.exp(-t * 1.8) + l * Math.exp(-t * 2.4)) * Math.min(1, (x.length - i) / 8000)
  }
  return peak(x)
}

/** Sung vowels: a glottal pulse with vibrato through five moving formants. */
const VOWELS: Record<string, number[]> = {
  a: [800, 1150, 2900, 3900, 4950], e: [400, 1700, 2600, 3500, 4900], i: [290, 2300, 3000, 3700, 4900],
  o: [450, 800, 2830, 3800, 4950], u: [325, 700, 2700, 3800, 4950],
}
const F_GAIN = [1, 0.6, 0.28, 0.14, 0.06], F_BW = [80, 95, 125, 140, 160]
export interface Syllable { at: number; len: number; midi: number; from: string; to: string; breath?: number }
export function sing(total: number, phrase: Syllable[], seed = 11): Float32Array {
  const x = secs(total); const n = rng(seed)
  let ph = 0, hz = 0
  const s1 = new Float64Array(5), s2 = new Float64Array(5)
  let tilt = 0
  for (let i = 0; i < x.length; i++) {
    const t = i / BUILTIN_SR
    const s = phrase.find((q) => t >= q.at && t < q.at + q.len)
    let src = 0
    let form = VOWELS.a
    if (s) {
      const u = (t - s.at) / s.len, local = t - s.at
      const target = 440 * 2 ** ((s.midi - 69) / 12)
      hz = hz ? hz + (target - hz) * 0.0012 : target
      const vib = 1 + 0.009 * Math.min(1, local * 2.5) * Math.sin(TAU * 5.4 * t)
      ph = (ph + (hz * vib) / BUILTIN_SR) % 1
      // Rosenberg-style glottal flow derivative
      const g = ph < 0.6 ? Math.sin(Math.PI * (ph / 0.6)) * (1 - ph) : ph < 0.72 ? -1.4 * Math.sin((Math.PI * (ph - 0.6)) / 0.12) : 0
      const amp = Math.min(1, local / 0.035) * Math.min(1, (s.len - local) / 0.09)
      const breath = (s.breath ?? 0.05) + 0.5 * Math.exp(-local * 60)
      tilt += 0.45 * (g + n() * breath - tilt)
      src = tilt * amp
      const m = Math.min(1, Math.max(0, (u - 0.15) / 0.55))
      form = VOWELS[s.from].map((f, k) => f + (VOWELS[s.to][k] - f) * m)
    }
    let y = 0
    for (let k = 0; k < 5; k++) {
      const r = Math.exp((-Math.PI * F_BW[k]) / BUILTIN_SR), w = (TAU * form[k] * 1.12) / BUILTIN_SR
      const v = src * (1 - r) + 2 * r * Math.cos(w) * s1[k] - r * r * s2[k]
      s2[k] = s1[k]; s1[k] = v
      y += v * F_GAIN[k] * (k % 2 ? -1 : 1)
    }
    x[i] = y
  }
  return peak(x, 0.85)
}
const voxLine: Gen = () => sing(3.9, [
  { at: 0.02, len: 0.62, midi: 68, from: 'u', to: 'a' }, { at: 0.68, len: 0.4, midi: 71, from: 'a', to: 'e' },
  { at: 1.12, len: 0.74, midi: 70, from: 'i', to: 'a' }, { at: 1.92, len: 0.42, midi: 66, from: 'o', to: 'e' },
  { at: 2.4, len: 1.4, midi: 68, from: 'a', to: 'o', breath: 0.09 },
])
const voxAh: Gen = () => sing(1.2, [{ at: 0.01, len: 1.15, midi: 68, from: 'a', to: 'a' }], 23)
const voxHey: Gen = () => sing(0.42, [{ at: 0.01, len: 0.4, midi: 68, from: 'e', to: 'i', breath: 0.12 }], 31)

export const BUILTINS: Builtin[] = [
  { id: 'builtin:kick', name: 'Kick', color: '#f2c230', gen: kick },
  { id: 'builtin:snare', name: 'Snare', color: '#4f8fe0', gen: snare },
  { id: 'builtin:clap', name: 'Clap', color: '#c25a6e', gen: clap },
  { id: 'builtin:hat', name: 'Hat', color: '#e0523f', gen: hat(0.09, 55, 4) },
  { id: 'builtin:openhat', name: 'Open hat', color: '#ef8a34', gen: hat(0.4, 10, 5) },
  { id: 'builtin:riser', name: 'Riser', color: '#8fc7d8', gen: riser },
  { id: 'builtin:impact', name: 'Impact', color: '#9a6bd0', gen: impact },
  { id: 'builtin:vox', name: 'Vox line', color: '#3fae74', root: 68, gen: voxLine },
  { id: 'builtin:voxah', name: 'Vox ah', color: '#3fae74', root: 68, gen: voxAh },
  { id: 'builtin:voxhey', name: 'Vox hey', color: '#3fae74', root: 68, gen: voxHey },
]
