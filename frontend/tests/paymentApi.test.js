import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startCheckout } from '../src/api/paymentApi.js'

test('checkout sends selection credentials only when supplied', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ url: 'https://checkout.example' })))
  const payload = { screeningId: 8, seatIds: [1], email: 'guest@example.test' }
  await startCheckout(payload)
  assert.equal(fetchMock.mock.calls[0].arguments[1].headers['x-seat-selection-id'], undefined)
  await startCheckout(payload, { id: 'selection-id', token: 'secret' })
  const options = fetchMock.mock.calls[1].arguments[1]
  assert.equal(options.headers['x-seat-selection-id'], 'selection-id')
  assert.equal(options.headers['x-seat-selection-token'], 'secret')
  assert.deepEqual(JSON.parse(options.body), payload)
})
