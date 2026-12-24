import type { SoundEdit } from '../state/types'
import { renderEdit, type Extra } from './renderEdit'
import { makeSongSound } from './songSounds'

/** Apply edits to audio, or compute one of the default song's sounds. */
export type RenderTask = { channels: Float32Array<ArrayBuffer>[]; sampleRate: number; edit: SoundEdit; extra: Extra } | { make: string }

// The WASM module holds state across awaits, so the page sends the next job only after the answer to this one.
const scope = self as unknown as { onmessage: (e: MessageEvent<RenderTask>) => void; postMessage(m: unknown, t?: Transferable[]): void }
scope.onmessage = async ({ data }) => {
  try {
    const out = 'make' in data ? makeSongSound(data.make) : await renderEdit(data.channels, data.sampleRate, data.edit, data.extra)
    scope.postMessage({ out }, [...new Set(out.map((c) => c.buffer as ArrayBuffer))]) // both sides may share one buffer
  } catch (err) {
    scope.postMessage({ error: String(err) })
  }
}
