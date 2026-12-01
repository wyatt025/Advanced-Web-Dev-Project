import { useState } from 'react'
import { createAdminUser, updateAdminUser } from '../../api/adminApi.js'
import { usernamePattern } from '../../utils/usernamePattern.js'

export default function UserForm({ user, requestConfirmation, onCancel, onSaved, onDelete, roleLabels }) {
  const [username, setUsername] = useState(user?.username || '')
  const [email, setEmail] = useState(user?.email || '')
  const [phone, setPhone] = useState(user?.phone || '')
  const [role, setRole] = useState(user?.role || 'user')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [generatedPassword, setGeneratedPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  function submit(event) {
    event.preventDefault()
    const data = { username: username.trim(), email: email.trim(), phone: phone.trim() }
    requestConfirmation({
      kind: 'confirm',
      title: user ? `Save changes to ${user.username}?` : `Create ${roleLabels[role].toLowerCase()} account?`,
      message: !user && role === 'user'
        ? 'This account cannot sign in until password setup and email verification are implemented.'
        : !user ? 'A password will be generated and shown once after creation.' : undefined,
      ...(!user && role === 'admin' ? { confirmText: 'ADMIN' } : {}),
      onConfirm: async () => {
        setBusy(true); setError('')
        try {
          if (user) {
            await updateAdminUser(user.id, data)
            onSaved('User updated.')
          } else {
            const result = await createAdminUser({ ...data, role, ...(role === 'admin' ? { adminConfirmation: 'ADMIN' } : {}) })
            if (role !== 'user') {
              if (typeof result.generatedPassword !== 'string' || !result.generatedPassword) {
                throw new Error('The account was created, but the generated password was not returned. Do not create it again.')
              }
              setGeneratedPassword(result.generatedPassword)
            } else onSaved('User created. Password setup and email verification are not available yet.')
          }
        } catch (saveError) { setError(saveError.message) }
        finally { setBusy(false) }
      },
    })
  }

  if (generatedPassword) return <section className="admin-panel">
    <h1>Account created</h1>
    <p>Save this password and share it securely. It will not be shown again. Password changes are not available yet.</p>
    <label className="admin-field">Generated password
      <input type={showPassword ? 'text' : 'password'} readOnly value={generatedPassword} autoComplete="off" />
    </label>
    <div className="admin-screening-form__actions">
      <button type="button" className="admin-action admin-action--gold" onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide password' : 'Show password'}</button>
      <button type="button" className="admin-action admin-action--green" onClick={() => onSaved('User created.')}>Done</button>
    </div>
  </section>

  return <form className="admin-panel admin-user-form" onSubmit={submit}>
    <h1>{user ? 'Edit user' : 'Add user'}</h1>
    {error && <p role="alert">{error}</p>}
    <fieldset disabled={busy} className="admin-screening-form__fields">
      <div className="admin-user-form__fields">
        <label className="admin-field">Username<input required minLength={3} maxLength={32} pattern={usernamePattern} title="Use 3–32 letters, numbers, dots, underscores or hyphens." value={username} onChange={(event) => setUsername(event.target.value)} /></label>
        <label className="admin-field">Email<input required type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="admin-field">Phone (optional)<input type="tel" maxLength={50} value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
        <label className="admin-field">Address<input disabled placeholder="Not functional yet" /></label>
      </div>
      <fieldset className="admin-user-form__roles" disabled={Boolean(user)}>
        <legend>{user ? 'Role (cannot be changed)' : 'Select a role'}</legend>
        {Object.entries(roleLabels).map(([value, label]) => <label key={value}>
          <input type="radio" name="role" value={value} checked={role === value} onChange={() => setRole(value)} /> {label}
        </label>)}
      </fieldset>
      {!user && role === 'user' && <p>Registered accounts cannot sign in until password setup and email verification are implemented.</p>}
      {!user && role !== 'user' && <p>A password will be generated after confirmation and shown once.</p>}
      <div className="admin-screening-form__actions">
        <button type="submit" className="admin-action admin-action--green">Confirm</button>
        <button type="button" className="admin-action admin-action--gold" onClick={onCancel}>Cancel</button>
        {user && <button type="button" className="admin-action admin-action--red" onClick={() => onDelete(user)}>Delete</button>}
      </div>
    </fieldset>
  </form>
}
