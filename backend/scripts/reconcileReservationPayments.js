const Stripe = require('stripe');
const pools = require('../config/database');
const model = require('../models/payments/reservationPaymentModel');
const { createReservationPaymentService } = require('../services/reservationPaymentService');

async function main(args) {
    if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not configured.');
    if (!(args.length === 1 && args[0] === '--all') &&
        !(args.length === 2 && args[0] === '--attempt') &&
        !(args.length === 4 && args[0] === '--attempt' && args[2] === '--session')) {
        throw new Error('Use --all or --attempt ATTEMPT_ID [--session STRIPE_SESSION_ID].');
    }
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const service = createReservationPaymentService({ model, stripe });
    const attempts = args[0] === '--all'
        ? await model.listUnresolved()
        : [{ id: args[1], sessionId: args[3] || null }];
    let failed = false;
    for (const attempt of attempts) {
        try {
            const result = await service.reconcile(attempt.id, attempt.sessionId, true);
            console.log(`Attempt ${attempt.id}: ${result.outcome}`);
            if (!['paid', 'expired'].includes(result.outcome)) failed = true;
        } catch (error) {
            failed = true;
            console.error(`Attempt ${attempt.id} requires review: ${error.code || error.message}`);
        }
    }
    if (failed) process.exitCode = 1;
}

main(process.argv.slice(2))
    .catch((error) => {
        console.error('Reservation payment recovery failed:', error.code || error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await Promise.all(Object.values(pools).map((pool) => pool.end()));
    });
