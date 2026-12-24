import type { Project } from '../state/types'
import { bank } from './bank'
import { AUTO_GRID, SAMPLE_RATE } from './engine'
import { Graph } from './graph'
import { automationAt, collect, songEnd, type PlayMode } from './scheduler'
import { loadWorklets } from './worklets'

/** Renders the song (or one pattern) faster than real time through the same graph used live. */
export async function renderProject(p: Project, mode: PlayMode, onProgress: (f: number) => void = () => {}, tail = 3): Promise<AudioBuffer> {
  const beats = mode.kind === 'song' ? songEnd(p) : p.patterns.find((x) => x.id === mode.patternId)?.len ?? 0
  if (!beats) throw new Error('There is nothing in the playlist to export yet.')
  const held = await bank.prepare(p)
  const spb = 60 / p.bpm, total = beats * spb + tail
  const ctx = new OfflineAudioContext(2, Math.ceil(total * SAMPLE_RATE), SAMPLE_RATE)
  await loadWorklets(ctx)
  const graph = new Graph(ctx, p, false)
  const schedule = (a: number, b: number) => {
    if (mode.kind === 'song') for (let i = Math.ceil(a / AUTO_GRID - 1e-6); i * AUTO_GRID < b - 1e-6; i++)
      for (const v of automationAt(p, i * AUTO_GRID).values()) graph.automate(v.target, v.value, i * AUTO_GRID * spb, i === 0)
    for (const e of collect(p, mode, a, b)) graph.play(e, e.beat * spb)
  }
  // Feed the graph in chunks so thousands of voices never exist at once.
  const chunk = 4
  if (typeof ctx.suspend === 'function') {
    schedule(0, Math.min(beats, chunk * 2))
    for (let b = chunk; b < beats; b += chunk) {
      void ctx.suspend(b * spb).then(() => {
        if (b + chunk < beats) schedule(b + chunk, Math.min(beats, b + chunk * 2))
        onProgress((b * spb) / total)
        return ctx.resume()
      })
    }
  } else schedule(0, beats)
  const out = await ctx.startRendering()
  void held.length // keep the rendered sounds alive until here
  onProgress(1)
  return out
}
