export function childSeatsForCount(seats, count) {
  return [...seats].sort((a, b) => a - b).slice(0, count)
}
