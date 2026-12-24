import type { Fx } from '../../state/types'
import { DIVISIONS } from './defs'
import { rng } from '../builtins'

/** How a value reaches an AudioParam: now (smoothed), as an anchor, or as the end of a ramp. */
export type Move = 'live' | 'anchor' | 'ramp'
export function move(p: AudioParam, v: number, t: number, how: Move) {
  if (how === 'live') p.setTargetAtTime(v, t, 0.012)
  else if (how === 'anchor') p.setValueAtTime(v, t)
  else p.linearRampToValueAtTime(v, t)
}

export interface FxNode {
  input: AudioNode; output: AudioNode
  set(key: string, v: number, t: number, how: Move): void
  /** AudioParams touched by `set(key)`, so automation can be cancelled */
  params(key: string): AudioParam[]
  tempo?(bpm: number): void
  /** `dur`: seconds the note lasts. `late`: it began earlier and is only being picked up now. */
  duck?(t: number, bpm: number, dur: number, late: boolean): void
  dispose(): void
}
const dB = (v: number) => 10 ** (v / 20)

type Target = [AudioParam, (v: number) => number]
/** Builds an FxNode from a table of param -> AudioParams plus handlers for the rest. */
function node(input: AudioNode, output: AudioNode, table: Record<string, Target[]>, other: Record<string, (v: number) => void> = {}, all: AudioNode[] = []): FxNode {
  return {
    input, output,
    set(key, v, t, how) {
      for (const [p, map] of table[key] ?? []) move(p, map(v), t, how)
      other[key]?.(v)
    },
    params: (key) => (table[key] ?? []).map((x) => x[0]),
    dispose() {
      for (const n of [input, output, ...all]) { n.disconnect(); if (n instanceof OscillatorNode) n.stop() }
    },
  }
}
const id = (v: number) => v

function wetDry(ctx: BaseAudioContext) {
  const input = ctx.createGain(), output = ctx.createGain(), wet = ctx.createGain(), dry = ctx.createGain()
  wet.connect(output); dry.connect(output)
  // Up to half way the dry signal stays at full level, which suits sends-as-inserts.
  const mix: Target[] = [[wet.gain, (m) => Math.min(1, m * 2)], [dry.gain, (m) => Math.min(1, (1 - m) * 2)]]
  return { input, output, wet, dry, mix }
}

const SHAPE_RANGE = 64
function shaper(type: number): Float32Array<ArrayBuffer> {
  const n = 16385, c = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * SHAPE_RANGE
    c[i] = type === 0 ? Math.tanh(x + 0.15 * Math.tanh(x) ** 2) : type === 1 ? Math.max(-1, Math.min(1, x)) : (2 / Math.PI) * Math.asin(Math.sin((x * Math.PI) / 2))
  }
  return c
}

/** Exponentially decaying stereo noise whose highs die first. */
function impulse(ctx: BaseAudioContext, decay: number, damp: number): AudioBuffer {
  const len = Math.round(ctx.sampleRate * Math.min(10, decay)), b = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const x = b.getChannelData(c), n = rng(101 + c)
    let lp = 0
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate
      const cut = (18000 - 13000 * damp) * Math.exp((-t / decay) * 3.2 * damp) + 250
      lp += (1 - Math.exp((-2 * Math.PI * cut) / ctx.sampleRate)) * (n() - lp)
      x[i] = lp * Math.exp((-6.9 * t) / decay) * Math.min(1, t / 0.004)
    }
  }
  return b
}

