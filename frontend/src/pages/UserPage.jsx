import { useEffect, useState } from 'react'
import { getRegisteredProfile } from '../api/authApi.js'
import { getReservations, cancelReservation } from '../api/reservationApi.js'
import { formatScreeningDate } from '../utils/screeningDates.js'
import './UserPage.css'

function UserPage() {
  const [profile, setProfile] = useState(null)
  const [error, setError] = useState('')
  const [reservations, setReservations] = useState(null)
  const [reservationError, setReservationError] = useState('')
  const [reservationRevision, setReservationRevision] = useState(0)
  const [cancelling, setCancelling] = useState('')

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
  }, [])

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
          <section className="user-panel" aria-labelledby="user-tickets-title">
            <div className="user-panel__heading">
              <h2 id="user-tickets-title">My tickets</h2>
            </div>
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
                      <span>Seats: {ticket.seatIds.join(', ')}</span>
                      <span>€{(ticket.totalAmountCents / 100).toFixed(2)}</span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
          <section className="user-panel" aria-labelledby="user-reservations-title">
            <div className="user-panel__heading"><h2 id="user-reservations-title">My reservations</h2></div>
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
                    <span>Seats: {reservation.seats.join(', ')}</span>
                    <span>{reservation.status === 'unpaid' ? 'Pending payment' : reservation.status}</span>
                    {reservation.status === 'unpaid' && <button type="button" disabled={Boolean(cancelling)}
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
