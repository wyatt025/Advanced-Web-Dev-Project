import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('reservation list and details retain actions without child ticket selection', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const { UserReservationList, UserReservationDetails } = await server.ssrLoadModule('/src/components/UserReservations.jsx')
  const reservation = { id: 'booking', status: 'unpaid', movieTitle: 'Ice Age', cinemaName: 'Oulu',
    auditoriumName: 'Theater 1', screeningDate: '2099-01-15T10:30:00Z', deadline: '2099-01-15T08:30:00Z',
    seats: [1, 2], childSeatIds: [2] }
  const actions = { checkoutEnabled: true, onPay: () => {}, onCancel: () => {}, onCancelPayment: () => {} }
  const render = (component, props) => renderToStaticMarkup(React.createElement(component, props))
  const list = render(UserReservationList, { reservations: [reservation], onView: () => {}, ...actions })
  assert.ok(list.includes('View details'))
  assert.ok(list.includes('Pay online'))
  assert.ok(list.includes('Cancel reservation'))
  assert.ok(list.includes('admin-reservation-status--reservation-pending'))
  assert.ok(list.includes('>Unpaid</span>'))
  assert.ok(!list.includes('Reservation pending payment'))
  const movie = list.indexOf('Ice Age')
  const cinema = list.indexOf('Oulu - Theater 1')
  const screening = list.indexOf('15/01/2099, 12:30')
  const deadlineLabel = list.indexOf('Payment Deadline')
  const deadline = list.indexOf('15/01/2099, 10:30')
  assert.ok(movie < cinema && cinema < screening && screening < deadlineLabel && deadlineLabel < deadline)
  assert.ok(list.indexOf('>Unpaid</span>') < list.indexOf('Cancel reservation'))
  assert.ok(list.indexOf('Cancel reservation') < list.indexOf('View details'))
  assert.ok(list.indexOf('View details') < list.indexOf('Pay online'))
  const unavailable = render(UserReservationList, { reservations: [reservation], onView: () => {}, ...actions, checkoutEnabled: false })
  assert.ok(!unavailable.includes('Pay online'))
  assert.ok(!list.includes('Seats:'))
  assert.ok(!list.includes('Child tickets'))
  assert.ok(!list.includes('The current ticket price is shown at checkout'))
  const details = render(UserReservationDetails, { reservation, onBack: () => {}, ...actions })
  assert.ok(details.includes('Back to reservations'))
  assert.ok(details.includes('>Edit</button>'))
  assert.ok(!details.includes('Child tickets'))
  assert.ok(!details.includes('Save ticket types'))
  assert.ok(details.includes('admin-reservation-status--unpaid'))
  assert.ok(details.includes('Payment deadline'))
  assert.ok(details.includes('<strong>Seats:</strong> 1, 2'))
  assert.ok(!details.includes('Seat editing is not available'))
  const pending = render(UserReservationDetails, { reservation: { ...reservation, status: 'pending_payment' }, onBack: () => {}, ...actions })
  assert.ok(pending.includes('Cancel payment attempt'))
  assert.ok(pending.includes('Your seats remain held'))
  assert.ok(!pending.includes('Child tickets'))
  const pendingList = render(UserReservationList, { reservations: [{ ...reservation, status: 'pending_payment' }], onView: () => {}, ...actions })
  assert.ok(pendingList.includes('Cancel payment attempt'))
  assert.ok(!pendingList.includes('Pay online'))
  for (const status of ['paid', 'cancelled', 'expired']) {
    const markup = render(UserReservationList, { reservations: [{ ...reservation, status }], onView: () => {}, ...actions })
    assert.ok(markup.includes(`admin-reservation-status--${status}`))
    const statusDetails = render(UserReservationDetails, { reservation: { ...reservation, status }, onBack: () => {}, ...actions })
    assert.ok(statusDetails.includes(`admin-reservation-status--${status}`))
    assert.ok(!markup.includes('Cancel reservation'))
    assert.ok(!markup.includes('Pay online'))
  }
})
