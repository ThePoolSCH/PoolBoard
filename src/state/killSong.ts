/**
 * The default song: an instrumental remake of "In for the Kill" (La Roux, Skrillex remix) with synthesised sounds only.
 * Written by Elly Jackson and Ben Langmaid, remixed by Skrillex. The sung melody is played by a synth.
 * 145 BPM, G# minor, half-time. Bars have 16 steps; positions below are steps inside a bar.
 */
import type { Channel, Clip, Note, Pattern, Project, Sound } from './types'
import { builtinSounds, COLORS, emptyProject, newChannel, newSound, newTrack, NOTE_NAMES, samplerParams, synthParams } from './defaults'
import { makeFx } from '../audio/effects/defs'
import { SONG_BPM, SONG_PREFIX, songSound } from '../audio/songInfo'

/** Sung melody by bar: step:note:length. */
const MELODY: Record<number, string> = {
  0: '7.5:C#5:1',
  1: '5:C#5:1.5 6.5:B4:1 8:D#5:1 9:C#5:1.5 10.5:B4:2.5 14.5:C#5:1 15.5:C#5:2.5',
  2: '2:C#5:5.5',
  3: '8.5:C#5:2 10.5:D#5:6.5',
  4: '1:C#5:1 2:C#5:3 9:C#5:7',
  5: '2:B4:1.5 3.5:C#5:1.5 5:B4:3.5 8.5:C#5:5 13.5:B4:4',
  6: '1.5:C#5:2 3.5:G#4:4',
  8: '14:C#5:5.5',
  9: '3.5:C#5:2.5 6:B4:1.5 7.5:C#5:4 11.5:B4:1 12.5:C#5:1 13.5:D#5:1 14.5:C#5:4.5',
  10: '3:B4:1.5 4.5:G#4:2',
  11: '8:A#4:1.5 9.5:B4:1.5 11:D#5:5.5',
  12: '0.5:C#5:1 3.5:C#5:1.5 10:C#5:6.5',
  13: '2.5:B4:2 4.5:C#5:1.5 6:B4:2 8:C#5:2.5 10.5:B4:3 13.5:C#5:2 15.5:A#4:2',
  14: '1.5:G#4:2',
  16: '9.5:C#5:1 10.5:C#5:2 13:C#5:1.5 14.5:C#5:7',
  17: '6:A#4:2 8:C#5:7.5 15.5:D#5:2',
  18: '1.5:C#5:3 4.5:C#5:2 6.5:B4:2',
  19: '8:C#5:1 9:C#5:2 11:D#5:2.5 15.5:D#5:1',
  20: '0.5:C#5:1.5 4:C#5:1 9.5:C#5:5.5 15:B4:1',
  21: '2:B4:2.5 4.5:C#5:1.5 6:B4:1 7.5:C#5:2.5 10:B4:3 13:C#5:3',
  22: '0:A#4:1 1:G#4:2.5',
  24: '10:D#5:1.5 11.5:C#5:8',
  25: '4.5:B4:2 6.5:C#5:3.5 10:B4:2 12:C#5:1.5 13.5:C#5:2 15.5:D#5:2.5',
  26: '2:C#5:2 4:C#5:2 6:B4:2 8:G#4:4',
  27: '8.5:C#5:2 10.5:D#5:5.5',
  28: '13:C#5:1.5',
  29: '0:C#5:2 2:B4:1 3:A#4:1.5 4.5:G#4:1 7.5:C#5:1.5 9:D#5:1 10:C#5:2.5 12.5:B4:2.5 15:C#5:2.5',
  30: '1.5:G#4:4.5',
  32: '3.5:G#3:2 5.5:D#5:3 8.5:F#4:3.5 8.5:D#5:4 12.5:F#4:3.5 12.5:E5:1 13.5:D#5:3',
  33: '0:G#4:2.5 0.5:E5:3 2.5:F#4:4.5 3.5:D#5:5 8.5:F#4:3.5 11.5:G#4:4.5 12:D#5:1.5 13.5:E5:2 15.5:D#5:4.5',
  34: '0:G#4:2 4:F#4:1 5:F#4:11 5:C#5:17',
  35: '0:F#4:5 6:C#5:2.5 8.5:B4:1.5 10:G#4:6.5',
  36: '0.5:E4:5 8:F#4:1 9:C#5:2 11:E5:1.5 12.5:D#5:4.5',
  37: '1:D#5:2.5 4:F#4:1 5:G#4:2 7:F#4:1.5 8.5:F#4:7.5 8.5:B4:8',
  38: '0.5:D#4:13.5 0.5:G#4:13.5',
  40: '14:F#4:1 15:A#4:1.5',
  41: '0.5:C#5:1 1.5:D#5:2 3.5:B4:10.5 14:C#5:1 15:B4:1.5',
  42: '0.5:G#4:8 14.5:E4:2.5',
  43: '1:D#5:1.5 2.5:G#4:1 3.5:G#4:4.5 8:B4:6 14:C#5:2',
  44: '0:C#5:2 2:B4:9.5 11.5:D#5:1 12.5:C#5:1 13.5:D#5:2.5',
  45: '0:C#5:2.5 2.5:G#4:6 8.5:B4:4 14:C#5:11',
  46: '9:C#4:1',
  47: '2:B4:2 4:C#5:2 6:B4:2 8:C#5:1.5 9.5:B4:1 10.5:A#4:1 11.5:B4:2.5 14:C#5:2',
  55: '2:B4:1.5 3.5:C#5:2.5 6:B4:2 8:C#5:1.5 9.5:B4:1 10.5:A#4:4',
  71: '2:B4:1.5 3.5:C#5:2.5 6:B4:2 8:C#5:1.5 9.5:B4:1 10.5:A#4:3 13.5:E4:3',
  87: '0:G#4:7.5 7.5:A#4:1.5 9:B4:1 11:C#5:1 12:B4:4',
  88: '9.5:C#5:2 11.5:C#5:2 13.5:C#5:12',
  89: '9.5:B4:2.5 12:C#5:3.5 15.5:D#5:5.5',
  90: '5:C#5:1.5 6.5:B4:2 8.5:G#4:3',
  91: '7.5:B4:1 8.5:C#5:2 10.5:D#5:6.5',
  92: '1:C#5:13 14:B4:2.5',
  93: '0.5:C#5:2 2.5:A#4:1.5 4:G#4:3 7:C#5:3 10:B4:1 11:C#5:5',
  94: '0:B4:1 1:B4:7.5',
  95: '7:B4:1',
  96: '9.5:C#5:3 12.5:C#5:2.5 15:C#5:7.5',
  97: '6.5:B4:1.5 8:C#5:2.5 12.5:C#5:1 13.5:D#5:5',
  98: '2.5:C#5:3.5 6:B4:2.5 8.5:G#4:3.5',
  99: '8.5:C#5:2 10.5:D#5:6.5',
  100: '1:C#5:13 14:B4:2.5',
  101: '0.5:C#5:1.5 2:B4:3 5:B3:1 6:B4:1.5 7.5:C#5:2 9.5:G#4:14',
  127: '2:B4:2 4:C#5:2 6:B4:1',
  143: '2:B4:1.5 3.5:C#5:2.5 6:B4:2 8:C#5:1.5 9.5:B4:1 10.5:A#4:1 11.5:B4:2 13.5:E4:2.5',
  159: '0:G#4:7.5 7.5:A#4:1.5 9:B4:1.5 11:C#5:1 12:B4:6.5',
  160: '2.5:G#4:2 4.5:B4:1.5 6:C#5:4.5 10.5:F#5:2 12.5:C#5:2 14.5:D#5:1.5',
}
/** Bars sung quietly, before the drums come back. */
const SOFT = new Set([32, 33, 34, 35, 36, 37, 38])
/** The sampled chant of the build and the drop: half a bar, repeated. */
const CHANT = '0:C#5:2.4 2.5:B4:1.9 4.5:G#4:3.3 8:C#5:2.4 10.5:B4:1.9 12.5:G#4:3.3'
const LEAD: string[] = [
  '0:B4:2 2:G#4:2 4:B4:2 6:C#5:4 10:F#5:2 12:C#5:2 14:D#5:2', '0:C#5:5', '4:B4:2 6:B4:4 10:C#5:2 12:G#4:2 14:B4:2',
  '0:D#5:6 6:F#5:2 8:B4:6 14:D#5:2', '0:C#5:6 6:D#5:2 8:C#5:4 12:B4:4', '0:G#4:2', '6:G#4:2 8:D#5:2 10:E5:2 12:F#5:4', '0:C#5:4 4:B4:2 6:D#5:2 8:C#5:3 11:B4:3 14:D#5:2',
]
const FALL = '0:G#5:4.2 4.2:A#4:3.7 '
/** Lead of the drop. */
const SCREAM: Record<string, string> = {
  half: '8:G#5:4.2 12.2:A#4:3.7', full: `${FALL}8:G#5:4.2 12.2:A#4:3.7`,
  whistle: '0.4:C#6:3.8:0.55 4.2:D#5:3.7:0.55 8.4:E6:3.8:0.55 12.2:F#5:3.8:0.55',
  run: '0:E6:1.8 2:D#6:0.8 3:D#6:0.8 4:B5:1.8 6:A5:0.8 7:A5:0.8 8:G#5:2.2 10.2:C#5:1.7 12:G#5:3.9',
}
/** A quick E2 right before the note makes the synth slide down into it. */
const DIVE = '0:E2:0.1 0.1:G#1', DIVE2 = '8:E2:0.1 8.1:G#1:7.8', SAG = '8:G#1:4.2:0.7 12.2:A#0:3.7:0.6'
const SUB: Record<string, string> = {
  a: '4.5:G#1:3.4:0.7 8:G#1:7.9', b: `${DIVE}:7.8 ${DIVE2}`, c: '1.5:G#1:3.4:0.85 5:G#1:3.9:0.5 9:G#1:6.9', d: '1:C#1:6.8:0.4 8.1:E1:7.7:0.5', d2: '1:C#1:6.8:0.5 8.1:E1:7.7:0.68',
  e: '3:G#1:2.8:0.5 6:E2:1.9 8.1:G#1:2.7 12:G#1:2.4', f: `${DIVE}:7.8 ${SAG}`, f2: `${DIVE}:5.8 ${SAG}`, g: '1.5:G#1:3.4:0.75 5:G#1:3.9:0.5 9:G#1:6.9',
  h: `0:G#1:4.2 4.2:A#0:1.7 6.1:E2:1.8 ${SAG}`, h2: `0:G#1:4.2 4.2:A#0:3.6:0.75 ${SAG}`, i: '3.9:G#1:3.9:0.8 8:G#1:6', i2: '3.9:G#1:3.9:0.8 9:G#1:5:0.6',
  j: '0:E2:1.9 2:D#2:1.9 4:B1:1.9:0.8 6:A1:1.9:0.7 8:G#1:2.2:0.75 10.2:C#1:1.7:0.7 12:G#1:3.9:0.75', k: `0:G#1:6.8 ${DIVE2}`, l: '1.5:G#1:4.3:0.75 6:E2:1.9 8.1:G#1:5.7',
  m: '1.5:G#1:3.4 5:G#1:2.8:0.5 8:E2:0.1 8.1:G#1:1.8 10:E2:0.1 10.1:G#1:5.7', n: '1:D#2:2.9 4:G#2:6.9:1 11:E2:0.9 12:G#2:3.9:1',
}
/** Which one-bar growl each drop bar plays, by the bar it was written for. */
const GROWLS: Record<number, number[]> = {
  56: [56, 57, 58, 59, 60, 61, 58, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 58, 75, 76, 77, 78, 79, 64, 65, 82, 83, 84, 85, 70, 87],
  128: [72, 73, 58, 131, 60, 77, 78, 135, 64, 65, 66, 139, 68, 69, 70, 143, 72, 73, 58, 147, 76, 77, 150, 151, 64, 65, 154, 155, 84, 157, 158, 159],
}
/** Drop bars 56-87: sub and lead. Bars 128-159 reuse them. */
const DROP: [sub: string, scream?: string][] = [
  ['a'], ['b'], ['c'], ['d', 'whistle'], ['e'], ['f', 'half'], ['g'], ['d'],
  ['h', 'full'], ['b'], ['i'], ['d', 'whistle'], ['h2', 'full'], ['j', 'run'], ['g'], ['d2'],
  ['a'], ['k'], ['c'], ['d', 'whistle'], ['l'], ['f2', 'half'], ['g'], ['d'],
  ['h', 'full'], ['b'], ['i2'], ['d'], ['h2', 'full'], ['j', 'run'], ['g'], ['d2'],
]
const DROP2: Record<number, [string, string?]> = { 1: ['k'], 4: ['e'], 5: ['f2', 'half'], 20: ['l'], 22: ['m'], 23: ['d'], 29: ['n'], 30: ['g'] }

