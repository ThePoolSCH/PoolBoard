import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { edit, getUi, makeClip, openSound, seek, selectPattern, setUi, toast, useStore } from '../state/store'
import { COLORS, uid } from '../state/defaults'
import type { AudioClip, AutoClip, Clip, Pattern, Project } from '../state/types'
import { bank } from '../audio/bank'
import { engine } from '../audio/engine'
import { drawWave } from '../audio/analysis'
import { songEnd } from '../audio/scheduler'
import { FX_DEFS, fromNorm, PAN_DEF, VOL_DEF, type ParamDef } from '../audio/effects/defs'
import { Choice, format, NumberBox, openMenu, ScrollCanvas, Toggle, useFrame, type Hit, type View } from './widgets'
import { Icon } from './icons'
import { alpha, T } from './theme'

const HEAD = 104, RULER = 22, ROW = 46, TITLE = 14
const SNAPS = [{ v: 16, l: '4 bars' }, { v: 4, l: 'Bar' }, { v: 1, l: 'Beat' }, { v: 0.5, l: '1/8' }, { v: 0.25, l: '1/16' }, { v: 0, l: 'Off' }]
type Tool = 'draw' | 'stretch' | 'cut'

export function autoInfo(p: Project, c: AutoClip): { label: string; def: ParamDef } {
  const t = c.target
  if (t.kind === 'fx') for (const tr of p.tracks) { const f = tr.fx.find((x) => x.id === t.id); if (f) { const def = FX_DEFS[f.type].params.find((d) => d.key === t.param)!; return { label: `${tr.name}: ${FX_DEFS[f.type].label} ${def.label.toLowerCase()}`, def } } }
  const src = (t.kind === 'track' ? p.tracks : p.channels).find((x) => x.id === t.id), def = t.param === 'pan' ? PAN_DEF : VOL_DEF
  return { label: src ? `${src.name}: ${def.label.toLowerCase()}` : 'Target removed', def }
}

