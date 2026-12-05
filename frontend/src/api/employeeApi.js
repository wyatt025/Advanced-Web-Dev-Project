async function employeeRequest(path = '', options = {}) {
  const response = await fetch(`/api/employee${path}`, {
    cache: 'no-store',
    credentials: 'same-origin',
    ...options,
  })
  if (!response.ok) {
    if (response.status === 401) throw new Error('Your session has expired. Please log in again.')
    if (response.status === 403) throw new Error('Employee access is required.')
    if ((response.headers.get('content-type') || '').includes('application/json')) {
      const body = await response.json()
      if (typeof body.error === 'string') throw new Error(body.error)
    }
    throw new Error(`Could not complete the employee request (HTTP ${response.status}).`)
  }
  return response.json()
}

export const getEmployeeReservations = () => employeeRequest('/reservations')
export const getEmployeeTickets = () => employeeRequest('/tickets')
export const getEmployeeUsers = () => employeeRequest('/users')
export const searchEmployeeTickets = (query) => employeeRequest(`/tickets?q=${encodeURIComponent(query)}`)
export const searchEmployeeUsers = (query) => employeeRequest(`/users?q=${encodeURIComponent(query)}`)
export const getEmployeeUser = (id) => employeeRequest(`/users/${encodeURIComponent(id)}`)
export const getEmployeeScreenings = () => employeeRequest('/screenings')
export const getEmployeeScreening = (id) => employeeRequest(`/screenings/${encodeURIComponent(id)}`)
export const updateEmployeeScreeningSeats = (screeningId, changes) => employeeRequest(
  `/screenings/${encodeURIComponent(screeningId)}/seats`,
  { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ changes }) },
)
export const createEmployeeReservation = (reservation) => employeeRequest('/reservations', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(reservation),
})
export const markEmployeeReservationPaid = (booking, expectedAmountCents) => employeeRequest(
  `/reservations/${booking.kind}/${encodeURIComponent(booking.id)}/paid`,
  { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedAmountCents }) },
)
export const updateEmployeeTicketTypes = (id, childSeatIds) => employeeRequest(
  `/reservations/booking/${encodeURIComponent(id)}/ticket-types`,
  { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ childSeatIds }) },
)
export const cancelEmployeeReservation = (booking) => employeeRequest(
  `/reservations/${booking.kind}/${encodeURIComponent(booking.id)}`,
  { method: 'DELETE' },
)
export const changeEmployeePassword = (password, confirmPassword) => employeeRequest('/password', {
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password, confirmPassword }),
})

export const employeeReservationFormApi = {
  searchUsers: searchEmployeeUsers,
  createReservation: createEmployeeReservation,
  getScreenings: getEmployeeScreenings,
  getScreening: getEmployeeScreening,
}
