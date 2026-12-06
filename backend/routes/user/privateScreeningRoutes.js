const express = require('express');
const router = express.Router();
const model = require('../../models/privateScreeningModel');
const { validatePrivateScreeningRequest } = require('../../helpers/validation/privateScreeningRequest');

router.get('/options', async (req, res) => {
    try {
        return res.json(await model.options());
    } catch (error) {
        console.error('Private screening options failed:', error.code || 'UNKNOWN_ERROR');
        return res.status(500).json({ error: 'Could not load movie and cinema options.' });
    }
});

router.post('/', async (req, res) => {
    try {
        const request = validatePrivateScreeningRequest(req.body);
        if (!await model.create(request)) {
            return res.status(409).json({ error: 'The movie or cinema is no longer available. Reload the page and try again.' });
        }
        return res.status(201).json({ message: 'Your request was sent. The cinema will contact you manually.' });
    } catch (error) {
        if (error.code === 'INVALID_REQUEST') return res.status(400).json({ error: error.message });
        console.error('Private screening request failed:', error.code || 'UNKNOWN_ERROR');
        return res.status(500).json({ error: 'Could not send your request. Please try again.' });
    }
});

module.exports = router;
