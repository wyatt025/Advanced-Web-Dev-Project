import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { childSeatsForCount } from '../src/utils/childTicketSelection.js'

test('child count maps to the lowest selected seats without changing their order', () => {
  const seats = [20, 3, 5]
  assert.deepEqual(childSeatsForCount(seats, 2), [3, 5])
  assert.deepEqual(childSeatsForCount(seats, 0), [])
  assert.deepEqual(childSeatsForCount([20, 5], 2), [5, 20])
  assert.deepEqual(seats, [20, 3, 5])
})

test('ticket summary, child count, and gap notice render the requested controls', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const { default: BuyTickets } = await server.ssrLoadModule('/src/pages/BuyTickets.jsx')
  const { ChildTicketSelection, SeatGapNotice } = await server.ssrLoadModule('/src/pages/TicketPage.jsx')
  const summary = renderToStaticMarkup(React.createElement(BuyTickets, {
    screening: { date: '2026-12-13T16:00:00Z', auditorium: 'Theater 1', seatCapacity: 30, accessibleSeatCount: 0 },
    cinema: 'Oulu', seats: [3, 5], seatCount: 2, childCount: 1, ticketPrice: '10',
    loyaltyPaidTickets: null, email: '', needsEmail: true, onCheckout: () => {}, onReserve: () => {},
  }))
  for (const text of ['Cinema:', 'Oulu', 'Theater 1', '13/12/2026', '18:00', '3, 5', 'Child tickets:', '15.00',
    'placeholder="Email for your tickets"', 'Continue to payment', 'Reserve without paying',
    'The final price is confirmed at checkout.', 'Reservations must be paid before two hours prior']) {
    assert.ok(summary.includes(text), text)
  }
  assert.ok(summary.indexOf('ticket-summary__selection') < summary.indexOf('ticket-summary__purchase'))
  assert.ok(summary.includes('ticket-summary__total">Total: <span>'))
  const empty = renderToStaticMarkup(React.createElement(BuyTickets, {
    seatCount: 0, childCount: 0, loyaltyPaidTickets: null, email: '', needsEmail: true,
  }))
  const zero = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'EUR' }).format(0)
  assert.ok(empty.includes(`ticket-summary__total">Total: <span>${zero}</span>`))
  const invalid = renderToStaticMarkup(React.createElement(BuyTickets, {
    seatCount: 1, childCount: 0, ticketPrice: '', loyaltyPaidTickets: null, email: '', needsEmail: true,
  }))
  assert.ok(invalid.includes('ticket-summary__total">Total: <span>Unavailable</span>'))
  assert.ok(!summary.includes('seats selected'))
  assert.ok(!summary.includes('Seats are held for a limited time after you continue to checkout.'))
  assert.ok(summary.indexOf('Continue to payment') < summary.indexOf('The final price is confirmed'))
  assert.ok(summary.indexOf('Reserve without paying') < summary.indexOf('Reservations must be paid'))
  const children = renderToStaticMarkup(React.createElement(ChildTicketSelection, {
    seatCount: 2, childCount: 1, onChange: () => {},
  }))
  assert.ok(children.includes('Number of child tickets'))
  assert.ok(children.includes('<option value="1" selected="">1</option>'))
  assert.ok(children.includes('The cinema may check age.'))
  assert.ok(!children.includes('Child tickets are assigned automatically in seat-number order.'))
  assert.ok(!children.includes('checkbox'))
  const notice = renderToStaticMarkup(React.createElement(SeatGapNotice, { onDismiss: () => {} }))
  assert.ok(notice.includes('role="status"'))
  assert.ok(notice.includes('>Dismiss</button>'))
  assert.ok(!notice.includes('<dialog'))
})
