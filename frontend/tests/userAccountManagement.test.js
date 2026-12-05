import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'
test('admin sidebar includes an employee view link', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const AdminSidebar = (await server.ssrLoadModule('/src/admin/AdminSidebar.jsx')).default
  const html = renderToStaticMarkup(React.createElement(MemoryRouter, { initialEntries: ['/admin'] },
    React.createElement(AdminSidebar, {
      session: { role: 'admin' },
      sessionLoading: false,
      sessionError: '',
      onSessionChange: () => {},
    })))
  assert.ok(html.includes('Employee View'))
  assert.ok(html.includes('href="/employee"'))
})
