import { expect, it } from 'vitest'
import redirects from '../../public/_redirects?raw'
import { VIEW_PATH, viewFromPath } from './CouncilContext'

// public/404.html makes Cloudflare Pages answer unknown paths with 404, so every path the app
// routes itself needs a 200 rewrite to / in public/_redirects, or a reload there 404s.
// The target is / and not /index.html: Pages answers /index.html with a 308 to /, and a rewrite follows it.
const rules = redirects
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => l.split(/\s+/))

it('rewrites every path the app routes to the app shell', () => {
  for (const [, to, code] of rules) expect([to, code]).toEqual(['/', '200'])
  const from = rules.map(([p]) => p)
  const appPaths = [...Object.values(VIEW_PATH).filter((p) => p !== '/'), '/start', '/c/*']
  for (const p of appPaths) expect(from).toContain(p)
})

it('rewrites no path the app would show as not found', () => {
  for (const [p] of rules) expect(viewFromPath(p.replace('*', 'abc123'))).not.toBe('notfound')
})
