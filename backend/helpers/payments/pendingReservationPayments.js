async function ensureNoPendingReservationPayments(connection, screeningId) {
    const [bookings] = await connection.execute(
        `SELECT id FROM ticket_bookings
         WHERE screening_id = ? AND advance_reservation = TRUE AND status = 'pending_payment'
         LIMIT 1 FOR UPDATE`,
        [screeningId]
    );
    if (bookings.length) {
        const error = new Error('This screening has a reservation payment in progress. Resolve it before changing or deleting the screening.');
        error.code = 'SCREENING_CONFLICT';
        throw error;
    }
}

module.exports = { ensureNoPendingReservationPayments };
