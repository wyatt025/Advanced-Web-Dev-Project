import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getReservations, createReservation, cancelReservation } from '../src/api/reservationApi.js'

test('reservation requests use the account routes and surface server errors', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(
    JSON.stringify({ error: 'The seat is no longer available.' }),
    { status: 409, headers: { 'Content-Type': 'application/json' } },
  ))
  await assert.rejects(createReservation(8, [1, 2]), {
    message: 'The seat is no longer available.', status: 409,
  })
  assert.equal(fetchMock.mock.calls[0].arguments[0], '/api/user/reservations')
  assert.deepEqual(JSON.parse(fetchMock.mock.calls[0].arguments[1].body), { screeningId: 8, seatIds: [1, 2] })
  await assert.rejects(cancelReservation('booking-id'), { status: 409 })
  assert.equal(fetchMock.mock.calls[1].arguments[0], '/api/user/reservations/booking-id')
  assert.equal(fetchMock.mock.calls[1].arguments[1].method, 'DELETE')
  await assert.rejects(getReservations(), { status: 409 })
})
