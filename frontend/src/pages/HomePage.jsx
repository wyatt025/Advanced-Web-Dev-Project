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
  const railRef = useRef(null)
  const dragState = useRef(null)
  const suppressClick = useRef(false)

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

  useEffect(() => {
    function handleMouseMove(event) {
      const drag = dragState.current
      const rail = railRef.current
      if (!drag || !rail) return

      const distance = event.clientX - drag.startX
      if (!drag.moved && Math.abs(distance) < 5) return

      drag.moved = true
      rail.classList.add('is-dragging')
      rail.scrollLeft = drag.startScrollLeft - distance
      event.preventDefault()
    }

    function handleMouseUp() {
      const drag = dragState.current
      if (!drag) return

      if (drag.moved) {
        suppressClick.current = true
        window.setTimeout(() => { suppressClick.current = false }, 0)
      }
      dragState.current = null
      railRef.current?.classList.remove('is-dragging')
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [])

  const categoryMovies = filterMovies(movies, selectedTab)
  const visibleMovies = categoryMovies.filter((movie) => {
    if (selectedLocation === 'All') return true
    const screenings = movie.screenings || []
    if (screenings.length === 0) return selectedTab !== 'new'
    return screenings.some((screening) => isScreeningAtLocation(screening, selectedLocation))
  })

  function startMouseDrag(event) {
    if (event.button !== 0 || !railRef.current) return
    dragState.current = {
      startX: event.clientX,
      startScrollLeft: railRef.current.scrollLeft,
      moved: false,
    }
  }

  function stopMovieClick(event) {
    if (!suppressClick.current) return
    event.preventDefault()
    event.stopPropagation()
    suppressClick.current = false
  }

  function scrollMovies(direction) {
    const rail = railRef.current
    if (!rail) return
    const card = rail.querySelector('.home-page__card')
    const distance = card ? card.getBoundingClientRect().width + 20 : rail.clientWidth * 0.8
    rail.scrollBy({ left: direction * distance, behavior: 'smooth' })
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
            <div className="home-page__carousel-controls">
              <button type="button" aria-label="Scroll movies left" onClick={() => scrollMovies(-1)}>
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M15 5 8 12l7 7" />
                </svg>
              </button>
              <button type="button" aria-label="Scroll movies right" onClick={() => scrollMovies(1)}>
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="m9 5 7 7-7 7" />
                </svg>
              </button>
            </div>
            <ul
              className="home-page__rail"
              id="home-movie-carousel"
              aria-label={`${MOVIE_TABS.find(({ id }) => id === selectedTab)?.label} in ${selectedLocation}`}
              tabIndex={0}
              ref={railRef}
              onMouseDown={startMouseDrag}
              onClickCapture={stopMovieClick}
            >
              {visibleMovies.map((movie) => (
                <li className="home-page__card" key={movie.id}>
                  <MovieBox {...movie} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </main>
  )
}

export default HomePage
