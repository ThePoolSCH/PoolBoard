import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { encodeWav } from '../src/audio/wav'

const SR = 44100
const tone = (hz: number, secs: number) => Buffer.from(encodeWav([new Float32Array(SR * secs).map((_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / SR))], SR))
const errors: string[] = []

test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => void d.accept())
  await page.goto('/')
  await page.waitForSelector('.chan')
})
test.afterEach(() => expect(errors).toEqual([]))

const file = async (page: Page, item: RegExp) => { await page.getByRole('button', { name: 'File', exact: true }).click(); await page.getByRole('menuitem', { name: item }).click() }
const importTone = async (page: Page, hz = 220, secs = 1) => {
  await page.locator('input[type=file][multiple]').setInputFiles({ name: `tone.wav`, mimeType: 'audio/wav', buffer: tone(hz, secs) })
  await expect(page.getByRole('textbox', { name: 'Sound name' })).toHaveValue('tone')
}
const exportWav = async (page: Page, item: RegExp) => {
  const dl = page.waitForEvent('download')
  await file(page, item)
  const b = await readFile((await (await dl).path())!)
  const n = b.readUInt32LE(40) / 6, x = new Float32Array(n)
  for (let i = 0; i < n; i++) x[i] = b.readIntLE(44 + i * 6, 3) / 8388608
  return x
}
/** zero-crossing pitch between two times */
const pitch = (x: Float32Array, a: number, b: number) => {
  let first = -1, last = 0, n = 0
  for (let i = Math.floor(a * SR) + 1; i < b * SR; i++) if (x[i - 1] < 0 && x[i] >= 0) { const t = i - x[i] / (x[i] - x[i - 1]); if (first < 0) first = t; else n++; last = t }
  return (n * SR) / (last - first)
}
const peak = (x: Float32Array, a: number, b: number) => { let p = 0; for (let i = Math.floor(a * SR); i < Math.min(x.length, b * SR); i++) p = Math.max(p, Math.abs(x[i])); return p }

test('stretch and pitch a sound, place it, export it', async ({ page }) => {
  await file(page, /New project/)
  await importTone(page)
  await expect(page.getByLabel('Root note')).toHaveValue('57')
  await page.getByLabel('Fit to beats').selectOption('4') // 1 bar at 140 BPM = 1.714 s
  await expect(page.getByLabel('Length in beats')).toHaveValue('4.00 bt')
  const knob = page.getByRole('slider', { name: 'Pitch', exact: true })
  for (let i = 0; i < 7; i++) await knob.press('ArrowUp')
  await page.getByRole('button', { name: 'Add to playlist' }).click()
  await expect(page.getByRole('img', { name: 'Playlist: 1 clips' })).toBeVisible()
  const x = await exportWav(page, /Export song/)
  expect(x.length / SR).toBeCloseTo(1.714 + 3, 1)
  expect(Math.abs(1200 * Math.log2(pitch(x, 0.2, 1.5) / (220 * 2 ** (7 / 12))))).toBeLessThan(5)
  expect(peak(x, 0.1, 1.6)).toBeGreaterThan(0.15)
  expect(peak(x, 1.8, 4)).toBeLessThan(0.001)
})

test('dragging the edge stretches, and undo restores', async ({ page }) => {
  await importTone(page)
  const len = page.getByLabel('Length in seconds'), wave = page.getByRole('img', { name: /Edited waveform/ })
  await expect(len).toHaveValue('1.00 s')
  const b = (await wave.boundingBox())!, x = b.x + b.width / 1.12
  await page.mouse.move(x, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.45, b.y + b.height / 2, { steps: 8 }); await page.mouse.up()
  expect(parseFloat(await len.inputValue())).toBeCloseTo(0.5, 1)
  await page.keyboard.press('Control+z')
  await expect(len).toHaveValue('1.00 s')
})

test('draw a pitch bend and hear it in the export', async ({ page }) => {
  await file(page, /New project/)
  await importTone(page, 220, 2)
  const wave = page.getByRole('img', { name: /Edited waveform/ }), b = (await wave.boundingBox())!
  const X = (f: number) => (f * b.width) / 1.12, Y = (v: number) => b.height / 2 - (v / (12 * 1.08)) * (b.height / 2 - 14)
  for (const [f, v] of [[0.02, 0], [0.4, 0], [0.6, 12]]) await wave.click({ position: { x: X(f), y: Y(v) } })
  await page.getByRole('button', { name: 'Add to playlist' }).click()
  const x = await exportWav(page, /Export song/)
  expect(Math.abs(1200 * Math.log2(pitch(x, 0.15, 0.7) / 220))).toBeLessThan(6)
  expect(Math.abs(1200 * Math.log2(pitch(x, 1.3, 1.9) / 440))).toBeLessThan(6)
})

