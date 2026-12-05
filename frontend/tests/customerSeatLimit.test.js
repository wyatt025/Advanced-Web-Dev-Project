import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toggleCustomerSeat, MAX_CUSTOMER_SEATS, leavesSeatGap } from '../src/utils/screeningAvailability.js'

test('customer seat selection stops at six but allows removing and replacing seats', () => {
  let seats = []
  for (let seat = 1; seat <= MAX_CUSTOMER_SEATS; seat++) seats = toggleCustomerSeat(seats, seat)
  assert.deepEqual(seats, [1, 2, 3, 4, 5, 6])
  assert.equal(toggleCustomerSeat(seats, 7), null)
  seats = toggleCustomerSeat(seats, 2)
  assert.deepEqual(toggleCustomerSeat(seats, 7), [1, 3, 4, 5, 6, 7])
})

test('detects seat gaps and selections across rows, accounting for the skipped seat number', () => {
  assert.equal(leavesSeatGap([1, 3]), true)
  assert.equal(leavesSeatGap([1, 2, 3]), false)
  assert.equal(leavesSeatGap([10, 11]), true)
  assert.equal(leavesSeatGap([12, 14]), false)
  assert.equal(leavesSeatGap([12, 15]), true)
  assert.equal(leavesSeatGap([1, 21]), true)
  assert.equal(leavesSeatGap([11, 12, 14]), false)
  assert.equal(leavesSeatGap([]), false)
  assert.equal(leavesSeatGap([10]), false)
})
