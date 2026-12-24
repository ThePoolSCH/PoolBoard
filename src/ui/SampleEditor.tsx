import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { channelFromSound, duplicateSound, edit, freeRow, getProject, getUi, makeClip, toast, useStore } from '../state/store'
import { defaultEdit, noteName, SLICE_LIMIT } from '../state/defaults'
import type { CurvePoint, Sound, SoundEdit } from '../state/types'
import { bank } from '../audio/bank'
import { engine } from '../audio/engine'
import { detectOnsets, detectRoot, drawWave } from '../audio/analysis'
import { evalCurve, srcToDst } from '../audio/curves'
import { outFraction, trimRange } from '../audio/renderEdit'
import type { ParamDef } from '../audio/effects/defs'
import { Choice, Knob, NumberBox, Toggle, useFrame, openMenu } from './widgets'
import { Icon } from './icons'
import { alpha, T } from './theme'

type Tool = 'pitch' | 'warp' | 'slice'
const D: Record<string, ParamDef> = Object.fromEntries(([
  { key: 'ratio', label: 'Stretch', min: 0.25, max: 8, def: 1, curve: 'log', unit: '%' },
  { key: 'semitones', label: 'Pitch', min: -24, max: 24, def: 0, step: 1, unit: 'st' }, { key: 'cents', label: 'Fine', min: -100, max: 100, def: 0, step: 1, unit: 'ct' },
  { key: 'formant', label: 'Formant', min: -12, max: 12, def: 0, unit: 'st' }, { key: 'gain', label: 'Gain', min: -24, max: 24, def: 0, unit: 'dB' },
  { key: 'fadeIn', label: 'Fade in', min: 0, max: 2, def: 0, unit: 's' }, { key: 'fadeOut', label: 'Fade out', min: 0, max: 4, def: 0, unit: 's' },
  { key: 'drive', label: 'Drive', min: 0, max: 1, def: 0, unit: '%' }, { key: 'crush', label: 'Crush', min: 0, max: 1, def: 0, unit: '%' },
] as ParamDef[]).map((d) => [d.key, d]))

const line = (...p: [number, number][]): CurvePoint[] => p.map(([t, v]) => ({ t, v }))
const BENDS: Record<string, () => CurvePoint[]> = {
  'Rise an octave': () => line([0, 0], [0.35, 0], [1, 12]), 'Fall an octave': () => line([0, 0], [0.35, 0], [1, -12]), 'Scoop in': () => line([0, -5], [0.18, 0], [1, 0]),
  'Drop at the end': () => line([0, 0], [0.8, 0], [1, -12]), 'Vibrato': () => Array.from({ length: 49 }, (_, i) => ({ t: i / 48, v: +(Math.min(1, i / 16) * 0.7 * Math.sin((i * Math.PI) / 2)).toFixed(2) })),
  'Stairs up': () => [0, 3, 7, 12].flatMap((v, i) => [{ t: i / 4 + (i ? 0.002 : 0), v }, { t: (i + 1) / 4, v }]), 'Siren': () => Array.from({ length: 17 }, (_, i) => ({ t: i / 16, v: i % 2 ? 7 : 0 })),
}

/** Latest render of a sound, keeping the previous one on screen while a new one is made. */
function useRendered(s: Sound | undefined): AudioBuffer | null {
  const [buf, setBuf] = useState<{ id: string; b: AudioBuffer } | null>(null)
  useEffect(() => {
    if (!s) return
    let live = true
    const hit = bank.peek(s)
    if (hit) { setBuf({ id: s.id, b: hit }); return }
    const t = setTimeout(() => void bank.render(s).then((b) => { if (live) setBuf({ id: s.id, b }) }, (e) => live && toast(e.message, true)), 90)
    return () => { live = false; clearTimeout(t) }
  }, [s?.edit, s?.sampleId, s?.id])
  return buf && buf.id === s?.id ? buf.b : null
}

