import { selectionHeaders } from './seatSelectionApi.js'

async function userRequest(path = '', options = {}) {
  const response = await fetch(`/api/user${path}`, {
    cache: 'no-store',
    credentials: 'same-origin',
    ...options,
  })
  const data = await response.json()
  if (!response.ok) {
    const error = new Error(data.error || 'Could not manage your reservation.')
    error.status = response.status
    error.code = data.code
    error.seatIds = data.seatIds
    throw error
  }
  return data
}

export const getReservations = (signal) => userRequest('/reservations', { signal })
export const createReservation = (screeningId, seatIds, selection = null, childSeatIds = []) => userRequest('/reservations', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...selectionHeaders(selection) },
  body: JSON.stringify({ screeningId, seatIds, childSeatIds }),
})
export const cancelReservation = (id) => userRequest(`/reservations/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const updateReservationTicketTypes = (id, childSeatIds) => userRequest(`/reservations/${encodeURIComponent(id)}/ticket-types`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ childSeatIds }),
})
export const getReservationSeatEdit = (id, signal) => userRequest(`/reservations/${encodeURIComponent(id)}/seats`, { signal })
export const updateReservationSeats = (id, data) => userRequest(`/reservations/${encodeURIComponent(id)}/seats`, {
  method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
})
export const getReservationCheckoutAvailability = (signal) => userRequest('/reservation-checkout-availability', { signal })
export const startReservationCheckout = (id) => userRequest(`/reservations/${encodeURIComponent(id)}/checkout`, { method: 'POST' })
export const cancelReservationCheckout = (id) => userRequest(`/reservations/${encodeURIComponent(id)}/checkout/cancel`, { method: 'POST' })
