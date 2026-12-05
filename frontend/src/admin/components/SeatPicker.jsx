import { regularSeats } from '../../utils/screeningAvailability.js'
import WheelchairSpaces from '../../components/WheelchairSpaces.jsx'

export default function SeatPicker({ screening, selected, onChange }) {
  const seats = regularSeats(screening)
  const taken = new Set(screening.takenSeats)
  const count = Math.ceil(seats.length / 10)
  return <section className="ticket-panel" aria-label="Select seats">
    <h2>Select seats</h2>
    <div className="ticket-seat-map">
      {Array.from({ length: count }, (_, index) => count - index).map((position) => {
        const row = position >= 13 ? position + 1 : position
        return <div key={row} className={`ticket-seat-row${position % 2 ? ' is-reversed' : ''}`}>
          <span className="ticket-seat-row__label">{row}</span>
          {seats.slice((position - 1) * 10, position * 10).map((seat) => <button
            type="button" key={seat} disabled={taken.has(seat)}
            className={`ticket-seat${taken.has(seat) ? ' is-reserved' : ''}${selected.includes(seat) ? ' is-selected' : ''}`}
            aria-label={`Row ${row}, seat ${seat}${taken.has(seat) ? ', reserved' : ''}`}
            aria-pressed={selected.includes(seat)}
            onClick={() => onChange(selected.includes(seat) ? selected.filter((item) => item !== seat) : [...selected, seat].sort((a, b) => a - b))}
          >{seat}</button>)}
          <span className="ticket-seat-row__label">{row}</span>
        </div>
      })}
    </div>
    <div className="ticket-legend"><span><i className="ticket-legend__seat" /> Available</span><span><i className="ticket-legend__seat is-selected" /> Selected</span><span><i className="ticket-legend__seat is-reserved" /> Reserved</span></div>
    <WheelchairSpaces screening={screening} selected={selected}
      onToggle={(seat) => onChange(selected.includes(seat) ? selected.filter((item) => item !== seat) : [...selected, seat].sort((a, b) => a - b))} />
  </section>
}
