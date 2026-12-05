import { test } from 'node:test'
import assert from 'node:assert/strict'
import { selectionHoldsEnabled } from '../src/utils/selectionHoldsEnabled.js'

test('selection holds are enabled by default and can be explicitly disabled', () => {
  assert.equal(selectionHoldsEnabled(undefined), true)
  assert.equal(selectionHoldsEnabled('true'), true)
  assert.equal(selectionHoldsEnabled('false'), false)
})
