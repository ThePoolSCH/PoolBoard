import { useEffect, useRef, useState } from 'react'
import { importFiles, setUi, useStore, type Dock } from '../state/store'
import { Browser } from './Browser'
import { ChannelRack } from './ChannelRack'
import { openFile } from './fileActions'
import { Icon } from './icons'
import { Mixer } from './Mixer'
import { PianoRoll } from './PianoRoll'
import { Playlist } from './Playlist'
import { SampleEditor } from './SampleEditor'
import { Transport } from './Transport'
import { MenuHost } from './widgets'

const DOCKS: { v: Dock; label: string }[] = [{ v: 'rack', label: 'Channel rack' }, { v: 'piano', label: 'Piano roll' }, { v: 'sample', label: 'Sample editor' }, { v: 'mixer', label: 'Mixer' }]
const HELP: [string, string][] = [
  ['Space', 'Play or stop'], ['Z to M, Q to P', 'Play the selected channel, two octaves from C3'], ['Ctrl+Z, Ctrl+Y', 'Undo, redo'], ['Ctrl+S', 'Save a project file'], ['Alt+1 to Alt+4', 'Channel rack, piano roll, sample editor, mixer'],
  ['Right-click', 'Delete a note, clip or point. On a knob: automate it'], ['Ctrl+drag', 'Select several notes or clips'], ['Shift+drag', 'Copy what you drag. On knobs: fine adjustment'], ['Ctrl+B', 'Repeat the selected notes or clips'], ['Alt+drag an edge', 'Stretch a sound in the playlist'], ['Ctrl+wheel', 'Zoom'],
]

export function App() {
  const dock = useStore((s) => s.ui.dock), max = useStore((s) => s.ui.dockMax), toast = useStore((s) => s.ui.toast)
  const [height, setHeight] = useState(() => Math.round(Math.max(300, Math.min(440, innerHeight * 0.48))))
  const [hint, setHint] = useState(''), [over, setOver] = useState(false)
  const help = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const show = (e: Event) => setHint((e.target as Element).closest?.('[data-hint]')?.getAttribute('data-hint') ?? '')
    addEventListener('pointerover', show); addEventListener('focusin', show)
    return () => { removeEventListener('pointerover', show); removeEventListener('focusin', show) }
  }, [])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setUi({ toast: null }), toast.bad ? 6000 : 3000); return () => clearTimeout(t) }, [toast])
  useEffect(() => {
    const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files')
    const ov = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setOver(true) } }
    const out = (e: DragEvent) => { if (!e.relatedTarget) setOver(false) }
    const drop = (e: DragEvent) => {
      setOver(false)
      if (!e.dataTransfer?.files.length) return
      e.preventDefault()
      const f = [...e.dataTransfer.files], proj = f.find((x) => x.name.endsWith('.poolboard'))
      if (proj) void openFile(proj); else void importFiles(f)
    }
    addEventListener('dragover', ov); addEventListener('dragleave', out); addEventListener('drop', drop)
    return () => { removeEventListener('dragover', ov); removeEventListener('dragleave', out); removeEventListener('drop', drop) }
  }, [])
  const clamp = (h: number) => Math.min(innerHeight - 200, Math.max(190, h))
  return (
    <div className="app">
      <Transport onHelp={() => help.current!.showModal()} />
      <Browser />
      <div className="main">
        {!max && <Playlist />}
        {!max && <div className="split" role="separator" aria-orientation="horizontal" aria-label="Resize the lower panel" tabIndex={0}
          onKeyDown={(e) => { const d = { ArrowUp: 20, ArrowDown: -20 }[e.key]; if (d) { e.preventDefault(); setHeight((h) => clamp(h + d)) } }}
          onPointerDown={(e) => {
            const el = e.currentTarget, y = e.clientY, h = height
            el.setPointerCapture(e.pointerId)
            const mv = (m: PointerEvent) => setHeight(clamp(h + y - m.clientY)), up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up) }
            el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up)
          }} />}
        <div className="pane" style={max ? { flex: 1 } : { height, flex: 'none' }}>
          <div className="bar tabs" role="tablist">
            {DOCKS.map((d) => <button key={d.v} role="tab" aria-selected={dock === d.v} className={dock === d.v ? 'on' : ''} onClick={() => setUi({ dock: d.v })}>{d.label}</button>)}
            <div className="grow" />
            <button className="icon" aria-label={max ? 'Show the playlist' : 'Fill the window'} aria-pressed={max} data-hint={max ? 'Show the playlist again.' : 'Hide the playlist to give this panel all the room.'} onClick={() => setUi({ dockMax: !max })}><Icon n={max ? 'down' : 'max'} /></button>
          </div>
          {dock === 'rack' && <ChannelRack />}
          {dock === 'piano' && <PianoRoll />}
          {dock === 'sample' && <SampleEditor />}
          {dock === 'mixer' && <Mixer />}
        </div>
      </div>
      <div className="hint">{hint || 'Point at anything to see what it does.'}</div>
      {toast && <div key={toast.text.startsWith('Exporting') ? 'export' : toast.id} className={`toast ${toast.bad ? 'bad' : ''}`} role={toast.bad ? 'alert' : 'status'}>{toast.text}</div>}
      {over && <div className="drop">Drop audio or a project file</div>}
      <MenuHost />
      <dialog ref={help} onClick={(e) => { if (e.target === help.current) help.current.close() }}>
        <h2>Shortcuts</h2>
        <dl>{HELP.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <button className="primary" onClick={() => help.current!.close()}>Close</button>
      </dialog>
    </div>
  )
}
