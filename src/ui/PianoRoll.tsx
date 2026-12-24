import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { edit, getUi, selectPattern, setUi, useStore } from '../state/store'
import { NOTE_NAMES, noteName, patternLengths, SCALES, uid } from '../state/defaults'
import type { Note, SamplerParams } from '../state/types'
import { engine } from '../audio/engine'
import { SLICE_BASE } from '../audio/instruments'
import type { Voice } from '../audio/instruments'
import { slideAt, slideBeats } from '../audio/instruments/envelope'
import { Choice, ScrollCanvas, Toggle, useFrame, type Hit, type View } from './widgets'
import { KEY_MODES } from './keyModes'
import { press, usePressed } from './keyboard'
import { alpha, T } from './theme'

const KEYS = 64, RULER = 20, ROW = 15, VEL = 58, HI = 108, LO = 21
const ROWS = HI - LO + 1
const SNAPS = [{ v: 1, l: '1/4' }, { v: 0.5, l: '1/8' }, { v: 1 / 3, l: '1/8T' }, { v: 0.25, l: '1/16' }, { v: 1 / 6, l: '1/16T' }, { v: 0.125, l: '1/32' }, { v: 0, l: 'Off' }]
let clipboard: Note[] = []

type Lane = 'vel' | 'slide' | 'fade'
/** What the strip under the notes edits. `at` maps a value to its height (0-1), `from` maps back. */
const LANES: Record<Lane, { label: string; def: number; get: (n: Note) => number; at: (v: number) => number; from: (y: number) => number; text: (v: number, bpm: number) => string; hint: string }> = {
  vel: { label: 'Velocity', def: 0.85, get: (n) => n.vel, at: (v) => v, from: (y) => Math.max(0.05, y), text: () => '', hint: 'How hard each note plays. Drag a stem.' },
  slide: { label: 'Slide in', def: 0, get: (n) => n.slide ?? 0, at: (v) => 0.5 + v / 24, from: (y) => Math.round((y - 0.5) * 24), text: (v) => (v ? `${v > 0 ? '+' : ''}${v} st` : ''), hint: 'Where each note comes from: below the line it rises into its pitch, above it falls. Drag a stem, right-click to clear.' },
  fade: { label: 'Fade in', def: 0, get: (n) => n.fade ?? 0, at: (v) => v, from: (y) => Math.round(y * 32) / 32, text: (v, bpm) => (v ? `${Math.round((v * 60000) / bpm)} ms` : ''), hint: 'How long each note takes to reach full volume, up to one beat. A slide lasts as long as this. Drag a stem, right-click to clear.' },
}

