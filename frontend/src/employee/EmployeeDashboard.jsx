import { useEffect, useMemo, useState } from 'react'
import {
  cancelEmployeeReservation,
  employeeReservationFormApi,
  getEmployeeReservations,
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

const views = [
  ['reservations', 'Reservations'],
  ['tickets', 'Find tickets'],
  ['customers', 'Find customers'],
  ['new', 'New reservation'],
]

const statusLabels = {
  pending_payment: 'Checkout in progress',
  paid: 'Paid',
  unpaid: 'Unpaid',
  expired: 'Expired',
  cancelled: 'Cancelled',
}

export default function EmployeeDashboard() {
  const [view, setView] = useState('reservations')
  const [reservations, setReservations] = useState([])
  const [reservationQuery, setReservationQuery] = useState('')
  const [reservationLoading, setReservationLoading] = useState(true)
  const [reservationError, setReservationError] = useState('')
  const [revision, setRevision] = useState(0)
  const [lookupQuery, setLookupQuery] = useState('')
  const [lookupResults, setLookupResults] = useState(null)
  const [lookupLoading, setLookupLoading] = useState(false)
  const [customerResults, setCustomerResults] = useState(null)
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [customerLoading, setCustomerLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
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
  }, [revision])

  const filteredReservations = useMemo(() => {
    const query = reservationQuery.trim().toLocaleLowerCase()
    if (!query) return reservations
    return reservations.filter((item) => [
      item.id, item.email, item.customerName, item.customerPhone, item.title,
      item.cinema, item.auditorium, item.seats.join(' '),
    ].some((value) => String(value || '').toLocaleLowerCase().includes(query)))
  }, [reservations, reservationQuery])

  async function runTicketLookup(event) {
    event.preventDefault()
    setError('')
    setLookupLoading(true)
    try {
      const results = await searchEmployeeTickets(lookupQuery.trim())
      setLookupResults(results)
    } catch (lookupError) {
      setError(lookupError.message)
    } finally {
      setLookupLoading(false)
    }
  }

  async function runCustomerLookup(event) {
    event.preventDefault()
    setError('')
    setSelectedCustomer(null)
    setCustomerResults(null)
    setCustomerLoading(true)
    try {
      setCustomerResults(await searchEmployeeUsers(lookupQuery.trim()))
    } catch (lookupError) {
      setError(lookupError.message)
    } finally {
      setCustomerLoading(false)
    }
  }

  async function selectCustomer(customer) {
    setError('')
    setCustomerLoading(true)
    try {
      setSelectedCustomer(await getEmployeeUser(customer.id))
    } catch (lookupError) {
      setError(lookupError.message)
    } finally {
      setCustomerLoading(false)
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
    try {
      await markEmployeeReservationPaid(item, total)
      setNotice('In-person payment recorded.')
      setRevision((value) => value + 1)
    } catch (actionError) {
      setError(actionError.message)
    }
  }

  async function handleCancel(item) {
    if (!window.confirm('Cancel this unpaid reservation and release its seats?')) return
    setError('')
    try {
      await cancelEmployeeReservation(item)
      setNotice('Reservation cancelled.')
      setRevision((value) => value + 1)
    } catch (actionError) {
      setError(actionError.message)
    }
  }

  function showReservation(item) {
    return <article className="employee-card" key={`${item.kind}:${item.id}`}>
      <div className="employee-card__main">
        <p className="employee-card__eyebrow">{item.cinema} · {item.auditorium}</p>
        <h2>{item.title}</h2>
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

  return <main className="employee-desk">
    <header className="employee-desk__header">
      <p className="employee-desk__eyebrow">Cinema team</p>
      <h1>Employee desk</h1>
      <p>Quick tools for reservations, tickets, and customer information.</p>
    </header>

    <nav className="employee-actions" aria-label="Employee tools">
      {views.map(([key, label]) => <button key={key} type="button"
        className={`employee-button employee-actions__button${view === key ? ' is-active' : ''}`}
        aria-pressed={view === key} onClick={() => { setView(key); setError(''); setNotice('') }}>
        {label}
      </button>)}
    </nav>

    {error && <p className="employee-feedback" role="alert">{error}</p>}
    {notice && <p className="employee-feedback employee-feedback--success" role="status">{notice}</p>}

    {view === 'reservations' && <section className="employee-panel" aria-labelledby="employee-reservations-title">
      <div className="employee-panel__heading">
        <h2 id="employee-reservations-title">Manage reservations</h2>
        <label className="employee-search">
          <span>Search reservations</span>
          <input type="search" value={reservationQuery}
            onChange={(event) => setReservationQuery(event.target.value)}
            placeholder="Name, email, ticket or movie" />
        </label>
      </div>
      {reservationLoading ? <p role="status">Loading reservations…</p>
        : reservationError ? <div><p role="alert">{reservationError}</p><button className="employee-button"
          type="button" onClick={() => { setReservationLoading(true); setRevision((value) => value + 1) }}>Retry</button></div>
          : filteredReservations.length ? <div className="employee-card-list">{filteredReservations.map(showReservation)}</div>
            : <p>No reservations match your search.</p>}
    </section>}

    {view === 'tickets' && <section className="employee-panel" aria-labelledby="employee-tickets-title">
      <h2 id="employee-tickets-title">Find a ticket</h2>
      <form className="employee-lookup" onSubmit={runTicketLookup}>
        <label className="employee-search"><span>Ticket ID, customer name, or email</span>
          <input required minLength={2} maxLength={255} value={lookupQuery}
            onChange={(event) => setLookupQuery(event.target.value)} />
        </label>
        <button className="employee-button employee-button--primary" disabled={lookupLoading} type="submit">
          {lookupLoading ? 'Searching…' : 'Find tickets'}
        </button>
      </form>
      {lookupResults && (lookupResults.length ? <div className="employee-card-list">{lookupResults.map(showReservation)}</div>
        : <p>No tickets or reservations found.</p>)}
    </section>}

    {view === 'customers' && <section className="employee-panel" aria-labelledby="employee-customers-title">
      <h2 id="employee-customers-title">Find customer information</h2>
      <form className="employee-lookup" onSubmit={runCustomerLookup}>
        <label className="employee-search"><span>Customer username or email</span>
          <input required minLength={2} maxLength={255} value={lookupQuery}
            onChange={(event) => setLookupQuery(event.target.value)} />
        </label>
        <button className="employee-button employee-button--primary" disabled={customerLoading} type="submit">
          {customerLoading ? 'Searching…' : 'Find customers'}
        </button>
      </form>
      {customerResults && <div className="employee-customer-results">
        {customerResults.length ? customerResults.map((customer) => <button className="employee-button employee-button--secondary"
          type="button" key={customer.id} onClick={() => selectCustomer(customer)}>
          {customer.name} · {customer.email || 'No email'}
        </button>) : <p>No registered customers found.</p>}
      </div>}
      {customerLoading && <p role="status">Loading customer details…</p>}
      {selectedCustomer && <dl className="employee-customer-details">
        <div><dt>Username</dt><dd>{selectedCustomer.username}</dd></div>
        <div><dt>Email</dt><dd>{selectedCustomer.email || 'Not provided'}</dd></div>
        <div><dt>Phone</dt><dd>{selectedCustomer.phone || 'Not provided'}</dd></div>
        <div><dt>Customer since</dt><dd>{new Date(selectedCustomer.createdAt).toLocaleDateString()}</dd></div>
      </dl>}
    </section>}

    {view === 'new' && <ReservationForm
      api={employeeReservationFormApi}
      requestConfirmation={confirmReservation}
      onCancel={() => setView('reservations')}
      onSaved={() => {
        setNotice('Reservation created.')
        setView('reservations')
        setReservationLoading(true)
        setRevision((value) => value + 1)
      }}
    />}
  </main>
}
