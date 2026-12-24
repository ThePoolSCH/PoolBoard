import { expect, test, type Page } from '@playwright/test'

/** Colour of the piano key for a pitch, read from the canvas; null when scrolled out of view. */
const keyColor = (page: Page, pitch: number) => page.getByRole('img', { name: /^Piano roll/ }).evaluate((c, pitch) => {
  const cv = c as HTMLCanvasElement, box = cv.closest('.scroll')!, y = 20 + (108 - pitch) * 15 - box.scrollTop + 4
  if (y < 20 || y > box.clientHeight - 58) return null
  const r = cv.width / cv.clientWidth, d = cv.getContext('2d')!.getImageData(4 * r, y * r, 1, 1).data
  return `${d[0]},${d[1]},${d[2]}`
}, pitch)
const GREEN = '63,174,116' // Vocal chops channel colour
const WHITE = '205,214,207'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Load vocal demo' }).click()
  await page.locator('.chan .cname', { hasText: 'Vocal chops' }).dblclick()
  await expect(page.getByRole('img', { name: /Piano roll for Vocal chops/ })).toBeVisible()
})

test('held keys light up and go dark on release', async ({ page }) => {
  await page.keyboard.down('q') // C4, slice 1
  await expect.poll(() => keyColor(page, 60)).toBe(GREEN)
  await page.keyboard.up('q')
  await expect.poll(() => keyColor(page, 60)).toBe(WHITE)
  await page.keyboard.down('p') // E5: no slice there, and possibly out of view
  await expect.poll(() => keyColor(page, 76)).toBe('58,77,70')
  await page.keyboard.up('p')
})

test('all keys can play the sound tuned', async ({ page }) => {
  await page.getByRole('radiogroup', { name: 'What the keys play' }).getByRole('radio', { name: 'All keys' }).click()
  await page.keyboard.down('p')
  await expect.poll(() => keyColor(page, 76)).toBe(GREEN)
  await page.waitForTimeout(700)
  await page.getByRole('tab', { name: 'Mixer' }).click()
  await expect.poll(() => page.locator('.strip').nth(3).locator('.meter i').evaluate((e) => (e as HTMLElement).style.clipPath)).not.toBe('')
  await page.keyboard.up('p')
})
