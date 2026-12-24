import { useRef } from 'react'
import { automate, edit, setUi, useStore } from '../state/store'
import { newTrack, uid } from '../state/defaults'
import type { Fx, MixTrack } from '../state/types'
import { engine } from '../audio/engine'
import { FX_DEFS, FX_ORDER, makeFx, PAN_DEF, toNorm, VOL_DEF } from '../audio/effects/defs'
import { format, Knob, openMenu, Toggle, useFrame } from './widgets'
import { Icon } from './icons'

function Fader({ t, onChange }: { t: MixTrack; onChange: (v: number) => void }) {
  const bar = useRef<HTMLElement>(null), shown = useRef(0)
  useFrame(() => {
    const pk = engine.peak(t.id), v = Math.max(pk, shown.current * 0.9)
    if (v < 0.0005 && shown.current < 0.0005) return
    shown.current = v
    const n = Math.min(1, Math.max(0, 1 + (20 * Math.log10(Math.max(v, 1e-5))) / 54))
    if (bar.current) bar.current.style.clipPath = `inset(${(1 - n) * 100}% 0 0 0)`
  })
  const drag = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const el = e.currentTarget as HTMLElement, r = el.getBoundingClientRect()
    el.setPointerCapture(e.pointerId)
    let y = e.clientY, v = t.vol
    const mv = (m: PointerEvent) => { v = Math.min(1.25, Math.max(0, v + ((y - m.clientY) / r.height) * 1.25 * (m.shiftKey ? 0.2 : 1))); y = m.clientY; onChange(v) }
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up) }
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up)
  }
  return (
    <div className="fader">
      <div className="rail" role="slider" tabIndex={0} aria-label={`${t.name} volume`} aria-valuemin={0} aria-valuemax={125} aria-valuenow={Math.round(t.vol * 100)} data-hint="Volume. Double-click to reset, right-click to automate."
        onPointerDown={drag} onDoubleClick={() => onChange(0.8)} onContextMenu={(e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [{ label: 'Create automation clip', run: () => automate({ kind: 'track', id: t.id, param: 'vol' }, toNorm(VOL_DEF, t.vol)) }, { label: 'Reset', run: () => onChange(0.8) }]) }}
        onKeyDown={(e) => { const d = { ArrowUp: 0.02, ArrowDown: -0.02 }[e.key]; if (d) { e.preventDefault(); onChange(Math.min(1.25, Math.max(0, t.vol + d))) } }}>
        <div className="cap" style={{ bottom: `calc(7px + (100% - 14px) * ${t.vol / 1.25})` }} />
      </div>
      <div className="meter" aria-hidden><i ref={bar} /></div>
    </div>
  )
}

