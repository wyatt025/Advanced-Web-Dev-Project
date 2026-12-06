import ReservationTicketTypes from './ReservationTicketTypes.jsx'
import { formatScreeningDate } from '../utils/screeningDates.js'
import { formatSeat } from '../utils/screeningAvailability.js'
import { summarizeReservationSeats } from '../utils/reservationDisplay.js'

const statusLabels = {
  unpaid: 'Reservation pending payment', pending_payment: 'Payment in progress',
  paid: 'Paid reservation', expired: 'Expired reservation', cancelled: 'Cancelled',
}

function ReservationStatus({ reservation }) {
  return <span className={`admin-reservation-status admin-reservation-status--${reservation.status}${reservation.status === 'unpaid' ? ' admin-reservation-status--reservation-pending' : ''}`}>
    {statusLabels[reservation.status] || reservation.status}
  </span>
}

function ReservationActions({ reservation, checkoutEnabled, paymentAction, cancelling, onPay, onCancelPayment, onCancel }) {
  const busy = Boolean(paymentAction || cancelling)
  return <div className="admin-movies__actions">
    {reservation.status === 'unpaid' && checkoutEnabled && <button type="button" className="admin-action admin-action--green"
      disabled={busy} onClick={() => onPay(reservation.id)}>
      {paymentAction === reservation.id ? 'Starting checkout...' : 'Pay online'}
    </button>}
    {reservation.status === 'pending_payment' && <button type="button" className="admin-action admin-action--gold"
      disabled={busy} onClick={() => onCancelPayment(reservation.id)}>
      {paymentAction === reservation.id ? 'Checking payment...' : 'Cancel payment attempt'}
    </button>}
    {reservation.status === 'unpaid' && <button type="button" className="admin-action admin-action--red"
      disabled={busy} onClick={() => onCancel(reservation.id)}>
      {cancelling === reservation.id ? 'Cancelling...' : 'Cancel reservation'}
    </button>}
  </div>
}

export function UserReservationList({ reservations, onView, ...actions }) {
  return <ul className="admin-movies__list user-reservation-list">{reservations.map((reservation) =>
    <li className="admin-movies__row user-reservation-row" key={reservation.id}>
      <span>{reservation.cinemaName} - {reservation.auditoriumName}</span>
      <div className="admin-movies__details"><strong>{reservation.movieTitle}</strong><span>{formatScreeningDate(reservation.screeningDate)}</span></div>
      <span>Seats: {summarizeReservationSeats(reservation.seats, reservation)}</span>
      <ReservationStatus reservation={reservation} />
      <div className="user-reservation-row__actions">
        <button type="button" className="admin-action admin-action--gold" onClick={() => onView(reservation.id)}>View details</button>
        <ReservationActions reservation={reservation} {...actions} />
      </div>
    </li>
  )}</ul>
}

export function UserReservationDetails({ reservation, onBack, onSaveTicketTypes, ...actions }) {
  return <div className="user-reservation-details">
    <div className="admin-detail-toolbar">
      <button type="button" className="admin-action admin-action--gold" onClick={onBack}>Back to reservations</button>
      <div className="admin-detail-toolbar__actions">
        <button type="button" className="admin-action admin-action--gold">Edit</button>
        <ReservationActions reservation={reservation} {...actions} />
      </div>
    </div>
    <h3>Reservation details</h3>
    <p><strong>Movie:</strong> {reservation.movieTitle}</p>
    <p><strong>Screening:</strong> {formatScreeningDate(reservation.screeningDate)} — {reservation.auditoriumName}, {reservation.cinemaName}</p>
    <p><strong>Seats:</strong> {reservation.seats.map((seat) => formatSeat(seat, reservation)).join(', ') || 'None'}</p>
    <p><strong>Status:</strong> <ReservationStatus reservation={reservation} /></p>
    <p><strong>Payment deadline:</strong> {formatScreeningDate(reservation.deadline)}</p>
    {reservation.status === 'pending_payment' && <p>Your seats remain held while payment is confirmed. Contact the cinema if the outcome cannot be confirmed.</p>}
    {reservation.status === 'unpaid' && <ReservationTicketTypes key={reservation.id} reservation={reservation}
      disabled={Boolean(actions.paymentAction || actions.cancelling)} onSave={onSaveTicketTypes} buttonClassName="admin-action admin-action--gold" />}
  </div>
}
