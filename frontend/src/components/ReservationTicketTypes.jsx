import { useState } from 'react'
import { formatSeat } from '../utils/screeningAvailability.js'

export default function ReservationTicketTypes({ reservation, onSave, disabled = false, buttonClassName }) {
  const [children, setChildren] = useState(reservation.childSeatIds || [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  async function save() {
    setSaving(true); setError(''); setSaved(false)
    try {
      await onSave(reservation.id, children)
      setSaved(true)
    } catch (saveError) {
      setError(saveError.message || 'Could not save ticket types.')
    } finally {
      setSaving(false)
    }
  }

  return <div>
    <fieldset disabled={disabled || saving}>
      <legend>Child tickets (age 12 or under)</legend>
      <p>Select eligible seats and save before paying. The cinema may check age.</p>
      {reservation.seats.map((seat) => <label key={seat}>
        <input type="checkbox" checked={children.includes(seat)} onChange={(event) => {
          setSaved(false)
          setChildren((current) => event.target.checked
            ? [...current, seat] : current.filter((item) => item !== seat))
        }} />
        {formatSeat(seat, reservation)}
      </label>)}
      <button type="button" className={buttonClassName} onClick={save}>{saving ? 'Saving...' : 'Save ticket types'}</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {saved && <p role="status">Ticket types saved.</p>}
  </div>
}
