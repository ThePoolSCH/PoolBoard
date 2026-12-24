import { describe, expect, it } from 'vitest'
import { automationAt, collect, positionAt, segments, songEnd } from '../src/audio/scheduler'
import { emptyProject, newPattern } from '../src/state/defaults'
import type { AudioClip, AutoClip, Project } from '../src/state/types'

const note = (start: number, len = 0.25, pitch = 60) => ({ id: `${start}`, start, len, pitch, vel: 1 })
function project(): Project {
  const p = emptyProject()
  p.patterns = [{ ...newPattern(1), id: 'a', len: 4, notes: { ch: [note(0), note(1), note(3.5, 1)] } }]
  p.clips = [{ id: 'c', kind: 'pattern', row: 0, start: 8, len: 6, patternId: 'a', offset: 0 }]
  return p
}
const beats = (l: { beat: number }[]) => l.map((e) => +e.beat.toFixed(4))

describe('collect', () => {
  it('repeats a pattern for the length of its clip and trims at the edge', () => {
    const ev = collect(project(), { kind: 'song' }, 0, 32)
    expect(beats(ev)).toEqual([8, 9, 11.5, 12, 13])
  })
  it('gives the same events however the time is sliced', () => {
    const p = project(), whole = beats(collect(p, { kind: 'song' }, 0, 20))
    const parts: number[] = []
    for (let b = 0; b < 20; b += 0.37) parts.push(...beats(collect(p, { kind: 'song' }, b, Math.min(20, b + 0.37))))
    expect(parts).toEqual(whole)
  })
  it('honours the clip offset', () => {
    const p = project()
    p.clips = [{ id: 'c', kind: 'pattern', row: 0, start: 8, len: 4, patternId: 'a', offset: 1 }]
    expect(beats(collect(p, { kind: 'song' }, 0, 32))).toEqual([8, 10.5, 11])
  })
  it('picks up notes and audio already sounding when starting in the middle', () => {
    const p = project()
    p.clips.push({ id: 'x', kind: 'audio', row: 1, start: 2, len: 10, soundId: 's', offset: 0, stretch: 1, semitones: 0, vol: 1, track: 't' } as AudioClip)
    const ev = collect(p, { kind: 'song' }, 11.75, 12, true)
    expect(ev).toHaveLength(2)
    expect(ev.find((e) => e.type === 'note')).toMatchObject({ beat: 11.75, late: 0.25, len: 0.75 })
    expect(ev.find((e) => e.type === 'audio')).toMatchObject({ beat: 11.75, late: 9.75, len: 0.25 })
  })
  it('carries how a note comes in, and leaves plain notes plain', () => {
    const p = project(); p.patterns[0].notes.ch = [{ ...note(0), slide: -3, fade: 0.5 }, { ...note(1), slide: 0 }]
    const [a, b] = collect(p, { kind: 'pattern', patternId: 'a' }, 0, 4)
    expect(a).toMatchObject({ slide: -3, fade: 0.5 })
    expect(b).not.toHaveProperty('slide')
    expect(b).not.toHaveProperty('fade')
  })
  it('skips muted rows', () => {
    const p = project(); p.rows[0].mute = true
    expect(collect(p, { kind: 'song' }, 0, 32)).toEqual([])
  })
  it('knows where the song ends', () => expect(songEnd(project())).toBe(14))
})

describe('looping', () => {
  const loop = { start: 4, end: 8 }
  it('unrolls loops into song segments', () => {
    expect(segments(0, 10, 2, loop).map((s) => [s.from, s.to, s.abs, s.jump])).toEqual([[2, 8, 0, true], [4, 8, 6, true]])
    expect(segments(5, 7, 2, loop).map((s) => [s.from, s.to, s.jump])).toEqual([[7, 8, false], [4, 5, true]])
  })
  it('never drops or repeats a beat over many small ticks', () => {
    let sum = 0, jumps = 0
    for (let a = 0; a < 40; a += 0.031) for (const s of segments(a, a + 0.031, 4, loop)) { sum += s.to - s.from; if (s.jump) jumps++ }
    expect(sum).toBeCloseTo(Math.ceil(40 / 0.031) * 0.031, 3)
    expect(jumps).toBe(11)
  })
  it('maps elapsed beats to a position', () => {
    expect(positionAt(3, 2, loop)).toBe(5)
    expect(positionAt(7, 2, loop)).toBe(5)
    expect(positionAt(7, 10, loop)).toBe(17)
  })
})

describe('automation', () => {
  it('interpolates inside a clip and holds the end value after it', () => {
    const p = project()
    const target = { kind: 'fx', id: 'f', param: 'cutoff' } as const
    p.clips.push({ id: 'z', kind: 'auto', row: 2, start: 4, len: 4, target, points: [{ t: 0, v: 0 }, { t: 1, v: 1 }] } as AutoClip)
    const at = (b: number) => automationAt(p, b).get('fx:f:cutoff')?.value
    expect(at(3)).toBeUndefined()
    expect(at(6)).toBeCloseTo(0.5)
    expect(at(20)).toBe(1)
  })
})
