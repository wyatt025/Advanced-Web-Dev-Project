import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accessibleSeats, confirmWheelchairSelection, formatSeat, hasAvailableSeat, hasAvailableRegularSeat, regularSeats, reservedRegularSeatCount } from '../src/utils/screeningAvailability.js'

test('regular seat numbers exclude accessible spaces and skip seat 13', () => {
  const screening = { seatCapacity: 25, accessibleSeatCount: 10 }
  assert.deepEqual(regularSeats(screening), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16])
})

test('screenings are available only when a regular seat is unreserved', () => {
  const screening = { seatCapacity: 13, accessibleSeatCount: 10, takenSeats: [1, 2] }
  assert.equal(hasAvailableRegularSeat(screening), true)
  assert.equal(hasAvailableRegularSeat({ ...screening, takenSeats: [1, 2, 3] }), false)
  assert.equal(hasAvailableRegularSeat({ ...screening, takenSeats: [1, 2, 99] }), true)
  assert.equal(hasAvailableRegularSeat({ ...screening, seatCapacity: 10, takenSeats: [] }), false)
})

test('counts only distinct reservations matching regular seats', () => {
  const screening = { seatCapacity: 15, accessibleSeatCount: 3, takenSeats: [1, 1, 12, 13, 99] }
  assert.equal(reservedRegularSeatCount(screening), 2)
})

test('wheelchair spaces have unique seat numbers and keep screenings available', () => {
  const screening = { seatCapacity: 15, accessibleSeatCount: 3, takenSeats: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }
  assert.deepEqual(accessibleSeats(screening), [14, 15, 16])
  assert.equal(formatSeat(14, screening), 'Wheelchair 14')
  assert.equal(formatSeat(12, screening), '12')
  assert.equal(hasAvailableRegularSeat(screening), false)
  assert.equal(hasAvailableSeat(screening), true)
  assert.equal(hasAvailableSeat({ ...screening, takenSeats: [...screening.takenSeats, 14, 15, 16] }), false)
  assert.deepEqual(accessibleSeats({ seatCapacity: 3, accessibleSeatCount: 3 }), [1, 2, 3])
})

test('adding a wheelchair space needs confirmation, but removing one does not', () => {
  let calls = 0
  const decline = () => { calls += 1; return false }
  assert.equal(confirmWheelchairSelection(false, decline), false)
  assert.equal(confirmWheelchairSelection(true, decline), true)
  assert.equal(calls, 1)
  assert.equal(confirmWheelchairSelection(false, () => true), true)
})
