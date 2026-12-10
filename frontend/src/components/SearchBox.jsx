import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { getMovies } from '../api/moviesApi.js'
import { MIN_SUGGESTION_LENGTH, buildSuggestions } from '../utils/siteSearch.js'

function SearchBox() {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const resultsQuery = pathname === '/search' ? new URLSearchParams(search).get('q') || '' : ''
  const [value, setValue] = useState(resultsQuery)
  const [movies, setMovies] = useState([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const loadedMovies = useRef(false)
  const container = useRef(null)

  useEffect(() => {
    setValue(resultsQuery)
    setOpen(false)
  }, [pathname, resultsQuery])

  useEffect(() => {
    if (value.trim().length < MIN_SUGGESTION_LENGTH || loadedMovies.current) return undefined
    loadedMovies.current = true
    const controller = new AbortController()
    getMovies(controller.signal).then(setMovies).catch(() => { loadedMovies.current = false })
    return () => controller.abort()
  }, [value])

  useEffect(() => {
    function closeOnOutsideClick(event) {
      if (container.current && !container.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    return () => document.removeEventListener('mousedown', closeOnOutsideClick)
  }, [])

  const query = value.trim()
  const showDropdown = open && query.length >= MIN_SUGGESTION_LENGTH
  const suggestions = showDropdown ? buildSuggestions(query, movies) : []

  function go(path) {
    setOpen(false)
    navigate(path)
  }

  function handleSubmit(event) {
    event.preventDefault()
    if (showDropdown && active >= 0 && suggestions[active]) return go(suggestions[active].path)
    if (query) go(`/search?q=${encodeURIComponent(query)}`)
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') setOpen(false)
    else if (event.key === 'ArrowDown' && suggestions.length) {
      event.preventDefault()
      setActive((active + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp' && suggestions.length) {
      event.preventDefault()
      setActive((active - 1 + suggestions.length) % suggestions.length)
    }
  }

  return (
    <form className="site-nav__search" role="search" onSubmit={handleSubmit} ref={container}>
      <label className="site-nav__search-label" htmlFor="movie-search">Search movies and pages</label>
      <input
        id="movie-search"
        name="q"
        type="search"
        autoComplete="off"
        placeholder="Search movies and pages..."
        value={value}
        role="combobox"
        aria-expanded={showDropdown}
        aria-controls="movie-search-suggestions"
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 && suggestions[active] ? `search-suggestion-${active}` : undefined}
        onChange={(event) => { setValue(event.target.value); setOpen(true); setActive(-1) }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
      />
      <button className="site-nav__search-button" type="submit" aria-label="Search">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none">
          <circle cx="10.8" cy="10.8" r="6.8" />
          <path d="m16 16 4.5 4.5" />
        </svg>
      </button>
      {showDropdown && (
        <ul className="site-nav__suggestions" id="movie-search-suggestions" role="listbox">
          {suggestions.length === 0 ? (
            <li className="site-nav__suggestion-empty" role="status">No results found for "{query}"</li>
          ) : suggestions.map((item, index) => (
            <li key={item.key} id={`search-suggestion-${index}`} role="option" aria-selected={index === active}>
              <button
                type="button"
                className={index === active ? 'is-active' : ''}
                onMouseEnter={() => setActive(index)}
                onClick={() => go(item.path)}
              >
                <span>{item.label}</span>
                <small>{item.kind}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}

export default SearchBox
