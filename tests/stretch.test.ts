import { describe, expect, it } from 'vitest'
import { stretch, stretchedLength, type StretchParams } from '../src/audio/stretchCore'

const SR = 44100
const base: StretchParams = { mode: 'stretch', ratio: 1, semitones: 0, formant: 0, preserveFormants: false, pitchCurve: [], warps: [] }
const sine = (f: number, secs = 2) => new Float32Array(SR * secs).map((_, i) => 0.5 * Math.sin((2 * Math.PI * f * i) / SR))

function freq(x: Float32Array, from = 0.2, to = 0.8) {
  let first = -1, last = 0, n = 0
  for (let i = Math.floor(x.length * from) + 1; i < x.length * to; i++) {
    if (x[i - 1] < 0 && x[i] >= 0) {
      const t = i - 1 - x[i - 1] / (x[i] - x[i - 1])
      if (first < 0) first = t; else n++
      last = t
    }
  }
  return (n * SR) / (last - first)
}
const cents = (a: number, b: number) => 1200 * Math.log2(a / b)
/** min and max of the 10 ms peak envelope, away from the edges */
function envelope(x: Float32Array) {
  let lo = 9, hi = 0
  for (let k = Math.floor(x.length * 0.1); k < x.length * 0.9; k += 441) {
    let p = 0
    for (let i = k; i < k + 441; i++) p = Math.max(p, Math.abs(x[i]))
    lo = Math.min(lo, p); hi = Math.max(hi, p)
  }
  return { lo, hi }
}

describe('stretch keeps pitch', () => {
  for (const ratio of [0.5, 0.75, 1.5, 2, 3, 4]) for (const f of [110, 220, 441]) {
    it(`${f} Hz at ${ratio}x`, async () => {
      const [y] = await stretch([sine(f)], SR, { ...base, ratio })
      expect(y.length).toBe(Math.round(SR * 2 * ratio))
      expect(Math.abs(cents(freq(y), f))).toBeLessThan(5)
      const e = envelope(y)
      expect(e.lo).toBeGreaterThan(0.45)
      expect(e.hi).toBeLessThan(0.56)
    })
  }
})

describe('pitch keeps duration', () => {
  for (const [semitones, ratio] of [[12, 1], [-12, 1], [7, 1], [-7, 1.5], [12, 2], [0.5, 1], [-24, 1]]) {
    it(`${semitones} st at ${ratio}x`, async () => {
      const [y] = await stretch([sine(220)], SR, { ...base, semitones, ratio })
      expect(y.length).toBe(Math.round(SR * 2 * ratio))
      expect(Math.abs(cents(freq(y), 220 * 2 ** (semitones / 12)))).toBeLessThan(5)
      expect(envelope(y).lo).toBeGreaterThan(0.45)
    })
  }
  it('follows a pitch curve without steps', async () => {
    const [y] = await stretch([sine(220)], SR, { ...base, pitchCurve: [{ t: 0, v: 0 }, { t: 0.4, v: 0 }, { t: 0.6, v: 12 }, { t: 1, v: 12 }] })
    expect(Math.abs(cents(freq(y, 0.05, 0.35), 220))).toBeLessThan(5)
    expect(Math.abs(cents(freq(y, 0.65, 0.95), 440))).toBeLessThan(5)
    let jump = 0
    for (let i = SR / 10; i < y.length - SR / 10; i++) jump = Math.max(jump, Math.abs(y[i] - y[i - 1]))
    expect(jump).toBeLessThan(0.5 * 2 * Math.PI * 440 / SR * 1.2)
  })
})

describe('timing', () => {
  const clicks = () => {
    const x = new Float32Array(SR * 2)
    for (let k = 0; k < 4; k++) for (let i = 0; i < 400; i++) x[(k * SR) / 2 + i] = Math.sin(i * 0.9) * Math.exp(-i / 80)
    return x
  }
  const peakNear = (y: Float32Array, c: number) => {
    let best = 0, at = 0
    for (let i = Math.max(0, Math.round(c) - 5000); i < Math.min(y.length, c + 5000); i++) if (Math.abs(y[i]) > best) { best = Math.abs(y[i]); at = i }
    return ((at - c) / SR) * 1000
  }
  it('keeps transients in place', async () => {
    for (const ratio of [0.75, 1.5, 2]) {
      const [y] = await stretch([clicks()], SR, { ...base, ratio })
      for (let k = 0; k < 4; k++) expect(Math.abs(peakNear(y, (k * SR * ratio) / 2))).toBeLessThan(8)
    }
  })
  it('moves a transient to its warp marker', async () => {
    const [y] = await stretch([clicks()], SR, { ...base, warps: [{ src: 0.5, dst: 0.7 }] })
    expect(Math.abs(peakNear(y, 0.7 * SR * 2))).toBeLessThan(10)
  })
})

describe('tape mode', () => {
  it('links pitch and length', async () => {
    const p = { ...base, mode: 'tape' as const, semitones: 12 }
    const [y] = await stretch([sine(220)], SR, p)
    expect(y.length).toBe(SR)
    expect(stretchedLength(SR * 2, p)).toBe(SR)
    expect(Math.abs(cents(freq(y), 440))).toBeLessThan(1)
  })
})

it('returns the source untouched when nothing is changed', async () => {
  const x = sine(220, 1)
  const [y] = await stretch([x], SR, base)
  expect(y).toEqual(x)
})
