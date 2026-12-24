import type { Adsr } from '../../state/types'

/** Envelope level t seconds after note-on, before release. */
export function levelAt(e: Adsr, t: number): number {
  if (t < e.a) return t / e.a
  if (t < e.a + e.d) return 1 - (1 - e.s) * ((t - e.a) / e.d)
  return e.s
}

/** Schedules attack/decay from `on`; if `off` is known the release too. `late` skips into the envelope. */
export function envelope(p: AudioParam, e: Adsr, base: number, depth: number, on: number, off: number | null, late = 0) {
  const at = (t: number) => base + depth * levelAt(e, t)
  p.setValueAtTime(at(late), on)
  const held = off === null ? Infinity : off - on + late
  for (const t of [e.a, e.a + e.d]) if (t > late && t < held) p.linearRampToValueAtTime(at(t), on + t - late)
  if (off !== null) {
    // Mid-ramp releases land on the analytic value instead of jumping to the next stage.
    if (held <= e.a + e.d) p.linearRampToValueAtTime(at(held), off)
    else p.setValueAtTime(at(held), off)
    p.linearRampToValueAtTime(base, off + Math.max(0.004, e.r))
  }
}
/** A slide lasts as long as the note's fade in, and at least this many beats. */
export const MIN_SLIDE = 0.2
export const slideBeats = (fade = 0) => Math.max(MIN_SLIDE, fade)
/** Semitones left to go `x` of the way (0-1) into a slide: quick at first, then settling. */
export const slideAt = (slide: number, x: number) => slide * (1 - Math.min(1, Math.max(0, x))) ** 2
/** The rest of a slide as evenly spaced semitone offsets, for setValueCurveAtTime. */
export const slideCurve = (slide: number, from = 0, points = 33) => Float32Array.from({ length: points }, (_, i) => slideAt(slide, from + ((1 - from) * i) / (points - 1)))

/** Release of a held note. */
export function letGo(p: AudioParam, e: Adsr, base: number, depth: number, on: number, now: number) {
  p.cancelScheduledValues(now)
  p.setValueAtTime(base + depth * levelAt(e, Math.max(0, now - on)), now)
  p.linearRampToValueAtTime(base, now + Math.max(0.004, e.r))
}
