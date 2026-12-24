import { create } from 'zustand'
import { produce, type Draft } from 'immer'
import type { AutoTarget, Channel, Clip, Project, Sound } from './types'
import { COLORS, emptyProject, newChannel, newPattern, newSound, samplerParams, uid } from './defaults'
import { emptyHistory, record, redo, undo, type History } from './history'
import { engine } from '../audio/engine'
import { bank } from '../audio/bank'
import { detectRoot } from '../audio/analysis'
import type { PlayMode } from '../audio/scheduler'
import { putSample } from '../storage/db'

export type Dock = 'rack' | 'piano' | 'sample' | 'mixer'
export type Brush = { kind: 'pattern'; id: string } | { kind: 'sound'; id: string }

export interface UiState {
  dock: Dock; dockMax: boolean
  patternId: string; channelId: string; soundId: string; trackId: string
  brush: Brush
  mode: 'pattern' | 'song'
  playing: boolean; preparing: boolean; rendering: number
  playFrom: number
  armed: boolean
  midi?: boolean
  selection: string[] // clips
  toast: { text: string; bad?: boolean; id: number } | null
}
interface Store {
  project: Project
  history: History<Project>
  ui: UiState
  edit(fn: (p: Draft<Project>) => void, key?: string): void
  set(ui: Partial<UiState>): void
  undo(): void
  redo(): void
  load(p: Project): void
}

const firstUi = (p: Project): Pick<UiState, 'patternId' | 'channelId' | 'soundId' | 'trackId' | 'brush'> => ({
  patternId: p.patterns[0].id, channelId: p.channels[0]?.id ?? '', soundId: (p.sounds.find((s) => !s.id.startsWith('builtin:')) ?? p.sounds.find((s) => s.id === 'builtin:vox') ?? p.sounds[0])?.id ?? '',
  trackId: p.tracks[0].id, brush: { kind: 'pattern', id: p.patterns[0].id },
})
/** Keeps UI pointers valid after undo or deletion. */
const fixUi = (ui: UiState, p: Project): UiState => {
  const has = (l: { id: string }[], id: string) => l.some((x) => x.id === id)
  const patternId = has(p.patterns, ui.patternId) ? ui.patternId : p.patterns[0].id
  return {
    ...ui, patternId,
    channelId: has(p.channels, ui.channelId) ? ui.channelId : p.channels[0]?.id ?? '',
    soundId: has(p.sounds, ui.soundId) ? ui.soundId : p.sounds[0]?.id ?? '',
    trackId: has(p.tracks, ui.trackId) ? ui.trackId : p.tracks[0].id,
    brush: has(ui.brush.kind === 'pattern' ? p.patterns : p.sounds, ui.brush.id) ? ui.brush : { kind: 'pattern', id: patternId },
    selection: ui.selection.filter((id) => has(p.clips, id)),
  }
}

const initial = emptyProject()
export const useStore = create<Store>((set, get) => ({
  project: initial,
  history: emptyHistory<Project>(),
  ui: { dock: 'rack', dockMax: false, mode: 'song', playing: false, preparing: false, rendering: 0, playFrom: 0, armed: false, selection: [], toast: null, ...firstUi(initial) },
  edit(fn, key = '') {
    const before = get().project, project = produce(before, fn)
    if (project !== before) set((s) => ({ project, history: record(s.history, before, key, Date.now()), ui: fixUi(s.ui, project) }))
  },
  set: (ui) => set((s) => ({ ui: { ...s.ui, ...ui } })),
  undo: () => set((s) => { const r = undo(s.history, s.project); return r ? { history: r[0], project: r[1], ui: fixUi(s.ui, r[1]) } : s }),
  redo: () => set((s) => { const r = redo(s.history, s.project); return r ? { history: r[0], project: r[1], ui: fixUi(s.ui, r[1]) } : s }),
  load: (project) => { engine.stop(); set((s) => ({ project, history: emptyHistory(), ui: { ...s.ui, ...firstUi(project), playFrom: 0, selection: [] } })) },
}))

export const edit = (fn: (p: Draft<Project>) => void, key?: string) => useStore.getState().edit(fn, key)
export const setUi = (ui: Partial<UiState>) => useStore.getState().set(ui)
export const getProject = () => useStore.getState().project
export const getUi = () => useStore.getState().ui
let toastId = 0
export const toast = (text: string, bad = false) => setUi({ toast: { text, bad, id: ++toastId } })

engine.setProject(initial)
useStore.subscribe((s, prev) => { if (s.project !== prev.project) engine.setProject(s.project) })
engine.onStop = () => { if (getUi().playing) setUi({ playing: false }) }
bank.onBusy = (n) => setUi({ rendering: n })

/* ---- transport ---- */
export const playMode = (): PlayMode => (getUi().mode === 'song' ? { kind: 'song' } : { kind: 'pattern', patternId: getUi().patternId })
export async function play(from?: number) {
  const ui = getUi()
  engine.stopPreview()
  setUi({ playing: true, preparing: true })
  try { await engine.play(playMode(), ui.mode === 'pattern' ? 0 : from ?? ui.playFrom) } catch (e) { setUi({ playing: false }); toast(`Could not start audio: ${(e as Error).message}`, true) }
  setUi({ preparing: false })
}
export const stop = () => { engine.stop(); engine.stopPreview(); setUi({ playing: false }) }
export const togglePlay = () => { if (getUi().playing) stop(); else void play() }
export function seek(beat: number) { setUi({ playFrom: Math.max(0, beat) }); if (getUi().playing && getUi().mode === 'song') void play(beat) }
export function setMode(mode: UiState['mode']) { setUi({ mode }); if (getUi().playing) void play() }
export function selectPattern(id: string) { setUi({ patternId: id, brush: { kind: 'pattern', id } }); if (getUi().playing && getUi().mode === 'pattern') void play() }

