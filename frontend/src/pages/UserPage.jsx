import { useEffect, useState } from 'react'
import { getRegisteredProfile } from '../api/authApi.js'
import {
  getReservations,
  cancelReservation,
  getReservationCheckoutAvailability,
  startReservationCheckout,
  cancelReservationCheckout,
  updateReservationTicketTypes,
} from '../api/reservationApi.js'
import { formatScreeningDate } from '../utils/screeningDates.js'
import { requiresAgeId } from '../utils/ageRating.js'
import AgeIdNotice from '../components/AgeIdNotice.jsx'
import ReservationTicketTypes from '../components/ReservationTicketTypes.jsx'
import LoyaltyProgress from '../components/LoyaltyProgress.jsx'
import { formatSeat } from '../utils/screeningAvailability.js'
import './UserPage.css'

function ticketReceiptText(ticket) {
  return [
    'Rio Cinema Ticket Receipt',
    '',
    `Reference: ${ticket.id}`,
    `Movie: ${ticket.movieTitle}`,
    `Screening: ${formatScreeningDate(ticket.screeningDate)}`,
    `Cinema: ${ticket.cinemaName}`,
    `Auditorium: ${ticket.auditoriumName}`,
    `Seats: ${ticket.seatIds.map((seat) => formatSeat(seat, ticket)).join(', ')}`,
    `Paid: €${(ticket.totalAmountCents / 100).toFixed(2)}`,
    ...(requiresAgeId(ticket.movieRating)
      ? [`Age rating ${ticket.movieRating}: Please bring ID to verify your age.`] : []),
  ].join('\n')
}

