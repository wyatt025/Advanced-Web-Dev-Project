const selections = new Map()

export function getTicketSelection(movieId) {
  return selections.get(movieId) || null
}

export function rememberTicketSelection(movieId, selection) {
  selections.set(movieId, selection)
}

export function clearTicketSelection(movieId) {
  selections.delete(movieId)
}
