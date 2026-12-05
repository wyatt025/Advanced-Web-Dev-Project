import { selectionHeaders } from './seatSelectionApi.js';

const API_URL = import.meta.env?.VITE_API_URL || '';

export async function getLoyaltyProgress(signal) {
  const res = await fetch(API_URL + '/api/loyalty', { credentials: 'same-origin', cache: 'no-store', signal });
  if (!res.ok) throw new Error('Could not load loyalty progress.');
  return res.json();
}

export async function startCheckout(payload, selection = null) {
  const res = await fetch(API_URL + '/api/checkout-sessions', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...selectionHeaders(selection) },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const error = new Error(data?.error || 'Could not start checkout.');
    error.status = res.status;
    error.code = data?.code;
    throw error;
  }
  if (typeof data?.url !== 'string' || !data.url) {
    throw new Error('The server did not return a checkout link.');
  }
  return data;
}

export async function getBooking(id) {
  const res = await fetch(API_URL + '/api/bookings/' + encodeURIComponent(id));
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || 'Booking not found.');
  return data;
}