/** Canvas filling its parent, redrawn on every render of its owner. */
function FillCanvas({ draw, onDown, onHover, label, hint, className = '', children }: { draw: (g: CanvasRenderingContext2D, w: number, h: number) => void; onDown?: (x: number, y: number, e: React.PointerEvent, w: number, h: number) => ((x: number, y: number) => void) | { move: (x: number, y: number) => void; up: () => void } | void; onHover?: (x: number, y: number, w: number) => string; label: string; hint: string; className?: string; children?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => { const ro = new ResizeObserver(() => setSize({ w: box.current!.clientWidth, h: box.current!.clientHeight })); ro.observe(box.current!); return () => ro.disconnect() }, [])
  useLayoutEffect(() => {
    const c = cv.current!, r = devicePixelRatio || 1
    if (!size.w || !size.h) return
    c.width = Math.round(size.w * r); c.height = Math.round(size.h * r)
    const g = c.getContext('2d')!
    g.scale(r, r); g.font = `500 11px ${T.font}`; g.textBaseline = 'middle'
    draw(g, size.w, size.h)
  })
  const at = (e: { clientX: number; clientY: number }) => { const r = cv.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const }
  return (
    <div className={`fixed-canvas ${className}`} ref={box} data-hint={hint}>
      <canvas ref={cv} role="img" aria-label={label} onContextMenu={(e) => e.preventDefault()}
        onPointerMove={(e) => { if (!e.buttons && onHover) e.currentTarget.style.cursor = onHover(...at(e), size.w) }}
        onPointerDown={(e) => {
          const r = onDown?.(...at(e), e, size.w, size.h), el = e.currentTarget
          if (!r) return
          const h = typeof r === 'function' ? { move: r, up: () => {} } : r
          el.setPointerCapture(e.pointerId)
          const mv = (m: PointerEvent) => h.move(...at(m)), up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); h.up() }
          el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
        }} />
      {children}
    </div>
  )
}