export function Playlist() {
  const p = useStore((s) => s.project), ui = useStore((s) => s.ui)
  const [zoom, setZoom] = useState(9)
  const [snap, setSnap] = useState(1)
  const [tool, setTool] = useState<Tool>('draw')
  const [box, setBox] = useState<[number, number, number, number] | null>(null)
  const [, redraw] = useState(0)
  const scroller = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), anchor = useRef<{ beat: number; vx: number } | null>(null)
  const X = (b: number) => HEAD + b * zoom, beat = (x: number) => (x - HEAD) / zoom
  const q = (b: number, f = Math.round) => (snap ? f(b / snap + (f === Math.floor ? 1e-6 : 0)) * snap : b)
  const sel = p.clips.filter((c) => ui.selection.includes(c.id)), one = sel.length === 1 ? sel[0] : undefined
  const end = songEnd(p)

  useLayoutEffect(() => { const a = anchor.current; if (a) { scroller.current!.scrollLeft = X(a.beat) - a.vx; anchor.current = null } }, [zoom])
  // Waveforms appear as their renders finish.
  useEffect(() => { if (!ui.rendering) redraw((n) => n + 1) }, [ui.rendering])
  useFrame(() => {
    const el = head.current
    if (!el) return
    const u = getUi(), b = u.playing && u.mode === 'song' && !u.preparing ? engine.position() : u.playFrom, x = X(b)
    el.style.opacity = u.playing ? '1' : '.5'
    el.style.display = x >= scroller.current!.scrollLeft + HEAD - 1 ? '' : 'none'
    el.style.transform = `translateX(${x}px)`
  })
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input:not([readonly]), select, dialog') || !getUi().selection.length) return
      const ids = new Set(getUi().selection), k = e.key.toLowerCase()
      if (getUi().dock === 'piano' && !scroller.current?.matches(':hover')) return
      if (k === 'delete' || k === 'backspace') { e.preventDefault(); edit((d) => { d.clips = d.clips.filter((c) => !ids.has(c.id)) }) }
      if ((e.ctrlKey || e.metaKey) && k === 'b') {
        e.preventDefault()
        const src = useStore.getState().project.clips.filter((c) => ids.has(c.id)), a = Math.min(...src.map((c) => c.start)), z = Math.max(...src.map((c) => c.start + c.len))
        const add = src.map((c) => ({ ...c, id: uid(), start: c.start + (z - a) }))
        edit((d) => { d.clips.push(...add) }); setUi({ selection: add.map((c) => c.id) })
      }
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [])

  const color = (c: Clip) => (c.kind === 'pattern' ? p.patterns.find((x) => x.id === c.patternId)?.color : c.kind === 'audio' ? p.sounds.find((x) => x.id === c.soundId)?.color : '#c9d3cc') ?? T.dim
  const beats = Math.max(end + 32, 128)

  const drawPattern = (g: CanvasRenderingContext2D, pat: Pattern, c: Clip & { kind: 'pattern' }, x: number, y: number, w: number, h: number) => {
    const all = Object.values(pat.notes).flat().filter((n) => n.start < pat.len)
    if (!all.length) return
    const lanes = Object.entries(pat.notes).filter(([, l]) => l.length)
    const lo = Math.min(...all.map((n) => n.pitch)), hi = Math.max(...all.map((n) => n.pitch)), flat = lanes.length > 1
    for (let o = -c.offset; o < c.len; o += pat.len) {
      if (o > 0) { g.globalAlpha = 0.3; g.fillRect(x + o * zoom, y, 1, h); g.globalAlpha = 1 }
      lanes.forEach(([, l], i) => { for (const n of l) {
        const nx = x + (o + n.start) * zoom
        if (n.start >= pat.len || nx < x - 0.5 || nx > x + w) continue
        const ny = flat ? y + ((i + 0.5) / lanes.length) * (h - 3) : y + (1 - (n.pitch - lo) / Math.max(5, hi - lo)) * (h - 4)
        g.fillRect(nx, ny, Math.min(x + w - nx, Math.max(1.5, n.len * zoom - 0.5)), 2.5)
      } })
    }
  }

  const draw = (g: CanvasRenderingContext2D, v: View) => {
    g.font = `500 11px ${T.font}`; g.textBaseline = 'middle'
    p.rows.forEach((r, i) => { const y = RULER + i * ROW - v.y; g.fillStyle = i % 2 ? T.bgAlt : T.bg; g.fillRect(0, y, v.w, ROW); g.fillStyle = T.line; g.fillRect(0, y + ROW - 1, v.w, 1); if (r.mute) { g.fillStyle = '#0a0f0d80'; g.fillRect(0, y, v.w, ROW) } })
    const bar = zoom < 3 ? 16 : 4, sub = zoom >= 40 ? 0.25 : zoom >= 14 ? 1 : bar
    for (let b = Math.max(0, Math.floor(beat(v.x + HEAD) / sub) * sub); X(b) - v.x < v.w; b += sub) { g.fillStyle = b % 16 === 0 ? '#4c625a' : b % 4 === 0 ? T.lineStrong : T.line; g.fillRect(Math.round(X(b) - v.x), RULER, 1, RULER + p.rows.length * ROW - v.y) }
    g.save(); g.beginPath(); g.rect(HEAD, RULER, v.w, v.h); g.clip()
    for (const c of p.clips) {
      const x = X(c.start) - v.x, w = Math.max(3, c.len * zoom - 1), y = RULER + c.row * ROW - v.y + 1, h = ROW - 3, on = ui.selection.includes(c.id), col = color(c)
      if (x > v.w || x + w < HEAD || y > v.h) continue
      g.save(); g.beginPath(); g.roundRect(x, y, w, h, 3); g.clip()
      g.globalAlpha = p.rows[c.row]?.mute ? 0.4 : 1
      g.fillStyle = T.bg; g.fillRect(x, y, w, h)
      g.fillStyle = alpha(col, c.kind === 'auto' ? 0.1 : 0.24); g.fillRect(x, y, w, h)
      g.fillStyle = on ? '#fff' : alpha(col, 0.85); g.fillRect(x, y, w, TITLE)
      let label = ''
      const by = y + TITLE + 1, bh = h - TITLE - 2
      if (c.kind === 'pattern') { const pat = p.patterns.find((s) => s.id === c.patternId); label = pat?.name ?? ''; g.fillStyle = col; if (pat) drawPattern(g, pat, c, x, by, w, bh) }
      else if (c.kind === 'audio') {
        const s = p.sounds.find((s) => s.id === c.soundId)
        label = (s?.name ?? '') + (c.semitones ? ` ${c.semitones > 0 ? '+' : ''}${c.semitones}` : '') + (Math.abs(c.stretch - 1) > 0.001 ? ` ${Math.round(c.stretch * 100)}%` : '')
        const ex = { ratio: c.stretch, semitones: c.semitones }, buf = s && bank.peek(s, ex)
        const spb = 60 / p.bpm, vis0 = Math.max(0, (HEAD - x) / zoom), vis1 = Math.min(c.len, (v.w - x) / zoom)
        g.fillStyle = g.strokeStyle = col
        if (buf) { if (vis1 > vis0) drawWave(g, buf, (c.offset + vis0) * spb, (c.offset + vis1) * spb, x + vis0 * zoom, by, (vis1 - vis0) * zoom, bh) }
        else if (s) void bank.render(s, ex).catch(() => {})
      } else {
        const info = autoInfo(p, c)
        label = info.label
        g.strokeStyle = T.chalk; g.lineWidth = 1.5; g.beginPath()
        const py = (n: number) => by + 3 + (1 - n) * (bh - 6)
        if (c.points.length) { g.moveTo(x, py(c.points[0].v)); for (const k of c.points) g.lineTo(x + k.t * w, py(k.v)); g.lineTo(x + w, py(c.points[c.points.length - 1].v)) }
        g.stroke(); g.fillStyle = T.chalk; for (const k of c.points) { g.beginPath(); g.arc(x + k.t * w, py(k.v), 3, 0, 7); g.fill() }
        g.lineWidth = 1
      }
      g.fillStyle = '#0f1613'; if (w > 18) g.fillText(label, Math.max(x, HEAD) + 4, y + TITLE / 2 + 0.5)
      g.restore()
    }
    if (box) { const [a, b, c, d] = box, x = Math.min(a, c) - v.x, y = Math.min(b, d) - v.y; g.fillStyle = alpha(T.chalk, 0.15); g.strokeStyle = T.chalk; g.fillRect(x, y, Math.abs(c - a), Math.abs(d - b)); g.strokeRect(x + 0.5, y + 0.5, Math.abs(c - a), Math.abs(d - b)) }
    g.restore()
    p.rows.forEach((r, i) => {
      const y = RULER + i * ROW - v.y
      g.fillStyle = T.panel; g.fillRect(0, y, HEAD - 1, ROW - 1)
      g.fillStyle = r.mute ? T.dim : T.text; g.fillText(r.name, 24, y + ROW / 2, HEAD - 30)
      g.fillStyle = r.mute ? '#46564f' : '#57c08a'; g.beginPath(); g.arc(12, y + ROW / 2, 4, 0, 7); g.fill()
    })
    g.fillStyle = T.panel; g.fillRect(0, 0, v.w, RULER)
    g.save(); g.beginPath(); g.rect(HEAD, 0, v.w, v.h); g.clip()
    if (p.loop) { g.fillStyle = alpha(T.play, 0.28); g.fillRect(X(p.loop.start) - v.x, 0, (p.loop.end - p.loop.start) * zoom, RULER); g.fillStyle = alpha(T.play, 0.05); g.fillRect(X(p.loop.start) - v.x, RULER, (p.loop.end - p.loop.start) * zoom, v.h) }
    const every = zoom > 14 ? 4 : zoom > 5 ? 16 : 32
    for (let b = Math.max(0, Math.floor(beat(v.x + HEAD) / every) * every); X(b) - v.x < v.w; b += every) { g.fillStyle = T.text; g.fillText(`${b / 4 + 1}`, X(b) - v.x + 4, RULER / 2) }
    g.restore()
    g.fillStyle = T.panel; g.fillRect(0, 0, HEAD, RULER)
  }

  const rowAt = (y: number) => Math.floor((y - RULER) / ROW)
  const clipAt = (h: Hit) => { const r = rowAt(h.y), b = beat(h.x); for (let i = p.clips.length - 1; i >= 0; i--) { const c = p.clips[i]; if (c.row === r && b >= c.start && b <= Math.max(c.start + c.len, c.start + 5 / zoom)) return c } }
  const edge = (h: Hit, c: Clip) => h.x > X(c.start + c.len) - Math.min(8, (c.len * zoom) / 3)
  const update = (ids: Set<string>, fn: (c: Clip) => void, key?: string) => edit((d) => { for (const c of d.clips) if (ids.has(c.id)) fn(c as Clip) }, key)

  const autoBox = (c: AutoClip) => ({ w: c.len * zoom - 1, x0: X(c.start), top: RULER + c.row * ROW + 1 + TITLE + 1 + 3, hgt: ROW - 3 - TITLE - 2 - 6 })
  const autoPoint = (h: Hit, c: AutoClip) => { const { w, x0, top, hgt } = autoBox(c); return c.points.findIndex((k) => Math.hypot(x0 + k.t * w - h.x, top + (1 - k.v) * hgt - h.y) < 8) }
  const autoDown = (h: Hit, c: AutoClip) => {
    const { w, x0, top, hgt } = autoBox(c), i = autoPoint(h, c), key = `auto${uid()}`
    if (h.e.button === 2) { if (i >= 0 && c.points.length > 1) update(new Set([c.id]), (d) => { (d as AutoClip).points.splice(i, 1) }); return i >= 0 }
    const rest = c.points.filter((_, k) => k !== i)
    const at = (m: Hit) => { let t = (m.x - x0) / w; const g = snap / c.len; if (snap && !m.e.shiftKey) t = Math.round(t / g) * g; return { t: Math.min(1, Math.max(0, t)), v: Math.min(1, Math.max(0, 1 - (m.y - top) / hgt)) } }
    const put = (m: Hit) => update(new Set([c.id]), (d) => { (d as AutoClip).points = [...rest, at(m)].sort((a, b) => a.t - b.t) }, key)
    if (i < 0) put(h)
    return put
  }

  const onDown = (h: Hit) => {
    if (h.vy < RULER) {
      if (h.vx < HEAD) return
      const a = Math.max(0, beat(h.x))
      let dragged = false
      return {
        move: (m: Hit) => { if (Math.abs(m.x - h.x) < 5 && !dragged) return; dragged = true; const s = snap || 1, b = Math.max(0, beat(m.x)), lo = Math.floor(Math.min(a, b) / s) * s, hi = Math.ceil(Math.max(a, b) / s) * s; if (hi > lo) edit((d) => { d.loop = { start: lo, end: hi } }, 'loop') },
        up: () => { if (!dragged) seek(q(a)) },
      }
    }
    const row = rowAt(h.y)
    if (row < 0 || row >= p.rows.length) return
    if (h.vx < HEAD) {
      if (h.e.button === 2 || h.vx > 24) openMenu(h.e.clientX, h.e.clientY, [
        { label: 'Rename track', run: () => { const n = prompt('Track name', p.rows[row].name)?.trim(); if (n) edit((d) => { d.rows[row].name = n }) } },
        { label: p.rows[row].mute ? 'Unmute track' : 'Mute track', run: () => edit((d) => { d.rows[row].mute = !d.rows[row].mute }) }, { label: 'Add track below', run: () => edit((d) => { d.rows.splice(row + 1, 0, { name: `Track ${d.rows.length + 1}`, mute: false }); for (const c of d.clips) if (c.row > row) c.row++ }) },
        { label: 'Clear track', danger: true, run: () => edit((d) => { d.clips = d.clips.filter((c) => c.row !== row) }) }])
      else edit((d) => { d.rows[row].mute = !d.rows[row].mute })
      return
    }
    const c = clipAt(h)
    const body = c && h.y - (RULER + c.row * ROW) > TITLE + 1
    if (h.e.button === 2) {
      if (c?.kind === 'auto' && body && autoDown(h, c)) return
      const wipe = (m: Hit) => { const r = rowAt(m.y), b = beat(m.x); const t = useStore.getState().project.clips.filter((c) => c.row === r && b >= c.start && b <= c.start + c.len).pop(); if (t) edit((d) => { d.clips = d.clips.filter((x) => x.id !== t.id) }, 'wipe') }
      wipe(h)
      return wipe
    }
    if (h.e.button !== 0) return
    if (h.e.ctrlKey || h.e.metaKey) {
      if (c) { setUi({ selection: ui.selection.includes(c.id) ? ui.selection.filter((x) => x !== c.id) : [...ui.selection, c.id] }); return }
      return { move: (m: Hit) => { setBox([h.x, h.y, m.x, m.y]); const [a, b] = [Math.min(h.x, m.x), Math.max(h.x, m.x)], r0 = rowAt(Math.min(h.y, m.y)), r1 = rowAt(Math.max(h.y, m.y)); setUi({ selection: p.clips.filter((c) => c.row >= r0 && c.row <= r1 && X(c.start + c.len) > a && X(c.start) < b).map((c) => c.id) }) }, up: () => setBox(null) }
    }
    if (!c) {
      if (tool === 'cut') return
      const made = makeClip(ui.brush, row, Math.max(0, q(beat(h.x), Math.floor)))
      if (!made) return toast('Pick a pattern or sound on the left first.', true)
      edit((d) => { d.clips.push(made) }, made.id); setUi({ selection: [made.id] })
      return (m: Hit) => update(new Set([made.id]), (d) => { d.start = Math.max(0, q(beat(m.x), Math.floor)); d.row = Math.min(p.rows.length - 1, Math.max(0, rowAt(m.y))) }, made.id)
    }
    if (tool === 'cut') {
      const at = q(beat(h.x)) - c.start
      if (at <= 0.01 || at >= c.len - 0.01) return
      const right: Clip = c.kind === 'auto' ? { ...c, id: uid(), start: c.start + at, len: c.len - at } : { ...c, id: uid(), start: c.start + at, len: c.len - at, offset: c.offset + at }
      if (c.kind === 'auto' && right.kind === 'auto') {
        const f = at / c.len, val = autoValue(c, f)
        right.points = [{ t: 0, v: val }, ...c.points.filter((k) => k.t > f).map((k) => ({ t: (k.t - f) / (1 - f), v: k.v }))]
        const left = [...c.points.filter((k) => k.t < f).map((k) => ({ t: k.t / f, v: k.v })), { t: 1, v: val }]
        edit((d) => { const x = d.clips.find((x) => x.id === c.id) as AutoClip; x.points = left; x.len = at; d.clips.push(right) })
      } else edit((d) => { d.clips.find((x) => x.id === c.id)!.len = at; d.clips.push(right) })
      return
    }
    // Points win over the clip edge, or the last one could never be grabbed.
    if (c.kind === 'auto' && body && (!edge(h, c) || autoPoint(h, c) >= 0)) { setUi({ selection: [c.id] }); const r = autoDown(h, c); return typeof r === 'function' ? r : undefined }
    const key = `clip${uid()}`
    if (edge(h, c)) {
      setUi({ selection: [c.id] })
      const s = c.kind === 'audio' ? p.sounds.find((x) => x.id === c.soundId) : undefined
      const stretching = c.kind === 'audio' && (tool === 'stretch' || h.e.altKey)
      const full = s && c.kind === 'audio' ? (bank.duration(s, { ratio: c.stretch, semitones: c.semitones }) * p.bpm) / 60 - c.offset : Infinity
      return (m: Hit) => {
        const len = Math.max(snap && !m.e.shiftKey ? Math.min(snap, c.len) : 0.05, q(beat(m.x)) - c.start)
        update(new Set([c.id]), (d) => {
          if (stretching && d.kind === 'audio') { const k = Math.min(8, Math.max(0.1, (c.stretch * len) / c.len)); d.len = (c.len * k) / c.stretch; d.offset = (c.offset * k) / c.stretch; d.stretch = k }
          else d.len = Math.min(len, full)
        }, key)
      }
    }
    let ids = new Set(ui.selection.includes(c.id) ? ui.selection : [c.id])
    let orig = p.clips.filter((x) => ids.has(x.id))
    if (h.e.shiftKey) { orig = orig.map((x) => ({ ...x, id: uid() })); ids = new Set(orig.map((x) => x.id)); edit((d) => { d.clips.push(...orig) }, key) }
    setUi({ selection: [...ids], ...(c.kind === 'pattern' ? { patternId: c.patternId, brush: { kind: 'pattern', id: c.patternId } } : c.kind === 'audio' ? { soundId: c.soundId, brush: { kind: 'sound', id: c.soundId } } : {}) })
    const minS = Math.min(...orig.map((x) => x.start)), minR = Math.min(...orig.map((x) => x.row)), maxR = Math.max(...orig.map((x) => x.row)), at = new Map(orig.map((x) => [x.id, x]))
    return (m: Hit) => {
      const db = Math.max(-minS, q(beat(m.x) - beat(h.x))), dr = Math.min(p.rows.length - 1 - maxR, Math.max(-minR, rowAt(m.y) - row))
      update(ids, (d) => { const o = at.get(d.id)!; d.start = o.start + db; d.row = o.row + dr }, key)
    }
  }

  return (
    <div className="pane grow">
      <div className="bar">
        <Choice<Tool> label="Playlist tool" value={tool} onChange={setTool} options={[{ v: 'draw', label: 'Place', hint: 'Click to place the selected pattern or sound. Drag edges to trim.' }, { v: 'stretch', label: 'Stretch', hint: 'Drag the right edge of a sound to change its length without changing pitch.' }, { v: 'cut', label: 'Cut', hint: 'Click a clip to split it.' }]} />
        <span className="dim">Snap</span>
        <select aria-label="Playlist snap" value={snap} onChange={(e) => setSnap(+e.target.value)}>{SNAPS.map((s) => <option key={s.l} value={s.v}>{s.l}</option>)}</select>
        {p.loop && <button onClick={() => edit((d) => { d.loop = null })} data-hint="Drag along the ruler to set a loop.">Clear loop</button>}
        <div className="grow" />
        {one?.kind === 'audio' && <ClipBar c={one} p={p} />}
        {one?.kind === 'pattern' && <button onClick={() => { const src = p.patterns.find((x) => x.id === one.patternId)!, copy = { ...structuredClone(src), id: uid(), name: `${src.name} copy`, color: COLORS[p.patterns.length % COLORS.length] }; edit((d) => { d.patterns.push(copy); (d.clips.find((x) => x.id === one.id) as { patternId: string }).patternId = copy.id }); selectPattern(copy.id) }} data-hint="Give this clip its own copy of the pattern.">Make unique</button>}
        {one?.kind === 'auto' && (() => { const i = autoInfo(p, one); return <span className="dim">{i.label}, {format(i.def, fromNorm(i.def, one.points[0].v))} to {format(i.def, fromNorm(i.def, one.points[one.points.length - 1].v))}</span> })()}
        {sel.length > 0 && <button className="icon bare" aria-label="Delete selected clips" data-hint="Delete the selected clips (Delete)." onClick={() => edit((d) => { d.clips = d.clips.filter((c) => !ui.selection.includes(c.id)) })}><Icon n="close" /></button>}
        <button className="icon" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(1.5, z / 1.3))}>-</button>
        <button className="icon" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(160, z * 1.3))}>+</button>
      </div>
      <ScrollCanvas label={`Playlist: ${p.clips.length} clips`} scroller={scroller} width={HEAD + beats * zoom} height={RULER + p.rows.length * ROW} draw={draw} onDown={onDown}
        hint="Click to place, drag to move, right-click to delete, Shift-drag to copy, Ctrl-drag to select, Ctrl+B to repeat. Click the ruler to set the start, drag it to loop."
        onHover={(h) => { if (h.vy < RULER) return 'text'; if (h.vx < HEAD) return 'pointer'; const c = clipAt(h); if (!c) return tool === 'cut' ? 'default' : 'copy'; return tool === 'cut' ? 'col-resize' : c.kind === 'auto' && autoPoint(h, c) >= 0 ? 'grab' : edge(h, c) ? 'ew-resize' : c.kind === 'auto' && h.y - (RULER + c.row * ROW) > TITLE + 1 ? 'crosshair' : 'grab' }}
        onDouble={(h) => { const c = h.vx > HEAD && h.vy > RULER ? clipAt(h) : undefined; if (c?.kind === 'pattern') { selectPattern(c.patternId); setUi({ dock: 'rack' }) } if (c?.kind === 'audio') openSound(c.soundId) }}
        onZoom={(f, h) => setZoom((z) => { const n = Math.min(160, Math.max(1.5, z * f)); if (n !== z) anchor.current = { beat: (h.x - HEAD) / z, vx: h.vx }; return n })}
        onDrop={(h, data) => {
          const s = data.getData('pb/sound'), pt = data.getData('pb/pattern'), row = rowAt(h.y)
          if ((!s && !pt) || row < 0 || row >= p.rows.length) return
          const c = makeClip(s ? { kind: 'sound', id: s } : { kind: 'pattern', id: pt }, row, Math.max(0, q(beat(h.x), Math.floor)))
          if (c) { edit((d) => { d.clips.push(c) }); setUi({ selection: [c.id] }) }
        }}>
        <div className="playhead" ref={head} />
      </ScrollCanvas>
    </div>
  )
}
function autoValue(c: AutoClip, f: number) { const k = c.points; let a = k[0]; for (const b of k) { if (b.t >= f) return b.t - a.t < 1e-9 ? b.v : a.v + ((b.v - a.v) * (f - a.t)) / (b.t - a.t); a = b } return a.v }

function ClipBar({ c, p }: { c: AudioClip; p: Project }) {
  const upd = (fn: (d: AudioClip) => void, key: string) => edit((d) => { fn(d.clips.find((x) => x.id === c.id) as AudioClip) }, `${key}:${c.id}`)
  return <>
    <NumberBox label="Clip pitch" value={c.semitones} min={-24} max={24} suffix=" st" onChange={(v) => upd((d) => { d.semitones = v }, 'cs')} />
    <NumberBox label="Clip stretch" value={c.stretch * 100} min={10} max={800} suffix="%" onChange={(v) => upd((d) => { const k = v / 100; d.len *= k / d.stretch; d.offset *= k / d.stretch; d.stretch = k }, 'cst')} />
    <NumberBox label="Clip volume" value={c.vol * 100} min={0} max={125} suffix=" vol" onChange={(v) => upd((d) => { d.vol = v / 100 }, 'cv')} />
    <select aria-label="Clip mixer track" value={c.track} onChange={(e) => { const v = e.target.value; upd((d) => { d.track = v }, 'ct') }}>{p.tracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
    <Toggle on={false} onChange={() => openSound(c.soundId)} hint="Open this sound in the sample editor.">Edit sound</Toggle>
  </>
}
