const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const createSeatSelectionRouter = require('../routes/payments/seatSelectionRoutes');
const { selectionFromRequest } = require('../helpers/payments/selectionRequest');

test('selection API and handoff are enabled by default and disabled together', async (t) => {
    const previous = process.env.SEAT_SELECTION_HOLDS_ENABLED;
    delete process.env.SEAT_SELECTION_HOLDS_ENABLED;
    t.after(() => {
        if (previous === undefined) delete process.env.SEAT_SELECTION_HOLDS_ENABLED;
        else process.env.SEAT_SELECTION_HOLDS_ENABLED = previous;
    });
    const app = express();
    app.use(createSeatSelectionRouter({
        originCheck: (_req, _res, next) => next(),
        model: { async create(movieId) { return { movieId }; } },
    }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const post = () => fetch(`http://127.0.0.1:${server.address().port}/seat-selection-sessions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ movieId: 3 }),
    });
    const request = { get: () => undefined };
    assert.equal((await post()).status, 201);
    assert.throws(() => selectionFromRequest(request), { code: 'SELECTION_UNAVAILABLE' });
    process.env.SEAT_SELECTION_HOLDS_ENABLED = 'false';
    assert.equal((await post()).status, 503);
    assert.equal(selectionFromRequest(request), null);
});
