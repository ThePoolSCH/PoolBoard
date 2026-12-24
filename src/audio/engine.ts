/** Live transport: look-ahead scheduling, live notes, previews, recording. */
import type { Project, Sound } from '../state/types'
import { bank } from './bank'
import { Graph } from './graph'
import type { Voice } from './instruments'
import { NO_EXTRA, type Extra } from './renderEdit'
import { automationAt, collect, positionAt, segments, songEnd, type PlayMode } from './scheduler'
import { loadWorklets } from './worklets'

export const SAMPLE_RATE = 44100
const LOOKAHEAD = 0.14
export const AUTO_GRID = 1 / 16

class Engine {
  ctx: AudioContext | null = null
  graph: Graph | null = null
  playing = false
  private project!: Project
  private mode: PlayMode = { kind: 'song' }
  private start = 0
  private anchorAbs = 0
  private anchorTime = 0
  private nextAbs = 0
  private bpm = 120
  private timer: Worker | null = null
  /** keeps prepared renders alive while playing, whatever the cache evicts */
  held: AudioBuffer[] = []
  private preview: { src: AudioBufferSourceNode; t0: number; offset: number; id: string } | null = null
  private starting = 0
  onStop: () => void = () => {}

  /** Must be called from a user gesture the first time. */
  async init(): Promise<Graph> {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' })
      // Timers in background tabs are throttled; a worker's are not.
      const code = 'let t;onmessage=e=>{clearInterval(t);if(e.data)t=setInterval(()=>postMessage(0),25)}'
      this.timer = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
      this.timer.onmessage = () => this.tick()
    }
    await loadWorklets(this.ctx)
    if (this.ctx.state !== 'running') await this.ctx.resume()
    this.graph ??= new Graph(this.ctx, this.project, true)
    return this.graph
  }
  setProject(p: Project) { this.project = p; this.graph?.sync(p) }

  private loop(): { start: number; end: number } | null {
    const m = this.mode
    if (m.kind === 'song') return this.project.loop
    const pat = this.project.patterns.find((x) => x.id === m.patternId)
    return pat ? { start: 0, end: pat.len } : null
  }

  async play(mode: PlayMode, from: number) {
    const token = ++this.starting
    this.halt()
    this.mode = mode
    this.start = from // before any await, so the playhead never shows the previous start
    const graph = await this.init()
    this.held = await bank.prepare(this.project)
    if (token !== this.starting) return
    this.bpm = this.project.bpm
    this.anchorAbs = this.nextAbs = 0
    this.anchorTime = graph.ctx.currentTime + 0.06
    this.playing = true
    this.timer!.postMessage(1)
    this.tick()
  }
  private halt() {
    if (this.playing) this.timer!.postMessage(0)
    this.playing = false
    this.graph?.stop()
    this.held = []
  }
  stop() { this.starting++; this.halt(); this.onStop() }

  /** Current song beat, for the playhead. */
  position(): number {
    if (!this.playing || !this.ctx) return this.start
    const heard = this.ctx.currentTime - (this.ctx.outputLatency || 0)
    return positionAt(Math.max(0, this.anchorAbs + ((heard - this.anchorTime) * this.bpm) / 60), this.start, this.loop())
  }

  private tick() {
    const g = this.graph
    if (!this.playing || !g) return
    if (this.project.bpm !== this.bpm) {
      // Everything before nextAbs is already scheduled at the old tempo; bend from there on.
      this.anchorTime += ((this.nextAbs - this.anchorAbs) * 60) / this.bpm
      this.anchorAbs = this.nextAbs
      this.bpm = this.project.bpm
    }
    const spb = 60 / this.bpm, now = g.ctx.currentTime
    const time = (abs: number) => this.anchorTime + (abs - this.anchorAbs) * spb
    // After a long stall (sleep, debugger) resume from now instead of firing a burst.
    if (time(this.nextAbs) < now - 0.3) { this.anchorTime += now - time(this.nextAbs) + 0.05 }
    const horizon = this.anchorAbs + (now + LOOKAHEAD - this.anchorTime) / spb
    if (horizon <= this.nextAbs) return
    const loop = this.loop()
    for (const s of segments(this.nextAbs, horizon, this.start, loop)) {
      if (this.mode.kind === 'song') {
        const step = (b: number, jump: boolean) => { for (const a of automationAt(this.project, b).values()) g.automate(a.target, a.value, time(s.abs + b - s.from), jump) }
        if (s.jump) step(s.from, true)
        for (let b = Math.floor(s.from / AUTO_GRID + 1 - 1e-6) * AUTO_GRID; b < s.to - 1e-6; b += AUTO_GRID) step(b, false)
      }
      for (const e of collect(this.project, this.mode, s.from, s.to, s.jump)) g.play(e, Math.max(now, time(s.abs + e.beat - s.from)), loop && s.from < loop.end ? loop.end - e.beat : Infinity)
    }
    this.nextAbs = horizon
    if (this.mode.kind === 'song' && !loop && this.start + this.nextAbs > songEnd(this.project) + 2 / spb) this.stop()
  }

  /** Plays a key now; call release() on the returned voice. */
  async noteOn(channelId: string, pitch: number, vel = 0.85, dur: number | null = null): Promise<Voice | null> {
    const g = await this.init()
    const c = this.project.channels.find((x) => x.id === channelId)
    if (c?.inst.kind === 'sampler') {
      const inst = c.inst, s = this.project.sounds.find((x) => x.id === inst.soundId)
      if (s && bank.sample(s.sampleId)) await bank.render(s, inst.keys === 'stretch' ? { ratio: 1, semitones: pitch - s.root } : NO_EXTRA).catch(() => {})
    }
    return g.note(channelId, { pitch, vel, when: g.ctx.currentTime + 0.003, dur, bpm: this.project.bpm })
  }

  /** Auditions a sound outside the song. Range in output seconds. */
  async previewSound(s: Sound, x: Extra = NO_EXTRA, from = 0, to?: number) {
    const g = await this.init()
    this.stopPreview()
    const buf = await bank.render(s, x)
    this.stopPreview()
    const src = new AudioBufferSourceNode(g.ctx, { buffer: buf }), gain = new GainNode(g.ctx, { gain: 0.8 })
    src.connect(gain).connect(g.masterOut())
    const t0 = g.ctx.currentTime + 0.01
    src.start(t0, from, to === undefined ? undefined : Math.max(0.01, to - from))
    const me = { src, t0, offset: from, id: s.id }
    this.preview = me
    src.onended = () => { gain.disconnect(); if (this.preview === me) this.preview = null }
  }
  stopPreview() { this.preview?.src.stop(); this.preview = null }
  /** Output seconds into the running preview of a sound, or null. */
  previewTime(soundId: string): number | null {
    return this.preview?.id === soundId ? this.preview.offset + Math.max(0, this.ctx!.currentTime - this.preview.t0) : null
  }

  peak(trackId: string): number {
    const a = this.graph?.meter(trackId)
    if (!a) return 0
    const d = new Float32Array(a.fftSize)
    a.getFloatTimeDomainData(d)
    let p = 0
    for (const v of d) p = Math.max(p, Math.abs(v))
    return p
  }

  /** Records the microphone, unprocessed. Resolve by calling the returned stop(). */
  async record(onLevel: (v: number) => void): Promise<{ stop(): Promise<AudioBuffer | null> }> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot record here. Recording needs HTTPS or localhost.')
    await this.init()
    const ctx = this.ctx!
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
    const src = ctx.createMediaStreamSource(stream), rec = new AudioWorkletNode(ctx, 'pb-recorder', { numberOfOutputs: 1 })
    const chunks: Float32Array[][] = []
    rec.port.onmessage = (e: MessageEvent<Float32Array[]>) => {
      chunks.push(e.data)
      if (chunks.length % 8 === 0) onLevel(e.data[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0))
    }
    const mute = new GainNode(ctx, { gain: 0 })
    src.connect(rec).connect(mute).connect(ctx.destination)
    return {
      stop: async () => {
        rec.port.postMessage(0)
        src.disconnect(); rec.disconnect(); mute.disconnect()
        stream.getTracks().forEach((t) => t.stop())
        const len = chunks.reduce((n, c) => n + c[0].length, 0)
        if (!len) return null
        const nc = Math.min(...chunks.map((c) => c.length))
        const buf = new AudioBuffer({ numberOfChannels: nc, length: len, sampleRate: ctx.sampleRate })
        let at = 0
        for (const c of chunks) { for (let k = 0; k < nc; k++) buf.copyToChannel(c[k] as Float32Array<ArrayBuffer>, k, at); at += c[0].length }
        return buf
      },
    }
  }
}
export const engine = new Engine()
