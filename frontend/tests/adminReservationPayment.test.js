import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paymentTotal } from '../src/admin/reservationPayment.js'
import { markAdminReservationPaid } from '../src/api/adminApi.js'

test('reservation payment totals and requests use the current price and seat count', async (t) => {
  assert.equal(paymentTotal({ ticketPrice: '12.50', seats: [1, 2] }), 2500)
  assert.equal(paymentTotal({ ticketPrice: '12.50', seats: [1] }), 1250)
  for (const ticketPrice of [null, '', 'invalid', '0']) {
    assert.equal(paymentTotal({ ticketPrice, seats: [1] }), null)
  }
  assert.equal(paymentTotal({ ticketPrice: '12.50', seats: [] }), null)
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(
    JSON.stringify({ totalAmountCents: 2500 }), { status: 200, headers: { 'Content-Type': 'application/json' } }
  ))
  assert.deepEqual(await markAdminReservationPaid({ kind: 'booking', id: 'abc' }, 2500), { totalAmountCents: 2500 })
  assert.equal(fetchMock.mock.calls[0].arguments[0], '/api/admin/reservations/booking/abc/paid')
  const options = fetchMock.mock.calls[0].arguments[1]
  assert.equal(options.method, 'PATCH')
  assert.deepEqual(JSON.parse(options.body), { expectedAmountCents: 2500 })
})
