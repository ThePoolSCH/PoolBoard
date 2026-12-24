import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { create } from 'zustand'
import { fromNorm, toNorm, type ParamDef } from '../audio/effects/defs'

export function format(d: ParamDef, v: number): string {
  if (d.options) return d.options[Math.round(v)] ?? ''
  switch (d.unit) {
    case '%': return `${Math.round(v * 100)}%`
    case 'Hz': return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} kHz` : `${v.toFixed(v < 10 ? 2 : 0)} Hz`
    case 'dB': return `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`
    case 's': return v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`
    case 'st': return `${v > 0 ? '+' : ''}${Number.isInteger(v) ? v : v.toFixed(1)} st`
    case 'ct': return `${v > 0 ? '+' : ''}${Math.round(v)} ct`
    case 'x': return `${v.toFixed(1)}x`
    case 'beats': return `${v < 1 ? v.toFixed(2) : v.toFixed(1)} beats`
    case ':1': return `${v.toFixed(1)}:1`
  }
  return d.key === 'pan' ? (Math.abs(v) < 0.01 ? 'Center' : `${Math.round(Math.abs(v) * 100)}% ${v < 0 ? 'L' : 'R'}`) : d.step === 1 ? String(Math.round(v)) : v.toFixed(v < 10 ? 2 : 0)
}

/* ---- context menu ---- */
export interface MenuItem { label: string; run: () => void; danger?: boolean; disabled?: boolean }
const useMenu = create<{ at: { x: number; y: number } | null; items: MenuItem[] }>(() => ({ at: null, items: [] }))
export const openMenu = (x: number, y: number, items: MenuItem[]) => useMenu.setState({ at: { x, y }, items })
export function MenuHost() {
  const { at, items } = useMenu()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!at || !el) return
    const r = el.getBoundingClientRect()
    el.style.left = `${Math.max(4, Math.min(at.x, innerWidth - r.width - 4))}px`
    el.style.top = `${Math.max(4, Math.min(at.y, innerHeight - r.height - 4))}px`
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [at])
  useEffect(() => {
    if (!at) return
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) useMenu.setState({ at: null }) }
    addEventListener('pointerdown', close, true)
    addEventListener('blur', close)
    return () => { removeEventListener('pointerdown', close, true); removeEventListener('blur', close) }
  }, [at])
  if (!at) return null
  const step = (d: number) => {
    const all = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    all[(all.indexOf(document.activeElement as HTMLButtonElement) + d + all.length) % all.length]?.focus()
  }
  return (
    <div className="menu" role="menu" ref={ref} onKeyDown={(e) => {
      if (e.key === 'Escape') useMenu.setState({ at: null })
      if (e.key === 'ArrowDown') { e.preventDefault(); step(1) }
      if (e.key === 'ArrowUp') { e.preventDefault(); step(-1) }
      e.stopPropagation()
    }}>
      {items.map((i) => <button key={i.label} role="menuitem" disabled={i.disabled} className={i.danger ? 'danger' : ''} onClick={() => { useMenu.setState({ at: null }); i.run() }}>{i.label}</button>)}
    </div>
  )
}

