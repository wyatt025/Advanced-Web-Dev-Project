import { useEffect, useState } from 'react'
import { deleteAdminLocation, getAdminLocations } from '../api/adminApi.js'
import LocationForm from './components/LocationForm.jsx'
import { filterLocations } from './locationFilter.js'

const isOpen = (item) => Boolean(item.isOpen)

export default function AdminLocations({ requestConfirmation }) {
  const [locations, setLocations] = useState({ cinemas: [], theaters: [] })
  const [section, setSection] = useState('list')
  const [kind, setKind] = useState('cinemas')
  const [selected, setSelected] = useState(null)
  const [cinemaFilter, setCinemaFilter] = useState(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    getAdminLocations().then((data) => {
      if (!Array.isArray(data.cinemas) || !Array.isArray(data.theaters)) throw new Error('Invalid location list.')
      if (active) { setLocations(data); setError('') }
    }).catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [revision])

  function saved(message) {
    setNotice(message); setError(''); setSelected(null); setSection('list')
    setLoading(true); setRevision((value) => value + 1)
  }
  function remove(type, item) {
    requestConfirmation({
      kind: 'delete', title: `Delete ${item.name}?`,
      message: 'This permanently deletes associated screenings, bookings and reservations. Paid bookings are not refunded and customers are not notified. Locations with pending-payment bookings cannot be deleted.',
      onConfirm: async () => {
        try {
          await deleteAdminLocation(type, item.id)
          if (type === 'cinemas' && cinemaFilter === item.id) setCinemaFilter(null)
          saved(`${type === 'cinemas' ? 'Cinema' : 'Theater'} deleted.`)
        } catch (deleteError) { setError(deleteError.message) }
      },
    })
  }
  function details(type, item) { setKind(type); setSelected(item); setError(''); setNotice(''); setSection('details') }
  const { cinemas, theaters } = filterLocations(locations, query, cinemaFilter)

  return <>
    {error && <p className="admin-feedback" role="alert">{error}</p>}
    {notice && <p className="admin-feedback" role="status">{notice}</p>}
    {section === 'list' && <section className="admin-panel admin-movies">
      <h1>Locations</h1>
      <label className="admin-field"><span className="admin-visually-hidden">Search locations</span><input type="search" placeholder="Search name or address..." value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      {loading ? <p role="status">Loading locations...</p> : error ? <button type="button" className="admin-action admin-action--gold" onClick={() => { setLoading(true); setRevision((value) => value + 1) }}>Retry</button> :
        <div className="admin-location-lists">
          <section aria-labelledby="cinemas-title">
            <div className="admin-location-heading"><h2 id="cinemas-title">Cinemas</h2><button type="button" className="admin-action admin-action--green" onClick={() => { setKind('cinemas'); setSelected(null); setSection('add'); setNotice('') }}>Add cinema</button></div>
            <button type="button" className="admin-action admin-action--neutral" aria-pressed={!cinemaFilter} onClick={() => setCinemaFilter(null)}>All cinemas</button>
            <ul className="admin-movies__list admin-location-list">{cinemas.length === 0 ? <li className="admin-movies__row">No cinemas found.</li> : cinemas.map((cinema) => <li className="admin-movies__row admin-location-row" key={cinema.id}>
              <button type="button" className="admin-location-select" aria-pressed={cinemaFilter === cinema.id} onClick={() => setCinemaFilter(cinemaFilter === cinema.id ? null : cinema.id)}><strong>{cinema.name}</strong><span>{cinema.address || 'No address'} · {isOpen(cinema) ? 'Open' : 'Closed'}</span></button>
              <div className="admin-movies__actions"><button type="button" className="admin-action admin-action--gold" onClick={() => details('cinemas', cinema)}>Details</button><button type="button" className="admin-action admin-action--gold" onClick={() => { setKind('cinemas'); setSelected(cinema); setError(''); setSection('edit') }}>Edit</button><button type="button" className="admin-action admin-action--red" onClick={() => remove('cinemas', cinema)}>Delete</button></div>
            </li>)}</ul>
          </section>
          <section aria-labelledby="theaters-title">
            <div className="admin-location-heading"><h2 id="theaters-title">Theaters</h2><button type="button" className="admin-action admin-action--green" onClick={() => { setKind('theaters'); setSelected(null); setSection('add'); setNotice('') }}>Add theater</button></div>
            <p>{cinemaFilter ? `Showing theaters at ${locations.cinemas.find((item) => item.id === cinemaFilter)?.name || 'selected cinema'}` : 'Showing all cinemas'}</p>
            <ul className="admin-movies__list admin-location-list">{theaters.length === 0 ? <li className="admin-movies__row">No theaters found.</li> : theaters.map((theater) => <li className="admin-movies__row admin-location-row" key={theater.id}>
              <div className="admin-movies__details"><strong>{theater.name}</strong><span>{theater.cinemaName} · {isOpen(theater) ? 'Open' : 'Closed'}</span></div>
              <div className="admin-movies__actions"><button type="button" className="admin-action admin-action--gold" onClick={() => details('theaters', theater)}>Details</button><button type="button" className="admin-action admin-action--gold" onClick={() => { setKind('theaters'); setSelected(theater); setError(''); setSection('edit') }}>Edit</button><button type="button" className="admin-action admin-action--red" onClick={() => remove('theaters', theater)}>Delete</button></div>
            </li>)}</ul>
          </section>
        </div>}
    </section>}
    {section === 'details' && selected && <section className="admin-panel">
      <div className="admin-detail-toolbar"><button type="button" className="admin-action admin-action--gold" onClick={() => setSection('list')}>Back to locations</button><div className="admin-detail-toolbar__actions"><button type="button" className="admin-action admin-action--gold" onClick={() => setSection('edit')}>Edit</button><button type="button" className="admin-action admin-action--red" onClick={() => remove(kind, selected)}>Delete</button></div></div>
      <h1>{selected.name}</h1><p><strong>Status:</strong> {isOpen(selected) ? 'Open' : 'Closed'}</p>
      {kind === 'cinemas' ? <><p><strong>Address:</strong> {selected.address || 'Not provided'}</p><p><strong>Phone:</strong> {selected.phone || 'Not provided'}</p></> : <><p><strong>Cinema:</strong> {selected.cinemaName}</p><p><strong>Total seats:</strong> {selected.maxSeats}</p><p><strong>Accessible seats:</strong> {selected.accessibleSeats}</p></>}
    </section>}
    {(section === 'add' || section === 'edit') && <LocationForm isOpen={isOpen} key={`${kind}-${selected?.id || 'new'}`} kind={kind} item={section === 'edit' ? selected : null} cinemas={locations.cinemas} cinemaFilter={cinemaFilter} requestConfirmation={requestConfirmation} onSaved={saved} onCancel={() => requestConfirmation({ kind: 'cancel', title: 'Discard your changes?', onConfirm: () => { setError(''); setSection('list') } })} />}
  </>
}
