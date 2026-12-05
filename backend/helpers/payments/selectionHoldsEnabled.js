function selectionHoldsEnabled() {
    return process.env.SEAT_SELECTION_HOLDS_ENABLED !== 'false';
}

module.exports = { selectionHoldsEnabled };
