/** Pure event collection: what has to sound between two beats. No Web Audio, so it is unit-tested. */
import type { AudioClip, AutoTarget, Pattern, Project } from '../state/types'
import { evalCurve } from './curves'

export type PlayMode = { kind: 'song' } | { kind: 'pattern'; patternId: string }

export interface NoteEvent { type: 'note'; beat: number; channelId: string; pitch: number; vel: number; len: number; late: number; slide?: number; fade?: number }
export interface AudioEvent { type: 'audio'; beat: number; clip: AudioClip; len: number; late: number }
export type PlayEvent = NoteEvent | AudioEvent

const EPS = 1e-6

function patternEvents(p: Pattern, origin: number, lo: number, hi: number, from: number, to: number, chase: boolean, out: PlayEvent[]) {
  // The pattern repeats every p.len beats from `origin`, audible inside [lo, hi).
  const first = Math.max(0, Math.floor((Math.max(from, lo) - origin) / p.len + EPS) - (chase ? 1 : 0))
  for (let k = first; origin + k * p.len < Math.min(to, hi) - EPS; k++) {
    for (const [channelId, notes] of Object.entries(p.notes)) for (const n of notes) {
      if (n.start >= p.len - EPS) continue
      let beat = origin + k * p.len + n.start, len = n.len, late = 0
      const end = Math.min(beat + n.len, hi)
      if (beat < lo - EPS) continue // cut away by the clip's left edge
      if (beat < from - EPS) {
        if (!chase || end <= from + EPS) continue
        late = from - beat; beat = from; len = end - from
      } else {
        if (beat >= to - EPS || beat >= hi - EPS) continue
        len = end - beat
      }
      out.push({ type: 'note', beat, channelId, pitch: n.pitch, vel: n.vel, len, late, ...(n.slide ? { slide: n.slide } : {}), ...(n.fade ? { fade: n.fade } : {}) })
    }
  }
}

/** Events with from <= beat < to. With `chase`, things already sounding at `from` start there, late. */
export function collect(p: Project, mode: PlayMode, from: number, to: number, chase = false): PlayEvent[] {
  const out: PlayEvent[] = []
  if (mode.kind === 'pattern') {
    const pat = p.patterns.find((x) => x.id === mode.patternId)
    if (pat) patternEvents(pat, 0, 0, pat.len, from, to, chase, out)
  } else {
    const pats = new Map(p.patterns.map((x) => [x.id, x]))
    for (const c of p.clips) {
      const end = c.start + c.len
      if (c.kind === 'auto' || p.rows[c.row]?.mute || c.start >= to - EPS || end <= from + EPS) continue
      if (c.kind === 'pattern') {
        const pat = pats.get(c.patternId)
        if (pat) patternEvents(pat, c.start - c.offset, c.start, end, from, to, chase, out)
      } else if (c.start >= from - EPS) out.push({ type: 'audio', beat: c.start, clip: c, len: c.len, late: 0 })
      else if (chase) out.push({ type: 'audio', beat: from, clip: c, len: end - from, late: from - c.start })
    }
  }
  return out.sort((a, b) => a.beat - b.beat)
}

export const songEnd = (p: Project) => p.clips.reduce((m, c) => Math.max(m, c.start + c.len), 0)

export const targetKey = (t: AutoTarget) => `${t.kind}:${t.id}:${t.param}`

/** Automation at a beat: running clips win, otherwise the last finished clip holds its final value. */
export function automationAt(p: Project, beat: number): Map<string, { target: AutoTarget; value: number }> {
  const out = new Map<string, { target: AutoTarget; value: number; at: number }>()
  for (const c of p.clips) {
    if (c.kind !== 'auto' || p.rows[c.row]?.mute || c.start > beat + EPS) continue
    const key = targetKey(c.target), at = Math.min(beat, c.start + c.len), prev = out.get(key)
    if (prev && (prev.at > at || (prev.at === at && at < beat))) continue
    out.set(key, { target: c.target, value: evalCurve(c.points, (at - c.start) / c.len), at })
  }
  return out
}

export interface Segment { from: number; to: number; abs: number; jump: boolean }
/**
 * Unrolls a looping timeline. `abs` counts beats since playback began at `start`; the result says
 * which song beats that range covers, split at every loop jump.
 */
export function segments(abs0: number, abs1: number, start: number, loop: { start: number; end: number } | null): Segment[] {
  const out: Segment[] = []
  let abs = abs0
  while (abs < abs1 - EPS) {
    const lead = loop && start < loop.end - EPS ? loop.end - start : Infinity
    if (abs < lead - EPS) {
      const n = Math.min(abs1, lead) - abs
      out.push({ from: start + abs, to: start + abs + n, abs, jump: abs === 0 })
      abs += n
    } else {
      const size = loop!.end - loop!.start, into = (abs - lead) % size
      const at = size - into < EPS ? 0 : into
      const n = Math.min(abs1 - abs, size - at)
      out.push({ from: loop!.start + at, to: loop!.start + at + n, abs, jump: at < EPS })
      abs += n
    }
  }
  return out
}
export function positionAt(abs: number, start: number, loop: { start: number; end: number } | null): number {
  if (!loop || start >= loop.end - EPS || start + abs < loop.end) return start + abs
  return loop.start + ((start + abs - loop.end) % (loop.end - loop.start))
}
