import { useEffect, useRef, useState } from 'react'
import '../AdminDashboard.css'

export default function ConfirmationDialog({ confirmation, onDismiss }) {
  const dialog = useRef(null)
  const [text, setText] = useState('')
  const [deleteConfirmed, setDeleteConfirmed] = useState(false)
  const isDelete = confirmation.kind === 'delete'
  const isFinalStep = Boolean(confirmation.confirmText) && deleteConfirmed
  const needsTypedConfirmation = isDelete || Boolean(confirmation.confirmText)
  const confirmText = confirmation.confirmText || 'DELETE'
  const showFinalStep = isDelete ? deleteConfirmed : isFinalStep

  useEffect(() => {
    dialog.current.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="admin-confirmation"
      aria-labelledby="admin-confirmation-title"
      onCancel={(event) => {
        event.preventDefault()
        onDismiss()
      }}
    >
      <h2 id="admin-confirmation-title">{confirmation.title}</h2>
      {(confirmation.message || (isDelete && !showFinalStep)) && !showFinalStep && (
        <p>{confirmation.message || 'Deleting this movie also permanently deletes its screenings and reservations.'}</p>
      )}
      {showFinalStep && (
          <label className="admin-field">
            Type {confirmText} to confirm.
            <input value={text} onChange={(event) => setText(event.target.value)} autoComplete="off" />
          </label>
      )}
      <div className="admin-confirmation__actions">
        <button
          type="button"
          className={`admin-action admin-action--${!showFinalStep && confirmation.confirmStyle === 'gold' ? 'gold' : 'green'}${showFinalStep ? '' : ' admin-confirmation__yes'}`}
          disabled={showFinalStep && text !== confirmText}
          onClick={() => {
            if (needsTypedConfirmation && !showFinalStep) {
              setDeleteConfirmed(true)
              return
            }
            onDismiss()
            confirmation.onConfirm()
          }}
        >{showFinalStep ? 'Confirm' : confirmation.confirmLabel || 'Yes'}</button>
        <button type="button" className="admin-action admin-action--red" onClick={onDismiss}>
          {showFinalStep ? 'Cancel' : confirmation.cancelLabel || 'No'}
        </button>
      </div>
    </dialog>
  )
}
