export function paymentTotal(item) {
  if (item.ticketPrice == null || item.ticketPrice === '' || !item.seats.length) return null
  const price = Number(item.ticketPrice)
  const cents = Math.round(price * 100)
  const total = cents * item.seats.length
  return Number.isFinite(price) && cents > 0 && Number.isSafeInteger(total) && total <= 2147483647 ? total : null
}
