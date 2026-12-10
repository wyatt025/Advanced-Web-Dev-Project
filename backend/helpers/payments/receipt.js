const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const nodemailer = require('nodemailer');
// Format
// {
//   theaterName: 'RIO CINEMA',
//   bookingRef: '0b9660c4-a65a-4387-8155-9c7854bf4c69',
//   date: '9/12/2026, 16:00',
//   movieTitle: 'Blade Runner 2049',
//   rating: 'PG-18',
//   auditorium: 'Auditorium 1',
//   showtime: '13/12/2026, 18:00',
//   seats: ['75'],
//   customerName: 'Teemu',
//   customerEmail: 'willniko67@gmail.com',
//   items: [
//     { desc: 'Adult Ticket - 75', price: 0 },
//     { desc: 'Adult Ticket - 75', price: 0 },
//     { desc: 'Adult Ticket - 75', price: 0 },
//     { desc: 'Adult Ticket - 75', price: 0 },
//     { desc: 'Adult Ticket - 75', price: 0 },
//     { desc: 'Adult Ticket - 75', price: 0 }
//   ],
//   total: 0
// };
const transporter = nodemailer.createTransport({
  host: 'smtp.protonmail.ch',
  port: 587,
  secure: false, // STARTTLS on port 587
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS, 
  },
});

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

    doc.fillColor('#000000').font('Helvetica-Bold').fontSize(20).text(booking.theaterName, 50, 34);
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

export async function sendTicketEmail(booking) {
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

module.exports = { sendTicketEmail }