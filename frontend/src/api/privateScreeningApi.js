async function request(url, options = {}) {
  const response = await fetch(url, { cache: 'no-store', ...options })
  if (!response.ok) {
    let message = `Request failed (HTTP ${response.status}).`
    if ((response.headers.get('content-type') || '').includes('application/json')) {
      const body = await response.json()
      if (typeof body.error === 'string') message = body.error
    }
    throw new Error(message)
  }
  return response.json()
}

export async function getPrivateScreeningOptions(signal) {
  const result = await request('/api/user/private-screening-requests/options', { signal })
  if (!Array.isArray(result.movies) || !Array.isArray(result.cinemas)) {
    throw new Error('The server returned invalid movie or cinema options.')
  }
  return result
}

export function sendPrivateScreeningRequest(data) {
  return request('/api/user/private-screening-requests', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  })
}

export async function getCompanyBookingRequests(signal) {
  const result = await request('/api/admin/company-booking-requests', { signal })
  if (!Array.isArray(result)) throw new Error('The server returned an invalid request list.')
  return result
}

export function updateCompanyBookingRequest(id, expectedStatus, status) {
  return request(`/api/admin/company-booking-requests/${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedStatus, status }),
  })
}
