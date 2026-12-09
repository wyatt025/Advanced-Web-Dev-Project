import { useEffect, useRef, useState } from 'react'
import { getReservationSeatEdit, updateReservationSeats } from '../api/reservationApi.js'
import { formatSeat, MAX_CUSTOMER_SEATS, regularSeats, toggleCustomerSeat } from '../utils/screeningAvailability.js'
import WheelchairSpaces from './WheelchairSpaces.jsx'
import TicketNoticeDialog from './TicketNoticeDialog.jsx'
import ConfirmationDialog from '../admin/components/ConfirmationDialog.jsx'
import '../pages/TicketPage.css'
import './ReservationSeatEditor.css'

export function ReservationSeatMap({ snapshot, seats, saving, onToggle }) {
  const [wheelchairSeat, setWheelchairSeat] = useState(null)
  const regular = regularSeats(snapshot)
  const rows = Array.from({ length: Math.ceil(regular.length / 10) }, (_, index) => Math.ceil(regular.length / 10) - index)
  const deselected = snapshot.seats.filter((seat) => !seats.includes(seat))
  return <div className="reservation-editor__map">
    <div className="ticket-doors" aria-label="Auditorium doors"><span>DOOR</span><span>DOOR</span></div>
    <div className="ticket-seat-map" role="group" aria-label="Screening seats">
      {rows.map((position) => {
        const row = position >= 13 ? position + 1 : position
        return <div key={row} className={`ticket-seat-row${position % 2 === 1 ? ' is-reversed' : ''}`} aria-label={`Row ${row}`}>
          <span className="ticket-seat-row__label" aria-hidden="true">{row}</span>
          {regular.slice((position - 1) * 10, position * 10).map((seat) => {
            const selected = seats.includes(seat)
            const own = snapshot.seats.includes(seat)
            const taken = snapshot.takenSeats.includes(seat) && !own
            const removed = deselected.includes(seat)
            return <button key={seat} type="button"
              className={`ticket-seat${selected ? ' is-selected' : ''}${taken ? ' is-reserved' : ''}${removed ? ' is-deselected' : ''}`}
              aria-label={`Row ${row}, seat ${seat}, ${selected ? 'selected' : removed ? 'deselected, still held' : taken ? 'reserved' : 'available'}`}
              aria-pressed={selected} disabled={taken || saving} onClick={() => onToggle(seat)}>{seat}</button>
          })}
          <span className="ticket-seat-row__label" aria-hidden="true">{row}</span>
        </div>
      })}
    </div>
    <WheelchairSpaces screening={snapshot} selected={seats} deselected={deselected} canToggleTaken={snapshot.seats}
      disabled={saving} onToggle={(seat) => {
        if (seats.includes(seat) || snapshot.seats.includes(seat)) onToggle(seat)
        else setWheelchairSeat(seat)
      }} />
    {wheelchairSeat !== null && <ConfirmationDialog confirmation={{
      kind: 'confirm', title: 'Wheelchair space',
      message: 'Please confirm that you or someone in your booking needs a wheelchair space.',
      confirmLabel: 'Okay', cancelLabel: 'Cancel', confirmStyle: 'gold',
      onConfirm: () => onToggle(wheelchairSeat),
    }} onDismiss={() => setWheelchairSeat(null)} />}
    <div className="ticket-screen"><span>SCREEN</span></div>
    <div className="ticket-legend">
      <span><i className="ticket-legend__seat" /> Available</span>
      <span><i className="ticket-legend__seat is-selected" /> Selected</span>
      <span><i className="ticket-legend__seat is-deselected" /> Deselected, still held</span>
      <span><i className="ticket-legend__seat is-reserved" /> Reserved</span>
    </div>
  </div>
}

