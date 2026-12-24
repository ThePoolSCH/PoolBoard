import { memo } from 'react'
import { addChannel, edit, setUi, useStore } from '../state/store'
import { patternLengths, samplerParams, SYNTH_PRESETS, uid } from '../state/defaults'
import { PAN_DEF, VOL_DEF } from '../audio/effects/defs'
import { SLICE_BASE } from '../audio/instruments'
import type { Channel, Note, Pattern, Project } from '../state/types'
import { automate } from '../state/store'
import { Knob, openMenu, Toggle } from './widgets'
import { Icon } from './icons'
import { InstrumentPanel } from './InstrumentPanel'

/** Pitch the step sequencer writes for a channel. */
export function stepPitch(p: Project, c: Channel): number {
  const inst = c.inst
  if (inst.kind === 'synth') return 36 + p.scale.root
  return inst.keys === 'slices' ? SLICE_BASE : p.sounds.find((s) => s.id === inst.soundId)?.root ?? 60
}
const isSteps = (notes: Note[], pitch: number) => notes.every((n) => n.pitch === pitch && Math.abs(n.start * 4 - Math.round(n.start * 4)) < 1e-6 && n.len <= 0.25 + 1e-6)

const Steps = memo(function Steps({ c, pat, pitch }: { c: Channel; pat: Pattern; pitch: number }) {
  const notes = pat.notes[c.id] ?? [], count = Math.round(pat.len * 4)
  const width = count * 25 + Math.floor(count / 4) * 4 - 3
  if (!isSteps(notes, pitch)) {
    const lo = Math.min(...notes.map((n) => n.pitch)), hi = Math.max(...notes.map((n) => n.pitch)), span = Math.max(4, hi - lo)
    return <button className="mini" style={{ width }} aria-label={`Open ${c.name} in the piano roll`} data-hint="This channel has notes. Click to open the piano roll." onClick={() => setUi({ channelId: c.id, dock: 'piano' })}>
      {notes.filter((n) => n.start < pat.len).map((n) => <i key={n.id} style={{ left: `${(n.start / pat.len) * 100}%`, width: `max(2px, calc(${(Math.min(n.len, pat.len - n.start) / pat.len) * 100}% - 1px))`, top: 3 + (1 - (n.pitch - lo) / span) * 19 }} />)}
    </button>
  }
  const on = new Set(notes.map((n) => Math.round(n.start * 4)))
  const setStep = (i: number, v: boolean) => edit((d) => {
    const list = (d.patterns.find((x) => x.id === pat.id)!.notes[c.id] ??= [])
    const at = list.findIndex((n) => Math.round(n.start * 4) === i)
    if (v && at < 0) list.push({ id: uid(), start: i / 4, len: 0.25, pitch, vel: 0.85 })
    if (!v && at >= 0) list.splice(at, 1)
  }, `steps:${c.id}`)
  return (
    <div className="steps" role="group" aria-label={`${c.name} steps`} data-hint="Click or drag to turn steps on and off.">
      {Array.from({ length: count }, (_, i) => (
        <button key={i} aria-label={`Step ${i + 1}`} aria-pressed={on.has(i)} className={`${on.has(i) ? 'on' : ''} ${Math.floor(i / 4) % 2 ? 'alt' : ''}`}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.preventDefault()
            const v = !on.has(i)
            setStep(i, v)
            const row = e.currentTarget.parentElement!
            const mv = (m: PointerEvent) => { const el = document.elementFromPoint(m.clientX, m.clientY); if (el?.parentElement === row) setStep([...row.children].indexOf(el), v) }
            const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up) }
            addEventListener('pointermove', mv); addEventListener('pointerup', up)
          }}
          onKeyDown={(e) => { if (e.key === 'Enter') setStep(i, !on.has(i)) }} />
      ))}
    </div>
  )
})

export function ChannelRack() {
  const p = useStore((s) => s.project), ui = useStore((s) => s.ui)
  const pat = p.patterns.find((x) => x.id === ui.patternId)!
  const upd = (id: string, fn: (c: Channel) => void, key?: string) => edit((d) => { fn(d.channels.find((c) => c.id === id)! as Channel) }, key && `${key}:${id}`)
  const sel = p.channels.find((c) => c.id === ui.channelId)
  return (
    <div className="rack">
      <div className="chans">
        {p.channels.map((c) => (
          <div key={c.id} className={`chan ${c.id === ui.channelId ? 'on' : ''}`} style={{ ['--c' as string]: c.color }}>
            <div className="left">
              <Toggle className="icon mute" on={c.mute} onChange={(v) => upd(c.id, (d) => { d.mute = v })} hint="Mute">M</Toggle>
              <Toggle className="icon solo" on={c.solo} onChange={(v) => upd(c.id, (d) => { d.solo = v })} hint="Solo">S</Toggle>
              <Knob small def={PAN_DEF} value={c.pan} color={c.color} hint={`${c.name} pan`} onChange={(v) => upd(c.id, (d) => { d.pan = v }, 'pan')} onAutomate={(n) => automate({ kind: 'channel', id: c.id, param: 'pan' }, n)} />
              <Knob small def={VOL_DEF} value={c.vol} color={c.color} hint={`${c.name} volume`} onChange={(v) => upd(c.id, (d) => { d.vol = v }, 'vol')} onAutomate={(n) => automate({ kind: 'channel', id: c.id, param: 'vol' }, n)} />
              <button className="cname" data-hint="Click to select, double-click to open the piano roll." onClick={() => setUi({ channelId: c.id })} onDoubleClick={() => setUi({ channelId: c.id, dock: 'piano' })}>{c.name}</button>
            </div>
            <Steps c={c} pat={pat} pitch={stepPitch(p, c)} />
          </div>
        ))}
        <div className="row" style={{ marginTop: 10 }}>
          <button onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            openMenu(r.left, r.top - 8, [
              ...p.sounds.map((s) => ({ label: s.name, run: () => { addChannel(samplerParams(s.id), s.name, s.color) } })),
              ...Object.entries(SYNTH_PRESETS).map(([n, i]) => ({ label: `Synth: ${n}`, run: () => { addChannel(structuredClone(i), n) } })),
            ].slice(0, 26))
          }}><Icon n="plus" />Add channel</button>
          <span className="dim">Pattern length</span>
          <select aria-label="Pattern length" value={pat.len} onChange={(e) => { const v = +e.target.value; edit((d) => { d.patterns.find((x) => x.id === pat.id)!.len = v }) }}>
            {patternLengths(pat.len).map((b) => <option key={b} value={b}>{b === 2 ? 'Half bar' : `${b / 4} bar${b > 4 ? 's' : ''}`}</option>)}
          </select>
        </div>
      </div>
      {sel && <InstrumentPanel key={sel.id} c={sel} />}
    </div>
  )
}
