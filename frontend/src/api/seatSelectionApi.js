const API_URL = import.meta.env?.VITE_API_URL || ''
const pending = new Map()
const releasing = new Map()

async function request(path, options = {}) {
  const response = await fetch(`${API_URL}/api/seat-selection-sessions${path}`, {
    cache: 'no-store',
    credentials: 'same-origin',
    ...options,
  })
  const data = await response.json()
  if (!response.ok) {
    const error = new Error(data.error || 'Could not manage seat selection.')
    error.status = response.status
    error.code = data.code
    throw error
  }
  return data
}

function headers(selection) {
  return { 'Content-Type': 'application/json', 'x-seat-selection-token': selection.token }
}

async function cancelIfOpen(selection) {
  try {
    await cancelSelection(selection)
  } catch (error) {
    if (error.code !== 'SELECTION_EXPIRED' && error.code !== 'SELECTION_UNAVAILABLE') throw error
  }
}

export function selectionHeaders(selection) {
  return selection ? { 'x-seat-selection-id': selection.id, 'x-seat-selection-token': selection.token } : {}
}

export function forgetSelection(movieId) {
  sessionStorage.removeItem(`seat-selection:${movieId}`)
  sessionStorage.removeItem(`seat-selection-reset:${movieId}`)
}

export function loadSelection(movieId) {
  if (pending.has(movieId)) return pending.get(movieId)
  const load = (async () => {
    if (releasing.has(movieId)) await releasing.get(movieId)
    const key = `seat-selection:${movieId}`
    if (sessionStorage.getItem(`seat-selection-reset:${movieId}`)) {
      const stale = sessionStorage.getItem(key)
      if (stale) await cancelIfOpen(JSON.parse(stale))
      forgetSelection(movieId)
    }
    const stored = sessionStorage.getItem(key)
    if (stored) {
      const selection = JSON.parse(stored)
      const state = await request(`/${encodeURIComponent(selection.id)}`, { headers: headers(selection) })
      if (String(state.movieId) !== String(movieId)) throw new Error('The saved selection belongs to another movie.')
      return { ...selection, ...state }
    }
    const selection = await request('', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ movieId: Number(movieId) }),
    })
    sessionStorage.setItem(key, JSON.stringify({ id: selection.id, token: selection.token }))
    return { ...selection, screeningId: null, seatIds: [] }
  })()
  const tracked = load.then((result) => {
    pending.delete(movieId)
    return result
  }, (error) => {
    pending.delete(movieId)
    throw error
  })
  pending.set(movieId, tracked)
  return tracked
}

export function updateSelection(selection, screeningId, seatIds) {
  return request(`/${encodeURIComponent(selection.id)}/seats`, {
    method: 'PUT',
    headers: headers(selection),
    body: JSON.stringify({ screeningId: Number(screeningId), seatIds }),
  })
}

export function cancelSelection(selection) {
  return request(`/${encodeURIComponent(selection.id)}`, {
    method: 'DELETE', headers: headers(selection), keepalive: true,
  })
}

export function releaseSelection(movieId) {
  if (releasing.has(movieId)) return releasing.get(movieId)
  const key = `seat-selection:${movieId}`
  sessionStorage.setItem(`seat-selection-reset:${movieId}`, '1')
  const release = (async () => {
    const loading = pending.get(movieId)
    if (loading) {
      try {
        await loading
      } catch (error) {
        if (!sessionStorage.getItem(key)) throw error
      }
    }
    const stored = sessionStorage.getItem(key)
    if (stored) {
      await cancelIfOpen(JSON.parse(stored))
    }
    forgetSelection(movieId)
  })()
  const tracked = release.finally(() => releasing.delete(movieId))
  releasing.set(movieId, tracked)
  return tracked
}
