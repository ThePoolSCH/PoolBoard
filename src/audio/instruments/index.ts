import type { SamplerParams, Sound, SynthParams } from '../../state/types'
import { rng } from '../builtins'
import { bank } from '../bank'
import { outFraction } from '../renderEdit'
import { envelope, letGo } from './envelope'

export interface Voice {
  /** note-off for held (live) notes */
  release(): void
  /** hard stop with a short declick */
  kill(t: number): void
  ended: Promise<void>
}
export interface NoteOn { pitch: number; vel: number; when: number; dur: number | null; late?: number; bpm: number; from?: number }

function track(ctx: BaseAudioContext, amp: GainNode, sources: AudioScheduledSourceNode[], nodes: AudioNode[], release: () => void): Voice {
  let left = sources.length
  let done: () => void = () => {}
  const ended = new Promise<void>((r) => (done = r))
  for (const s of sources) s.onended = () => { if (--left === 0) { for (const n of [amp, ...sources, ...nodes]) n.disconnect(); done() } }
  return {
    release, ended,
    kill(t) {
      const now = Math.max(t, ctx.currentTime)
      amp.gain.cancelScheduledValues(now)
      amp.gain.setTargetAtTime(0, now, 0.004)
      for (const s of sources) s.stop(now + 0.03)
    },
  }
}

/** Slice n of a sound as [start, end] fractions of the rendered audio. */
export function sliceRange(sound: Sound, n: number): [number, number] {
  const marks = [0, ...[...sound.slices].sort((a, b) => a - b), 1]
  const i = Math.max(0, Math.min(marks.length - 2, n))
  return [outFraction(sound.edit, marks[i]), outFraction(sound.edit, marks[i + 1])]
}
export const SLICE_BASE = 60

export function playSampler(ctx: BaseAudioContext, dest: AudioNode, p: SamplerParams, sound: Sound, n: NoteOn): Voice | null {
  let rate = 2 ** ((n.pitch - sound.root) / 12)
  let buf: AudioBuffer | undefined
  let from = 0, to = 1
  if (p.keys === 'stretch') {
    const x = { ratio: 1, semitones: n.pitch - sound.root }
    buf = bank.peek(sound, x)
    if (buf) rate = 1
    else void bank.render(sound, x).catch(() => {}) // until it is ready, fall back to resampling
  } else if (p.keys === 'slices') {
    rate = 1
    const i = n.pitch - SLICE_BASE
    if (i < 0 || i > sound.slices.length) return null
    ;[from, to] = sliceRange(sound, i)
  }
  buf ??= bank.peek(sound)
  if (!buf) { void bank.render(sound).catch(() => {}); return null }

  const t0 = from * buf.duration, span = (to - from) * buf.duration, late = n.late ?? 0
  const src = new AudioBufferSourceNode(ctx, { buffer: buf, playbackRate: rate }), amp = ctx.createGain()
  src.connect(amp).connect(dest)
  const looping = p.loop && p.gate
  if (looping) { src.loop = true; src.loopStart = t0; src.loopEnd = t0 + span }
  const natural = span / rate - late
  if (!looping && natural <= 0.002) { src.disconnect(); amp.disconnect(); return null }
  const start = n.when
  const env = p.env
  const off = !p.gate ? null : n.dur === null ? null : start + (looping ? n.dur : Math.min(n.dur, natural))
  envelope(amp.gain, env, 0, n.vel, start, off, late)
  if (p.keys === 'slices' && !looping) {
    // Slices end mid-wave: fade the last few ms unless the envelope already released.
    const end = start + natural
    if (off === null || off + env.r > end) { amp.gain.setValueAtTime(n.vel * env.s, Math.max(start + 0.001, end - 0.004)); amp.gain.linearRampToValueAtTime(0, end) }
  }
  src.start(start, t0 + ((late * rate) % Math.max(span, 1e-6)))
  if (off !== null) src.stop(off + env.r + 0.02)
  else if (!looping) src.stop(start + natural)
  return track(ctx, amp, [src], [], () => {
    if (!p.gate) return
    const now = ctx.currentTime
    letGo(amp.gain, env, 0, n.vel, start, now)
    src.stop(now + env.r + 0.02)
  })
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>()
function noise(ctx: BaseAudioContext) {
  let b = noiseCache.get(ctx)
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = b.getChannelData(0), n = rng(77)
    for (let i = 0; i < d.length; i++) d[i] = n()
    noiseCache.set(ctx, b)
  }
  return b
}
const driveCurves = new Map<number, Float32Array<ArrayBuffer>>()
function driveCurve(d: number) {
  const k = Math.round(d * 50)
  let c = driveCurves.get(k)
  if (!c) {
    c = new Float32Array(4097)
    const g = 1 + (k / 50) ** 2 * 40
    for (let i = 0; i < c.length; i++) { const x = (i / 2048 - 1) * 4; c[i] = (Math.tanh(x * g) / Math.tanh(g)) * (1 - 0.3 * (k / 50)) }
    driveCurves.set(k, c)
  }
  return c
}

