import { expect, test } from '@playwright/test'

// A new screen opens at its top. The conversation used to open at the intake's scroll
// (235 px on an iPhone 14), its first lines above the fold and the question under the floor
// (tour, 1 Dec).
test.use({ viewport: { width: 390, height: 664 } })

test('the conversation opens at its top after a scrolled intake', async ({ page, request }) => {
  await request.post('http://localhost:8787/__reset')
  await page.goto('/')
  await page.getByRole('button', { name: 'Begin' }).click()
  await page.getByText(/^About you ·/).click()
  await page.getByLabel('What would you like the group to help you achieve?').fill('decide whether to run the pilot in January')
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(100)
  await page.getByRole('button', { name: 'Bring it to the group' }).click()
  await expect(page.getByTestId('facilitator').first()).toBeVisible()
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await expect(page.getByText('decide whether to run the pilot in January').first()).toBeInViewport()
})
