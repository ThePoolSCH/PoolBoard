/** Effect parameter tables: shared by the audio graph, the UI and automation. No Web Audio here. */
import type { Fx, FxType } from '../../state/types'

export interface ParamDef {
  key: string; label: string; min: number; max: number; def: number
  curve?: 'log'; unit?: string; step?: number; options?: string[]
  /** can be driven by automation clips */
  auto?: boolean
}
const mix = (def: number): ParamDef => ({ key: 'mix', label: 'Mix', min: 0, max: 1, def, unit: '%', auto: true })
export const DIVISIONS = [0.125, 1 / 6, 0.25, 1 / 3, 0.5, 0.75, 1, 1.5, 2, 4]
export const DIVISION_LABELS = ['1/32', '1/16T', '1/16', '1/8T', '1/8', '1/8.', '1/4', '1/4.', '1/2', '1 bar']

export const FX_DEFS: Record<FxType, { label: string; params: ParamDef[] }> = {
  eq: { label: 'EQ', params: [
    { key: 'low', label: 'Low', min: -18, max: 18, def: 0, unit: 'dB', auto: true },
    { key: 'mid', label: 'Mid', min: -18, max: 18, def: 0, unit: 'dB', auto: true },
    { key: 'freq', label: 'Mid freq', min: 150, max: 8000, def: 1000, curve: 'log', unit: 'Hz', auto: true },
    { key: 'high', label: 'High', min: -18, max: 18, def: 0, unit: 'dB', auto: true }] },
  filter: { label: 'Filter', params: [
    { key: 'type', label: 'Type', min: 0, max: 2, def: 0, step: 1, options: ['Low-pass', 'High-pass', 'Band-pass'] },
    { key: 'cutoff', label: 'Cutoff', min: 30, max: 18000, def: 18000, curve: 'log', unit: 'Hz', auto: true },
    { key: 'res', label: 'Reso', min: 0, max: 20, def: 1, unit: 'dB', auto: true }] },
  distortion: { label: 'Distortion', params: [
    { key: 'type', label: 'Type', min: 0, max: 2, def: 0, step: 1, options: ['Tube', 'Hard clip', 'Fold'] },
    { key: 'drive', label: 'Drive', min: 0, max: 36, def: 12, unit: 'dB', auto: true },
    { key: 'tone', label: 'Tone', min: 500, max: 18000, def: 12000, curve: 'log', unit: 'Hz', auto: true },
    { key: 'level', label: 'Level', min: -24, max: 6, def: -6, unit: 'dB', auto: true }, mix(1)] },
  crusher: { label: 'Bitcrusher', params: [
    { key: 'bits', label: 'Bits', min: 1, max: 16, def: 8, auto: true },
    { key: 'down', label: 'Downsample', min: 1, max: 50, def: 6, curve: 'log', unit: 'x', auto: true }, mix(1)] },
  chorus: { label: 'Chorus', params: [
    { key: 'rate', label: 'Rate', min: 0.05, max: 8, def: 0.7, curve: 'log', unit: 'Hz', auto: true },
    { key: 'depth', label: 'Depth', min: 0, max: 1, def: 0.4, unit: '%', auto: true }, mix(0.5)] },
  delay: { label: 'Delay', params: [
    { key: 'time', label: 'Time', min: 0, max: DIVISIONS.length - 1, def: 5, step: 1, options: DIVISION_LABELS },
    { key: 'feedback', label: 'Feedback', min: 0, max: 0.95, def: 0.4, unit: '%', auto: true },
    { key: 'tone', label: 'Tone', min: 300, max: 16000, def: 4000, curve: 'log', unit: 'Hz', auto: true },
    { key: 'pingpong', label: 'Ping-pong', min: 0, max: 1, def: 1, step: 1, options: ['Off', 'On'] }, mix(0.3)] },
  reverb: { label: 'Reverb', params: [
    { key: 'decay', label: 'Decay', min: 0.2, max: 10, def: 2.4, curve: 'log', unit: 's' },
    { key: 'damp', label: 'Damping', min: 0, max: 1, def: 0.5, unit: '%' },
    { key: 'pre', label: 'Pre-delay', min: 0, max: 0.2, def: 0.02, unit: 's', auto: true },
    { key: 'lowcut', label: 'Low cut', min: 20, max: 1000, def: 200, curve: 'log', unit: 'Hz', auto: true }, mix(0.25)] },
  compressor: { label: 'Compressor', params: [
    { key: 'threshold', label: 'Threshold', min: -60, max: 0, def: -20, unit: 'dB', auto: true },
    { key: 'ratio', label: 'Ratio', min: 1, max: 20, def: 4, unit: ':1' },
    { key: 'attack', label: 'Attack', min: 0.001, max: 0.2, def: 0.01, curve: 'log', unit: 's' },
    { key: 'release', label: 'Release', min: 0.02, max: 1, def: 0.15, curve: 'log', unit: 's' },
    { key: 'makeup', label: 'Makeup', min: 0, max: 24, def: 4, unit: 'dB', auto: true }] },
  sidechain: { label: 'Sidechain', params: [
    { key: 'amount', label: 'Amount', min: 0, max: 1, def: 0.8, unit: '%' },
    { key: 'attack', label: 'Attack', min: 0.003, max: 0.3, def: 0.003, curve: 'log', unit: 's' },
    { key: 'release', label: 'Release', min: 0.05, max: 2, def: 0.4, curve: 'log', unit: 'beats' },
    { key: 'hold', label: 'Hold', min: 0, max: 1, def: 0, step: 1, options: ['Off', 'On'] }] },
  limiter: { label: 'Limiter', params: [
    { key: 'gain', label: 'Gain', min: -12, max: 24, def: 0, unit: 'dB', auto: true },
    { key: 'ceiling', label: 'Ceiling', min: -12, max: 0, def: -0.5, unit: 'dB' },
    { key: 'release', label: 'Release', min: 0.01, max: 1, def: 0.1, curve: 'log', unit: 's' }] },
}
export const FX_ORDER = Object.keys(FX_DEFS) as FxType[]
export const defaultParams = (t: FxType) => Object.fromEntries(FX_DEFS[t].params.map((p) => [p.key, p.def]))
export const makeFx = (id: string, type: FxType, params: Record<string, number> = {}, source?: string): Fx =>
  ({ id, type, on: true, params: { ...defaultParams(type), ...params }, ...(source ? { source } : {}) })

export const toNorm = (d: Pick<ParamDef, 'min' | 'max' | 'curve'>, v: number) => {
  const n = d.curve === 'log' ? Math.log(v / d.min) / Math.log(d.max / d.min) : (v - d.min) / (d.max - d.min)
  return Math.min(1, Math.max(0, n))
}
export const fromNorm = (d: Pick<ParamDef, 'min' | 'max' | 'curve' | 'step'>, n: number) => {
  const v = d.curve === 'log' ? d.min * (d.max / d.min) ** n : d.min + (d.max - d.min) * n
  return d.step ? Math.round(v / d.step) * d.step : v
}
/** Volume and pan as they appear on tracks and channels. */
export const VOL_DEF: ParamDef = { key: 'vol', label: 'Volume', min: 0, max: 1.25, def: 0.8, unit: '%', auto: true }
export const PAN_DEF: ParamDef = { key: 'pan', label: 'Pan', min: -1, max: 1, def: 0, auto: true }
