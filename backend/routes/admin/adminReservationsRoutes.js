const express = require('express');
const model = require('../../models/admin/adminReservationsModel');
const { emailAddress } = require('../../helpers/validation/emailAddress');
const router = express.Router();

function validReservationId(kind, id) {
    // Booking IDs are UUIDs; older standalone reservations use numeric IDs.
    return kind === 'booking'
        ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
        : kind === 'seat' && Number.isSafeInteger(Number(id)) && Number(id) > 0;
}

function handleError(res, error) {
    if (error.code === 'RESERVATION_CONFLICT' || error.code === 'LOYALTY_CONFLICT') return res.status(409).json({ error: error.message });
    if (error.code === 'INVALID_SEATS' || error.code === 'INVALID_TICKET_PRICING') return res.status(400).json({ error: error.message });
    console.error('Reservation management failed:', error.code || 'UNKNOWN_ERROR');
    return res.status(500).json({ error: 'Could not manage reservations.' });
}

router.get('/', async (req, res) => {
    try { return res.json(await model.list()); }
    catch (error) { return handleError(res, error); }
});
router.get('/users', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (query.length < 2 || query.length > 255) return res.status(400).json({ error: 'Enter at least two characters to search.' });
    try { return res.json(await model.searchUsers(query)); }
    catch (error) { return handleError(res, error); }
});
router.post('/', async (req, res) => {
    const { name, email, phone, userId, screeningId, seats, childSeatIds, advanceReservation = false } = req.body || {};
    const normalizedEmail = emailAddress(email);
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 255 || !normalizedEmail ||
        (phone != null && (typeof phone !== 'string' || phone.trim().length > 50)) ||
        typeof advanceReservation !== 'boolean' ||
        (userId != null && (!Number.isSafeInteger(userId) || userId < 1)) ||
        (advanceReservation && !userId) ||
        !Number.isSafeInteger(screeningId) || screeningId < 1 ||
        !Array.isArray(seats) || !seats.length || seats.length > 500) {
        return res.status(400).json({ error: 'Enter valid customer details, a screening, and at least one seat.' });
    }
    try {
        return res.status(201).json(await model.create({
            name: name.trim(), email: normalizedEmail, phone: phone?.trim() || null,
            userId: userId || null, screeningId, seats, childSeatIds, advanceReservation,
        }));
    } catch (error) { return handleError(res, error); }
});
router.patch('/:kind/:id/paid', async (req, res) => {
    const { kind, id } = req.params;
    const amount = req.body?.expectedAmountCents;
    if (!validReservationId(kind, id) || !Number.isSafeInteger(amount) || amount < 0 || amount > 2147483647) {
        return res.status(400).json({ error: 'Invalid reservation or payment amount.' });
    }
    try {
        const result = await model.markPaid(kind, id, amount);
        return result ? res.json(result) : res.status(404).json({ error: 'Reservation not found.' });
    } catch (error) { return handleError(res, error); }
});
router.patch('/booking/:id/ticket-types', async (req, res) => {
    if (!validReservationId('booking', req.params.id)) return res.status(400).json({ error: 'Invalid reservation.' });
    try {
        return await model.updateTicketTypes(req.params.id, req.body?.childSeatIds)
            ? res.json({ updated: true }) : res.status(404).json({ error: 'Reservation not found.' });
    } catch (error) { return handleError(res, error); }
});
router.delete('/:kind/:id', async (req, res) => {
    const { kind, id } = req.params;
    const status = req.body?.status;
    if (!validReservationId(kind, id) || !['pending_payment', 'paid', 'expired', 'cancelled', 'unpaid'].includes(status)) {
        return res.status(400).json({ error: 'Invalid reservation or status.' });
    }
    try {
        const deleted = await model.delete(kind, id, status);
        return deleted ? res.json({ deleted: true }) : res.status(404).json({ error: 'Reservation not found.' });
    } catch (error) { return handleError(res, error); }
});

module.exports = router;
