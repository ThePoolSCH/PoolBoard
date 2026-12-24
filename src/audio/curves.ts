/** Pure helpers for break-point curves and warp maps. All positions are 0..1. */
export interface CurvePoint { t: number; v: number }
export interface WarpMarker { src: number; dst: number }

export function evalCurve(points: readonly CurvePoint[], t: number): number {
  if (!points.length) return 0
  if (t <= points[0].t) return points[0].v
  for (let i = 1; i < points.length; i++) {
    const b = points[i]
    if (t <= b.t) {
      const a = points[i - 1]
      return b.t - a.t < 1e-9 ? b.v : a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t)
    }
  }
  return points[points.length - 1].v
}

function warpKnots(warps: readonly WarpMarker[]): WarpMarker[] {
  const inner = [...warps].sort((a, b) => a.src - b.src)
  const out: WarpMarker[] = [{ src: 0, dst: 0 }]
  for (const w of inner) {
    const last = out[out.length - 1]
    if (w.src > last.src + 1e-4 && w.src < 1 - 1e-4 && w.dst > last.dst + 1e-4 && w.dst < 1 - 1e-4) out.push(w)
  }
  out.push({ src: 1, dst: 1 })
  return out
}

function interp(knots: WarpMarker[], x: number, from: 'src' | 'dst', to: 'src' | 'dst') {
  if (x <= 0) return 0
  if (x >= 1) return 1
  let i = 1
  while (i < knots.length - 1 && x > knots[i][from]) i++
  const a = knots[i - 1], b = knots[i]
  return a[to] + ((b[to] - a[to]) * (x - a[from])) / (b[from] - a[from])
}

/** Where does a source position end up in the output? */
export const srcToDst = (warps: readonly WarpMarker[], src: number) => interp(warpKnots(warps), src, 'src', 'dst')
/** Which source position is heard at an output position? */
export const dstToSrc = (warps: readonly WarpMarker[], dst: number) => interp(warpKnots(warps), dst, 'dst', 'src')
/** Reusable inverse for tight loops. */
export function makeDstToSrc(warps: readonly WarpMarker[]) {
  const knots = warpKnots(warps)
  return (dst: number) => interp(knots, dst, 'dst', 'src')
}