/** Percussion of the build, one digit per step (0-9 is the loudness). */
const TICKS: Record<number, string> = {
  40: '2...2.2.2.2...2.', 41: '2.3.2.3.4.2.3...', 42: '2.2.3.3.3.2.2.3.', 43: '4.2.2.3.5.2.3.2.', 44: '4.2.3...3.5.3.3.', 45: '4.2.2.3.5.2.3...', 46: '2...............',
  48: '8.236.5.5.8.4.7.', 49: '6.654.6.9.2.5.6.', 50: '7.446.7.7.8.5.6.', 51: '6.875.9.9.2.6.9.', 52: '7.355.6.9.2.6.3.', 53: '6.347.919.2.6.51', 54: '6.4.5.535.415343',
}
const FILLS: Record<number, { k: string; s: string }> = {
  23: { k: '9..9.9.9..99..99', s: '........9...89..' }, 31: { k: '9...9..9..99....', s: '........98...999' }, 54: { k: '9...9...9...78787...9...9.9.9.9.', s: '.' },
  167: { k: '9..9.9.9..99..99', s: '........9...89..' }, 175: { k: '9..99.9..999....', s: '........9...8999' },
}

let n = 0
const id = () => `k${++n}`
const pitchOf = (s: string) => { const m = /^([A-G]#?)(-?\d)$/.exec(s)!; return NOTE_NAMES.indexOf(m[1]) + (Number(m[2]) + 1) * 12 }
/** "step:note:length:velocity ..." -> notes, `bar` bars into the pattern. */
const line = (s: string, bar = 0, vel = 0.85): Note[] => s.trim().split(/\s+/).map((t) => { const [a, p, l, v] = t.split(':'); return { id: id(), start: bar * 4 + Number(a) / 4, len: Number(l) / 4, pitch: pitchOf(p), vel: v ? Number(v) : vel } })
const digits = (s: string, bar = 0, scale = 1): Note[] => [...s].flatMap((c, i) => (c === '.' ? [] : [{ id: id(), start: bar * 4 + (i * 4) / s.length, len: 0.25, pitch: 60, vel: Math.min(1, (Number(c) / 9) * scale) }]))

export function killProject(): Project {
  n = 0
  const base = emptyProject()
  const used = new Set<string>()
  const snd = (key: string) => { used.add(key); return `song-${key}` }
  const synth = (cid: string, name: string, i: number, track: string, vol: number, p: Parameters<typeof synthParams>[0]): Channel => ({ ...newChannel(name, synthParams(p), i, track), id: cid, vol })
  const drum = (cid: string, name: string, key: string, i: number, vol = 0.894): Channel => ({ ...newChannel(name, samplerParams(snd(key)), i, 'drums'), id: cid, vol })
  const channels: Channel[] = [
    drum('kick', 'Kick', 'kick', 0), drum('snare', 'Snare', 'snare', 1), drum('kick2', 'Intro kick', 'kick2', 0), drum('snare2', 'Intro snare', 'snare2', 1), drum('tick', 'Tick', 'tick', 4), drum('tick2', 'Soft tick', 'tick2', 4),
    synth('sub', 'Sub', 3, 'bass', 0.894, { wave: 'sine', sub: 0.42, cutoff: 900, res: 0, glide: 0.39, env: { a: 0.008, d: 0.1, s: 1, r: 0.03 } }),
    synth('scream', 'Drop lead', 0, 'scream', 1.05, { wave: 'sawtooth', wave2: 'sine', mix2: 0.25, cutoff: 15000, res: 0, glide: 0.39, detune: 0, env: { a: 0.004, d: 0.1, s: 1, r: 0.03 } }),
    synth('pad', 'Pad', 7, 'pad', 0.56, { wave2: 'sawtooth', unison: 7, detune: 19, cutoff: 650, res: 0, env: { a: 0.11, d: 0.3, s: 0.95, r: 0.35 } }),
    synth('pad2', 'High pad', 7, 'pad2', 0.55, { wave2: 'sawtooth', mix2: 0.45, unison: 7, detune: 41, cutoff: 880, res: 0, env: { a: 0.05, d: 0.3, s: 0.95, r: 0.2 } }),
    synth('lead', 'Lead', 4, 'lead', 0.9, { wave: 'sawtooth', wave2: 'sawtooth', mix2: 0.3, octave2: 1, unison: 3, detune: 29, cutoff: 14000, res: 0, glide: 0.03, env: { a: 0.012, d: 0.1, s: 0.9, r: 0.05 } }),
    synth('voice', 'Melody', 5, 'melody', 1.13, { wave: 'sawtooth', wave2: 'triangle', mix2: 0.15, unison: 2, detune: 14, noise: 0.05, cutoff: 9000, res: 0, glide: 0.05, env: { a: 0.012, d: 0.2, s: 0.9, r: 0.07 } }),
  ]
  const patterns: Pattern[] = [], clips: Clip[] = [], sounds: Sound[] = []
  const pat = (pid: string, name: string, bars: number, color: string, notes: Record<string, Note[]>) => { patterns.push({ id: pid, name, len: bars * 4, color, notes }); return pid }
  const put = (row: number, patternId: string, bar: number, bars: number) => clips.push({ id: id(), kind: 'pattern', row, start: bar * 4, len: bars * 4, patternId, offset: 0 })
  const audio = (row: number, key: string, bar: number, track: string, vol = 0.894) => clips.push({ id: id(), kind: 'audio', row, start: bar * 4, len: 4, soundId: snd(key), offset: 0, stretch: 1, semitones: 0, vol, track })

  // Drums
  pat('intro', 'Intro beat', 1, COLORS[0], { kick2: digits('9...............'), snare2: digits('........9.......') })
  const introB = pat('introb', 'Intro snare', 1, COLORS[0], { snare2: digits('........9.......') })
  for (let b = 0; b < 15; b++) put(0, b % 2 ? introB : 'intro', b, 1)
  const one = pat('one', 'Kick once', 1, COLORS[0], { kick: digits('9...............') })
  for (const b of [15, 32, 55, 71, 96, 127, 143, 176]) put(0, one, b, 1)
  const beat = pat('beat', 'Half-time beat', 2, COLORS[0], { kick: [...digits('9.............9.'), ...digits('9...............', 1)], snare: [...digits('........9.......'), ...digits('........9.......', 1)] })
  for (const [b, len] of [[16, 7], [24, 7], [60, 11], [76, 12], [88, 8], [132, 11], [148, 12], [160, 7], [168, 7]]) put(0, beat, b, len)
  const drop = pat('dropbeat', 'Drop beat', 4, COLORS[0], { kick: ['9...9...........', '9...9...........', '9...............', '9...............'].flatMap((l, b) => digits(l, b)), snare: [0, 1, 2, 3].flatMap((b) => digits('........9.......', b)) })
  for (const b of [56, 72, 128, 144]) put(0, drop, b, 4)
  const four = pat('four', 'Build kicks', 1, COLORS[0], { kick: digits('9...9...9...9...') })
  put(0, four, 52, 2); put(0, four, 124, 2)
  for (const [b, f] of Object.entries(FILLS)) { const p = pat(`fill${b}`, `Fill, bar ${Number(b) + 1}`, 1, COLORS[0], { kick: digits(f.k), snare: digits(f.s, 0, 0.95) }); put(0, p, Number(b), 1); if (b === '54') put(0, p, 126, 1) }
  const soft = pat('ticks', 'Soft ticks', 8, COLORS[4], { tick2: [40, 41, 42, 43, 44, 45, 46].flatMap((b) => digits(TICKS[b], b - 40, 1.7)) })
  const hard = pat('ticks2', 'Build ticks', 8, COLORS[4], { tick: [48, 49, 50, 51, 52, 53, 54].flatMap((b) => digits(TICKS[b], b - 48)) })
  put(1, soft, 40, 8); put(1, hard, 48, 7); put(1, soft, 112, 8); put(1, hard, 120, 7)
  for (let b = 16; b < 176; b++) {
    const inDrop = (b >= 56 && b < 87) || (b >= 128 && b < 159)
    if (inDrop) audio(2, `d${b % 4}`, b, 'drums')
    else if ((b >= 16 && b < 31 && b !== 23) || (b >= 88 && b < 96) || (b >= 160 && b < 175 && b !== 167)) audio(2, `n${b % 2}`, b, 'drums', b < 24 ? 0.75 : 0.894)
  }

  // Bass: sub notes and growls
  const uses = [...DROP, ...Object.values(DROP2)], barOf = (at: number) => (at < DROP.length ? 57 + at : 129 + Number(Object.keys(DROP2)[at - DROP.length]))
  for (const [k, s] of Object.entries(SUB)) pat(`sub-${k}`, `Sub, bar ${barOf(uses.findIndex((u) => u[0] === k))}`, 1, COLORS[3], { sub: line(s, 0, 0.85) })
  for (const [k, s] of Object.entries(SCREAM)) pat(`scream-${k}`, `Drop lead, bar ${barOf(uses.findIndex((u) => u[1] === k))}`, 1, COLORS[0], { scream: line(s, 0, 1) })
  for (const at of [56, 128] as const) DROP.forEach((d, i) => {
    const [s, l] = (at === 128 && DROP2[i]) || d
    audio(4, `g${GROWLS[at][i]}`, at + i, 'bass', 0.92); put(3, `sub-${s}`, at + i, 1)
    if (l) put(5, `scream-${l}`, at + i, 1)
  })
  for (const [i, v] of [0.95, 0.6, 0.42, 0.62].entries()) { const p = pat(`rumble${i}`, `Rumble ${i + 1}`, 2, COLORS[3], { sub: line(`0:G#1:17.5:${v}`) }); put(3, p, 34 + i * 4, 2); put(3, p, 106 + i * 4, 2) }

  pat('roots', 'Low roots', 4, COLORS[3], { sub: line('0:E1:16 16:F#1:16 32:D#1:16 48:G#1:16'.replace(/:16/g, ':15.8'), 0, 0.13) })
  put(3, 'roots', 88, 16); put(3, 'roots', 160, 16)

  // Chords
  const chords = [[52, 56, 59], [54, 58, 61], [51, 54, 58], [51, 56, 59, 63]]
  pat('pad', 'Pad chords', 4, COLORS[7], { pad: chords.flatMap((c, i) => c.map((p): Note => ({ id: id(), start: i * 4, len: 4, pitch: p, vel: 0.8 }))) })
  const high = [[64, 68, 71, 76], [66, 70, 73, 78], [63, 66, 70, 73], [63, 68, 71, 75]]
  pat('pad2', 'High pad', 4, COLORS[7], { pad2: high.flatMap((c, i) => c.map((p, k): Note => ({ id: id(), start: i * 4, len: 4, pitch: p, vel: 0.8 }))) })
  put(9, 'pad2', 8, 24)
  put(6, 'pad', 0, 32); put(6, 'pad', 176, 8)
  for (let b = 32; b < 56; b++) for (const at of [b, b + 72]) audio(b < 55 ? 4 : 6, b < 55 ? `b${b}` : 't55', at, b < 55 ? 'bass' : 'chords')
  for (let b = 88; b < 104; b++) audio(6, `t${b}`, b, 'chords', 0.94)
  for (let b = 160; b < 176; b++) audio(6, `t${88 + (b % 8)}`, b, 'chords', 0.94)

  // Lead and melody
  pat('lead', 'Lead riff', 8, COLORS[4], { lead: LEAD.flatMap((s, b) => line(s, b)) })
  put(7, 'lead', 0, 32); put(7, 'lead', 176, 8)
  const sing = (pid: string, name: string, from: number, bars: number, at: number[]) => {
    const notes = Array.from({ length: bars }, (_, b) => MELODY[from + b]).flatMap((s, b) => (s ? line(s, b, SOFT.has(from + b) ? 0.48 : 0.85) : []))
    pat(pid, name, bars, COLORS[5], { voice: notes })
    for (const a of at) put(8, pid, a, bars)
  }
  sing('verse1', 'Verse 1', 0, 16, [0]); sing('verse2', 'Verse 2', 16, 16, [16]); sing('chorus', 'Chorus', 32, 16, [32, 104]); sing('hook', 'Hook', 55, 1, [55, 127]); sing('turn', 'Drop answer', 71, 1, [71, 143]); sing('turn2', 'Drop end', 87, 1, [87, 159]); sing('verse3', 'Verse 3', 88, 16, [88])
  pat('shout', 'Shout 1', 1, COLORS[5], { voice: line('3:D#5:4.9:1') }); pat('shout2', 'Shout 2', 1, COLORS[5], { voice: line('8:D#5:6.9:1') }); pat('shout3', 'Shout 3', 1, COLORS[5], { voice: line('8:D#5:3.9:1 12:F#5:3:1') })
  put(8, 'shout', 76, 1); put(8, 'shout', 148, 1); put(8, 'shout2', 82, 1); put(8, 'shout3', 154, 1)
  pat('chant', 'Chant', 1, COLORS[5], { voice: line(CHANT) })
  put(8, 'chant', 48, 7); put(8, 'chant', 120, 7)

  for (const key of used) { const s = songSound(key)!; sounds.push(newSound(s.name, SONG_PREFIX + key, { id: `song-${key}`, color: s.color, root: 60 })) }
  const unity = 0.894
  const tracks = [
    { ...newTrack('Master', 'master'), vol: unity, fx: [makeFx('k-limit', 'limiter', { gain: 0, ceiling: -0.3, release: 0.08 })] },
    ...['Drums', 'Bass', 'Chords'].map((t) => ({ ...newTrack(t, t.toLowerCase()), vol: unity })),
    { ...newTrack('Drop lead', 'scream'), vol: unity },
    { ...newTrack('Pad', 'pad'), vol: unity, fx: [makeFx('k-pad1', 'chorus', { mix: 0.9, depth: 0.11 }), makeFx('k-pad2', 'reverb', { decay: 2.3, mix: 0.7, lowcut: 120 })] },
    { ...newTrack('High pad', 'pad2'), vol: unity, fx: [makeFx('k-high1', 'chorus', { mix: 0.5, depth: 1 }), makeFx('k-high2', 'reverb', { decay: 2.3, mix: 0.21 }), makeFx('k-high3', 'sidechain', { amount: 0.8, release: 0.95 }, 'kick'), makeFx('k-high4', 'sidechain', { amount: 0.45, release: 1.05 }, 'snare')] },
    { ...newTrack('Lead', 'lead'), vol: unity, fx: [makeFx('k-lead', 'reverb', { decay: 2, damp: 0.88, mix: 0.63 })] },
    { ...newTrack('Melody', 'melody'), vol: unity, fx: [makeFx('k-eq', 'eq', { mid: 3, freq: 1500, low: -4 }), makeFx('k-delay', 'delay', { time: 5, feedback: 0.3, mix: 0.08, tone: 3000 }), makeFx('k-verb', 'reverb', { decay: 1.5, mix: 0.16 })] },
  ]
  const rows = ['Drums', 'Percussion', 'Hats', 'Sub', 'Growls', 'Drop lead', 'Chords', 'Lead', 'Melody', 'High pad', 'Track 11', 'Track 12'].map((name) => ({ name, mute: false }))
  return { ...base, name: 'In for the Kill (remake)', bpm: SONG_BPM, scale: { root: 8, name: 'Minor' }, channels, patterns: [...patterns].sort((a, b) => Number(b.id === 'beat') - Number(a.id === 'beat')), sounds: [...sounds, ...builtinSounds()], tracks, clips: clips.sort((a, b) => a.row - b.row || a.start - b.start), rows }
}
