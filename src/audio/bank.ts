/** Owns decoded samples and the cache of rendered (stretched, pitched…) sounds. */
import type { Project, Sound } from '../state/types'
import { BUILTINS, BUILTIN_SR } from './builtins'
import { NO_EXTRA, stretchParams, trimRange, type Extra } from './renderEdit'
import { stretchedLength } from './stretchCore'
import type { RenderJob } from './render.worker'

const MAX_CACHE_BYTES = 500e6

export function toBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const b = new AudioBuffer({ numberOfChannels: channels.length, length: Math.max(1, channels[0].length), sampleRate })
  channels.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i))
  return b
}

const keyOf = (s: Sound, x: Extra) => `${s.sampleId}|${x.ratio.toFixed(5)}|${x.semitones.toFixed(3)}|${JSON.stringify(s.edit)}`

class Bank {
  private samples = new Map<string, AudioBuffer>()
  private cache = new Map<string, AudioBuffer>()
  private pending = new Map<string, Promise<AudioBuffer>>()
  private bytes = 0
  private workers: Worker[] = []
  private load: number[] = []
  private waiting = new Map<number, { ok: (c: Float32Array[]) => void; fail: (e: Error) => void; w: number }>()
  private nextId = 1
  /** notified whenever the number of renders in flight changes */
  onBusy: (n: number) => void = () => {}

  sample(id: string): AudioBuffer | undefined {
    let b = this.samples.get(id)
    if (!b && id.startsWith('builtin:')) {
      const def = BUILTINS.find((x) => x.id === id)
      if (def) this.samples.set(id, (b = toBuffer([def.gen()], BUILTIN_SR)))
    }
    return b
  }
  addSample(id: string, buffer: AudioBuffer) { this.samples.set(id, buffer) }
  clearSamples() { this.samples.clear(); this.cache.clear(); this.bytes = 0 }

  /** Duration in seconds the rendered sound will have, known before rendering. */
  duration(s: Sound, x: Extra = NO_EXTRA): number {
    const src = this.sample(s.sampleId)
    if (!src) return 0
    const [a, b] = trimRange(src.length, s.edit)
    return stretchedLength(b - a, stretchParams(s.edit, x)) / src.sampleRate
  }

  peek(s: Sound, x: Extra = NO_EXTRA): AudioBuffer | undefined {
    const k = keyOf(s, x), hit = this.cache.get(k)
    if (hit) { this.cache.delete(k); this.cache.set(k, hit) } // most recently used last
    return hit
  }

  render(s: Sound, x: Extra = NO_EXTRA): Promise<AudioBuffer> {
    const hit = this.peek(s, x)
    if (hit) return Promise.resolve(hit)
    const key = keyOf(s, x)
    const running = this.pending.get(key)
    if (running) return running
    const src = this.sample(s.sampleId)
    if (!src) return Promise.reject(new Error(`Missing audio for "${s.name}"`))
    const [a, b] = trimRange(src.length, s.edit)
    const channels = Array.from({ length: src.numberOfChannels }, (_, c) => src.getChannelData(c).slice(a, b))
    const job = this.post(channels, src.sampleRate, s, x).then((out) => {
      const buf = toBuffer(out, src.sampleRate)
      this.cache.set(key, buf)
      this.bytes += buf.length * buf.numberOfChannels * 4
      for (const [k, old] of this.cache) {
        if (this.bytes <= MAX_CACHE_BYTES || k === key) break
        this.cache.delete(k); this.bytes -= old.length * old.numberOfChannels * 4
      }
      return buf
    }).finally(() => { this.pending.delete(key); this.onBusy(this.pending.size) })
    this.pending.set(key, job)
    this.onBusy(this.pending.size)
    return job
  }

  private post(channels: Float32Array<ArrayBuffer>[], sampleRate: number, s: Sound, extra: Extra) {
    const max = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))
    let w = this.load.indexOf(Math.min(...this.load))
    if (w < 0 || (this.load[w] > 0 && this.workers.length < max)) {
      const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
      w = this.workers.push(worker) - 1
      this.load.push(0)
      worker.onmessage = ({ data }) => this.settle(data.id, data.out, data.error)
      worker.onerror = (e) => { for (const [id, j] of [...this.waiting]) if (j.w === w) this.settle(id, undefined, e.message || 'render worker failed') }
    }
    const id = this.nextId++
    this.load[w]++
    return new Promise<Float32Array[]>((ok, fail) => {
      this.waiting.set(id, { ok, fail, w })
      const job: RenderJob = { id, channels, sampleRate, edit: s.edit, extra }
      this.workers[w].postMessage(job, channels.map((c) => c.buffer))
    })
  }
  private settle(id: number, out?: Float32Array[], error?: string) {
    const j = this.waiting.get(id)
    if (!j) return
    this.waiting.delete(id)
    this.load[j.w]--
    if (out) j.ok(out); else j.fail(new Error(error))
  }

  /** Everything the project can trigger. Returned map keeps buffers alive during playback. */
  async prepare(p: Project): Promise<AudioBuffer[]> {
    const jobs: Promise<AudioBuffer>[] = []
    const sounds = new Map(p.sounds.map((s) => [s.id, s]))
    const usable = (id: string | null) => { const s = id ? sounds.get(id) : undefined; return s && this.sample(s.sampleId) ? s : undefined }
    for (const ch of p.channels) {
      if (ch.inst.kind !== 'sampler') continue
      const s = usable(ch.inst.soundId)
      if (!s) continue
      const pitches = new Set<number>()
      for (const pat of p.patterns) for (const n of pat.notes[ch.id] ?? []) pitches.add(n.pitch)
      if (!pitches.size) continue
      jobs.push(this.render(s))
      if (ch.inst.keys === 'stretch') for (const n of pitches) jobs.push(this.render(s, { ratio: 1, semitones: n - s.root }))
    }
    for (const c of p.clips) {
      const s = c.kind === 'audio' ? usable(c.soundId) : undefined
      if (s && c.kind === 'audio') jobs.push(this.render(s, { ratio: c.stretch, semitones: c.semitones }))
    }
    const done = await Promise.allSettled(jobs)
    return done.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  }
}
export const bank = new Bank()
