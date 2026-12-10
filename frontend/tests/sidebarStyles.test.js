import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'

test('public navigation and admin sidebar use separate style namespaces', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const { default: NavBar } = await server.ssrLoadModule('/src/components/NavBar.jsx')
  const { default: AdminSidebar } = await server.ssrLoadModule('/src/admin/AdminSidebar.jsx')
  const render = (Component, session, overrides = {}) => renderToStaticMarkup(
    React.createElement(MemoryRouter, null, React.createElement(Component, {
      session, sessionLoading: false, sessionError: null, onSessionChange: () => {}, ...overrides,
    }))
  )
  const publicHtml = render(NavBar, null)
  const signedInHtml = render(NavBar, { role: 'user' })
  const adminHtml = render(AdminSidebar, { role: 'admin' })
  const publicCss = await readFile(new URL('../src/components/NavBar.css', import.meta.url), 'utf8')
  const adminCss = await readFile(new URL('../src/admin/AdminSidebar.css', import.meta.url), 'utf8')

  assert.ok(publicHtml.includes('class="site-nav"'))
  assert.ok(publicHtml.includes('href="/about"'))
  assert.ok(!publicHtml.includes('href="/private-screenings"'))
  assert.ok(publicHtml.includes('Search movies'))
  assert.ok(publicHtml.includes('Login / Register'))
  assert.ok(!publicHtml.includes('href="/user"'))
  assert.ok(signedInHtml.includes('href="/user"'))
  assert.ok(signedInHtml.includes('aria-label="User account"'))
  assert.ok(signedInHtml.includes('Log Out'))
  assert.ok(!signedInHtml.includes('Login / Register'))
  assert.ok(render(NavBar, null, { sessionLoading: true }).includes('Loading session...'))
  const errorHtml = render(NavBar, null, { sessionError: 'Session unavailable.' })
  assert.ok(errorHtml.includes('Session unavailable.'))
  assert.ok(errorHtml.includes('Retry'))
  assert.ok(!errorHtml.includes('Login / Register'))
  assert.ok(adminHtml.includes('class="admin-sidebar"'))
  assert.ok(!publicHtml.includes('admin-sidebar'))
  assert.ok(!adminHtml.includes('site-nav'))
  assert.ok(publicCss.includes('.site-nav__brand'))
  assert.ok(adminCss.includes('.admin-sidebar__brand'))
  assert.ok(!publicCss.includes('.admin-sidebar'))
  assert.ok(!adminCss.includes('.site-nav'))
})
