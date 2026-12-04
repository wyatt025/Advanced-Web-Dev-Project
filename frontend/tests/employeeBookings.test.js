import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'
import { bookingsForEmployeeView } from '../src/employee/employeeBookings.js'
import { employeeReservationFormApi } from '../src/api/employeeApi.js'

test('employee reservations and ticket bookings have the same separation as admin', () => {
  const bookings = [
    { id: 'guest-booking', advanceReservation: 0, status: 'unpaid' },
    { id: 'pending-reservation', advanceReservation: 1, status: 'unpaid' },
    { id: 'paid-reservation', advanceReservation: 1, status: 'paid' },
    { id: 'paid-ticket', advanceReservation: 0, status: 'paid' },
    { id: 'expired-reservation', advanceReservation: 1, status: 'expired' },
  ]
  assert.deepEqual(bookingsForEmployeeView(bookings, 'reservations').map((item) => item.id),
    ['pending-reservation', 'paid-reservation', 'expired-reservation'])
  assert.deepEqual(bookingsForEmployeeView(bookings, 'tickets'), bookings)
})

test('employee form sends the selected booking mode to the employee API', async (t) => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options })
    return new Response(JSON.stringify({ id: 'booking' }), {
      status: 201, headers: { 'Content-Type': 'application/json' },
    })
  }
  t.after(() => { globalThis.fetch = originalFetch })
  await employeeReservationFormApi.createReservation({ userId: 8, advanceReservation: true, seats: [1] })
  await employeeReservationFormApi.createReservation({ userId: null, advanceReservation: false, seats: [2] })
  assert.deepEqual(requests.map(({ url, options }) => [url, options.method, JSON.parse(options.body)]), [
    ['/api/employee/reservations', 'POST', { userId: 8, advanceReservation: true, seats: [1] }],
    ['/api/employee/reservations', 'POST', { userId: null, advanceReservation: false, seats: [2] }],
  ])
})

test('employee sidebar provides desk navigation and logout', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const Sidebar = (await server.ssrLoadModule('/src/components/Sidebar.jsx')).default
  const html = renderToStaticMarkup(React.createElement(MemoryRouter, { initialEntries: ['/'] },
    React.createElement(Sidebar, { session: { role: 'employee' }, onSessionChange: () => {} })))
  assert.ok(html.includes('href="/employee"'))
  assert.ok(html.includes('Employee Desk'))
  assert.ok(html.includes('Log out'))
})
