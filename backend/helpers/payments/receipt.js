const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  host: 'smtp.protonmail.ch',
  port: 587,
  secure: false, // STARTTLS on port 587
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

function formatHelsinkiDate(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return String(dateInput || '');
  return d.toLocaleString('en-GB', {
    timeZone: 'Europe/Helsinki',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatBookingForReceipt(raw, session) {
  // If already formatted with bookingRef, return as-is
  if (raw && raw.bookingRef && Array.isArray(raw.seats) && Array.isArray(raw.items)) {
    return raw;
  }

  const seats = Array.isArray(raw.seatIds) ? raw.seatIds.map(String) : [];
  const totalEuros = Number(raw.totalAmountCents || 0) / 100;
  const perSeatPrice = seats.length > 0 ? totalEuros / seats.length : totalEuros;

  const items = seats.length > 0
    ? seats.map((seat) => ({
        desc: `Ticket — Seat ${seat}`,
        price: perSeatPrice,
      }))
    : [{ desc: `${raw.movieTitle || 'Cinema'} Ticket`, price: totalEuros }];

  return {
    theaterName: ('RIO CINEMA').toUpperCase(),
    cinemaName: (raw.cinemaName || '').toUpperCase(),
    bookingRef: String(raw.id || session?.metadata?.bookingId || ''),
    date: formatHelsinkiDate(new Date()),
    movieTitle: raw.movieTitle || 'Movie Ticket',
    rating: raw.movieRating || 'S',
    auditorium: raw.auditoriumName || 'Auditorium',
    showtime: formatHelsinkiDate(raw.screeningDate),
    seats,
    customerName: session?.customer_details?.name || 'Customer',
    customerEmail: session?.customer_email || session?.customer_details?.email,
    items,
    total: totalEuros,
  };
}

async function generateReceiptBuffer(booking) {
  const qrBuffer = await QRCode.toBuffer(booking.bookingRef, {
    type: 'png',
    width: 250,
    margin: 1,
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const buffers = [];

    doc.on('data', buffers.push.bind(buffers));
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);

    const eur = (num) => `€${num.toFixed(2)}`;

    doc.fillColor('#000000').font('Helvetica-Bold').fontSize(28).text(booking.theaterName, 50, 34);
    doc.fillColor('#000000').font('Helvetica-Bold').fontSize(20).text(booking.cinemaName, 50, 58);
    doc.fillColor('#000000').font('Helvetica-Bold').fontSize(15).text('RECEIPT / E-TICKET', 340, 34, { align: 'right', width: 205 });
    doc.fillColor('#000000').font('Helvetica').fontSize(9.5)
      .text(`Order #: ${booking.bookingRef}`, 240, 56, { align: 'right', width: 305 })
      .text(`Issued: ${booking.date}`, 240, 70, { align: 'right', width: 305 });

    // --- MOVIE TICKET CARD ---
    doc.rect(50, 110, 495, 150, 6).fillAndStroke('#FAFAFA', '#000000');
    doc.rect(50, 110, 8, 150).fill('#000000');

    doc.fillColor('#000000').font('Helvetica-Bold').fontSize(15).text(booking.movieTitle, 74, 130);

    // Rating badge
    doc.roundedRect(74, 150, 72, 24, 3).fill('#000000');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10).text(booking.rating, 74, 158, { width: 72, align: 'center' });

    doc.fillColor('#000000').font('Helvetica-Bold').fontSize(10)
      .text('Showtime:', 74, 194)
      .text('Screen:', 74, 211)
      .text('Seats:', 74, 228);

    doc.fillColor('#262626').font('Helvetica')
      .text(booking.showtime, 135, 194)
      .text(booking.auditorium, 135, 211)
      .text(booking.seats.join(',  '), 135, 228);

    // --- QR CODE BOX ---
    doc.image(qrBuffer, 408, 123, { width: 123, height: 123 });

    // --- RECEIPT LINE ITEMS TABLE ---
    let y = 280;
    doc.fillColor('#000000').font('Helvetica-Bold').fontSize(11).text('Order Summary', 50, y);
    y += 20;

    doc.rect(50, y, 495, 24).fill('#000000');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9);
    doc.text('Description', 62, y + 8);
    doc.text('Amount', 445, y + 8, { width: 88, align: 'right' });

    y += 32;
    doc.fillColor('#000000').font('Helvetica').fontSize(10);

    booking.items.forEach((item) => {
      doc.text(item.desc, 62, y, { width: 340 });
      if (item.vatRate) {
        doc.text(item.vatRate, 380, y, { width: 45, align: 'right' });
      }
      doc.text(eur(item.price), 445, y, { width: 88, align: 'right' });

      y += 27;
      doc.moveTo(50, y - 10).lineTo(545, y - 10).strokeColor('#E5E5E5').lineWidth(1).stroke();
    });

    // --- TOTALS ---
    y += 12;
    doc.moveTo(280, y - 6).lineTo(545, y - 6).strokeColor('#000000').lineWidth(1.5).stroke();

    doc.font('Helvetica-Bold').fontSize(13).fillColor('#000000');
    doc.text('TOTAL PAID:', 260, y + 4, { width: 185, align: 'right' });
    doc.text(eur(booking.total), 445, y + 4, { width: 88, align: 'right' });

    // --- FOOTER ---
    doc.moveTo(50, 765).lineTo(545, 765).strokeColor('#000000').lineWidth(1).stroke();
    doc.fillColor('#262626').font('Helvetica-Bold').fontSize(8.5)
      .text('Present this QR code at the auditorium entrance for scanning.', 50, 776, { align: 'center' });

    doc.end();
  });
}

async function sendTicketEmail(rawBooking, session) {
  const booking = formatBookingForReceipt(rawBooking, session);
  if (!booking.customerEmail) {
    console.warn(`Skipping ticket email for ${booking.bookingRef}: no customer email found.`);
    return;
  }

  const pdfBuffer = await generateReceiptBuffer(booking);

  await transporter.sendMail({
    from: `"Rio Cinema" <${process.env.SMTP_USER}>`,
    to: booking.customerEmail,
    subject: `Your E-Ticket & Receipt — ${booking.movieTitle}`,
    text: `Hi ${booking.customerName},\n\nThank you for your booking!\n\nYour receipt and scannable QR ticket are attached.`,
    attachments: [
      {
        filename: `Ticket-${booking.bookingRef}.pdf`,
        content: pdfBuffer,
        contentType: 'application/pdf',
      },
    ],
  });

  console.log(`Ticket receipt sent to ${booking.customerEmail}`);
}

module.exports = { sendTicketEmail, formatBookingForReceipt };
