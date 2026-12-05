const pools = require('../../config/database');
const { transaction } = require('../../helpers/database/transaction');
const { settleLoyalty, releaseLoyalty } = require('../../helpers/payments/loyalty');

function reconciliationError(message) {
    const error = new Error(message);
    error.code = 'PAYMENT_RECONCILIATION_REQUIRED';
    return error;
}

function classify(booking, session) {
    if (!session || typeof session.id !== 'string' || !session.id ||
        session.mode !== 'payment' || session.client_reference_id !== booking.id ||
        session.metadata?.bookingId !== booking.id || session.metadata?.ticketCheckoutRecovery !== '1' ||
        (booking.sessionId && booking.sessionId !== session.id) ||
        session.currency !== 'eur' || !Number.isSafeInteger(booking.amountCents) ||
        booking.amountCents <= 0 || session.amount_total !== booking.amountCents) {
        throw reconciliationError('Stripe session details do not match the ticket booking.');
    }
    if (session.payment_status === 'paid') {
        if (session.status !== 'complete' || typeof session.payment_intent !== 'string' || !session.payment_intent) {
            throw reconciliationError('The paid Stripe session needs manual review.');
        }
        return { outcome: 'paid', paymentIntentId: session.payment_intent };
    }
    if (session.payment_status === 'unpaid' && session.status === 'open') return { outcome: 'open' };
    if (session.payment_status === 'unpaid' && session.status === 'expired') return { outcome: 'expired' };
    return { outcome: 'unresolved' };
}

async function getBooking(id) {
    const [rows] = await pools.auth.execute(
        `SELECT id, stripe_checkout_session_id AS sessionId FROM ticket_bookings
         WHERE id = ? AND advance_reservation = FALSE AND stripe_recovery_required = TRUE`, [id]
    );
    return rows[0] || null;
}

async function listUnresolved() {
    const [rows] = await pools.auth.execute(
        `SELECT id, stripe_checkout_session_id AS sessionId FROM ticket_bookings
         WHERE status = 'pending_payment' AND advance_reservation = FALSE AND stripe_recovery_required = TRUE
         ORDER BY created_at, id`
    );
    return rows;
}

async function applySession(id, session) {
    return transaction(pools.auth, 'Ticket checkout reconciliation', async (connection) => {
        const [rows] = await connection.execute(
            `SELECT id, status, reserved_seats AS reservedSeats, total_amount_cents AS amountCents,
                    user_id AS userId, loyalty_tracked AS loyaltyTracked, loyalty_discount AS loyaltyDiscount,
                    loyalty_per_ticket AS loyaltyPerTicket,
                    stripe_checkout_session_id AS sessionId, stripe_payment_intent_id AS paymentIntentId
             FROM ticket_bookings WHERE id = ? AND advance_reservation = FALSE
               AND stripe_recovery_required = TRUE FOR UPDATE`, [id]
        );
        if (!rows.length) throw reconciliationError('Ticket booking not found.');
        const booking = rows[0];
        const decision = classify(booking, session);
        if (booking.status === 'paid') {
            if (decision.outcome === 'paid' && booking.paymentIntentId === decision.paymentIntentId) return decision;
            if (decision.outcome === 'open') return { outcome: 'paid' };
            throw reconciliationError('A previously paid booking changed.');
        }
        if (booking.status === 'expired') {
            if (decision.outcome === 'expired') return decision;
            throw reconciliationError('An expired ticket booking has a conflicting Stripe outcome.');
        }
        if (booking.status !== 'pending_payment') throw reconciliationError('Ticket booking status changed.');
        const [seats] = await connection.execute(
            'SELECT seatNumber, isPaid FROM reservations WHERE booking_id = ? ORDER BY seatNumber FOR UPDATE', [id]
        );
        const expected = typeof booking.reservedSeats === 'string'
            ? JSON.parse(booking.reservedSeats) : booking.reservedSeats;
        if (!Array.isArray(expected) || !expected.length || expected.length !== seats.length ||
            seats.some((seat, index) => seat.isPaid || seat.seatNumber !== expected[index])) {
            throw reconciliationError('Ticket booking seats need manual review.');
        }
        await connection.execute(
            'UPDATE ticket_bookings SET stripe_checkout_session_id = ? WHERE id = ? AND status = ?',
            [session.id, id, 'pending_payment']
        );
        if (decision.outcome === 'paid') {
            if (booking.loyaltyTracked && booking.userId) {
                await settleLoyalty(connection, {
                    userId: booking.userId, bookingId: id,
                    discountApplied: Boolean(booking.loyaltyDiscount), seatCount: seats.length, reserved: true,
                    perTicket: Boolean(booking.loyaltyPerTicket),
                });
            }
            const [updatedSeats] = await connection.execute(
                'UPDATE reservations SET isPaid = TRUE WHERE booking_id = ? AND isPaid = FALSE', [id]
            );
            if (updatedSeats.affectedRows !== seats.length) throw reconciliationError('Could not confirm all paid seats.');
            const [updated] = await connection.execute(
                `UPDATE ticket_bookings SET status = 'paid', stripe_payment_intent_id = ?, paid_at = UTC_TIMESTAMP()
                 WHERE id = ? AND status = 'pending_payment'`, [decision.paymentIntentId, id]
            );
            if (updated.affectedRows !== 1) throw reconciliationError('Could not confirm the paid booking.');
        } else if (decision.outcome === 'expired') {
            if (booking.loyaltyTracked && booking.userId) {
                await releaseLoyalty(connection, booking.userId, id);
            }
            const [updated] = await connection.execute(
                `UPDATE ticket_bookings SET status = 'expired' WHERE id = ? AND status = 'pending_payment'`, [id]
            );
            if (updated.affectedRows !== 1) throw reconciliationError('Could not expire the ticket booking.');
            await connection.execute('DELETE FROM reservations WHERE booking_id = ? AND isPaid = FALSE', [id]);
        }
        return decision;
    });
}

module.exports = { getBooking, listUnresolved, applySession, classify };
