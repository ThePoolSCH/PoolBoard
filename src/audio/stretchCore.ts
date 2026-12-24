/**
 * Offline time-stretch / pitch-shift, built on the signalsmith-stretch WASM.
 *
 * - The npm package only exposes an AudioWorklet node. We need whole-buffer, sample-accurate
 *   rendering, so it registers its processor against a stand-in worklet scope and we drive the
 *   WASM module from that instance ourselves. Works in Workers and in Node.
 * - Pitch is done as "stretch, then band-limited resample" instead of the library's own spectral
 *   transposer: the latter lands up to ~13 cents off and only updates once per block, which makes
 *   bends step. Resampling is exact and moves every sample.
 * - The library randomises phases above 2x, so bigger changes are chained passes within 0.5x..2x.
 */
import { evalCurve, makeDstToSrc, type CurvePoint, type WarpMarker } from './curves'
import { resamplePath } from './resample'

interface StretchWasm {
  HEAP8?: Int8Array
  exports?: { memory: WebAssembly.Memory }
  _presetDefault(channels: number, sampleRate: number): void
  _reset(): void
  _inputLatency(): number
  _outputLatency(): number
  _setBuffers(channels: number, length: number): number
  _setTransposeSemitones(semitones: number, tonalityLimit: number): void
  _setFormantSemitones(semitones: number, compensate: boolean): void
  _setFormantBase(freq: number): void
  _seek(length: number, rate: number): void
  _process(inputSamples: number, outputSamples: number): void
}

export interface StretchParams {
  /** 'stretch' keeps time and pitch independent; 'tape' links them like a record player */
  mode: 'stretch' | 'tape'
  /** output length / input length */
  ratio: number
  semitones: number
  /** formant shift in semitones, on top of whatever preserveFormants does */
  formant: number
  /** keep the voice's formants where they are when the pitch moves */
  preserveFormants: boolean
  /** semitone offsets over the output, t in 0..1 */
  pitchCurve: readonly CurvePoint[]
  /** inner time map, ignored in tape mode */
  warps: readonly WarpMarker[]
}

let modulePromise: Promise<StretchWasm> | null = null

function loadWasm(): Promise<StretchWasm> {
  modulePromise ??= (async () => {
    const g = globalThis as Record<string, unknown>
    type Ctor = new (o: object) => { wasmModule: StretchWasm }
    let Processor: Ctor | undefined
    let ready: () => void = () => {}
    const isReady = new Promise<void>((r) => (ready = r))
    g.sampleRate ??= 44100
    g.currentTime ??= 0
    g.AudioWorkletProcessor = class { port = { onmessage: null, postMessage: (m: unknown[]) => { if (m[0] === 'ready') ready() } } }
    g.registerProcessor = (_: string, cls: Ctor) => { Processor = cls }
    await import('signalsmith-stretch')
    const instance = new Processor!({ numberOfOutputs: 1, outputChannelCount: [2] })
    await isReady
    return instance.wasmModule
  })()
  return modulePromise
}

const HOP = 256

/** One pass. `srcAt(m)` maps output sample m (0..outLen) to an input sample position, monotonic. */
function pass(wasm: StretchWasm, input: Float32Array[], sampleRate: number, outLen: number,
  srcAt: (m: number) => number, formantAt: ((m: number) => number) | null): Float32Array[] {
  const channels = input.length, inLen = input[0].length
  const output = input.map(() => new Float32Array(outLen))
  wasm._presetDefault(channels, sampleRate)
  wasm._reset()
  wasm._setTransposeSemitones(0, 0)
  wasm._setFormantSemitones(0, false)
  wasm._setFormantBase(0)
  const inLat = wasm._inputLatency(), outLat = wasm._outputLatency()
  const lead = inLat + outLat
  // Run past both edges at the average speed so attacks at 0 and tails are not smeared.
  const speed = inLen / outLen
  const path = (m: number) => (m <= 0 ? m * speed : m >= outLen ? inLen + (m - outLen) * speed : srcAt(m))

  // Largest input chunk any hop asks for.
  let maxIn = 0
  for (let m = 0; m < outLen + outLat; m += HOP) maxIn = Math.max(maxIn, path(m + HOP) - path(m))
  const cap = Math.ceil(Math.max(lead, maxIn + 2))
  const ptr = wasm._setBuffers(channels, cap)
  const mem = () => (wasm.exports ? wasm.exports.memory.buffer : wasm.HEAP8!.buffer) as ArrayBuffer
  const feed = (start: number, count: number) => {
    for (let c = 0; c < channels; c++) {
      const view = new Float32Array(mem(), ptr + c * cap * 4, count).fill(0)
      const a = Math.max(0, start), b = Math.min(inLen, start + count)
      if (b > a) view.set(input[c].subarray(a, b), a - start)
    }
  }

  // `at` is where the block leaving the stretcher lands. What we feed meanwhile surfaces outLat later.
  let inPos = Math.round(path(0)) + inLat
  feed(inPos - lead, lead)
  wasm._seek(lead, speed)
  for (let at = -outLat; at < outLen; at += HOP) {
    const end = Math.max(inPos, Math.round(path(at + outLat + HOP)) + inLat)
    if (formantAt) wasm._setFormantSemitones(formantAt(Math.min(outLen, Math.max(0, at + outLat))), false)
    feed(inPos, end - inPos)
    wasm._process(end - inPos, HOP)
    inPos = end
    for (let c = 0; c < channels; c++) {
      const view = new Float32Array(mem(), ptr + (channels + c) * cap * 4, HOP)
      const from = Math.max(0, -at), to = Math.min(HOP, outLen - at)
      if (to > from) output[c].set(view.subarray(from, to), at + from)
    }
  }
  return output
}

