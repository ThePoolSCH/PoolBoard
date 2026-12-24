/** Owns decoded samples and the cache of rendered (stretched, pitched…) sounds. */
import type { Project, Sound } from '../state/types'
import { BUILTINS, BUILTIN_SR } from './builtins'
import { SONG_PREFIX, songSample } from './songInfo'
import { NO_EXTRA, stretchParams, trimRange, type Extra } from './renderEdit'
import { stretchedLength } from './stretchCore'
import type { RenderTask } from './render.worker'

const MAX_CACHE_BYTES = 500e6

export function toBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const b = new AudioBuffer({ numberOfChannels: channels.length, length: Math.max(1, channels[0].length), sampleRate })
  channels.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i))
  return b
}

const keyOf = (s: Sound, x: Extra) => `${s.sampleId}|${x.ratio.toFixed(5)}|${x.semitones.toFixed(3)}|${JSON.stringify(s.edit)}`

interface Job { task: RenderTask; transfer: ArrayBuffer[]; ok: (c: Float32Array[]) => void; fail: (e: Error) => void }
class Bank {
  private samples = new Map<string, AudioBuffer>()
  private cache = new Map<string, AudioBuffer>()
  private pending = new Map<string, Promise<AudioBuffer>>()
  private making = new Map<string, Promise<AudioBuffer>>()
  private bytes = 0
  /** what each worker is doing, null when free */
  private workers = new Map<Worker, Job | null>()
  private todo: Job[] = []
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
  /** True when the audio exists or can be made; sample() may still be undefined until fetch() ends. */
  has(id: string) { return !!this.sample(id) || !!songSample(id) }
  /** The default song's sounds take a while to compute, so a worker makes them on first use. */
  private fetch(id: string): Promise<AudioBuffer | undefined> {
    const b = this.sample(id)
    if (b || !songSample(id)) return Promise.resolve(b)
    let job = this.making.get(id)
    if (!job) {
      job = this.post({ make: id.slice(SONG_PREFIX.length) }).then((out) => { const made = toBuffer(out, BUILTIN_SR); this.samples.set(id, made); return made }).finally(() => this.making.delete(id))
      this.making.set(id, job)
    }
    return job
  }
  addSample(id: string, buffer: AudioBuffer) { this.samples.set(id, buffer) }
  clearSamples() { this.samples.clear(); this.cache.clear(); this.bytes = 0 }

  /** Duration in seconds the rendered sound will have, known before rendering. */
  duration(s: Sound, x: Extra = NO_EXTRA): number {
    const src = this.sample(s.sampleId), song = src ? undefined : songSample(s.sampleId), rate = src?.sampleRate ?? BUILTIN_SR
    if (!src && !song) return 0
    const [a, b] = trimRange(src?.length ?? Math.round(song!.seconds * rate), s.edit)
    return stretchedLength(b - a, stretchParams(s.edit, x)) / rate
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
    if (!this.has(s.sampleId)) return Promise.reject(new Error(`Missing audio for "${s.name}"`))
    const job = this.fetch(s.sampleId).then(async (src) => {
      const [a, b] = trimRange(src!.length, s.edit)
      const channels = Array.from({ length: src!.numberOfChannels }, (_, c) => src!.getChannelData(c).slice(a, b))
      const buf = toBuffer(await this.post({ channels, sampleRate: src!.sampleRate, edit: s.edit, extra: x }, channels.map((c) => c.buffer)), src!.sampleRate)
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

  /** Queues a task. The newest goes first, so what is asked for now never waits behind a project still loading. */
  private post(task: RenderTask, transfer: ArrayBuffer[] = []) {
    return new Promise<Float32Array[]>((ok, fail) => { this.todo.push({ task, transfer, ok, fail }); this.next() })
  }
  /** Hands tasks to free workers, one each. */
  private next() {
    const max = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))
    while (this.todo.length) {
      const w = [...this.workers].find(([, job]) => !job)?.[0] ?? (this.workers.size < max ? this.hire() : undefined)
      if (!w) return
      const job = this.todo.pop()!
      this.workers.set(w, job)
      w.postMessage(job.task, job.transfer)
    }
  }
  private hire() {
    const w = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }) => {
      const job = this.workers.get(w)
      this.workers.set(w, null)
      if (data.out) job?.ok(data.out); else job?.fail(new Error(data.error))
      this.next()
    }
    // The script itself failed, so this worker will never answer again.
    w.onerror = (e) => {
      const job = this.workers.get(w)
      this.workers.delete(w)
      w.terminate()
      job?.fail(new Error(e.message || 'render worker failed'))
      this.next()
    }
    this.workers.set(w, null)
    return w
  }

  /** Everything the project can trigger. Returned map keeps buffers alive during playback. */
  async prepare(p: Project): Promise<AudioBuffer[]> {
    const jobs: Promise<AudioBuffer>[] = []
    const sounds = new Map(p.sounds.map((s) => [s.id, s]))
    const usable = (id: string | null) => { const s = id ? sounds.get(id) : undefined; return s && this.has(s.sampleId) ? s : undefined }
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
