const express = require('express');
const userRouter = express.Router();
const userModel = require('../../models/user/registeredUserModel');
const reservations = require('../../models/user/userReservationsModel');
const reservationSeatEdit = require('../../models/user/reservationSeatEditModel');
const { emailAddress } = require('../../helpers/validation/emailAddress');
const { MAX_CUSTOMER_SEATS } = require('../../helpers/payments/paymentSeats');
const { selectionFromRequest } = require('../../helpers/payments/selectionRequest');

function reservationError(res, error) {
    if (error.code === 'ACTIVE_CUSTOMER_BOOKING' || error.code === 'LOYALTY_CONFLICT') return res.status(409).json({ error: error.message, code: error.code });
    if (error.code === 'ACCOUNT_UNAVAILABLE') return res.status(401).json({ error: error.message });
    if (error.code === 'RESERVATION_CONFLICT') return res.status(409).json({ error: error.message });
    if (error.code === 'RESERVATION_CHANGED') return res.status(409).json({ error: error.message, code: error.code });
    if (error.code === 'SEAT_CONFLICT') return res.status(409).json({ error: error.message, code: error.code, seatIds: error.seatIds });
    if (['SELECTION_UNAVAILABLE', 'SELECTION_EXPIRED', 'SELECTION_CONFLICT', 'SEAT_UNAVAILABLE'].includes(error.code)) {
        return res.status(409).json({ error: error.message, code: error.code });
    }
    if (error.code === 'INVALID_SEATS' || error.code === 'INVALID_TICKET_PRICING') return res.status(400).json({ error: error.message });
    console.error('User reservation failed:', error.code || 'UNKNOWN_ERROR');
    return res.status(500).json({ error: 'Could not manage your reservation.' });
}

userRouter.get('/', async (req, res) => {
    try {
        const profile = await userModel.getRegisteredProfile(req.user.id);
        if (!profile) return res.status(404).json({ error: 'Account no longer exists' });
        return res.json(profile);
    } catch (error) {
        console.error('Registered profile lookup failed:', error.code || 'UNKNOWN_ERROR');
        return res.status(500).json({ error: 'Could not load your account' });
    }
});

userRouter.get('/reservations', async (req, res) => {
    try { return res.json(await reservations.list(req.user.id)); }
    catch (error) { return reservationError(res, error); }
});

userRouter.post('/reservations', async (req, res) => {
    const { screeningId, seatIds, childSeatIds } = req.body || {};
    if (!Number.isSafeInteger(screeningId) || screeningId < 1 ||
        !Array.isArray(seatIds) || seatIds.length === 0 || seatIds.length > MAX_CUSTOMER_SEATS) {
        return res.status(400).json({ error: `Choose a screening and between 1 and ${MAX_CUSTOMER_SEATS} seats.` });
    }
    if (!emailAddress(req.user.email)) return res.status(400).json({ error: 'Your account needs a valid email address.' });
    try { return res.status(201).json(await reservations.create(req.user, screeningId, seatIds, selectionFromRequest(req), childSeatIds)); }
    catch (error) { return reservationError(res, error); }
});

userRouter.route('/reservations/:id/seats')
    .get(async (req, res) => {
        // Reservation IDs are UUIDs.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
            return res.status(404).json({ error: 'Reservation not found.' });
        }
        try {
            res.set('Cache-Control', 'no-store');
            const result = await reservationSeatEdit.get(req.user.id, req.params.id);
            return result ? res.json(result) : res.status(404).json({ error: 'Reservation not found.' });
        } catch (error) { return reservationError(res, error); }
    })
    .patch(async (req, res) => {
        // Reservation IDs are UUIDs.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
            return res.status(404).json({ error: 'Reservation not found.' });
        }
        try {
            const result = await reservationSeatEdit.update(req.user.id, req.params.id, req.body || {});
            return result ? res.json(result) : res.status(404).json({ error: 'Reservation not found.' });
        } catch (error) { return reservationError(res, error); }
    });

userRouter.patch('/reservations/:id/ticket-types', async (req, res) => {
    // Reservation IDs are UUIDs.
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
        return res.status(404).json({ error: 'Reservation not found.' });
    }
    try {
        return await reservations.updateTicketTypes(req.user.id, req.params.id, req.body?.childSeatIds)
            ? res.json({ updated: true })
            : res.status(404).json({ error: 'Reservation not found.' });
    } catch (error) { return reservationError(res, error); }
});

userRouter.delete('/reservations/:id', async (req, res) => {
    // Reservation IDs are UUIDs.
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
        return res.status(404).json({ error: 'Reservation not found.' });
    }
    try {
        return await reservations.cancel(req.user.id, req.params.id)
            ? res.json({ cancelled: true })
            : res.status(404).json({ error: 'Reservation not found.' });
    } catch (error) { return reservationError(res, error); }
});

module.exports = userRouter;