/** Scales `x` so its slow loudness envelope follows `ref`. */
function matchLevel(x: Float32Array[], ref: Float32Array[], sampleRate: number) {
  const n = x[0].length, hop = Math.round(sampleRate * 0.02), frames = Math.ceil(n / hop) + 1
  const energy = (chs: Float32Array[]) => {
    const e = new Float64Array(frames)
    for (const c of chs) for (let i = 0; i < n; i++) e[Math.round(i / hop)] += c[i] * c[i]
    return e
  }
  const a = energy(x), b = energy(ref), gain = new Float32Array(frames)
  let total = 0
  for (const v of b) total += v
  const floor = (total / frames) * 1e-4 + 1e-9 // silence stays silent instead of being boosted
  for (let f = 0; f < frames; f++) {
    let ea = 0, eb = 0
    for (let k = Math.max(0, f - 2); k <= Math.min(frames - 1, f + 2); k++) { ea += a[k]; eb += b[k] }
    gain[f] = Math.min(6, Math.max(0.2, Math.sqrt((eb + floor) / (ea + floor))))
  }
  for (const c of x) for (let i = 0; i < n; i++) {
    const f = i / hop, k = Math.floor(f)
    c[i] *= gain[k] + (gain[Math.min(frames - 1, k + 1)] - gain[k]) * (f - k)
  }
}

/** Exact length `stretch` will produce, in samples. */
export function stretchedLength(inLen: number, p: StretchParams): number {
  if (p.mode === 'stretch') return Math.max(1, Math.round(inLen * p.ratio))
  return Math.max(1, Math.round((inLen * p.ratio) / meanSpeed(p)))
}

const CURVE_STEPS = 2048
const speedOf = (p: StretchParams, t: number) => 2 ** ((p.semitones + (p.pitchCurve.length ? evalCurve(p.pitchCurve, t) : 0)) / 12)

function meanSpeed(p: StretchParams): number {
  if (!p.pitchCurve.length) return speedOf(p, 0)
  let sum = 0
  for (let i = 0; i < CURVE_STEPS; i++) sum += speedOf(p, (i + 0.5) / CURVE_STEPS)
  return sum / CURVE_STEPS
}

export async function stretch(input: Float32Array[], sampleRate: number, p: StretchParams): Promise<Float32Array[]> {
  const inLen = input[0].length
  const outLen = stretchedLength(inLen, p)

  if (p.mode === 'tape') {
    const scale = inLen / outLen / meanSpeed(p)
    return resamplePath(input, outLen, (i) => speedOf(p, i / outLen) * scale)
  }

  const flatPitch = p.semitones === 0 && !p.pitchCurve.length
  const needsFormant = p.formant !== 0 || (p.preserveFormants && !flatPitch)
  if (flatPitch && !needsFormant && !p.warps.length && outLen === inLen) return input.map((c) => c.slice())

  const wasm = await loadWasm()

  // cum[i] = resampler position (in samples at mid length) after i/CURVE_STEPS of the output
  const cum = new Float64Array(CURVE_STEPS + 1)
  for (let i = 0; i < CURVE_STEPS; i++) cum[i + 1] = cum[i] + (speedOf(p, (i + 0.5) / CURVE_STEPS) * outLen) / CURVE_STEPS
  const midLen = Math.max(1, Math.round(cum[CURVE_STEPS]))

  // Chain uniform passes until the last one stays within 0.5x..2x.
  let src = input
  while (midLen / src[0].length > 2.0001 || (midLen / src[0].length < 0.4999 && src[0].length > sampleRate / 10)) {
    const n = src[0].length
    const target = midLen > n ? Math.ceil(Math.min(n * 2, Math.max(midLen / 2, n * 1.1))) : Math.ceil(Math.max(n / 2, Math.min(midLen * 2, n / 1.1)))
    src = pass(wasm, src, sampleRate, target, (m) => (m * n) / target, null)
  }

  const srcLen = src[0].length
  const back = makeDstToSrc(p.warps)
  let seg = 0
  const outFracAt = (m: number) => {
    if (flatPitch) return m / midLen
    while (seg > 0 && cum[seg] > m) seg--
    while (seg < CURVE_STEPS - 1 && cum[seg + 1] <= m) seg++
    return Math.min(1, (seg + (m - cum[seg]) / (cum[seg + 1] - cum[seg])) / CURVE_STEPS)
  }
  const formantAt = needsFormant
    ? (m: number) => p.formant - (p.preserveFormants ? 12 * Math.log2(speedOf(p, outFracAt(m))) : 0)
    : null
  const path = (m: number) => back(outFracAt(m)) * srcLen
  const mid = pass(wasm, src, sampleRate, midLen, path, formantAt)
  // Moving formants off the harmonics costs level (6 dB is common), so follow the plain version.
  if (formantAt) matchLevel(mid, pass(wasm, src, sampleRate, midLen, path, null), sampleRate)
  if (flatPitch) return mid

  // Integrate exactly like `cum` so timing does not drift from the stretch pass.
  return resamplePath(mid, outLen, (i) => {
    const s = Math.min(CURVE_STEPS - 1, Math.floor((i * CURVE_STEPS) / outLen))
    return ((cum[s + 1] - cum[s]) * CURVE_STEPS) / outLen
  })
}
