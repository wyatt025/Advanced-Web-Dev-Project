import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatSelectionTime, selectionDeadline } from '../src/utils/selectionTimer.js'

test('uses server remaining time without resetting the deadline on reload', () => {
  const expiresAt = '2026-12-05T12:15:00Z'
  assert.equal(selectionDeadline(expiresAt, '2026-12-05T12:00:00Z', 1000), 901000)
  assert.equal(selectionDeadline(expiresAt, '2026-12-05T12:10:00Z', 1000), 301000)
  assert.equal(selectionDeadline('invalid', '2026-12-05T12:10:00Z', 1000), null)
  assert.equal(formatSelectionTime(901000, 1000), '15:00')
  assert.equal(formatSelectionTime(901000, 900001), '0:01')
  assert.equal(formatSelectionTime(901000, 902000), '0:00')
})
