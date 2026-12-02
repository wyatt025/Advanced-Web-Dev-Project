import { screeningDateParts } from '../../utils/screeningDates.js'
import { regularSeats, reservedRegularSeatCount } from '../../utils/screeningAvailability.js'

export default function ScreeningDetails({ screening, onBack, onEdit, onMovie, onReservations }) {
  const seats = regularSeats(screening)
  const taken = new Set(screening.takenSeats)
  const rowCount = Math.ceil(seats.length / 10)
  const rows = Array.from({ length: rowCount }, (_, index) => rowCount - index)
  const { date, time } = screeningDateParts(screening.date)
  return <section className="admin-panel">
    <div className="admin-detail-toolbar">
      <button className="admin-action admin-action--gold" onClick={onBack}>Back to screenings</button>
      <div className="admin-detail-toolbar__actions">
        <button className="admin-action admin-action--gold" onClick={onMovie}>Movie details</button>
        <button className="admin-action admin-action--gold" onClick={onEdit}>Edit screening</button>
        <button className="admin-action admin-action--gold" onClick={onReservations}>View ticket purchases</button>
      </div>
    </div>
    <div className={`movie-detail${screening.posterUrl ? '' : ' movie-detail--without-poster'}`}>
      {screening.posterUrl && <div className="movie-detail__poster"><img src={screening.posterUrl} alt={`${screening.title} poster`} /></div>}
      <div className="movie-detail__content">
        <h1>Screening: {screening.title}</h1>
        <div className="admin-screening-details">
          <p><strong>Theater:</strong> {screening.auditorium}, {screening.cinema}</p>
          <p><strong>Date:</strong> {date}</p>
          <p><strong>Time:</strong> {time}</p>
        </div>
        <div className="admin-screening-counts">
          <p><strong>Seats Reserved:</strong> {reservedRegularSeatCount(screening)} / {seats.length}</p>
          <p><strong>Handicap Spots:</strong> <span className="admin-screening-count-unavailable" tabIndex={0} aria-label="Accessible reservation count unavailable"><span className="admin-screening-count-tooltip" aria-hidden="true">Accessible reservation count is unavailable</span></span> / {screening.accessibleSeatCount}</p>
        </div>
        <p className="admin-screening-count-note">Counts and seat markings include database reservations only. Payment bookings may not be included.</p>
        <section className="admin-screening-layout" aria-label="Screening seating layout">
          <div className="ticket-seat-map">
            {rows.map((position) => {
              const row = position >= 13 ? position + 1 : position
              return <div className={`ticket-seat-row${position % 2 ? ' is-reversed' : ''}`} key={row}>
                <span className="ticket-seat-row__label">{row}</span>
                {seats.slice((position - 1) * 10, position * 10).map((seat) => <span role="img" key={seat} className={`ticket-seat admin-screening-seat${taken.has(seat) ? ' is-reserved' : ''}`} aria-label={`Row ${row}, seat ${seat}${taken.has(seat) ? ', reserved' : ', available'}`}>{seat}</span>)}
                <span className="ticket-seat-row__label">{row}</span>
              </div>
            })}
          </div>
          <div className="ticket-wheelchair-row">
            <div className="ticket-wheelchair-slots" role="img" aria-label={`${screening.accessibleSeatCount} wheelchair spaces, booking not available`}>
              {Array.from({ length: screening.accessibleSeatCount }, (_, index) => <span className="ticket-wheelchair-slot" key={index}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="4" r="2" /><path d="m9 8-2 6h6l2 4h4m-9-10 5 2 2 5h3" /><path d="M13 16a6 6 0 1 1-5-7" /></svg>
              </span>)}
            </div>
          </div>
          <div className="ticket-legend"><span><i className="ticket-legend__seat" /> Available</span><span><i className="ticket-legend__seat is-reserved" /> Reserved</span></div>
        </section>
      </div>
    </div>
  </section>
}
