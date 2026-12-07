import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { logout } from '../api/authApi'

export default function useLogout(onSessionChange) {
  const navigate = useNavigate()
  const [logoutStatus, setLogoutStatus] = useState('')
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  async function handleLogout() {
    setLogoutStatus('')
    setIsLoggingOut(true)

    try {
      await logout()
      onSessionChange(null)
      navigate('/login')
    } catch (error) {
      setLogoutStatus(error.message || 'Could not log out. Please try again.')
    } finally {
      setIsLoggingOut(false)
    }
  }

  return { handleLogout, isLoggingOut, logoutStatus }
}
