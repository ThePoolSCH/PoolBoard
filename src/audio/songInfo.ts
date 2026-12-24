/** Names, colours and lengths of the default song's sounds. The audio itself is made in a worker (songSounds.ts). */
export const SONG_BPM = 145
export const SONG_BAR = (4 * 60) / SONG_BPM
/** one-bar sounds ring a little longer, so they join without a gap */
export const SONG_TAIL = 0.008
export const SONG_PREFIX = 'builtin:song-'

export interface SongSound { name: string; color: string; seconds: number }
export const SONG_DRUMS: Record<string, SongSound> = {
  kick: { name: 'Deep kick', color: '#f2c230', seconds: 0.24 }, kick2: { name: 'Dry kick', color: '#f2c230', seconds: 0.16 },
  snare: { name: 'Big snare', color: '#4f8fe0', seconds: 0.42 }, snare2: { name: 'Dry snare', color: '#4f8fe0', seconds: 0.3 },
  tick: { name: 'Tick', color: '#ef8a34', seconds: 0.12 }, tick2: { name: 'Soft tick', color: '#ef8a34', seconds: 0.12 },
}
/** One-bar sounds: the letter says what they are, the number is the bar they were written for, counted from 0. */
const BARS: Record<string, [name: string, color: string]> = { g: ['Growl', '#9a6bd0'], b: ['Wobble', '#57b894'], t: ['Chords', '#8fc7d8'], n: ['Hats', '#e0523f'], d: ['Drop hats', '#e0523f'] }

/** `key` is a sample id without its prefix, such as "kick" or "g56". */
export function songSound(key: string): SongSound | undefined {
  const m = /^([a-z])(\d+)$/.exec(key), bar = m && BARS[m[1]]
  return SONG_DRUMS[key] ?? (bar ? { name: `${bar[0]} ${Number(m[2]) + 1}`, color: bar[1], seconds: SONG_BAR + SONG_TAIL } : undefined)
}
export const songSample = (sampleId: string) => (sampleId.startsWith(SONG_PREFIX) ? songSound(sampleId.slice(SONG_PREFIX.length)) : undefined)
