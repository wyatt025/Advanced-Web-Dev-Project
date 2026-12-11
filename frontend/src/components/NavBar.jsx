import { Link, NavLink } from 'react-router-dom'
import SearchBox from './SearchBox.jsx'
import rioLogo from '../images/Cinematic_RIO_Marquee_Logo.png'
import useLogout from './useLogout.js'
import AccountLink from './AccountLink.jsx'
import './NavBar.css'

function NavBar({
  session,
  sessionLoading,
  sessionError,
  onSessionChange,
  selectedLocation,
  onLocationChange,
}) {
  const { handleLogout, isLoggingOut, logoutStatus } = useLogout(onSessionChange)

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
          <div className="site-nav__location" role="group" aria-label="Select cinema location">
            {['Tampere', 'Oulu'].map((location) => (
              <button
                className={`site-nav__location-button${selectedLocation === location ? ' is-active' : ''}`}
                type="button"
                key={location}
                aria-pressed={selectedLocation === location}
                onClick={() => onLocationChange(location)}
              >
                {location}
              </button>
            ))}
          </div>
        </nav>
      </div>

      <SearchBox />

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
