import { useEffect, useState } from 'react'
import { getCompanyBookingRequests, updateCompanyBookingRequest } from '../api/privateScreeningApi.js'
import { formatScreeningDate } from '../utils/screeningDates.js'
import './CompanyBookingRequests.css'

const statuses = ['pending', 'confirmed', 'cancelled']

export function CompanyBookingRequest({ item, saving, onUpdate }) {
  return <li>
    <div className="company-requests__heading">
      <h2>{item.companyName}</h2>
      <strong className={`company-requests__status company-requests__status--${item.status}`}>{item.status}</strong>
    </div>
    <dl>
      <dt>Business ID</dt><dd>{item.companyId}</dd>
      <dt>Movie</dt><dd>{item.movieTitle}</dd>
      <dt>Cinema</dt><dd>{item.cinemaName}</dd>
      <dt>Requested time (Finland)</dt><dd>{formatScreeningDate(item.requestedAt)}</dd>
      <dt>Phone</dt><dd>{item.phone}</dd>
      <dt>Email</dt><dd>{item.email}</dd>
      <dt>Submitted (Finland)</dt><dd>{formatScreeningDate(item.createdAt)}</dd>
    </dl>
    <div className="company-requests__actions">{statuses.filter((status) => status !== item.status).map((status) =>
      <button key={status} type="button" className={`admin-action admin-action--${status === 'confirmed' ? 'green' : status === 'cancelled' ? 'red' : 'gold'}`}
        disabled={saving} onClick={() => onUpdate(item, status)}>
        Mark {status}
      </button>
    )}</div>
  </li>
}

export default function CompanyBookingRequests() {
  const [requests, setRequests] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [saving, setSaving] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    getCompanyBookingRequests(controller.signal).then((result) => {
      if (!controller.signal.aborted) { setRequests(result); setError('') }
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message)
    })
    return () => controller.abort()
  }, [revision])

  async function update(item, status) {
    setSaving(item.id)
    setError('')
    setNotice('')
    try {
      await updateCompanyBookingRequest(item.id, item.status, status)
      setRequests((current) => current.map((request) => request.id === item.id ? { ...request, status } : request))
      setNotice('Status updated. Contact the business manually; confirmation does not create a booking.')
    } catch (failure) {
      setError(failure.message || 'Could not update the request.')
    } finally {
      setSaving(null)
    }
  }

  return <section className="admin-panel company-requests">
    <h1>Company booking requests</h1>
    <p>Contact the business manually. Confirming a request does not create a screening or booking; create it separately.</p>
    {error && <p role="alert">{error} <button type="button" className="admin-action admin-action--gold" onClick={() => setRevision((value) => value + 1)}>Reload</button></p>}
    {notice && <p role="status">{notice}</p>}
    {!requests && !error && <p role="status">Loading requests...</p>}
    {requests && requests.length === 0 && <p>No company booking requests yet.</p>}
    {requests && <ul className="company-requests__list">{requests.map((item) =>
      <CompanyBookingRequest key={item.id} item={item} saving={saving !== null} onUpdate={update} />
    )}</ul>}
  </section>
}
