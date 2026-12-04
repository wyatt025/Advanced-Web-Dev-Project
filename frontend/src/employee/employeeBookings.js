export function bookingsForEmployeeView(bookings, view) {
  return view === 'reservations'
    ? bookings.filter((booking) => booking.advanceReservation)
    : bookings
}
