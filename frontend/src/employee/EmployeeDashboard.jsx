import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { logout } from '../api/authApi.js'
import {
  cancelEmployeeReservation,
  employeeReservationFormApi,
  getEmployeeReservations,
  getEmployeeScreenings,
  getEmployeeUser,
  markEmployeeReservationPaid,
  searchEmployeeTickets,
  searchEmployeeUsers,
} from '../api/employeeApi.js'
import ReservationForm from '../admin/components/ReservationForm.jsx'
import { paymentTotal } from '../admin/reservationPayment.js'
import { formatScreeningDate } from '../utils/screeningDates.js'
import { summarizeReservationSeats } from '../utils/reservationDisplay.js'
import './EmployeeDashboard.css'

const menuItems = [
  ['reservations', 'Reservations'],
  ['users', 'Users'],
  ['tickets', 'Tickets'],
  ['movies', 'Movies'],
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
  const [tickets, setTickets] = useState(null)
  const [customers, setCustomers] = useState(null)
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [screenings, setScreenings] = useState([])
  const [screeningsLoading, setScreeningsLoading] = useState(false)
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
    if (view !== 'movies') return undefined
    let active = true
    getEmployeeScreenings().then((items) => {
      if (!Array.isArray(items)) throw new Error('The server returned an invalid movie list.')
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

  async function runTicketLookup(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      setTickets(await searchEmployeeTickets(lookupQuery.trim()))
    } catch (lookupError) {
      setError(lookupError.message)
    } finally {
      setBusy(false)
    }
  }

  async function runCustomerLookup(event) {
    event.preventDefault()
    setError('')
    setCustomers(null)
    setSelectedCustomer(null)
    setBusy(true)
    try {
      setCustomers(await searchEmployeeUsers(lookupQuery.trim()))
    } catch (lookupError) {
      setError(lookupError.message)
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
        <p className="employee-card__eyebrow">{item.cinema} · {item.auditorium}</p>
        <h3>{item.title}</h3>
        <p>{formatScreeningDate(item.screeningDate)}</p>
        <p>{item.customerName || 'Guest'} · {item.email || 'No email'} · Seats {summarizeReservationSeats(item.seats)}</p>
        <p className={`employee-status employee-status--${item.status}`}>{statusLabels[item.status] || item.status}</p>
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
    if (nextView === 'movies') setScreeningsLoading(true)
    setView(nextView)
    setError('')
    setNotice('')
    setLookupQuery('')
    setTickets(null)
    setCustomers(null)
    setSelectedCustomer(null)
  }

  return <main className="employee-desk">
    {view === 'home' ? <>
      <header className="employee-desk__header">
        <div>
          <p className="employee-desk__eyebrow">Cinema team</p>
          <h1>Employee desk</h1>
        </div>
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
          onClick={() => chooseView('home')}>Back to employee desk</button>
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
        <h2 id="employee-tickets-title">Look up tickets</h2>
        <form className="employee-lookup" onSubmit={runTicketLookup}>
          <label className="employee-search"><span>Ticket ID, customer name, or email</span>
            <input required minLength={2} maxLength={255} value={lookupQuery}
              onChange={(event) => setLookupQuery(event.target.value)} />
          </label>
          <button className="employee-button employee-button--primary" disabled={busy} type="submit">
            {busy ? 'Looking up…' : 'Find tickets'}
          </button>
        </form>
        {tickets && (tickets.length ? <div className="employee-card-list">{tickets.map(showReservation)}</div>
          : <p>No tickets or reservations found.</p>)}
      </section>}

      {view === 'users' && <section className="employee-panel" aria-labelledby="employee-users-title">
        <h2 id="employee-users-title">Look up users</h2>
        <form className="employee-lookup" onSubmit={runCustomerLookup}>
          <label className="employee-search"><span>Username or email</span>
            <input required minLength={2} maxLength={255} value={lookupQuery}
              onChange={(event) => setLookupQuery(event.target.value)} />
          </label>
          <button className="employee-button employee-button--primary" disabled={busy} type="submit">
            {busy ? 'Looking up…' : 'Find users'}
          </button>
        </form>
        {customers && <div className="employee-customer-results">
          {customers.length ? customers.map((customer) => <button className="employee-button employee-button--secondary"
            type="button" key={customer.id} disabled={busy} onClick={() => selectCustomer(customer)}>
            {customer.name} · {customer.email || 'No email'}
          </button>) : <p>No users found.</p>}
        </div>}
        {selectedCustomer && <dl className="employee-customer-details">
          <div><dt>Username</dt><dd>{selectedCustomer.username}</dd></div>
          <div><dt>Email</dt><dd>{selectedCustomer.email || 'Not provided'}</dd></div>
          <div><dt>Phone</dt><dd>{selectedCustomer.phone || 'Not provided'}</dd></div>
          <div><dt>Customer since</dt><dd>{new Date(selectedCustomer.createdAt).toLocaleDateString()}</dd></div>
        </dl>}
      </section>}

      {view === 'movies' && <section className="employee-panel" aria-labelledby="employee-movies-title">
        <h2 id="employee-movies-title">Upcoming movies and screenings</h2>
        {screeningsLoading ? <p role="status">Loading movies…</p>
          : screenings.length ? <div className="employee-card-list">{screenings.map((screening) => <article
            className="employee-card employee-movie-card" key={screening.id}>
            <div>
              <p className="employee-card__eyebrow">{screening.cinema} · {screening.auditorium}</p>
              <h3>{screening.title}</h3>
              <p>{formatScreeningDate(screening.date)}</p>
            </div>
          </article>)}</div>
            : <p>No upcoming screenings are available.</p>}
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