function UserPage() {
  const [profile, setProfile] = useState(null)
  const [profileRevision, setProfileRevision] = useState(0)
  const [error, setError] = useState('')
  const [reservations, setReservations] = useState(null)
  const [reservationError, setReservationError] = useState('')
  const [reservationRevision, setReservationRevision] = useState(0)
  const [cancelling, setCancelling] = useState('')
  const [checkoutEnabled, setCheckoutEnabled] = useState(false)
  const [checkoutAvailabilityError, setCheckoutAvailabilityError] = useState('')
  const [paymentAction, setPaymentAction] = useState('')
  const [paymentError, setPaymentError] = useState('')
  const [paymentNotice, setPaymentNotice] = useState('')
  const [ticketNotice, setTicketNotice] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    getRegisteredProfile(controller.signal)
      .then(setProfile)
      .catch((loadError) => {
        if (!controller.signal.aborted) {
          setError(loadError.message || 'Could not load your account details.')
        }
      })
    return () => controller.abort()
  }, [profileRevision])

  useEffect(() => {
    const controller = new AbortController()
    getReservations(controller.signal).then((items) => {
      if (!Array.isArray(items)) throw new Error('Invalid reservation list.')
      setReservations(items)
      setReservationError('')
    }).catch((loadError) => {
      if (!controller.signal.aborted) setReservationError(loadError.message)
    })
    return () => controller.abort()
  }, [reservationRevision])

  useEffect(() => {
    const controller = new AbortController()
    getReservationCheckoutAvailability(controller.signal).then((result) => {
      if (typeof result.enabled !== 'boolean') throw new Error('Invalid checkout availability.')
      setCheckoutEnabled(result.enabled)
      setCheckoutAvailabilityError('')
    }).catch((loadError) => {
      if (!controller.signal.aborted) setCheckoutAvailabilityError(loadError.message)
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const now = Date.now()
    const deadlines = (reservations || [])
      .filter((reservation) => reservation.status === 'unpaid')
      .map((reservation) => Date.parse(reservation.deadline))
      .filter((deadline) => Number.isFinite(deadline) && deadline > now)
    if (!deadlines.length) return undefined
    const timer = setTimeout(() => setReservationRevision((value) => value + 1),
      Math.min(Math.min(...deadlines) - now + 1000, 2147483647))
    return () => clearTimeout(timer)
  }, [reservations])

  async function handleCancel(id) {
    if (!window.confirm('Cancel this reservation and release its seats?')) return
    setCancelling(id)
    setReservationError('')
    try {
      await cancelReservation(id)
      setReservationRevision((value) => value + 1)
    } catch (cancelError) {
      setReservationError(cancelError.message)
    } finally {
      setCancelling('')
    }
  }
  async function handlePayment(id) {
    setPaymentAction(id)
    setPaymentError('')
    setPaymentNotice('')
    try {
      const result = await startReservationCheckout(id)
      if (typeof result.url !== 'string' || !result.url) throw new Error('Checkout did not return a payment link.')
      window.location.assign(result.url)
    } catch (error) {
      setPaymentError(error.message)
      setReservationRevision((value) => value + 1)
      setPaymentAction('')
    }
  }
  async function handleCancelPayment(id) {
    if (!window.confirm('Cancel the online payment attempt? Your reservation will remain active if its deadline has not passed.')) return
    setPaymentAction(id)
    setPaymentError('')
    setPaymentNotice('')
    try {
      const result = await cancelReservationCheckout(id)
      if (result.outcome === 'paid') {
        setPaymentNotice('Payment was already completed. Your tickets are available in My tickets.')
        setProfileRevision((value) => value + 1)
      } else {
        setPaymentNotice('The payment attempt was cancelled.')
      }
      setReservationRevision((value) => value + 1)
    } catch (error) {
      setPaymentError(error.message)
      setReservationRevision((value) => value + 1)
    } finally {
      setPaymentAction('')
    }
  }
  function handlePrintTicket() {
    window.print()
  }

  function handleDownloadTicket(ticket) {
    const blob = new Blob([ticketReceiptText(ticket)], { type: 'text/plain;charset=utf-8' })
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = `rio-ticket-${ticket.id}.txt`
    document.body.append(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(href)
    setTicketNotice('Ticket receipt downloaded.')
  }

  return (
    <main className="user-page">
      <header className="user-page__heading">
        <p>Account</p>
        <h1>My account</h1>
      </header>

      <section className="user-panel" aria-labelledby="user-username-title">
        <h2 id="user-username-title">Username</h2>
        {error ? (
          <p role="alert">{error}</p>
        ) : profile ? (
          <p className="user-page__email">{profile.username}</p>
        ) : (
          <p role="status">Loading account...</p>
        )}
      </section>
      {profile && !error && (
        <>
          <section className="user-panel" aria-labelledby="user-email-title">
            <h2 id="user-email-title">Email</h2>
            <p className="user-page__email">{profile.email || 'No email is linked to this account.'}</p>
          </section>
          <LoyaltyProgress loyalty={profile.loyalty} />
          <section className="user-panel" aria-labelledby="user-tickets-title">
            <div className="user-panel__heading">
              <h2 id="user-tickets-title">My tickets</h2>
              <p>You can print or download a receipt. Ticket purchases are non-refundable.</p>
            </div>
            {ticketNotice && <p role="status">{ticketNotice}</p>}
            {profile.tickets.length === 0 ? (
              <p className="user-page__placeholder">You have no purchased tickets yet.</p>
            ) : (
              <div className="user-ticket-list">
                {profile.tickets.map((ticket) => (
                  <article className="user-ticket" key={ticket.id}>
                    <div className="user-ticket__movie">
                      <h3>{ticket.movieTitle}</h3>
                      <p>
                        {new Date(ticket.screeningDate).toLocaleString()} · {ticket.cinemaName} · {ticket.auditoriumName}
                      </p>
                    </div>
                    <div className="user-ticket__details">
                      <span>Seats: {ticket.seatIds.map((seat) => formatSeat(seat, ticket)).join(', ')}</span>
                      <span>€{(ticket.totalAmountCents / 100).toFixed(2)}</span>
                      <span>Paid: {formatScreeningDate(ticket.paidAt)}</span>
                      <AgeIdNotice rating={ticket.movieRating} />
                      <button type="button" onClick={handlePrintTicket}>Print ticket</button>
                      <button type="button" onClick={() => handleDownloadTicket(ticket)}>Download receipt</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
          <section className="user-panel" aria-labelledby="user-reservations-title">
            <div className="user-panel__heading">
              <h2 id="user-reservations-title">My reservations</h2>
              <p>Reservation and payment history</p>
            </div>
            {!checkoutEnabled && <p>Online payment for existing reservations is temporarily unavailable. Please pay at the cinema before the deadline.</p>}
            {checkoutAvailabilityError && <p role="alert">Could not check online payment availability: {checkoutAvailabilityError}</p>}
            {paymentError && <p role="alert">{paymentError}</p>}
            {paymentNotice && <p role="status">{paymentNotice}</p>}
            {reservationError && <div><p role="alert">{reservationError}</p><button type="button" onClick={() => setReservationRevision((value) => value + 1)}>Retry</button></div>}
            {!reservations ? !reservationError && <p role="status">Loading reservations...</p> : reservations.length === 0
              ? <p className="user-page__placeholder">You have no reservations yet.</p>
              : <div className="user-ticket-list">{reservations.map((reservation) => (
                <article className="user-ticket" key={reservation.id}>
                  <div className="user-ticket__movie">
                    <h3>{reservation.movieTitle}</h3>
                    <p>{formatScreeningDate(reservation.screeningDate)} · {reservation.cinemaName} · {reservation.auditoriumName}</p>
                    <p>Payment deadline: {formatScreeningDate(reservation.deadline)}</p>
                  </div>
                  <div className="user-ticket__details">
                    <span>Seats: {reservation.seats.map((seat) => formatSeat(seat, reservation)).join(', ')}</span>
                    <span>{reservation.status === 'unpaid' ? 'Unpaid' : reservation.status === 'pending_payment' ? 'Payment in progress' : reservation.status}</span>
                    {reservation.status === 'unpaid' && <p>The current ticket price is shown at checkout before you pay.</p>}
                    {reservation.status === 'unpaid' && <ReservationTicketTypes reservation={reservation}
                      disabled={Boolean(paymentAction || cancelling)}
                      onSave={async (id, childSeatIds) => {
                        await updateReservationTicketTypes(id, childSeatIds)
                        setReservations((items) => items.map((item) => item.id === id ? { ...item, childSeatIds } : item))
                      }} />}
                    {reservation.status === 'pending_payment' && <p>Your seats remain held while payment is confirmed. Contact the cinema if the outcome cannot be confirmed.</p>}
                    {reservation.status === 'unpaid' && checkoutEnabled && <button type="button" disabled={Boolean(paymentAction || cancelling)}
                      onClick={() => handlePayment(reservation.id)}>
                      {paymentAction === reservation.id ? 'Starting checkout...' : 'Pay online'}
                    </button>}
                    {reservation.status === 'pending_payment' && <button type="button" disabled={Boolean(paymentAction || cancelling)}
                      onClick={() => handleCancelPayment(reservation.id)}>
                      {paymentAction === reservation.id ? 'Checking payment...' : 'Cancel payment attempt'}
                    </button>}
                    {reservation.status === 'unpaid' && <button type="button" disabled={Boolean(cancelling || paymentAction)}
                      onClick={() => handleCancel(reservation.id)}>
                      {cancelling === reservation.id ? 'Cancelling...' : 'Cancel reservation'}
                    </button>}
                  </div>
                </article>
              ))}</div>}
          </section>
        </>
      )}
    </main>
  )
}

export default UserPage
