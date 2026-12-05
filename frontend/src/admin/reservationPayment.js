import { loyaltyRewardCount, ticketPrices } from '../utils/ticketPricing.js'

export function paymentLoyaltyRewards(item) {
  return item.userId ? loyaltyRewardCount(item.loyaltyPaidTickets, item.seats.length) : 0
}

export function paymentTotal(item) {
  if (item.ticketPrice == null || item.ticketPrice === '' || !item.seats.length) return null
  const rewards = paymentLoyaltyRewards(item)
  const prices = ticketPrices(item.ticketPrice, item.isNewMovie,
    item.seats.map((seat) => (item.childSeatIds || []).includes(seat)), rewards)
  if (!prices) return null
  const total = prices.reduce((sum, price) => sum + price, 0)
  return Number.isSafeInteger(total) && total <= 2147483647 ? total : null
}
