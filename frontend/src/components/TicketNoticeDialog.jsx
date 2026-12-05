import { useEffect, useRef } from 'react'

export default function TicketNoticeDialog({ title, message, onDismiss }) {
  const dialog = useRef(null)

  useEffect(() => {
    dialog.current.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="ticket-notice-dialog"
      aria-labelledby="ticket-notice-title"
      aria-describedby="ticket-notice-message"
      onCancel={(event) => {
        event.preventDefault()
        onDismiss()
      }}
    >
      <h2 id="ticket-notice-title">{title}</h2>
      <p id="ticket-notice-message">{message}</p>
      <button type="button" onClick={onDismiss}>Okay</button>
    </dialog>
  )
}
