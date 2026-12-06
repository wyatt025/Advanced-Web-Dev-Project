const express = require('express');
const router = express.Router();
const model = require('../../models/privateScreeningModel');
const statuses = ['pending', 'confirmed', 'cancelled'];

router.get('/', async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store');
        return res.json(await model.list());
    } catch (error) {
        console.error('Private screening request list failed:', error.code || 'UNKNOWN_ERROR');
        return res.status(500).json({ error: 'Could not load company booking requests.' });
    }
});

router.patch('/:id', async (req, res) => {
    const id = Number(req.params.id);
    const { status, expectedStatus } = req.body || {};
    if (!Number.isSafeInteger(id) || id < 1 || !statuses.includes(status) ||
        !statuses.includes(expectedStatus) || status === expectedStatus) {
        return res.status(400).json({ error: 'Select a valid request and a different status.' });
    }
    try {
        if (!await model.updateStatus(id, expectedStatus, status)) {
            return res.status(409).json({ error: 'The request changed or no longer exists. Reload the list.' });
        }
        return res.json({ status });
    } catch (error) {
        console.error('Private screening status update failed:', error.code || 'UNKNOWN_ERROR');
        return res.status(500).json({ error: 'Could not update the request.' });
    }
});

module.exports = router;
