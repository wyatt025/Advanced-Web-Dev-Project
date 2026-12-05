export function selectionDeadline(expiresAt, serverNow, requestStartedAt) {
  const remaining = Date.parse(expiresAt) - Date.parse(serverNow)
  return Number.isFinite(remaining) ? requestStartedAt + remaining : null
}

export function formatSelectionTime(deadline, now) {
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
