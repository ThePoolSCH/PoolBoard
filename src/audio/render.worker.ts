import type { SoundEdit } from '../state/types'
import { renderEdit, type Extra } from './renderEdit'

export interface RenderJob { id: number; channels: Float32Array<ArrayBuffer>[]; sampleRate: number; edit: SoundEdit; extra: Extra }

// The WASM module holds state across awaits, so jobs run strictly one at a time.
let queue: Promise<void> = Promise.resolve()
const scope = self as unknown as { onmessage: (e: MessageEvent<RenderJob>) => void; postMessage(m: unknown, t?: Transferable[]): void }
scope.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      const out = await renderEdit(data.channels, data.sampleRate, data.edit, data.extra)
      scope.postMessage({ id: data.id, out }, out.map((c) => c.buffer as ArrayBuffer))
    } catch (err) {
      scope.postMessage({ id: data.id, error: String(err) })
    }
  })
}
