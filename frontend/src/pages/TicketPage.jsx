import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { getLoyaltyProgress, startCheckout } from '../api/paymentApi.js'
import { createReservation } from '../api/reservationApi.js'
import { forgetSelection, loadSelection, updateSelection } from '../api/seatSelectionApi.js'
import { getMovie } from '../api/moviesApi.js'
import BuyTickets from './BuyTickets.jsx'
import TicketNoticeDialog from '../components/TicketNoticeDialog.jsx'
import ConfirmationDialog from '../admin/components/ConfirmationDialog.jsx'
import WheelchairSpaces from '../components/WheelchairSpaces.jsx'
import { hasAvailableSeat, regularSeats, MAX_CUSTOMER_SEATS, toggleCustomerSeat, leavesSeatGap } from '../utils/screeningAvailability.js'
import { formatScreeningDate } from '../utils/screeningDates.js'
import { formatSelectionTime, selectionDeadline } from '../utils/selectionTimer.js'
import { selectionHoldsEnabled as isSelectionHoldsEnabled } from '../utils/selectionHoldsEnabled.js'
import { childSeatsForCount } from '../utils/childTicketSelection.js'
import { getTicketSelection, rememberTicketSelection } from '../utils/ticketSelectionMemory.js'
import './TicketPage.css'

const seatsPerRow = 10
const selectionHoldsEnabled = isSelectionHoldsEnabled(import.meta.env.VITE_SEAT_SELECTION_HOLDS_ENABLED)

export function ChildTicketSelection({ seatCount, childCount, onChange, disabled }) {
  return <section className="ticket-panel ticket-children" aria-labelledby="child-tickets-title">
    <h2 id="child-tickets-title">Child tickets (age 12 or under)</h2>
    <label htmlFor="child-ticket-count">Number of child tickets</label>
    <select id="child-ticket-count" value={childCount} disabled={disabled}
      onChange={(event) => onChange(Number(event.target.value))}>
      {Array.from({ length: seatCount + 1 }, (_, count) => <option key={count} value={count}>{count}</option>)}
    </select>
    <p>The cinema may check age.</p>
  </section>
}

export function SeatGapNotice({ onDismiss }) {
  return <aside className="ticket-gap-notice" aria-label="Seat selection request">
    <div role="status"><strong>Seat selection request</strong>
      <p>To avoid inconvenience, please select adjacent seats in the same row.</p></div>
    <button type="button" onClick={onDismiss}>Dismiss</button>
  </aside>
}