export default function ReservationSeatEditor({ reservation, onClose, onSaved }) {
  const dialog = useRef(null)
  const busy = useRef(false)
  const [snapshot, setSnapshot] = useState(null)
  const [seats, setSeats] = useState([])
  const [children, setChildren] = useState([])
  const [error, setError] = useState('')
  const [conflicts, setConflicts] = useState(null)
  const [saving, setSaving] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    dialog.current.showModal()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    getReservationSeatEdit(reservation.id, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      if (!Array.isArray(result.seats) || !Array.isArray(result.childSeatIds) || !Array.isArray(result.takenSeats) ||
          !Number.isSafeInteger(result.seatCapacity) || !Number.isSafeInteger(result.accessibleSeatCount)) {
        throw new Error('Could not read the screening seat map.')
      }
      setSnapshot(result)
      setSeats(result.seats)
      setChildren(result.childSeatIds)
      setError('')
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message || 'Could not load the seat map.')
    })
    return () => controller.abort()
  }, [reservation.id, revision])

  function toggle(seat) {
    if (busy.current) return
    const next = toggleCustomerSeat(seats, seat)
    if (!next) {
      setError(`You can select up to ${MAX_CUSTOMER_SEATS} seats. Deselect a seat first.`)
      return
    }
    setError('')
    setSeats(next)
    setChildren((current) => current.filter((value) => next.includes(value)))
  }

  async function save() {
    if (busy.current || !snapshot || !seats.length || seats.length > MAX_CUSTOMER_SEATS) return
    busy.current = true
    setSaving(true)
    setError('')
    try {
      const result = await updateReservationSeats(reservation.id, {
        seatIds: seats, childSeatIds: children, expectedSeatIds: snapshot.seats, expectedChildSeatIds: snapshot.childSeatIds,
      })
      onSaved(result)
    } catch (failure) {
      if (failure.code === 'SEAT_CONFLICT' && Array.isArray(failure.seatIds) && failure.seatIds.length) {
        const lost = failure.seatIds
        setSeats((current) => current.filter((seat) => !lost.includes(seat)))
        setChildren((current) => current.filter((seat) => !lost.includes(seat)))
        setConflicts(lost)
        try {
          const latest = await getReservationSeatEdit(reservation.id)
          if (!Array.isArray(latest.takenSeats)) throw new Error('Could not read updated seat availability.')
          setSnapshot((current) => ({ ...current, takenSeats: latest.takenSeats }))
        } catch (refreshError) {
          setError(`Could not refresh the seat map: ${refreshError.message}. Close and reopen the editor to reload it.`)
          setSnapshot(null)
        }
      } else {
        setError(failure.message || 'Could not update the reservation.')
        if (failure.code === 'RESERVATION_CHANGED') setSnapshot(null)
      }
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  return <dialog ref={dialog} className="reservation-editor" aria-labelledby="reservation-editor-title"
    onCancel={(event) => { event.preventDefault(); if (!busy.current && !conflicts) onClose() }}>
    <h2 id="reservation-editor-title">Edit reservation</h2>
    <p>Changes close 24 hours before the payment deadline. Your original seats remain held until you confirm.</p>
    {!snapshot && !error && <p role="status">Loading seat map...</p>}
    {error && <p role="alert">{error}</p>}
    {!snapshot && error && <button type="button" className="admin-action admin-action--gold" onClick={() => setRevision((value) => value + 1)}>Reload seat map</button>}
    {snapshot && <>
      <ReservationSeatMap snapshot={snapshot} seats={seats} saving={saving} onToggle={toggle} />
      <p>{seats.length} of {MAX_CUSTOMER_SEATS} seats selected. Newly selected seats are not held until confirmed.</p>
      {seats.length > 0 && <fieldset disabled={saving} className="reservation-editor__children">
        <legend>Child tickets (age 12 or under)</legend>
        <p>Select eligible seats. The cinema may check age.</p>
        {seats.map((seat) => <label key={seat}><input type="checkbox" checked={children.includes(seat)}
          onChange={(event) => setChildren((current) => event.target.checked
            ? [...current, seat] : current.filter((item) => item !== seat))} /> {formatSeat(seat, snapshot)}</label>)}
      </fieldset>}
    </>}
    <div className="reservation-editor__actions">
      <button type="button" className="admin-action admin-action--red" disabled={saving} onClick={onClose}>Cancel</button>
      <button type="button" className="admin-action admin-action--green" disabled={!snapshot || saving || !seats.length || seats.length > MAX_CUSTOMER_SEATS}
        onClick={save}>{saving ? 'Saving...' : 'Confirm changes'}</button>
    </div>
    {conflicts && <TicketNoticeDialog title="Seats no longer available"
      message={`These seats were taken: ${conflicts.map((seat) => formatSeat(seat, snapshot)).join(', ')}. Please choose other seats.`}
      onDismiss={() => setConflicts(null)} />}
  </dialog>
}
