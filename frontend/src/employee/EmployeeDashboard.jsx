import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { logout } from '../api/authApi.js'
import {
  cancelEmployeeReservation,
  changeEmployeePassword,
  employeeReservationFormApi,
  getEmployeeReservations,
  getEmployeeScreening,
  getEmployeeScreenings,
  getEmployeeUser,
  getEmployeeUsers,
  markEmployeeReservationPaid,
  updateEmployeeScreeningSeats,
  updateEmployeeTicketTypes,
} from '../api/employeeApi.js'
import ReservationForm from '../admin/components/ReservationForm.jsx'
import WheelchairSpaces from '../components/WheelchairSpaces.jsx'
import ReservationTicketTypes from '../components/ReservationTicketTypes.jsx'
import { paymentLoyaltyRewards, paymentTotal } from '../admin/reservationPayment.js'
import { formatSeat, regularSeats } from '../utils/screeningAvailability.js'
import { formatScreeningDate } from '../utils/screeningDates.js'
import { summarizeReservationSeats } from '../utils/reservationDisplay.js'
import { bookingsForEmployeeView } from './employeeBookings.js'
import './EmployeeDashboard.css'

const menuItems = [
  ['reservations', 'Reservations'],
  ['users', 'Users'],
  ['tickets', 'Tickets'],
  ['screenings', 'Screenings'],
  ['password', 'Password'],
]

const statusLabels = {
  pending_payment: 'Checkout in progress',
  paid: 'Paid',
  unpaid: 'Unpaid',
  expired: 'Expired',
  cancelled: 'Cancelled',
}

