import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('wheelchair spaces display their availability and selectable state', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const WheelchairSpaces = (await server.ssrLoadModule('/src/components/WheelchairSpaces.jsx')).default
  const screening = { seatCapacity: 15, accessibleSeatCount: 3, takenSeats: [14, 15] }
  const html = renderToStaticMarkup(React.createElement(WheelchairSpaces, {
    screening, selected: [14], onToggle: () => {},
  }))
  assert.ok(html.includes('Wheelchair space 14, selected'))
  assert.ok(html.includes('Wheelchair space 15, reserved'))
  assert.ok(html.includes('Wheelchair space 16, available'))
  assert.ok(html.includes('aria-pressed="true"'))
  assert.ok(html.includes('disabled=""'))
})
