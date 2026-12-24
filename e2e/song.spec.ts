import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { makeFx } from '../src/audio/effects/defs'
import { emptyProject, newChannel, synthParams } from '../src/state/defaults'
import type { Note, Project, SynthParams } from '../src/state/types'
import { packProject, unpackProject } from '../src/storage/projectFile'

const errors: string[] = []
test.beforeEach(({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => void d.accept())
})
test.afterEach(() => expect(errors).toEqual([]))

const file = async (page: Page, item: string | RegExp) => { await page.getByRole('button', { name: 'File', exact: true }).click(); await page.getByRole('menuitem', { name: item }).click() }
const title = (page: Page) => page.getByRole('textbox', { name: 'Project name' })
const SONG = 'In for the Kill (remake)', VOCAL = 'Corner Pocket'
const SR = 44100
const exportWav = async (page: Page, item: RegExp) => {
  const dl = page.waitForEvent('download')
  await file(page, item)
  const b = await readFile((await (await dl).path())!), n = b.readUInt32LE(40) / 6
  return Float32Array.from({ length: n }, (_, i) => b.readIntLE(44 + i * 6, 3) / 8388608)
}
const rms = (x: Float32Array, a: number, b: number) => { let s = 0; const i = Math.floor(a * SR), j = Math.floor(b * SR); for (let k = i; k < j; k++) s += x[k] * x[k]; return Math.sqrt(s / (j - i)) }

test('the song opens on a first visit, and both demos are in the File menu', async ({ page }) => {
  await page.goto('/')
  await expect(title(page)).toHaveValue(SONG)
  await file(page, 'Load vocal demo')
  await expect(title(page)).toHaveValue(VOCAL)
  await file(page, 'Load demo song')
  await expect(title(page)).toHaveValue(SONG)
})

test('a visitor who never touched the old demo gets the new song, and keeps it', async ({ page }) => {
  await page.goto('/')
  await file(page, 'Load vocal demo')
  await page.waitForTimeout(900) // autosave
  await page.reload()
  await expect(title(page)).toHaveValue(VOCAL) // already seen the new default
  await page.evaluate(() => localStorage.clear()) // as someone coming from the previous version
  await page.reload()
  await expect(title(page)).toHaveValue(SONG)
  await page.reload()
  await expect(title(page)).toHaveValue(SONG) // and it stays
})

test('an edited old demo is kept', async ({ page }) => {
  await page.goto('/')
  await file(page, 'Load vocal demo')
  await page.getByRole('group', { name: 'Kick steps' }).getByRole('button', { name: 'Step 2', exact: true }).click()
  await page.waitForTimeout(900)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(title(page)).toHaveValue(VOCAL)
})

test('the sounds of the song are made on demand', async ({ page }) => {
  await page.goto('/')
  await page.locator('.side').getByRole('button', { name: 'Growl 57', exact: true }).dblclick()
  await expect(page.getByRole('img', { name: 'Edited waveform, 1.66 seconds' })).toBeVisible({ timeout: 20000 })
  await page.getByRole('radio', { name: 'Pattern' }).click()
  const x = await exportWav(page, /Export pattern/) // Half-time beat, the first in the list
  const step = 60 / 145 / 4
  expect(rms(x, 0, 0.15)).toBeGreaterThan(0.1) // kick
  expect(rms(x, 8 * step, 8 * step + 0.15)).toBeGreaterThan(0.1) // snare
  expect(rms(x, 5 * step, 7 * step)).toBeLessThan(0.01)
})

const beat = 60 / 140
const note = (start: number, len: number, pitch: number, more: Partial<Note> = {}): Note => ({ id: `${start}`, start, len, pitch, vel: 0.8, ...more })
/** One pattern of a sine synth called "Slide", with more changes if needed. */
function sineProject(notes: Note[], synth: Partial<SynthParams> = {}, more: (p: Project) => void = () => {}) {
  const p = emptyProject()
  p.channels = [{ ...newChannel('Slide', synthParams({ wave: 'sine', cutoff: 16000, res: 0, env: { a: 0.005, d: 0.1, s: 1, r: 0.05 }, ...synth }), 0), id: 'slide' }]
  p.patterns[0].len = 16
  p.patterns[0].notes = { slide: notes }
  more(p)
  return p
}
async function render(page: Page, p: Project) {
  await page.goto('/')
  await page.locator('input[type=file][accept*=poolboard]').setInputFiles({ name: 'g.poolboard', mimeType: 'application/zip', buffer: Buffer.from(packProject(p, [])) })
  await expect(page.locator('.chan .cname', { hasText: 'Slide' })).toBeVisible()
  await page.getByRole('radio', { name: 'Pattern' }).click()
  return exportWav(page, /Export pattern/)
}
/** pitch between two times, from the first to the last upward zero crossing */
const pitch = (x: Float32Array, a: number, b: number) => {
  let first = -1, last = 0, n = 0
  for (let i = Math.floor(a * SR) + 1; i < b * SR; i++) if (x[i - 1] < 0 && x[i] >= 0) { const t = i - x[i] / (x[i] - x[i - 1]); if (first < 0) first = t; else n++; last = t }
  return (n * SR) / (last - first)
}
const semitones = (hz: number, from: number) => 12 * Math.log2(hz / from)

