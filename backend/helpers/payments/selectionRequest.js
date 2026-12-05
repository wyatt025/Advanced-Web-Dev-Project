const { selectionHoldsEnabled } = require('./selectionHoldsEnabled');

function selectionFromRequest(req) {
    if (!selectionHoldsEnabled()) return null;
    const id = req.get('x-seat-selection-id');
    const token = req.get('x-seat-selection-token');
    // Selection IDs are UUIDs; tokens are 32 random bytes encoded as hexadecimal.
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
        !token || !/^[0-9a-f]{64}$/i.test(token)) {
        const error = new Error('Your seat selection session is missing or invalid.');
        error.code = 'SELECTION_UNAVAILABLE';
        throw error;
    }
    return { id, token };
}

module.exports = { selectionFromRequest };
