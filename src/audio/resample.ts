/** Band-limited (windowed-sinc) reading of a signal at arbitrary, time-varying positions. */
const HALF = 16
const PHASES = 512
const tables = new Map<number, Float32Array>()

/** Kaiser-windowed sinc, tabulated per cutoff (cutoff quantised to 1/32 steps). */
function kernel(cutoffStep: number): Float32Array {
  const hit = tables.get(cutoffStep)
  if (hit) return hit
  const cutoff = cutoffStep / 32
  const width = HALF * 2
  const table = new Float32Array((PHASES + 1) * width)
  const beta = 8, i0b = bessel0(beta)
  for (let p = 0; p <= PHASES; p++) {
    let sum = 0
    for (let k = 0; k < width; k++) {
      const x = k - HALF + 1 - p / PHASES
      const w = Math.abs(x) >= HALF ? 0 : bessel0(beta * Math.sqrt(1 - (x / HALF) ** 2)) / i0b
      const s = Math.abs(x) < 1e-9 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x)
      sum += table[p * width + k] = s * w
    }
    for (let k = 0; k < width; k++) table[p * width + k] /= sum
  }
  tables.set(cutoffStep, table)
  return table
}

function bessel0(x: number) {
  let sum = 1, term = 1
  for (let k = 1; k < 30; k++) { term *= (x / (2 * k)) ** 2; sum += term; if (term < 1e-10) break }
  return sum
}

/**
 * Reads `input` along a path. `speedAt(i)` is the read speed at output sample i (1 = original pitch),
 * already normalised so the path spans the wanted region.
 */
export function resamplePath(input: Float32Array[], outLen: number, speedAt: (i: number) => number, startPos = 0): Float32Array[] {
  const n = input[0].length
  const out = input.map(() => new Float32Array(outLen))
  const width = HALF * 2
  let pos = startPos
  for (let i = 0; i < outLen; i++) {
    const speed = speedAt(i)
    const table = kernel(Math.max(2, Math.min(32, speed > 1 ? Math.floor(31 / speed) : 32)))
    const base = Math.floor(pos)
    const ph = (pos - base) * PHASES
    const p0 = Math.floor(ph), mix = ph - p0
    const t0 = p0 * width, t1 = t0 + width
    const first = base - HALF + 1
    for (let c = 0; c < input.length; c++) {
      const src = input[c]
      let acc = 0
      for (let k = 0; k < width; k++) {
        const at = first + k
        if (at >= 0 && at < n) acc += src[at] * (table[t0 + k] + mix * (table[t1 + k] - table[t0 + k]))
      }
      out[c][i] = acc
    }
    pos += speed
  }
  return out
}
