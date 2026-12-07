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
  assert.ok(!html.includes('href="/user"'))
  assert.ok(!html.includes('Log out'))
})

test('admin account controls move to their own bar with the public profile icon', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const AdminAccountBar = (await server.ssrLoadModule('/src/admin/AdminAccountBar.jsx')).default
  const NavBar = (await server.ssrLoadModule('/src/components/NavBar.jsx')).default
  const render = (element) => renderToStaticMarkup(React.createElement(MemoryRouter, { initialEntries: ['/user'] }, element))
  const admin = render(React.createElement(AdminAccountBar, { onSessionChange: () => {} }))
  const publicNav = render(React.createElement(NavBar, {
    session: { role: 'user' }, sessionLoading: false, onSessionChange: () => {},
  }))
  assert.ok(admin.includes('class="admin-account-bar"'))
  assert.ok(admin.includes('href="/user"'))
  assert.ok(admin.includes('aria-label="User account"'))
  assert.ok(admin.includes('admin-account-bar__profile is-active'))
  assert.ok(admin.includes('Log out'))
  assert.ok(admin.includes('role="status"'))
  const adminIcon = admin.slice(admin.indexOf('<svg'), admin.indexOf('</svg>') + 6)
  const publicIcon = publicNav.slice(publicNav.lastIndexOf('<svg'), publicNav.lastIndexOf('</svg>') + 6)
  assert.equal(adminIcon, publicIcon)
})
