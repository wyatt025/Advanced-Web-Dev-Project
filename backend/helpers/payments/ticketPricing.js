function invalidPricing(message) {
    const error = new Error(message);
    error.code = 'INVALID_TICKET_PRICING';
    return error;
}

function calculateTicketPrices({ basePriceCents, isNewMovie, childTickets, loyaltyDiscountCount = 0 }) {
    if (!Number.isSafeInteger(basePriceCents) || basePriceCents <= 0 ||
        typeof isNewMovie !== 'boolean' ||
        !Array.isArray(childTickets) || childTickets.length === 0 ||
        childTickets.some((isChild) => typeof isChild !== 'boolean') ||
        !Number.isSafeInteger(loyaltyDiscountCount) || loyaltyDiscountCount < 0 ||
        loyaltyDiscountCount > childTickets.length) {
        throw invalidPricing('Ticket pricing details are invalid.');
    }

    const numerator = BigInt(basePriceCents) * (isNewMovie ? 115n : 100n);
    const discounted = new Set(childTickets.map((isChild, index) => ({ isChild, index }))
        .sort((a, b) => Number(a.isChild) - Number(b.isChild) || a.index - b.index)
        .slice(0, loyaltyDiscountCount).map((ticket) => ticket.index));
    const prices = childTickets.map((isChild, index) => {
        const denominator = 100n * (isChild ? 2n : 1n) * (discounted.has(index) ? 2n : 1n);
        const cents = (numerator + denominator / 2n) / denominator;
        if (cents > BigInt(Number.MAX_SAFE_INTEGER)) {
            throw invalidPricing('The ticket price is too large to record.');
        }
        return Number(cents);
    });
    const total = prices.reduce((sum, cents) => sum + BigInt(cents), 0n);
    if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw invalidPricing('The total price is too large to record.');
    }
    return { prices, totalCents: Number(total) };
}

function normalizeChildSeats(seatIds, childSeatIds) {
    if (!Array.isArray(seatIds) || seatIds.length === 0 ||
        seatIds.some((seat) => !Number.isSafeInteger(seat) || seat < 1) ||
        new Set(seatIds).size !== seatIds.length ||
        !Array.isArray(childSeatIds) ||
        childSeatIds.some((seat) => !Number.isSafeInteger(seat) || seat < 1) ||
        new Set(childSeatIds).size !== childSeatIds.length) {
        throw invalidPricing('Ticket types must identify unique selected seats.');
    }

    const seats = new Set(seatIds);
    if (childSeatIds.some((seat) => !seats.has(seat))) {
        throw invalidPricing('Child tickets must match selected seats.');
    }
    return [...childSeatIds].sort((a, b) => a - b);
}

function ticketLineItems(title, prices, childTickets) {
    if (typeof title !== 'string' || !title.trim() ||
        !Array.isArray(prices) || prices.length === 0 ||
        prices.some((price) => !Number.isSafeInteger(price) || price < 0) ||
        !Array.isArray(childTickets) || childTickets.length !== prices.length ||
        childTickets.some((isChild) => typeof isChild !== 'boolean')) {
        throw invalidPricing('Ticket prices cannot be prepared for checkout.');
    }
    const counts = new Map();
    prices.forEach((price, index) => {
        const key = `${price}:${childTickets[index]}`;
        const item = counts.get(key);
        if (item) item.quantity += 1;
        else counts.set(key, { price, isChild: childTickets[index], quantity: 1 });
    });
    return [...counts.values()].map(({ price, isChild, quantity }) => ({
        price_data: {
            currency: 'eur',
            product_data: { name: `${title} - ${isChild ? 'child' : 'adult'} cinema ticket` },
            unit_amount: price,
        },
        quantity,
    }));
}

module.exports = { calculateTicketPrices, normalizeChildSeats, ticketLineItems };
