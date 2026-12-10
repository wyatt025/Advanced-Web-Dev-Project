import { useEffect } from 'react'
import WheelchairSpaces from './WheelchairSpaces.jsx'
import { regularSeats } from '../utils/screeningAvailability.js'
import { formatScreeningDate } from '../utils/screeningDates.js'
import '../pages/TicketPage.css'
import './SeatAvailabilityDialog.css'

const SEATS_PER_ROW = 10

export default function SeatAvailabilityDialog({ screening, title, onClose }) {
  useEffect(() => {
    const closeOnEscape = (event) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  const seats = regularSeats(screening)
  const taken = new Set(screening.takenSeats)
  const rowCount = Math.ceil(seats.length / SEATS_PER_ROW)
  const rows = Array.from({ length: rowCount }, (_, index) => rowCount - index)

  return (
    <div className="seat-availability-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="seat-availability" role="dialog" aria-modal="true" aria-labelledby="seat-availability-title">
        <button type="button" className="seat-availability__close" aria-label="Close seat availability" onClick={onClose}>✕</button>
        <h2 id="seat-availability-title">{title}</h2>
        <p className="seat-availability__meta">
          {formatScreeningDate(screening.date)} · {screening.cinema} · {screening.auditorium}
        </p>
        <div className="seat-availability__scroll">
        <div className="ticket-seat-map seat-availability__map" role="group" aria-label="Seat availability">
          {rows.map((rowPosition) => {
            const row = rowPosition >= 13 ? rowPosition + 1 : rowPosition
            return (
              <div className={`ticket-seat-row${rowPosition % 2 === 1 ? ' is-reversed' : ''}`} key={row} aria-label={`Row ${row}`}>
                <span className="ticket-seat-row__label" aria-hidden="true">{row}</span>
                {seats.slice((rowPosition - 1) * SEATS_PER_ROW, rowPosition * SEATS_PER_ROW).map((seat) => (
                  <span
                    key={seat}
                    className={`ticket-seat${taken.has(seat) ? ' is-reserved' : ''}`}
                    role="img"
                    aria-label={`Row ${row}, seat ${seat}, ${taken.has(seat) ? 'reserved' : 'available'}`}
                  >
                    {seat}
                  </span>
                ))}
                <span className="ticket-seat-row__label" aria-hidden="true">{row}</span>
              </div>
            )
          })}
        </div>
        </div>
        <WheelchairSpaces screening={screening} />
        <div className="ticket-screen" aria-label="Screen at the front of the auditorium"><span>SCREEN</span></div>
        <div className="ticket-legend" aria-label="Seat legend">
          <span><i className="ticket-legend__seat" /> Available</span>
          <span><i className="ticket-legend__seat is-reserved" /> Reserved</span>
        </div>
      </section>
    </div>
  )
}
