/** Project -> Web Audio graph. The same class plays live and renders exports. */
import type { AutoTarget, Channel, Fx, MixTrack, Project, Sound } from '../state/types'
import { createFx, move, type FxNode, type Move } from './effects'
import { FX_DEFS, fromNorm, PAN_DEF, VOL_DEF } from './effects/defs'
import { playSampler, playSynth, type NoteOn, type Voice } from './instruments'
import { slideBeats } from './instruments/envelope'
import { bank } from './bank'
import { targetKey, type PlayEvent } from './scheduler'

/** seconds of fade at the edges of audio clips */
const FADE = 0.004
/** seconds between two notes that still count as touching */
const TOUCH = 0.004
const taper = (v: number) => v * v * 1.25 // 80 % sits near unity

class Strip {
  input: GainNode; gain: GainNode; pan: StereoPannerNode; gate: GainNode; meter: AnalyserNode | null = null
  fx = new Map<string, { node: FxNode; params: Record<string, number> }>()
  private chain = ''
  constructor(private ctx: BaseAudioContext, withMeter: boolean) {
    this.input = ctx.createGain(); this.gain = ctx.createGain(); this.pan = ctx.createStereoPanner(); this.gate = ctx.createGain()
    this.input.connect(this.gain).connect(this.pan).connect(this.gate)
    if (withMeter) { this.meter = new AnalyserNode(ctx, { fftSize: 1024 }); this.gate.connect(this.meter) }
  }
  syncFx(list: Fx[], bpm: number, skip: (key: string) => boolean) {
    const on = list.filter((f) => f.on), chain = on.map((f) => f.id).join()
    if (chain !== this.chain) {
      this.input.disconnect()
      for (const f of this.fx.values()) f.node.output.disconnect()
      for (const [id, f] of this.fx) if (!on.some((x) => x.id === id)) { f.node.dispose(); this.fx.delete(id) }
      let tail: AudioNode = this.input
      for (const f of on) {
        let made = this.fx.get(f.id)
        if (!made) this.fx.set(f.id, (made = { node: createFx(this.ctx, f, bpm), params: f.params }))
        tail.connect(made.node.input)
        tail = made.node.output
      }
      tail.connect(this.gain)
      this.chain = chain
    }
    for (const f of on) {
      const made = this.fx.get(f.id)!
      if (made.params === f.params) continue
      for (const k of Object.keys(f.params)) if (f.params[k] !== made.params[k] && !skip(targetKey({ kind: 'fx', id: f.id, param: k }))) made.node.set(k, f.params[k], this.ctx.currentTime, 'live')
      made.params = f.params
    }
  }
  dispose() {
    for (const f of this.fx.values()) f.node.dispose()
    for (const n of [this.input, this.gain, this.pan, this.gate]) n.disconnect()
  }
}

export class Graph {
  private channels = new Map<string, Strip & { to?: string }>()
  private tracks = new Map<string, Strip>()
  private last = new Map<string, number>()
  private automated = new Set<string>()
  private sounds = new Map<string, Sound>()
  private chans = new Map<string, Channel>()
  private duckers = new Map<string, FxNode[]>()
  private bpm = 120
  voices = new Set<Voice>()
  project!: Project

  constructor(public ctx: BaseAudioContext, project: Project, private live: boolean) { this.sync(project, 'anchor') }

  private put(key: string, p: AudioParam, v: number, how: Move) {
    if (this.last.get(key) === v || this.automated.has(key)) return
    this.last.set(key, v)
    move(p, v, this.ctx.currentTime, how)
  }

