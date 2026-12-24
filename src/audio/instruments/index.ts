import type { Adsr, SamplerParams, Sound, SynthParams } from '../../state/types'
import { rng } from '../builtins'
import { bank } from '../bank'
import { outFraction } from '../renderEdit'
import { envelope, letGo, slideCurve } from './envelope'

export interface Voice {
  /** note-off for held (live) notes */
  release(): void
  /** hard stop with a short declick */
  kill(t: number): void
  ended: Promise<void>
  /** the next note takes over from this one: shortens the release so they do not blur together */
  handOver?(): void
}
/** Times in seconds. `from`: pitch to glide from. `slide`: semitones off at the start, gone after `slideTime`. */
export interface NoteOn { pitch: number; vel: number; when: number; dur: number | null; late?: number; bpm: number; from?: number; slide?: number; slideTime?: number; fade?: number }
const withFade = (e: Adsr, fade = 0) => (fade > e.a ? { ...e, a: fade } : e)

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
  let natural = span / rate - late
  const bend = n.slide && n.slideTime && late < n.slideTime ? { time: n.slideTime - late, rates: slideCurve(n.slide, late / n.slideTime).map((st) => rate * 2 ** (st / 12)) } : null
  // Sliding changes the speed, so the sound runs out earlier or later.
  if (bend) natural += bend.time * (1 - bend.rates.reduce((a, b) => a + b, 0) / bend.rates.length / rate)
  if (!looping && natural <= 0.002) { src.disconnect(); amp.disconnect(); return null }
  const start = n.when
  if (bend) src.playbackRate.setValueCurveAtTime(bend.rates as Float32Array<ArrayBuffer>, start, bend.time)
  const env = withFade(p.env, n.fade)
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

/** release of a note when the next one continues it, in seconds */
const HAND_OVER = 0.02
const VIBRATO_HZ = 5.4, VIBRATO_FROM = 0.2, VIBRATO_GROWS = 0.3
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

  const pitched = sources.filter((s) => s instanceof OscillatorNode)
  let lfo: OscillatorNode | null = null
  if (p.lfoAmt > 0) {
    const rate = n.bpm / 60 / p.lfoRate
    lfo = osc(p.lfoShape, rate)
    const depth = add(new GainNode(ctx, { gain: p.lfoAmt * 100 }))
    lfo.connect(depth); depth.connect(f1.detune); depth.connect(f2.detune)
  }
  const off = n.dur === null ? null : start + n.dur, env = withFade(p.env, n.fade)
  if (p.envAmt) for (const f of [f1, f2]) envelope(f.detune, p.fenv, 0, p.envAmt * 100, start, off, late)
  envelope(amp.gain, env, 0, n.vel, start, off, late)
  if (n.slide && n.slideTime && late < n.slideTime) {
    const curve = slideCurve(n.slide, late / n.slideTime)
    for (const o of pitched) { const to = o.detune.value; o.detune.setValueCurveAtTime(curve.map((st) => to + st * 100) as Float32Array<ArrayBuffer>, start, n.slideTime - late) }
  } else if (p.glide && n.from !== undefined && n.from !== n.pitch && late < p.glide) for (const o of pitched) {
    const to = o.detune.value
    o.detune.setValueAtTime(to + (n.from - n.pitch) * 100 * (1 - late / p.glide), start)
    o.detune.linearRampToValueAtTime(to, start + p.glide - late)
  }
  if (p.vibrato && (n.dur === null || n.dur + late > VIBRATO_FROM)) {
    // Like a singer: a held note starts straight and begins to waver.
    const depth = add(new GainNode(ctx, { gain: 0 })), t = (s: number) => start + Math.max(0, s - late)
    osc('sine', VIBRATO_HZ).connect(depth)
    for (const o of pitched) depth.connect(o.detune)
    depth.gain.setValueAtTime(p.vibrato * Math.min(1, Math.max(0, (late - VIBRATO_FROM) / VIBRATO_GROWS)), t(VIBRATO_FROM))
    depth.gain.linearRampToValueAtTime(p.vibrato, t(VIBRATO_FROM + VIBRATO_GROWS) + 0.001)
  }
  for (const s of sources) { s.start(start); if (off !== null) s.stop(off + p.env.r + 0.02) }
  const voice = track(ctx, amp, sources, nodes, () => {
    const now = ctx.currentTime
    letGo(amp.gain, env, 0, n.vel, start, now)
    for (const s of sources) s.stop(now + env.r + 0.02)
  })
  if (off !== null && env.r > HAND_OVER) voice.handOver = () => {
    if (ctx.currentTime >= off) return
    amp.gain.cancelScheduledValues(off + 0.0005) // keeps the level reached at `off`
    amp.gain.linearRampToValueAtTime(0, off + HAND_OVER)
  }
  return voice
}
