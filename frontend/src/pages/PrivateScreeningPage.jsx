import { useEffect, useRef, useState } from 'react'
import { getPrivateScreeningOptions, sendPrivateScreeningRequest } from '../api/privateScreeningApi.js'
import './PrivateScreeningPage.css'

const emptyForm = { movieId: '', cinemaId: '', date: '', time: '', companyName: '', companyId: '', phone: '', email: '' }

export default function PrivateScreeningPage() {
  const [form, setForm] = useState(emptyForm)
  const [options, setOptions] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const submitting = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    getPrivateScreeningOptions(controller.signal).then((result) => {
      if (!controller.signal.aborted) { setOptions(result); setLoadError('') }
    }).catch((failure) => {
      if (!controller.signal.aborted) setLoadError(failure.message)
    })
    return () => controller.abort()
  }, [revision])

  function change(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  async function submit(event) {
    event.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setSending(true)
    setError('')
    setSent(false)
    try {
      await sendPrivateScreeningRequest({
        movieId: Number(form.movieId), cinemaId: Number(form.cinemaId),
        localStart: `${form.date}T${form.time}`, companyName: form.companyName,
        companyId: form.companyId, phone: form.phone, email: form.email,
      })
      setForm(emptyForm)
      setSent(true)
    } catch (failure) {
      setError(failure.message || 'Could not send your request.')
    } finally {
      submitting.current = false
      setSending(false)
    }
  }

  return <section className="private-screening">
    <h1>Private screenings for businesses</h1>
    <p>Request a private screening and our team will contact you. Sending a request does not reserve a screening.</p>
    {loadError && <p role="alert">{loadError} <button type="button" onClick={() => { setLoadError(''); setRevision((value) => value + 1) }}>Retry</button></p>}
    {!options && !loadError && <p role="status">Loading options...</p>}
    {options && <form className="private-screening__form" onSubmit={submit}>
      <label>Movie<select name="movieId" value={form.movieId} onChange={change} required>
        <option value="">Select a movie</option>
        {options.movies.map((movie) => <option key={movie.id} value={movie.id}>{movie.title}</option>)}
      </select></label>
      <label>Preferred cinema<select name="cinemaId" value={form.cinemaId} onChange={change} required>
        <option value="">Select a cinema</option>
        {options.cinemas.map((cinema) => <option key={cinema.id} value={cinema.id}>{cinema.name}</option>)}
      </select></label>
      <label>Preferred date<input type="date" name="date" value={form.date} onChange={change} required /></label>
      <label>Preferred time (Finland)<input type="time" name="time" value={form.time} onChange={change} required /></label>
      <label>Business name<input name="companyName" value={form.companyName} onChange={change} maxLength={255} required /></label>
      <label>Business ID<input name="companyId" value={form.companyId} onChange={change} maxLength={100} required /></label>
      <label>Contact phone<input type="tel" name="phone" value={form.phone} onChange={change} maxLength={50} required /></label>
      <label>Contact email<input type="email" name="email" value={form.email} onChange={change} maxLength={254} required /></label>
      {(!options.movies.length || !options.cinemas.length) && <p role="alert">No movie or cinema options are available at the moment.</p>}
      {error && <p role="alert">{error}</p>}
      {sent && <p role="status">Your request was sent. The cinema will contact you manually.</p>}
      <button type="submit" disabled={sending || !options.movies.length || !options.cinemas.length}>
        {sending ? 'Sending...' : 'Send request'}
      </button>
    </form>}
  </section>
}
