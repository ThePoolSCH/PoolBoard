import type { CurvePoint, WarpMarker } from '../audio/curves'
export type { CurvePoint, WarpMarker }

/** Beats are quarter notes everywhere. */
export interface Note {
  id: string; start: number; len: number; pitch: number; vel: number
  /** semitones away from the pitch where the note begins; it then slides into place */
  slide?: number
  /** beats the note takes to reach full volume */
  fade?: number
}

export interface Pattern { id: string; name: string; color: string; len: number; notes: Record<string, Note[]> }

/** Non-destructive edit applied to a sample. The source audio is never modified. */
export interface SoundEdit {
  /** trim, as fractions of the source */
  start: number; end: number
  reverse: boolean
  mode: 'stretch' | 'tape'
  ratio: number
  semitones: number; cents: number
  formant: number; preserveFormants: boolean
  pitchCurve: CurvePoint[]
  warps: WarpMarker[]
  normalize: boolean
  gain: number // dB
  fadeIn: number; fadeOut: number // seconds
  drive: number // 0..1
  crush: number // 0..1
}

export interface Sound {
  id: string; name: string; sampleId: string; color: string
  edit: SoundEdit
  /** slice starts as fractions of the trimmed source (0 is implicit) */
  slices: number[]
  /** MIDI note at which the sound plays untransposed */
  root: number
}

export interface SampleInfo { id: string; name: string; duration: number; sampleRate: number; channels: number }

export interface Adsr { a: number; d: number; s: number; r: number }

export interface SamplerParams {
  kind: 'sampler'
  soundId: string | null
  /** resample: pitch changes length. stretch: every key keeps the length. slices: keys play slices. */
  keys: 'resample' | 'stretch' | 'slices'
  /** false plays the sound to its end whatever the note length */
  gate: boolean
  loop: boolean
  env: Adsr
}

export type Wave = 'sine' | 'triangle' | 'sawtooth' | 'square'
export interface SynthParams {
  kind: 'synth'
  wave: Wave; wave2: Wave; mix2: number; octave2: number
  unison: number; detune: number // cents
  sub: number; noise: number; fm: number
  cutoff: number; res: number; envAmt: number // semitones of filter envelope
  fenv: Adsr; env: Adsr
  lfoRate: number // beats per cycle
  lfoAmt: number // semitones on the cutoff
  lfoShape: Wave
  drive: number
  /** seconds to slide from the previous note when two notes touch */
  glide?: number
  /** cents of pitch wobble that grows on held notes */
  vibrato?: number
}

export interface Channel {
  id: string; name: string; color: string
  vol: number; pan: number; mute: boolean; solo: boolean
  track: string
  inst: SamplerParams | SynthParams
}

export type FxType = 'eq' | 'filter' | 'distortion' | 'crusher' | 'chorus' | 'delay' | 'reverb' | 'compressor' | 'sidechain' | 'limiter'
export interface Fx { id: string; type: FxType; on: boolean; params: Record<string, number>; source?: string }

export interface MixTrack { id: string; name: string; vol: number; pan: number; mute: boolean; solo: boolean; fx: Fx[] }

export type AutoTarget =
  | { kind: 'track'; id: string; param: 'vol' | 'pan' }
  | { kind: 'channel'; id: string; param: 'vol' | 'pan' }
  | { kind: 'fx'; id: string; param: string }

interface ClipBase { id: string; row: number; start: number; len: number }
export interface PatternClip extends ClipBase { kind: 'pattern'; patternId: string; offset: number }
export interface AudioClip extends ClipBase {
  kind: 'audio'; soundId: string; offset: number // beats into the sound
  stretch: number; semitones: number; vol: number; track: string
}
export interface AutoClip extends ClipBase { kind: 'auto'; target: AutoTarget; points: CurvePoint[] }
export type Clip = PatternClip | AudioClip | AutoClip

export interface Row { name: string; mute: boolean }

export interface Project {
  version: 1
  name: string
  bpm: number
  scale: { root: number; name: string }
  channels: Channel[]
  patterns: Pattern[]
  sounds: Sound[]
  samples: SampleInfo[]
  tracks: MixTrack[] // [0] is master
  rows: Row[]
  clips: Clip[]
  loop: { start: number; end: number } | null
}
