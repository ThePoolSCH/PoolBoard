import { describe, expect, it } from 'vitest'
import { BUILTINS, BUILTIN_SR } from '../src/audio/builtins'
import { songEnd } from '../src/audio/scheduler'
import { SONG_PREFIX, songSample, songSound } from '../src/audio/songInfo'
import { makeSongSound, SONG_KEYS } from '../src/audio/songSounds'
import { killProject } from '../src/state/killSong'
import { packProject, unpackProject } from '../src/storage/projectFile'

describe('default song', () => {
  const p = killProject()
  const ids = (l: { id: string }[]) => new Set(l.map((x) => x.id))
  const tracks = ids(p.tracks), channels = ids(p.channels), patterns = ids(p.patterns), sounds = ids(p.sounds)

  it('only refers to things that exist', () => {
    const builtin = new Set(BUILTINS.map((b) => b.id))
    for (const s of p.sounds) expect(builtin.has(s.sampleId) || SONG_KEYS.includes(s.sampleId.slice(SONG_PREFIX.length)), s.sampleId).toBe(true)
    for (const c of p.channels) {
      expect(tracks).toContain(c.track)
      if (c.inst.kind === 'sampler') expect(sounds).toContain(c.inst.soundId)
    }
    for (const q of p.patterns) for (const ch of Object.keys(q.notes)) expect(channels, q.name).toContain(ch)
    for (const c of p.clips) {
      expect(c.row).toBeLessThan(p.rows.length)
      if (c.kind === 'pattern') expect(patterns).toContain(c.patternId)
      if (c.kind === 'audio') { expect(sounds).toContain(c.soundId); expect(tracks).toContain(c.track) }
    }
    for (const t of p.tracks) for (const f of t.fx) if (f.type === 'sidechain') expect([...tracks, ...channels]).toContain(f.source)
  })
  it('has unique ids, no empty or unused pattern, and no note outside its pattern', () => {
    for (const l of [p.tracks, p.channels, p.patterns, p.sounds, p.clips]) expect(ids(l).size).toBe(l.length)
    const placed = new Set(p.clips.map((c) => (c.kind === 'pattern' ? c.patternId : '')))
    for (const q of p.patterns) {
      const notes = Object.values(q.notes).flat()
      expect(notes.length, q.name).toBeGreaterThan(0)
      expect(placed, q.name).toContain(q.id)
      for (const n of notes) { expect(n.start, q.name).toBeLessThan(q.len); expect(n.vel).toBeGreaterThan(0); expect(n.vel).toBeLessThanOrEqual(1) }
    }
  })
  it('lasts 184 bars and is the same every time', () => {
    expect(songEnd(p)).toBe(184 * 4)
    expect(killProject()).toEqual(p)
    expect(unpackProject(packProject(p, [])).project).toEqual(p)
  })
})

describe('sounds of the default song', () => {
  it.each(SONG_KEYS)('%s is audible, clean and as long as announced', (key) => {
    const out = makeSongSound(key), info = songSound(key)!
    expect(songSample(SONG_PREFIX + key)).toEqual(info)
    expect(out).toHaveLength(2)
    for (const x of out) {
      expect(Math.abs(x.length - info.seconds * BUILTIN_SR)).toBeLessThanOrEqual(2)
      let peak = 0, bad = 0
      for (const v of x) { if (!Number.isFinite(v)) bad++; peak = Math.max(peak, Math.abs(v)) }
      expect(bad).toBe(0)
      expect(peak).toBeGreaterThan(0.01)
      expect(peak).toBeLessThan(2)
      expect(Math.abs(x.at(-1)!)).toBeLessThan(0.01) // ends without a click
    }
  })
  it('does not know other sounds', () => {
    expect(songSample('builtin:kick')).toBeUndefined()
    expect(() => makeSongSound('nope')).toThrow(/Unknown sound/)
  })
})
