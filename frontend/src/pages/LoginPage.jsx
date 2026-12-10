import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getCurrentSession, login, register, verifyRegister } from '../api/authApi'
import { usernamePattern } from '../utils/usernamePattern.js'
import './LoginPage.css'

function LoginPage({ onSessionChange, getReturnToMovieId }) {
  const [mode, setMode] = useState('login')
  const [showPassword, setShowPassword] = useState(false)
  const [status, setStatus] = useState('')
  const [pendingEmail, setPendingEmail] = useState('')
  const navigate = useNavigate()
  const [isSubmitting, setIsSubmitting] = useState(false)

  const isRegistering = mode === 'register'
  const isVerifyingOtp = isRegistering && Boolean(pendingEmail)

  function changeMode(nextMode) {
    setMode(nextMode)
    setShowPassword(false)
    setPendingEmail('')
    setStatus('')
  }

  async function handleSubmit(event) {
    event.preventDefault()

    const formData = new FormData(event.currentTarget)

    // Step 1 validation (only before OTP is sent)
    if (
      isRegistering &&
      !isVerifyingOtp &&
      formData.get('password') !== formData.get('confirm-password')
    ) {
      setStatus('Passwords do not match. Please check them and try again.')
      return
    }

    setStatus('')
    setIsSubmitting(true)
    try {
      if (isVerifyingOtp) {
        // Step 2: Verify the 6-digit OTP code
        const otp = formData.get('otp')
        await verifyRegister(pendingEmail, otp)
      } else if (isRegistering) {
        // Step 1: Submit registration details & trigger OTP email
        const username = formData.get('username')
        const email = formData.get('email')
        const password = formData.get('password')
        await register(username, email, password)
        setPendingEmail(email)
        setStatus(`We sent a 6-digit verification code to ${email}.`)
        return // Stop here and wait for OTP input
      } else {
        // Standard Login
        const username = formData.get('username')
        const password = formData.get('password')
        await login(username, password)
      }

      // Establish session after login OR successful OTP verification
      const session = await getCurrentSession()
      if (!session) {
        throw new Error('Authentication succeeded, but the session could not be established.')
      }
      onSessionChange(session)
      const returnToMovieId = getReturnToMovieId?.()
      navigate(
        session.role === 'admin'
          ? '/admin'
          : session.role === 'employee'
            ? '/employee'
            : returnToMovieId
              ? `/movies/${encodeURIComponent(returnToMovieId)}/tickets`
              : '/'
      )
    } catch (error) {
      setStatus(error.message || 'Authentication failed. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="account-page">
      <section className="account-card" aria-labelledby="account-title">
        <div className="account-card__content">
          <div className="account-card__tabs" role="tablist" aria-label="Account options">
            <button
              id="login-tab"
              className={!isRegistering ? 'is-active' : ''}
              type="button"
              role="tab"
              disabled={isSubmitting}
              aria-selected={!isRegistering}
              aria-controls="account-form"
              onClick={() => changeMode('login')}
            >
              Log in
            </button>
            <button
              id="register-tab"
              className={isRegistering ? 'is-active' : ''}
              type="button"
              role="tab"
              disabled={isSubmitting}
              aria-selected={isRegistering}
              aria-controls="account-form"
              onClick={() => changeMode('register')}
            >
              Create account
            </button>
          </div>

          <h1 id="account-title">
            {isVerifyingOtp
              ? 'Verify your email'
              : isRegistering
                ? 'Create an account'
                : 'Log in'}
          </h1>

          <form
            id="account-form"
            className="account-form"
            onSubmit={handleSubmit}
            aria-labelledby={isRegistering ? 'register-tab' : 'login-tab'}
          >
            {isVerifyingOtp ? (
              <label>
                Verification code
                <input
                  type="text"
                  name="otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  placeholder="123456"
                  title="Enter the 6-digit code sent to your email."
                  required
                />
              </label>
            ) : (
              <>
                <label>
                  Username
                  <input
                    type="text"
                    name="username"
                    autoComplete="username"
                    minLength={isRegistering ? 3 : undefined}
                    maxLength={32}
                    pattern={isRegistering ? usernamePattern : undefined}
                    title={
                      isRegistering
                        ? 'Use 3–32 letters, numbers, dots, underscores or hyphens.'
                        : undefined
                    }
                    required
                  />
                </label>
                {isRegistering && (
                  <label>
                    Email
                    <input
                      type="email"
                      name="email"
                      autoComplete="email"
                      maxLength={254}
                      required
                    />
                  </label>
                )}
                <label>
                  Password
                  <span className="account-form__password">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      autoComplete={isRegistering ? 'new-password' : 'current-password'}
                      minLength={isRegistering ? 8 : undefined}
                      required
                    />
                    <button
                      className="account-form__visibility"
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((isVisible) => !isVisible)}
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </span>
                </label>
                {isRegistering && (
                  <label>
                    Confirm password
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="confirm-password"
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </label>
                )}
              </>
            )}

            {!isRegistering && (
              <label className="account-form__remember">
                <input type="checkbox" name="remember" disabled />
                <span>Remember me (not available yet)</span>
              </label>
            )}

            <button className="account-form__submit" type="submit" disabled={isSubmitting}>
              {isSubmitting
                ? isVerifyingOtp
                  ? 'Verifying...'
                  : isRegistering
                    ? 'Sending code...'
                    : 'Logging in...'
                : isVerifyingOtp
                  ? 'Verify & create account'
                  : isRegistering
                    ? 'Create account'
                    : 'Log in'}
              <span aria-hidden="true">→</span>
            </button>

            {isVerifyingOtp && (
              <button
                type="button"
                className="account-form__visibility"
                disabled={isSubmitting}
                onClick={() => changeMode('register')}
              >
                Use a different email
              </button>
            )}

            <p className="account-form__status" role="status" aria-live="polite">
              {status}
            </p>
          </form>
        </div>
      </section>
    </main>
  )
}

export default LoginPage
