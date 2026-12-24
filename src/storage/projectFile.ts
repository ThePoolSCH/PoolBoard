/** A project file is a zip: project.json plus every sample as a 32-bit float WAV. */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { Project } from '../state/types'
import { decodeFloatWav, encodeWav } from '../audio/wav'
import type { StoredSample } from './db'

export function usedSamples(p: Project): Set<string> {
  return new Set(p.sounds.map((s) => s.sampleId).filter((id) => !id.startsWith('builtin:')))
}
export function packProject(p: Project, samples: StoredSample[]): Uint8Array<ArrayBuffer> {
  const files: Record<string, Uint8Array> = { 'project.json': strToU8(JSON.stringify(p)) }
  for (const s of samples) files[`samples/${s.id}.wav`] = encodeWav(s.channels, s.sampleRate, 'float32')
  return zipSync(files, { level: 1 }) as Uint8Array<ArrayBuffer>
}
export function unpackProject(data: Uint8Array): { project: Project; samples: StoredSample[] } {
  let files: Record<string, Uint8Array>
  try { files = unzipSync(data) } catch { throw new Error('This is not a PoolBoard project file.') }
  if (!files['project.json']) throw new Error('This is not a PoolBoard project file.')
  const project = JSON.parse(strFromU8(files['project.json'])) as Project
  if (project.version !== 1 || !Array.isArray(project.channels) || !project.patterns?.length || !project.tracks?.length || !Array.isArray(project.sounds) || !Array.isArray(project.clips))
    throw new Error('This project was made with a version this app cannot read.')
  const samples = Object.keys(files).filter((f) => /^samples\/.+\.wav$/.test(f)).map((f) => ({ id: f.slice(8, -4), ...decodeFloatWav(files[f]) }))
  return { project, samples }
}
