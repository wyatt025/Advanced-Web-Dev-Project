import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'

test('public and admin sidebars use separate style namespaces', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const { default: Sidebar } = await server.ssrLoadModule('/src/components/Sidebar.jsx')
  const { default: AdminSidebar } = await server.ssrLoadModule('/src/admin/AdminSidebar.jsx')
  const render = (Component, session) => renderToStaticMarkup(
    React.createElement(MemoryRouter, null, React.createElement(Component, {
      session, sessionLoading: false, sessionError: null, onSessionChange: () => {},
    }))
  )
  const publicHtml = render(Sidebar, null)
  const adminHtml = render(AdminSidebar, { role: 'admin' })
  const publicCss = await readFile(new URL('../src/components/Sidebar.css', import.meta.url), 'utf8')
  const adminCss = await readFile(new URL('../src/admin/AdminSidebar.css', import.meta.url), 'utf8')

  assert.ok(publicHtml.includes('class="site-sidebar"'))
  assert.ok(adminHtml.includes('class="admin-sidebar"'))
  assert.ok(!publicHtml.includes('admin-sidebar'))
  assert.ok(!adminHtml.includes('site-sidebar'))
  assert.ok(publicCss.includes('.site-sidebar__brand'))
  assert.ok(adminCss.includes('.admin-sidebar__brand'))
  assert.ok(!publicCss.includes('.admin-sidebar'))
  assert.ok(!adminCss.includes('.site-sidebar'))
})
