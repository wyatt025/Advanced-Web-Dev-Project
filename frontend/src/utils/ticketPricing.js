export function ticketCents(value, isNewMovie, isChild = false, loyaltyDiscount = false) {
  if (value == null || value === '') return null
  const price = Number(value)
  const cents = Math.round(price * 100)
  if (!Number.isFinite(price) || !Number.isSafeInteger(cents) || cents <= 0 ||
      cents > Math.floor(Number.MAX_SAFE_INTEGER / 115)) return null
  const numerator = cents * (isNewMovie ? 115 : 100)
  const denominator = 100 * (isChild ? 2 : 1) * (loyaltyDiscount ? 2 : 1)
  return Math.floor((numerator + denominator / 2) / denominator)
}

export const standardTicketCents = (value, isNewMovie) => ticketCents(value, isNewMovie)

export function loyaltyRewardCount(paidTickets, seatCount) {
  if (!Number.isSafeInteger(paidTickets) || paidTickets < 0 || paidTickets > 9 ||
      !Number.isSafeInteger(seatCount) || seatCount < 0 || !Number.isSafeInteger(paidTickets + seatCount)) return null
  return Math.floor((paidTickets + seatCount) / 10)
}

export function ticketPrices(value, isNewMovie, childTickets, loyaltyDiscountCount) {
  if (!Number.isSafeInteger(loyaltyDiscountCount) || loyaltyDiscountCount < 0 ||
      loyaltyDiscountCount > childTickets.length) return null
  const discounted = new Set(childTickets.map((isChild, index) => ({ isChild, index }))
    .sort((a, b) => Number(a.isChild) - Number(b.isChild) || a.index - b.index)
    .slice(0, loyaltyDiscountCount).map((ticket) => ticket.index))
  const prices = childTickets.map((isChild, index) => ticketCents(value, isNewMovie, isChild, discounted.has(index)))
  return prices.some((price) => price === null) ? null : prices
}