/* ---- project actions ---- */
export const selectSound = (id: string) => setUi({ soundId: id, brush: { kind: 'sound', id } })
export function openSound(id: string) { selectSound(id); setUi({ dock: 'sample' }) }

export async function addSample(name: string, buffer: AudioBuffer): Promise<Sound> {
  const id = uid()
  bank.addSample(id, buffer)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c))
  const root = detectRoot(channels, buffer.sampleRate)
  const sound = newSound(name, id, { color: COLORS[getProject().sounds.length % COLORS.length], ...(root ? { root: Math.round(root) } : {}) })
  edit((p) => {
    p.samples.push({ id, name, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels })
    p.sounds.push(sound)
  })
  selectSound(sound.id)
  try { await putSample({ id, sampleRate: buffer.sampleRate, channels }) } catch { toast('This browser could not store the audio. Save the project to a file before closing.', true) }
  return sound
}
export async function importFiles(files: Iterable<File>): Promise<Sound[]> {
  const out: Sound[] = []
  for (const f of files) {
    try {
      const ctx = new OfflineAudioContext(2, 1, 44100)
      out.push(await addSample(f.name.replace(/\.[^.]+$/, ''), await ctx.decodeAudioData(await f.arrayBuffer())))
    } catch { toast(`${f.name} is not an audio file this browser can read. Try WAV, MP3, OGG or M4A.`, true) }
  }
  if (out.length) { setUi({ dock: 'sample' }); toast(out.length === 1 ? `Imported ${out[0].name}` : `Imported ${out.length} sounds`) }
  return out
}
export function duplicateSound(id: string) {
  const s = getProject().sounds.find((x) => x.id === id)
  if (!s) return
  const copy: Sound = { ...structuredClone(s), id: uid(), name: `${s.name} copy` }
  edit((p) => { p.sounds.splice(p.sounds.findIndex((x) => x.id === id) + 1, 0, copy) })
  selectSound(copy.id)
}
export function deleteSound(id: string) {
  edit((p) => {
    p.sounds = p.sounds.filter((s) => s.id !== id)
    p.clips = p.clips.filter((c) => c.kind !== 'audio' || c.soundId !== id)
    for (const c of p.channels) if (c.inst.kind === 'sampler' && c.inst.soundId === id) c.inst.soundId = null
  })
}
export function addChannel(inst: Channel['inst'], name: string, color?: string): string {
  const p = getProject()
  const track = inst.kind === 'synth' ? (p.tracks.some((t) => t.id === 'synths') ? 'synths' : p.tracks[0].id) : p.tracks[0].id
  const ch = newChannel(name, inst, p.channels.length, track)
  if (color) ch.color = color
  edit((d) => { d.channels.push(ch) })
  setUi({ channelId: ch.id })
  return ch.id
}
export function channelFromSound(id: string, keys?: 'resample' | 'stretch' | 'slices') {
  const s = getProject().sounds.find((x) => x.id === id)
  if (!s) return
  const mode = keys ?? (s.slices.length ? 'slices' : 'resample')
  addChannel(samplerParams(id, { keys: mode, gate: mode !== 'resample' }), s.name, s.color)
  toast(`${s.name} is now a channel. Play it from the piano roll.`)
}
export function addPattern(copyOf?: string) {
  const p = getProject(), src = p.patterns.find((x) => x.id === copyOf)
  const pat = newPattern(p.patterns.length + 1, src?.len ?? 4)
  if (src) {
    pat.name = `${src.name} copy`
    pat.notes = Object.fromEntries(Object.entries(src.notes).map(([k, l]) => [k, l.map((n) => ({ ...n, id: uid() }))]))
  }
  edit((d) => { d.patterns.push(pat) })
  selectPattern(pat.id)
}
export function deletePattern(id: string) {
  if (getProject().patterns.length < 2) return
  edit((p) => { p.patterns = p.patterns.filter((x) => x.id !== id); p.clips = p.clips.filter((c) => c.kind !== 'pattern' || c.patternId !== id) })
}

/** Lowest row where nothing overlaps [start, start+len). */
export function freeRow(p: Project, start: number, len: number, from = 0): number {
  for (let r = from; r < p.rows.length; r++) if (!p.clips.some((c) => c.row === r && c.start < start + len && c.start + c.len > start)) return r
  return p.rows.length - 1
}
export function makeClip(brush: Brush, row: number, start: number): Clip | null {
  const p = getProject()
  if (brush.kind === 'pattern') {
    const pat = p.patterns.find((x) => x.id === brush.id)
    return pat ? { id: uid(), kind: 'pattern', row, start, len: pat.len, patternId: pat.id, offset: 0 } : null
  }
  const s = p.sounds.find((x) => x.id === brush.id)
  const secs = s ? bank.duration(s) : 0
  if (!s || !secs) return null
  const vocals = p.tracks.find((t) => t.id === 'vocals')
  return { id: uid(), kind: 'audio', row, start, len: (secs * p.bpm) / 60, soundId: s.id, offset: 0, stretch: 1, semitones: 0, vol: 0.8, track: vocals ? vocals.id : p.tracks[0].id }
}
export function automate(target: AutoTarget, value: number) {
  const p = getProject()
  const start = Math.floor((p.loop?.start ?? getUi().playFrom) / 4) * 4
  const len = p.loop ? p.loop.end - p.loop.start : 16
  const clip: Clip = { id: uid(), kind: 'auto', row: freeRow(p, start, len), start, len, target, points: [{ t: 0, v: value }, { t: 1, v: value }] }
  edit((d) => { d.clips.push(clip) })
  setUi({ selection: [clip.id], dockMax: false })
  toast('Automation clip added to the playlist. Click its line to add points.')
}
