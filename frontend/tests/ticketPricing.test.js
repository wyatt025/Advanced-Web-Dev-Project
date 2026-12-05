import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loyaltyRewardCount, standardTicketCents, ticketCents, ticketPrices } from '../src/utils/ticketPricing.js'
import { paymentTotal } from '../src/admin/reservationPayment.js'

test('preview rounds the new movie price per ticket and matches the staff total', () => {
  assert.equal(standardTicketCents('12.50', true), 1438)
  assert.equal(standardTicketCents('12.50', false), 1250)
  assert.equal(paymentTotal({ ticketPrice: '12.50', isNewMovie: 1, seats: [1, 2] }), 2876)
})

test('child and adult ticket previews use final per-ticket rounding', () => {
  assert.equal(ticketCents('12.50', true, true), 719)
  assert.equal(ticketCents('1.01', true, true), 58)
  assert.equal(paymentTotal({ ticketPrice: '12.50', isNewMovie: 1, seats: [1, 18], childSeatIds: [18] }), 2157)
})

test('staff preview discounts only the highest-priced tickets at each threshold', () => {
  assert.equal(ticketCents('12.50', true, true, true), 359)
  assert.equal(paymentTotal({ ticketPrice: '12.50', isNewMovie: 1, seats: [1, 18],
    childSeatIds: [18], userId: 7, loyaltyPaidTickets: 9 }), 1438)
  assert.equal(paymentTotal({ ticketPrice: '12.50', isNewMovie: 1, seats: [1, 18],
    childSeatIds: [18], userId: 7, loyaltyPaidTickets: 8 }), 1438)
  assert.equal(paymentTotal({ ticketPrice: '12.50', isNewMovie: 1, seats: [1, 18],
    childSeatIds: [18], loyaltyPaidTickets: 9 }), 2157)
  assert.deepEqual(ticketPrices('12.50', true, [true, true], 1), [359, 719])
  assert.equal(loyaltyRewardCount(9, 21), 3)
  assert.equal(paymentTotal({ ticketPrice: '10', isNewMovie: false, seats: Array.from({ length: 24 }, (_, i) => i),
    userId: 7, loyaltyPaidTickets: 9 }), 22500)
})

test('invalid prices do not produce a payment total', () => {
  for (const price of ['', 'invalid', '0', '-1']) {
    assert.equal(standardTicketCents(price, true), null)
  }
})