  sync(p: Project, how: Move = 'live') {
    if (this.project === p) return
    this.project = p
    this.sounds = new Map(p.sounds.map((s) => [s.id, s]))
    this.chans = new Map(p.channels.map((c) => [c.id, c]))
    const skip = (k: string) => this.automated.has(k)

    for (const [id, s] of this.tracks) if (!p.tracks.some((t) => t.id === id)) { s.dispose(); this.tracks.delete(id) }
    const solo = p.tracks.some((t, i) => i > 0 && t.solo)
    p.tracks.forEach((t: MixTrack, i) => {
      let s = this.tracks.get(t.id)
      if (!s) {
        this.tracks.set(t.id, (s = new Strip(this.ctx, this.live)))
        s.gate.connect(i === 0 ? this.ctx.destination : this.tracks.get(p.tracks[0].id)!.input)
      }
      s.syncFx(t.fx, p.bpm, skip)
      this.put(`track:${t.id}:vol`, s.gain.gain, taper(t.vol), how)
      this.put(`track:${t.id}:pan`, s.pan.pan, t.pan, how)
      this.put(`track:${t.id}:gate`, s.gate.gain, t.mute || (solo && i > 0 && !t.solo) ? 0 : 1, how)
    })
    if (p.bpm !== this.bpm) { this.bpm = p.bpm; for (const s of this.tracks.values()) for (const f of s.fx.values()) f.node.tempo?.(p.bpm) }

    for (const [id, s] of this.channels) if (!this.chans.has(id)) { s.dispose(); this.channels.delete(id) }
    const chSolo = p.channels.some((c) => c.solo)
    for (const c of p.channels) {
      let s = this.channels.get(c.id)
      if (!s) { this.channels.set(c.id, (s = new Strip(this.ctx, false))); s.syncFx([], p.bpm, skip); s.input.connect(s.gain) }
      if (s.to !== c.track) { s.gate.disconnect(); s.gate.connect(this.trackIn(c.track)); s.to = c.track }
      this.put(`channel:${c.id}:vol`, s.gain.gain, taper(c.vol), how)
      this.put(`channel:${c.id}:pan`, s.pan.pan, c.pan, how)
      this.put(`channel:${c.id}:gate`, s.gate.gain, c.mute || (chSolo && !c.solo) ? 0 : 1, how)
    }
    this.duckers.clear()
    for (const t of p.tracks) for (const f of t.fx) if (f.type === 'sidechain' && f.on && f.source) {
      const n = this.tracks.get(t.id)!.fx.get(f.id)
      if (n) this.duckers.set(f.source, [...(this.duckers.get(f.source) ?? []), n.node])
    }
  }
  private trackIn(id: string): AudioNode { return (this.tracks.get(id) ?? this.tracks.get(this.project.tracks[0].id)!).input }
  meter(id: string) { return this.tracks.get(id)?.meter ?? null }
  masterOut(): AudioNode { return this.tracks.get(this.project.tracks[0].id)!.gate }

  private keep(v: Voice | null): Voice | null {
    if (v) { this.voices.add(v); void v.ended.then(() => this.voices.delete(v)) }
    return v
  }
  note(channelId: string, n: NoteOn): Voice | null {
    const c = this.chans.get(channelId), s = this.channels.get(channelId)
    if (!c || !s) return null
    if (c.inst.kind === 'synth') {
      if (!c.inst.glide) return this.keep(playSynth(this.ctx, s.input, c.inst, n))
      // Legato: a note that touches or overlaps an earlier one slides from it, and takes over if that one ends here.
      const near = (this.slides.get(channelId) ?? []).filter((x) => x.end >= n.when - TOUCH)
      const last = Math.max(...near.map((x) => x.start).filter((t) => t < n.when - 1e-6))
      const prev = near.filter((x) => x.start === last).sort((a, b) => Math.abs(a.pitch - n.pitch) - Math.abs(b.pitch - n.pitch))[0]
      if (prev && prev.end <= n.when + TOUCH) prev.voice.handOver?.()
      const voice = playSynth(this.ctx, s.input, c.inst, { ...n, from: prev?.pitch })
      this.slides.set(channelId, [...near, { pitch: n.pitch, start: n.when, end: n.dur === null ? Infinity : n.when + n.dur, voice }])
      return this.keep(voice)
    }
    const sound = c.inst.soundId ? this.sounds.get(c.inst.soundId) : undefined
    return sound ? this.keep(playSampler(this.ctx, s.input, c.inst, sound, n)) : null
  }

