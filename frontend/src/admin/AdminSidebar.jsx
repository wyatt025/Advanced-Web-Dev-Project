import { Link, NavLink } from 'react-router-dom'
import rioLogo from '../images/Cinematic_RIO_Marquee_Logo.png'
import './AdminSidebar.css'

function AdminSidebar({ session, sessionLoading, sessionError }) {
  return (
    <aside className="admin-sidebar">
      <Link className="admin-sidebar__brand" to="/" aria-label="Movie Theater Rio home">
        <img src={rioLogo} alt="Rio - Oulu Tampere" />
      </Link>

      <nav className="admin-sidebar__nav" aria-label="Main navigation">
        
        {!sessionLoading && !sessionError && session?.role === 'admin' && (
          <NavLink
            className={({ isActive }) =>
              `admin-sidebar__link${isActive ? ' is-active' : ''}`
            }
            to="/admin"
            end
          >
            <span>Admin Dashboard</span>
          </NavLink>
        )}

        {!sessionLoading && !sessionError && session?.role === 'admin' && (
          <NavLink
            className={({ isActive }) =>
              `admin-sidebar__link${isActive ? ' is-active' : ''}`
            }
            to="/admin/movies"
          >
            <span>Movies</span>
          </NavLink>
        )}

        {!sessionLoading && !sessionError && session?.role === 'admin' && (
          <NavLink
            className={({ isActive }) =>
              `admin-sidebar__link${isActive ? ' is-active' : ''}`
            }
            to="/admin/screenings"
          >
            <span>Screenings</span>
          </NavLink>
        )}

        {!sessionLoading && !sessionError && session?.role === 'admin' && (
          <NavLink
            className={({ isActive }) =>
              `admin-sidebar__link${isActive ? ' is-active' : ''}`
            }
            to="/admin/ticket-purchases"
          >
            <span>Ticket Purchases</span>
          </NavLink>
        )}

        {!sessionLoading && !sessionError && session?.role === 'admin' && (
          <NavLink
            className={({ isActive }) =>
              `admin-sidebar__link${isActive ? ' is-active' : ''}`
            }
            to="/admin/reservations"
          >
            <span>Reservations</span>
          </NavLink>
        )}

        {!sessionLoading && !sessionError && session?.role === 'admin' && (
          <NavLink
            className={({ isActive }) =>
              `admin-sidebar__link${isActive ? ' is-active' : ''}`
            }
            to="/admin/company-booking-requests"
          >
            <span>Company Booking Requests</span>
          </NavLink>
        )}

        {!sessionLoading && !sessionError && session?.role === 'admin' && (
          <NavLink
            className={({ isActive }) =>
              `admin-sidebar__link${isActive ? ' is-active' : ''}`
            }
            to="/admin/users"
          >
            <span>Users</span>
          </NavLink>
        )}

        {!sessionLoading && !sessionError && session?.role === 'admin' && (
          <NavLink
            className={({ isActive }) =>
              `admin-sidebar__link${isActive ? ' is-active' : ''}`
            }
            to="/admin/locations"
          >
            <span>Locations</span>
          </NavLink>
        )}
        {!sessionLoading && !sessionError && session?.role === 'admin' && (
          <NavLink
            className={({ isActive }) =>
              `admin-sidebar__link${isActive ? ' is-active' : ''}`
            }
            to="/employee"
          >
            <span>Employee View</span>
          </NavLink>
        )}

      </nav>
    </aside>
  )
}

export default AdminSidebar