export default function EmployeeDashboard({ onSessionChange }) {
  const navigate = useNavigate()
  const [view, setView] = useState('home')
  const [reservations, setReservations] = useState([])
  const [reservationLoading, setReservationLoading] = useState(false)
  const [reservationError, setReservationError] = useState('')
  const [revision, setRevision] = useState(0)
  const [lookupQuery, setLookupQuery] = useState('')
  const [customers, setCustomers] = useState([])
  const [customerLoading, setCustomerLoading] = useState(false)
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [screenings, setScreenings] = useState([])
  const [screeningsLoading, setScreeningsLoading] = useState(false)
  const [selectedScreening, setSelectedScreening] = useState(null)
  const [selectedScreeningLoading, setSelectedScreeningLoading] = useState(false)
  const [seatChanges, setSeatChanges] = useState([])
  const [savingSeats, setSavingSeats] = useState(false)
  const [expandedTicket, setExpandedTicket] = useState(null)
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (view !== 'reservations' && view !== 'tickets') return undefined
    let active = true
    getEmployeeReservations().then((items) => {
      if (!Array.isArray(items)) throw new Error('The server returned an invalid reservation list.')
      if (active) {
        setReservations(items)
        setReservationError('')
      }
    }).catch((loadError) => {
      if (active) setReservationError(loadError.message)
    }).finally(() => {
      if (active) setReservationLoading(false)
    })
    return () => { active = false }
  }, [revision, view])

  useEffect(() => {
    if (view !== 'reservations' && view !== 'tickets') return undefined
    const now = Date.now()
    const deadlines = reservations
      .filter((item) => item.advanceReservation && item.status === 'unpaid')
      .map((item) => Date.parse(item.deadline))
      .filter((deadline) => Number.isFinite(deadline) && deadline > now)
    if (!deadlines.length) return undefined
    const timer = setTimeout(() => setRevision((value) => value + 1),
      Math.min(Math.min(...deadlines) - now + 1000, 2147483647))
    return () => clearTimeout(timer)
  }, [reservations, view])

  useEffect(() => {
    if (view !== 'screenings') return undefined
    let active = true
    getEmployeeScreenings().then((items) => {
      if (!Array.isArray(items)) throw new Error('The server returned an invalid screening list.')
      if (active) {
        setScreenings(items)
        setError('')
      }
    }).catch((loadError) => {
      if (active) setError(loadError.message)
    }).finally(() => {
      if (active) setScreeningsLoading(false)
    })
    return () => { active = false }
  }, [view])

  useEffect(() => {
    if (view !== 'users') return undefined
    let active = true
    getEmployeeUsers().then((items) => {
      if (!Array.isArray(items)) throw new Error('The server returned an invalid user list.')
      if (active) setCustomers(items)
    }).catch((loadError) => {
      if (active) setError(loadError.message)
    }).finally(() => {
      if (active) setCustomerLoading(false)
    })
    return () => { active = false }
  }, [view])

  async function handleLogout() {
    setError('')
    setBusy(true)
    try {
      await logout()
      onSessionChange(null)
      navigate('/login')
    } catch (logoutError) {
      setError(logoutError.message || 'Could not log out. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function selectCustomer(customer) {
    if (selectedCustomer?.id === customer.id) {
      setSelectedCustomer(null)
      return
    }
    setError('')
    setSelectedCustomer(null)
    setBusy(true)
    try {
      setSelectedCustomer(await getEmployeeUser(customer.id))
    } catch (lookupError) {
      setError(lookupError.message)
    } finally {
      setBusy(false)
    }
  }

  async function selectScreening(screening) {
    setSelectedScreening(null)
    setSeatChanges([])
    setSelectedScreeningLoading(true)
    setError('')
    try {
      setSelectedScreening(await getEmployeeScreening(screening.id))
    } catch (loadError) {
      setError(loadError.message)
    } finally {
      setSelectedScreeningLoading(false)
    }
  }

  function toggleScreeningSeat(seatNumber) {
    if (!selectedScreening) return
    const existingChange = seatChanges.find((change) => change.seatNumber === seatNumber)
    if (existingChange) {
      setSeatChanges((changes) => changes.filter((change) => change.seatNumber !== seatNumber))
      return
    }
    const staffBlocked = selectedScreening.staffBlockedSeats.includes(seatNumber)
    const taken = selectedScreening.takenSeats.includes(seatNumber)
    if (taken && !staffBlocked) return
    setSeatChanges((changes) => [...changes, {
      seatNumber,
      action: staffBlocked ? 'open' : 'block',
    }])
    setError('')
    setNotice('')
  }

  async function confirmSeatChanges() {
    if (!selectedScreening || !seatChanges.length) return
    setSavingSeats(true)
    setError('')
    setNotice('')
    try {
      const count = seatChanges.length
      await updateEmployeeScreeningSeats(selectedScreening.id, seatChanges)
      setSeatChanges([])
      setNotice(`${count} seat ${count === 1 ? 'change' : 'changes'} confirmed.`)
      try {
        const updated = await getEmployeeScreening(selectedScreening.id)
        setSelectedScreening(updated)
        setScreenings((current) => current.map((item) => item.id === updated.id
          ? { ...item, reservationCount: updated.reservationCount }
          : item))
      } catch (refreshError) {
        setError(`Seat changes were saved, but the layout could not be refreshed: ${refreshError.message}`)
      }
    } catch (seatError) {
      setError(seatError.message)
      try {
        const updated = await getEmployeeScreening(selectedScreening.id)
        setSelectedScreening(updated)
        setSeatChanges([])
      } catch (refreshError) {
        setError(`${seatError.message} Could not refresh the seating layout: ${refreshError.message}`)
      }
    } finally {
      setSavingSeats(false)
    }
  }

  async function handlePayment(item) {
    const total = paymentTotal(item)
    if (total === null) {
      setError('The current ticket price or seat count is invalid. Reload and review the reservation.')
      return
    }
    if (!window.confirm(`Confirm that €${(total / 100).toFixed(2)} has been collected at the cinema?`)) return
    setError('')
    setReservationLoading(true)
    try {
      await markEmployeeReservationPaid(item, total)
      setNotice('In-person payment recorded.')
      setRevision((value) => value + 1)
    } catch (actionError) {
      setReservationLoading(false)
      setError(actionError.message)
    }
  }

  async function handleCancel(item) {
    if (!window.confirm('Cancel this unpaid reservation and release its seats?')) return
    setError('')
    setReservationLoading(true)
    try {
      await cancelEmployeeReservation(item)
      setNotice('Reservation cancelled.')
      setRevision((value) => value + 1)
    } catch (actionError) {
      setReservationLoading(false)
      setError(actionError.message)
    }
  }

  function showReservation(item, isTicket = false) {
    const ticketKey = `${item.kind}:${item.id}`
    const ticketContent = <>
        {item.posterUrl && <img className="employee-card__poster" src={item.posterUrl} alt="" loading="lazy" />}
        <div className="employee-card__details">
          <p className="employee-card__eyebrow">{item.kind === 'booking' ? `Booking ${item.id}` : `Ticket ${item.id}`}</p>
          <h3>{item.title}</h3>
          <p>{item.cinema} · {item.auditorium}</p>
          <p>{formatScreeningDate(item.screeningDate)}</p>
          <p>{item.customerName || 'Guest'} · {item.email || 'No email'} · Seats {summarizeReservationSeats(item.seats, item)}</p>
          <p className={`employee-status employee-status--${item.status}`}>{statusLabels[item.status] || item.status}</p>
          {item.advanceReservation && <p>Payment deadline: {formatScreeningDate(item.deadline)}</p>}
          {item.userId && item.status === 'unpaid' && <p>{paymentLoyaltyRewards(item) > 0
            ? `50% loyalty discount applies to ${paymentLoyaltyRewards(item)} ticket(s).`
            : `The next loyalty discount is earned after ${10 - item.loyaltyPaidTickets} more paid ticket(s).`}</p>}
          {item.loyaltyPendingBookingId && <p>Resolve the customer’s current checkout before recording payment.</p>}
        </div>
      </>
    const hasReceipt = isTicket && item.status === 'paid'
    return <article className={`employee-card${hasReceipt ? ' employee-ticket-card' : ''}`} key={ticketKey}>
      {hasReceipt ? <button className="employee-ticket-card__toggle" type="button"
        aria-expanded={expandedTicket === ticketKey}
        onClick={() => setExpandedTicket((current) => current === ticketKey ? null : ticketKey)}>
        <span className="employee-card__main">{ticketContent}</span>
        <span className="employee-ticket-card__action">
          {expandedTicket === ticketKey ? 'Hide receipt' : 'View receipt'}
        </span>
      </button> : <div className="employee-card__main">{ticketContent}</div>}
      {item.kind === 'booking' && item.status === 'unpaid' && <ReservationTicketTypes reservation={item}
        disabled={reservationLoading}
        onSave={async (id, childSeatIds) => {
          await updateEmployeeTicketTypes(id, childSeatIds)
          setReservations((items) => items.map((booking) => booking.id === id && booking.kind === 'booking'
            ? { ...booking, childSeatIds } : booking))
        }} />}
      {hasReceipt && expandedTicket === ticketKey && <section className="employee-ticket-receipt"
        aria-label={`Receipt for ticket ${item.id}`}>
        <p className="employee-ticket-receipt__status">✓ Ticket confirmed</p>
        <h3>Ticket receipt</h3>
        <p>Keep this receipt for the screening.</p>
        <dl className="employee-ticket-receipt__details">
          <div><dt>Movie</dt><dd>{item.title}</dd></div>
          <div><dt>Screening</dt><dd>{formatScreeningDate(item.screeningDate)}</dd></div>
          <div><dt>Cinema</dt><dd>{item.cinema}</dd></div>
          <div><dt>Auditorium</dt><dd>{item.auditorium || 'Details unavailable'}</dd></div>
          <div><dt>Seats</dt><dd>{item.seats.map((seat) => formatSeat(seat, item)).join(', ')}</dd></div>
          <div><dt>Reference</dt><dd><code>{item.id}</code></dd></div>
          <div><dt>Total paid</dt><dd>{!Number.isSafeInteger(item.totalAmountCents) || item.totalAmountCents <= 0
            ? ''
            : new Intl.NumberFormat(undefined, { style: 'currency', currency: 'EUR' })
              .format(item.totalAmountCents / 100)}</dd></div>
        </dl>
      </section>}
      {item.status === 'unpaid' && <div className="employee-card__actions">
        <button className="employee-button employee-button--primary"
          type="button" onClick={() => handlePayment(item)}>Mark paid</button>
        <button className="employee-button employee-button--secondary"
          type="button" onClick={() => handleCancel(item)}>Cancel reservation</button>
      </div>}
    </article>
  }

  function confirmReservation(details) {
    if (window.confirm(`${details.title}\n${details.message || ''}`)) details.onConfirm()
  }

  function chooseView(nextView) {
    if (nextView === 'reservations' || nextView === 'tickets') setReservationLoading(true)
    if (nextView === 'screenings') setScreeningsLoading(true)
    if (nextView === 'users') setCustomerLoading(true)
    setView(nextView)
    setError('')
    setNotice('')
    setLookupQuery('')
    setCustomers([])
    setSelectedCustomer(null)
    setSelectedScreening(null)
    setSeatChanges([])
    setExpandedTicket(null)
    setPassword('')
    setPasswordConfirmation('')
  }

  async function handlePasswordChange(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await changeEmployeePassword(password, passwordConfirmation)
      setPassword('')
      setPasswordConfirmation('')
      setNotice('Password changed.')
    } catch (changeError) {
      setError(changeError.message)
    } finally {
      setBusy(false)
    }
  }

  const searchText = lookupQuery.trim().toLocaleLowerCase()
  const ticketBookings = bookingsForEmployeeView(reservations, 'tickets')
  const matchingTickets = ticketBookings.filter((ticket) => [
    ticket.id, ticket.email, ticket.customerName, ticket.customerPhone,
    ticket.title, ticket.cinema, ticket.auditorium, ticket.seats.join(' '),
  ].some((value) => String(value || '').toLocaleLowerCase().includes(searchText)))
  const advanceReservations = bookingsForEmployeeView(reservations, 'reservations')
  const matchingReservations = advanceReservations.filter((reservation) => [
    reservation.id, reservation.title, reservation.customerName, reservation.email,
    reservation.customerPhone, reservation.cinema, reservation.auditorium,
    reservation.status, reservation.seats.join(' '),
  ].some((value) => String(value || '').toLocaleLowerCase().includes(searchText)))
  const matchingCustomers = customers.filter((customer) => [
    customer.username, customer.email, customer.phone,
  ].some((value) => String(value || '').toLocaleLowerCase().includes(searchText)))
  const matchingScreenings = screenings.filter((screening) => [
    screening.id, screening.title, screening.cinema, screening.auditorium,
    formatScreeningDate(screening.date),
  ].some((value) => String(value || '').toLocaleLowerCase().includes(searchText)))
  const screeningSeats = selectedScreening ? regularSeats(selectedScreening) : []
  const screeningRowCount = Math.ceil(screeningSeats.length / 10)

  return <main className="employee-desk" aria-label="Employee tools">
    {view === 'home' ? <>
      <header className="employee-desk__header">
        <button className="employee-button employee-button--logout" type="button"
          disabled={busy} onClick={handleLogout}>
          {busy ? 'Please wait…' : 'Logout'}
        </button>
      </header>
      {error && <p className="employee-feedback" role="alert">{error}</p>}
      <nav className="employee-menu" aria-label="Employee tools">
        {menuItems.map(([key, label]) => <button key={key} type="button"
          className="employee-button employee-menu__button" onClick={() => chooseView(key)}>
          {label}
        </button>)}
      </nav>
    </> : <>
      <header className="employee-view-header">
        <button className="employee-button employee-button--back" type="button"
          onClick={() => chooseView('home')}>Back to menu</button>
        <h1>{menuItems.find(([key]) => key === view)?.[1] || (view === 'new-ticket' ? 'New ticket booking' : 'New reservation')}</h1>
      </header>
      {error && <p className="employee-feedback" role="alert">{error}</p>}
      {notice && <p className="employee-feedback employee-feedback--success" role="status">{notice}</p>}

      {view === 'reservations' && <section className="employee-panel" aria-labelledby="employee-reservations-title">
        <div className="employee-panel__heading">
          <h2 id="employee-reservations-title">Manage reservations</h2>
          <button className="employee-button employee-button--primary" type="button"
            onClick={() => chooseView('new-reservation')}>New reservation</button>
        </div>
        <label className="employee-search"><span>Search by customer, email, movie, or reservation ID</span>
          <input type="search" maxLength={255} value={lookupQuery}
            onChange={(event) => setLookupQuery(event.target.value)} />
        </label>
        {reservationLoading ? <p role="status">Loading reservations…</p>
          : reservationError ? <div><p role="alert">{reservationError}</p><button className="employee-button"
            type="button" onClick={() => { setReservationLoading(true); setRevision((value) => value + 1) }}>Retry</button></div>
            : matchingReservations.length ? <div className="employee-card-list">{matchingReservations.map((item) => showReservation(item))}</div>
              : <p>{advanceReservations.length ? 'No reservations match your search.' : 'No reservations yet.'}</p>}
      </section>}

      {view === 'tickets' && <section className="employee-panel" aria-labelledby="employee-tickets-title">
        <div className="employee-panel__heading">
          <h2 id="employee-tickets-title">Tickets</h2>
          <button className="employee-button employee-button--primary" type="button"
            onClick={() => chooseView('new-ticket')}>Add unpaid booking</button>
        </div>
        <label className="employee-search"><span>Search by ticket ID, customer, email, or movie</span>
          <input type="search" maxLength={255} value={lookupQuery}
            onChange={(event) => setLookupQuery(event.target.value)} />
        </label>
        {reservationLoading ? <p role="status">Loading tickets…</p>
          : reservationError ? <div><p role="alert">{reservationError}</p><button className="employee-button"
            type="button" onClick={() => { setReservationLoading(true); setRevision((value) => value + 1) }}>Retry</button></div>
            : matchingTickets.length ? <div className="employee-card-list">{matchingTickets.map((ticket) => showReservation(ticket, true))}</div>
              : <p>{reservations.length ? 'No tickets match your search.' : 'No tickets found.'}</p>}
      </section>}

      {view === 'users' && <section className="employee-panel" aria-labelledby="employee-users-title">
        <h2 id="employee-users-title">Users</h2>
        <label className="employee-search"><span>Search by username, email, or phone</span>
          <input type="search" maxLength={255} value={lookupQuery}
            onChange={(event) => setLookupQuery(event.target.value)} />
        </label>
        {customerLoading ? <p role="status">Loading users…</p> : <div className="employee-customer-results">
          {matchingCustomers.length ? matchingCustomers.map((customer) => <div className="employee-customer-result"
            key={customer.id}>
            <button className="employee-button employee-button--secondary employee-customer-result__toggle"
              type="button" disabled={busy} aria-expanded={selectedCustomer?.id === customer.id}
              onClick={() => selectCustomer(customer)}>
              {customer.username} · {customer.email || 'No email'}
            </button>
            {selectedCustomer?.id === customer.id && <dl className="employee-customer-details">
              <div><dt>Username</dt><dd>{selectedCustomer.username}</dd></div>
              <div><dt>Email</dt><dd>{selectedCustomer.email || 'Not provided'}</dd></div>
              <div><dt>Phone</dt><dd>{selectedCustomer.phone || 'Not provided'}</dd></div>
              <div><dt>Customer since</dt><dd>{new Date(selectedCustomer.createdAt).toLocaleDateString()}</dd></div>
            </dl>}
          </div>) : <p>No users found.</p>}
        </div>}
      </section>}

      {view === 'screenings' && <section className="employee-panel" aria-labelledby="employee-screenings-title">
        <h2 id="employee-screenings-title">Screenings</h2>
        {selectedScreeningLoading && <p role="status">Loading seating layout…</p>}
        {selectedScreening && <>
          <button className="employee-button employee-button--secondary employee-screening-back" type="button"
            onClick={() => setSelectedScreening(null)}>Back to screenings</button>
          <div className="employee-screening-details">
            {selectedScreening.posterUrl && <img className="employee-card__poster"
              src={selectedScreening.posterUrl} alt="" />}
            <div>
              <p className="employee-card__eyebrow">{selectedScreening.cinema} · {selectedScreening.auditorium}</p>
              <h3>{selectedScreening.title}</h3>
              <p>{formatScreeningDate(selectedScreening.date)}</p>
            </div>
          </div>
          <section className="employee-seating" aria-label="Manage screening seats">
            <h3>Seating layout</h3>
            <div className="employee-seat-map">
              {Array.from({ length: screeningRowCount }, (_, index) =>
                screeningRowCount - index).map((position) => {
                const row = position >= 13 ? position + 1 : position
                const seats = screeningSeats.slice((position - 1) * 10, position * 10)
                return <div key={row} className={`employee-seat-row${position % 2 ? ' is-reversed' : ''}`}>
                  <span className="employee-seat-row__label">{row}</span>
                  {seats.map((seat) => {
                      const staffBlocked = selectedScreening.staffBlockedSeats.includes(seat)
                    const taken = selectedScreening.takenSeats.includes(seat)
                    const pendingChange = seatChanges.find((change) => change.seatNumber === seat)
                    const selected = Boolean(pendingChange)
                      const displayedTaken = pendingChange
                        ? pendingChange.action !== 'open'
                        : taken
                    const seatStatus = selected ? 'Selected' : displayedTaken ? 'Taken' : 'Free'
                    return <button type="button" key={seat}
                        disabled={savingSeats || (taken && !staffBlocked && !selected)}
                        className={`employee-seat${displayedTaken ? ' is-taken' : ' is-free'}${selected ? ' is-selected' : ''}`}
                        aria-label={`Row ${row}, seat ${seat}, ${seatStatus.toLowerCase()}`}
                        aria-pressed={selected}
                      onClick={() => toggleScreeningSeat(seat)}>
                      {seat}
                    </button>
                  })}
                  <span className="employee-seat-row__label">{row}</span>
                </div>
              })}
            </div>
            <WheelchairSpaces
              screening={selectedScreening}
              selected={seatChanges.map((change) => change.seatNumber)}
              canToggleTaken={selectedScreening.staffBlockedSeats}
              disabled={savingSeats}
              onToggle={toggleScreeningSeat} />
            <div className="employee-seat-legend">
              <span><i className="employee-seat-legend__swatch is-free" /> Free</span>
              <span><i className="employee-seat-legend__swatch is-taken" /> Taken</span>
              <span><i className="employee-seat-legend__swatch is-selected" /> Selected</span>
            </div>
            <p>Select the seats to change, then confirm. Seats with existing bookings cannot be changed.</p>
            <button className="employee-button employee-button--primary employee-seat-confirm"
              type="button" disabled={!seatChanges.length || savingSeats} onClick={confirmSeatChanges}>
              {savingSeats ? 'Saving…' : `Confirm${seatChanges.length ? ` (${seatChanges.length})` : ''}`}
            </button>
          </section>
        </>}
        {!selectedScreening && !selectedScreeningLoading && <>
          <label className="employee-search"><span>Search by movie, cinema, theater, or date</span>
            <input type="search" maxLength={255} value={lookupQuery}
              onChange={(event) => setLookupQuery(event.target.value)} />
          </label>
          {screeningsLoading ? <p role="status">Loading screenings…</p>
          : matchingScreenings.length ? <div className="employee-card-list">{matchingScreenings.map((screening) => <button
            className="employee-button employee-button--secondary employee-screening-card" key={screening.id}
            type="button" onClick={() => selectScreening(screening)}>
            {screening.posterUrl && <img className="employee-card__poster" src={screening.posterUrl} alt="" loading="lazy" />}
            <span className="employee-screening-card__details">
              <span className="employee-card__eyebrow">{screening.cinema} · {screening.auditorium}</span>
              <strong>{screening.title}</strong>
              <span>{formatScreeningDate(screening.date)}</span>
              <span>{screening.reservationCount} seats taken</span>
            </span>
            <span className="employee-screening-card__action">View seats</span>
          </button>)}</div>
            : <p>{screenings.length ? 'No screenings match your search.' : 'No upcoming screenings are available.'}</p>}
        </>}
      </section>}

      {view === 'password' && <section className="employee-panel" aria-labelledby="employee-password-title">
        <h2 id="employee-password-title">Change password</h2>
        <form className="employee-password-form" onSubmit={handlePasswordChange}>
          <label className="employee-search"><span>New password</span>
            <input type="password" autoComplete="new-password" value={password}
              onChange={(event) => setPassword(event.target.value)} />
          </label>
          <label className="employee-search"><span>Confirm new password</span>
            <input type="password" autoComplete="new-password" value={passwordConfirmation}
              onChange={(event) => setPasswordConfirmation(event.target.value)} />
          </label>
          <button className="employee-button employee-button--primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save password'}
          </button>
        </form>
      </section>}

      {(view === 'new-reservation' || view === 'new-ticket') && <ReservationForm
        api={employeeReservationFormApi}
        advanceReservation={view === 'new-reservation'}
        requestConfirmation={confirmReservation}
        onCancel={() => chooseView(view === 'new-reservation' ? 'reservations' : 'tickets')}
        onSaved={() => {
          setNotice(view === 'new-reservation' ? 'Reservation created.' : 'Unpaid booking created.')
          setReservationLoading(true)
          setView(view === 'new-reservation' ? 'reservations' : 'tickets')
          setRevision((value) => value + 1)
        }}
      />}
    </>}
  </main>
}
