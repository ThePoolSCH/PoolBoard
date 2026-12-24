import { expect, it } from 'vitest'
import { BUILTINS } from '../src/audio/builtins'
import { stretch } from '../src/audio/stretchCore'

/** Share of energy above about 1.2 kHz: a cheap stand-in for voice timbre. */
function stats(x: Float32Array) {
  const a = Math.floor(x.length * 0.2), b = Math.floor(x.length * 0.8), k = 1 - Math.exp((-2 * Math.PI * 1200) / 44100)
  let lp = 0, lp2 = 0, low = 0, all = 0
  for (let i = a; i < b; i++) { lp += k * (x[i] - lp); lp2 += k * (lp - lp2); low += lp2 * lp2; all += x[i] * x[i] }
  return { rms: Math.sqrt(all / (b - a)), bright: 1 - low / all }
}

it('keeping the voice character holds timbre and level when pitch moves', async () => {
  const x = BUILTINS.find((b) => b.id === 'builtin:voxah')!.gen(), o = stats(x)
  for (const semitones of [-7, 5, 7]) {
    const p = { mode: 'stretch' as const, ratio: 1, semitones, formant: 0, pitchCurve: [], warps: [] }
    const kept = stats((await stretch([x], 44100, { ...p, preserveFormants: true }))[0])
    const moved = stats((await stretch([x], 44100, { ...p, preserveFormants: false }))[0])
    expect(Math.abs(kept.bright - o.bright)).toBeLessThan(Math.abs(moved.bright - o.bright))
    expect(Math.abs(20 * Math.log10(kept.rms / o.rms))).toBeLessThan(1)
  }
})
