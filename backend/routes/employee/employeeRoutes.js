const express = require('express');
const bcrypt = require('bcrypt');
const employeeModel = require('../../models/employee/employeeModel');
const { authenticate, requireRole } = require('../../middleware/authentication');
const { emailAddress } = require('../../helpers/validation/emailAddress');

const employeeRouter = express.Router();

function validReservationId(kind, id) {
    return kind === 'booking'
        ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
        : kind === 'seat' && Number.isSafeInteger(Number(id)) && Number(id) > 0;
}

function handleError(res, error) {
    if (error.code === 'RESERVATION_CONFLICT' || error.code === 'LOYALTY_CONFLICT') return res.status(409).json({ error: error.message });
    if (error.code === 'INVALID_SEATS' || error.code === 'INVALID_TICKET_PRICING') return res.status(400).json({ error: error.message });
    console.error('Employee operation failed:', error.code || 'UNKNOWN_ERROR');
    return res.status(500).json({ error: 'Could not complete the employee operation.' });
}

employeeRouter.use(authenticate);
employeeRouter.use(requireRole('employee', 'admin'));

employeeRouter.get('/reservations', async (_req, res) => {
    try { return res.json(await employeeModel.listReservations()); }
    catch (error) { return handleError(res, error); }
});

employeeRouter.post('/reservations', async (req, res) => {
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
        const result = await employeeModel.createReservation({
            name: name.trim(), email: normalizedEmail, phone: phone?.trim() || null,
            userId: userId || null, screeningId, seats, childSeatIds, advanceReservation,
        });
        return res.status(201).json(result);
    } catch (error) { return handleError(res, error); }
});

employeeRouter.get('/tickets', async (req, res) => {
    const hasQuery = Object.prototype.hasOwnProperty.call(req.query, 'q');
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (hasQuery && (query.length < 2 || query.length > 255)) {
        return res.status(400).json({ error: 'Enter at least two characters to look up tickets.' });
    }
    try {
        return res.json(query
            ? await employeeModel.searchTickets(query)
            : await employeeModel.listTickets());
    }
    catch (error) { return handleError(res, error); }
});

employeeRouter.get('/users', async (req, res) => {
    const hasQuery = Object.prototype.hasOwnProperty.call(req.query, 'q');
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (hasQuery && (query.length < 2 || query.length > 255)) {
        return res.status(400).json({ error: 'Enter at least two characters to search customers.' });
    }
    try {
        return res.json(query
            ? await employeeModel.searchUsers(query)
            : await employeeModel.listUsers());
    }
    catch (error) { return handleError(res, error); }
});

