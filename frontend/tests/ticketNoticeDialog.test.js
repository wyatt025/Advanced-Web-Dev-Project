import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('ticket notices provide a labelled dialog and an acknowledgement button', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const TicketNoticeDialog = (await server.ssrLoadModule('/src/components/TicketNoticeDialog.jsx')).default
  const html = renderToStaticMarkup(React.createElement(TicketNoticeDialog, {
    title: 'Seat selection request',
    message: 'Please select adjacent seats in the same row.',
    onDismiss: () => {},
  }))
  assert.ok(html.includes('<dialog'))
  assert.ok(html.includes('aria-labelledby="ticket-notice-title"'))
  assert.ok(html.includes('aria-describedby="ticket-notice-message"'))
  assert.ok(html.includes('Please select adjacent seats in the same row.'))
  assert.ok(html.includes('>Okay</button>'))
})
