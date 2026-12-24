import { expect, test, type Page } from '@playwright/test'
import { encodeWav } from '../src/audio/wav'

const SR = 44100
const HEAD = 104, RULER = 22, ROW = 46, ZOOM = 9
const errors: string[] = []
test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => void d.accept())
  await page.goto('/')
  await page.waitForSelector('.chan')
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'New project' }).click()
  const x = new Float32Array(SR * 6 / 7 * 2).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 220 * i) / SR)) // 4 beats at 140
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: Buffer.from(encodeWav([x], SR)) })
  await expect(page.getByRole('textbox', { name: 'Sound name' })).toHaveValue('tone')
})
test.afterEach(() => expect(errors).toEqual([]))

const at = async (page: Page, beat: number, row: number) => {
  const b = (await page.getByRole('img', { name: /^Playlist/ }).boundingBox())!
  return { x: b.x + HEAD + beat * ZOOM, y: b.y + RULER + row * ROW + 7 }
}
const drag = async (page: Page, a: { x: number; y: number }, b: { x: number; y: number }) => {
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up()
}
const clips = (page: Page, n: number) => expect(page.getByRole('img', { name: `Playlist: ${n} clips` })).toBeVisible()

test('place, stretch, cut, copy and delete clips', async ({ page }) => {
  const p0 = await at(page, 8.5, 2)
  await page.mouse.click(p0.x, p0.y)
  await clips(page, 1)
  await page.getByRole('radio', { name: 'Stretch', exact: true }).first().click()
  const edge = await at(page, 11.8, 2)
  await drag(page, edge, await at(page, 16, 2))
  await expect(page.getByLabel('Clip stretch')).toHaveValue('200%')
  await page.getByRole('radio', { name: 'Cut' }).click()
  const mid = await at(page, 12, 2)
  await page.mouse.click(mid.x, mid.y)
  await clips(page, 2)
  await page.getByRole('radio', { name: 'Place' }).click()
  await page.keyboard.down('Shift')
  await drag(page, await at(page, 13.5, 2), await at(page, 21.5, 4))
  await page.keyboard.up('Shift')
  await clips(page, 3)
  const del = await at(page, 21.5, 4)
  await page.mouse.click(del.x, del.y, { button: 'right' })
  await clips(page, 2)
})

test('the ruler sets a loop and playback stays inside it', async ({ page }) => {
  const r = await at(page, 0, 0)
  await drag(page, { x: r.x + 4 * ZOOM, y: r.y - 16 }, { x: r.x + 8 * ZOOM - 2, y: r.y - 16 })
  await expect(page.getByRole('button', { name: 'Clear loop' })).toBeVisible()
  await page.mouse.click(r.x + 4 * ZOOM, r.y - 16)
  await expect(page.locator('.clock')).toHaveText('2.1.1')
  await page.keyboard.press('Space')
  const seen = new Set<string>()
  for (let i = 0; i < 25; i++) { seen.add((await page.locator('.clock').textContent())!.split('.')[0]); await page.waitForTimeout(100) }
  expect([...seen]).toEqual(['2'])
})

test('a warp marker is added, moved and removed', async ({ page }) => {
  await page.getByRole('radio', { name: 'Warp' }).click()
  const wave = page.getByRole('img', { name: /Edited waveform/ }), b = (await wave.boundingBox())!, X = (f: number) => b.x + (f * b.width) / 1.12, y = b.y + 60
  await drag(page, { x: X(0.5), y }, { x: X(0.7), y })
  const clear = page.getByRole('button', { name: 'Clear', exact: true })
  await expect(clear).toBeEnabled()
  await expect(page.getByLabel('Length in beats')).toHaveValue('4.00 bt') // warping never changes the length
  await page.mouse.click(X(0.7), y, { button: 'right' })
  await expect(clear).toBeDisabled()
})

test('notes played on the keyboard are recorded', async ({ page }) => {
  await page.getByRole('tab', { name: 'Channel rack' }).click()
  await page.locator('.chan .cname', { hasText: 'Synth' }).click()
  await page.getByRole('button', { name: 'Record notes' }).click()
  await page.keyboard.press('Space')
  await expect(page.locator('.clock')).not.toHaveText('1.1.1')
  await page.keyboard.down('q'); await page.waitForTimeout(250); await page.keyboard.up('q')
  await page.keyboard.press('Space')
  await page.getByRole('tab', { name: 'Piano roll' }).click()
  await expect(page.getByRole('img', { name: 'Piano roll for Synth: 1 notes' })).toBeVisible()
})

test('an automation clip can be drawn into a rise', async ({ page }) => {
  await page.getByRole('tab', { name: 'Mixer' }).click()
  await page.locator('.strip', { has: page.locator('input[value="Vocals"]') }).click({ position: { x: 40, y: 50 } })
  await page.getByRole('button', { name: 'Effect', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Reverb' }).click()
  await page.getByRole('slider', { name: 'Mix' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Create automation clip' }).click()
  await expect(page.getByText('Vocals: Reverb mix, 25% to 25%')).toBeVisible()
  const o = await at(page, 0, 0), y = (v: number) => o.y - 7 + 19 + (1 - v) * 21
  await drag(page, { x: o.x + 16 * ZOOM - 2, y: y(0.25) }, { x: o.x + 16 * ZOOM - 2, y: y(1) - 2 })
  await expect(page.getByText('Vocals: Reverb mix, 25% to 100%')).toBeVisible()
})
