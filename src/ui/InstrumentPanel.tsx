import { edit, getUi, openSound, setUi, useStore } from '../state/store'
import { SYNTH_PRESETS, uid } from '../state/defaults'
import type { Adsr, Channel, SamplerParams, SynthParams, Wave } from '../state/types'
import { DIVISION_LABELS, DIVISIONS, type ParamDef } from '../audio/effects/defs'
import { Choice, Knob, openMenu, Toggle } from './widgets'
import { Icon } from './icons'

const ENV: ParamDef[] = [
  { key: 'a', label: 'Attack', min: 0.001, max: 3, def: 0.005, curve: 'log', unit: 's' }, { key: 'd', label: 'Decay', min: 0.005, max: 3, def: 0.15, curve: 'log', unit: 's' },
  { key: 's', label: 'Sustain', min: 0, max: 1, def: 0.8, unit: '%' }, { key: 'r', label: 'Release', min: 0.005, max: 5, def: 0.1, curve: 'log', unit: 's' },
]
const S: Record<string, ParamDef> = Object.fromEntries(([
  { key: 'mix2', label: 'Osc 2', min: 0, max: 1, def: 0, unit: '%' }, { key: 'octave2', label: 'Octave 2', min: -2, max: 2, def: 0, step: 1 },
  { key: 'unison', label: 'Unison', min: 1, max: 7, def: 1, step: 1 }, { key: 'detune', label: 'Detune', min: 0, max: 60, def: 12, unit: 'ct' },
  { key: 'sub', label: 'Sub', min: 0, max: 1, def: 0, unit: '%' }, { key: 'noise', label: 'Noise', min: 0, max: 1, def: 0, unit: '%' }, { key: 'fm', label: 'FM', min: 0, max: 1, def: 0, unit: '%' },
  { key: 'cutoff', label: 'Cutoff', min: 40, max: 16000, def: 6000, curve: 'log', unit: 'Hz' }, { key: 'res', label: 'Reso', min: 0, max: 24, def: 1, unit: 'dB' },
  { key: 'envAmt', label: 'Env amount', min: -60, max: 60, def: 0, unit: 'st' }, { key: 'drive', label: 'Drive', min: 0, max: 1, def: 0, unit: '%' },
  { key: 'lfoAmt', label: 'Amount', min: 0, max: 60, def: 0, unit: 'st' },
] as ParamDef[]).map((d) => [d.key, d]))
const WAVES: { v: Wave; label: string }[] = [{ v: 'sine', label: 'Sine' }, { v: 'triangle', label: 'Tri' }, { v: 'sawtooth', label: 'Saw' }, { v: 'square', label: 'Square' }]

function Env({ e, set, color }: { e: Adsr; set: (k: keyof Adsr, v: number) => void; color: string }) {
  return <div className="knobs">{ENV.map((d) => <Knob key={d.key} def={d} value={e[d.key as keyof Adsr]} color={color} onChange={(v) => set(d.key as keyof Adsr, v)} />)}</div>
}

