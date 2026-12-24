/** Undo stack over immutable snapshots. Rapid edits with the same key collapse into one step. */
export interface History<T> { past: T[]; future: T[]; key: string; at: number }
export const emptyHistory = <T>(): History<T> => ({ past: [], future: [], key: '', at: 0 })
const LIMIT = 200, WINDOW = 800

export function record<T>(h: History<T>, before: T, key: string, now: number): History<T> {
  if (key && key === h.key && now - h.at < WINDOW) return { ...h, future: [], at: now }
  return { past: [...h.past.slice(-LIMIT + 1), before], future: [], key, at: now }
}
export function undo<T>(h: History<T>, current: T): [History<T>, T] | null {
  if (!h.past.length) return null
  return [{ past: h.past.slice(0, -1), future: [current, ...h.future], key: '', at: 0 }, h.past[h.past.length - 1]]
}
export function redo<T>(h: History<T>, current: T): [History<T>, T] | null {
  if (!h.future.length) return null
  return [{ past: [...h.past, current], future: h.future.slice(1), key: '', at: 0 }, h.future[0]]
}
