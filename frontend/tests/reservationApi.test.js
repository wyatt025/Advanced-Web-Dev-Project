import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  getReservations, createReservation, cancelReservation, getReservationCheckoutAvailability,
  startReservationCheckout, cancelReservationCheckout,
} from '../src/api/reservationApi.js'

test('reservation requests use the account routes and surface server errors', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(
    JSON.stringify({ error: 'The seat is no longer available.' }),
    { status: 409, headers: { 'Content-Type': 'application/json' } },
  ))
  await assert.rejects(createReservation(8, [1, 2]), {
    message: 'The seat is no longer available.', status: 409,
  })

  assert.equal(fetchMock.mock.calls[0].arguments[0], '/api/user/reservations')
  assert.deepEqual(JSON.parse(fetchMock.mock.calls[0].arguments[1].body), { screeningId: 8, seatIds: [1, 2], childSeatIds: [] })
  await assert.rejects(cancelReservation('booking-id'), { status: 409 })
  assert.equal(fetchMock.mock.calls[1].arguments[0], '/api/user/reservations/booking-id')
  assert.equal(fetchMock.mock.calls[1].arguments[1].method, 'DELETE')
  await assert.rejects(getReservations(), { status: 409 })
})

test('reservation checkout uses authenticated account endpoints and surfaces uncertain outcomes', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_, options) => {
    if (!options.method) return new Response(JSON.stringify({ enabled: true }))
    return new Response(JSON.stringify({
      error: 'Payment could not be confirmed.', code: 'PAYMENT_RECONCILIATION_REQUIRED',
    }), { status: 503 })
  })

  assert.deepEqual(await getReservationCheckoutAvailability(), { enabled: true })
  assert.equal(fetchMock.mock.calls[0].arguments[0], '/api/user/reservation-checkout-availability')
  await assert.rejects(startReservationCheckout('booking/id'), {
    status: 503, code: 'PAYMENT_RECONCILIATION_REQUIRED',
  })
  assert.equal(fetchMock.mock.calls[1].arguments[0], '/api/user/reservations/booking%2Fid/checkout')
  assert.equal(fetchMock.mock.calls[1].arguments[1].method, 'POST')
  await assert.rejects(cancelReservationCheckout('booking/id'), { status: 503 })
  assert.equal(fetchMock.mock.calls[2].arguments[0], '/api/user/reservations/booking%2Fid/checkout/cancel')
  assert.equal(fetchMock.mock.calls[2].arguments[1].credentials, 'same-origin')
})

test('reservation handoff includes selection credentials in headers, not the body', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 201 }))
  await createReservation(8, [1, 2], { id: 'selection-id', token: 'secret' })
  const options = fetchMock.mock.calls[0].arguments[1]
  assert.equal(options.headers['x-seat-selection-id'], 'selection-id')
  assert.equal(options.headers['x-seat-selection-token'], 'secret')
  assert.deepEqual(JSON.parse(options.body), { screeningId: 8, seatIds: [1, 2], childSeatIds: [] })
})