export function PianoRoll() {
  const p = useStore((s) => s.project), patternId = useStore((s) => s.ui.patternId), channelId = useStore((s) => s.ui.channelId), mode = useStore((s) => s.ui.mode)
  const pat = p.patterns.find((x) => x.id === patternId)!, ch = p.channels.find((x) => x.id === channelId)
  const [zoom, setZoom] = useState(96)
  const [snap, setSnap] = useState(0.25)
  const [lane, setLane] = useState<Lane>('vel')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const pressed = usePressed((s) => s.keys)
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const lastLen = useRef(0.5), scroller = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null)
  const notes = ch ? pat.notes[ch.id] ?? [] : []
  const live = useRef({ notes, pat, ch, picked })
  live.current = { notes, pat, ch, picked }

  const change = (fn: (n: Note[]) => Note[], key?: string) => { const { ch, pat } = live.current; if (ch) edit((d) => { const q = d.patterns.find((x) => x.id === pat.id)!; q.notes[ch.id] = fn((q.notes[ch.id] ?? []) as Note[]) }, key) }
  const X = (b: number) => KEYS + b * zoom, beat = (x: number) => (x - KEYS) / zoom
  const Y = (pitch: number) => RULER + (HI - pitch) * ROW, pitchAt = (y: number) => HI - Math.floor((y - RULER) / ROW)
  const q = (b: number, f = Math.round) => (snap ? f(b / snap + (f === Math.floor ? 1e-6 : 0)) * snap : b)

  // Start with the notes (or the middle octaves) in view.
  useEffect(() => {
    const el = scroller.current!, list = live.current.notes
    const mid = list.length ? list.reduce((s, n) => s + n.pitch, 0) / list.length : 60
    el.scrollTop = Y(mid) - (el.clientHeight - VEL) / 2
    setPicked(new Set())
  }, [channelId, patternId])
  // A key played outside the visible octaves would light up unseen: bring it into view.
  useEffect(() => {
    const el = scroller.current, last = [...pressed.entries()].pop()
    if (!el || !last || last[0] === 'mouse') return
    const y = Y(last[1])
    if (y < el.scrollTop + RULER) el.scrollTop = y - RULER - ROW * 2
    else if (y + ROW > el.scrollTop + el.clientHeight - VEL) el.scrollTop = y + ROW * 3 - (el.clientHeight - VEL)
  }, [pressed])
  // Zooming keeps the beat under the pointer in place.
  const anchor = useRef<{ beat: number; vx: number } | null>(null)
  useLayoutEffect(() => { const a = anchor.current; if (a) { scroller.current!.scrollLeft = X(a.beat) - a.vx; anchor.current = null } }, [zoom])

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input:not([readonly]), select, dialog')) return
      const sel = live.current.picked, k = e.key.toLowerCase()
      const hit = () => { e.preventDefault(); e.stopImmediatePropagation() }
      if (k === 'delete' || k === 'backspace') { if (sel.size) { hit(); change((l) => l.filter((n) => !sel.has(n.id))); setPicked(new Set()) } }
      else if ((e.ctrlKey || e.metaKey) && k === 'a') { hit(); setPicked(new Set(live.current.notes.map((n) => n.id))) }
      else if ((e.ctrlKey || e.metaKey) && k === 'c') { hit(); clipboard = live.current.notes.filter((n) => sel.has(n.id)) }
      else if ((e.ctrlKey || e.metaKey) && (k === 'v' || k === 'b')) {
        hit()
        const src = k === 'b' ? live.current.notes.filter((n) => sel.has(n.id)) : clipboard
        if (!src.length) return
        const from = Math.min(...src.map((n) => n.start)), end = Math.max(...src.map((n) => n.start + n.len)), span = Math.max(1, Math.ceil(end - from - 1e-6))
        const add = src.map((n) => ({ ...n, id: uid(), start: n.start + span }))
        change((l) => [...l, ...add]); setPicked(new Set(add.map((n) => n.id)))
        if (k === 'v') clipboard = add
      } else if (sel.size && (k === 'arrowup' || k === 'arrowdown')) { hit(); const d = (k === 'arrowup' ? 1 : -1) * (e.shiftKey ? 12 : 1); change((l) => l.map((n) => (sel.has(n.id) ? { ...n, pitch: Math.min(HI, Math.max(LO, n.pitch + d)) } : n)), 'nudge') }
      else if (sel.size && (k === 'arrowleft' || k === 'arrowright')) { hit(); const d = (k === 'arrowright' ? 1 : -1) * (snap || 1 / 32); change((l) => l.map((n) => (sel.has(n.id) ? { ...n, start: Math.max(0, n.start + d) } : n)), 'nudge') }
    }
    addEventListener('keydown', on, true)
    return () => removeEventListener('keydown', on, true)
  }, [snap])

  useFrame(() => {
    const el = head.current
    if (!el) return
    const ui = getUi(), on = ui.playing && ui.mode === 'pattern' && !ui.preparing
    const x = on ? X(engine.position()) : -1
    el.style.display = on && x >= scroller.current!.scrollLeft + KEYS ? '' : 'none'
    el.style.transform = `translateX(${x}px)`
  })

  if (!ch) return <div className="empty" style={{ padding: 20 }}>Add a channel to write notes for it.</div>
  const slices = ch.inst.kind === 'sampler' && ch.inst.keys === 'slices'
  const snd = ch.inst.kind === 'sampler' ? p.sounds.find((s) => s.id === (ch.inst as { soundId: string }).soundId) : undefined
  const sliceCount = slices && snd ? snd.slices.length + 1 : 0
  const scale = SCALES[p.scale.name] ?? SCALES.Chromatic
  const inScale = (m: number) => scale.includes((((m - p.scale.root) % 12) + 12) % 12)
  const beats = Math.max(pat.len + 4, ...notes.map((n) => n.start + n.len + 1))

  const lit = new Set(pressed.values())
  const laneY = (f: number, h: number) => h - 5 - f * (VEL - 12)
  const draw = (g: CanvasRenderingContext2D, v: View) => {
    const bottom = v.h - VEL
    g.font = `500 11px ${T.font}`; g.textBaseline = 'middle'
    g.save(); g.beginPath(); g.rect(KEYS, RULER, v.w, bottom - RULER); g.clip()
    for (let m = pitchAt(v.y + v.h); m <= pitchAt(v.y + RULER); m++) {
      const y = Y(m) - v.y
      const usable = slices ? m >= SLICE_BASE && m < SLICE_BASE + sliceCount : inScale(m)
      g.fillStyle = usable ? '#18231f' : T.bgAlt; g.fillRect(KEYS, y, v.w, ROW)
      if (!slices && ((m - p.scale.root) % 12 + 12) % 12 === 0) { g.fillStyle = alpha(T.chalk, 0.07); g.fillRect(KEYS, y, v.w, ROW) }
      if (lit.has(m)) { g.fillStyle = alpha(ch.color, 0.16); g.fillRect(KEYS, y, v.w, ROW) }
      g.fillStyle = T.line; g.fillRect(KEYS, y + ROW - 1, v.w, 1)
    }
    const step = zoom * (snap || 0.25) >= 7 ? snap || 0.25 : zoom >= 14 ? 1 : 4
    for (let b = Math.max(0, Math.floor(beat(v.x + KEYS) / step) * step); X(b) - v.x < v.w; b += step) {
      const whole = Math.abs(b - Math.round(b)) < 1e-6, r = Math.round(b)
      g.fillStyle = whole && r % 4 === 0 ? '#4c625a' : whole ? T.lineStrong : T.line
      g.fillRect(Math.round(X(b) - v.x), RULER, 1, bottom)
    }
    g.fillStyle = '#0a0f0da0'; g.fillRect(X(pat.len) - v.x, RULER, v.w, bottom)
    for (const n of notes) {
      const x = X(n.start) - v.x, y = Y(n.pitch) - v.y, w = Math.max(3, n.len * zoom - 1), on = picked.has(n.id)
      if (x + w < KEYS || x > v.w) continue
      g.globalAlpha = n.start >= pat.len ? 0.35 : 0.45 + 0.55 * n.vel
      g.fillStyle = on ? '#ffffff' : ch.color
      g.beginPath(); g.roundRect(x, y + 1, w, ROW - 3, 2); g.fill()
      g.globalAlpha = 1
      if (n.fade) { const fw = Math.min(w, n.fade * zoom); g.fillStyle = alpha('#0f1613', 0.6); g.beginPath(); g.moveTo(x, y + 1); g.lineTo(x + fw, y + 1); g.lineTo(x, y + ROW - 2); g.fill() }
      if (n.slide) {
        const t = Math.min(n.len, slideBeats(n.fade)) * zoom
        g.strokeStyle = on ? '#ffffff' : ch.color; g.lineWidth = 2; g.beginPath()
        for (let i = 0; i <= 12; i++) g.lineTo(x + (t * i) / 12, y + ROW / 2 - slideAt(n.slide, i / 12) * ROW)
        g.stroke(); g.lineWidth = 1
      }
      if (w > 26) { g.fillStyle = '#0f1613'; g.fillText(slices ? `${n.pitch - SLICE_BASE + 1}` : noteName(n.pitch), x + 4, y + ROW / 2) }
    }
    if (box) { g.strokeStyle = T.chalk; g.fillStyle = alpha(T.chalk, 0.15); const x = Math.min(box.x0, box.x1) - v.x, y = Math.min(box.y0, box.y1) - v.y, w = Math.abs(box.x1 - box.x0), h = Math.abs(box.y1 - box.y0); g.fillRect(x, y, w, h); g.strokeRect(x + 0.5, y + 0.5, w, h) }
    g.restore()

    g.save(); g.beginPath(); g.rect(0, RULER, KEYS, bottom - RULER); g.clip()
    for (let m = pitchAt(v.y + v.h); m <= pitchAt(v.y + RULER); m++) {
      const y = Y(m) - v.y, black = [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12)
      if (slices) {
        const ok = m >= SLICE_BASE && m < SLICE_BASE + sliceCount
        g.fillStyle = lit.has(m) ? (ok ? ch.color : T.lineStrong) : ok ? '#cdd6cf' : '#26332e'; g.fillRect(0, y, KEYS - 1, ROW - 1)
        if (ok) { g.fillStyle = '#17201c'; g.fillText(`Slice ${m - SLICE_BASE + 1}`, 6, y + ROW / 2) }
      } else {
        g.fillStyle = lit.has(m) ? ch.color : black ? '#26332e' : '#cdd6cf'; g.fillRect(0, y, KEYS - 1, ROW - 1)
        if (m % 12 === 0 || !black || lit.has(m)) { g.fillStyle = m % 12 === 0 || lit.has(m) ? '#17201c' : '#7b8a82'; g.fillText(m % 12 === 0 || lit.has(m) ? noteName(m) : NOTE_NAMES[m % 12], KEYS - 26, y + ROW / 2) }
      }
    }
    g.restore()

    g.fillStyle = T.panel; g.fillRect(0, 0, v.w, RULER)
    g.save(); g.beginPath(); g.rect(KEYS, 0, v.w, v.h); g.clip()
    for (let b = Math.max(0, Math.floor(beat(v.x + KEYS))); X(b) - v.x < v.w; b++) {
      g.fillStyle = b % 4 === 0 ? T.text : T.dim
      if (b % 4 === 0 || zoom > 50) g.fillText(b % 4 === 0 ? `${b / 4 + 1}` : `${Math.floor(b / 4) + 1}.${(b % 4) + 1}`, X(b) - v.x + 4, RULER / 2)
    }
    g.fillStyle = T.bgAlt; g.fillRect(0, bottom, v.w, VEL)
    g.fillStyle = T.lineStrong; g.fillRect(0, bottom, v.w, 1)
    if (lane === 'slide') { g.fillStyle = T.lineStrong; g.fillRect(0, laneY(0.5, v.h), v.w, 1) }
    for (const n of notes) {
      const L = LANES[lane], val = L.get(n), x = X(n.start) - v.x, top = laneY(L.at(val), v.h), base = laneY(L.at(lane === 'vel' ? 0 : L.def), v.h), text = L.text(val, p.bpm)
      g.fillStyle = picked.has(n.id) ? '#ffffff' : ch.color
      g.fillRect(x, Math.min(top, base), 3, Math.abs(base - top)); g.beginPath(); g.arc(x + 1.5, top, 3.5, 0, 7); g.fill()
      if (text) { g.fillStyle = T.dim; g.fillText(text, x + 8, Math.min(v.h - 8, Math.max(bottom + 9, top))) }
    }
    g.restore()
    g.fillStyle = T.bgAlt; g.fillRect(0, bottom + 1, KEYS, VEL); g.fillStyle = T.dim; g.fillText(LANES[lane].label, 8, bottom + VEL / 2)
  }

  const noteAt = (h: Hit) => { for (let i = notes.length - 1; i >= 0; i--) { const n = notes[i]; if (h.y >= Y(n.pitch) && h.y < Y(n.pitch) + ROW && h.x >= X(n.start) - 1 && h.x <= Math.max(X(n.start) + 7, X(n.start + n.len))) return n } }
  const onEdge = (h: Hit, n: Note) => h.x > X(n.start + n.len) - Math.min(8, (n.len * zoom) / 3)
  const viewH = () => scroller.current!.clientHeight
  const audition = (pitch: number, vel = 0.85) => { if (!getUi().playing) void engine.noteOn(ch.id, pitch, vel, 0.25) }

  const onDown = (h: Hit) => {
    if (h.vy > viewH() - VEL) {
      if (h.vx < KEYS) return
      const L = LANES[lane], clear = h.e.button === 2
      const set = (m: Hit) => {
        const val = clear ? L.def : L.from(Math.min(1, Math.max(0, (viewH() - 5 - m.vy) / (VEL - 12))))
        change((l) => {
          const near = l.filter((n) => Math.abs(X(n.start) + 1 - m.x) < 8)
          const hit = near.filter((n) => picked.has(n.id)).length ? near.filter((n) => picked.has(n.id)) : near
          return l.map((n) => (hit.includes(n) ? { ...n, [lane]: val } : n))
        }, lane)
      }
      set(h)
      return set
    }
    if (h.vy < RULER) return
    if (h.vx < KEYS) {
      let pitch = pitchAt(h.y), v: Promise<Voice | null> = engine.noteOn(ch.id, pitch)
      press('mouse', pitch)
      return { move: (m: Hit) => { const n = pitchAt(m.y); if (n !== pitch) { void v.then((x) => x?.release()); pitch = n; press('mouse', n); v = engine.noteOn(ch.id, n) } }, up: () => { press('mouse', null); void v.then((x) => x?.release()) } }
    }
    if (h.e.button === 2) {
      const wipe = (m: Hit) => { const { notes } = live.current; const n = [...notes].reverse().find((n) => m.y >= Y(n.pitch) && m.y < Y(n.pitch) + ROW && m.x >= X(n.start) && m.x <= X(n.start + n.len)); if (n) change((l) => l.filter((x) => x.id !== n.id), 'wipe') }
      wipe(h)
      return wipe
    }
    if (h.e.button !== 0) return
    if (h.e.ctrlKey || h.e.metaKey) {
      const upd = (m: Hit) => {
        setBox({ x0: h.x, y0: h.y, x1: m.x, y1: m.y })
        const [a, b] = [Math.min(h.x, m.x), Math.max(h.x, m.x)], [c, d] = [Math.min(h.y, m.y), Math.max(h.y, m.y)]
        setPicked(new Set(live.current.notes.filter((n) => X(n.start + n.len) > a && X(n.start) < b && Y(n.pitch) + ROW > c && Y(n.pitch) < d).map((n) => n.id)))
      }
      upd(h)
      return { move: upd, up: () => setBox(null) }
    }
    const n = noteAt(h)
    if (!n) {
      const pitch = pitchAt(h.y), start = Math.max(0, q(beat(h.x), Math.floor))
      if (pitch > HI || pitch < LO) return
      const made: Note = { id: uid(), start, len: lastLen.current, pitch, vel: 0.85 }
      change((l) => [...l, made], 'draw')
      setPicked(new Set())
      audition(pitch)
      return (m: Hit) => {
        if (Math.abs(m.x - h.x) < 6) return
        const len = Math.max(snap || 1 / 32, q(beat(m.x) - start, Math.ceil))
        lastLen.current = len
        change((l) => l.map((x) => (x.id === made.id ? { ...x, len } : x)), 'draw')
      }
    }
    const group = picked.has(n.id) ? picked : new Set([n.id])
    if (!picked.has(n.id)) setPicked(new Set())
    const key = `move${uid()}`
    if (onEdge(h, n)) {
      const orig = new Map(notes.map((x) => [x.id, x.len]))
      return (m: Hit) => {
        const d = q(beat(m.x) - beat(h.x))
        change((l) => l.map((x) => (group.has(x.id) ? { ...x, len: Math.max(snap || 1 / 32, orig.get(x.id)! + d) } : x)), key)
        lastLen.current = Math.max(snap || 1 / 32, orig.get(n.id)! + d)
      }
    }
    audition(n.pitch, n.vel)
    lastLen.current = n.len
    let ids = group
    if (h.e.shiftKey) {
      const copies = notes.filter((x) => group.has(x.id)).map((x) => ({ ...x, id: uid() }))
      change((l) => [...l, ...copies], key)
      ids = new Set(copies.map((x) => x.id))
      if (group.size > 1) setPicked(ids)
    }
    const orig = new Map(live.current.notes.map((x) => [x.id, x]))
    if (h.e.shiftKey) for (const x of useStore.getState().project.patterns.find((x) => x.id === pat.id)!.notes[ch.id]) orig.set(x.id, x)
    const minStart = Math.min(...[...ids].map((i) => orig.get(i)!.start))
    let heard = n.pitch
    return (m: Hit) => {
      const db = Math.max(-minStart, q(beat(m.x) - beat(h.x))), dp = pitchAt(m.y) - pitchAt(h.y)
      change((l) => l.map((x) => { const o = orig.get(x.id); return ids.has(x.id) && o ? { ...x, start: o.start + db, pitch: Math.min(HI, Math.max(LO, o.pitch + dp)) } : x }), key)
      if (n.pitch + dp !== heard) { heard = n.pitch + dp; audition(heard, n.vel) }
    }
  }

  return (
    <div className="pane grow">
      <div className="bar">
        <select aria-label="Channel" value={ch.id} onChange={(e) => setUi({ channelId: e.target.value })}>{p.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Pattern" value={pat.id} onChange={(e) => selectPattern(e.target.value)}>{p.patterns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Pattern length" value={pat.len} onChange={(e) => { const v = +e.target.value; edit((d) => { d.patterns.find((x) => x.id === pat.id)!.len = v }) }}>{patternLengths(pat.len).map((b) => <option key={b} value={b}>{b === 2 ? 'Half bar' : `${b / 4} bar${b > 4 ? 's' : ''}`}</option>)}</select>
        {ch.inst.kind === 'sampler' && <Choice<SamplerParams['keys']> label="What the keys play" value={ch.inst.keys} onChange={(v) => edit((d) => { const i = d.channels.find((c) => c.id === ch.id)!.inst; if (i.kind === 'sampler') { i.keys = v; if (v !== 'resample') i.gate = true } })} options={KEY_MODES} />}
        <span className="dim">Snap</span>
        <select aria-label="Snap" value={snap} onChange={(e) => setSnap(+e.target.value)}>{SNAPS.map((s) => <option key={s.l} value={s.v}>{s.l}</option>)}</select>
        <span className="dim">Scale</span>
        <select aria-label="Scale root" value={p.scale.root} onChange={(e) => { const v = +e.target.value; edit((d) => { d.scale.root = v }) }}>{NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select>
        <select aria-label="Scale" value={p.scale.name} onChange={(e) => { const v = e.target.value; edit((d) => { d.scale.name = v }) }}>{Object.keys(SCALES).map((n) => <option key={n}>{n}</option>)}</select>
        <span className="dim">Strip</span>
        <select aria-label="Strip under the notes" value={lane} data-hint={LANES[lane].hint} onChange={(e) => setLane(e.target.value as Lane)}>{(Object.keys(LANES) as Lane[]).map((k) => <option key={k} value={k}>{LANES[k].label}</option>)}</select>
        <div className="grow" />
        {mode === 'song' && <Toggle on={false} onChange={() => setUi({ mode: 'pattern' })} hint="The transport is set to play the song. Switch it to loop this pattern.">Loop this pattern</Toggle>}
        <button className="icon" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(12, z / 1.3))}>-</button>
        <button className="icon" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(480, z * 1.3))}>+</button>
      </div>
      <ScrollCanvas label={`Piano roll for ${ch.name}: ${notes.length} notes`} scroller={scroller} width={KEYS + beats * zoom} height={RULER + ROWS * ROW + VEL} draw={draw} onDown={onDown}
        hint="Click to add a note, drag to move, drag its right edge to resize. Right-click deletes, Ctrl-drag selects, Shift-drag copies, Ctrl-wheel zooms."
        onHover={(h) => { if (h.vy > viewH() - VEL) return 'ns-resize'; if (h.vx < KEYS) return 'pointer'; if (h.vy < RULER) return 'default'; const n = noteAt(h); return n ? (onEdge(h, n) ? 'ew-resize' : 'grab') : 'crosshair' }}
        onZoom={(f, h) => setZoom((z) => { const n = Math.min(480, Math.max(12, z * f)); if (n !== z) anchor.current = { beat: (h.x - KEYS) / z, vx: h.vx }; return n })}>
        <div className="playhead" ref={head} style={{ display: 'none' }} />
      </ScrollCanvas>
    </div>
  )
}
