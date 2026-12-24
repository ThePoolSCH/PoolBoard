/** Live playing from the computer keyboard and MIDI, plus note recording. */
import { create } from 'zustand'
import { edit, getProject, getUi, setUi, stop, toast, togglePlay, useStore, type Dock } from '../state/store'
import { uid } from '../state/defaults'
import { engine } from '../audio/engine'
import type { Voice } from '../audio/instruments'
import { saveFile } from './fileActions'

const LOWER = 'zsxdcvgbhnjm,l.', UPPER = 'q2w3er5t6y7ui9o0p'
export function keyToPitch(k: string): number | null {
  const u = UPPER.indexOf(k)
  if (u >= 0) return 60 + u
  const l = LOWER.indexOf(k)
  return l >= 0 ? 48 + l : null
}
interface Held { voice: Promise<Voice | null>; pitch: number; vel: number; at: number; channel: string; pattern: string }
const held = new Map<string, Held>()

/** Pitches held right now, by computer keyboard, MIDI or mouse, so the piano roll can light them. */
export const usePressed = create<{ keys: ReadonlyMap<string, number> }>(() => ({ keys: new Map() }))
export function press(id: string, pitch: number | null) {
  const keys = new Map(usePressed.getState().keys)
  if (pitch === null) keys.delete(id); else keys.set(id, pitch)
  usePressed.setState({ keys })
}

function down(id: string, pitch: number, vel: number) {
  if (held.has(id)) return
  const ui = getUi()
  if (!ui.channelId) return
  press(id, pitch)
  held.set(id, { voice: engine.noteOn(ui.channelId, pitch, vel), pitch, vel, at: ui.playing && ui.mode === 'pattern' ? engine.position() : -1, channel: ui.channelId, pattern: ui.patternId })
}
function up(id: string) {
  const h = held.get(id)
  if (!h) return
  held.delete(id)
  press(id, null)
  void h.voice.then((v) => v?.release())
  const ui = getUi(), pat = getProject().patterns.find((p) => p.id === h.pattern)
  if (!ui.armed || !ui.playing || h.at < 0 || !pat) return
  const start = (Math.round(h.at * 4) / 4) % pat.len
  const len = Math.max(0.25, Math.round((((engine.position() - h.at) + pat.len) % pat.len) * 4) / 4)
  edit((p) => {
    const d = p.patterns.find((x) => x.id === h.pattern)!
    ;(d.notes[h.channel] ??= []).push({ id: uid(), start, len: Math.min(len, pat.len - start), pitch: h.pitch, vel: h.vel })
  })
}

const DOCKS: Dock[] = ['rack', 'piano', 'sample', 'mixer']
export function installKeyboard() {
  addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement
    if (el.closest('input:not([readonly]), select, dialog')) return
    const k = e.key.toLowerCase()
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) useStore.getState().redo(); else useStore.getState().undo() }
      if (k === 'y') { e.preventDefault(); useStore.getState().redo() }
      if (k === 's') { e.preventDefault(); saveFile() }
      return
    }
    if (e.altKey) { const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code); if (i >= 0) { e.preventDefault(); setUi({ dock: DOCKS[i] }) } return }
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) togglePlay(); return }
    if (e.key === 'Escape') { if (getUi().playing) stop(); return }
    const p = keyToPitch(k)
    if (p !== null && !e.repeat) down(e.code, p, 0.85)
  })
  addEventListener('keyup', (e) => up(e.code))
  // Space on a focused button would also click it; the transport owns that key.
  addEventListener('keyup', (e) => { if (e.code === 'Space' && !(e.target as HTMLElement).closest('input, select, dialog, .menu')) e.preventDefault() }, true)
  addEventListener('blur', () => { for (const id of [...held.keys()]) up(id) })
}

export async function connectMidi() {
  if (!navigator.requestMIDIAccess) return toast('This browser has no MIDI support. Chrome, Edge and Firefox do.', true)
  try {
    const m = await navigator.requestMIDIAccess()
    const bind = () => m.inputs.forEach((i) => {
      i.onmidimessage = ({ data }) => {
        if (!data) return
        const cmd = data[0] & 0xf0
        if (cmd === 0x90 && data[2]) down(`midi${data[1]}`, data[1], data[2] / 127)
        else if (cmd === 0x80 || cmd === 0x90) up(`midi${data[1]}`)
      }
    })
    m.onstatechange = bind
    bind()
    setUi({ midi: m.inputs.size > 0 })
    toast(m.inputs.size ? `MIDI connected: ${[...m.inputs.values()].map((i) => i.name).join(', ')}` : 'No MIDI keyboard found. Plug one in and try again.', !m.inputs.size)
  } catch { toast('MIDI access was not allowed.', true) }
}