function TicketPage({ session, sessionLoading, sessionError, onSessionChange }) {
  const { movieId } = useParams()
  const navigate = useNavigate()
  const requestKey = movieId
  const [movieResult, setMovieResult] = useState(null)
  const [booking, setBooking] = useState(() => getTicketSelection(requestKey)?.booking || null)
  const [childSelection, setChildSelection] = useState(() => getTicketSelection(requestKey)?.childSelection || { key: requestKey, count: 0 })
  const [loyaltyResult, setLoyaltyResult] = useState(null)
  const [email, setEmail] = useState('')
  const [checkoutError, setCheckoutError] = useState('')
  const [isCheckingOut, setIsCheckingOut] = useState(false)
  const [reservationCreatedFor, setReservationCreatedFor] = useState(null)
  const [gapWarning, setGapWarning] = useState(false)
  const [wheelchairSeat, setWheelchairSeat] = useState(null)
  const [selection, setSelection] = useState(null)
  const [selectionError, setSelectionError] = useState('')
  const [timedOut, setTimedOut] = useState(false)
  const [now, setNow] = useState(0)
  const [holdUpdating, setHoldUpdating] = useState(false)
  const holdBusy = useRef(false)
  const movie = movieResult?.key === requestKey ? movieResult.movie : null
  const restoredScreening = selection?.key === requestKey && selection.screeningId && movie
    ? movie.screenings.find((item) => String(item.id) === String(selection.screeningId))
    : null
  const currentBooking = booking?.key === requestKey
    ? booking
    : restoredScreening
      ? { cinemaId: String(restoredScreening.cinemaId), screeningId: String(restoredScreening.id), seats: selection.seatIds }
      : { cinemaId: '', screeningId: '', seats: [] }
  const selectedCinemaId = currentBooking.cinemaId
  const selectedScreeningId = currentBooking.screeningId
  const selectedSeats = currentBooking.seats
  const selectedChildCount = Math.min(childSelection.key === requestKey ? childSelection.count : 0, selectedSeats.length)
  const childSeatIds = childSeatsForCount(selectedSeats, selectedChildCount)
  useEffect(() => {
    if (booking?.key === requestKey) rememberTicketSelection(requestKey, { booking, childSelection })
  }, [booking, childSelection, requestKey])
  useEffect(() => {
    if (!session) return
    const controller = new AbortController()
    getLoyaltyProgress(controller.signal).then((loyalty) => {
      if (!Number.isSafeInteger(loyalty?.paidTickets) || loyalty.paidTickets < 0 || loyalty.paidTickets > 9) {
        throw new Error('Could not read loyalty progress.')
      }
      setLoyaltyResult({ session, loyalty })
    }).catch((error) => {
      if (!controller.signal.aborted) setLoyaltyResult({ session, error: error.message })
    })
    return () => controller.abort()
  }, [session])
  useEffect(() => {
    if (!selectionHoldsEnabled) return
    const controller = new AbortController()
    const requestedAt = Date.now()
    loadSelection(movieId).then((loaded) => {
      if (controller.signal.aborted) return
      const deadline = selectionDeadline(loaded.expiresAt, loaded.serverNow, requestedAt)
      if (deadline === null) {
        setSelectionError('Could not read the selection deadline. Please reload the page.')
        return
      }
      setNow(Date.now())
      setSelection({ ...loaded, key: movieId, deadline })
    }).catch((error) => {
      if (controller.signal.aborted) return
      if (error.code === 'SELECTION_EXPIRED') setTimedOut(true)
      else setSelectionError(error.message || 'Could not start seat selection.')
    })
    return () => controller.abort()
  }, [movieId])

  useEffect(() => {
    if (!selectionHoldsEnabled || !selection || selection.key !== requestKey) return
    const timer = setInterval(() => {
      const currentTime = Date.now()
      setNow(currentTime)
      if (!isCheckingOut && reservationCreatedFor !== requestKey && currentTime >= selection.deadline) {
        setGapWarning(false)
        setTimedOut(true)
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [selection, requestKey, isCheckingOut, reservationCreatedFor])

  useEffect(() => {
    const controller = new AbortController()

    const ready = selectionHoldsEnabled ? loadSelection(movieId) : Promise.resolve()
    ready.then(() => getMovie(movieId, controller.signal))
      .then((loadedMovie) => setMovieResult({ key: requestKey, movie: loadedMovie }))
      .catch((error) => {
        if (!controller.signal.aborted) {
          setMovieResult({
            key: requestKey,
            error: error.message || 'Could not load movie.',
          })
        }
      })

    return () => controller.abort()
  }, [movieId, requestKey])

  const currentResult = movieResult?.key === requestKey ? movieResult : null

  if (!currentResult) {
    return <main className="ticket-page" role="status">Loading movie...</main>
  }

  if (selectionHoldsEnabled && timedOut) {
    return <main className="ticket-page">
      <TicketNoticeDialog title="Session timed out" message="Your seat selection session has expired."
        onDismiss={() => { forgetSelection(movieId); navigate(`/movies/${movieId}`) }} />
    </main>
  }

  if (selectionHoldsEnabled && selectionError) {
    return <main className="ticket-page" role="alert">
      <p>{selectionError}</p><Link to={`/movies/${movieId}`}>Back to movie details</Link>
    </main>
  }

  if (selectionHoldsEnabled && booking?.key !== requestKey && selection?.key === requestKey &&
    selection.screeningId && movie && !restoredScreening) {
    return <main className="ticket-page" role="alert">
      <p>Your selected screening is no longer available.</p>
      <Link to={`/movies/${movieId}`}>Back to movie details</Link>
    </main>
  }

  if (selectionHoldsEnabled && (!selection || selection.key !== requestKey)) {
    return <main className="ticket-page" role="status">Starting seat selection...</main>
  }

  if (currentResult.error) {
    return <main className="ticket-page" role="alert">{currentResult.error}</main>
  }

  if (!movie) {
    return (
      <main className="ticket-page">
        <h1>Movie not found</h1>
        <Link className="ticket-page__back" to="/movies">
          Back to movies
        </Link>
      </main>
    )
  }
  if (movie.comingSoon) {
    return (
    <main className="ticket-page">
    <h1>Coming soon</h1>
    <p>Tickets are not available for this movie yet.</p>
    <Link className="ticket-page__back" to={`/movies/${movie.id}`}>
    Back to movie details
    </Link>
    </main>
    )
  }
  const availableScreenings = movie.screenings.filter((screening) =>
    hasAvailableSeat(screening) || (String(screening.id) === selectedScreeningId && selectedSeats.length > 0))
  const cinemas = [...new Map(
    availableScreenings.map((screening) => [screening.cinemaId, screening.cinema])
  )]
  const cinemaScreenings = availableScreenings.filter(
    (screening) => String(screening.cinemaId) === selectedCinemaId
  )
  const selectedScreening = cinemaScreenings.find(
    (screening) => String(screening.id) === selectedScreeningId,
  )
  const seats = selectedScreening ? regularSeats(selectedScreening) : []
  const rowCount = Math.ceil(seats.length / seatsPerRow)
  const rows = Array.from({ length: rowCount }, (_, index) => rowCount - index)
  const regularSelection = selectedSeats.filter((seat) => seats.includes(seat))

  async function toggleSeat(seat) {
    if (holdBusy.current || isCheckingOut || !selectedScreening ||
      (selectedScreening.takenSeats.includes(seat) && !selectedSeats.includes(seat))) return
    const nextSeats = toggleCustomerSeat(selectedSeats, seat)
    if (!nextSeats) {
      setCheckoutError(`You can select up to ${MAX_CUSTOMER_SEATS} seats per checkout or reservation.`)
      return
    }
    setCheckoutError('')
    holdBusy.current = true
    setHoldUpdating(true)
    try {
      if (selectionHoldsEnabled) {
        await updateSelection(selection, selectedScreeningId, nextSeats)
        if (nextSeats.length < selectedSeats.length) {
          const latestMovie = await getMovie(movieId)
          setMovieResult({ key: requestKey, movie: latestMovie })
        }
      }
      const nextRegularSeats = nextSeats.filter((item) => seats.includes(item))
      if (!leavesSeatGap(regularSelection) && leavesSeatGap(nextRegularSeats)) setGapWarning(true)
      if (!leavesSeatGap(nextRegularSeats)) setGapWarning(false)
      setBooking({ key: requestKey, cinemaId: selectedCinemaId, screeningId: selectedScreeningId, seats: nextSeats })
      setChildSelection((current) => ({
        key: requestKey, count: Math.min(current.key === requestKey ? current.count : 0, nextSeats.length),
      }))
    } catch (error) {
      if (error.code === 'SELECTION_EXPIRED') setTimedOut(true)
      else setSelectionError(`${error.message} Reload the page to check your held seats.`)
    } finally {
      holdBusy.current = false
      setHoldUpdating(false)
    }
  }

  async function changeScreening(cinemaId, screeningId) {
    if (holdBusy.current || isCheckingOut) return
    holdBusy.current = true
    setHoldUpdating(true)
    try {
      if (selectionHoldsEnabled && selectedSeats.length) {
        await updateSelection(selection, selectedScreeningId, [])
        const latestMovie = await getMovie(movieId)
        setMovieResult({ key: requestKey, movie: latestMovie })
      }
      setGapWarning(false)
      setBooking({ key: requestKey, cinemaId, screeningId, seats: [] })
      setChildSelection({ key: requestKey, count: 0 })
    } catch (error) {
      if (error.code === 'SELECTION_EXPIRED') setTimedOut(true)
      else setSelectionError(`${error.message} Reload the page to check your held seats.`)
    } finally {
      holdBusy.current = false
      setHoldUpdating(false)
    }
  }

  async function handleCheckout() {
    if (holdBusy.current || !selectedScreening || !selectedSeats.length) return
    setCheckoutError('')
    setIsCheckingOut(true)

    try {
      const checkoutRequest = {
        screeningId: Number(selectedScreening.id),
        seatIds: selectedSeats,
        childSeatIds,
      }
      if (session) {
        checkoutRequest.expectsAuthenticatedSession = true
      } else {
        checkoutRequest.email = email
      }
      const { url } = await startCheckout(checkoutRequest, selectionHoldsEnabled ? selection : null)
      if (selectionHoldsEnabled) forgetSelection(movieId)
      window.location.assign(url)
    } catch (error) {
      if (selectionHoldsEnabled && error.code === 'SELECTION_EXPIRED') {
        setTimedOut(true)
        return
      }
      if (selectionHoldsEnabled && error.status !== 401 && !['ACTIVE_CUSTOMER_BOOKING', 'LOYALTY_CONFLICT', 'MINIMUM_CHECKOUT_AMOUNT'].includes(error.code)) {
        setSelectionError(`${error.message} Reload the page to check your selection before trying again.`)
        return
      }
      if (error.status === 401) {
        onSessionChange(null)
        setCheckoutError('Your session is no longer valid. Enter an email to continue as a guest or sign in again.')
      } else {
        setCheckoutError(error.message || 'Could not start checkout.')
      }
      if (error.status === 409 && !['ACTIVE_CUSTOMER_BOOKING', 'LOYALTY_CONFLICT'].includes(error.code)) {
        setChildSelection({ key: requestKey, count: 0 })
        setBooking({
          key: requestKey,
          cinemaId: selectedCinemaId,
          screeningId: selectedScreeningId,
          seats: [],
        })
        try {
          const latestMovie = await getMovie(movieId)
          setMovieResult({ key: requestKey, movie: latestMovie })
        } catch (refreshError) {
          setCheckoutError(`${error.message} Could not refresh seat availability: ${refreshError.message}`)
        }
      }
    } finally {
      setIsCheckingOut(false)
    }
  }

  async function handleReserve() {
    if (holdBusy.current || !selectedScreening || !selectedSeats.length) return
    setCheckoutError('')
    setIsCheckingOut(true)
    try {
      await createReservation(Number(selectedScreening.id), selectedSeats, selectionHoldsEnabled ? selection : null,
        childSeatIds)
      if (selectionHoldsEnabled) forgetSelection(movieId)
      setReservationCreatedFor(requestKey)
    } catch (error) {
      if (selectionHoldsEnabled && error.code === 'SELECTION_EXPIRED') {
        setTimedOut(true)
        return
      }
      if (selectionHoldsEnabled && error.status !== 401 && error.code !== 'ACTIVE_CUSTOMER_BOOKING') {
        setSelectionError(`${error.message} Reload the page to check your selection before trying again.`)
        return
      }
      if (error.status === 401) {
        onSessionChange(null)
        setCheckoutError('Your session expired. Sign in again to reserve seats.')
      } else {
        setCheckoutError(error.message || 'Could not reserve seats.')
      }
      if (error.status === 409 && error.code !== 'ACTIVE_CUSTOMER_BOOKING') {
        try {
          const latestMovie = await getMovie(movieId)
          setMovieResult({ key: requestKey, movie: latestMovie })
          setBooking({ key: requestKey, cinemaId: selectedCinemaId, screeningId: selectedScreeningId, seats: [] })
          setChildSelection({ key: requestKey, count: 0 })
        } catch (refreshError) {
          setCheckoutError(`${error.message} Could not refresh seat availability: ${refreshError.message}`)
        }
      }
    } finally {
      setIsCheckingOut(false)
    }
  }

  if (reservationCreatedFor === requestKey) {
    return <main className="ticket-page">
      <h1>Reservation created</h1>
      <p>Your seats are held until two hours before the screening. Pay at the cinema before the deadline.</p>
      <Link to="/user">View my reservations</Link>
    </main>
  }

  return (
    <main className="ticket-page">
      {selectionHoldsEnabled && <div className="ticket-selection-timer" role="timer">
        Time remaining: {formatSelectionTime(selection.deadline, now)}
      </div>}
      {gapWarning && leavesSeatGap(regularSelection) && <SeatGapNotice onDismiss={() => setGapWarning(false)} />}
      {wheelchairSeat !== null && <ConfirmationDialog confirmation={{
        kind: 'confirm',
        title: 'Wheelchair space',
        message: 'Please confirm that you or someone in your booking needs a wheelchair space.',
        confirmLabel: 'Okay', cancelLabel: 'Cancel', confirmStyle: 'gold',
        onConfirm: () => toggleSeat(wheelchairSeat),
      }} onDismiss={() => setWheelchairSeat(null)} />}
      <Link
        className="ticket-page__back"
        to={`/movies/${movie.id}`}
      >
        Back to {movie.title}
      </Link>
      <header className="ticket-page__heading">
        <div>
          <h1>{movie.title}</h1>
          {movie.genre && <p>{movie.genre}</p>}
        </div>
        <p className="ticket-page__seat-limit">Maximum {MAX_CUSTOMER_SEATS} seats per checkout or reservation.</p>
      </header>

      <section className="ticket-panel" aria-labelledby="cinema-title">
        <div className="ticket-panel__heading">
          <h2 id="cinema-title">Choose a cinema</h2>
        </div>
        {cinemas.length === 0 ? (
          <p>No screenings with available seats are currently available.</p>
        ) : (
          <div className="ticket-times" role="group" aria-label="Cinema">
            {cinemas.map(([id, name]) => (
              <button
                key={id}
                type="button"
                className={`ticket-times__button${selectedCinemaId === String(id) ? ' is-selected' : ''}`}
                aria-pressed={selectedCinemaId === String(id)}
                disabled={holdUpdating || isCheckingOut}
                onClick={() => changeScreening(String(id), '')}
              >
                {name}
              </button>
            ))}
          </div>
        )}
      </section>

      {selectedCinemaId && (
      <section className="ticket-panel" aria-labelledby="screening-title">
        <div className="ticket-panel__heading">
          <h2 id="screening-title">Choose a screening</h2>
          <span>{cinemaScreenings.length} available</span>
        </div>
        <div className="ticket-times" role="group" aria-label="Screening time">
          {cinemaScreenings.map((screening) => (
            <button
              key={screening.id}
              className={`ticket-times__button${selectedScreeningId === String(screening.id) ? ' is-selected' : ''}`}
              type="button"
              aria-pressed={selectedScreeningId === String(screening.id)}
              disabled={holdUpdating || isCheckingOut}
              onClick={() => changeScreening(selectedCinemaId, String(screening.id))}
            >
              {formatScreeningDate(screening.date)} · {screening.auditorium}
            </button>
          ))}
        </div>
      </section>
      )}

      {selectedScreening && (
      <section className="ticket-panel ticket-seating" aria-labelledby="seats-title">
        <div className="ticket-panel__heading">
          <h2 id="seats-title">Choose your seats</h2>
          <span>{selectedScreening.auditorium} · {selectedScreening.seatCapacity} seats</span>
        </div>
        <div className="ticket-doors" aria-label="Auditorium doors">
          <span>DOOR</span>
          <span>DOOR</span>
        </div>
        <div className="ticket-seat-map" role="group" aria-label="Available seats">
          {rows.map((rowPosition) => {
            const row = rowPosition >= 13 ? rowPosition + 1 : rowPosition
            const reversed = rowPosition % 2 === 1

            return (
              <div
                className={`ticket-seat-row${reversed ? ' is-reversed' : ''}`}
                key={row}
                aria-label={`Row ${row}`}
              >
                <span className="ticket-seat-row__label" aria-hidden="true">{row}</span>
                {seats.slice((rowPosition - 1) * seatsPerRow, rowPosition * seatsPerRow).map((seat) => {
                  const selected = selectedSeats.includes(seat)
                  const reserved = selectedScreening.takenSeats.includes(seat) && !selected

                  return (
                    <button
                      key={seat}
                      className={`ticket-seat${selected ? ' is-selected' : ''}${reserved ? ' is-reserved' : ''}`}
                      type="button"
                      aria-label={`Row ${row}, seat ${seat}${reserved ? ', reserved' : ''}`}
                      aria-pressed={selected}
                      disabled={reserved || holdUpdating || isCheckingOut}
                      onClick={() => toggleSeat(seat)}
                    >
                      {seat}
                    </button>
                  )
                })}
                <span className="ticket-seat-row__label" aria-hidden="true">{row}</span>
              </div>
            )
          })}
        </div>
        <WheelchairSpaces screening={selectedScreening} selected={selectedSeats}
          disabled={holdUpdating || isCheckingOut}
          onToggle={(seat) => {
            if (selectedSeats.includes(seat)) toggleSeat(seat)
            else setWheelchairSeat(seat)
          }} />
        <div className="ticket-screen" aria-label="Screen at the front of the auditorium">
          <span>SCREEN</span>
        </div>
        <div className="ticket-legend" aria-label="Seat legend">
          <span><i className="ticket-legend__seat" /> Available</span>
          <span><i className="ticket-legend__seat is-selected" /> Selected</span>
          <span><i className="ticket-legend__seat is-reserved" /> Reserved</span>
        </div>
      </section>
      )}

      {selectedSeats.length > 0 && <ChildTicketSelection seatCount={selectedSeats.length} childCount={selectedChildCount}
        disabled={isCheckingOut || holdUpdating} onChange={(count) => setChildSelection({ key: requestKey, count })} />}

        <BuyTickets
          screening={selectedScreening}
          cinema={cinemas.find(([id]) => String(id) === selectedCinemaId)?.[1]}
          seats={selectedSeats}
          ticketPrice={movie.price}
          isNewMovie={movie.isNewMovie}
          seatCount={selectedSeats.length}
          childCount={selectedChildCount}
          loyaltyPaidTickets={session && loyaltyResult?.session === session ? loyaltyResult.loyalty?.paidTickets : null}
          email={session?.email || email}
          onEmailChange={setEmail}
          needsEmail={!session && !sessionLoading && !sessionError}
          accountLoading={sessionLoading || Boolean(session && loyaltyResult?.session !== session)}
          accountError={sessionError || (session && loyaltyResult?.session === session ? loyaltyResult.error : '')}
          onCheckout={handleCheckout}
          onReserve={session && !sessionLoading && !sessionError ? handleReserve : null}
          isCheckingOut={isCheckingOut || holdUpdating}
          error={checkoutError}
        />
    </main>
  )
}

export default TicketPage
