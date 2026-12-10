import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { MemoryRouter } from 'react-router-dom'
import { searchSite } from '../src/utils/siteSearch.js'
import { filterMovies, flattenScreenings } from '../src/utils/movieFilters.js'

const movies = [
  { id: 1, title: 'Ice Age', genre: 'Animation', director: 'Chris Wedge', actors: 'Ray Romano', rating: 'K-7', comingSoon: false, isNewMovie: false,
    screenings: [{ id: 5, date: '2027-01-02T10:00:00.000Z', cinema: 'Oulu', auditorium: 'Theater 1' }] },
  { id: 2, title: 'Fresh Film', genre: 'Drama', comingSoon: false, isNewMovie: true,
    screenings: [{ id: 4, date: '2027-01-01T10:00:00.000Z', cinema: 'Tampere', auditorium: 'Theater 2' }] },
  { id: 3, title: 'Later Film', genre: 'Drama', comingSoon: true, isNewMovie: false, screenings: [] },
  { id: 4, title: 'No Showtimes', genre: 'Drama', comingSoon: false, isNewMovie: false, screenings: [] },
]

test('site search matches movies and pages, requiring every word', () => {
  assert.deepEqual(searchSite('ice', movies).movies.map((movie) => movie.id), [1])
  assert.deepEqual(searchSite('ray ROMANO', movies).movies.map((movie) => movie.id), [1])
  assert.deepEqual(searchSite('ice drama', movies).movies, [])
  assert.deepEqual(searchSite('private', movies).pages.map((page) => page.path), ['/private-screenings'])
  assert.ok(searchSite('showtimes', movies).pages.some((page) => page.path === '/screenings'))
  assert.deepEqual(searchSite('   ', movies), { movies: [], pages: [] })
})

test('movie tabs filter by showing, new and coming soon status', () => {
  const ids = (tab) => filterMovies(movies, tab).map((movie) => movie.id)
  assert.deepEqual(ids('all'), [1, 2, 3, 4])
  assert.deepEqual(ids('now-showing'), [1, 2])
  assert.deepEqual(ids('new'), [2])
  assert.deepEqual(ids('coming-soon'), [3])
})

test('screenings are flattened and sorted by date', () => {
  const list = flattenScreenings(movies)
  assert.deepEqual(list.map((item) => item.id), [4, 5])
  assert.equal(list[1].title, 'Ice Age')
  assert.equal(list[1].movieId, 1)
})

test('nav bar links to movies and screenings and has a working search form', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const server = await createServer({ root, server: { middlewareMode: true, ws: false }, appType: 'custom' })
  t.after(() => server.close())
  const { default: NavBar } = await server.ssrLoadModule('/src/components/NavBar.jsx')
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(NavBar, { session: null })))
  assert.match(html, /href="\/movies"/)
  assert.match(html, /href="\/screenings"/)
  assert.match(html, /<form[^>]*role="search"/)
  assert.match(html, /name="q"/)
})
