import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { requiresAgeId } from '../src/utils/ageRating.js'

test('age ID notice applies only to recognized numeric ratings of 18 or higher', () => {
  for (const rating of ['18', '18+', 'K-18', 'k18', ' K 18 ', '21']) {
    assert.equal(requiresAgeId(rating), true, rating)
  }
  for (const rating of [null, '', 'N/A', 'PG-13', 'R', 'NC-17', 'K-16', '17', '118', '18 months']) {
    assert.equal(requiresAgeId(rating), false, String(rating))
  }
})

test('age ID notice renders the rating and reminder only for qualifying movies', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const AgeIdNotice = (await server.ssrLoadModule('/src/components/AgeIdNotice.jsx')).default
  const restricted = renderToStaticMarkup(React.createElement(AgeIdNotice, { rating: 'K-18' }))
  assert.ok(restricted.includes('Age rating K-18: Please bring ID to verify your age.'))
  assert.equal(renderToStaticMarkup(React.createElement(AgeIdNotice, { rating: 'PG-13' })), '')
})

test('receipt places the age notice immediately above the QR code for restricted movies', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const TicketReceiptQr = (await server.ssrLoadModule('/src/components/TicketReceiptQr.jsx')).default
  const restricted = renderToStaticMarkup(React.createElement(TicketReceiptQr, { bookingId: 'booking', movieRating: '18' }))
  assert.ok(restricted.indexOf('Please bring ID') < restricted.indexOf('<svg'))
  assert.ok(restricted.includes('<svg'))
  const unrestricted = renderToStaticMarkup(React.createElement(TicketReceiptQr, { bookingId: 'booking', movieRating: 'PG-13' }))
  assert.ok(unrestricted.includes('<svg'))
  assert.equal(unrestricted.includes('Please bring ID'), false)
})
