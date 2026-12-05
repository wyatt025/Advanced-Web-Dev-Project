export function requiresAgeId(rating) {
  if (typeof rating !== 'string') return false
  // Match a numeric age, optionally prefixed by K or suffixed with +.
  const match = /^(?:K\s*-?\s*)?(\d{1,2})\s*\+?$/i.exec(rating.trim())
  return match !== null && Number(match[1]) >= 18
}
