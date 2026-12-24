/** Original demo: half-time bass music at 145 BPM in G# minor built around a synthesised voice. */
import type { AutoClip, AutoTarget, Channel, Clip, Note, Pattern, Project, Sound } from './types'
import { builtinSounds, COLORS, defaultEdit, emptyProject, newChannel, newSound, newTrack, samplerParams, SYNTH_PRESETS, synthParams } from './defaults'
import { FX_DEFS, makeFx, toNorm } from '../audio/effects/defs'

const BPM = 145, BEAT = 60 / BPM
let n = 0
const id = () => `d${++n}`
const note = (start: number, pitch: number, len = 0.25, vel = 0.85): Note => ({ id: id(), start, len, pitch, vel })
const steps = (s: string, pitch = 60, vel = 0.85): Note[] => [...s.replace(/\s/g, '')].flatMap((c, i) => (c === '.' ? [] : [note(i / 4, pitch, 0.25, c === 'x' ? vel : 0.45)]))
const norm = (type: keyof typeof FX_DEFS, key: string, v: number) => toNorm(FX_DEFS[type].params.find((p) => p.key === key)!, v)

export function demoProject(): Project {
  n = 0
  const base = emptyProject()
  const voxLen = 3.9, cuts = [0.68, 1.12, 1.92, 2.4].map((t) => t / voxLen)
  const vox = (sid: string, name: string, sample: string, edit: Partial<Sound['edit']>, over: Partial<Sound> = {}) =>
    newSound(name, sample, { id: sid, color: COLORS[5], root: 68, edit: defaultEdit(edit), ...over })
  const sounds: Sound[] = [
    vox('v-dive', 'Dive', 'builtin:voxah', { ratio: (4 * BEAT) / 1.2, drive: 0.35, pitchCurve: [{ t: 0, v: 0 }, { t: 0.3, v: 0 }, { t: 0.5, v: 3 }, { t: 1, v: -12 }], fadeOut: 0.2 }, { color: COLORS[4] }),
    vox('v-line', 'Verse vocal', 'builtin:vox', { ratio: (8 * BEAT) / voxLen, gain: -1 }),
    vox('v-chop', 'Vocal chops', 'builtin:vox', { ratio: 0.8, formant: 1.5, drive: 0.15 }, { slices: cuts, color: COLORS[6] }),
    vox('v-deep', 'Giant', 'builtin:vox', { ratio: (16 * BEAT) / voxLen, semitones: -12, formant: -3, gain: 1, fadeOut: 0.5 }, { color: COLORS[3] }),
    vox('v-suck', 'Reverse swell', 'builtin:voxah', { ratio: (4 * BEAT) / 1.2, reverse: true, pitchCurve: [{ t: 0, v: -5 }, { t: 1, v: 0 }], fadeIn: 1.1 }, { color: COLORS[7] }),
    vox('v-hey', 'Hey', 'builtin:voxhey', { ratio: 1.3, formant: 3, crush: 0.25, pitchCurve: [{ t: 0, v: -7 }, { t: 0.25, v: 0 }, { t: 1, v: 0 }] }, { color: COLORS[0] }),
    vox('fx-rise', 'Riser 8 bars', 'builtin:riser', { ratio: (32 * BEAT) / 6, gain: -4 }, { color: COLORS[7], root: 60 }),
  ]
  const ch = (cid: string, name: string, inst: Channel['inst'], i: number, track: string, over: Partial<Channel> = {}): Channel => ({ ...newChannel(name, inst, i, track), id: cid, ...over })
  const channels: Channel[] = [
    ch('kick', 'Kick', samplerParams('builtin:kick'), 0, 'drums', { vol: 0.95 }),
    ch('snare', 'Snare', samplerParams('builtin:snare'), 1, 'drums', { vol: 0.94 }),
    ch('clap', 'Clap', samplerParams('builtin:clap'), 6, 'drums', { vol: 0.8 }),
    ch('hat', 'Hat', samplerParams('builtin:hat'), 2, 'drums', { vol: 0.8, pan: 0.15 }),
    ch('ohat', 'Open hat', samplerParams('builtin:openhat'), 4, 'drums', { vol: 0.72, pan: -0.15 }),
    ch('wob', 'Wobble', { ...SYNTH_PRESETS['Wobble bass'], cutoff: 420, lfoAmt: 40, drive: 0.65 }, 3, 'bass', { vol: 0.74 }),
    ch('growl', 'Growl', { ...SYNTH_PRESETS.Growl, cutoff: 700 }, 4, 'bass', { vol: 0.62 }),
    ch('sub', 'Sub', { ...SYNTH_PRESETS['Sub bass'], sub: 0.3 }, 0, 'bass', { vol: 0.95 }),
    ch('pad', 'Pad', synthParams({ ...SYNTH_PRESETS['Wide pad'], cutoff: 2600, lfoAmt: 5 }), 7, 'synths', { vol: 0.56 }),
    ch('chop', 'Vocal chops', samplerParams('v-chop', { keys: 'slices', gate: true, env: { a: 0.002, d: 0.1, s: 1, r: 0.06 } }), 5, 'vocals', { vol: 0.82 }),
    ch('choir', 'Vocal keys', samplerParams('builtin:voxah', { keys: 'stretch', gate: true, env: { a: 0.02, d: 0.2, s: 0.8, r: 0.2 } }), 5, 'vocals', { vol: 0.56 }),
  ]
  const pat = (pid: string, name: string, len: number, color: string, notes: Record<string, Note[]>): Pattern => ({ id: pid, name, len, color, notes })
  // G#m  E  B  F#
  const roots = [32, 28, 35, 30]
  const chords = [[56, 59, 63, 66], [52, 59, 64, 68], [54, 59, 63, 66], [54, 58, 61, 66]]
  const long = (r: number, i: number) => note(i * 4, r < 30 ? r + 12 : r, 3.9, 0.9)
  const patterns: Pattern[] = [
    pat('p-drop', 'Drop drums', 8, COLORS[0], {
      kick: steps('x......x........ x.....x...x.....'), snare: [note(2, 60, 0.25, 1), note(6, 60, 0.25, 1)], clap: [note(2, 60, 0.25, 0.8), note(6, 60, 0.25, 0.8)],
      hat: steps('x.xox.xox.xox.xo x.xox.xox.xoxoxo', 60, 0.7), ohat: [note(3.5, 60), note(7.5, 60)],
    }),
    pat('p-pad', 'Pad chords', 16, COLORS[7], { pad: chords.flatMap((c, i) => c.map((k) => note(i * 4, k, 3.95, 0.7))) }),
    pat('p-tick', 'Intro hats', 4, COLORS[2], { hat: steps('..x...x...x..xo.', 60, 0.6), clap: [note(2, 60, 0.25, 0.5)] }),
    pat('p-build', 'Build drums', 16, COLORS[6], {
      kick: [0, 4, 8, 10, 12, 13, 14, 15].map((b) => note(b, 60)),
      snare: [...Array.from({ length: 8 }, (_, i) => note(i, 60, 0.25, 0.4 + i * 0.02)), ...Array.from({ length: 8 }, (_, i) => note(8 + i / 2, 60, 0.25, 0.55 + i * 0.02)), ...Array.from({ length: 12 }, (_, i) => note(12 + i / 4, 60, 0.25, 0.65 + i * 0.025))],
    }),
    pat('p-bass', 'Drop bass', 16, COLORS[3], {
      wob: [note(0, 32, 1.45, 1), note(1.75, 32, 0.25, 0.8), note(2.5, 32, 1.4, 0.95), note(4, 40, 1.45, 1), note(6, 40, 1.75, 0.9), note(8, 35, 1.45, 1), note(9.75, 35, 0.25, 0.8), note(10.5, 35, 1.4, 0.95), note(12, 30, 1.45, 1)],
      growl: [note(5.5, 40, 0.45, 1), note(13.5, 30, 0.45, 1), note(14, 42, 0.45, 1), note(14.5, 30, 0.45, 1), note(15, 42, 0.95, 1)],
      sub: roots.map(long),
    }),
    pat('p-chop', 'Chops', 16, COLORS[5], {
      chop: [note(0, 60, 0.5, 1), note(0.75, 60, 0.25, 0.8), note(1.5, 61, 0.5), note(3, 62, 0.75), note(4, 63, 0.5, 1), note(4.75, 63, 0.25, 0.8), note(5, 63, 0.25, 0.7), note(7, 61, 0.75), note(8, 60, 0.5, 1), note(8.75, 62, 0.25, 0.8), note(9.5, 62, 0.5), note(11, 64, 0.9), note(12, 61, 0.25), note(12.25, 61, 0.25), note(12.5, 61, 0.25), note(12.75, 61, 0.25), note(13, 60, 0.75, 1), note(15, 64, 0.9)],
    }),
    pat('p-keys', 'Vocal keys', 16, COLORS[5], {
      choir: [note(0, 63, 1.4), note(1.5, 66, 0.9), note(3, 68, 0.9), note(4, 68, 1.9), note(6.5, 64, 1.2), note(8, 66, 1.4), note(9.5, 63, 0.9), note(11, 59, 0.9), note(12, 61, 1.9), note(14.5, 58, 1.2)],
    }),
  ]
  const FX = { voxVerb: 'fx-voxverb', synFilter: 'fx-synfilter', drumFilter: 'fx-drumfilter' }
  const tracks = [
    { ...newTrack('Master', 'master'), fx: [makeFx(id(), 'eq', { high: 4 }), makeFx(id(), 'limiter', { gain: 3 })] },
    { ...newTrack('Drums', 'drums'), vol: 0.86, fx: [makeFx(id(), 'compressor', { threshold: -16, ratio: 3, attack: 0.02, makeup: 3 }), makeFx(FX.drumFilter, 'filter', { type: 1, cutoff: 30, res: 0 })] },
    { ...newTrack('Bass', 'bass'), vol: 0.8, fx: [makeFx(id(), 'sidechain', { amount: 0.75, release: 0.5 }, 'kick')] },
    { ...newTrack('Vocals', 'vocals'), vol: 0.84, fx: [makeFx(id(), 'filter', { type: 1, cutoff: 160, res: 0 }), makeFx(id(), 'compressor', { threshold: -22, ratio: 3, makeup: 5 }), makeFx(id(), 'delay', { time: 5, feedback: 0.35, mix: 0.18 }), makeFx(FX.voxVerb, 'reverb', { decay: 2.8, mix: 0.25 })] },
    { ...newTrack('Synths', 'synths'), vol: 0.72, fx: [makeFx(id(), 'chorus', { mix: 0.4 }), makeFx(FX.synFilter, 'filter', { cutoff: 1400, res: 2 }), makeFx(id(), 'sidechain', { amount: 0.6, release: 0.6 }, 'kick'), makeFx(id(), 'reverb', { decay: 4, mix: 0.3 })] },
    { ...newTrack('FX', 'fx'), vol: 0.7, fx: [makeFx(id(), 'reverb', { decay: 3, mix: 0.2 })] },
  ]
  const P = (row: number, start: number, len: number, patternId: string): Clip => ({ id: id(), kind: 'pattern', row, start, len, patternId, offset: 0 })
  const A = (row: number, start: number, len: number, soundId: string, track = 'vocals', over: Partial<Extract<Clip, { kind: 'audio' }>> = {}): Clip => ({ id: id(), kind: 'audio', row, start, len, soundId, offset: 0, stretch: 1, semitones: 0, vol: 0.8, track, ...over })
  const auto = (row: number, start: number, len: number, target: AutoTarget, points: [number, number][]): AutoClip => ({ id: id(), kind: 'auto', row, start, len, target, points: points.map(([t, v]) => ({ t, v })) })
  const clips: Clip[] = [
    // intro 0-32, build 32-64, drop 64-128, outro 128-144
    P(0, 16, 16, 'p-tick'), P(0, 32, 16, 'p-tick'), P(0, 48, 16, 'p-build'), P(0, 64, 64, 'p-drop'),
    P(1, 64, 64, 'p-bass'),
    P(2, 0, 144, 'p-pad'),
    A(3, 0, 8, 'v-line'), A(3, 8, 8, 'v-line', 'vocals', { semitones: -5 }), A(3, 16, 8, 'v-line'), A(3, 24, 8, 'v-line', 'vocals', { semitones: 3 }), A(3, 32, 8, 'v-line'), A(3, 40, 8, 'v-line'), A(3, 128, 16, 'v-deep'),
    P(4, 48, 12, 'p-chop'), P(4, 64, 32, 'p-chop'), P(4, 96, 32, 'p-chop'),
    P(5, 32, 32, 'p-keys'), P(5, 96, 32, 'p-keys'),
    A(6, 60, 4, 'v-suck'), A(6, 76, 4, 'v-dive'), A(6, 92, 4, 'v-suck'), A(6, 108, 4, 'v-dive'), A(6, 124, 4, 'v-dive'),
    A(7, 64, 1.4, 'v-hey', 'vocals', { vol: 0.7 }), A(7, 80, 1.4, 'v-hey', 'vocals', { vol: 0.7 }), A(7, 96, 1.4, 'v-hey', 'vocals', { vol: 0.7 }), A(7, 112, 1.4, 'v-hey', 'vocals', { vol: 0.7 }),
    A(8, 32, 32, 'fx-rise', 'fx'), A(8, 64, 6.25, 'builtin:impact', 'fx'), A(8, 128, 6.25, 'builtin:impact', 'fx'),
    auto(9, 0, 64, { kind: 'fx', id: FX.synFilter, param: 'cutoff' }, [[0, norm('filter', 'cutoff', 700)], [0.5, norm('filter', 'cutoff', 1600)], [1, norm('filter', 'cutoff', 12000)]]),
    auto(9, 64, 64, { kind: 'fx', id: FX.synFilter, param: 'cutoff' }, [[0, norm('filter', 'cutoff', 4000)], [1, norm('filter', 'cutoff', 9000)]]),
    auto(10, 48, 16, { kind: 'fx', id: FX.voxVerb, param: 'mix' }, [[0, 0.25], [0.97, 0.75], [1, 0.16]]),
    auto(10, 128, 16, { kind: 'fx', id: FX.voxVerb, param: 'mix' }, [[0, 0.3], [1, 0.6]]),
    auto(11, 48, 16, { kind: 'fx', id: FX.drumFilter, param: 'cutoff' }, [[0, 0], [0.98, norm('filter', 'cutoff', 700)], [1, 0]]),
  ]
  const names = ['Drums', 'Bass', 'Pad', 'Vocal', 'Chops', 'Vocal keys', 'Bends', 'Shouts', 'Effects', 'Synth filter', 'Vocal reverb', 'Drum filter']
  return { ...base, name: 'Corner Pocket', bpm: BPM, scale: { root: 8, name: 'Minor' }, channels, patterns, sounds: [...sounds, ...builtinSounds()], tracks, clips, rows: names.map((name) => ({ name, mute: false })) }
}
