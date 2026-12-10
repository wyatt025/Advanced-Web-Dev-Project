export const SITE_PAGES = [
  { title: 'Home', path: '/', description: 'Rio Cinema front page', keywords: 'home start main' },
  { title: 'Movies', path: '/movies', description: 'Browse all movies, now showing, new and coming soon', keywords: 'films catalog browse new coming soon now showing' },
  { title: 'Screenings', path: '/screenings', description: 'Upcoming screenings by time and cinema', keywords: 'showtimes schedule times tickets cinema auditorium theater' },
  { title: 'Private Screenings', path: '/private-screenings', description: 'Request a private screening', keywords: 'private company event booking request' },
  { title: 'About Us', path: '/about', description: 'About Rio Cinema', keywords: 'about contact information cinema' },
  { title: 'Login / Register', path: '/login', description: 'Log in or create an account', keywords: 'login log in sign in register sign up account' },
  { title: 'My account', path: '/user', description: 'Your tickets, reservations and loyalty progress', keywords: 'account profile tickets reservations loyalty' },
]

export function normalizeSearchText(value) {
  return String(value ?? '').toLocaleLowerCase().trim()
}

function matchesAll(terms, fields) {
  const haystack = fields.map(normalizeSearchText).join(' ')
  return terms.every((term) => haystack.includes(term))
}

export function searchSite(query, movies = []) {
  // Split on whitespace so every typed word must match somewhere in the movie or page.
  const terms = normalizeSearchText(query).split(/\s+/).filter(Boolean)
  if (!terms.length) return { movies: [], pages: [] }

  return {
    movies: movies.filter((movie) => matchesAll(terms, [
      movie.title, movie.genre, movie.director, movie.actors, movie.rating,
    ])),
    pages: SITE_PAGES.filter((page) => matchesAll(terms, [page.title, page.description, page.keywords])),
  }
}

export const MIN_SUGGESTION_LENGTH = 3
const MAX_SUGGESTIONS = 6

export function buildSuggestions(query, movies) {
  const results = searchSite(query, movies)
  return [
    ...results.movies.map((movie) => ({ key: `movie-${movie.id}`, label: movie.title, kind: 'Movie', path: `/movies/${movie.id}` })),
    ...results.pages.map((page) => ({ key: `page-${page.path}`, label: page.title, kind: 'Page', path: page.path })),
  ].slice(0, MAX_SUGGESTIONS)
}
