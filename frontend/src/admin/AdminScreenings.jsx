import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  getAdminScreenings, getAdminScreening, getMovies, getOpenAuditoriums,
  deleteAdminScreening,
} from '../api/adminApi.js'
import { formatScreeningDate, screeningDateParts } from '../utils/screeningDates.js'
import ScreeningForm from './components/ScreeningForm.jsx'
import ScreeningDetails from './components/ScreeningDetails.jsx'
import '../pages/TicketPage.css'

export default function AdminScreenings({ requestConfirmation }) {
  const navigate = useNavigate()
  const { state: navigationState } = useLocation()
  const [movieFilter, setMovieFilter] = useState(() => navigationState?.movieId ? { id: navigationState.movieId, title: navigationState.movieTitle } : null)
  const [screenings, setScreenings] = useState([])
  const [movies, setMovies] = useState([])
  const [auditoriums, setAuditoriums] = useState([])
  const [section, setSection] = useState('list')
  const [selected, setSelected] = useState(null)
  const [query, setQuery] = useState('')
  const [period, setPeriod] = useState('upcoming')
  const [showFilters, setShowFilters] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    Promise.all([getAdminScreenings(), getMovies(), getOpenAuditoriums(controller.signal)])
      .then(([items, movieItems, auditoriumItems]) => {
        if (!Array.isArray(items) || !Array.isArray(movieItems)) throw new Error('The server returned an invalid list.')
        if (active) { setScreenings(items); setMovies(movieItems); setAuditoriums(auditoriumItems); setNow(Date.now()); setError('') }
      })
      .catch((loadError) => { if (active) setError(loadError.message || 'Could not load screenings.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false; controller.abort() }
  }, [revision])

  async function openDetails(item) {
    setError('')
    setLoading(true)
    try {
      setSelected(await getAdminScreening(item.id))
      setSection('details')
      setNotice('')
    } catch (loadError) { setError(loadError.message || 'Could not load screening.') }
    finally { setLoading(false) }
  }

  function requestDelete(item) {
    requestConfirmation({
      kind: 'delete', title: `Delete screening of ${item.title}?`,
      message: 'Deleting this screening permanently deletes its database reservations. Customers are not automatically notified or refunded.',
      onConfirm: async () => {
        setError('')
        try {
          await deleteAdminScreening(item.id)
          setSection('list'); setSelected(null); setNotice('Screening deleted.'); setRevision((value) => value + 1)
        } catch (deleteError) { setError(deleteError.message || 'Could not delete the screening.') }
      },
    })
  }

  const filtered = screenings.filter((item) => {
    const isUpcoming = new Date(item.date).getTime() >= now
    const search = query.trim().toLocaleLowerCase()
    return (!movieFilter || item.movieId === movieFilter.id) &&
      (period === 'all' || (period === 'upcoming' ? isUpcoming : !isUpcoming)) &&
      [item.title, item.imdbId, item.cinema, item.auditorium, formatScreeningDate(item.date)].some((value) => String(value ?? '').toLocaleLowerCase().includes(search))
  })

  return <>
    {error && <p className="admin-feedback" role="alert">{error}</p>}
    {notice && <p className="admin-feedback" role="status">{notice}</p>}
    {section === 'list' && <section className="admin-panel admin-movies admin-screenings">
      <h1>Screenings</h1>
      <div className="admin-movies__toolbar">
        <label className="admin-field"><span className="admin-visually-hidden">Search screenings</span><input type="search" placeholder="Movie, IMDb ID, cinema or auditorium..." value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <button type="button" className="admin-action admin-action--neutral" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filters</button>
        <button type="button" className="admin-action admin-action--green" disabled={loading || Boolean(error)} onClick={() => { setSection('add'); setNotice('') }}>Add screening</button>
      </div>
      {showFilters && <div className="admin-movies__filters"><label className="admin-field">Screening time<select value={period} onChange={(event) => setPeriod(event.target.value)}><option value="upcoming">Upcoming</option><option value="past">Past</option><option value="all">All</option></select></label></div>}
      {movieFilter && <p>Showing screenings for {movieFilter.title}. <button type="button" className="admin-action admin-action--neutral" onClick={() => setMovieFilter(null)}>Clear movie filter</button></p>}
      {loading ? <p role="status">Loading screenings...</p> : error ? <button className="admin-action admin-action--gold" onClick={() => { setLoading(true); setRevision((value) => value + 1) }}>Retry</button> : filtered.length === 0 ? <p>No screenings match your search.</p> :
        <ul className="admin-movies__list">{filtered.map((item) => {
          const { date, time } = screeningDateParts(item.date)
          return <li className="admin-movies__row admin-screening-list-row" key={item.id}>
            <div className="admin-movies__details admin-screening-list-details">
              <div><strong>{item.title}:</strong> <span>{item.cinema}</span></div>
              <div className="admin-screening-list-metadata"><span>{time}</span><span>{date}</span><span>{item.auditorium}</span></div>
            </div>
            <div className="admin-movies__actions"><button className="admin-action admin-action--gold" onClick={() => openDetails(item)}>Details</button><button className="admin-action admin-action--red" onClick={() => requestDelete(item)}>Delete</button></div>
          </li>
        })}</ul>}
    </section>}
    {section === 'details' && selected && <ScreeningDetails screening={selected} onBack={() => setSection('list')} onEdit={() => setSection('edit')} onMovie={() => navigate('/admin/movies', { state: { movieId: selected.movieId } })} onReservations={() => navigate('/admin/ticket-purchases', { state: { screeningId: selected.id, screeningTitle: selected.title } })} />}
    {(section === 'add' || section === 'edit') && <ScreeningForm key={section === 'edit' ? selected.id : 'add'} screening={section === 'edit' ? selected : null} movies={movies} auditoriums={auditoriums} requestConfirmation={requestConfirmation} onDelete={requestDelete}
      onCancel={() => requestConfirmation({ kind: 'cancel', title: 'Discard your changes?', onConfirm: () => { setError(''); setSection(section === 'edit' ? 'details' : 'list') } })}
      onSaved={(edited) => { setSection('list'); setSelected(null); setNotice(edited ? 'Screening updated.' : 'Screenings added.'); setRevision((value) => value + 1) }} />}
  </>
}
