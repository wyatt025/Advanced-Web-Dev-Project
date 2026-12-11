import { useEffect, useRef, useState } from 'react'
import { getCurrentSession } from './api/authApi.js'
import { releaseSelection } from './api/seatSelectionApi.js'
import { selectionHoldsEnabled } from './utils/selectionHoldsEnabled.js'
import { clearTicketSelection } from './utils/ticketSelectionMemory.js'
import { selectionNavigation } from './utils/selectionNavigation.js'
import {
  CINEMA_LOCATIONS,
  CINEMA_LOCATION_STORAGE_KEY,
  DEFAULT_CINEMA_LOCATION,
} from './utils/cinemaLocations.js'
import './App.css'
import Sidebar from './components/Sidebar.jsx'
import NavBar from './components/NavBar.jsx'
import AdminSidebar from './admin/AdminSidebar.jsx'
import AdminAccountBar from './admin/AdminAccountBar.jsx'
import BottomBar from './components/BottomBar.jsx'
import AdminRoute from './admin/AdminRoute.jsx'
import UserRoute from './components/UserRoute.jsx'
import EmployeeRoute from './components/EmployeeRoute.jsx'
import { Route, Routes, useLocation } from 'react-router-dom'
import AboutPage from './pages/AboutPage.jsx'
import HomePage from './pages/HomePage.jsx'
import MoviesPage from './pages/MoviesPage.jsx'
import ScreeningsPage from './pages/ScreeningsPage.jsx'
import SearchPage from './pages/SearchPage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import MoviePage from './pages/MoviePage.jsx'
import TicketPage from './pages/TicketPage.jsx'
import PrivateScreeningPage from './pages/PrivateScreeningPage.jsx'
import { Cancel, Success } from './pages/PaymentPages.jsx'


function App() {
  const { pathname } = useLocation()
  const [session, setSession] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState(null);
  const [selectedLocation, setSelectedLocation] = useState(() => {
    const storedLocation = window.localStorage.getItem(CINEMA_LOCATION_STORAGE_KEY)
    return CINEMA_LOCATIONS.includes(storedLocation) ? storedLocation : DEFAULT_CINEMA_LOCATION
  })
  const sessionVersion = useRef(0);
  const activeSelectionMovie = useRef(null)
  const holdsEnabled = selectionHoldsEnabled(import.meta.env.VITE_SEAT_SELECTION_HOLDS_ENABLED)

  useEffect(() => {
    const { activeMovie, releaseMovie } = selectionNavigation(activeSelectionMovie.current, pathname)
    if (releaseMovie) {
      clearTicketSelection(releaseMovie)
      if (holdsEnabled) releaseSelection(releaseMovie).catch((error) => console.error('Could not release seat selection:', error.message))
    }
    activeSelectionMovie.current = activeMovie
  }, [pathname, holdsEnabled])

  useEffect(() => {
    window.localStorage.setItem(CINEMA_LOCATION_STORAGE_KEY, selectedLocation)
  }, [selectedLocation])

  useEffect(() => {
    function releaseOnPageHide() {
      const movieId = activeSelectionMovie.current
      if (movieId) {
        clearTicketSelection(movieId)
        if (holdsEnabled) releaseSelection(movieId).catch((error) => console.error('Could not release seat selection:', error.message))
      }
    }
    function restoreAfterPageHide(event) {
      if (event.persisted && activeSelectionMovie.current) window.location.reload()
    }
    window.addEventListener('pagehide', releaseOnPageHide)
    window.addEventListener('pageshow', restoreAfterPageHide)
    return () => {
      window.removeEventListener('pagehide', releaseOnPageHide)
      window.removeEventListener('pageshow', restoreAfterPageHide)
    }
  }, [holdsEnabled])

  function updateSession(nextSession) {
    sessionVersion.current += 1
    setSession(nextSession);
    setSessionError('');
    setSessionLoading(false);
  }

  useEffect(() => {
    const controller = new AbortController();
    const version = sessionVersion.current;
    async function checkSession() {
      try {
        const currentSession = await getCurrentSession(controller.signal);
        if (!controller.signal.aborted && version === sessionVersion.current) {
          updateSession(currentSession);
          setSessionError('');
        }
      } catch (error) {
        if (!controller.signal.aborted && version === sessionVersion.current) {
          setSessionError(error.message || 'Could not check the login session.');
          setSessionLoading(false);
        }
      } finally {
        if (!controller.signal.aborted && version === sessionVersion.current) {
          setSessionLoading(false);
        }
      }
    }
    checkSession();
    return () => {
      controller.abort();
    };
  }, []);

  const isEmployee = session?.role === 'employee';
  const isEmployeeDesk = isEmployee && pathname === '/employee'

  return (
    <div className={`app-shell${isEmployee ? ' app-shell--employee' : ''}${!isEmployee && session?.role !== 'admin' ? ' app-shell--public' : ''}`}>
      {!isEmployeeDesk && (session?.role === 'admin' ? (
        <AdminSidebar 
          session={session}
          sessionLoading={sessionLoading}
          sessionError={sessionError}
        />
      ) : isEmployee ? (
        <Sidebar 
          session={session}
          sessionLoading={sessionLoading}
          sessionError={sessionError}
          onSessionChange={updateSession}
        />
      ) : (
        <NavBar
          session={session}
          sessionLoading={sessionLoading}
          sessionError={sessionError}
          onSessionChange={updateSession}
        />
      ))}
      <div className="app-content">
        {session?.role === 'admin' && !sessionLoading && !sessionError && (
          <AdminAccountBar onSessionChange={updateSession} />
        )}
        <main className="app-main">
          <Routes>
            <Route path="/" element={
              <HomePage selectedLocation={selectedLocation} onLocationChange={setSelectedLocation} />
            } />
            <Route path="/movies/:movieId/tickets" element={
              <TicketPage key={pathname} session={session} sessionLoading={sessionLoading} sessionError={sessionError} onSessionChange={updateSession} />
            } />
            <Route path="/movies/:movieId" element={<MoviePage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/private-screenings" element={<PrivateScreeningPage />} />
            <Route path="/movies" element={<MoviesPage />} />
            <Route path="/screenings" element={<ScreeningsPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/success" element={<Success />} />
            <Route path="/cancel" element={<Cancel />} />
            <Route path="/login" element={<LoginPage onSessionChange={updateSession} getReturnToMovieId={() => activeSelectionMovie.current} />} />
            <Route path="/admin/*" element={
              <AdminRoute
                session={session}
                sessionLoading={sessionLoading}
                sessionError={sessionError}
              />
            } />
            <Route path="/employee" element={
              <EmployeeRoute
                session={session}
                sessionLoading={sessionLoading}
                sessionError={sessionError}
                onSessionChange={updateSession}
              />
            } />
            <Route path="/user" element={
              <UserRoute
                session={session}
                sessionLoading={sessionLoading}
                sessionError={sessionError}
              />
            } />
            <Route path="*" element={
              <HomePage selectedLocation={selectedLocation} onLocationChange={setSelectedLocation} />
            } />
          </Routes>
        </main>
        {!isEmployee && <BottomBar />}
      </div>
    </div>
  )
}

export default App
