import type { Project } from '../state/types'
import { emptyProject } from '../state/defaults'
import { demoProject } from '../state/demo'
import { killProject } from '../state/killSong'
import { getProject, playMode, stop, toast, useStore } from '../state/store'
import { bank, toBuffer } from '../audio/bank'
import { renderProject } from '../audio/exporter'
import { encodeWav } from '../audio/wav'
import { getSample, loadCurrent, pruneSamples, putSample, saveCurrent, type StoredSample } from '../storage/db'
import { packProject, unpackProject, usedSamples } from '../storage/projectFile'

function download(data: Uint8Array<ArrayBuffer>, name: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
const fileName = (p: Project) => p.name.trim().replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'poolboard'

const SEEN = 'poolboard-default-song', VERSION = '2'
/** Fingerprints of the default song as it was in earlier versions. */
const OLD_SONGS = new Set(['129554-mikf1v'])
function fingerprint(p: Project) {
  const s = JSON.stringify(p)
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return `${s.length}-${(h >>> 0).toString(36)}`
}
/** A visitor whose saved project is an earlier default, never edited, gets the current one. Only once per version. */
function outdatedDefault(p: Project) {
  let seen: string | null = null
  try { seen = localStorage.getItem(SEEN) } catch { return false }
  if (seen === VERSION) return false
  return OLD_SONGS.has(fingerprint(p)) || (!seen && JSON.stringify(p) === JSON.stringify(demoProject()))
}
const markSeen = () => { try { localStorage.setItem(SEEN, VERSION) } catch { /* private mode */ } }
function open(p: Project) {
  useStore.getState().load(p)
  void bank.prepare(p) // so Play starts at once
}

/** Loads the autosaved project, or the default song on a first visit. */
export async function boot() {
  try {
    const p = await loadCurrent()
    if (p && !outdatedDefault(p)) {
      const missing: string[] = []
      for (const id of usedSamples(p)) {
        const s = await getSample(id)
        if (s) bank.addSample(id, toBuffer(s.channels, s.sampleRate)); else missing.push(id)
      }
      open(p)
      if (missing.length) toast(`${missing.length} sound(s) could not be found in this browser and will be silent.`, true)
      void pruneSamples(usedSamples(p))
    } else {
      open(killProject())
      if (p) await saveCurrent(getProject()).catch(() => {}) // otherwise the next visit would load the old one again
    }
  } catch { open(killProject()) }
  markSeen()
  let timer = 0
  const save = () => { timer = 0; void saveCurrent(getProject()).catch(() => {}) }
  useStore.subscribe((s, prev) => { if (s.project !== prev.project) { clearTimeout(timer); timer = window.setTimeout(save, 600) } })
  addEventListener('visibilitychange', () => { if (document.hidden && timer) { clearTimeout(timer); save() } })
}
const okToReplace = () => !useStore.getState().history.past.length || confirm('Replace the current project? Save it to a file first if you want to keep it.')
export function newProject() { if (okToReplace()) useStore.getState().load(emptyProject()) }
export function loadDemo() { if (okToReplace()) open(killProject()) }
export function loadVocalDemo() { if (okToReplace()) open(demoProject()) }

export function saveFile() {
  const p = getProject()
  const samples = [...usedSamples(p)].flatMap((id): StoredSample[] => {
    const b = bank.sample(id)
    return b ? [{ id, sampleRate: b.sampleRate, channels: Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c)) }] : []
  })
  download(packProject(p, samples), `${fileName(p)}.poolboard`, 'application/zip')
}
export async function openFile(f: File) {
  try {
    const { project, samples } = unpackProject(new Uint8Array(await f.arrayBuffer()))
    if (!okToReplace()) return
    for (const s of samples) { bank.addSample(s.id, toBuffer(s.channels, s.sampleRate)); await putSample(s).catch(() => {}) }
    useStore.getState().load(project)
    toast(`Opened ${project.name}`)
  } catch (e) { toast((e as Error).message, true) }
}
export async function exportWav() {
  stop()
  const p = getProject()
  try {
    toast('Exporting…')
    const b = await renderProject(p, playMode(), (f) => toast(`Exporting… ${Math.round(f * 100)}%`))
    download(encodeWav([b.getChannelData(0), b.getChannelData(1)], b.sampleRate), `${fileName(p)}.wav`, 'audio/wav')
    toast(`Exported ${fileName(p)}.wav (${Math.round(b.duration)} s, 24-bit)`)
  } catch (e) { toast(`Export failed: ${(e as Error).message}`, true) }
}
