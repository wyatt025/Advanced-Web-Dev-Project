import { useEffect } from 'react'
import TicketReceiptQr from './TicketReceiptQr.jsx'
import { formatScreeningDate } from '../utils/screeningDates.js'
import { formatSeat } from '../utils/screeningAvailability.js'
import '../pages/PaymentPages.css'

export default function UserTicketDetails({ ticket, onBack, onPrint, onDownload }) {
  useEffect(() => {
    const closeOnEscape = (event) => { if (event.key === 'Escape') onBack() }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [onBack])

  return (
    <div className="user-ticket-modal" onClick={(event) => { if (event.target === event.currentTarget) onBack() }}>
    <article className="payment-receipt user-ticket-modal__receipt" role="dialog" aria-modal="true" aria-labelledby="user-ticket-receipt-title">
      <p className="payment-receipt__status __success">
        <span aria-hidden="true">✓</span>
        Ticket confirmed
      </p>
      <h1 id="user-ticket-receipt-title">Ticket receipt</h1>
      <p className="payment-receipt__intro">Keep this receipt for your visit.</p>

      <dl className="payment-receipt__details">
        <div><dt>Movie</dt><dd>{ticket.movieTitle}</dd></div>
        <div><dt>Screening</dt><dd>{formatScreeningDate(ticket.screeningDate)}</dd></div>
        <div><dt>Cinema</dt><dd>{ticket.cinemaName}</dd></div>
        <div><dt>Auditorium</dt><dd>{ticket.auditoriumName || 'Details unavailable'}</dd></div>
        <div>
          <dt>Seats</dt>
          <dd className="payment-receipt__seats">
            {ticket.seatIds.map((seat) => <span key={seat}>{formatSeat(seat, ticket)}</span>)}
          </dd>
        </div>
        <div><dt>Booking reference</dt><dd><code>{ticket.id}</code></dd></div>
        <div><dt>Paid</dt><dd>{formatScreeningDate(ticket.paidAt)}</dd></div>
        <div className="payment-receipt__total">
          <dt>Total paid</dt>
          <dd>€{(ticket.totalAmountCents / 100).toFixed(2)}</dd>
        </div>
      </dl>

      <TicketReceiptQr bookingId={ticket.id} movieRating={ticket.movieRating} />

      <div className="user-ticket-actions">
        <button type="button" className="admin-action" onClick={onBack}>Close</button>
        <button type="button" className="admin-action" onClick={onPrint}>Print ticket</button>
        <button type="button" className="admin-action admin-action--gold" onClick={() => onDownload(ticket)}>Download receipt</button>
      </div>
    </article>
    </div>
  )
}
