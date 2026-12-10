import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { getMovies } from '../api/moviesApi.js'
import MovieBox from '../components/MovieBox.jsx'
import { MOVIE_TABS, filterMovies } from '../utils/movieFilters.js'
import './MoviesPage.css'

function MoviesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const tab = MOVIE_TABS.some(({ id }) => id === requestedTab) ? requestedTab : MOVIE_TABS[0].id
  const [movies, setMovies] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    getMovies(controller.signal)
      .then(setMovies)
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(error.message || 'Could not load movies.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [])

  const visibleMovies = filterMovies(movies, tab)

  return (
    <main className="movie-catalog">
      <header className="movie-catalog__heading">
        <h1>Movies</h1>
      </header>
      <div className="movie-tabs" role="tablist" aria-label="Movie filter">
        {MOVIE_TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`movie-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="movie-tab-panel"
            className={`movie-tabs__tab${tab === id ? ' is-active' : ''}`}
            onClick={() => setSearchParams(id === MOVIE_TABS[0].id ? {} : { tab: id })}
          >
            {label}
          </button>
        ))}
      </div>
      <section
        id="movie-tab-panel"
        role="tabpanel"
        aria-labelledby={`movie-tab-${tab}`}
        className="movie-catalog__grid"
      >
        {isLoading && <p role="status">Loading movies...</p>}
        {loadError && <p role="alert">{loadError}</p>}
        {!isLoading && !loadError && visibleMovies.length === 0 && (
          <p role="status">No movies in this category right now.</p>
        )}
        {!isLoading && !loadError && visibleMovies.map((movie) => (
          <MovieBox key={movie.id} {...movie} />
        ))}
      </section>
    </main>
  )
}

export default MoviesPage
