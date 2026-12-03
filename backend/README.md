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
ticket lookup, and basic customer lookup; it does not expose admin functions.
Apply `db/migrations/20261203_employee_tools.sql` to an existing database after
the checkout, booking-receipt, admin-reservation, in-person payment, and
advance-reservation migrations.
The employee pool allows MySQL RSA public-key retrieval for authentication;
use this only when `DB_HOST` points to Rahti's private database service. For a
database reached over an untrusted network, configure verified TLS instead.