test('glide slides between touching notes only', async ({ page }) => {
  // The long release would blur into the next note if touching notes were not handed over.
  const x = await render(page, sineProject([note(0, 2, 57), note(2, 2, 69), note(5, 2, 57), note(10, 2, 69)], { glide: 0.4, env: { a: 0.005, d: 0.1, s: 1, r: 0.8 } }))
  expect(pitch(x, 0.2, 0.7)).toBeCloseTo(220, 0)
  expect(semitones(pitch(x, 2 * beat + 0.17, 2 * beat + 0.23), 220)).toBeGreaterThan(5) // half way up
  expect(semitones(pitch(x, 2 * beat + 0.17, 2 * beat + 0.23), 220)).toBeLessThan(7)
  expect(pitch(x, 2 * beat + 0.45, 2 * beat + 0.8)).toBeCloseTo(440, 0)
  expect(pitch(x, 10 * beat + 0.05, 10 * beat + 0.25)).toBeCloseTo(440, 0) // there was a gap before it
})

test('a note can slide in and fade in', async ({ page }) => {
  const x = await render(page, sineProject([note(0, 4, 69), note(6, 4, 69, { slide: -12, fade: 1 })]))
  const t = 6 * beat
  expect(pitch(x, 0.01, 0.1)).toBeCloseTo(440, 0)
  expect(semitones(pitch(x, t + 0.03, t + 0.08), 440)).toBeLessThan(-7) // still far below
  expect(semitones(pitch(x, t + beat / 2 - 0.02, t + beat / 2 + 0.02), 440)).toBeCloseTo(-3, 0)
  expect(pitch(x, t + beat + 0.02, t + beat + 0.3)).toBeCloseTo(440, 0)
  const full = rms(x, 0.2, 0.4)
  expect(rms(x, t, t + 0.05) / full).toBeLessThan(0.15)
  expect(rms(x, t + beat / 2 - 0.03, t + beat / 2 + 0.03) / full).toBeCloseTo(0.5, 1)
  expect(rms(x, t + beat + 0.1, t + beat + 0.3) / full).toBeCloseTo(1, 1)
})

test('vibrato grows on held notes', async ({ page }) => {
  const x = await render(page, sineProject([note(0, 6, 69)], { vibrato: 100 }))
  const swing = (a: number, b: number) => { const c = []; for (let t = a; t < b; t += 0.02) c.push(100 * semitones(pitch(x, t, t + 0.03), 440)); return Math.max(...c) - Math.min(...c) }
  expect(swing(0.02, 0.15)).toBeLessThan(15)
  expect(swing(1, 2)).toBeGreaterThan(140)
  expect(swing(1, 2)).toBeLessThan(230)
})

test('a sidechain can hold a track down for as long as a note lasts', async ({ page }) => {
  const x = await render(page, sineProject([note(0, 12, 69)], {}, (p) => {
    p.channels.push({ ...newChannel('Key', synthParams(), 1, 'bass'), id: 'key', vol: 0 })
    p.patterns[0].notes.key = [note(3, 4, 60)]
    p.channels[0].track = 'synths'
    p.tracks.find((t) => t.id === 'synths')!.fx = [makeFx('duck', 'sidechain', { amount: 0.5, attack: 0.05, release: 0.2, hold: 1 }, 'key')]
  }))
  const full = rms(x, beat, 2.5 * beat)
  expect(rms(x, 4 * beat, 6.8 * beat) / full).toBeCloseTo(0.5, 1)
  expect(rms(x, 8.5 * beat, 11 * beat) / full).toBeCloseTo(1, 1)
})

test('the strip under the piano roll edits slide in and fade in', async ({ page }) => {
  await page.goto('/')
  await file(page, 'New project')
  await page.locator('.chan .cname', { hasText: 'Synth' }).dblclick()
  const roll = page.getByRole('img', { name: /Piano roll for Synth/ }), b = (await roll.boundingBox())!, stem = { x: 64 + 1.5, y: b.height - 5 }
  await roll.click({ position: { x: 64 + 5, y: (b.height - 58) / 2 } })
  await expect(page.getByRole('img', { name: /1 notes/ })).toBeVisible()
  const drag = async (to: number) => { await page.mouse.move(b.x + stem.x + 1, b.y + b.height - 28); await page.mouse.down(); await page.mouse.move(b.x + stem.x + 1, b.y + to, { steps: 4 }); await page.mouse.up() }
  const saved = async () => {
    const dl = page.waitForEvent('download')
    await file(page, 'Save project file')
    const { project } = unpackProject(new Uint8Array(await readFile((await (await dl).path())!)))
    return Object.values(project.patterns[0].notes).flat()[0]
  }
  await page.getByLabel('Strip under the notes').selectOption('slide')
  await drag(b.height - 5)
  await page.getByLabel('Strip under the notes').selectOption('fade')
  await drag(b.height - 28)
  const n = await saved()
  expect(n.slide).toBe(-12)
  expect(n.fade).toBeCloseTo(0.5, 1)
  expect(n.vel).toBe(0.85)
  await page.mouse.click(b.x + stem.x + 1, b.y + b.height - 28, { button: 'right' })
  expect((await saved()).fade).toBe(0)
})
