import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('account loyalty display shows remaining tickets or a ready reward', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom' })
  t.after(() => server.close())
  const Component = (await server.ssrLoadModule('/src/components/LoyaltyProgress.jsx')).default
  const render = (loyalty) => renderToStaticMarkup(React.createElement(Component, { loyalty }))
  assert.ok(render({ paidTickets: 0 }).includes('after 10 more paid tickets'))
  assert.ok(render({ paidTickets: 8 }).includes('after 2 more paid tickets'))
  const ready = render({ paidTickets: 9 })
  assert.ok(ready.includes('after 1 more paid ticket'))
  assert.ok(ready.includes('highest-priced'))
})

test('checkout preview shows the reward in an order crossing the threshold', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
  t.after(() => server.close())
  const Component = (await server.ssrLoadModule('/src/pages/BuyTickets.jsx')).default
  const props = { screening: {}, ticketPrice: '12.50', isNewMovie: true, seatCount: 2, childCount: 1,
    loyaltyPaidTickets: 8, email: 'user@example.com' }
  const registered = renderToStaticMarkup(React.createElement(Component, props))
  assert.ok(registered.includes('14.38'))
  assert.ok(registered.includes('50% loyalty discount on 1 ticket'))
  const guest = renderToStaticMarkup(React.createElement(Component, { ...props, loyaltyPaidTickets: null }))
  assert.ok(guest.includes('21.57'))
  assert.ok(!guest.includes('50% loyalty discount'))
})