export function playSynth(ctx: BaseAudioContext, dest: AudioNode, p: SynthParams, n: NoteOn): Voice {
  const hz = 440 * 2 ** ((n.pitch - 69) / 12), late = n.late ?? 0, start = n.when
  const amp = ctx.createGain(), f1 = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: p.cutoff, Q: p.res }), f2 = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: p.cutoff, Q: 0 })
  const sources: AudioScheduledSourceNode[] = [], nodes: AudioNode[] = [f1, f2]
  const add = <T extends AudioNode>(x: T) => { nodes.push(x); return x }
  const osc = (type: Wave_, f: number, detune = 0) => { const o = new OscillatorNode(ctx, { type, frequency: f, detune }); sources.push(o); return o }
  type Wave_ = OscillatorType
  const count = Math.max(1, Math.round(p.unison)), level = 0.32 / Math.sqrt(count)
  const o2 = p.mix2 > 0 || p.fm > 0 ? osc(p.wave2, hz * 2 ** p.octave2, p.detune * 0.4) : null
  const fm = o2 && p.fm > 0 ? add(new GainNode(ctx, { gain: p.fm * p.fm * hz * 8 })) : null
  if (o2 && fm) o2.connect(fm)
  for (let i = 0; i < count; i++) {
    const spread = count > 1 ? (i / (count - 1)) * 2 - 1 : 0
    const o = osc(p.wave, hz, spread * p.detune), g = add(new GainNode(ctx, { gain: level * (1 - p.mix2 * 0.5) }))
    fm?.connect(o.frequency)
    if (count > 1) o.connect(g).connect(add(new StereoPannerNode(ctx, { pan: spread * 0.6 }))).connect(f1)
    else o.connect(g).connect(f1)
  }
  if (o2 && p.mix2 > 0) o2.connect(add(new GainNode(ctx, { gain: 0.32 * p.mix2 }))).connect(f1)
  if (p.noise > 0) {
    const s = new AudioBufferSourceNode(ctx, { buffer: noise(ctx), loop: true })
    sources.push(s)
    s.connect(add(new GainNode(ctx, { gain: p.noise * 0.3 }))).connect(f1)
  }
  f1.connect(f2)
  let tail: AudioNode = f2
  if (p.drive > 0) {
    const pre = add(new GainNode(ctx, { gain: 0.25 })), sh = add(new WaveShaperNode(ctx, { curve: driveCurve(p.drive), oversample: '2x' })), post = add(new GainNode(ctx, { gain: 0.6 }))
    tail = f2.connect(pre).connect(sh).connect(post)
  }
  tail.connect(amp)
  if (p.sub > 0) osc('sine', hz / (hz > 90 ? 2 : 1)).connect(add(new GainNode(ctx, { gain: p.sub * 0.5 }))).connect(amp)
  amp.connect(dest)

  let lfo: OscillatorNode | null = null
  if (p.lfoAmt > 0) {
    const rate = n.bpm / 60 / p.lfoRate
    lfo = osc(p.lfoShape, rate)
    const depth = add(new GainNode(ctx, { gain: p.lfoAmt * 100 }))
    lfo.connect(depth); depth.connect(f1.detune); depth.connect(f2.detune)
  }
  const off = n.dur === null ? null : start + n.dur
  if (p.envAmt) for (const f of [f1, f2]) envelope(f.detune, p.fenv, 0, p.envAmt * 100, start, off, late)
  envelope(amp.gain, p.env, 0, n.vel, start, off, late)
  if (p.glide && n.from !== undefined && n.from !== n.pitch && late < p.glide) for (const o of sources) if (o instanceof OscillatorNode && o !== lfo) {
    const to = o.detune.value
    o.detune.setValueAtTime(to + (n.from - n.pitch) * 100 * (1 - late / p.glide), start)
    o.detune.linearRampToValueAtTime(to, start + p.glide - late)
  }
  for (const s of sources) { s.start(start); if (off !== null) s.stop(off + p.env.r + 0.02) }
  return track(ctx, amp, sources, nodes, () => {
    const now = ctx.currentTime
    letGo(amp.gain, p.env, 0, n.vel, start, now)
    for (const s of sources) s.stop(now + p.env.r + 0.02)
  })
}
