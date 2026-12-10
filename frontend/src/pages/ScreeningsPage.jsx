import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import SeatAvailabilityDialog from '../components/SeatAvailabilityDialog.jsx'
import { getMovies } from '../api/moviesApi.js'
import { flattenScreenings, formatRuntime } from '../utils/movieFilters.js'
import { screeningDateParts } from '../utils/screeningDates.js'
import '../admin/AdminDashboard.css'
import './ScreeningsPage.css'

function ScreeningsPage() {
  const [screenings, setScreenings] = useState([])
  const [query, setQuery] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [seatView, setSeatView] = useState(null)
  const closeSeatView = useCallback(() => setSeatView(null), [])

  useEffect(() => {
    const controller = new AbortController()

    getMovies(controller.signal)
      .then((movies) => setScreenings(flattenScreenings(movies)))
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(error.message || 'Could not load screenings.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [])

  const search = query.trim().toLocaleLowerCase()
  const visible = screenings.filter((item) => [item.title, item.cinema, item.auditorium, screeningDateParts(item.date).date]
    .some((value) => String(value ?? '').toLocaleLowerCase().includes(search)))

  return (
    <main className="screenings-page">
      <section className="admin-panel admin-movies admin-screenings screenings-page__panel">
        <h1>Screenings</h1>
        <label className="admin-field">
          <span className="admin-visually-hidden">Search screenings</span>
          <input
            type="search"
            placeholder="Movie, cinema or auditorium..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {isLoading && <p role="status">Loading screenings...</p>}
        {loadError && <p role="alert">{loadError}</p>}
        {!isLoading && !loadError && visible.length === 0 && (
          <p role="status">{screenings.length ? 'No screenings match your search.' : 'No upcoming screenings.'}</p>
        )}
        {!isLoading && !loadError && visible.length > 0 && (
          <ul className="admin-movies__list screenings-page__list">
            {visible.map((item) => {
              const { date, time } = screeningDateParts(item.date)
              return (
                <li className="admin-movies__row admin-screening-list-row" key={item.id}>
                  <div className="admin-movies__details admin-screening-list-details">
                    <div><strong>{item.title}:</strong> <span>{item.cinema}</span></div>
                    <div className="admin-screening-list-metadata">
                      <span>{time}</span><span>{date}</span><span>{item.auditorium}</span>
                      {formatRuntime(item.runtimeMinutes) && <span>Runtime: {formatRuntime(item.runtimeMinutes)}</span>}
                    </div>
                  </div>
                  <div className="admin-movies__actions screenings-page__actions">
                    <Link className="admin-action admin-action--gold" to={`/movies/${item.movieId}/tickets`}>Buy tickets</Link>
                    <button type="button" className="screenings-page__availability" onClick={() => setSeatView(item)}>
                      View seat availability
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
      {seatView && <SeatAvailabilityDialog screening={seatView} title={seatView.title} onClose={closeSeatView} />}
    </main>
  )
}

export default ScreeningsPage