  /** Schedules one event at context time `t`. `cut` limits audio clips at a loop end (in beats). */
  play(e: PlayEvent, t: number, cut = Infinity) {
    const spb = 60 / this.bpm
    if (e.type === 'note') {
      const c = this.chans.get(e.channelId)
      const silent = c && (c.mute || (this.project.channels.some((x) => x.solo) && !c.solo))
      if (!silent) for (const d of this.duckers.get(e.channelId) ?? []) d.duck!(t, this.bpm, e.len * spb, e.late > 0)
      this.note(e.channelId, { pitch: e.pitch, vel: e.vel, when: t, dur: Math.max(0.01, e.len * spb), late: e.late * spb, bpm: this.bpm, slide: e.slide, slideTime: slideBeats(e.fade) * spb, fade: (e.fade ?? 0) * spb })
      return
    }
    const { clip } = e, sound = this.sounds.get(clip.soundId)
    if (!sound) return
    const x = { ratio: clip.stretch, semitones: clip.semitones }
    const begin = (buf: AudioBuffer) => {
      const now = this.live ? this.ctx.currentTime : 0
      const slip = Math.max(0, now + 0.005 - t) // rendered after its start time: come in late, in sync
      const offset = (clip.offset + e.late) * spb + slip
      // Fades run past the end of the clip, so back-to-back clips cross-fade instead of dipping.
      const dur = Math.min(Math.min(e.len, cut) * spb - slip + FADE, buf.duration - offset)
      if (dur <= 0.005) return
      const src = new AudioBufferSourceNode(this.ctx, { buffer: buf }), g = new GainNode(this.ctx, { gain: 0 })
      const at = t + slip, vol = taper(clip.vol)
      src.connect(g).connect(this.trackIn(clip.track))
      if (offset > 0.001) { g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + FADE) } else g.gain.setValueAtTime(vol, at)
      g.gain.setValueAtTime(vol, Math.max(at + FADE, at + dur - FADE)); g.gain.linearRampToValueAtTime(0, at + dur)
      src.start(at, offset, dur)
      let finish: () => void = () => {}
      const ended = new Promise<void>((r) => (finish = r))
      src.onended = () => { src.disconnect(); g.disconnect(); finish() }
      this.keep({ ended, release() {}, kill: (k) => { g.gain.cancelScheduledValues(k); g.gain.setTargetAtTime(0, k, 0.004); src.stop(k + 0.03) } })
    }
    const ready = bank.peek(sound, x)
    if (ready) begin(ready)
    else if (this.live) { const run = this.run; void bank.render(sound, x).then((b) => { if (run === this.run) begin(b) }, () => {}) }
  }
  private run = 0
  private slides = new Map<string, { pitch: number; start: number; end: number; voice: Voice }[]>()

  private paramsOf(t: AutoTarget): { params: AudioParam[]; set: (norm: number, time: number, how: Move) => void } | null {
    if (t.kind === 'fx') {
      for (const tr of this.project.tracks) {
        const f = tr.fx.find((x) => x.id === t.id), n = this.tracks.get(tr.id)?.fx.get(t.id)
        const def = f && FX_DEFS[f.type].params.find((d) => d.key === t.param)
        if (f && n && def) return { params: n.node.params(t.param), set: (v, time, how) => n.node.set(t.param, fromNorm(def, v), time, how) }
      }
      return null
    }
    const s = (t.kind === 'track' ? this.tracks : this.channels).get(t.id)
    if (!s) return null
    return t.param === 'vol' ? { params: [s.gain.gain], set: (v, time, how) => move(s.gain.gain, taper(fromNorm(VOL_DEF, v)), time, how) }
      : { params: [s.pan.pan], set: (v, time, how) => move(s.pan.pan, fromNorm(PAN_DEF, v), time, how) }
  }
  automate(t: AutoTarget, norm: number, time: number, jump: boolean) {
    const key = targetKey(t), dest = this.paramsOf(t)
    if (!dest) return
    dest.set(norm, time, jump || !this.automated.has(key) ? 'anchor' : 'ramp')
    this.automated.add(key)
  }

  /** Stops everything and returns automated controls to their knob positions. */
  stop() {
    this.run++
    this.slides.clear()
    const now = this.ctx.currentTime
    for (const v of this.voices) v.kill(now)
    this.voices.clear()
    for (const nodes of this.duckers.values()) for (const n of nodes) for (const p of n.params('duck')) { p.cancelScheduledValues(now); p.setTargetAtTime(1, now, 0.01) }
    const p = this.project
    for (const key of this.automated) {
      const [kind, id, param] = key.split(':')
      const target = { kind, id, param } as AutoTarget
      const dest = this.paramsOf(target)
      if (!dest) continue
      for (const a of dest.params) a.cancelScheduledValues(now)
      if (kind === 'fx') {
        for (const t of p.tracks) { const f = t.fx.find((x) => x.id === id); if (f) this.tracks.get(t.id)!.fx.get(id)?.node.set(param, f.params[param], now, 'live') }
      } else {
        const src = (kind === 'track' ? p.tracks : p.channels).find((x) => x.id === id)
        if (src) dest.params.forEach((a) => a.setTargetAtTime(param === 'vol' ? taper(src.vol) : src.pan, now, 0.012))
        if (src) this.last.set(key, param === 'vol' ? taper(src.vol) : src.pan)
      }
    }
    this.automated.clear()
  }
}
