import { describe, expect, it } from 'vitest'
import { dstToSrc, evalCurve, srcToDst } from '../src/audio/curves'
import { detectOnsets, detectRoot } from '../src/audio/analysis'
import { BUILTINS, BUILTIN_SR } from '../src/audio/builtins'
import { FX_DEFS, fromNorm, toNorm } from '../src/audio/effects/defs'
import { levelAt, slideAt, slideBeats, slideCurve } from '../src/audio/instruments/envelope'
import { outFraction, renderEdit } from '../src/audio/renderEdit'
import { decodeFloatWav, encodeWav } from '../src/audio/wav'
import { defaultEdit, emptyProject, patternLengths } from '../src/state/defaults'
import { emptyHistory, record, redo, undo } from '../src/state/history'
import { packProject, unpackProject } from '../src/storage/projectFile'

describe('curves', () => {
  it('interpolates and clamps', () => {
    const c = [{ t: 0.25, v: 0 }, { t: 0.75, v: 10 }]
    expect([0, 0.5, 1].map((t) => evalCurve(c, t))).toEqual([0, 5, 10])
  })
  it('warps are invertible and ignore crossing markers', () => {
    const w = [{ src: 0.5, dst: 0.7 }, { src: 0.6, dst: 0.4 }]
    for (const x of [0, 0.1, 0.5, 0.83, 1]) expect(dstToSrc(w, srcToDst(w, x))).toBeCloseTo(x, 9)
    expect(srcToDst(w, 0.5)).toBeCloseTo(0.7)
  })
})

describe('sound edits', () => {
  const tone = new Float32Array(22050).map((_, i) => 0.25 * Math.sin(i * 0.05))
  it('normalizes, drives and crushes without exceeding full scale', async () => {
    const [y] = await renderEdit([tone], 44100, defaultEdit({ normalize: true, drive: 1, crush: 0.6 }))
    expect(y.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeCloseTo(0.98, 2)
  })
  it('never touches the source', async () => {
    const copy = tone.slice()
    await renderEdit([tone], 44100, defaultEdit({ reverse: true, semitones: 5, ratio: 1.4, fadeOut: 0.2 }))
    expect(tone).toEqual(copy)
  })
  it('places slices in tape mode where they are heard', () => {
    const e = defaultEdit({ mode: 'tape', pitchCurve: [{ t: 0, v: 12 }, { t: 0.5, v: 12 }, { t: 0.5001, v: 0 }, { t: 1, v: 0 }] })
    expect(outFraction(e, 2 / 3)).toBeCloseTo(0.5, 2) // first half reads twice as fast
  })
})

describe('analysis', () => {
  it('finds the note of the factory vocal', () => {
    const b = BUILTINS.find((x) => x.id === 'builtin:voxah')!
    expect(Math.round(detectRoot([b.gen()], BUILTIN_SR)!)).toBe(68)
  })
  it('reports no note for noise', () => expect(detectRoot([BUILTINS.find((x) => x.id === 'builtin:hat')!.gen()], BUILTIN_SR)).toBeNull())
  it('finds the syllables of the factory vocal line', () => {
    const on = detectOnsets([BUILTINS.find((x) => x.id === 'builtin:vox')!.gen()], BUILTIN_SR, 0.5).map((f) => f * 3.9)
    for (const t of [0.68, 1.12, 1.92, 2.4]) expect(on.some((o) => Math.abs(o - t) < 0.05), `syllable at ${t}: ${on.map((x) => x.toFixed(2))}`).toBe(true)
    expect(on.length).toBeLessThan(9)
  })
})

it('every factory sound is audible, finite and within range', () => {
  for (const b of BUILTINS) {
    const x = b.gen(), p = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    expect(p, b.name).toBeGreaterThan(0.5); expect(p, b.name).toBeLessThanOrEqual(1)
  }
})

it('effect parameters survive the knob mapping', () => {
  for (const d of Object.values(FX_DEFS)) for (const p of d.params) expect(fromNorm(p, toNorm(p, p.def))).toBeCloseTo(p.def, 6)
})

it('envelope levels', () => {
  const e = { a: 0.1, d: 0.2, s: 0.5, r: 0.1 }
  expect([0, 0.05, 0.1, 0.2, 1].map((t) => +levelAt(e, t).toFixed(3))).toEqual([0, 0.5, 1, 0.75, 0.5])
})

it('slides start at their offset, settle on the note and can be picked up half way', () => {
  expect([0, 0.5, 1, 2].map((x) => slideAt(-4, x))).toEqual([-4, -1, -0, -0])
  const whole = [...slideCurve(-4)], rest = [...slideCurve(-4, 0.5)]
  expect([whole[0], whole.at(-1)! + 0, rest[0], rest.at(-1)! + 0]).toEqual([-4, 0, -1, 0])
  for (let i = 1; i < whole.length; i++) expect(whole[i]).toBeGreaterThan(whole[i - 1])
  expect([slideBeats(), slideBeats(0.1), slideBeats(0.7)]).toEqual([0.2, 0.2, 0.7])
})

it('undo history coalesces drags', () => {
  let h = emptyHistory<number>()
  h = record(h, 0, 'knob', 0); h = record(h, 1, 'knob', 100); h = record(h, 2, 'other', 200)
  expect(h.past).toEqual([0, 2])
  const [h2, v] = undo(h, 3)!
  expect(v).toBe(2)
  expect(redo(h2, v)![1]).toBe(3)
})

describe('files', () => {
  it('24-bit WAV has a correct header', () => {
    const w = encodeWav([new Float32Array([0, 1, -1]), new Float32Array(3)], 44100), v = new DataView(w.buffer)
    expect([v.getUint16(20, true), v.getUint16(22, true), v.getUint16(34, true), v.getUint32(40, true)]).toEqual([1, 2, 24, 18])
  })
  it('projects round-trip bit-exactly', () => {
    const p = emptyProject()
    const s = { id: 'abc', sampleRate: 48000, channels: [new Float32Array([0.1, -0.7, 0.33]), new Float32Array([0, 1, -1])] }
    const back = unpackProject(packProject(p, [s]))
    expect(back.project).toEqual(p)
    expect(back.samples).toEqual([s])
    expect(decodeFloatWav(encodeWav(s.channels, 48000, 'float32'))).toEqual({ channels: s.channels, sampleRate: 48000 })
  })
  it('rejects other files with a readable message', () => expect(() => unpackProject(new Uint8Array([1, 2, 3]))).toThrow(/not a PoolBoard project/))
})

it('the pattern length list always holds the current length', () => {
  expect(patternLengths(16)).toEqual([2, 4, 8, 16, 32])
  expect(patternLengths(64)).toEqual([2, 4, 8, 16, 32, 64])
})
