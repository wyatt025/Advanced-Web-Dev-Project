import { useEffect, useState } from 'react'
import { getMovies } from '../api/moviesApi.js'
import MovieBox from '../components/MovieBox.jsx'
import { isScreeningAtLocation } from '../utils/cinemaLocations.js'
import './HomePage.css'

function HomePage({ selectedLocation }) {
  const [movies, setMovies] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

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

  const newReleases = movies.filter((movie) => (
    movie.isNewMovie && movie.screenings?.some((screening) => isScreeningAtLocation(screening, selectedLocation))
  ))

  return (
    <main className="home-page">
      <section className="home-page__releases" aria-label={`New releases in ${selectedLocation}`}>
        {isLoading && <p role="status">Loading movies...</p>}
        {loadError && <p role="alert">{loadError}</p>}
        {!isLoading && !loadError && newReleases.length === 0 && (
          <p role="status">There are no new releases with upcoming screenings in {selectedLocation} right now.</p>
        )}
        {!isLoading && !loadError && newReleases.length > 0 && (
          <ul className="home-page__rail" aria-label={`New releases in ${selectedLocation}`} tabIndex={0}>
            {newReleases.map((movie) => (
              <li className="home-page__card" key={movie.id}>
                <MovieBox {...movie} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}

export default HomePage
