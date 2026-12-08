import { test } from 'node:test'
import assert from 'node:assert/strict'
import { selectionNavigation } from '../src/utils/selectionNavigation.js'
import { clearTicketSelection, getTicketSelection, rememberTicketSelection } from '../src/utils/ticketSelectionMemory.js'

test('login preserves a movie selection; other navigation releases it', () => {
  assert.deepEqual(selectionNavigation(null, '/movies/3/tickets'), { activeMovie: '3', releaseMovie: null })
  assert.deepEqual(selectionNavigation('3', '/login'), { activeMovie: '3', releaseMovie: null })
  assert.deepEqual(selectionNavigation('3', '/movies/3/tickets'), { activeMovie: '3', releaseMovie: null })
  assert.deepEqual(selectionNavigation('3', '/'), { activeMovie: null, releaseMovie: '3' })
  assert.deepEqual(selectionNavigation('3', '/movies/4/tickets'), { activeMovie: '4', releaseMovie: '3' })
  assert.deepEqual(selectionNavigation('3', '/admin'), { activeMovie: null, releaseMovie: '3' })
})

test('selection memory preserves child choices for login and clears on departure', () => {
  const selection = { booking: { key: '3', seats: [1, 2] }, childSelection: { key: '3', count: 1 } }
  rememberTicketSelection('3', selection)
  assert.deepEqual(getTicketSelection('3'), selection)
  clearTicketSelection('3')
  assert.equal(getTicketSelection('3'), null)
})
