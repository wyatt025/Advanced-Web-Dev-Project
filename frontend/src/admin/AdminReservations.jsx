import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  getAdminReservations, deleteAdminReservation, markAdminReservationPaid, updateAdminTicketTypes,
} from '../api/adminApi.js'
import { formatScreeningDate } from '../utils/screeningDates.js'
import { formatSeat } from '../utils/screeningAvailability.js'
import ReservationForm from './components/ReservationForm.jsx'
import ReservationTicketTypes from '../components/ReservationTicketTypes.jsx'
import { summarizeReservationSeats } from '../utils/reservationDisplay.js'
import { paymentLoyaltyRewards, paymentTotal } from './reservationPayment.js'
import '../pages/TicketPage.css'

const statusLabels = {
  pending_payment: 'Pending payment', paid: 'Paid', unpaid: 'Unpaid',
  expired: 'Expired', cancelled: 'Cancelled',
}

export function displayReservationStatus(item) {
  if (item.advanceReservation) {
    if (item.status === 'paid') return 'Paid reservation'
    if (item.status === 'expired') return 'Expired reservation'
  }
  return statusLabels[item.status] || item.status
}

export function ReservationStatusFilter({ purchases, status, onChange }) {
  return <div className="admin-movies__filters"><label className="admin-field">Status<select value={status} onChange={(event) => onChange(event.target.value)}><option value="">All statuses</option>{purchases && Object.entries(statusLabels).map(([value, label]) => <option value={value} key={value}>{value === 'unpaid' ? 'Unpaid (all bookings)' : label}</option>)}<option value="reservation:unpaid">{purchases ? 'Unpaid reservations' : 'Unpaid'}</option><option value="reservation:paid">Paid reservation</option><option value="reservation:expired">Expired reservation</option></select></label></div>
}

