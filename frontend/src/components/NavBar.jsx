import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import rioLogo from '../images/Cinematic_RIO_Marquee_Logo.png'
import useLogout from './useLogout.js'
import AccountLink from './AccountLink.jsx'
import './NavBar.css'

function NavBar({ session, sessionLoading, sessionError, onSessionChange }) {
  const { handleLogout, isLoggingOut, logoutStatus } = useLogout(onSessionChange)
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  // Keying the form on the current query resets the input when the user leaves the results page.
  const searchKey = pathname === '/search' ? new URLSearchParams(search).get('q') || '' : ''

  function handleSearch(event) {
    event.preventDefault()
    const query = new FormData(event.currentTarget).get('q').trim()
    if (query) navigate(`/search?q=${encodeURIComponent(query)}`)
  }

  return (
    <header className="site-nav">
      <div className="site-nav__left">
        <Link className="site-nav__brand" to="/" aria-label="Movie Theater Rio home">
          <img src={rioLogo} alt="Rio - Oulu Tampere" />
        </Link>
        <nav className="site-nav__links" aria-label="Main navigation">
          <NavLink className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`} to="/movies">
            Movies
          </NavLink>
          <NavLink className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`} to="/screenings">
            Screenings
          </NavLink>
          <NavLink className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`} to="/about">
            About Us
          </NavLink>
          <NavLink className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`} to="/private-screenings">
            Private Screenings
          </NavLink>
        </nav>
      </div>

      <form className="site-nav__search" role="search" key={searchKey} onSubmit={handleSearch}>
        <label className="site-nav__search-label" htmlFor="movie-search">Search movies and pages</label>
        <input id="movie-search" name="q" type="search" placeholder="Search movies and pages..." defaultValue={searchKey} />
        <button className="site-nav__search-button" type="submit" aria-label="Search">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none">
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="m16 16 4.5 4.5" />
          </svg>
        </button>
      </form>

      <div className="site-nav__account">
        {sessionLoading ? (
          <p>Loading session...</p>
        ) : sessionError ? (
          <>
            <p role="alert">{sessionError}</p>
            <button className="site-nav__button" type="button" onClick={() => window.location.reload()}>Retry</button>
          </>
        ) : session ? (
          <>
            <AccountLink className="site-nav__link site-nav__user" />
            <button className="site-nav__button" type="button" onClick={handleLogout} disabled={isLoggingOut}>
              {isLoggingOut ? 'Logging out...' : 'Log Out'}
            </button>
            <p className="site-nav__status" role="status" aria-live="polite">{logoutStatus}</p>
          </>
        ) : (
          <NavLink className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`} to="/login">
            Login / Register
          </NavLink>
        )}
      </div>
    </header>
  )
}

export default NavBar
