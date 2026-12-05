import { Link, Navigate } from 'react-router-dom'
import EmployeeDashboard from '../employee/EmployeeDashboard.jsx'

export default function EmployeeRoute({ session, sessionLoading, sessionError, onSessionChange }) {
  if (sessionLoading) return <div className="about-page" role="status">Checking your session...</div>
  if (sessionError) {
    return <div className="about-page" role="alert">
      <h1>Could not check your session</h1>
      <p>{sessionError} Use Retry in the sidebar to try again.</p>
    </div>
  }
  if (!session) return <Navigate to="/login" replace />
  if (!['employee', 'admin'].includes(session.role)) {
    return <div className="about-page" role="alert">
      <h1>Access denied</h1>
      <p>Only employees and admins can access the employee desk.</p>
      <Link to="/">Back to home</Link>
    </div>
  }
  return <EmployeeDashboard onSessionChange={onSessionChange} />
}
