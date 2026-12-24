import { useRef, useState } from 'react'
import { addChannel, addSample, channelFromSound, deleteSound, duplicateSound, edit, importFiles, openSound, selectPattern, selectSound, setUi, toast, useStore } from '../state/store'
import { SYNTH_PRESETS } from '../state/defaults'
import { engine } from '../audio/engine'
import type { Sound } from '../state/types'
import { openMenu } from './widgets'
import { Icon } from './icons'

function SoundItem({ s }: { s: Sound }) {
  const on = useStore((st) => st.ui.brush.kind === 'sound' && st.ui.brush.id === s.id)
  return (
    <div className={`item ${on ? 'on' : ''}`} draggable data-hint="Click to hear and pick it. Double-click to edit. Drag it onto the playlist."
      onDragStart={(e) => { e.dataTransfer.setData('pb/sound', s.id); e.dataTransfer.effectAllowed = 'copy' }}
      onContextMenu={(e) => { e.preventDefault(); menu(e.clientX, e.clientY) }}>
      <i className="dot" style={{ background: s.color }} />
      <button className="name" onClick={() => { selectSound(s.id); void engine.previewSound(s).catch((e) => toast(e.message, true)) }} onDoubleClick={() => openSound(s.id)}>{s.name}</button>
      <button className="icon" aria-label={`Options for ${s.name}`} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); menu(r.left, r.bottom) }}><Icon n="more" /></button>
    </div>
  )
  function menu(x: number, y: number) {
    openMenu(x, y, [
      { label: 'Edit sound', run: () => openSound(s.id) }, { label: 'Add as channel', run: () => channelFromSound(s.id) }, { label: 'Duplicate', run: () => duplicateSound(s.id) },
      { label: 'Rename', run: () => { const n = prompt('Sound name', s.name)?.trim(); if (n) edit((p) => { p.sounds.find((q) => q.id === s.id)!.name = n }) } },
      { label: 'Delete', danger: true, run: () => deleteSound(s.id) },
    ])
  }
}

export function Browser() {
  const p = useStore((s) => s.project), brush = useStore((s) => s.ui.brush)
  const file = useRef<HTMLInputElement>(null)
  const [rec, setRec] = useState<{ stop(): Promise<AudioBuffer | null> } | null>(null)
  const [level, setLevel] = useState(0)
  const mine = p.sounds.filter((s) => !s.id.startsWith('builtin:')), factory = p.sounds.filter((s) => s.id.startsWith('builtin:'))
  const record = async () => {
    if (rec) {
      setRec(null); setLevel(0)
      const b = await rec.stop()
      if (b && b.duration > 0.1) { await addSample(`Recording ${p.samples.filter((s) => s.name.startsWith('Recording')).length + 1}`, b); setUi({ dock: 'sample' }) } else toast('Nothing was recorded.', true)
      return
    }
    try { setRec(await engine.record(setLevel)) } catch (e) {
      const err = e as Error
      toast(err.name === 'NotAllowedError' ? 'Microphone access was not allowed. Enable it in the address bar and try again.' : err.name === 'NotFoundError' ? 'No microphone found.' : err.message, true)
    }
  }
  return (
    <div className="side">
      <div className="actions">
        <button className="primary" data-hint="Add WAV, MP3, OGG, M4A or FLAC files. You can also drop them anywhere." onClick={() => file.current!.click()}>Import</button>
        <button onClick={() => void record()} data-hint="Record your voice from the microphone. Use headphones if the song is playing." style={rec ? { background: `color-mix(in srgb, var(--bad) ${50 + level * 50}%, var(--raise))` } : undefined}><Icon n={rec ? 'stop' : 'rec'} />{rec ? 'Stop' : 'Record'}</button>
        <input ref={file} type="file" accept="audio/*" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void importFiles(f) }} />
      </div>
      <div className="list">
        <h3>Patterns</h3>
        {p.patterns.map((x) => (
          <div key={x.id} className={`item ${brush.kind === 'pattern' && brush.id === x.id ? 'on' : ''}`} draggable data-hint="Click to edit this pattern and place it in the playlist." onDragStart={(e) => e.dataTransfer.setData('pb/pattern', x.id)}>
            <i className="dot" style={{ background: x.color, borderRadius: 2 }} /><button className="name" onClick={() => selectPattern(x.id)}>{x.name}</button>
          </div>
        ))}
        <h3>Your sounds</h3>
        {mine.length ? mine.map((s) => <SoundItem key={s.id} s={s} />) : <div className="empty">Import an acapella or record your voice to start chopping.</div>}
        <h3>Factory sounds</h3>
        {factory.map((s) => <SoundItem key={s.id} s={s} />)}
        <h3>Synths</h3>
        {Object.entries(SYNTH_PRESETS).map(([name, inst]) => (
          <div key={name} className="item" data-hint="Add this synth as a new channel.">
            <i className="dot" style={{ background: 'none', boxShadow: 'inset 0 0 0 2px var(--dim)' }} />
            <button className="name" onClick={() => { addChannel(structuredClone(inst), name); setUi({ dock: 'rack' }); toast(`${name} added to the channel rack`) }}>{name}</button>
          </div>
        ))}
      </div>
    </div>
  )
}