test('slice a sound and play the slices from the piano roll', async ({ page }) => {
  await file(page, /New project/)
  await importTone(page, 330, 2)
  await page.getByRole('radio', { name: 'Slices' }).click()
  await page.getByRole('button', { name: 'Grid' }).click()
  await page.getByRole('menuitem', { name: '4 equal slices' }).click()
  await page.getByRole('button', { name: 'Send to piano roll' }).click()
  await page.getByRole('tab', { name: 'Piano roll' }).click()
  const roll = page.getByRole('img', { name: /Piano roll for tone/ }), b = (await roll.boundingBox())!
  await roll.click({ position: { x: 64 + 5, y: (b.height - 58) / 2 } })
  await roll.click({ position: { x: 64 + 96 * 2 + 5, y: (b.height - 58) / 2 } })
  await expect(page.getByRole('img', { name: /2 notes/ })).toBeVisible()
  await page.getByRole('radio', { name: 'Pattern' }).click()
  const x = await exportWav(page, /Export pattern/)
  const beat = 60 / 140
  expect(peak(x, 0.05, 0.15)).toBeGreaterThan(0.1)
  expect(peak(x, beat * 1, beat * 1.9)).toBeLessThan(0.001) // half-beat note, slice is cut
  expect(peak(x, beat * 2.05, beat * 2.3)).toBeGreaterThan(0.1)
})

test('steps survive a reload', async ({ page }) => {
  await file(page, /New project/)
  const steps = page.getByRole('group', { name: 'Kick steps' })
  await steps.getByRole('button', { name: 'Step 5', exact: true }).click()
  await expect(steps.getByRole('button', { name: 'Step 5', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(900)
  await page.reload()
  await expect(page.getByRole('group', { name: 'Kick steps' }).getByRole('button', { name: 'Step 5', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('project files carry their audio', async ({ page, browser }) => {
  await file(page, /New project/)
  await importTone(page)
  const dl = page.waitForEvent('download')
  await file(page, /Save project/)
  const path = (await (await dl).path())!
  const other = await (await browser.newContext()).newPage()
  await other.goto('/')
  await other.locator('input[type=file][accept*=poolboard]').setInputFiles({ name: 'x.poolboard', mimeType: 'application/zip', buffer: await readFile(path) })
  await other.locator('.side').getByRole('button', { name: 'tone', exact: true }).dblclick()
  await expect(other.getByRole('img', { name: 'Edited waveform, 1.00 seconds' })).toBeVisible()
})

test('live playback moves and makes sound', async ({ page }) => {
  await page.getByRole('tab', { name: 'Mixer' }).click()
  await page.keyboard.press('Space')
  await expect.poll(() => page.locator('.clock').textContent(), { timeout: 20000 }).toMatch(/^[2-9]\./)
  expect(await page.locator('.strip.master .meter i').evaluate((e) => (e as HTMLElement).style.clipPath)).not.toBe('')
  await page.keyboard.press('Space')
  await expect(page.getByRole('button', { name: 'Play', exact: true })).not.toHaveClass(/on/)
})

test('record from the microphone', async ({ page }) => {
  await page.getByRole('button', { name: 'Record', exact: true }).click()
  await page.getByRole('button', { name: 'Stop', exact: true }).first().waitFor()
  await page.waitForTimeout(1500)
  await page.locator('.side').getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Sound name' })).toHaveValue('Recording 1')
  expect(parseFloat(await page.getByLabel('Length in seconds').inputValue())).toBeGreaterThan(0.8)
})

test('automate a knob, add an effect', async ({ page }) => {
  await file(page, /New project/)
  await page.getByRole('tab', { name: 'Mixer' }).click()
  await page.getByRole('button', { name: 'Effect', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Filter' }).click()
  await page.getByRole('slider', { name: 'Cutoff' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Create automation clip' }).click()
  await expect(page.getByRole('img', { name: 'Playlist: 1 clips' })).toBeVisible()
  await expect(page.getByText('Master: Filter cutoff')).toBeVisible()
})