export function createFx(ctx: BaseAudioContext, fx: Fx, bpm: number): FxNode {
  const p = fx.params
  let made: FxNode
  switch (fx.type) {
    case 'eq': {
      const low = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 160 }), mid = new BiquadFilterNode(ctx, { type: 'peaking', Q: 0.9 })
      const high = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 5000 })
      low.connect(mid).connect(high)
      made = node(low, high, { low: [[low.gain, id]], mid: [[mid.gain, id]], freq: [[mid.frequency, id]], high: [[high.gain, id]] }, {}, [mid])
      break
    }
    case 'filter': {
      const a = ctx.createBiquadFilter(), b = ctx.createBiquadFilter()
      a.connect(b)
      const max = ctx.sampleRate / 2 - 100
      const hz = (v: number) => Math.min(max, v)
      made = node(a, b, { cutoff: [[a.frequency, hz], [b.frequency, hz]], res: [[a.Q, id], [b.Q, (v) => v * 0.25]] },
        { type: (v) => { a.type = b.type = (['lowpass', 'highpass', 'bandpass'] as const)[v] ?? 'lowpass' } })
      break
    }
    case 'distortion': {
      const w = wetDry(ctx), pre = ctx.createGain(), sh = ctx.createWaveShaper(), tone = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0 }), level = ctx.createGain()
      // Oversampling delays the signal, so the dry path goes through a matching linear shaper.
      const dpre = new GainNode(ctx, { gain: 1 / 16 }), dsh = new WaveShaperNode(ctx, { curve: new Float32Array([-1, 0, 1]), oversample: '4x' }), dpost = new GainNode(ctx, { gain: 16 })
      sh.oversample = '4x'
      w.input.connect(pre).connect(sh).connect(tone).connect(level).connect(w.wet)
      w.input.connect(dpre).connect(dsh).connect(dpost).connect(w.dry)
      made = node(w.input, w.output, { drive: [[pre.gain, (v) => dB(v) / SHAPE_RANGE]], tone: [[tone.frequency, id]], level: [[level.gain, dB]], mix: w.mix },
        { type: (v) => { sh.curve = null; sh.curve = shaper(v) } }, [pre, sh, tone, level, dpre, dsh, dpost, w.wet, w.dry])
      break
    }
    case 'crusher': {
      const w = wetDry(ctx), c = new AudioWorkletNode(ctx, 'pb-crusher')
      w.input.connect(c).connect(w.wet); w.input.connect(w.dry)
      made = node(w.input, w.output, { bits: [[c.parameters.get('bits')!, id]], down: [[c.parameters.get('down')!, id]], mix: w.mix }, {}, [c, w.wet, w.dry])
      break
    }
    case 'chorus': {
      const w = wetDry(ctx), lfo = ctx.createOscillator(), merge = ctx.createChannelMerger(2)
      const lines = [1, -1].map((sign, i) => {
        const d = new DelayNode(ctx, { maxDelayTime: 0.1, delayTime: 0.014 + i * 0.003 }), g = ctx.createGain()
        w.input.connect(d); lfo.connect(g).connect(d.delayTime); d.connect(merge, 0, i)
        return { d, g, sign }
      })
      merge.connect(w.wet); w.input.connect(w.dry); lfo.start()
      made = node(w.input, w.output, { rate: [[lfo.frequency, id]], depth: lines.map((l) => [l.g.gain, (v: number) => l.sign * v * 0.006]), mix: w.mix }, {}, [lfo, merge, w.wet, w.dry, ...lines.flatMap((l) => [l.d, l.g])])
      break
    }
    case 'delay': {
      const w = wetDry(ctx), split = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit' })
      const l = new DelayNode(ctx, { maxDelayTime: 8 }), r = new DelayNode(ctx, { maxDelayTime: 8 }), merge = ctx.createChannelMerger(2)
      const tl = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0 }), tr = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0 })
      const cross = [ctx.createGain(), ctx.createGain()], self = [ctx.createGain(), ctx.createGain()], inR = ctx.createGain()
      w.input.connect(split); split.connect(l); split.connect(inR).connect(r)
      l.connect(tl); r.connect(tr); tl.connect(merge, 0, 0); tr.connect(merge, 0, 1); merge.connect(w.wet); w.input.connect(w.dry)
      tl.connect(cross[0]).connect(r); tr.connect(cross[1]).connect(l); tl.connect(self[0]).connect(l); tr.connect(self[1]).connect(r)
      let time = p.time, beat = 60 / bpm, pong = p.pingpong
      const retime = () => { const s = Math.min(7.9, DIVISIONS[Math.round(time)] * beat); l.delayTime.value = s; r.delayTime.value = s }
      made = node(w.input, w.output, {
        feedback: [[cross[0].gain, (v) => (pong ? v : 0)], [cross[1].gain, (v) => (pong ? v : 0)], [self[0].gain, (v) => (pong ? 0 : v)], [self[1].gain, (v) => (pong ? 0 : v)]],
        tone: [[tl.frequency, id], [tr.frequency, id]], mix: w.mix,
      }, { time: (v) => { time = v; retime() }, pingpong: (v) => { pong = v; inR.gain.value = v ? 0 : 1 } }, [split, l, r, merge, tl, tr, inR, ...cross, ...self, w.wet, w.dry])
      const set = made.set
      made.set = (k, v, t, how) => { set(k, v, t, how); if (k === 'pingpong') set('feedback', fbk, t, 'live'); if (k === 'feedback') fbk = v }
      let fbk = p.feedback
      made.tempo = (b) => { beat = 60 / b; retime() }
      break
    }
    case 'reverb': {
      const w = wetDry(ctx), pre = new DelayNode(ctx, { maxDelayTime: 0.5 }), hp = new BiquadFilterNode(ctx, { type: 'highpass', Q: 0 }), conv = ctx.createConvolver(), level = new GainNode(ctx, { gain: 2 })
      w.input.connect(pre).connect(hp).connect(conv).connect(level).connect(w.wet); w.input.connect(w.dry)
      let { decay, damp } = p, dirty = false
      const build = () => { conv.buffer = impulse(ctx, decay, damp) }
      const later = () => { if (!dirty) { dirty = true; setTimeout(() => { dirty = false; build() }, 60) } }
      build()
      made = node(w.input, w.output, { pre: [[pre.delayTime, id]], lowcut: [[hp.frequency, id]], mix: w.mix },
        { decay: (v) => { if (v !== decay) { decay = v; later() } }, damp: (v) => { if (v !== damp) { damp = v; later() } } }, [pre, hp, conv, level, w.wet, w.dry])
      break
    }
    case 'compressor': {
      const c = new DynamicsCompressorNode(ctx, { knee: 0 }), out = ctx.createGain()
      c.connect(out)
      // Browsers add hidden makeup of (gain at 0 dBFS)^-0.6; undo it so the knob means what it says.
      let thr = p.threshold, ratio = p.ratio, makeup = p.makeup
      const level = () => dB(makeup + 0.6 * (thr - thr / ratio))
      made = node(c, out, { threshold: [[c.threshold, id]], ratio: [[c.ratio, id]], attack: [[c.attack, id]], release: [[c.release, id]], makeup: [[out.gain, () => level()]] })
      const set = made.set
      made.set = (k, v, t, how) => {
        if (k === 'threshold') thr = v
        if (k === 'ratio') ratio = v
        if (k === 'makeup') makeup = v
        set(k, v, t, how)
        if (k === 'threshold' || k === 'ratio') set('makeup', makeup, t, how)
      }
      const params = made.params
      made.params = (k) => (k === 'threshold' ? [...params(k), out.gain] : params(k))
      break
    }
    case 'sidechain': {
      const g = ctx.createGain()
      let { amount, release, attack = 0.003, hold = 0 } = p // older projects lack the last two
      made = node(g, g, {}, { amount: (v) => { amount = v }, release: (v) => { release = v }, attack: (v) => { attack = v }, hold: (v) => { hold = v } })
      made.duck = (t, b, dur, late) => {
        if (late && !hold) return
        const rel = (release * 60) / b, down = attack > 0.003 ? attack / 3 : 0.003
        g.gain.cancelScheduledValues(t) // a return still pending from the previous note
        g.gain.setTargetAtTime(1 - amount, t, down)
        g.gain.setTargetAtTime(1, t + (hold ? Math.max(dur, attack) : 0.03 + attack - 0.003 + rel * 0.15), rel / 3)
      }
      made.params = (k) => (k === 'duck' ? [g.gain] : [])
      break
    }
    case 'limiter': {
      const l = new AudioWorkletNode(ctx, 'pb-limiter', { outputChannelCount: [2] })
      const at = (k: string) => l.parameters.get(k)!
      made = node(l, l, { gain: [[at('gain'), id]], ceiling: [[at('ceiling'), id]], release: [[at('release'), id]] })
      break
    }
  }
  // Start at the exact values: no smoothing on creation.
  const order = Object.keys(p).sort((a, b) => Number(b === 'pingpong') - Number(a === 'pingpong'))
  for (const k of order) made.set(k, p[k], ctx.currentTime, 'anchor')
  return made
}