export function SampleEditor() {
  const p = useStore((s) => s.project), soundId = useStore((s) => s.ui.soundId)
  const s = p.sounds.find((x) => x.id === soundId)
  const [tool, setTool] = useState<Tool>('pitch')
  const [range, setRange] = useState(12)
  const [sens, setSens] = useState(0.5)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState(0) // seconds at the left edge
  const [frozen, setFrozen] = useState<number | null>(null)
  const [slicesFor, setSlicesFor] = useState<string | null>(null)
  const buf = useRendered(s), head = useRef<HTMLDivElement>(null), wave = useRef<HTMLDivElement>(null)
  const span = useRef(1)
  useEffect(() => { setZoom(1); setPan(0) }, [soundId])
  useFrame(() => {
    const el = head.current, t = s ? engine.previewTime(s.id) : null
    if (!el) return
    const x = t === null ? -1 : ((t - pan) / span.current) * el.parentElement!.clientWidth
    el.style.display = t === null || x < 0 ? 'none' : ''
    el.style.transform = `translateX(${x}px)`
  })
  if (!s) return <div className="empty" style={{ padding: 20 }}>Pick a sound in the list on the left, or import one.</div>
  const src = bank.sample(s.sampleId)
  if (!src && bank.has(s.sampleId)) return <div className="empty" style={{ padding: 20 }}>Preparing {s.name}…</div>
  if (!src) return <div className="empty" style={{ padding: 20 }}>The audio for {s.name} is missing. Import the file again.</div>

  const e = s.edit, dur = bank.duration(s), beatSec = 60 / p.bpm
  const upd = (fn: (x: Sound) => void, key?: string) => edit((d) => { fn(d.sounds.find((x) => x.id === s.id)! as Sound) }, key && `${key}:${s.id}`)
  const set = <K extends keyof SoundEdit>(k: K, v: SoundEdit[K]) => upd((x) => { x.edit[k] = v }, String(k))
  const knob = (k: string) => <Knob key={k} def={D[k]} value={e[k as 'ratio']} onChange={(v) => set(k as 'ratio', k === 'ratio' && Math.abs(v - 1) < 0.012 ? 1 : v)} disabled={e.mode === 'tape' && k === 'formant'} />
  const fit = (beats: number) => {
    // duration is proportional to ratio in both modes
    const ratio = (e.ratio * beats * beatSec) / dur
    if (ratio < 0.05 || ratio > 16) return toast('That is too far from the original length to stretch.', true)
    set('ratio', ratio)
  }
  const view = (frozen ?? Math.max(dur * 1.12, 0.05)) / zoom
  span.current = view
  const X = (t: number, w: number) => ((t - pan) / view) * w, sec = (x: number, w: number) => pan + (x / w) * view
  const reach = e.pitchCurve.length ? Math.max(range, ...e.pitchCurve.map((c) => Math.abs(c.v))) : range
  const VY = (v: number, h: number) => h / 2 - (v / (reach * 1.08)) * (h / 2 - 14), yv = (y: number, h: number) => ((h / 2 - y) / (h / 2 - 14)) * reach * 1.08
  const marks = [...s.slices].sort((a, b) => a - b)

  const draw = (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.fillStyle = T.bg; g.fillRect(0, 0, w, h)
    const step = (beatSec / view) * w > 26 ? 1 : (beatSec / view) * w > 7 ? 4 : 16
    for (let b = Math.max(0, Math.floor(pan / beatSec / step) * step); X(b * beatSec, w) < w; b += step) {
      const x = X(b * beatSec, w)
      g.fillStyle = b % 4 === 0 ? T.lineStrong : T.line; g.fillRect(Math.round(x), 0, 1, h)
      g.fillStyle = T.dim; if (b % (step * (step === 1 ? 1 : 1)) === 0) g.fillText(`${b}`, x + 4, h - 8)
    }
    const x0 = X(0, w), x1 = X(dur, w)
    g.fillStyle = alpha(s.color, 0.07); g.fillRect(x0, 0, x1 - x0, h)
    if (buf) {
      g.fillStyle = g.strokeStyle = tool === 'pitch' && e.pitchCurve.length ? alpha(s.color, 0.55) : s.color
      // While a render is pending the old waveform is scaled into the new length.
      const k = buf.duration / dur, a = Math.max(0, pan), z = Math.min(dur, pan + view)
      if (z > a) drawWave(g, buf, a * k, z * k, X(a, w), 8, X(z, w) - X(a, w), h - 26)
    }
    if (tool === 'slice') marks.forEach((m, i) => {
      const x = X(outFraction(e, m) * dur, w)
      g.fillStyle = T.play; g.fillRect(x, 0, 1.5, h); g.fillRect(x, 0, 18, 14); g.fillStyle = '#221a00'; g.fillText(`${i + 2}`, x + 4, 7.5)
    })
    if (tool === 'slice' && marks.length) { g.fillStyle = T.play; g.fillRect(x0, 0, 18, 14); g.fillStyle = '#221a00'; g.fillText('1', x0 + 4, 7.5) }
    if (tool === 'warp') for (const m of e.warps) {
      const x = X(srcToDst(e.warps, m.src) * dur, w), home = X(m.src * dur, w)
      g.strokeStyle = alpha(T.chalk, 0.5); g.setLineDash([3, 3]); g.beginPath(); g.moveTo(home, h - 18); g.lineTo(x, 22); g.stroke(); g.setLineDash([])
      g.fillStyle = T.chalk; g.fillRect(x - 0.75, 0, 1.5, h); g.beginPath(); g.moveTo(x - 7, 0); g.lineTo(x + 7, 0); g.lineTo(x, 12); g.fill()
    }
    if (tool === 'pitch') {
      for (const v of [-reach, -reach / 2, 0, reach / 2, reach]) {
        const y = VY(v, h)
        g.fillStyle = v === 0 ? '#ffffff30' : '#ffffff14'; g.fillRect(x0, y, x1 - x0, 1)
        g.fillStyle = T.dim; g.fillText(`${v > 0 ? '+' : ''}${v}`, 6, y - 7)
      }
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath()
      const c = e.pitchCurve
      g.moveTo(x0, VY(evalCurve(c, 0), h)); for (const q of c) g.lineTo(X(q.t * dur, w), VY(q.v, h)); g.lineTo(x1, VY(evalCurve(c, 1), h)); g.stroke()
      if (c.length <= 24) for (const q of c) { g.fillStyle = T.chalk; g.beginPath(); g.arc(X(q.t * dur, w), VY(q.v, h), 5, 0, 7); g.fill(); g.lineWidth = 1.5; g.stroke() }
      g.lineWidth = 1
    }
    g.fillStyle = T.text; g.fillRect(x1 - 1, 0, 2, h); g.beginPath(); g.roundRect(x1 - 4, h / 2 - 18, 9, 36, 3); g.fill()
  }

  const pointAt = (x: number, y: number, w: number, h: number) => e.pitchCurve.findIndex((q) => Math.hypot(X(q.t * dur, w) - x, VY(q.v, h) - y) < 9)
  const warpAt = (x: number, w: number) => e.warps.findIndex((m) => Math.abs(X(srcToDst(e.warps, m.src) * dur, w) - x) < 7)
  const sliceAt = (x: number, w: number) => marks.findIndex((m) => Math.abs(X(outFraction(e, m) * dur, w) - x) < 6)
  /** inverse of outFraction by bisection */
  const srcAt = (f: number) => { let a = 0, b = 1; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (outFraction(e, m) < f) a = m; else b = m } return (a + b) / 2 }

  const onDown = (x: number, y: number, ev: React.PointerEvent, w: number, h: number) => {
    const t = sec(x, w), f = t / dur
    if (Math.abs(x - X(dur, w)) < 8 && ev.button === 0 && !(tool === 'pitch' && pointAt(x, y, w, h) >= 0 && Math.abs(y - h / 2) > 22)) {
      setFrozen(view * zoom)
      const r0 = e.ratio
      return { move: (mx: number) => set('ratio', Math.min(16, Math.max(0.05, (r0 * Math.max(0.02, sec(mx, w))) / dur))), up: () => setFrozen(null) }
    }
    if (tool === 'pitch') {
      const i = pointAt(x, y, w, h)
      if (ev.button === 2) { if (i >= 0) upd((d) => { d.edit.pitchCurve.splice(i, 1) }); return }
      const key = `curve${Date.now()}`
      const place = (mx: number, my: number): CurvePoint => {
        const v = Math.min(reach, Math.max(-reach, yv(my, h)))
        return { t: Math.min(1, Math.max(0, sec(mx, w) / dur)), v: ev.shiftKey ? +v.toFixed(2) : Math.round(v) }
      }
      const rest = e.pitchCurve.filter((_, k) => k !== i)
      const put = (q: CurvePoint) => upd((d) => { d.edit.pitchCurve = [...rest, q].sort((a, b) => a.t - b.t) }, key)
      if (i < 0) { if (f < 0 || f > 1) return; put(place(x, y)) }
      return (mx: number, my: number) => put(place(mx, my))
    }
    if (tool === 'warp') {
      if (e.mode === 'tape') return toast('Warp markers need Stretch mode.', true)
      const i = warpAt(x, w)
      if (ev.button === 2) { if (i >= 0) upd((d) => { d.edit.warps.splice(i, 1) }); return }
      if (f <= 0.005 || f >= 0.995) return
      const me = i >= 0 ? e.warps[i] : { src: srcAt(f), dst: f }
      const rest = e.warps.filter((_, k) => k !== i)
      const lo = Math.max(0, ...rest.filter((m) => m.src < me.src).map((m) => m.dst)) + 0.01, hi = Math.min(1, ...rest.filter((m) => m.src > me.src).map((m) => m.dst)) - 0.01
      const key = `warp${Date.now()}`
      const put = (dst: number) => upd((d) => { d.edit.warps = [...rest, { src: me.src, dst: Math.min(hi, Math.max(lo, dst)) }].sort((a, b) => a.src - b.src) }, key)
      if (i < 0) put(f)
      return (mx: number) => put(sec(mx, w) / dur)
    }
    const i = sliceAt(x, w)
    if (ev.button === 2) { if (i >= 0) upd((d) => { d.slices = marks.filter((_, k) => k !== i) }); return }
    if (i >= 0) {
      const rest = marks.filter((_, k) => k !== i), key = `slice${Date.now()}`
      return (mx: number) => upd((d) => { d.slices = [...rest, srcAt(Math.min(0.999, Math.max(0.001, sec(mx, w) / dur)))].sort((a, b) => a - b) }, key)
    }
    if (f <= 0 || f >= 1) return
    if (ev.shiftKey) { upd((d) => { d.slices = [...marks, srcAt(f)].sort((a, b) => a - b) }); return }
    const all = [0, ...marks.map((m) => outFraction(e, m)), 1], k = all.findIndex((m, j) => f >= m && f < all[j + 1])
    void engine.previewSound(s, undefined, all[k] * dur, all[k + 1] * dur)
  }

  const drawSource = (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.fillStyle = T.bgAlt; g.fillRect(0, 0, w, h)
    g.fillStyle = g.strokeStyle = '#6f857b'
    drawWave(g, src, 0, src.duration, 0, 4, w, h - 8)
    g.fillStyle = '#0a0f0dc0'; g.fillRect(0, 0, e.start * w, h); g.fillRect(e.end * w, 0, w, h)
    g.fillStyle = T.play
    for (const x of [e.start * w, e.end * w]) { g.fillRect(Math.min(w - 2, Math.max(0, x - 1)), 0, 2, h); g.fillRect(Math.min(w - 8, Math.max(0, x - 4)), 0, 8, 9) }
  }
  const trim = (x: number, _y: number, _e: React.PointerEvent, w: number) => {
    const f = x / w, min = Math.min(0.5, 0.01 / src.duration)
    const near = Math.abs(f - e.start) < Math.abs(f - e.end) ? 'start' : 'end'
    if (Math.abs(x - e[near] * w) > 10 && f > e.start && f < e.end && e.end - e.start < 0.999) {
      const { start, end } = e // slide the window
      return (mx: number) => { const d = Math.min(1 - end, Math.max(-start, (mx - x) / w)); upd((q) => { q.edit.start = start + d; q.edit.end = end + d }, 'trim') }
    }
    const put = (mx: number) => { const v = mx / w; upd((q) => { if (near === 'start') q.edit.start = Math.min(q.edit.end - min, Math.max(0, v)); else q.edit.end = Math.max(q.edit.start + min, Math.min(1, v)) }, 'trim') }
    put(x)
    return put
  }
  const channelData = () => { const [a, b] = trimRange(src.length, e); return Array.from({ length: src.numberOfChannels }, (_, c) => { const d = src.getChannelData(c).slice(a, b); return e.reverse ? d.reverse() : d }) }
  const detect = (v: number) => {
    const found = detectOnsets(channelData(), src.sampleRate, v).slice(0, SLICE_LIMIT)
    upd((d) => { d.slices = found }, 'detect'); setSlicesFor(s.id)
    if (!found.length) toast('No hits or syllables found. Raise the sensitivity or slice by grid.')
  }
  const beats = dur / beatSec

  return (
    <div className="sed">
      <div className="wave">
        <div className="bar">
          <button className="primary" data-hint="Hear the edited sound." onClick={() => (engine.previewTime(s.id) !== null ? engine.stopPreview() : void engine.previewSound(s))}><Icon n="play" />Play</button>
          <input type="text" aria-label="Sound name" value={s.name} style={{ width: 130 }} onChange={(ev) => { const v = ev.target.value; upd((d) => { d.name = v }, 'sname') }} />
          <Choice<Tool> label="Edit tool" value={tool} onChange={setTool} options={[{ v: 'pitch', label: 'Pitch bend', hint: 'Draw how the pitch moves over time.' }, { v: 'warp', label: 'Warp', hint: 'Pin a moment and drag it earlier or later.' }, { v: 'slice', label: 'Slices', hint: 'Cut the sound into pieces for the piano roll.' }]} />
          {tool === 'pitch' && <>
            <select aria-label="Bend preset" value="" onChange={(ev) => { const f = BENDS[ev.target.value]; if (f) upd((d) => { d.edit.pitchCurve = f() }) }}><option value="">Bend presets</option>{Object.keys(BENDS).map((b) => <option key={b}>{b}</option>)}</select>
            <select aria-label="Bend range" data-hint="Height of the bend view." value={range} onChange={(ev) => setRange(+ev.target.value)}>{[2, 12, 24].map((r) => <option key={r} value={r}>±{r} st</option>)}</select>
            <button disabled={!e.pitchCurve.length} onClick={() => set('pitchCurve', [])}>Clear</button>
          </>}
          {tool === 'warp' && <button disabled={!e.warps.length} onClick={() => set('warps', [])}>Clear</button>}
          {tool === 'slice' && <>
            <button onClick={() => detect(sens)} data-hint="Cut at every hit or syllable.">Detect</button>
            <input type="range" min={0} max={1} step={0.05} value={sens} aria-label="Detection sensitivity" data-hint="Detection sensitivity." style={{ width: 80 }} onChange={(ev) => { const v = +ev.target.value; setSens(v); if (slicesFor === s.id) detect(v) }} />
            <button onClick={(ev) => { const r = ev.currentTarget.getBoundingClientRect(); openMenu(r.left, r.bottom + 4, [2, 4, 8, 16, 32].map((n) => ({ label: `${n} equal slices`, run: () => { setSlicesFor(null); upd((d) => { d.slices = Array.from({ length: n - 1 }, (_, i) => srcAt((i + 1) / n)) }) } }))) }}>Grid</button>
            <button disabled={!marks.length} onClick={() => upd((d) => { d.slices = [] })}>Clear</button>
            <button disabled={!marks.length} onClick={() => channelFromSound(s.id, 'slices')} data-hint="Each slice gets its own key, from C4 up.">Send to piano roll</button>
          </>}
          <div className="grow" />
          <button className="icon" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => { const z = Math.max(1, zoom / 1.6); setZoom(z); setPan(z === 1 ? 0 : pan) }}>-</button>
          <button className="icon" aria-label="Zoom in" onClick={() => setZoom(Math.min(64, zoom * 1.6))}>+</button>
        </div>
        <FillCanvas className="source" label="Original audio with trim handles" hint="Original audio. Drag the yellow handles to trim, drag between them to slide the selection." draw={drawSource} onDown={trim} onHover={(x, _y, w) => (Math.min(Math.abs(x - e.start * w), Math.abs(x - e.end * w)) < 10 ? 'ew-resize' : e.end - e.start < 0.999 ? 'grab' : 'default')} />
        <div className="grow fixed-canvas" ref={wave} style={{ display: 'flex' }} onWheel={(ev) => {
          const r = wave.current!.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width
          if (ev.ctrlKey || ev.metaKey) { const z = Math.min(64, Math.max(1, zoom * Math.exp(-ev.deltaY * 0.002))), full = view * zoom; setZoom(z); setPan(Math.max(0, Math.min(full - full / z, pan + x * (view - full / z)))) }
          else if (zoom > 1) setPan(Math.max(0, Math.min(view * zoom - view, pan + ((ev.deltaX || ev.deltaY) / r.width) * view)))
        }}>
          <FillCanvas className="grow" label={`Edited waveform, ${dur.toFixed(2)} seconds`} draw={draw} onDown={onDown}
            hint={{ pitch: 'Click to add a bend point, drag to move it, right-click to remove. Shift for in-between pitches. Drag the right edge to stretch.', warp: 'Click a moment and drag it to stretch what comes before and squeeze what follows. Right-click removes the marker.', slice: 'Click a slice to hear it. Shift-click adds a cut, drag moves it, right-click removes it.' }[tool]}
            onHover={(x, y, w) => { const h = wave.current!.clientHeight; return Math.abs(x - X(dur, w)) < 8 ? 'ew-resize' : tool === 'pitch' ? (pointAt(x, y, w, h) >= 0 ? 'grab' : 'crosshair') : tool === 'warp' ? (warpAt(x, w) >= 0 ? 'ew-resize' : 'crosshair') : sliceAt(x, w) >= 0 ? 'ew-resize' : 'pointer' }}>
            <div className="playhead" ref={head} style={{ display: 'none' }} />
          </FillCanvas>
        </div>
      </div>
      <div className="side-panel">
        <div className="group">
          <h3>Time</h3>
          <Choice label="Stretch mode" value={e.mode} onChange={(v) => set('mode', v)} options={[{ v: 'stretch', label: 'Stretch', hint: 'Length and pitch are independent.' }, { v: 'tape', label: 'Tape', hint: 'Like a record: slower is lower, faster is higher.' }]} />
          <div className="row" style={{ alignItems: 'flex-start' }}>{knob('ratio')}
            <div className="group grow">
              <div className="row"><NumberBox label="Length in seconds" value={dur} min={0.02} max={600} step={0.05} digits={2} suffix=" s" onChange={(v) => fit(v / beatSec)} /><NumberBox label="Length in beats" value={beats} min={0.05} max={512} step={0.25} digits={2} suffix=" bt" onChange={fit} /></div>
              <select aria-label="Fit to beats" value="" data-hint="Stretch the sound to an exact musical length at the project tempo." onChange={(ev) => ev.target.value && fit(+ev.target.value)}><option value="">Fit to…</option>{[0.5, 1, 2, 4, 8, 16, 32].map((b) => <option key={b} value={b}>{b < 4 ? `${b} beat${b === 1 ? '' : 's'}` : `${b / 4} bar${b > 4 ? 's' : ''}`}</option>)}</select>
            </div>
          </div>
        </div>
        <div className="group"><h3>Pitch</h3><div className="knobs">{['semitones', 'cents', 'formant'].map(knob)}</div>
          <Toggle on={e.preserveFormants && e.mode === 'stretch'} onChange={(v) => set('preserveFormants', v)} hint="On: the voice keeps its character when the pitch changes. Off: chipmunk or giant.">Keep voice character</Toggle>
        </div>
        <div className="group"><h3>Tone</h3><div className="knobs">{['drive', 'crush', 'gain'].map(knob)}</div></div>
        <div className="group"><h3>Shape</h3>
          <div className="knobs">{['fadeIn', 'fadeOut'].map(knob)}</div>
          <div className="row"><Toggle on={e.reverse} onChange={(v) => set('reverse', v)}>Reverse</Toggle><Toggle on={e.normalize} onChange={(v) => set('normalize', v)} hint="Raise the level to just under full scale.">Normalize</Toggle></div>
        </div>
        <div className="group"><h3>Root note</h3>
          <div className="row">
            <select aria-label="Root note" data-hint="The key that plays this sound at its own pitch." value={s.root} onChange={(ev) => { const v = +ev.target.value; upd((d) => { d.root = v }) }}>{Array.from({ length: 73 }, (_, i) => 24 + i).map((m) => <option key={m} value={m}>{noteName(m)}</option>)}</select>
            <button data-hint="Listen for the note being sung." onClick={() => { const r = buf && detectRoot(Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c)), buf.sampleRate); if (r) { upd((d) => { d.root = Math.round(r) }); toast(`Root is ${noteName(Math.round(r))}`) } else toast('No clear note in this sound.', true) }}>Detect</button>
          </div>
        </div>
        <div className="group"><h3>Use it</h3>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button onClick={() => channelFromSound(s.id)}>Add as channel</button>
            <button onClick={() => { const at = Math.floor(getUi().playFrom / 4) * 4, c = makeClip({ kind: 'sound', id: s.id }, 0, at); if (c) { c.row = freeRow(getProject(), at, c.len); edit((d) => { d.clips.push(c) }); toast(`${s.name} added to the playlist`) } }}>Add to playlist</button>
            <button onClick={() => duplicateSound(s.id)} data-hint="Make a variation without changing this one.">Duplicate</button>
            <button onClick={() => upd((d) => { d.edit = defaultEdit(); d.slices = [] })} data-hint="Go back to the original audio.">Reset edits</button>
          </div>
        </div>
      </div>
    </div>
  )
}
