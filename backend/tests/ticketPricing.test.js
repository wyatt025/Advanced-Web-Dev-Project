const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calculateTicketPrices, normalizeChildSeats, ticketLineItems } = require('../helpers/payments/ticketPricing');

test('calculates mixed adult and child tickets after the new movie increase', () => {
    assert.deepEqual(calculateTicketPrices({
        basePriceCents: 1000,
        isNewMovie: true,
        childTickets: [false, true],
        loyaltyDiscountCount: 0,
    }), { prices: [1150, 575], totalCents: 1725 });
});

test('applies rewards to the highest-priced tickets first', () => {
    assert.deepEqual(calculateTicketPrices({
        basePriceCents: 1000,
        isNewMovie: true,
        childTickets: [true, false, false],
        loyaltyDiscountCount: 2,
    }), { prices: [575, 575, 575], totalCents: 1725 });
    assert.deepEqual(calculateTicketPrices({
        basePriceCents: 1250, isNewMovie: true, childTickets: [true, true], loyaltyDiscountCount: 1,
    }), { prices: [359, 719], totalCents: 1078 });
});

test('rounds each ticket only once before adding the total', () => {
    assert.deepEqual(calculateTicketPrices({
        basePriceCents: 101,
        isNewMovie: true,
        childTickets: [true, true],
        loyaltyDiscountCount: 0,
    }), { prices: [58, 58], totalCents: 116 });
});

test('rejects invalid details and unsafe totals', () => {
    const valid = { basePriceCents: 1000, isNewMovie: false, childTickets: [false], loyaltyDiscountCount: 0 };
    for (const invalid of [
        { basePriceCents: 0 },
        { basePriceCents: 1.5 },
        { isNewMovie: 1 },
        { loyaltyDiscountCount: null },
        { loyaltyDiscountCount: 2 },
        { childTickets: [] },
        { childTickets: [false, 'child'] },
        { basePriceCents: Number.MAX_SAFE_INTEGER, childTickets: [false, false] },
    ]) {
        assert.throws(() => calculateTicketPrices({ ...valid, ...invalid }), { code: 'INVALID_TICKET_PRICING' });
    }
});

test('validates child ticket choices against selected seats, including wheelchair seats', () => {
    assert.deepEqual(normalizeChildSeats([2, 1, 19], [19, 1]), [1, 19]);
    assert.deepEqual(normalizeChildSeats([2, 1], []), []);
    for (const [seats, children] of [
        [[1, 2], [3]], [[1, 2], [1, 1]], [[1, 1], [1]], [[1], ['1']],
        [[1], null], [[], []], [[0], []],
    ]) {
        assert.throws(() => normalizeChildSeats(seats, children), { code: 'INVALID_TICKET_PRICING' });
    }
});

test('groups mixed ticket prices into line items without changing the order total', () => {
    const prices = [1150, 575, 1150, 575, 288];
    const items = ticketLineItems('Movie', prices, [false, true, false, true, true]);
    assert.deepEqual(items.map((item) => [item.price_data.unit_amount, item.quantity]), [
        [1150, 2], [575, 2], [288, 1],
    ]);
    assert.equal(items.reduce((sum, item) => sum + item.price_data.unit_amount * item.quantity, 0),
        prices.reduce((sum, value) => sum + value, 0));
    assert.ok(items.every((item) => item.price_data.currency === 'eur'));
    for (const invalid of [[], [-1], [1.5], ['100']]) {
        assert.throws(() => ticketLineItems('Movie', invalid, []), { code: 'INVALID_TICKET_PRICING' });
    }
    assert.throws(() => ticketLineItems('', [100], [false]), { code: 'INVALID_TICKET_PRICING' });
    assert.throws(() => ticketLineItems('Movie', [100], []), { code: 'INVALID_TICKET_PRICING' });
});

test('checkout line items preserve prices after both discounts and per-ticket rounding', () => {
    const result = calculateTicketPrices({
        basePriceCents: 1250,
        isNewMovie: true,
        childTickets: [false, true, true],
        loyaltyDiscountCount: 1,
    });
    const items = ticketLineItems('Movie', result.prices, [false, true, true]);
    assert.deepEqual(result.prices, [719, 719, 719]);
    assert.equal(result.totalCents, 2157);
    assert.equal(items.reduce((sum, item) => sum + item.price_data.unit_amount * item.quantity, 0), 2157);
    assert.deepEqual(items.map((item) => [item.price_data.product_data.name, item.quantity]), [
        ['Movie - adult cinema ticket', 1], ['Movie - child cinema ticket', 2],
    ]);
});
