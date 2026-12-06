import { accessibleSeats } from '../utils/screeningAvailability.js'

export default function WheelchairSpaces({ screening, selected = [], disabled = false, onToggle, canToggleTaken = [], deselected = [] }) {
  const seats = accessibleSeats(screening)
  if (!seats.length) return null
  const taken = new Set(screening.takenSeats)
  return <div className="ticket-wheelchair-row">
    <p>Wheelchair spaces</p>
    <div className="ticket-wheelchair-slots" role="group" aria-label="Wheelchair spaces">
      {seats.map((seat) => {
        const isSelected = selected.includes(seat)
        const isTaken = taken.has(seat) && !isSelected
        const isDeselected = deselected.includes(seat)
        const label = `Wheelchair space ${seat}, ${isSelected ? 'selected' : isDeselected ? 'deselected, still held' : isTaken ? 'reserved' : 'available'}`
        const content = <><svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10" cy="4" r="2" />
          <path d="m9 8-2 6h6l2 4h4m-9-10 5 2 2 5h3" />
          <path d="M13 16a6 6 0 1 1-5-7" />
        </svg><span>{seat}</span></>
        const className = `ticket-wheelchair-slot${isSelected ? ' is-selected' : ''}${isTaken && !isDeselected ? ' is-reserved' : ''}${isDeselected ? ' is-deselected' : ''}`
        return onToggle
          ? <button type="button" key={seat} className={className} aria-label={label}
              aria-pressed={isSelected} disabled={disabled || (isTaken && !canToggleTaken.includes(seat))} onClick={() => onToggle(seat)}>{content}</button>
          : <span key={seat} className={className} role="img" aria-label={label}>{content}</span>
      })}
    </div>
  </div>
}
