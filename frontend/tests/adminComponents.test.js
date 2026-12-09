import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'

test('extracted admin components render their existing forms and views', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom' })
  t.after(() => server.close())
  const load = async (name) => (await server.ssrLoadModule(`/src/admin/components/${name}.jsx`)).default
  const render = (component, props) => renderToStaticMarkup(React.createElement(component, props))
  const noop = () => {}

  const AdminMovieForm = (await server.ssrLoadModule('/src/admin/AdminMovieForm.jsx')).default
  const movieForm = render(AdminMovieForm, {
    movie: { id: 1, title: 'Movie', price: '12.50', is_new_movie: 1 },
    requestConfirmation: noop, onCancel: noop, onSaved: noop, onDelete: noop,
  })
  assert.ok(movieForm.indexOf('New movie') < movieForm.indexOf('Base ticket price'))
  assert.ok(movieForm.indexOf('Base ticket price') < movieForm.indexOf('Standard ticket price'))
  assert.ok(movieForm.includes('14.38'))

  const MovieBox = (await server.ssrLoadModule('/src/components/MovieBox.jsx')).default
  const movieBox = renderToStaticMarkup(React.createElement(MemoryRouter, null,
    React.createElement(MovieBox, { id: 1, title: 'Movie', comingSoon: true, isNewMovie: true })))
  assert.ok(movieBox.includes('Coming Soon'))
  assert.ok(movieBox.includes('New Movie'))

  const ScreeningForm = await load('ScreeningForm')
  const screeningForm = render(ScreeningForm, {
    screening: null, movies: [], auditoriums: [], requestConfirmation: noop,
    onCancel: noop, onSaved: noop, onDelete: noop,
  })
  assert.ok(screeningForm.includes('Add screenings'))
  assert.ok(screeningForm.includes('No screenings queued.'))

  const ScreeningDetails = await load('ScreeningDetails')
  const screeningDetails = render(ScreeningDetails, {
    screening: {
      title: 'Test movie', date: '2026-12-01T10:00:00Z', auditorium: 'Theater 1',
      cinema: 'Oulu', seatCapacity: 2, accessibleSeatCount: 0, takenSeats: [1],
    },
    onBack: noop, onEdit: noop, onMovie: noop, onReservations: noop,
  })
  assert.ok(screeningDetails.includes('Screening: Test movie'))
  assert.ok(screeningDetails.includes('Row 1, seat 1, reserved'))

  const ReservationForm = await load('ReservationForm')
  const reservationForm = render(ReservationForm, { requestConfirmation: noop, onCancel: noop, onSaved: noop })
  assert.ok(reservationForm.includes('Add unpaid booking'))
  assert.ok(reservationForm.includes('Browse screenings'))
  assert.ok(render(ReservationForm, { requestConfirmation: noop, onCancel: noop, onSaved: noop, advanceReservation: true }).includes('Add reservation'))

  const { default: AdminReservations, displayReservationStatus, ReservationStatusFilter } =
    await server.ssrLoadModule('/src/admin/AdminReservations.jsx')
  const renderAdminList = (purchases) => renderToStaticMarkup(
    React.createElement(MemoryRouter, null, React.createElement(AdminReservations, { purchases, requestConfirmation: noop }))
  )
  assert.ok(renderAdminList(false).includes('<h1>Reservations</h1>'))
  assert.ok(renderAdminList(true).includes('<h1>Ticket Purchases</h1>'))
  assert.ok(renderAdminList(true).includes('Add unpaid booking'))
  assert.equal(displayReservationStatus({ advanceReservation: true, status: 'unpaid' }), 'Unpaid')
  assert.equal(displayReservationStatus({ advanceReservation: false, status: 'unpaid' }), 'Unpaid')
  assert.equal(displayReservationStatus({ advanceReservation: false, status: 'pending_payment' }), 'Pending payment')
  assert.equal(displayReservationStatus({ advanceReservation: true, status: 'paid' }), 'Paid reservation')
  const reservationFilter = render(ReservationStatusFilter, { purchases: false, status: '', onChange: noop })
  const purchaseFilter = render(ReservationStatusFilter, { purchases: true, status: '', onChange: noop })
  assert.ok(reservationFilter.includes('value="reservation:unpaid">Unpaid</option>'))
  assert.ok(purchaseFilter.includes('value="reservation:unpaid">Unpaid reservations</option>'))
  assert.ok(purchaseFilter.includes('value="unpaid">Unpaid (all bookings)</option>'))
  assert.ok(!purchaseFilter.includes('Reservation pending payment'))

  const SeatPicker = await load('SeatPicker')
  const seats = render(SeatPicker, {
    screening: { seatCapacity: 2, accessibleSeatCount: 0, takenSeats: [1] }, selected: [2], onChange: noop,
  })
  assert.ok(seats.includes('Row 1, seat 1, reserved'))
  assert.ok(seats.includes('aria-pressed="true"'))

  const LocationForm = await load('LocationForm')
  const locationForm = render(LocationForm, {
    kind: 'theaters', item: null, cinemas: [{ id: 1, name: 'Oulu', isOpen: true }],
    cinemaFilter: 1, isOpen: (item) => Boolean(item.isOpen),
    requestConfirmation: noop, onCancel: noop, onSaved: noop,
  })
  assert.ok(locationForm.includes('Add theater'))
  assert.ok(locationForm.includes('Oulu'))
  assert.ok(locationForm.includes('Accessible seats'))

  const UserForm = await load('UserForm')
  const userForm = render(UserForm, {
    user: null, roleLabels: { user: 'User', employee: 'Employee', admin: 'Admin' },
    requestConfirmation: noop, onCancel: noop, onSaved: noop, onDelete: noop,
  })
  assert.ok(userForm.includes('Add user'))
  assert.ok(userForm.includes('Select a role'))

  const ConfirmationDialog = await load('ConfirmationDialog')
  const confirmation = render(ConfirmationDialog, {
    confirmation: { kind: 'delete', title: 'Delete this item?' }, onDismiss: noop,
  })
  assert.ok(confirmation.includes('Delete this item?'))
  assert.ok(confirmation.includes('>Yes</button>'))
  assert.ok(confirmation.includes('>No</button>'))
  const wheelchairConfirmation = render(ConfirmationDialog, {
    confirmation: { kind: 'confirm', title: 'Wheelchair space', confirmLabel: 'Okay', cancelLabel: 'Cancel', confirmStyle: 'gold' },
    onDismiss: noop,
  })
  assert.ok(wheelchairConfirmation.includes('admin-action--gold'))
  assert.ok(wheelchairConfirmation.includes('>Okay</button>'))
  assert.ok(wheelchairConfirmation.includes('>Cancel</button>'))
})