export function InstrumentPanel({ c }: { c: Channel }) {
  const p = useStore((s) => s.project)
  const upd = (fn: (d: Channel) => void, key?: string) => edit((d) => { fn(d.channels.find((x) => x.id === c.id)! as Channel) }, key && `${key}:${c.id}`)
  const inst = c.inst
  const sampler = (fn: (i: SamplerParams) => void, key?: string) => upd((d) => fn(d.inst as SamplerParams), key)
  const synth = (fn: (i: SynthParams) => void, key?: string) => upd((d) => fn(d.inst as SynthParams), key)
  const K = (k: string) => inst.kind === 'synth' && <Knob key={k} def={S[k]} color={c.color} value={inst[k as 'cutoff']} onChange={(v) => synth((i) => { i[k as 'cutoff'] = v }, k)} />
  return (
    <div className="inst">
      <div className="row">
        <input type="text" className="grow" aria-label="Channel name" value={c.name} onChange={(e) => { const v = e.target.value; upd((d) => { d.name = v }, 'cname') }} />
        <select aria-label="Mixer track" data-hint="Mixer track this channel plays through." value={p.tracks.some((t) => t.id === c.track) ? c.track : p.tracks[0].id} onChange={(e) => { const v = e.target.value; upd((d) => { d.track = v }) }}>{p.tracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        <button className="icon bare" aria-label="Channel options" onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect(), i = p.channels.findIndex((x) => x.id === c.id)
          const shift = (d: number) => edit((q) => { const [x] = q.channels.splice(i, 1); q.channels.splice(i + d, 0, x) })
          openMenu(r.right - 170, r.bottom + 4, [
            { label: 'Piano roll', run: () => setUi({ dock: 'piano' }) },
            { label: 'Move up', disabled: i === 0, run: () => shift(-1) }, { label: 'Move down', disabled: i === p.channels.length - 1, run: () => shift(1) },
            { label: 'Duplicate', run: () => { const id = uid(); edit((q) => { q.channels.splice(i + 1, 0, { ...structuredClone(c), id, name: `${c.name} 2` }); for (const pt of q.patterns) if (pt.notes[c.id]) pt.notes[id] = pt.notes[c.id].map((n) => ({ ...n, id: uid() })) }); setUi({ channelId: id }) } },
            { label: 'Clear notes in this pattern', run: () => edit((q) => { delete q.patterns.find((x) => x.id === getUi().patternId)!.notes[c.id] }) },
            { label: 'Delete channel', danger: true, run: () => edit((q) => { q.channels.splice(i, 1); for (const pt of q.patterns) delete pt.notes[c.id]; for (const t of q.tracks) for (const f of t.fx) if (f.source === c.id) delete f.source; q.clips = q.clips.filter((x) => x.kind !== 'auto' || x.target.id !== c.id) }) },
          ])
        }}><Icon n="more" /></button>
      </div>
      {inst.kind === 'sampler' ? <>
        <div className="row">
          <select className="grow" aria-label="Sound" value={inst.soundId ?? ''} onChange={(e) => { const v = e.target.value; sampler((i) => { i.soundId = v || null }) }}>
            {!inst.soundId && <option value="">Choose a sound</option>}
            {p.sounds.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button disabled={!inst.soundId} onClick={() => openSound(inst.soundId!)}>Edit sound</button>
        </div>
        <div className="group">
          <h3>Keys</h3>
          <Choice label="Keys" value={inst.keys} onChange={(v) => sampler((i) => { i.keys = v })} options={[
            { v: 'resample', label: 'Resample', hint: 'Classic sampler: higher notes play faster.' }, { v: 'stretch', label: 'Stretch', hint: 'Every note keeps the original length. Best for singing with a vocal.' },
            { v: 'slices', label: 'Slices', hint: 'Each key from C4 up plays one slice of the sound.' }]} />
          <div className="row">
            <Toggle on={inst.gate} onChange={(v) => sampler((i) => { i.gate = v })} hint="On: the sound stops when the note ends. Off: it always plays to its end.">Cut at note end</Toggle>
            <Toggle on={inst.loop} onChange={(v) => sampler((i) => { i.loop = v; if (v) i.gate = true })} hint="Repeat the sound for as long as the note lasts.">Loop</Toggle>
          </div>
        </div>
        <div className="group"><h3>Volume envelope</h3><Env e={inst.env} color={c.color} set={(k, v) => sampler((i) => { i.env[k] = v }, `env${k}`)} /></div>
      </> : <>
        <select aria-label="Preset" value="" onChange={(e) => { const v = SYNTH_PRESETS[e.target.value]; if (v) upd((d) => { d.inst = structuredClone(v) }) }}>
          <option value="">Load a preset</option>{Object.keys(SYNTH_PRESETS).map((n) => <option key={n}>{n}</option>)}
        </select>
        <div className="group"><h3>Oscillators</h3>
          <div className="row"><Choice label="Oscillator 1" value={inst.wave} options={WAVES} onChange={(v) => synth((i) => { i.wave = v })} /><span className="dim">Osc 1</span></div>
          <div className="row"><Choice label="Oscillator 2" value={inst.wave2} options={WAVES} onChange={(v) => synth((i) => { i.wave2 = v })} /><span className="dim">Osc 2</span></div>
          <div className="knobs">{['mix2', 'octave2', 'unison', 'detune', 'sub', 'noise', 'fm'].map(K)}</div>
        </div>
        <div className="group"><h3>Filter</h3><div className="knobs">{['cutoff', 'res', 'envAmt', 'drive'].map(K)}</div></div>
        <div className="group"><h3>Wobble (LFO on the cutoff)</h3>
          <div className="row">
            <Choice label="LFO shape" value={inst.lfoShape} options={WAVES} onChange={(v) => synth((i) => { i.lfoShape = v })} />
          </div>
          <div className="knobs">
            <Knob def={{ key: 'lfoRate', label: 'Rate', min: 0, max: DIVISIONS.length - 1, def: 4, step: 1, options: DIVISION_LABELS }} color={c.color}
              value={DIVISIONS.reduce((b, d, i) => (Math.abs(d - inst.lfoRate) < Math.abs(DIVISIONS[b] - inst.lfoRate) ? i : b), 0)} onChange={(v) => synth((i) => { i.lfoRate = DIVISIONS[v] }, 'lfoRate')} />
            {K('lfoAmt')}
          </div>
        </div>
        <div className="group"><h3>Volume envelope</h3><Env e={inst.env} color={c.color} set={(k, v) => synth((i) => { i.env[k] = v }, `env${k}`)} /></div>
        <div className="group"><h3>Filter envelope</h3><Env e={inst.fenv} color={c.color} set={(k, v) => synth((i) => { i.fenv[k] = v }, `fenv${k}`)} /></div>
      </>}
    </div>
  )
}
