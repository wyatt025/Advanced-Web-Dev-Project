import { formatSeat } from './screeningAvailability.js'

export function summarizeReservationSeats(seats, screening = null) {
  if (!seats.length) return 'None'
  return `${seats.slice(0, 3).map((seat) => formatSeat(seat, screening)).join(', ')}${seats.length > 3 ? ' ...' : ''}`
}
