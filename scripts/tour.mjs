#!/usr/bin/env node
// `npm run tour`: the whole app locally with no real password, no real email and no model.
// Starts the stub gateway (door on, read-aloud on), the stub Supabase and a dev build pointed
// at both, then walks Eyal's first visit on an iPhone 14 in WebKit: door → sign in by email
// code (read from the stub, not an inbox) → waiting for approval → Pavol approves (stub) →
// Check again → roster → intake → first round → his first answer. Screenshots per step.
//
//   npm run tour                 # walk, shots in .tmp/tour/, then stop everything
//   KEEP=1 npm run tour          # walk, then leave the stack up at http://localhost:5180
//
// ponytail: stubs, not llm.dravec.org: canned wording, so this checks screens and flow, not
// what the advisers say. scripts/walkthrough.mjs is the real-model walk.

import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { webkit, devices } from '@playwright/test'

const GW = 'http://localhost:8787', SB = 'http://localhost:8788', APP = 'http://localhost:5180'
const OUT = '.tmp/tour'
const EYAL = { id: 'pending-e7a10000-0000-4000-8000-000000000001', email: 'eyal@test.dravec.org' }
mkdirSync(OUT, { recursive: true })

const kids = []
const run = (cmd, args, env = {}) => {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'inherit'] })
  kids.push(p)
}
const stop = () => kids.forEach((p) => p.kill())
process.on('SIGINT', () => (stop(), process.exit(130)))

const up = async (url) => {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(url)).status < 500) return } catch {}
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`not up: ${url}`)
}
const post = (url, data) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data ?? {}) })

run('node', ['scripts/stub-gateway.mjs'], { STUB_PASSWORD: 'tour-door', STUB_TURN_DELAY_MS: '300', STUB_DELTA_MS: '300' })
run('node', ['scripts/stub-supabase.mjs'])
run('npx', ['vite', '--port', '5180', '--strictPort'], {
  VITE_GATEWAY_URL: GW, VITE_SUPABASE_URL: SB, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_stub',
})
await Promise.all([up(`${GW}/health`), up(`${SB}/health`), up(APP)])
await post(`${GW}/__reset`); await post(`${SB}/__reset`)
await post(`${SB}/__seed`, { users: [EYAL], rows: {} })
await post(`${GW}/__tts`, { mode: 'on' })

const browser = await webkit.launch()
const page = await browser.newPage({ ...devices['iPhone 14'] })
const errors = []
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('pageerror', (e) => errors.push(String(e)))
let n = 0
const shot = async (name) => {
  await page.waitForTimeout(400)
  const file = `${OUT}/${String(++n).padStart(2, '0')}-${name}.png`
  await page.screenshot({ path: file })
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  console.log(file, wide > 1 ? `  SIDEWAYS SCROLL ${wide}px` : '')
}

try {
  await page.goto(APP)
  const door = page.getByTestId('password-panel')
  await shot('door')
  await door.getByRole('button', { name: 'Have an account? Sign in' }).click()
  await door.getByLabel('Email').fill(EYAL.email)
  await door.getByRole('button', { name: 'Send link' }).click()
  await door.getByLabel('Code from the email').waitFor()
  const { code } = await (await fetch(`${SB}/__otp?email=${EYAL.email}`)).json()
  await door.getByLabel('Code from the email').fill(code)
  await shot('code')
  await door.getByRole('button', { name: 'Use code' }).click()
  await page.getByRole('heading', { name: 'Waiting for approval' }).waitFor({ timeout: 20_000 })
  await shot('waiting')
  await post(`${GW}/__approve`, { sub: EYAL.id })
  await door.getByRole('button', { name: 'Check again' }).click()
  await page.getByRole('button', { name: 'Begin' }).waitFor({ timeout: 20_000 })
  await shot('roster')
  await page.getByRole('button', { name: 'Begin' }).click()
  await page.getByText(/^About you ·/).click()
  await page.getByLabel('What would you like the group to help you achieve?').fill('decide whether to run the pilot in January')
  await shot('intake')
  await page.getByRole('button', { name: 'Bring it to the group' }).click()
  await page.getByTestId('floor').first().waitFor({ timeout: 30_000 })
  await page.getByTestId('streaming').waitFor({ state: 'detached', timeout: 30_000 })
  await shot('first-round')
  await page.getByTestId('type-instead').click()
  await page.getByTestId('voice-draft').fill('The constraint is my time, not demand.')
  await page.getByTestId('voice-send').click()
  await page.getByTestId('streaming').waitFor({ state: 'detached', timeout: 30_000 })
  await shot('second-round')
  const read = await (await fetch(`${GW}/__tts`)).json()
  console.log(`read aloud: ${read.length} line(s)${read[0] ? `, first: "${read[0].text.slice(0, 60)}"` : ''}`)
} catch (e) {
  await shot('FAILED')
  console.error('tour stopped:', e.message.split('\n')[0])
  process.exitCode = 1
} finally {
  console.log(errors.length ? `console errors:\n  ${errors.join('\n  ')}` : 'console errors: none')
  await browser.close()
  if (process.env.KEEP) console.log(`stack up at ${APP} (door key: tour-door). Ctrl-C to stop.`)
  else stop()
}
