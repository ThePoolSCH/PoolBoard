import type { SamplerParams } from '../state/types'

/** What a sampler channel plays on each key. Shared by the channel panel and the piano roll. */
export const KEY_MODES: { v: SamplerParams['keys']; label: string; hint: string }[] = [
  { v: 'stretch', label: 'All keys', hint: 'Every key plays the whole sound tuned to that note, always the same length.' },
  { v: 'resample', label: 'Tape', hint: 'Every key plays the whole sound. Higher notes are shorter, lower notes are longer.' },
  { v: 'slices', label: 'Slices', hint: 'Each key plays one piece of the sound, untuned. Cut more pieces in the sample editor.' },
]
