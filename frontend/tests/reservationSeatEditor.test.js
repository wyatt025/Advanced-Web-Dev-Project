import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { toggleCustomerSeat } from '../src/utils/screeningAvailability.js'

test('seat map distinguishes retained, removed, new, and occupied seats including wheelchair spaces', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const { ReservationSeatMap } = await server.ssrLoadModule('/src/components/ReservationSeatEditor.jsx')
  const snapshot = { seats: [1, 2, 15], takenSeats: [1, 2, 4, 15, 16], seatCapacity: 15, accessibleSeatCount: 3 }
  const html = renderToStaticMarkup(React.createElement(ReservationSeatMap, {
    snapshot, seats: [1, 3], saving: false, onToggle: () => {},
  }))
  assert.ok(html.includes('ticket-seat is-selected" aria-label="Row 1, seat 1, selected"'))
  assert.ok(html.includes('ticket-seat is-selected" aria-label="Row 1, seat 3, selected"'))
  assert.ok(html.includes('ticket-seat is-deselected" aria-label="Row 1, seat 2, deselected, still held"'))
  assert.ok(html.includes('ticket-seat is-reserved" aria-label="Row 1, seat 4, reserved"'))
  assert.ok(html.includes('ticket-wheelchair-slot is-deselected" aria-label="Wheelchair space 15, deselected, still held"'))
  assert.ok(html.includes('ticket-wheelchair-slot is-reserved" aria-label="Wheelchair space 16, reserved"'))
  assert.ok(html.includes('Deselected, still held'))
})

test('six selected seats require deselection before adding another', () => {
  const full = [1, 2, 3, 4, 5, 6]
  assert.equal(toggleCustomerSeat(full, 7), null)
  assert.deepEqual(toggleCustomerSeat(toggleCustomerSeat(full, 2), 7), [1, 3, 4, 5, 6, 7])
})
