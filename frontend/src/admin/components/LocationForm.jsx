import { useState } from 'react'
import { createAdminLocation, updateAdminLocation } from '../../api/adminApi.js'

const label = (kind) => kind === 'cinemas' ? 'cinema' : 'theater'

export default function LocationForm({ kind, item, cinemas, cinemaFilter, requestConfirmation, onCancel, onSaved, isOpen }) {
  const [name, setName] = useState(item?.name || '')
  const [address, setAddress] = useState(item?.address || '')
  const [phone, setPhone] = useState(item?.phone || '')
  const [cinemaId, setCinemaId] = useState(String(item?.cinemaId || cinemaFilter || ''))
  const [maxSeats, setMaxSeats] = useState(item ? String(item.maxSeats) : '')
  const [accessibleSeats, setAccessibleSeats] = useState(item ? String(item.accessibleSeats) : '0')
  const [open, setOpen] = useState(item ? isOpen(item) : true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function submit(event) {
    event.preventDefault()
    if (!name.trim()) { setError('Enter a name.'); return }
    if (kind === 'theaters' && (accessibleSeats === '' || maxSeats === '' ||
        !Number.isSafeInteger(Number(maxSeats)) || Number(maxSeats) < 1 ||
        !Number.isSafeInteger(Number(accessibleSeats)) || Number(accessibleSeats) < 0 ||
        Number(accessibleSeats) > Number(maxSeats))) {
      setError('Enter valid seat counts. Accessible seats cannot exceed total seats.')
      return
    }
    const data = kind === 'cinemas'
      ? { name: name.trim(), address, phone, isOpen: open }
      : { name: name.trim(), isOpen: open, maxSeats: Number(maxSeats), accessibleSeats: Number(accessibleSeats),
        ...(!item ? { cinemaId: Number(cinemaId) } : {}) }
    requestConfirmation({
      kind: 'confirm', title: `${item ? 'Save changes to' : 'Add'} ${label(kind)} ${name.trim()}?`,
      message: item && isOpen(item) && !open
        ? 'Closing this location hides its existing screenings from the public. Customers are not automatically notified or refunded.'
        : undefined,
      onConfirm: async () => {
        setBusy(true); setError('')
        try {
          if (item) await updateAdminLocation(kind, item.id, data)
          else await createAdminLocation(kind, data)
          onSaved(`${label(kind) === 'cinema' ? 'Cinema' : 'Theater'} ${item ? 'updated' : 'added'}.`)
        } catch (saveError) { setError(saveError.message) }
        finally { setBusy(false) }
      },
    })
  }

  return <form className="admin-panel" onSubmit={submit}>
    <h1>{item ? 'Edit' : 'Add'} {label(kind)}</h1>
    {error && <p role="alert">{error}</p>}
    <fieldset disabled={busy} className="admin-screening-form__fields">
      <label className="admin-field">Name<input required maxLength={255} value={name} onChange={(event) => setName(event.target.value)} /></label>
      {kind === 'cinemas' ? <>
        <label className="admin-field">Address (optional)<input maxLength={255} value={address} onChange={(event) => setAddress(event.target.value)} /></label>
        <label className="admin-field">Phone (optional)<input type="tel" maxLength={50} value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
      </> : <>
        <label className="admin-field">Cinema
          <select required disabled={Boolean(item)} value={cinemaId} onChange={(event) => setCinemaId(event.target.value)}>
            <option value="">Select a cinema</option>
            {cinemas.map((cinema) => <option value={cinema.id} key={cinema.id}>{cinema.name}{isOpen(cinema) ? '' : ' (closed)'}</option>)}
          </select>
        </label>
        {item && <p>The cinema cannot be changed after a theater is created.</p>}
        <label className="admin-field">Total seats<input required type="number" min="1" max="2147483647" step="1" value={maxSeats} onChange={(event) => setMaxSeats(event.target.value)} /></label>
        <label className="admin-field">Accessible seats (included in total)<input required type="number" min="0" max={maxSeats || undefined} step="1" value={accessibleSeats} onChange={(event) => setAccessibleSeats(event.target.value)} /></label>
      </>}
      <label className="admin-field">Status<select value={open ? 'open' : 'closed'} onChange={(event) => setOpen(event.target.value === 'open')}><option value="open">Open</option><option value="closed">Closed</option></select></label>
      <div className="admin-screening-form__actions">
        <button type="submit" className="admin-action admin-action--green">Confirm</button>
        <button type="button" className="admin-action admin-action--gold" onClick={onCancel}>Cancel</button>
      </div>
    </fieldset>
  </form>
}