/* ---- knob ---- */
interface KnobProps { def: ParamDef; value: number; onChange: (v: number) => void; color?: string; small?: boolean; hint?: string; onAutomate?: (norm: number) => void; disabled?: boolean }
export function Knob({ def, value, onChange, color, small, hint, onAutomate, disabled }: KnobProps) {
  const n = toNorm(def, value), size = small ? 26 : 34, r = size / 2 - 3
  const bipolar = def.min < 0 && def.max > 0 && def.curve !== 'log'
  const zero = bipolar ? toNorm(def, 0) : 0
  const A = (t: number) => (-225 + 270 * t) * (Math.PI / 180)
  const pt = (t: number, rad: number) => `${size / 2 + Math.cos(A(t)) * rad} ${size / 2 + Math.sin(A(t)) * rad}`
  const arc = (a: number, b: number) => `M ${pt(a, r)} A ${r} ${r} 0 ${Math.abs(b - a) * 270 > 180 ? 1 : 0} ${b > a ? 1 : 0} ${pt(b, r)}`
  const start = (e: React.PointerEvent) => {
    if (e.button !== 0 || disabled) return
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    let y = e.clientY, acc = n
    const mv = (m: PointerEvent) => {
      acc = Math.min(1, Math.max(0, acc + (y - m.clientY) / (m.shiftKey ? 900 : 160)))
      y = m.clientY
      const v = fromNorm(def, acc)
      if (v !== value) onChange(v)
    }
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up) }
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
  }
  const nudge = (d: number, fine: boolean) => onChange(fromNorm(def, Math.min(1, Math.max(0, def.step ? toNorm(def, value + d * def.step) : n + d * (fine ? 0.002 : 0.02)))))
  const automatable = onAutomate && def.auto
  return (
    <div className={`knob${small ? ' small' : ''}${disabled ? ' off' : ''}`} data-hint={`${hint ?? def.label}. Drag up or down, Shift for fine, double-click to reset${automatable ? ', right-click to automate' : ''}.`}>
      <div className="dial" role="slider" tabIndex={disabled ? -1 : 0} aria-label={def.label} aria-valuemin={def.min} aria-valuemax={def.max} aria-valuenow={value} aria-valuetext={format(def, value)} aria-disabled={disabled}
        onPointerDown={start} onDoubleClick={() => !disabled && onChange(def.def)}
        onContextMenu={(e) => { e.preventDefault(); if (!disabled) openMenu(e.clientX, e.clientY, [...(automatable ? [{ label: 'Create automation clip', run: () => onAutomate(n) }] : []), { label: 'Reset', run: () => onChange(def.def) }]) }}
        onKeyDown={(e) => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); nudge(d, e.shiftKey) } }}>
        <svg width={size} height={size} aria-hidden>
          <path d={arc(0, 1)} className="track" />
          {Math.abs(n - zero) > 0.004 && <path d={arc(zero, n)} style={{ stroke: color ?? 'var(--chalk)' }} />}
          <line x1={size / 2} y1={size / 2} x2={pt(n, r - 3).split(' ')[0]} y2={pt(n, r - 3).split(' ')[1]} />
        </svg>
      </div>
      <span className="lbl">{def.label}</span>
      <span className="val">{format(def, value)}</span>
    </div>
  )
}

export function Choice<V extends string>({ value, options, onChange, label }: { value: V; options: { v: V; label: string; hint?: string }[]; onChange: (v: V) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => <button key={o.v} role="radio" aria-checked={o.v === value} className={o.v === value ? 'on' : ''} data-hint={o.hint} onClick={() => onChange(o.v)}>{o.label}</button>)}
    </div>
  )
}
export function Toggle({ on, onChange, children, hint, className = '' }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode; hint?: string; className?: string }) {
  return <button className={`tgl ${className} ${on ? 'on' : ''}`} aria-pressed={on} data-hint={hint} onClick={() => onChange(!on)}>{children}</button>
}

/** Number readout: drag, wheel, arrows, or double-click to type. */
export function NumberBox({ value, min, max, step = 1, digits = 0, suffix = '', label, onChange, hint }: { value: number; min: number; max: number; step?: number; digits?: number; suffix?: string; label: string; onChange: (v: number) => void; hint?: string }) {
  const [text, setText] = useState<string | null>(null)
  const commit = () => { const v = parseFloat((text ?? '').replace(',', '.')); if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v))); setText(null) }
  const drag = useRef(false)
  return (
    <input className="num" aria-label={label} inputMode="decimal" data-hint={hint ?? `${label}. Drag up or down, or type a value.`}
      value={text ?? value.toFixed(digits) + suffix} readOnly={text === null}
      onPointerDown={(e) => {
        if (text !== null || e.button !== 0) return
        const el = e.currentTarget, y0 = e.clientY, v0 = value
        drag.current = false
        el.setPointerCapture(e.pointerId)
        const mv = (m: PointerEvent) => {
          if (Math.abs(m.clientY - y0) > 3) drag.current = true
          if (drag.current) onChange(Math.min(max, Math.max(min, +(v0 + Math.round((y0 - m.clientY) / 3) * step).toFixed(4))))
        }
        const up = () => {
          el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up)
          if (!drag.current) { setText(value.toFixed(digits)); requestAnimationFrame(() => el.select()) } else el.blur()
        }
        el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up)
      }}
      onChange={(e) => setText(e.target.value)} onBlur={() => text !== null && commit()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') { if (text === null) setText(value.toFixed(digits)); else { commit(); e.currentTarget.blur() } }
        if (e.key === 'Escape') { setText(null); e.currentTarget.blur() }
        const d = { ArrowUp: 1, ArrowDown: -1 }[e.key]
        if (d) { e.preventDefault(); setText(null); onChange(Math.min(max, Math.max(min, +(value + d * step).toFixed(4)))) }
      }} />
  )
}