export default function AdminReservations({ requestConfirmation, purchases = false }) {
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
      if (active) {
        setBookings(items)
        setSelected((previous) => previous
          ? items.find((item) => item.id === previous.id && item.kind === previous.kind) || previous
          : null)
        setError('')
      }
    }).catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [revision])

  useEffect(() => {
    const now = Date.now()
    const deadlines = bookings
      .filter((item) => item.advanceReservation && item.status === 'unpaid')
      .map((item) => Date.parse(item.deadline))
      .filter((deadline) => Number.isFinite(deadline) && deadline > now)
    if (!deadlines.length) return undefined
    const delay = Math.min(Math.min(...deadlines) - now + 1000, 2147483647)
    const timer = setTimeout(() => setRevision((value) => value + 1), delay)
    return () => clearTimeout(timer)
  }, [bookings])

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
  const heading = purchases ? 'Ticket Purchases' : 'Reservations'
  const filtered = bookings.filter((item) => {
    const text = query.trim().toLocaleLowerCase()
    const statusMatches = !status || (status.startsWith('reservation:')
      ? item.advanceReservation && item.status === status.slice('reservation:'.length)
      : item.status === status)
    return (purchases || item.advanceReservation) && (!screeningFilter || item.screeningId === screeningFilter.id) && statusMatches &&
      [item.customerName, item.email, item.title, item.cinema, formatScreeningDate(item.screeningDate)].some((value) => String(value || '').toLocaleLowerCase().includes(text))
  })

  return <>
    {error && <p className="admin-feedback" role="alert">{error}</p>}
    {notice && <p className="admin-feedback" role="status">{notice}</p>}
    {section === 'list' && <section className="admin-panel admin-movies admin-screenings">
      <h1>{heading}</h1>
      <div className="admin-movies__toolbar">
        <label className="admin-field"><span className="admin-visually-hidden">Search reservations</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Email, name, movie or date..." /></label>
        <button type="button" className="admin-action admin-action--neutral" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filters</button>
        <button type="button" className="admin-action admin-action--green" onClick={() => { setNotice(''); setError(''); setSection('add') }}>{purchases ? 'Add unpaid booking' : 'Add reservation'}</button>
      </div>
      {showFilters && <ReservationStatusFilter purchases={purchases} status={status} onChange={setStatus} />}
      {screeningFilter && <p>Showing reservations for {screeningFilter.title}. <button type="button" className="admin-action admin-action--neutral" onClick={() => setScreeningFilter(null)}>Clear screening filter</button></p>}
      {loading ? <p role="status">Loading reservations...</p> : error ? <button className="admin-action admin-action--gold" onClick={refresh}>Retry</button> : filtered.length === 0 ? <p>No reservations match your search.</p> :
        <ul className="admin-movies__list">{filtered.map((item) => <li className="admin-movies__row admin-reservation-row" key={`${item.kind}:${item.id}`}>
          <span>{item.cinema} - {item.auditorium}</span>
          <div className="admin-movies__details"><strong>{item.customerName || 'Name unavailable'}</strong><span className="admin-reservation-email">{item.email || 'Email unavailable'}</span></div>
          <div className="admin-movies__details"><strong>{item.title}</strong><span>{formatScreeningDate(item.screeningDate)}</span></div>
          <span>Seats: {summarizeReservationSeats(item.seats, item)}</span>
          <span className={`admin-reservation-status admin-reservation-status--${item.status}${item.advanceReservation && item.status === 'unpaid' ? ' admin-reservation-status--reservation-pending' : ''}`}>{displayReservationStatus(item)}</span>
          <div className="admin-movies__actions"><button type="button" className="admin-action admin-action--gold" onClick={() => { setSelected(item); setError(''); setSection('details') }}>Details</button>{item.status === 'unpaid' && <button type="button" className="admin-action admin-action--green" onClick={() => requestPayment(item)}>Mark paid</button>}<button type="button" className="admin-action admin-action--red" disabled={item.status === 'pending_payment'} title={item.status === 'pending_payment' ? 'Pending-payment bookings cannot be deleted while checkout may be active.' : undefined} onClick={() => requestDelete(item)}>Delete</button></div>
        </li>)}</ul>}
    </section>}
    {section === 'details' && selected && <section className="admin-panel">
      <div className="admin-detail-toolbar"><button className="admin-action admin-action--gold" onClick={() => setSection('list')}>Back to {heading.toLowerCase()}</button><div className="admin-detail-toolbar__actions">{selected.status === 'unpaid' && <button type="button" className="admin-action admin-action--green" onClick={() => requestPayment(selected)}>Mark paid</button>}<button className="admin-action admin-action--red" disabled={selected.status === 'pending_payment'} title={selected.status === 'pending_payment' ? 'Pending-payment bookings cannot be deleted while checkout may be active.' : undefined} onClick={() => requestDelete(selected)}>Delete</button></div></div>
      <h1>{selected.advanceReservation ? 'Reservation details' : 'Booking details'}</h1>
      <p><strong>Customer:</strong> {selected.customerName || 'Name unavailable'}</p>
      <p><strong>Email:</strong> {selected.email || 'Unavailable'}</p>
      <p><strong>Phone:</strong> {selected.customerPhone || 'Unavailable'}</p>
      <p><strong>Movie:</strong> {selected.title}</p>
      <p><strong>Screening:</strong> {formatScreeningDate(selected.screeningDate)} — {selected.auditorium}, {selected.cinema}</p>
      <p><strong>Seats:</strong> {selected.seats.map((seat) => formatSeat(seat, selected)).join(', ') || 'None'}</p>
      {selected.status === 'unpaid' && selected.kind === 'booking' && <ReservationTicketTypes key={selected.id} reservation={selected}
        onSave={async (id, childSeatIds) => {
          await updateAdminTicketTypes(id, childSeatIds)
          setSelected((item) => ({ ...item, childSeatIds }))
          setBookings((items) => items.map((item) => item.id === id && item.kind === 'booking' ? { ...item, childSeatIds } : item))
        }} />}
      <p><strong>Status:</strong> {displayReservationStatus(selected)}</p>
      {selected.userId && selected.status === 'unpaid' && <p>{paymentLoyaltyRewards(selected) > 0
        ? `50% loyalty discount applies to ${paymentLoyaltyRewards(selected)} ticket(s).`
        : `The next loyalty discount is earned after ${10 - selected.loyaltyPaidTickets} more paid ticket(s).`}</p>}
      {selected.loyaltyPendingBookingId && <p role="alert">Resolve the customer’s current checkout before recording payment.</p>}
      {selected.advanceReservation && <p><strong>Payment deadline:</strong> {formatScreeningDate(selected.deadline)}</p>}
      {selected.status === 'unpaid' && <p><strong>Current total:</strong> {paymentTotal(selected) === null ? 'Unavailable' : `€${(paymentTotal(selected) / 100).toFixed(2)}`}</p>}
    </section>}
    {section === 'add' && <ReservationForm advanceReservation={!purchases} requestConfirmation={requestConfirmation} onCancel={() => requestConfirmation({ kind: 'cancel', title: 'Discard your changes?', onConfirm: () => { setError(''); setSection('list') } })} onSaved={() => { setNotice('Unpaid reservation created.'); setSection('list'); refresh() }} />}
  </>
}
