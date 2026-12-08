import { matchPath } from 'react-router-dom'

export function selectionNavigation(activeMovie, pathname) {
  const movieId = matchPath('/movies/:movieId/tickets', pathname)?.params.movieId || null
  if (pathname === '/login') return { activeMovie, releaseMovie: null }
  return {
    activeMovie: movieId,
    releaseMovie: activeMovie && activeMovie !== movieId ? activeMovie : null,
  }
}
