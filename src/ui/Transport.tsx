import { useRef } from 'react'
import { useStore, addPattern, deletePattern, edit, getUi, play, selectPattern, setMode, setUi, stop } from '../state/store'
import { engine } from '../audio/engine'
import { Choice, NumberBox, openMenu, Toggle, useFrame } from './widgets'
import { Icon } from './icons'
import { exportWav, loadDemo, loadVocalDemo, newProject, openFile, saveFile } from './fileActions'
import { connectMidi } from './keyboard'
import { T } from './theme'

function Clock() {
  const el = useRef<HTMLDivElement>(null)
  useFrame(() => {
    const b = getUi().playing ? engine.position() : getUi().mode === 'song' ? getUi().playFrom : 0
    const t = `${Math.floor(b / 4) + 1}.${Math.floor(b % 4) + 1}.${Math.floor((b * 4) % 4) + 1}`
    if (el.current && el.current.textContent !== t) el.current.textContent = t
  })
  return <div className="clock" ref={el} data-hint="Position: bar, beat, sixteenth." />
}
function Scope() {
  const cv = useRef<HTMLCanvasElement>(null), was = useRef(false)
  useFrame(() => {
    const c = cv.current, a = engine.graph?.meter('master')
    if (!c || !a) return
    const d = new Float32Array(a.fftSize)
    a.getFloatTimeDomainData(d)
    const loud = d.some((v) => Math.abs(v) > 0.001)
    if (!loud && !was.current) return
    was.current = loud
    const g = c.getContext('2d')!, dpr = devicePixelRatio || 1
    c.width = 96 * dpr; c.height = 28 * dpr
    g.scale(dpr, dpr); g.strokeStyle = T.play; g.lineWidth = 1.2; g.beginPath()
    for (let i = 0; i < 96; i++) g.lineTo(i, 14 - d[Math.floor((i / 96) * d.length)] * 13)
    g.stroke()
  })
  return <canvas className="scope" ref={cv} data-hint="Master output." aria-hidden />
}

export function Transport({ onHelp }: { onHelp: () => void }) {
  const p = useStore((s) => s.project), ui = useStore((s) => s.ui), h = useStore((s) => s.history)
  const file = useRef<HTMLInputElement>(null)
  const pat = p.patterns.find((x) => x.id === ui.patternId)!
  return (
    <div className="top">
      <div className="brand"><svg width="22" height="22" viewBox="0 0 32 32" aria-hidden><circle cx="16" cy="16" r="15" fill={T.play} /><path d="M9.5 12v8M16 7v18M22.5 10v12" stroke="#101715" strokeWidth="3" strokeLinecap="round" /></svg>PoolBoard</div>
      <button onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        openMenu(r.left, r.bottom + 4, [
          { label: 'New project', run: newProject }, { label: 'Open project…', run: () => file.current!.click() }, { label: 'Save project file', run: saveFile },
          { label: ui.mode === 'song' ? 'Export song as WAV' : 'Export pattern as WAV', run: () => void exportWav() }, { label: 'Load demo song', run: loadDemo }, { label: 'Load vocal demo', run: loadVocalDemo },
        ])
      }}>File</button>
      <input ref={file} type="file" accept=".poolboard,.zip" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void openFile(f) }} />
      <input type="text" aria-label="Project name" value={p.name} style={{ width: 130 }} onChange={(e) => { const v = e.target.value; edit((d) => { d.name = v }, 'name') }} />
      <button className="icon bare" aria-label="Undo" data-hint="Undo (Ctrl+Z)." disabled={!h.past.length} onClick={() => useStore.getState().undo()}><Icon n="undo" /></button>
      <button className="icon bare" aria-label="Redo" data-hint="Redo (Ctrl+Y)." disabled={!h.future.length} onClick={() => useStore.getState().redo()}><Icon n="undo" flip /></button>
      <div className="sep" />
      <Choice label="Play mode" value={ui.mode} onChange={setMode} options={[{ v: 'pattern', label: 'Pattern', hint: 'Play and loop the selected pattern.' }, { v: 'song', label: 'Song', hint: 'Play the playlist.' }]} />
      <div className="transport row" style={{ gap: 3 }}>
        <button className={`play ${ui.playing ? 'on' : ''}`} aria-label="Play" data-hint="Play from the start marker (Space)." onClick={() => void play()}><Icon n="play" /></button>
        <button aria-label="Stop" data-hint="Stop (Space)." onClick={stop}><Icon n="stop" /></button>
        <button className={`rec ${ui.armed ? 'on' : ''}`} aria-label="Record notes" aria-pressed={ui.armed} data-hint="Record what you play into the selected pattern while it loops." onClick={() => { setUi({ armed: !ui.armed }); if (!ui.armed) setMode('pattern') }}><Icon n="rec" /></button>
      </div>
      <Clock />
      <NumberBox label="Tempo" value={p.bpm} min={40} max={240} digits={Number.isInteger(p.bpm) ? 0 : 1} suffix=" BPM" onChange={(v) => edit((d) => { d.bpm = v }, 'bpm')} />
      <Scope />
      <div className="sep" />
      <select aria-label="Pattern" value={pat.id} onChange={(e) => selectPattern(e.target.value)} data-hint="The pattern shown in the channel rack and piano roll.">{p.patterns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      <button className="icon" aria-label="New pattern" data-hint="Add an empty pattern." onClick={() => addPattern()}><Icon n="plus" /></button>
      <button className="icon bare" aria-label="Pattern options" onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        openMenu(r.left, r.bottom + 4, [
          { label: 'Rename pattern', run: () => { const n = prompt('Pattern name', pat.name)?.trim(); if (n) edit((d) => { d.patterns.find((x) => x.id === pat.id)!.name = n }) } },
          { label: 'Duplicate pattern', run: () => addPattern(pat.id) }, { label: 'Delete pattern', danger: true, disabled: p.patterns.length < 2, run: () => deletePattern(pat.id) },
        ])
      }}><Icon n="more" /></button>
      <div className="busy" aria-live="polite">{ui.rendering > 0 ? `Rendering ${ui.rendering}` : ''}</div>
      <div className="grow" />
      <Toggle on={ui.midi ?? false} onChange={() => void connectMidi()} hint="Connect a MIDI keyboard (Chrome, Edge and Firefox).">MIDI</Toggle>
      <button className="bare" onClick={onHelp}>Shortcuts</button>
    </div>
  )
}
