import { expect, it } from 'vitest'
// A missing file fails this import, so the test is red without the page.
import html from '../public/404.html?raw'

// Cloudflare Pages serves a top-level 404.html with status 404; without it, unknown paths
// return the home page with status 200 (a soft 404). public/ is copied into dist/ by the build.
it('ships public/404.html with a titled page and a link home', () => {
  expect(html).toContain('<title>Page not found — Mastermind Council</title>')
  expect(html).toContain('<h1>Page not found</h1>')
  expect(html).toContain('<p>There is nothing at this address.</p>')
  expect(html).toContain('<a href="/">Back to the home page</a>')
})
