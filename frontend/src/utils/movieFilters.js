export const MOVIE_TABS = [
  { id: 'now-showing', label: 'Now Showing' },
  { id: 'new', label: 'New' },
  { id: 'coming-soon', label: 'Coming Soon' },
  { id: 'all', label: 'All Movies' },
]

export function formatRuntime(minutes) {
  const total = Number(minutes)
  if (!Number.isFinite(total) || total <= 0) return ''
  const hours = Math.floor(total / 60)
  const mins = total % 60
  return `${hours}hrs${mins}mins`
}

export function filterMovies(movies, tab) {
  switch (tab) {
    case 'now-showing':
      return movies.filter((movie) => !movie.comingSoon && movie.screenings?.length > 0)
    case 'new':
      return movies.filter((movie) => movie.isNewMovie)
    case 'coming-soon':
      return movies.filter((movie) => movie.comingSoon)
    default:
      return movies
  }
}

export function flattenScreenings(movies) {
  return movies
    .flatMap((movie) => (movie.screenings || []).map((screening) => ({
      ...screening, movieId: movie.id, title: movie.title, rating: movie.rating, runtimeMinutes: movie.runtimeMinutes,
    })))
    .sort((a, b) => new Date(a.date) - new Date(b.date) || a.title.localeCompare(b.title))
}
