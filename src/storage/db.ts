import { openDB, type IDBPDatabase } from 'idb'
import type { Project } from '../state/types'

export interface StoredSample { id: string; sampleRate: number; channels: Float32Array[] }
let db: Promise<IDBPDatabase> | null = null
const open = () => (db ??= openDB('poolboard', 1, { upgrade(d) { d.createObjectStore('samples', { keyPath: 'id' }); d.createObjectStore('project') } }))

export const putSample = async (s: StoredSample) => { await (await open()).put('samples', s) }
export const getSample = async (id: string): Promise<StoredSample | undefined> => (await open()).get('samples', id)
export const saveCurrent = async (p: Project) => { await (await open()).put('project', p, 'current') }
export const loadCurrent = async (): Promise<Project | undefined> => (await open()).get('project', 'current')
/** Removes audio no longer used by the saved project. */
export async function pruneSamples(keep: Set<string>) {
  const d = await open()
  for (const k of await d.getAllKeys('samples')) if (!keep.has(k as string)) await d.delete('samples', k)
}
