import QRCode from 'react-qr-code'
import AgeIdNotice from './AgeIdNotice.jsx'

export default function TicketReceiptQr({ bookingId, movieRating }) {
  return <div className="payment-receipt__qr">
    <AgeIdNotice rating={movieRating} />
    <QRCode
      size={256}
      style={{ height: 'auto', maxWidth: '100%', width: '100%' }}
      value={bookingId}
      viewBox="0 0 256 256"
    />
  </div>
}
