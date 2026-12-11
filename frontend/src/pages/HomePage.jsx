import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { getMovies } from '../api/moviesApi.js'
import MovieBox from '../components/MovieBox.jsx'
import { isScreeningAtLocation } from '../utils/cinemaLocations.js'
import { MOVIE_TABS, filterMovies } from '../utils/movieFilters.js'
import './HomePage.css'

function HomePage({ selectedLocation, onLocationChange }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const selectedTab = MOVIE_TABS.some(({ id }) => id === requestedTab) ? requestedTab : MOVIE_TABS[0].id
  const [movies, setMovies] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const movieRail = useRef(null)

  useEffect(() => {
    const controller = new AbortController()

    getMovies(controller.signal)
      .then(setMovies)
      .catch((error) => {
        if (!controller.signal.aborted) {
          setLoadError(error.message || 'Could not load movies.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [])

  const categoryMovies = filterMovies(movies, selectedTab)
  const visibleMovies = categoryMovies.filter((movie) => {
    if (selectedLocation === 'All') return true
    const screenings = movie.screenings || []
    if (screenings.length === 0) return selectedTab !== 'new'
    return screenings.some((screening) => isScreeningAtLocation(screening, selectedLocation))
  })

  function scrollMoviesRight() {
    const rail = movieRail.current
    if (rail) rail.scrollBy({ left: rail.clientWidth * 0.8, behavior: 'smooth' })
  }

  return (
    <main className="home-page">
      <header className="home-page__header">
        <div className="home-page__location-selector" role="group" aria-label="Select cinema location">
          {['Tampere', 'Oulu', 'All'].map((location) => (
            <button
              className={`home-page__location-button${selectedLocation === location ? ' is-active' : ''}`}
              type="button"
              key={location}
              aria-pressed={selectedLocation === location}
              onClick={() => onLocationChange(location)}
            >
              {location}
            </button>
          ))}
        </div>
      </header>
      <div className="home-page__tabs" role="tablist" aria-label="Movie category">
        {MOVIE_TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`home-movie-tab-${id}`}
            aria-selected={selectedTab === id}
            aria-controls="home-movie-tab-panel"
            className={`home-page__tab${selectedTab === id ? ' is-active' : ''}`}
            onClick={() => setSearchParams(id === MOVIE_TABS[0].id ? {} : { tab: id })}
          >
            {label}
          </button>
        ))}
      </div>
      <section
        id="home-movie-tab-panel"
        role="tabpanel"
        aria-labelledby={`home-movie-tab-${selectedTab}`}
        className="home-page__releases"
      >
        {isLoading && <p role="status">Loading movies...</p>}
        {loadError && <p role="alert">{loadError}</p>}
        {!isLoading && !loadError && visibleMovies.length === 0 && (
          <p role="status">No movies in this category for {selectedLocation}.</p>
        )}
        {!isLoading && !loadError && visibleMovies.length > 0 && (
          <div className="home-page__carousel">
            <ul
              className="home-page__rail"
              id="home-movie-rail"
              aria-label={`${MOVIE_TABS.find(({ id }) => id === selectedTab)?.label} in ${selectedLocation}`}
              ref={movieRail}
              tabIndex={0}
            >
              {visibleMovies.map((movie) => (
                <li className="home-page__card" key={movie.id}>
                  <MovieBox {...movie} />
                </li>
              ))}
            </ul>
            <button
              className="home-page__scroll-right"
              type="button"
              aria-label="Scroll movies to the right"
              aria-controls="home-movie-rail"
              onClick={scrollMoviesRight}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                <path d="M4 12h15M13 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        )}
      </section>
    </main>
  )
}

export default HomePage