function FxCard({ f, i, t }: { f: Fx; i: number; t: MixTrack }) {
  const channels = useStore((s) => s.project.channels), def = FX_DEFS[f.type]
  const upd = (fn: (l: Fx[]) => void, key?: string) => edit((p) => { fn(p.tracks.find((x) => x.id === t.id)!.fx as Fx[]) }, key && `${key}:${f.id}`)
  return (
    <div className={`fx ${f.on ? '' : 'bypassed'}`}>
      <header>
        <Toggle on={f.on} onChange={(v) => upd((l) => { l[i].on = v })} hint="Turn the effect on or off.">{def.label}</Toggle>
        <div className="grow" />
        <button className="icon bare" aria-label={`Move ${def.label} up`} disabled={i === 0} onClick={() => upd((l) => { l.splice(i - 1, 0, l.splice(i, 1)[0]) })}><Icon n="up" /></button>
        <button className="icon bare" aria-label={`Move ${def.label} down`} disabled={i === t.fx.length - 1} onClick={() => upd((l) => { l.splice(i + 1, 0, l.splice(i, 1)[0]) })}><Icon n="down" /></button>
        <button className="icon bare" aria-label={`Remove ${def.label}`} onClick={() => edit((p) => { p.tracks.find((x) => x.id === t.id)!.fx.splice(i, 1); p.clips = p.clips.filter((c) => c.kind !== 'auto' || c.target.id !== f.id) })}><Icon n="close" /></button>
      </header>
      <div className="knobs">
        {f.type === 'sidechain' && <label className="pick">Ducks when this plays<select value={f.source ?? ''} onChange={(e) => { const v = e.target.value; upd((l) => { if (v) l[i].source = v; else delete l[i].source }) }}><option value="">Choose a channel</option>{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        {def.params.map((d) => d.options && d.key !== 'time'
          ? <label className="pick" key={d.key}>{d.label}<select value={f.params[d.key] ?? d.def} onChange={(e) => { const v = +e.target.value; upd((l) => { l[i].params[d.key] = v }) }}>{d.options.map((o, k) => <option key={o} value={k}>{o}</option>)}</select></label>
          : <Knob key={d.key} def={d} value={f.params[d.key] ?? d.def} onChange={(v) => upd((l) => { l[i].params[d.key] = v }, d.key)} onAutomate={(n) => automate({ kind: 'fx', id: f.id, param: d.key }, n)} />)}
      </div>
    </div>
  )
}

export function Mixer() {
  const p = useStore((s) => s.project), trackId = useStore((s) => s.ui.trackId)
  const sel = p.tracks.find((t) => t.id === trackId) ?? p.tracks[0]
  const upd = (id: string, fn: (t: MixTrack) => void, key?: string) => edit((d) => { fn(d.tracks.find((t) => t.id === id)! as MixTrack) }, key && `${key}:${id}`)
  return (
    <div className="mixer">
      <div className="strips">
        {p.tracks.map((t, i) => (
          <div key={t.id} className={`strip ${t.id === sel.id ? 'on' : ''} ${i ? '' : 'master'}`} onPointerDown={() => setUi({ trackId: t.id })} onFocus={() => setUi({ trackId: t.id })}>
            <input type="text" aria-label="Track name" value={t.name} onChange={(e) => { const v = e.target.value; upd(t.id, (d) => { d.name = v }, 'tname') }} />
            <Knob small def={PAN_DEF} value={t.pan} hint={`${t.name} pan`} onChange={(v) => upd(t.id, (d) => { d.pan = v }, 'tpan')} onAutomate={(n) => automate({ kind: 'track', id: t.id, param: 'pan' }, n)} />
            <Fader t={t} onChange={(v) => upd(t.id, (d) => { d.vol = v }, 'tvol')} />
            <span>{format(VOL_DEF, t.vol)}</span>
            <div className="row" style={{ gap: 3 }}>
              <Toggle className="icon mute" on={t.mute} onChange={(v) => upd(t.id, (d) => { d.mute = v })} hint="Mute">M</Toggle>
              {i > 0 && <Toggle className="icon solo" on={t.solo} onChange={(v) => upd(t.id, (d) => { d.solo = v })} hint="Solo">S</Toggle>}
            </div>
          </div>
        ))}
        <button style={{ alignSelf: 'center', margin: '0 8px' }} onClick={() => { const t = newTrack(`Track ${p.tracks.length}`); edit((d) => { d.tracks.push(t) }); setUi({ trackId: t.id }) }}><Icon n="plus" />Track</button>
      </div>
      <div className="fxrack">
        <div className="bar">
          <h2 className="grow">{sel.name} effects</h2>
          <button className="primary" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left, r.bottom + 4, FX_ORDER.map((type) => ({ label: FX_DEFS[type].label, run: () => upd(sel.id, (d) => { d.fx.push(makeFx(uid(), type, {}, type === 'sidechain' ? p.channels.find((c) => /kick/i.test(c.name))?.id : undefined)) }) }))) }}><Icon n="plus" />Effect</button>
          {sel.id !== p.tracks[0].id && <button className="icon bare" aria-label="Track options" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.right - 170, r.bottom + 4, [{ label: 'Delete track', danger: true, run: () => edit((d) => { const gone = d.tracks.find((t) => t.id === sel.id)!, ids = new Set([gone.id, ...gone.fx.map((f) => f.id)]); d.tracks = d.tracks.filter((t) => t.id !== sel.id); for (const c of d.channels) if (c.track === sel.id) c.track = d.tracks[0].id; d.clips = d.clips.filter((c) => c.kind !== 'auto' || !ids.has(c.target.id)); for (const c of d.clips) if (c.kind === 'audio' && c.track === sel.id) c.track = d.tracks[0].id }) }]) }}><Icon n="more" /></button>}
        </div>
        <div className="fxlist">
          {sel.fx.length ? sel.fx.map((f, i) => <FxCard key={f.id} f={f} i={i} t={sel} />) : <div className="empty">No effects yet. Sound flows through them from top to bottom.</div>}
        </div>
      </div>
    </div>
  )
}
