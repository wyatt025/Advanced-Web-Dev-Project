import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { logout } from '../api/authApi.js'
import {
  cancelEmployeeReservation,
  blockEmployeeScreeningSeat,
  employeeReservationFormApi,
  getEmployeeReservations,
  getEmployeeScreening,
  getEmployeeScreenings,
  getEmployeeTickets,
  getEmployeeUser,
  getEmployeeUsers,
  markEmployeeReservationPaid,
  openEmployeeScreeningSeat,
} from '../api/employeeApi.js'
import ReservationForm from '../admin/components/ReservationForm.jsx'
import { paymentTotal } from '../admin/reservationPayment.js'
import { regularSeats } from '../utils/screeningAvailability.js'
import { formatScreeningDate } from '../utils/screeningDates.js'
import { summarizeReservationSeats } from '../utils/reservationDisplay.js'
import './EmployeeDashboard.css'

const menuItems = [
  ['reservations', 'Reservations'],
  ['users', 'Users'],
  ['tickets', 'Tickets'],
  ['screenings', 'Screenings'],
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
  const [tickets, setTickets] = useState([])
  const [ticketLoading, setTicketLoading] = useState(false)
  const [customers, setCustomers] = useState([])
  const [customerLoading, setCustomerLoading] = useState(false)
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [screenings, setScreenings] = useState([])
  const [screeningsLoading, setScreeningsLoading] = useState(false)
  const [selectedScreening, setSelectedScreening] = useState(null)
  const [selectedScreeningLoading, setSelectedScreeningLoading] = useState(false)
  const [busySeat, setBusySeat] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (view !== 'reservations') return undefined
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
    if (view !== 'tickets') return undefined
    let active = true
    getEmployeeTickets().then((items) => {
      if (!Array.isArray(items)) throw new Error('The server returned an invalid ticket list.')
      if (active) setTickets(items)
    }).catch((loadError) => {
      if (active) setError(loadError.message)
    }).finally(() => {
      if (active) setTicketLoading(false)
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
    setError('')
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

  async function toggleScreeningSeat(seatNumber) {
    if (!selectedScreening) return
    const employeeBlocked = selectedScreening.employeeBlockedSeats.includes(seatNumber)
    setBusySeat(seatNumber)
    setError('')
    setNotice('')
    try {
      if (employeeBlocked) {
        await openEmployeeScreeningSeat(selectedScreening.id, seatNumber)
        setNotice(`Seat ${seatNumber} is open.`)
      } else {
        await blockEmployeeScreeningSeat(selectedScreening.id, seatNumber)
        setNotice(`Seat ${seatNumber} is marked taken.`)
      }
      const updated = await getEmployeeScreening(selectedScreening.id)
      setSelectedScreening(updated)
      setScreenings((current) => current.map((item) => item.id === updated.id
        ? { ...item, reservationCount: updated.reservationCount }
        : item))
    } catch (seatError) {
      setError(seatError.message)
    } finally {
      setBusySeat(null)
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

  function showReservation(item) {
    return <article className="employee-card" key={`${item.kind}:${item.id}`}>
      <div className="employee-card__main">
        {item.posterUrl && <img className="employee-card__poster" src={item.posterUrl} alt="" loading="lazy" />}
        <div className="employee-card__details">
          <p className="employee-card__eyebrow">{item.kind === 'booking' ? `Booking ${item.id}` : `Ticket ${item.id}`}</p>
          <h3>{item.title}</h3>
          <p>{item.cinema} · {item.auditorium}</p>
          <p>{formatScreeningDate(item.screeningDate)}</p>
          <p>{item.customerName || 'Guest'} · {item.email || 'No email'} · Seats {summarizeReservationSeats(item.seats)}</p>
          <p className={`employee-status employee-status--${item.status}`}>{statusLabels[item.status] || item.status}</p>
        </div>
      </div>
      <div className="employee-card__actions">
        {item.status === 'unpaid' && <button className="employee-button employee-button--primary"
          type="button" onClick={() => handlePayment(item)}>Mark paid</button>}
        {item.status === 'unpaid' && <button className="employee-button employee-button--secondary"
          type="button" onClick={() => handleCancel(item)}>Cancel reservation</button>}
      </div>
    </article>
  }

  function confirmReservation(details) {
    if (window.confirm(`${details.title}\n${details.message || ''}`)) details.onConfirm()
  }

  function chooseView(nextView) {
    if (nextView === 'reservations') setReservationLoading(true)
    if (nextView === 'screenings') setScreeningsLoading(true)
    if (nextView === 'tickets') setTicketLoading(true)
    if (nextView === 'users') setCustomerLoading(true)
    setView(nextView)
    setError('')
    setNotice('')
    setLookupQuery('')
    setTickets([])
    setCustomers([])
    setSelectedCustomer(null)
    setSelectedScreening(null)
  }

  const searchText = lookupQuery.trim().toLocaleLowerCase()
  const matchingTickets = tickets.filter((ticket) => [
    ticket.id, ticket.email, ticket.customerName, ticket.customerPhone,
    ticket.title, ticket.cinema, ticket.auditorium, ticket.seats.join(' '),
  ].some((value) => String(value || '').toLocaleLowerCase().includes(searchText)))
  const matchingCustomers = customers.filter((customer) => [
    customer.username, customer.email, customer.phone,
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
        <h1>{menuItems.find(([key]) => key === view)?.[1] || 'New reservation'}</h1>
      </header>
      {error && <p className="employee-feedback" role="alert">{error}</p>}
      {notice && <p className="employee-feedback employee-feedback--success" role="status">{notice}</p>}

      {view === 'reservations' && <section className="employee-panel" aria-labelledby="employee-reservations-title">
        <div className="employee-panel__heading">
          <h2 id="employee-reservations-title">Manage reservations</h2>
          <button className="employee-button employee-button--primary" type="button"
            onClick={() => chooseView('new')}>New reservation</button>
        </div>
        {reservationLoading ? <p role="status">Loading reservations…</p>
          : reservationError ? <div><p role="alert">{reservationError}</p><button className="employee-button"
            type="button" onClick={() => setRevision((value) => value + 1)}>Retry</button></div>
            : reservations.length ? <div className="employee-card-list">{reservations.map(showReservation)}</div>
              : <p>No reservations yet.</p>}
      </section>}

      {view === 'tickets' && <section className="employee-panel" aria-labelledby="employee-tickets-title">
        <h2 id="employee-tickets-title">Tickets</h2>
        <label className="employee-search"><span>Search by ticket ID, customer, email, or movie</span>
          <input type="search" maxLength={255} value={lookupQuery}
            onChange={(event) => setLookupQuery(event.target.value)} />
        </label>
        {ticketLoading ? <p role="status">Loading tickets…</p>
          : matchingTickets.length ? <div className="employee-card-list">{matchingTickets.map(showReservation)}</div>
            : <p>{tickets.length ? 'No tickets match your search.' : 'No tickets found.'}</p>}
      </section>}

      {view === 'users' && <section className="employee-panel" aria-labelledby="employee-users-title">
        <h2 id="employee-users-title">Users</h2>
        <label className="employee-search"><span>Search by username, email, or phone</span>
          <input type="search" maxLength={255} value={lookupQuery}
            onChange={(event) => setLookupQuery(event.target.value)} />
        </label>
        {customerLoading ? <p role="status">Loading users…</p> : <div className="employee-customer-results">
          {matchingCustomers.length ? matchingCustomers.map((customer) => <button className="employee-button employee-button--secondary"
            type="button" key={customer.id} disabled={busy} onClick={() => selectCustomer(customer)}>
            {customer.username} · {customer.email || 'No email'}
          </button>) : <p>No users found.</p>}
        </div>}
        {selectedCustomer && <dl className="employee-customer-details">
          <div><dt>Username</dt><dd>{selectedCustomer.username}</dd></div>
          <div><dt>Email</dt><dd>{selectedCustomer.email || 'Not provided'}</dd></div>
          <div><dt>Phone</dt><dd>{selectedCustomer.phone || 'Not provided'}</dd></div>
          <div><dt>Customer since</dt><dd>{new Date(selectedCustomer.createdAt).toLocaleDateString()}</dd></div>
        </dl>}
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
                    const employeeBlocked = selectedScreening.employeeBlockedSeats.includes(seat)
                    const taken = selectedScreening.takenSeats.includes(seat)
                    return <button type="button" key={seat}
                      disabled={busySeat !== null || (taken && !employeeBlocked)}
                      className={`employee-seat${taken ? ' is-taken' : ''}${employeeBlocked ? ' is-employee-blocked' : ''}`}
                      aria-label={`Row ${row}, seat ${seat}${employeeBlocked ? ', blocked by employee' : taken ? ', reserved' : ', open'}`}
                      aria-pressed={employeeBlocked}
                      onClick={() => toggleScreeningSeat(seat)}>
                      {seat}
                    </button>
                  })}
                  <span className="employee-seat-row__label">{row}</span>
                </div>
              })}
            </div>
            <div className="employee-seat-legend">
              <span><i className="employee-seat-legend__swatch" /> Open</span>
              <span><i className="employee-seat-legend__swatch is-taken" /> Booked</span>
              <span><i className="employee-seat-legend__swatch is-employee-blocked" /> Staff-blocked (tap to reopen)</span>
            </div>
            <p>Tap an open seat to mark it taken, or a staff-blocked seat to reopen it. Customer bookings cannot be changed here.</p>
          </section>
        </>}
        {!selectedScreening && !selectedScreeningLoading && (screeningsLoading ? <p role="status">Loading screenings…</p>
          : screenings.length ? <div className="employee-card-list">{screenings.map((screening) => <button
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
            : <p>No upcoming screenings are available.</p>)}
      </section>}

      {view === 'new' && <ReservationForm
        api={employeeReservationFormApi}
        requestConfirmation={confirmReservation}
        onCancel={() => chooseView('reservations')}
        onSaved={() => {
          setNotice('Reservation created.')
          setReservationLoading(true)
          setView('reservations')
          setRevision((value) => value + 1)
        }}
      />}
    </>}
  </main>
}
