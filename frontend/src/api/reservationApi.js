async function reservationRequest(path = '', options = {}) {
  const response = await fetch(`/api/user/reservations${path}`, {
    cache: 'no-store',
    credentials: 'same-origin',
    ...options,
  })
  const data = await response.json()
  if (!response.ok) {
    const error = new Error(data.error || 'Could not manage your reservation.')
    error.status = response.status
    error.code = data.code
    throw error
  }
  return data
}

export const getReservations = (signal) => reservationRequest('', { signal })
export const createReservation = (screeningId, seatIds) => reservationRequest('', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ screeningId, seatIds }),
})
export const cancelReservation = (id) => reservationRequest(`/${encodeURIComponent(id)}`, { method: 'DELETE' })
