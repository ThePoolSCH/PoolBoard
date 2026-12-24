import type { Channel, MixTrack, Pattern, Project, SamplerParams, Sound, SoundEdit, SynthParams } from './types'
import { BUILTINS } from '../audio/builtins'

export const uid = () => Math.random().toString(36).slice(2, 10)

/** Channel colours follow pool balls 1-7, then lighter repeats. */
export const COLORS = ['#f2c230', '#4f8fe0', '#e0523f', '#9a6bd0', '#ef8a34', '#3fae74', '#c25a6e', '#8fc7d8', '#d9d3b8', '#b7d25a']
export const SCALES: Record<string, number[]> = {
  Minor: [0, 2, 3, 5, 7, 8, 10], Major: [0, 2, 4, 5, 7, 9, 11], 'Harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  Phrygian: [0, 1, 3, 5, 7, 8, 10], Dorian: [0, 2, 3, 5, 7, 9, 10], 'Minor pentatonic': [0, 3, 5, 7, 10], Chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
}
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const noteName = (m: number) => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1)

export const defaultEdit = (over: Partial<SoundEdit> = {}): SoundEdit => ({
  start: 0, end: 1, reverse: false, mode: 'stretch', ratio: 1, semitones: 0, cents: 0, formant: 0, preserveFormants: true,
  pitchCurve: [], warps: [], normalize: false, gain: 0, fadeIn: 0, fadeOut: 0, drive: 0, crush: 0, ...over,
})
export const samplerParams = (soundId: string | null, over: Partial<SamplerParams> = {}): SamplerParams => ({
  kind: 'sampler', soundId, keys: 'resample', gate: false, loop: false, env: { a: 0.001, d: 0.1, s: 1, r: 0.05 }, ...over,
})
export const synthParams = (over: Partial<SynthParams> = {}): SynthParams => ({
  kind: 'synth', wave: 'sawtooth', wave2: 'square', mix2: 0, octave2: 0, unison: 1, detune: 12, sub: 0, noise: 0, fm: 0,
  cutoff: 6000, res: 1, envAmt: 0, fenv: { a: 0.005, d: 0.2, s: 0, r: 0.1 }, env: { a: 0.005, d: 0.15, s: 0.8, r: 0.12 },
  lfoRate: 0.5, lfoAmt: 0, lfoShape: 'sine', drive: 0, ...over,
})
export const SYNTH_PRESETS: Record<string, SynthParams> = {
  Init: synthParams(),
  'Wobble bass': synthParams({ wave2: 'square', mix2: 0.6, unison: 3, detune: 14, sub: 0.7, cutoff: 260, res: 7, lfoRate: 0.5, lfoAmt: 34, drive: 0.5 }),
  Growl: synthParams({ wave: 'square', wave2: 'sawtooth', mix2: 0.7, octave2: 1, fm: 0.35, unison: 2, detune: 9, sub: 0.6, cutoff: 420, res: 10, lfoRate: 1 / 3, lfoAmt: 30, lfoShape: 'triangle', drive: 0.75 }),
  'Sub bass': synthParams({ wave: 'sine', sub: 0.5, cutoff: 400, env: { a: 0.01, d: 0.1, s: 0.95, r: 0.12 } }),
  'Wide pad': synthParams({ unison: 7, detune: 24, cutoff: 1400, res: 0.7, lfoRate: 8, lfoAmt: 7, env: { a: 0.5, d: 0.6, s: 0.8, r: 1.2 } }),
  'Super lead': synthParams({ unison: 7, detune: 18, mix2: 0.4, octave2: 1, cutoff: 7000, env: { a: 0.005, d: 0.2, s: 0.75, r: 0.25 }, drive: 0.15 }),
  Pluck: synthParams({ wave: 'triangle', wave2: 'sawtooth', mix2: 0.5, cutoff: 500, res: 3, envAmt: 40, fenv: { a: 0.002, d: 0.18, s: 0, r: 0.1 }, env: { a: 0.002, d: 0.35, s: 0, r: 0.2 } }),
}

export const newTrack = (name: string, id = uid()): MixTrack => ({ id, name, vol: 0.8, pan: 0, mute: false, solo: false, fx: [] })
export const newPattern = (n: number, len = 4): Pattern => ({ id: uid(), name: `Pattern ${n}`, color: COLORS[(n - 1) % COLORS.length], len, notes: {} })
export const newChannel = (name: string, inst: Channel['inst'], i: number, track = 'master'): Channel =>
  ({ id: uid(), name, color: COLORS[i % COLORS.length], vol: 0.8, pan: 0, mute: false, solo: false, track, inst })
export const newSound = (name: string, sampleId: string, over: Partial<Sound> = {}): Sound =>
  ({ id: uid(), name, sampleId, color: COLORS[1], edit: defaultEdit(), slices: [], root: 60, ...over })

export const builtinSounds = (): Sound[] => BUILTINS.map((b) => newSound(b.name, b.id, { id: b.id, color: b.color, root: b.root ?? 60 }))

export function emptyProject(): Project {
  const drums = ['kick', 'snare', 'hat'].map((k, i) => newChannel(BUILTINS.find((b) => b.id === `builtin:${k}`)!.name, samplerParams(`builtin:${k}`), i, 'drums'))
  return {
    version: 1, name: 'Untitled', bpm: 140, scale: { root: 8, name: 'Minor' },
    channels: [...drums, newChannel('Synth', { ...SYNTH_PRESETS.Init }, 3, 'bass')],
    patterns: [newPattern(1)], sounds: builtinSounds(), samples: [],
    tracks: [{ ...newTrack('Master', 'master'), fx: [{ id: uid(), type: 'limiter', on: true, params: { gain: 0, ceiling: -0.5, release: 0.1 } }] },
      newTrack('Drums', 'drums'), newTrack('Bass', 'bass'), newTrack('Vocals', 'vocals'), newTrack('Synths', 'synths'), newTrack('FX', 'fx')],
    rows: Array.from({ length: 12 }, (_, i) => ({ name: `Track ${i + 1}`, mute: false })),
    clips: [], loop: null,
  }
}
/** Slices map to keys upward from C4, so more than this would not fit the keyboard. */
export const SLICE_LIMIT = 47

/** Pattern lengths to offer, in beats. The current one is always among them. */
export const patternLengths = (current: number) => [...new Set([2, 4, 8, 16, 32, current])].sort((a, b) => a - b)
