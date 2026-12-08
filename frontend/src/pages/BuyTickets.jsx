import { loyaltyRewardCount, ticketPrices } from '../utils/ticketPricing.js'
import { formatSeat } from '../utils/screeningAvailability.js'
import { screeningDateParts } from '../utils/screeningDates.js'

export default function BuyTickets({
  screening,
  cinema,
  seats = [],
  ticketPrice,
  isNewMovie,
  seatCount,
  childCount,
  loyaltyPaidTickets,
  email,
  onEmailChange,
  needsEmail,
  accountLoading,
  accountError,
  onCheckout,
  onReserve,
  isCheckingOut,
  error,
}) {
  const rewards = loyaltyPaidTickets === null ? 0 : loyaltyRewardCount(loyaltyPaidTickets, seatCount);
  const prices = ticketPrices(ticketPrice, isNewMovie,
    Array.from({ length: seatCount }, (_, index) => index >= seatCount - childCount), rewards);
  const totalCents = prices ? prices.reduce((sum, price) => sum + price, 0) : null;
  const validPrice = Number.isSafeInteger(totalCents) && totalCents >= 0;
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const date = screening ? screeningDateParts(screening.date) : null
  const total = seatCount > 0 && validPrice
    ? new Intl.NumberFormat(undefined, { style: 'currency', currency: 'EUR' }).format(totalCents / 100)
    : null

  return (
    <footer className="ticket-summary">
      <div className="ticket-summary__selection" aria-live="polite">
        <strong>{seatCount ? `${seatCount} ${seatCount === 1 ? 'seat' : 'seats'} selected` : 'No seats selected'}</strong>
        <dl className="ticket-summary__details">
          <div><dt>Cinema:</dt><dd>{cinema || 'Not selected'}</dd></div>
          <div><dt>Theater:</dt><dd>{screening?.auditorium || 'Not selected'}</dd></div>
          <div><dt>Screening:</dt><dd>{date ? <>{date.date} <span className="ticket-summary__time">{date.time}</span></> : 'Not selected'}</dd></div>
          <div><dt>Seats:</dt><dd>{seats.length ? seats.map((seat) => formatSeat(seat, screening)).join(', ') : 'None'}</dd></div>
          <div><dt>Child tickets:</dt><dd>{childCount}</dd></div>
        </dl>
        <h3 className="ticket-summary__total">Total: {total || 'Select seats to see the total'}</h3>
        <p>Seats are held for a limited time after you continue to checkout.</p>
        {isNewMovie && <p>Includes the 15% new-movie increase.</p>}
        {rewards > 0 && <p>Includes a 50% loyalty discount on {rewards} {rewards === 1 ? 'ticket' : 'tickets'}.</p>}
      </div>
      <div className="ticket-summary__purchase">
      {needsEmail && (
        <label className="ticket-purchase__email">
          <span className="ticket-purchase__email-label">Email for your tickets</span>
          <input
            type="email"
            autoComplete="email"
            placeholder="Email for your tickets"
            value={email}
            onChange={(event) => onEmailChange(event.target.value)}
          />
        </label>
      )}
      {accountLoading && <p role="status">Checking your account...</p>}
      {accountError && <p className="ticket-purchase__error" role="alert">{accountError}</p>}
      {!needsEmail && !accountLoading && !accountError && !validEmail && (
        <p className="ticket-purchase__error" role="alert">
          Your account needs a valid email address before tickets can be purchased.
        </p>
      )}
      {seatCount > 0 && validPrice && totalCents < 50 && <p>Online payments must be at least €0.50. Please pay at the cinema.</p>}
      <button
        className="ticket-summary__continue"
        type="button"
        disabled={!screening || seatCount === 0 || !validEmail || !validPrice || totalCents < 50 || isCheckingOut ||
          accountLoading || !!accountError}
        onClick={onCheckout}
      >
        {isCheckingOut ? 'Opening checkout...' : 'Continue to payment'}
      </button>
      <p className="ticket-purchase__note">The final price is confirmed at checkout.</p>
      {onReserve && <>
        <button type="button" className="ticket-summary__continue ticket-summary__reserve"
          disabled={!screening || !seatCount || isCheckingOut}
          onClick={onReserve}>Reserve without paying</button>
        <p className="ticket-purchase__note">Reservations must be paid before two hours prior to the screening.</p>
      </>}
      {error && <p className="ticket-purchase__error" role="alert">{error}</p>}
      </div>
    </footer>
  );
}
