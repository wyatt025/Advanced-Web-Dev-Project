export const MOVIE_TABS = [
  { id: 'all', label: 'All Movies' },
  { id: 'now-showing', label: 'Now Showing' },
  { id: 'new', label: 'New' },
  { id: 'coming-soon', label: 'Coming Soon' },
]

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
      ...screening, movieId: movie.id, title: movie.title, rating: movie.rating,
    })))
    .sort((a, b) => new Date(a.date) - new Date(b.date) || a.title.localeCompare(b.title))
}
