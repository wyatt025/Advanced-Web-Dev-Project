import { useEffect, useId, useRef, useState } from 'react'
import { searchReservationUsers, createAdminReservation, getAdminScreenings, getAdminScreening } from '../../api/adminApi.js'
import { formatScreeningDate } from '../../utils/screeningDates.js'
import SeatPicker from './SeatPicker.jsx'
import { formatSeat } from '../../utils/screeningAvailability.js'

const adminReservationApi = {
  searchUsers: searchReservationUsers,
  createReservation: createAdminReservation,
  getScreenings: getAdminScreenings,
  getScreening: getAdminScreening,
}

export default function ReservationForm({
  requestConfirmation, onCancel, onSaved, advanceReservation = false, api = adminReservationApi,
}) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [userId, setUserId] = useState(null)
  const [userQuery, setUserQuery] = useState('')
  const [users, setUsers] = useState([])
  const [searchedUsers, setSearchedUsers] = useState(false)
  const [search, setSearch] = useState('')
  const [showScreenings, setShowScreenings] = useState(false)
  const searchInput = useRef(null)
  const screeningListId = useId()
  const [screenings, setScreenings] = useState([])
  const [screening, setScreening] = useState(null)
  const [seats, setSeats] = useState([])
  const [childSeats, setChildSeats] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadingScreenings, setLoadingScreenings] = useState(true)

  useEffect(() => {
    let active = true
    api.getScreenings().then((items) => {
      if (!Array.isArray(items)) throw new Error('Invalid screening list.')
      if (active) setScreenings(items.filter((item) => new Date(item.date).getTime() > Date.now() + (advanceReservation ? 2 * 60 * 60 * 1000 : 0)))
    }).catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoadingScreenings(false) })
    return () => { active = false }
  }, [advanceReservation, api])

  async function findUsers() {
    setError(''); setBusy(true); setUsers([]); setSearchedUsers(false)
    try { setUsers(await api.searchUsers(userQuery)); setSearchedUsers(true) }
    catch (searchError) { setError(searchError.message) }
    finally { setBusy(false) }
  }
  async function selectScreening(id) {
    setScreening(null); setSeats([]); setChildSeats([]); setError('')
    if (!id) return
    setBusy(true)
    try { setScreening(await api.getScreening(id)) }
    catch (loadError) { setError(loadError.message) }
    finally { setBusy(false) }
  }
  function submit(event) {
    event.preventDefault()
    if (advanceReservation && !userId) { setError('Select a registered customer for this reservation.'); return }
    if (!screening || !seats.length) { setError('Choose a screening and at least one available seat.'); return }
    requestConfirmation({
      kind: 'confirm', title: 'Create this unpaid reservation?',
      message: advanceReservation
        ? 'The seats are held until two hours before the screening. No payment or customer notification is sent.'
        : 'This will reserve the selected seats. No payment or customer notification is sent.',
      onConfirm: async () => {
        setBusy(true); setError('')
        try {
          await api.createReservation({ name, email, phone, userId, screeningId: screening.id, seats,
            childSeatIds: seats.filter((seat) => childSeats.includes(seat)), advanceReservation })
          onSaved()
        } catch (saveError) {
          setError(saveError.message)
          if (screening) {
            try { setScreening(await api.getScreening(screening.id)); setSeats([]); setChildSeats([]) }
            catch (refreshError) { setError(`${saveError.message} Could not refresh seats: ${refreshError.message}`) }
          }
        } finally { setBusy(false) }
      },
    })
  }
  const matching = screenings.filter((item) => [item.title, item.cinema, item.auditorium].some((value) => String(value || '').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())))
  return <form className="admin-panel admin-reservation-form" onSubmit={submit}>
    <h1>{advanceReservation ? 'Add reservation' : 'Add unpaid booking'}</h1>
    {error && <p role="alert">{error}</p>}
    <fieldset disabled={busy} className="admin-screening-form__fields">
      <label className="admin-field">Find registered customer<input value={userQuery} onChange={(event) => { setUserQuery(event.target.value); setUsers([]); setSearchedUsers(false) }} placeholder="Name or email" /></label>
      <button type="button" className="admin-action admin-action--gold" onClick={findUsers}>Search customers</button>
      {searchedUsers && users.length === 0 && <p>No registered customers found.</p>}
      {users.length > 0 && <ul className="admin-reservation-search-results">{users.map((user) => <li key={user.id}>
        <button type="button" className="admin-action admin-action--gold" onClick={() => {
          setUserId(user.id); setName(user.name); setEmail(user.email); setPhone(user.phone || ''); setUsers([]); setSearchedUsers(false)
        }}>{user.name} — {user.email}</button>
      </li>)}</ul>}
      {userId && <p>Registered customer selected. Editing contact information will clear the customer selection.</p>}
      <label className="admin-field">Customer name<input required maxLength={255} value={name} onChange={(event) => { setName(event.target.value); setUserId(null) }} /></label>
      <label className="admin-field">Email<input required type="email" maxLength={254} value={email} onChange={(event) => { setEmail(event.target.value); setUserId(null) }} /></label>
      <label className="admin-field">Phone (optional)<input type="tel" maxLength={50} value={phone} onChange={(event) => { setPhone(event.target.value); setUserId(null) }} /></label>
      <div className="admin-reservation-screening-picker">
        <div className="admin-reservation-screening-picker__controls">
          <label className="admin-field">Search movies or locations
            <input ref={searchInput} type="search" value={search} disabled={loadingScreenings}
              onChange={(event) => {
                setSearch(event.target.value); setShowScreenings(true)
                setScreening(null); setSeats([]); setChildSeats([])
              }}
              onKeyDown={(event) => { if (event.key === 'Escape') setShowScreenings(false) }}
              placeholder="Movie, cinema or theater" />
          </label>
          <button type="button" className="admin-action admin-action--gold" disabled={loadingScreenings}
            aria-expanded={showScreenings} aria-controls={screeningListId}
            onClick={() => {
              if (!showScreenings) setSearch('')
              setShowScreenings(!showScreenings)
            }}>{showScreenings ? 'Close list' : 'Browse screenings'}</button>
        </div>
        {loadingScreenings && <p role="status">Loading screenings...</p>}
        <div id={screeningListId} hidden={!showScreenings}>
          <p role="status">{matching.length === 0 ? 'No screenings match your search.' : `${matching.length} ${matching.length === 1 ? 'screening' : 'screenings'} available.`}</p>
          {matching.length > 0 && <ul className="admin-reservation-screening-results">
            {matching.map((item) => <li key={item.id}><button type="button" onClick={() => {
              setSearch(item.title); setShowScreenings(false); searchInput.current?.focus(); selectScreening(item.id)
            }}>{item.title} — {formatScreeningDate(item.date)} — {item.auditorium}, {item.cinema}</button></li>)}
          </ul>}
        </div>
        {screening && <p>Selected screening: {screening.title} — {formatScreeningDate(screening.date)} — {screening.auditorium}, {screening.cinema}</p>}
      </div>
      {screening && <SeatPicker screening={screening} selected={seats} onChange={(nextSeats) => {
        setSeats(nextSeats); setChildSeats((current) => current.filter((seat) => nextSeats.includes(seat)))
      }} />}
      <p>Selected seats: {seats.map((seat) => formatSeat(seat, screening)).join(', ') || 'none'}</p>
      {seats.length > 0 && <fieldset>
        <legend>Child tickets (age 12 or under)</legend>
        <p>Select each eligible seat. The cinema may check age.</p>
        {seats.map((seat) => <label key={seat}>
          <input type="checkbox" checked={childSeats.includes(seat)} onChange={(event) => setChildSeats((current) =>
            event.target.checked ? [...current, seat] : current.filter((item) => item !== seat))} />
          {formatSeat(seat, screening)}
        </label>)}
      </fieldset>}
      <div className="admin-screening-form__actions">
        <button type="submit" className="admin-action admin-action--green">Confirm</button>
        <button type="button" className="admin-action admin-action--gold" onClick={onCancel}>Cancel</button>
      </div>
    </fieldset>
  </form>
}
