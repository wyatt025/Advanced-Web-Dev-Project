const express = require('express');
const { checkOrigin } = require('../../middleware/checkOrigin');
const { MAX_CUSTOMER_SEATS } = require('../../helpers/payments/paymentSeats');
const { selectionHoldsEnabled } = require('../../helpers/payments/selectionHoldsEnabled');

function createSeatSelectionRouter({
    model,
    originCheck = checkOrigin,
    enabled = selectionHoldsEnabled,
} = {}) {
    const router = express.Router();
    let activeModel = model;
    function getModel() {
        if (!activeModel) activeModel = require('../../models/payments/seatSelectionModel');
        return activeModel;
    }
    function handleError(res, error) {
        if (error.code === 'INVALID_SEATS') return res.status(400).json({ error: error.message, code: error.code });
        if (['SELECTION_UNAVAILABLE', 'SELECTION_EXPIRED', 'SELECTION_CONFLICT', 'SEAT_UNAVAILABLE'].includes(error.code)) {
            return res.status(409).json({ error: error.message, code: error.code });
        }
        console.error('Seat selection failed:', error.code || 'UNKNOWN_ERROR');
        return res.status(500).json({ error: 'Could not manage seat selection.' });
    }
    router.use('/seat-selection-sessions', originCheck, express.json(), (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        if (!enabled()) return res.status(503).json({ error: 'Seat selection holds are not available.' });
        return next();
    });
    router.post('/seat-selection-sessions', async (req, res) => {
        const { movieId } = req.body || {};
        if (!Number.isSafeInteger(movieId) || movieId < 1) {
            return res.status(400).json({ error: 'Choose a valid movie.' });
        }
        try {
            return res.status(201).json(await getModel().create(movieId));
        } catch (error) { return handleError(res, error); }
    });
    router.get('/seat-selection-sessions/:id', async (req, res) => {
        // Selection session IDs are UUIDs.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
            return res.status(404).json({ error: 'Seat selection session not found.' });
        }
        try {
            return res.json(await getModel().get({ id: req.params.id, token: req.get('x-seat-selection-token') }));
        } catch (error) { return handleError(res, error); }
    });
    router.put('/seat-selection-sessions/:id/seats', async (req, res) => {
        // Selection session IDs are UUIDs.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
            return res.status(404).json({ error: 'Seat selection session not found.' });
        }
        const { screeningId, seatIds } = req.body || {};
        if (!Number.isSafeInteger(screeningId) || screeningId < 1 ||
            !Array.isArray(seatIds) || seatIds.length > MAX_CUSTOMER_SEATS) {
            return res.status(400).json({ error: 'Choose a valid screening and seats.' });
        }
        try {
            const input = { id: req.params.id, token: req.get('x-seat-selection-token') };
            if (!seatIds.length) {
                await getModel().clear(input);
                return res.json({ screeningId: null, seatIds: [] });
            }
            return res.json(await getModel().setSeats({ ...input, screeningId, seatIds }));
        } catch (error) { return handleError(res, error); }
    });
    router.delete('/seat-selection-sessions/:id', async (req, res) => {
        // Selection session IDs are UUIDs.
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
            return res.status(404).json({ error: 'Seat selection session not found.' });
        }
        try {
            await getModel().clear({ id: req.params.id, token: req.get('x-seat-selection-token'), cancel: true });
            return res.json({ cancelled: true });
        } catch (error) { return handleError(res, error); }
    });
    return router;
}

module.exports = createSeatSelectionRouter;
