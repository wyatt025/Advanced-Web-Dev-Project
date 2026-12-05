export const MAX_CUSTOMER_SEATS = 6

export function confirmWheelchairSelection(alreadySelected, confirm) {
  return alreadySelected || confirm('Please confirm that you or someone in your booking needs a wheelchair space.')
}

export function leavesSeatGap(seats, seatsPerRow = 10) {
  const positions = seats
    .map((seat) => {
      const seatIndex = seat > 13 ? seat - 1 : seat
      return {
        row: Math.floor((seatIndex - 1) / seatsPerRow),
        column: (seatIndex - 1) % seatsPerRow,
      }
    })
    .sort((first, second) => first.row - second.row || first.column - second.column)

  return positions.some(
    (position, index) =>
      index > 0 &&
      (position.row !== positions[index - 1].row ||
        position.column > positions[index - 1].column + 1),
  )
}

export function toggleCustomerSeat(selectedSeats, seat) {
  if (selectedSeats.includes(seat)) return selectedSeats.filter((selectedSeat) => selectedSeat !== seat)
  if (selectedSeats.length >= MAX_CUSTOMER_SEATS) return null
  return [...selectedSeats, seat].sort((first, second) => first - second)
}

export function regularSeats(screening) {
  const count = screening.seatCapacity - screening.accessibleSeatCount
  return Array.from({ length: Math.max(0, count) }, (_, index) =>
    index >= 12 ? index + 2 : index + 1
  )
}

export function accessibleSeats(screening) {
  const regularCount = screening.seatCapacity - screening.accessibleSeatCount
  return Array.from({ length: Math.max(0, screening.accessibleSeatCount) }, (_, index) => {
    const position = regularCount + index
    return position >= 12 ? position + 2 : position + 1
  })
}

export function hasAvailableSeat(screening) {
  const takenSeats = new Set(screening.takenSeats)
  return [...regularSeats(screening), ...accessibleSeats(screening)].some((seat) => !takenSeats.has(seat))
}

export function formatSeat(seat, screening) {
  if (!screening || !Number.isSafeInteger(screening.seatCapacity) ||
      !Number.isSafeInteger(screening.accessibleSeatCount)) return String(seat)
  return accessibleSeats(screening).includes(seat) ? `Wheelchair ${seat}` : String(seat)
}

export function hasAvailableRegularSeat(screening) {
  const takenSeats = new Set(screening.takenSeats)
  return regularSeats(screening).some((seat) => !takenSeats.has(seat))
}

export function reservedRegularSeatCount(screening) {
  const takenSeats = new Set(screening.takenSeats)
  return regularSeats(screening).filter((seat) => takenSeats.has(seat)).length
}
