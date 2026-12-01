import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  getAdminReservations, deleteAdminReservation, markAdminReservationPaid,
} from '../api/adminApi.js'
import { formatScreeningDate } from '../utils/screeningDates.js'
import ReservationForm from './components/ReservationForm.jsx'
import { summarizeReservationSeats } from '../utils/reservationDisplay.js'
import { paymentTotal } from './reservationPayment.js'
import '../pages/TicketPage.css'

const statusLabels = {
  pending_payment: 'Pending payment', paid: 'Paid', unpaid: 'Unpaid',
  expired: 'Expired', cancelled: 'Cancelled',
}

export default function AdminReservations({ requestConfirmation }) {
  const { state: navigationState } = useLocation()
  const [screeningFilter, setScreeningFilter] = useState(() => navigationState?.screeningId ? { id: navigationState.screeningId, title: navigationState.screeningTitle } : null)
  const [bookings, setBookings] = useState([])
  const [section, setSection] = useState('list')
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    getAdminReservations().then((items) => {
      if (!Array.isArray(items)) throw new Error('Invalid reservation list.')
      if (active) { setBookings(items); setError('') }
    }).catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [revision])

  function refresh() { setLoading(true); setRevision((value) => value + 1) }
  function requestDelete(booking) {
    requestConfirmation({
      kind: 'delete', title: `Delete reservation for ${booking.customerName || booking.email || 'this customer'}?`,
      message: 'Deleting this reservation releases its seats. Paid bookings are not automatically refunded, and customers are not notified.',
      onConfirm: async () => {
        setError('')
        try {
          await deleteAdminReservation(booking)
          setNotice('Reservation deleted.'); setSelected(null); setSection('list'); refresh()
        } catch (deleteError) { setError(deleteError.message) }
      },
    })
  }
  function requestPayment(booking) {
    const total = paymentTotal(booking)
    if (total === null) {
      setError('The current ticket price or seat count is invalid. Reload and review the reservation.')
      return
    }
    requestConfirmation({
      kind: 'confirm', title: 'Mark this reservation as paid?',
      message: `Confirm that €${(total / 100).toFixed(2)} has been collected at the cinema. This does not process a payment or notify the customer.`,
      onConfirm: async () => {
        setError('')
        try {
          await markAdminReservationPaid(booking, total)
          setNotice('In-person payment recorded.'); setSelected(null); setSection('list'); refresh()
        } catch (paymentError) { setError(paymentError.message) }
      },
    })
  }
  const filtered = bookings.filter((item) => {
    const text = query.trim().toLocaleLowerCase()
    return (!screeningFilter || item.screeningId === screeningFilter.id) && (!status || item.status === status) &&
      [item.customerName, item.email, item.title, item.cinema, formatScreeningDate(item.screeningDate)].some((value) => String(value || '').toLocaleLowerCase().includes(text))
  })

  return <>
    {error && <p className="admin-feedback" role="alert">{error}</p>}
    {notice && <p className="admin-feedback" role="status">{notice}</p>}
    {section === 'list' && <section className="admin-panel admin-movies admin-screenings">
      <h1>Reservations</h1>
      <div className="admin-movies__toolbar">
        <label className="admin-field"><span className="admin-visually-hidden">Search reservations</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Email, name, movie or date..." /></label>
        <button type="button" className="admin-action admin-action--neutral" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filters</button>
        <button type="button" className="admin-action admin-action--green" onClick={() => { setNotice(''); setError(''); setSection('add') }}>Add reservation</button>
      </div>
      {showFilters && <div className="admin-movies__filters"><label className="admin-field">Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option>{Object.entries(statusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label></div>}
      {screeningFilter && <p>Showing reservations for {screeningFilter.title}. <button type="button" className="admin-action admin-action--neutral" onClick={() => setScreeningFilter(null)}>Clear screening filter</button></p>}
      {loading ? <p role="status">Loading reservations...</p> : error ? <button className="admin-action admin-action--gold" onClick={refresh}>Retry</button> : filtered.length === 0 ? <p>No reservations match your search.</p> :
        <ul className="admin-movies__list">{filtered.map((item) => <li className="admin-movies__row admin-reservation-row" key={`${item.kind}:${item.id}`}>
          <span>{item.cinema} - {item.auditorium}</span>
          <div className="admin-movies__details"><strong>{item.customerName || 'Name unavailable'}</strong><span className="admin-reservation-email">{item.email || 'Email unavailable'}</span></div>
          <div className="admin-movies__details"><strong>{item.title}</strong><span>{formatScreeningDate(item.screeningDate)}</span></div>
          <span>Seats: {summarizeReservationSeats(item.seats)}</span>
          <span className={`admin-reservation-status admin-reservation-status--${item.status}`}>{statusLabels[item.status] || item.status}</span>
          <div className="admin-movies__actions"><button type="button" className="admin-action admin-action--gold" onClick={() => { setSelected(item); setError(''); setSection('details') }}>Details</button>{item.status === 'unpaid' && <button type="button" className="admin-action admin-action--green" onClick={() => requestPayment(item)}>Mark paid</button>}<button type="button" className="admin-action admin-action--red" disabled={item.status === 'pending_payment'} title={item.status === 'pending_payment' ? 'Pending-payment bookings cannot be deleted while checkout may be active.' : undefined} onClick={() => requestDelete(item)}>Delete</button></div>
        </li>)}</ul>}
    </section>}
    {section === 'details' && selected && <section className="admin-panel">
      <div className="admin-detail-toolbar"><button className="admin-action admin-action--gold" onClick={() => setSection('list')}>Back to reservations</button><div className="admin-detail-toolbar__actions">{selected.status === 'unpaid' && <button type="button" className="admin-action admin-action--green" onClick={() => requestPayment(selected)}>Mark paid</button>}<button className="admin-action admin-action--red" disabled={selected.status === 'pending_payment'} title={selected.status === 'pending_payment' ? 'Pending-payment bookings cannot be deleted while checkout may be active.' : undefined} onClick={() => requestDelete(selected)}>Delete</button></div></div>
      <h1>Reservation details</h1>
      <p><strong>Customer:</strong> {selected.customerName || 'Name unavailable'}</p>
      <p><strong>Email:</strong> {selected.email || 'Unavailable'}</p>
      <p><strong>Phone:</strong> {selected.customerPhone || 'Unavailable'}</p>
      <p><strong>Movie:</strong> {selected.title}</p>
      <p><strong>Screening:</strong> {formatScreeningDate(selected.screeningDate)} — {selected.auditorium}, {selected.cinema}</p>
      <p><strong>Seats:</strong> {selected.seats.join(', ') || 'None'}</p>
      <p><strong>Status:</strong> {statusLabels[selected.status] || selected.status}</p>
      {selected.status === 'unpaid' && <p><strong>Current total:</strong> {paymentTotal(selected) === null ? 'Unavailable' : `€${(paymentTotal(selected) / 100).toFixed(2)}`}</p>}
    </section>}
    {section === 'add' && <ReservationForm requestConfirmation={requestConfirmation} onCancel={() => requestConfirmation({ kind: 'cancel', title: 'Discard your changes?', onConfirm: () => { setError(''); setSection('list') } })} onSaved={() => { setNotice('Unpaid reservation created.'); setSection('list'); refresh() }} />}
  </>
}
