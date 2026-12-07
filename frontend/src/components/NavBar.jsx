import { Link, NavLink } from 'react-router-dom'
import rioLogo from '../images/Cinematic_RIO_Marquee_Logo.png'
import useLogout from './useLogout.js'
import './NavBar.css'

function NavBar({ session, sessionLoading, sessionError, onSessionChange }) {
  const { handleLogout, isLoggingOut, logoutStatus } = useLogout(onSessionChange)

  return (
    <header className="site-nav">
      <div className="site-nav__left">
        <Link className="site-nav__brand" to="/" aria-label="Movie Theater Rio home">
          <img src={rioLogo} alt="Rio - Oulu Tampere" />
        </Link>
        <nav className="site-nav__links" aria-label="Main navigation">
          <NavLink className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`} to="/about">
            About Us
          </NavLink>
          <NavLink className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`} to="/private-screenings">
            Private Screenings
          </NavLink>
        </nav>
      </div>

      <div className="site-nav__search" role="search">
        <label className="site-nav__search-label" htmlFor="movie-search">Search movies</label>
        <input id="movie-search" type="search" placeholder="Search movies..." />
        <button className="site-nav__search-button" type="button" aria-label="Search">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none">
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="m16 16 4.5 4.5" />
          </svg>
        </button>
      </div>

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
            <NavLink className={({ isActive }) => `site-nav__link site-nav__user${isActive ? ' is-active' : ''}`}
              to="/user" aria-label="User account">
              <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor" viewBox="0 0 16 16">
                <path d="M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6m2-3a2 2 0 1 1-4 0 2 2 0 0 1 4 0m4 8c0 1-1 1-1 1H3s-1 0-1-1 1-4 6-4 6 3 6 4m-1-.004c-.001-.246-.154-.986-.832-1.664C11.516 10.68 10.289 10 8 10s-3.516.68-4.168 1.332c-.678.678-.83 1.418-.832 1.664z" />
              </svg> {/* This icon is from bootstrap icons https://icons.getbootstrap.com/icons/person/ */}
            </NavLink>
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
