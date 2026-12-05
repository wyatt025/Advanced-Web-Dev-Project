# Backend organization

- `app.js` starts the server and mounts the routers.
- `routes/admin/adminRouter.js` applies authentication and admin-role checks
  before mounting the admin feature routers. Admin routers must be mounted
  through this parent rather than directly in the application.
- `models/admin/` contains admin-specific database operations; other models
  remain in `models/`.
- `routes/user/userRouter.js` mounts public user routes before authentication
  and registered-user routes after authentication and role checks. Their
  corresponding models are separated under `models/user/`.
- `routes/auth/authRoutes.js` groups the login, registration, logout, and
  authenticated account endpoints under `/auth`.
- Payment and employee routes and models have their own subfolders within
  their respective layers.
- `controllers/auth/` contains the login and registration route handlers.
- `config/database.js` provides database pools, and `middleware/` contains
  shared request authentication and origin checks.
- `helpers/` groups reusable logic by domain. Sharing a helper does not grant
  access to an endpoint or replace authorization checks.
- `helpers/validation/` contains shared username and email validation;
  callers retain their own error responses and authorization checks.
- `helpers/database/transaction.js` manages transaction lifecycle for admin
  locations, reservations, and screenings. Callers explicitly choose the pool;
  the helper does not grant access or replace authorization checks.
- `tests/` contains backend tests. Run them with `npm test` from this folder.

Admins can mark unpaid bookings and standalone seats as paid in person.
The current movie price and seat count determine the recorded total, and the
confirmed total is checked again when saving. Active online checkouts cannot
be marked paid this way. Apply `db/migrations/20261201_in_person_payments.sql`
to existing databases before using this feature. This records a payment but
does not process one or notify customers.

The employee desk is mounted at `/employee` and uses the dedicated
`app_employee` database pool. It supports reservation creation and management,
ticket lookup, basic customer lookup, and employee self-service password
changes; admins can open the same desk for live employee workflows.
Apply `db/migrations/20261203_employee_tools.sql` to an existing database after
the checkout, booking-receipt, admin-reservation, in-person payment, and
advance-reservation migrations.
The employee pool allows MySQL RSA public-key retrieval for authentication;
use this only when `DB_HOST` points to Rahti's private database service. For a
database reached over an untrusted network, configure verified TLS instead.

## Reservation checkout and recovery

Online payment for existing advance reservations is enabled by default. Set
`RESERVATION_CHECKOUT_ENABLED=false` to prevent new reservation checkouts.
Apply `db/migrations/20261205_reservation_payment_hold.sql` after the employee
screening seats migration before deploying this backend. Before deployment,
verify the full flow with a real MySQL
database and Stripe test-mode credentials, including concurrent cancellation,
deadline expiry, delayed webhooks, and server restart. Ensure the Stripe
webhook is configured for checkout completed, expired, asynchronous success,
and asynchronous failure events. Set the flag to `false` in production until these
checks and operational recovery procedures have been validated.

The backend records an attempt and holds seats before calling Stripe. A
customer can cancel the payment attempt from their account; the application
rechecks Stripe before releasing the hold. A completed unpaid or otherwise
uncertain session remains held for review. The feature flag disables starting
new attempts but does not disable processing existing webhooks or cancellation.

After a crash or interruption, run the following from the backend directory
with the normal database configuration and `STRIPE_SECRET_KEY` supplied in the
environment:

```
node scripts/reconcileReservationPayments.js --all
node scripts/reconcileReservationPayments.js --attempt ATTEMPT_ID
node scripts/reconcileReservationPayments.js --attempt ATTEMPT_ID --session STRIPE_SESSION_ID
```

`--all` checks every unresolved attempt and **expires open sessions**, so use
it for recovery, not as a routine status check while customers are paying.
The script exits nonzero if any attempts still require review. If the process
crashed before saving the session ID, find the session in the matching Stripe
account using its reservation attempt metadata and supply the ID explicitly.
The backend verifies the session, amount, currency, and attempt before any
change. If no session can be identified or the result remains uncertain, do
not release the seats or create another session: investigate manually with
Stripe. No retry of an uncertain session creation is attempted, including
after Stripe's idempotency retention period.
