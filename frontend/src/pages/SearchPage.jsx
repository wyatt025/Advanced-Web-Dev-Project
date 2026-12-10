import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getMovies } from '../api/moviesApi.js'
import MovieBox from '../components/MovieBox.jsx'
import { searchSite } from '../utils/siteSearch.js'
import './SearchPage.css'

function SearchPage() {
  const [searchParams] = useSearchParams()
  const query = (searchParams.get('q') || '').trim()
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

  const results = searchSite(query, movies)
  const hasResults = results.movies.length > 0 || results.pages.length > 0

  return (
    <main className="movie-catalog search-page">
      <header className="movie-catalog__heading">
        <h1>{query ? `Search results for "${query}"` : 'Search'}</h1>
      </header>
      {!query && <p role="status">Type a movie or page name in the search bar.</p>}
      {query && results.pages.length > 0 && (
        <section aria-labelledby="search-pages-title">
          <h2 id="search-pages-title" className="search-page__title">Pages</h2>
          <ul className="search-page__pages">
            {results.pages.map((page) => (
              <li key={page.path}>
                <Link to={page.path}>
                  <strong>{page.title}</strong>
                  <span>{page.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {query && (
        <section aria-labelledby="search-movies-title">
          <h2 id="search-movies-title" className="search-page__title">Movies</h2>
          {isLoading && <p role="status">Searching movies...</p>}
          {loadError && <p role="alert">{loadError}</p>}
          {!isLoading && !loadError && results.movies.length === 0 && <p role="status">No movies found.</p>}
          <div className="movie-catalog__grid">
            {!isLoading && !loadError && results.movies.map((movie) => <MovieBox key={movie.id} {...movie} />)}
          </div>
        </section>
      )}
      {query && !isLoading && !loadError && !hasResults && <p role="status">Nothing matched your search.</p>}
    </main>
  )
}

export default SearchPage
