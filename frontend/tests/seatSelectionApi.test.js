import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadSelection, updateSelection, cancelSelection, forgetSelection, selectionHeaders } from '../src/api/seatSelectionApi.js'

test('selection credentials survive reloads without restarting the server deadline', async (t) => {
  const values = new Map()
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  } })
  t.after(() => {
    if (previousStorage) Object.defineProperty(globalThis, 'sessionStorage', previousStorage)
    else delete globalThis.sessionStorage
  })
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method === 'POST') return new Response(JSON.stringify({
      id: 'selection-id', token: 'secret', expiresAt: '2026-12-05T12:15:00Z', serverNow: '2026-12-05T12:00:00Z',
    }))
    if (!options.method) return new Response(JSON.stringify({
      movieId: 3, screeningId: 8, seatIds: [1], expiresAt: '2026-12-05T12:15:00Z', serverNow: '2026-12-05T12:10:00Z',
    }))
    return new Response(JSON.stringify({ screeningId: 8, seatIds: [1] }))
  })
  const first = loadSelection('3')
  assert.equal(loadSelection('3'), first)
  const selection = await first
  assert.equal(fetchMock.mock.calls[0].arguments[1].method, 'POST')
  const recovered = await loadSelection('3')
  assert.equal(recovered.expiresAt, selection.expiresAt)
  assert.equal(recovered.serverNow, '2026-12-05T12:10:00Z')
  assert.deepEqual(recovered.seatIds, [1])
  assert.equal(fetchMock.mock.calls[1].arguments[1].headers['x-seat-selection-token'], 'secret')
  await updateSelection(recovered, 8, [1])
  assert.deepEqual(JSON.parse(fetchMock.mock.calls[2].arguments[1].body), { screeningId: 8, seatIds: [1] })
  await cancelSelection(recovered)
  assert.equal(fetchMock.mock.calls[3].arguments[1].method, 'DELETE')
  assert.deepEqual(selectionHeaders(recovered), { 'x-seat-selection-id': 'selection-id', 'x-seat-selection-token': 'secret' })
  forgetSelection('3')
  assert.equal(values.size, 0)
})
