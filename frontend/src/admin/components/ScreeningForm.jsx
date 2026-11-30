import { useState } from 'react'
import { checkAdminScreenings, createAdminScreenings, updateAdminScreening } from '../../api/adminApi.js'
import { screeningLocalInput } from '../../utils/screeningDates.js'

export default function ScreeningForm({ screening, movies, auditoriums, requestConfirmation, onCancel, onSaved, onDelete }) {
  const isEditing = Boolean(screening)
  const restricted = isEditing && screening.reservationCount > 0
  const [movieId, setMovieId] = useState(screening ? String(screening.movieId) : '')
  const [cinemaIds, setCinemaIds] = useState(screening ? [String(screening.cinemaId)] : [])
  const [auditoriumIds, setAuditoriumIds] = useState(screening ? [String(screening.auditoriumId)] : [])
  const [date, setDate] = useState(() => screening ? screeningLocalInput(screening.date).slice(0, 10) : '')
  const [time, setTime] = useState(() => screening ? screeningLocalInput(screening.date).slice(11, 16) : '')
  const [queue, setQueue] = useState([])
  const [editingIndex, setEditingIndex] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cinemas = [...new Map(auditoriums.map((a) => [String(a.cinemaId), a.cinemaName])).entries()]
  const availableAuditoriums = auditoriums.filter((a) => cinemaIds.includes(String(a.cinemaId)))

  function clearFields() {
    setMovieId(screening ? String(screening.movieId) : '')
    setCinemaIds(screening ? [String(screening.cinemaId)] : [])
    setAuditoriumIds(screening ? [String(screening.auditoriumId)] : [])
    const localStart = screening ? screeningLocalInput(screening.date) : ''
    setDate(localStart.slice(0, 10))
    setTime(localStart.slice(11, 16))
    setEditingIndex(null)
    setError('')
  }

  async function acceptFields() {
    if (!movieId || !date || !time || !auditoriumIds.length || (isEditing && auditoriumIds.length !== 1)) {
      setError(isEditing ? 'Choose a movie, one auditorium and a date and time.' : 'Choose a movie, at least one auditorium and a date and time.')
      return
    }
    const additions = auditoriumIds.map((auditoriumId) => ({
      movieId: Number(movieId), auditoriumId: Number(auditoriumId), localStart: `${date}T${time}`,
    }))
    const remaining = editingIndex === null ? queue : queue.filter((_, index) => index !== editingIndex)
    const proposed = isEditing ? additions : [...remaining, ...additions]
    setBusy(true)
    setError('')
    try {
      await checkAdminScreenings(proposed, screening?.id)
      setQueue(proposed)
      clearFields()
    } catch (checkError) {
      setError(checkError.message || 'Could not check availability.')
    } finally {
      setBusy(false)
    }
  }

  function editItem(item, index) {
    const auditorium = auditoriums.find((a) => a.id === item.auditoriumId)
    if (!auditorium) {
      setError('This auditorium is no longer available. Remove this item and reload the form.')
      return
    }
    setMovieId(String(item.movieId))
    setCinemaIds([String(auditorium.cinemaId)])
    setAuditoriumIds([String(item.auditoriumId)])
    setDate(item.localStart.slice(0, 10))
    setTime(item.localStart.slice(11, 16))
    setEditingIndex(index)
    setError('')
  }

  function save() {
    if (!queue.length || editingIndex !== null || busy) return
    requestConfirmation({
      kind: 'confirm',
      title: isEditing ? 'Save changes to this screening?' : `Add ${queue.length} ${queue.length === 1 ? 'screening' : 'screenings'}?`,
      message: isEditing ? 'If reservations exist, customers are not automatically notified or refunded when the screening time changes.' : undefined,
      onConfirm: async () => {
        setBusy(true)
        setError('')
        try {
          if (isEditing) await updateAdminScreening(screening.id, queue[0])
          else await createAdminScreenings(queue)
          onSaved(isEditing)
        } catch (saveError) {
          setError(saveError.message || 'Could not save screenings.')
        } finally {
          setBusy(false)
        }
      },
    })
  }

  return (
    <section className="admin-panel admin-screening-form">
      <h1>{isEditing ? 'Edit screening' : 'Add screenings'}</h1>
      {restricted && <p>Reservations exist: only the time can be changed. Customers are not automatically notified or refunded.</p>}
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy} className="admin-screening-form__fields">
        <label className="admin-field">Movie
          <select value={movieId} disabled={restricted} onChange={(event) => setMovieId(event.target.value)}>
            <option value="">Select a movie</option>
            {movies.map((movie) => <option value={movie.id} key={movie.id}>{movie.title}</option>)}
          </select>
        </label>
        <div className="admin-screening-form__locations">
          <fieldset className="admin-screening-form__choices" disabled={restricted}>
            <legend>Cinemas (select one or more)</legend>
            <div className="admin-screening-form__choice-list">
              <label><input type="checkbox" checked={cinemas.length > 0 && cinemaIds.length === cinemas.length} disabled={cinemas.length === 0} onChange={(event) => {
                setCinemaIds(event.target.checked ? cinemas.map(([id]) => id) : [])
                if (!event.target.checked) setAuditoriumIds([])
              }} /> All cinemas</label>
              {cinemas.map(([id, name]) => <label key={id}><input type="checkbox" checked={cinemaIds.includes(id)} onChange={(event) => {
                setCinemaIds((current) => event.target.checked ? [...current, id] : current.filter((value) => value !== id))
                if (!event.target.checked) {
                  setAuditoriumIds((current) => current.filter((value) => !auditoriums.some((a) => String(a.id) === value && String(a.cinemaId) === id)))
                }
              }} /> {name}</label>)}
            </div>
          </fieldset>
          <fieldset className="admin-screening-form__choices" disabled={restricted}>
            <legend>Theaters ({isEditing ? 'select one' : 'select one or more'})</legend>
            <div className="admin-screening-form__choice-list">
              {availableAuditoriums.length === 0 && <span>Select a cinema first.</span>}
              {!isEditing && <label><input type="checkbox" disabled={availableAuditoriums.length === 0} checked={availableAuditoriums.length > 0 && availableAuditoriums.every((auditorium) => auditoriumIds.includes(String(auditorium.id)))} onChange={(event) => {
                setAuditoriumIds(event.target.checked ? availableAuditoriums.map((auditorium) => String(auditorium.id)) : [])
              }} /> All theaters</label>}
              {availableAuditoriums.map((auditorium) => {
                const id = String(auditorium.id)
                return <label key={id}><input type="checkbox" checked={auditoriumIds.includes(id)} onChange={(event) => {
                  setAuditoriumIds((current) => event.target.checked
                    ? (isEditing ? [id] : [...current, id])
                    : current.filter((value) => value !== id))
                }} /> {auditorium.cinemaName} - {auditorium.name}</label>
              })}
            </div>
          </fieldset>
        </div>
        <div className="admin-screening-date-time">
          <label className="admin-field">Screening date
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label className="admin-field">Screening time (Finland)
            <input type="time" value={time} onChange={(event) => setTime(event.target.value)} />
          </label>
        </div>
        <div className="admin-screening-form__field-actions">
          <button type="button" className="admin-action admin-action--green" onClick={acceptFields}>{editingIndex !== null ? 'Confirm changes' : 'Add screening(s)'}</button>
          <button type="button" className="admin-action admin-action--gold" onClick={clearFields}>Cancel</button>
        </div>
      </fieldset>
      <h2>Screenings to {isEditing ? 'save' : 'add'}</h2>
      <ul className="admin-movies__list admin-screening-queue">
        {queue.length === 0 && <li className="admin-movies__row">No screenings queued.</li>}
        {queue.map((item, index) => {
          const auditorium = auditoriums.find((a) => a.id === item.auditoriumId)
          const movie = movies.find((m) => m.id === item.movieId)
          return <li className="admin-movies__row" key={`${item.movieId}-${item.auditoriumId}-${item.localStart}`}>
            <div className="admin-movies__details"><strong>{movie?.title}</strong><span>{item.localStart.slice(8, 10)}.{item.localStart.slice(5, 7)}.{item.localStart.slice(0, 4)} {item.localStart.slice(11)} (Finland)</span><span>{auditorium?.name}, {auditorium?.cinemaName}</span></div>
            <div className="admin-movies__actions"><button type="button" className="admin-action admin-action--gold" disabled={busy} onClick={() => editItem(item, index)}>Edit</button><button type="button" className="admin-action admin-action--red" disabled={busy} onClick={() => { setQueue(queue.filter((_, i) => i !== index)); clearFields() }}>Remove</button></div>
          </li>
        })}
      </ul>
      <div className="admin-screening-form__actions">
        <button type="button" className="admin-action admin-action--green" disabled={!queue.length || editingIndex !== null || busy} onClick={save}>Confirm</button>
        <button type="button" className="admin-action admin-action--gold" disabled={busy} onClick={onCancel}>Cancel</button>
        {isEditing && <button type="button" className="admin-action admin-action--red" disabled={busy} onClick={() => onDelete(screening)}>Delete</button>}
      </div>
    </section>
  )
}
