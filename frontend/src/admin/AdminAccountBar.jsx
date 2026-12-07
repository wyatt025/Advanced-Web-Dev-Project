import AccountLink from '../components/AccountLink.jsx'
import useLogout from '../components/useLogout.js'
import './AdminAccountBar.css'

export default function AdminAccountBar({ onSessionChange }) {
  const { handleLogout, isLoggingOut, logoutStatus } = useLogout(onSessionChange)

  return (
    <header className="admin-account-bar">
      <div className="admin-account-bar__controls">
        <AccountLink className="admin-account-bar__profile" />
        <button className="admin-account-bar__logout" type="button" onClick={handleLogout} disabled={isLoggingOut}>
          {isLoggingOut ? 'Logging out...' : 'Log out'}
        </button>
        <p className="admin-account-bar__status" role="status" aria-live="polite">{logoutStatus}</p>
      </div>
    </header>
  )
}
