import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadSelection, updateSelection, cancelSelection, forgetSelection, releaseSelection, selectionHeaders } from '../src/api/seatSelectionApi.js'

function installStorage(t, values = new Map()) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else delete globalThis.sessionStorage
  })
  return values
}

test('selection credentials can be restored during login without restarting the deadline', async (t) => {
  const values = installStorage(t)
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method === 'POST') return Response.json({
      id: 'selection-id', token: 'secret', expiresAt: '2026-12-05T12:15:00Z', serverNow: '2026-12-05T12:00:00Z',
    })
    if (!options.method) return Response.json({
      movieId: 3, screeningId: 8, seatIds: [1], expiresAt: '2026-12-05T12:15:00Z', serverNow: '2026-12-05T12:10:00Z',
    })
    return Response.json({ screeningId: 8, seatIds: [1] })
  })
  const first = loadSelection('3')
  assert.equal(loadSelection('3'), first)
  const selection = await first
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

test('release cancels saved holds and a later selection starts fresh', async (t) => {
  installStorage(t)
  let created = 0
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method === 'POST') return Response.json({ id: `selection-${++created}`, token: 'secret' })
    if (options.method === 'DELETE') return Response.json({ cancelled: true })
    throw new Error('An old selection should not be restored.')
  })
  const first = await loadSelection('7')
  await releaseSelection('7')
  const fresh = await loadSelection('7')
  assert.notEqual(first.id, fresh.id)
  assert.deepEqual(fetchMock.mock.calls.map((call) => call.arguments[1].method), ['POST', 'DELETE', 'POST'])
  assert.equal(fetchMock.mock.calls[1].arguments[1].keepalive, true)
  forgetSelection('7')
})

test('a failed release is retried before creating a new selection', async (t) => {
  const values = installStorage(t, new Map([['seat-selection:9', JSON.stringify({ id: 'old', token: 'secret' })]]))
  let attempts = 0
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method === 'DELETE') {
      attempts += 1
      return attempts === 1 ? Response.json({ error: 'Unavailable' }, { status: 500 }) :
        Response.json({ error: 'Already cancelled', code: 'SELECTION_UNAVAILABLE' }, { status: 409 })
    }
    return Response.json({ id: 'new', token: 'new-secret' })
  })
  await assert.rejects(releaseSelection('9'), { message: 'Unavailable' })
  assert.equal(values.get('seat-selection-reset:9'), '1')
  assert.equal((await loadSelection('9')).id, 'new')
  assert.deepEqual(fetchMock.mock.calls.map((call) => call.arguments[1].method), ['DELETE', 'DELETE', 'POST'])
  forgetSelection('9')
})

test('release waits for an in-flight session creation', async (t) => {
  const values = installStorage(t)
  let finish
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method === 'POST') return new Promise((resolve) => { finish = resolve })
    return Response.json({ cancelled: true })
  })
  const loading = loadSelection('10')
  const release = releaseSelection('10')
  finish(Response.json({ id: 'created', token: 'secret' }))
  await Promise.all([loading, release])
  assert.deepEqual(fetchMock.mock.calls.map((call) => call.arguments[1].method), ['POST', 'DELETE'])
  assert.equal(values.size, 0)
})

test('release still cancels saved credentials if an in-flight lookup fails', async (t) => {
  const values = installStorage(t, new Map([['seat-selection:11', JSON.stringify({ id: 'old', token: 'secret' })]]))
  let finish
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (!options.method) return new Promise((resolve) => { finish = resolve })
    return Response.json({ cancelled: true })
  })
  const loading = loadSelection('11')
  const release = releaseSelection('11')
  finish(Response.json({ error: 'Lookup failed' }, { status: 500 }))
  await assert.rejects(loading, { message: 'Lookup failed' })
  await release
  assert.deepEqual(fetchMock.mock.calls.map((call) => call.arguments[1].method), [undefined, 'DELETE'])
  assert.equal(values.size, 0)
})
