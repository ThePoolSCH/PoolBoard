import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { emptyProject, newChannel, synthParams } from '../src/state/defaults'
import { packProject } from '../src/storage/projectFile'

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

test('a visitor who never touched the old demo gets the new song, once', async ({ page }) => {
  await page.goto('/')
  await file(page, 'Load vocal demo')
  await page.waitForTimeout(900) // autosave
  await page.reload()
  await expect(title(page)).toHaveValue(VOCAL) // already seen the new default
  await page.evaluate(() => localStorage.clear()) // as someone coming from the previous version
  await page.reload()
  await expect(title(page)).toHaveValue(SONG)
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

test('glide slides between touching notes only', async ({ page }) => {
  const p = emptyProject(), beat = 60 / 140
  const ch = { ...newChannel('Slide', synthParams({ wave: 'sine', cutoff: 16000, res: 0, glide: 0.4 }), 0), id: 'slide' }
  const note = (start: number, len: number, pitch: number) => ({ id: `${start}`, start, len, pitch, vel: 0.8 })
  p.channels = [ch]
  p.patterns[0].len = 12
  p.patterns[0].notes = { slide: [note(0, 2, 57), note(2, 2, 69), note(5, 2, 57), note(8, 2, 69)] }
  await page.goto('/')
  await page.locator('input[type=file][accept*=poolboard]').setInputFiles({ name: 'g.poolboard', mimeType: 'application/zip', buffer: Buffer.from(packProject(p, [])) })
  await expect(page.getByText('Slide', { exact: true }).first()).toBeVisible()
  await page.getByRole('radio', { name: 'Pattern' }).click()
  const x = await exportWav(page, /Export pattern/)
  const pitch = (a: number, b: number) => { let n = 0; for (let i = Math.floor(a * SR) + 1; i < b * SR; i++) if (x[i - 1] < 0 && x[i] >= 0) n++; return n / (b - a) }
  expect(pitch(0.2, 0.7)).toBeCloseTo(220, -1)
  expect(pitch(2 * beat + 0.15, 2 * beat + 0.25)).toBeGreaterThan(270) // half way up
  expect(pitch(2 * beat + 0.15, 2 * beat + 0.25)).toBeLessThan(350)
  expect(pitch(2 * beat + 0.5, 2 * beat + 0.8)).toBeCloseTo(440, -1)
  expect(pitch(8 * beat + 0.05, 8 * beat + 0.25)).toBeCloseTo(440, -1) // there was a gap before it
})
