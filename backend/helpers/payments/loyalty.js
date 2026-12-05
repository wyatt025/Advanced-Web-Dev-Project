const REQUIRED_TICKETS = 9;

function loyaltyError(message) {
    const error = new Error(message);
    error.code = 'LOYALTY_CONFLICT';
    return error;
}

function progress(count) {
    if (!Number.isSafeInteger(count) || count < 0 || count > REQUIRED_TICKETS) {
        throw loyaltyError('Loyalty progress needs staff review.');
    }
    return {
        paidTickets: count,
        ticketsRemaining: REQUIRED_TICKETS + 1 - count,
        discountAvailable: count === REQUIRED_TICKETS,
    };
}

function rewardCount(paidTickets, seatCount) {
    progress(paidTickets);
    if (!Number.isSafeInteger(seatCount) || seatCount < 1 || !Number.isSafeInteger(paidTickets + seatCount)) {
        throw loyaltyError('Loyalty ticket count needs staff review.');
    }
    return Math.floor((paidTickets + seatCount) / 10);
}

async function lockLoyalty(connection, userId) {
    await connection.execute(
        'INSERT INTO customer_loyalty (user_id) VALUES (?) ON DUPLICATE KEY UPDATE user_id = user_id',
        [userId]
    );
    const [rows] = await connection.execute(
        `SELECT paid_tickets AS paidTickets, pending_booking_id AS pendingBookingId
         FROM customer_loyalty WHERE user_id = ? FOR UPDATE`, [userId]
    );
    if (rows.length !== 1) throw loyaltyError('Loyalty progress is unavailable.');
    return { ...progress(rows[0].paidTickets), pendingBookingId: rows[0].pendingBookingId };
}

async function reserveLoyalty(connection, userId, bookingId) {
    const state = await lockLoyalty(connection, userId);
    if (state.pendingBookingId) throw loyaltyError('Resolve the customer’s current checkout before starting another payment.');
    await connection.execute(
        'UPDATE customer_loyalty SET pending_booking_id = ? WHERE user_id = ?',
        [bookingId, userId]
    );
    return state.paidTickets;
}

async function settleLoyalty(connection, { userId, bookingId, discountApplied, seatCount, reserved, perTicket = true }) {
    const state = await lockLoyalty(connection, userId);
    if ((reserved && state.pendingBookingId !== bookingId) || (!reserved && state.pendingBookingId)) {
        throw loyaltyError('The customer has an unresolved checkout; payment needs review.');
    }
    const rewards = rewardCount(state.paidTickets, seatCount);
    if ((perTicket ? rewards > 0 : state.discountAvailable) !== discountApplied) {
        throw loyaltyError('Loyalty progress changed; payment needs review.');
    }
    const next = perTicket ? (state.paidTickets + seatCount) % 10
        : discountApplied ? 0 : Math.min(REQUIRED_TICKETS, state.paidTickets + seatCount);
    await connection.execute(
        'UPDATE customer_loyalty SET paid_tickets = ?, pending_booking_id = NULL WHERE user_id = ?',
        [next, userId]
    );
}

async function releaseLoyalty(connection, userId, bookingId) {
    const state = await lockLoyalty(connection, userId);
    if (state.pendingBookingId !== bookingId) throw loyaltyError('The customer checkout needs staff review.');
    await connection.execute(
        'UPDATE customer_loyalty SET pending_booking_id = NULL WHERE user_id = ?', [userId]
    );
}

module.exports = { progress, rewardCount, lockLoyalty, reserveLoyalty, settleLoyalty, releaseLoyalty };