/* ---- scrolling canvas ---- */
export interface View { x: number; y: number; w: number; h: number }
export interface Hit { x: number; y: number; vx: number; vy: number; e: PointerEvent }
interface ScrollCanvasProps {
  width: number; height: number
  draw: (g: CanvasRenderingContext2D, v: View) => void
  onDown?: (h: Hit) => ((h: Hit) => void) | { move?: (h: Hit) => void; up?: (h: Hit) => void } | void
  onHover?: (h: Hit) => string
  onDouble?: (h: Hit) => void
  onZoom?: (factor: number, h: { x: number; vx: number }) => void
  onDrop?: (h: { x: number; y: number }, data: DataTransfer) => void
  children?: ReactNode
  scroller?: RefObject<HTMLDivElement | null>
  label: string; hint?: string
}
/** Native scrollbars around a viewport-sized canvas. x/y are content coordinates, vx/vy viewport ones. */
export function ScrollCanvas(p: ScrollCanvasProps) {
  const own = useRef<HTMLDivElement>(null), box = p.scroller ?? own, cv = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState<View>({ x: 0, y: 0, w: 0, h: 0 })
  const props = useRef(p)
  props.current = p
  useEffect(() => {
    const el = box.current!
    const read = () => setView((o) => { const n = { x: el.scrollLeft, y: el.scrollTop, w: el.clientWidth, h: el.clientHeight }; return n.x === o.x && n.y === o.y && n.w === o.w && n.h === o.h ? o : n })
    const ro = new ResizeObserver(read)
    ro.observe(el)
    el.addEventListener('scroll', read)
    const wheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !props.current.onZoom) return
      e.preventDefault()
      const vx = e.clientX - el.getBoundingClientRect().left
      props.current.onZoom(Math.exp(-e.deltaY * 0.002), { x: vx + el.scrollLeft, vx })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    read()
    return () => { ro.disconnect(); el.removeEventListener('scroll', read); el.removeEventListener('wheel', wheel) }
  }, [box])
  useLayoutEffect(() => {
    const c = cv.current!, dpr = devicePixelRatio || 1
    if (!view.w || !view.h) return
    const W = Math.round(view.w * dpr), H = Math.round(view.h * dpr)
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, view.w, view.h)
    p.draw(g, view)
  })
  const hit = (e: PointerEvent): Hit => {
    const r = cv.current!.getBoundingClientRect(), vx = e.clientX - r.left, vy = e.clientY - r.top
    return { vx, vy, x: vx + box.current!.scrollLeft, y: vy + box.current!.scrollTop, e }
  }
  return (
    <div className="scroll" ref={box} data-hint={p.hint}
      onDragOver={(e) => { if (p.onDrop) e.preventDefault() }}
      onDrop={(e) => { if (p.onDrop && !e.dataTransfer.files.length) { e.preventDefault(); p.onDrop(hit(e.nativeEvent as unknown as PointerEvent), e.dataTransfer) } }}>
      <div style={{ width: Math.max(p.width, 1), height: Math.max(p.height, 1), position: 'relative' }}>
        <canvas ref={cv} aria-label={p.label} role="img" style={{ width: view.w, height: view.h }}
          onContextMenu={(e) => e.preventDefault()}
          onDoubleClick={(e) => p.onDouble?.(hit(e.nativeEvent as PointerEvent))}
          onPointerMove={(e) => { if (!e.buttons && p.onHover) e.currentTarget.style.cursor = p.onHover(hit(e.nativeEvent)) }}
          onPointerDown={(e) => {
            const el = e.currentTarget
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
            const r = p.onDown?.(hit(e.nativeEvent))
            if (!r) return
            const h = typeof r === 'function' ? { move: r } : r
            el.setPointerCapture(e.pointerId)
            const mv = (m: PointerEvent) => h.move?.(hit(m))
            const up = (m: PointerEvent) => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); (h as { up?: (h: Hit) => void }).up?.(hit(m)) }
            el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
          }} />
        {p.children}
      </div>
    </div>
  )
}

/** Runs every frame while mounted. */
export function useFrame(fn: () => void) {
  const f = useRef(fn)
  f.current = fn
  useEffect(() => {
    let id = 0
    const loop = () => { f.current(); id = requestAnimationFrame(loop) }
    id = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(id)
  }, [])
}