employeeRouter.get('/users/:id', async (req, res) => {
    if (!/^[1-9]\d*$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid customer ID.' });
    try {
        const user = await employeeModel.getUserInfo(Number(req.params.id));
        return user ? res.json(user) : res.status(404).json({ error: 'Customer not found.' });
    } catch (error) { return handleError(res, error); }
});

employeeRouter.get('/screenings', async (_req, res) => {
    try { return res.json(await employeeModel.listScreenings()); }
    catch (error) { return handleError(res, error); }
});

employeeRouter.get('/screenings/:id', async (req, res) => {
    if (!/^[1-9]\d*$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid screening ID.' });
    try {
        const screening = await employeeModel.getScreening(Number(req.params.id));
        return screening ? res.json(screening) : res.status(404).json({ error: 'Screening not found.' });
    } catch (error) { return handleError(res, error); }
});

employeeRouter.patch('/screenings/:screeningId/seats', async (req, res) => {
    const screeningId = Number(req.params.screeningId);
    const changes = req.body?.changes;
    if (!/^[1-9]\d*$/.test(req.params.screeningId) ||
        !Number.isSafeInteger(screeningId) ||
        !Array.isArray(changes) || changes.length === 0 || changes.length > 500 ||
        changes.some((change) => !change || !Number.isSafeInteger(change.seatNumber) ||
            change.seatNumber < 1 || !['block', 'open'].includes(change.action)) ||
        new Set(changes.map((change) => change.seatNumber)).size !== changes.length) {
        return res.status(400).json({ error: 'Choose valid, unique seat changes.' });
    }
    try {
        return res.json(await employeeModel.updateSeats(screeningId, changes, req.user.id));
    } catch (error) { return handleError(res, error); }
});

employeeRouter.post('/screenings/:screeningId/seats/:seatNumber', async (req, res) => {
    const { screeningId, seatNumber } = req.params;
    if (!/^[1-9]\d*$/.test(screeningId) || !/^[1-9]\d*$/.test(seatNumber) ||
        !Number.isSafeInteger(Number(screeningId)) || !Number.isSafeInteger(Number(seatNumber))) {
        return res.status(400).json({ error: 'Invalid screening or seat number.' });
    }
    try {
        const result = await employeeModel.blockSeat(Number(screeningId), Number(seatNumber), req.user.id);
        return res.status(201).json(result);
    } catch (error) { return handleError(res, error); }
});

employeeRouter.delete('/screenings/:screeningId/seats/:seatNumber', async (req, res) => {
    const { screeningId, seatNumber } = req.params;
    if (!/^[1-9]\d*$/.test(screeningId) || !/^[1-9]\d*$/.test(seatNumber) ||
        !Number.isSafeInteger(Number(screeningId)) || !Number.isSafeInteger(Number(seatNumber))) {
        return res.status(400).json({ error: 'Invalid screening or seat number.' });
    }
    try {
        const opened = await employeeModel.openSeat(Number(screeningId), Number(seatNumber));
        return opened
            ? res.json({ screeningId: Number(screeningId), seatNumber: Number(seatNumber), taken: false })
            : res.status(404).json({ error: 'This seat is not blocked by an employee.' });
    } catch (error) { return handleError(res, error); }
});

employeeRouter.patch('/reservations/:kind/:id/paid', async (req, res) => {
    const { kind, id } = req.params;
    const amount = req.body?.expectedAmountCents;
    if (!validReservationId(kind, id) || !Number.isSafeInteger(amount) || amount < 0 || amount > 2147483647) {
        return res.status(400).json({ error: 'Invalid reservation or payment amount.' });
    }
    try {
        const result = await employeeModel.markPaid(kind, id, amount);
        return result ? res.json(result) : res.status(404).json({ error: 'Reservation not found.' });
    } catch (error) { return handleError(res, error); }
});
employeeRouter.patch('/reservations/booking/:id/ticket-types', async (req, res) => {
    if (!validReservationId('booking', req.params.id)) return res.status(400).json({ error: 'Invalid reservation.' });
    try {
        return await employeeModel.updateTicketTypes(req.params.id, req.body?.childSeatIds)
            ? res.json({ updated: true }) : res.status(404).json({ error: 'Reservation not found.' });
    } catch (error) { return handleError(res, error); }
});

employeeRouter.delete('/reservations/:kind/:id', async (req, res) => {
    const { kind, id } = req.params;
    if (!validReservationId(kind, id)) return res.status(400).json({ error: 'Invalid reservation.' });
    try {
        const cancelled = await employeeModel.cancel(kind, id);
        return cancelled ? res.json({ cancelled: true }) : res.status(404).json({ error: 'Reservation not found.' });
    } catch (error) { return handleError(res, error); }
});
employeeRouter.patch('/password', async (req, res) => {
    const password = req.body?.password;
    const confirmation = req.body?.confirmPassword;
    if (typeof password !== 'string' || typeof confirmation !== 'string' ||
        password !== confirmation || password.length < 8 ||
        Buffer.byteLength(password, 'utf8') > 72) {
        return res.status(400).json({ error: 'Enter matching passwords between 8 and 72 bytes.' });
    }
    try {
        const passwordHash = await bcrypt.hash(password, 10);
        const changed = await employeeModel.changePassword(req.user.id, passwordHash);
        return changed
            ? res.json({ changed: true })
            : res.status(404).json({ error: 'Account not found.' });
    } catch (error) { return handleError(res, error); }
});

module.exports = employeeRouter;
