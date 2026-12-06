import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'
import {
  getPrivateScreeningOptions, sendPrivateScreeningRequest, getCompanyBookingRequests, updateCompanyBookingRequest,
} from '../src/api/privateScreeningApi.js'

test('private screening APIs use separate public submission and admin review routes', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/options')) return Response.json({ movies: [], cinemas: [] })
    if (options.method === 'PATCH') return Response.json({ error: 'Request changed.' }, { status: 409 })
    if (options.method === 'POST') return Response.json({ message: 'Sent' }, { status: 201 })
    return Response.json([])
  })
  await getPrivateScreeningOptions()
  await sendPrivateScreeningRequest({ companyName: 'Company' })
  assert.deepEqual(JSON.parse(mock.mock.calls[1].arguments[1].body), { companyName: 'Company' })
  await getCompanyBookingRequests()
  await assert.rejects(updateCompanyBookingRequest(3, 'pending', 'confirmed'), { message: 'Request changed.' })
  assert.equal(mock.mock.calls[3].arguments[0], '/api/admin/company-booking-requests/3')
  assert.deepEqual(JSON.parse(mock.mock.calls[3].arguments[1].body), { expectedStatus: 'pending', status: 'confirmed' })
})

test('public and admin navigation expose the relevant pages', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
  t.after(() => server.close())
  const load = async (path) => (await server.ssrLoadModule(path)).default
  const sidebar = await load('/src/components/Sidebar.jsx')
  const adminSidebar = await load('/src/admin/AdminSidebar.jsx')
  const page = await load('/src/pages/PrivateScreeningPage.jsx')
  const admin = await load('/src/admin/CompanyBookingRequests.jsx')
  const renderNav = (component, props) => renderToStaticMarkup(React.createElement(MemoryRouter, null, React.createElement(component, props)))
  assert.ok(renderNav(sidebar, { sessionLoading: false }).includes('/private-screenings'))
  assert.ok(renderNav(adminSidebar, { sessionLoading: false, session: { role: 'admin' } }).includes('/admin/company-booking-requests'))
  assert.ok(renderToStaticMarkup(React.createElement(page)).includes('does not reserve a screening'))
  const adminPage = renderToStaticMarkup(React.createElement(admin))
  assert.ok(adminPage.includes('Contact the business manually'))
  assert.ok(adminPage.includes('does not create a screening or booking'))
  const { CompanyBookingRequest } = await server.ssrLoadModule('/src/admin/CompanyBookingRequests.jsx')
  const item = { companyName: 'Business', companyId: '123', movieTitle: 'Movie', cinemaName: 'Cinema',
    requestedAt: '2099-01-15T10:30:00Z', createdAt: '2026-01-01T10:00:00Z', phone: '123', email: 'a@example.com' }
  for (const [status, buttons] of [
    ['pending', ['confirmed', 'cancelled']],
    ['confirmed', ['pending', 'cancelled']],
    ['cancelled', ['pending', 'confirmed']],
  ]) {
    const markup = renderToStaticMarkup(React.createElement(CompanyBookingRequest, { item: { ...item, status }, onUpdate: () => {} }))
    assert.ok(markup.includes(`company-requests__status--${status}`))
    for (const button of buttons) assert.ok(markup.includes(`Mark ${button}`))
    assert.ok(!markup.includes(`Mark ${status}`))
  }
})
