import type { SoundEdit } from '../state/types'
import { evalCurve, srcToDst } from './curves'
import { stretch, type StretchParams } from './stretchCore'

export interface Extra { ratio: number; semitones: number }
export const NO_EXTRA: Extra = { ratio: 1, semitones: 0 }

export const stretchParams = (e: SoundEdit, x: Extra = NO_EXTRA): StretchParams => ({
  mode: e.mode, ratio: Math.min(16, Math.max(0.05, e.ratio * x.ratio)), semitones: e.semitones + e.cents / 100 + x.semitones,
  formant: e.formant, preserveFormants: e.preserveFormants, pitchCurve: e.pitchCurve, warps: e.warps,
})

/** Sample range the trim keeps. */
export function trimRange(length: number, e: Pick<SoundEdit, 'start' | 'end'>): [number, number] {
  const a = Math.min(length - 1, Math.max(0, Math.round(e.start * length)))
  return [a, Math.max(a + 1, Math.min(length, Math.round(e.end * length)))]
}

/** Output fraction at which a fraction of the trimmed source is heard. */
export function outFraction(e: SoundEdit, f: number): number {
  if (f <= 0) return 0
  if (f >= 1) return 1
  if (e.mode === 'stretch') return srcToDst(e.warps, f)
  if (!e.pitchCurve.length) return f
  const N = 512, speed = (i: number) => 2 ** (evalCurve(e.pitchCurve, (i + 0.5) / N) / 12)
  let total = 0
  for (let i = 0; i < N; i++) total += speed(i)
  let acc = 0
  for (let i = 0; i < N; i++) { const s = speed(i); if (acc + s >= f * total) return (i + (f * total - acc) / s) / N; acc += s }
  return 1
}

/** Full non-destructive chain: trim, reverse, stretch/pitch, tone, level, fades. */
export async function renderEdit(trimmed: Float32Array[], sampleRate: number, e: SoundEdit, extra: Extra = NO_EXTRA): Promise<Float32Array[]> {
  const input = e.reverse ? trimmed.map((c) => c.slice().reverse()) : trimmed
  const out = await stretch(input, sampleRate, stretchParams(e, extra))
  const len = out[0].length

  if (e.crush > 0) {
    const hold = 1 + Math.round(e.crush * e.crush * 30), levels = 2 ** (14 - e.crush * 11)
    for (const c of out) for (let i = 0; i < len; i += hold) {
      const v = Math.round(c[i] * levels) / levels
      c.fill(v, i, Math.min(len, i + hold))
    }
  }
  if (e.drive > 0) {
    const g = 1 + e.drive * e.drive * 40, norm = 1 / Math.tanh(g)
    for (const c of out) for (let i = 0; i < len; i++) c[i] = Math.tanh(c[i] * g) * norm * (1 - 0.35 * e.drive)
  }
  let level = 10 ** (e.gain / 20)
  if (e.normalize) {
    let p = 0
    for (const c of out) for (const v of c) p = Math.max(p, Math.abs(v))
    if (p > 1e-6) level *= 0.98 / p
  }
  const fi = Math.max(32, Math.round(e.fadeIn * sampleRate)), fo = Math.max(64, Math.round(e.fadeOut * sampleRate))
  // An untrimmed, forward start keeps its attack; anything cut mid-wave gets a tiny declick.
  const declickIn = e.fadeIn > 0 || e.start > 0 || e.reverse
  for (const c of out) {
    if (level !== 1) for (let i = 0; i < len; i++) c[i] *= level
    if (declickIn) for (let i = 0; i < Math.min(fi, len); i++) c[i] *= Math.sin((Math.PI / 2) * (i / fi))
    for (let i = 0; i < Math.min(fo, len); i++) c[len - 1 - i] *= Math.sin((Math.PI / 2) * (i / fo))
  }
  return out
}
