import { useState } from 'react'

export default function LoyaltyProgress({ loyalty }) {
  const [infoOpen, setInfoOpen] = useState(false)
  const remaining = 10 - loyalty.paidTickets
  return <section className="user-panel" aria-labelledby="user-loyalty-title">
    <div className="loyalty-heading">
      <h2 id="user-loyalty-title">Loyalty discount</h2>
      <div className={`loyalty-info${infoOpen ? ' is-open' : ''}`}>
        <button type="button" className="loyalty-info__button" aria-label="About the loyalty discount"
          aria-expanded={infoOpen} aria-describedby="loyalty-info-text" onClick={() => setInfoOpen((open) => !open)}
          onKeyDown={(event) => { if (event.key === 'Escape') setInfoOpen(false) }}>i</button>
        <div id="loyalty-info-text" className="loyalty-info__text" role="tooltip">
          Only confirmed paid tickets count. Every 10th ticket earns a 50% discount, applied to the highest-priced eligible ticket in the purchase.
        </div>
      </div>
    </div>
    <p className="loyalty-progress__summary">Your next 50% loyalty discount is earned after {remaining} more paid {remaining === 1 ? 'ticket' : 'tickets'}.</p>
    <div className="loyalty-progress" role="img"
      aria-label={`${loyalty.paidTickets} of 9 progress tickets paid. Ticket 10 is the reward.`}>
      {Array.from({ length: 10 }, (_, index) => <span key={index}
        className={`loyalty-progress__box${index === 9 ? ' loyalty-progress__box--reward' : index < loyalty.paidTickets ? ' loyalty-progress__box--filled' : ''}`}>
        {index === 9 ? '10' : ''}
      </span>)}
    </div>
  </section>
}
