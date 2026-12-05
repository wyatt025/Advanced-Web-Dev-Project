export default function LoyaltyProgress({ loyalty }) {
  return <section className="user-panel" aria-labelledby="user-loyalty-title">
    <h2 id="user-loyalty-title">Loyalty discount</h2>
    <p>Your next 50% loyalty discount is earned after {10 - loyalty.paidTickets} more paid {loyalty.paidTickets === 9 ? 'ticket' : 'tickets'}.</p>
    <p>Only confirmed paid tickets count. Every 10th ticket earns a discount, applied to the highest-priced eligible ticket in the purchase.</p>
  </section>
}
