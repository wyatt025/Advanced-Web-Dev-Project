import { loyaltyRewardCount, ticketPrices } from '../utils/ticketPricing.js'

export default function BuyTickets({
  screening,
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
  isCheckingOut,
  error,
}) {
  const rewards = loyaltyPaidTickets === null ? 0 : loyaltyRewardCount(loyaltyPaidTickets, seatCount);
  const prices = ticketPrices(ticketPrice, isNewMovie,
    Array.from({ length: seatCount }, (_, index) => index >= seatCount - childCount), rewards);
  const totalCents = prices ? prices.reduce((sum, price) => sum + price, 0) : null;
  const validPrice = Number.isSafeInteger(totalCents) && totalCents >= 0;
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  return (
    <div className="ticket-summary__purchase">
      {needsEmail && (
        <label className="ticket-purchase__email">
          Email for your tickets
          <input
            type="email"
            autoComplete="email"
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
      <p className="ticket-purchase__total">
        {seatCount > 0 && validPrice
          ? `Total: ${new Intl.NumberFormat(undefined, { style: 'currency', currency: 'EUR' }).format(totalCents / 100)}`
          : 'Select seats to see the total.'}
      </p>
      {isNewMovie && <p>Includes the 15% new-movie increase.</p>}
      {rewards > 0 && <p>Includes a 50% loyalty discount on {rewards} {rewards === 1 ? 'ticket' : 'tickets'}.</p>}
      <p>The final price is confirmed at checkout.</p>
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
      {error && <p className="ticket-purchase__error" role="alert">{error}</p>}
    </div>
  );
}
