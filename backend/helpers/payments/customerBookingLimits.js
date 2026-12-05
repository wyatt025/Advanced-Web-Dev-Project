async function checkCustomerBookingLimits(connection, userId, creatingReservation) {
    const [users] = await connection.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);
    if (!users.length) {
        const error = new Error('Your account no longer exists.');
        error.code = 'ACCOUNT_UNAVAILABLE';
        throw error;
    }
    const [checkouts] = await connection.execute(
        `SELECT id FROM ticket_bookings
         WHERE user_id = ? AND status = 'pending_payment'
           AND (advance_reservation = TRUE OR stripe_recovery_required = TRUE OR hold_expires_at > UTC_TIMESTAMP())
         LIMIT 1 FOR UPDATE`, [userId]
    );
    if (checkouts.length) {
        const error = new Error('Complete or resolve your current checkout before starting another transaction.');
        error.code = 'ACTIVE_CUSTOMER_BOOKING';
        throw error;
    }
    if (creatingReservation) {
        const [reservations] = await connection.execute(
            `SELECT b.id FROM ticket_bookings b JOIN screenings s ON s.id = b.screening_id
             WHERE b.user_id = ? AND b.advance_reservation = TRUE AND b.status = 'unpaid'
               AND s.date > DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 HOUR)
             LIMIT 1 FOR UPDATE`, [userId]
        );
        if (reservations.length) {
            const error = new Error('Pay for or cancel your existing reservation before creating another.');
            error.code = 'ACTIVE_CUSTOMER_BOOKING';
            throw error;
        }
    }
}

module.exports = { checkCustomerBookingLimits };
