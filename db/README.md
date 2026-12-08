# We need to have multiple accounts in the database for separate permissions:
Admins account only for highest required actions: adding, deleting, modifying movies and screenings.
Employees account secure required actions: adding, deleting, modifying reservations
Registered account required actions: reading user data (preferably only own), changing own user data, view own reservations.
Public account required actions: view screenings, cinemas, seats... etc.

Authentication user: password lookup, corfirming users' data, payment confirmation, OTP auth... etc.

# Some ranks above can access same properties and modify ranks' below.
# All ranks should only have access to only their required permissions.

# Ticket checkout deployment

Customers may edit seats and child-ticket classifications on their own active
unpaid reservations until 24 hours before the payment deadline (26 hours before
the screening). Original seats remain reserved while editing; newly selected
seats are not held until confirmation. The server checks availability and saves
the change atomically, and reports conflicts without releasing original seats.

For private screening requests, apply
`migrations/20261211_private_screening_requests.sql` followed by
`migrations/20261212_private_screening_status_names.sql` before deploying the
backend. The second migration preserves existing requests, renaming approved to
confirmed and denied to cancelled. Do not run old and new backend versions
concurrently while applying it. Public access can submit requests but cannot read them; only the admin
database role can read requests and update their status. The movie and cinema
names are saved with the request so later catalog changes do not erase them.
Times are stored in UTC and displayed in Finnish local time. Admins must contact
the business and create a confirmed screening or booking manually; changing a
status sends no email and does not create a booking.

For the new-movie price setting, apply
`migrations/20261207_new_movie_pricing.sql` after the ticket checkout recovery
migration and before deploying this backend. Existing movies default to not
new. The admin-controlled setting adds 15% to the base ticket price, rounded
to the nearest cent per ticket. Coming-soon status remains separate.

Apply `migrations/20261208_child_ticket_classification.sql` after the
new-movie pricing migration and before deploying the child-ticket update.
Existing seats default to adult; customers or staff can update ticket types
on unpaid bookings before payment. Child tickets are for ages 12 or under;
the cinema may check age. Their price is 50% of the current base price after
the new-movie increase, rounded once per ticket. Online checkout, reservation
checkout, and in-person payments use the stored ticket types.

Apply `migrations/20261209_customer_loyalty.sql` after the child-ticket
migration and before deploying loyalty pricing. All existing accounts start at
zero; historical purchases and attempts started before this deployment do not
count. Apply `migrations/20261210_loyalty_per_ticket.sql` after that migration
and before deploying the per-ticket pricing update. Each tenth ticket earns a
50% discount, including when a purchase crosses the threshold; subsequent
tickets count towards the next reward. For each reward, the discount is applied
to one of the highest-priced tickets in the purchase. It stacks with the child
discount after any new-movie increase. Pending attempts created under the old
whole-order rule retain their original price and progress semantics when they
settle. Do not run old and new backend versions concurrently during deployment.
The account page shows how many paid tickets remain, including the discounted
ticket itself; the loyalty API's `ticketsRemaining` uses the same convention.
Pending online checkouts hold the
customer's loyalty state until Stripe confirms payment or expiry; staff must
resolve an uncertain checkout before recording another payment. Each ticket's
final price is rounded to the nearest cent. Online payments must total at least
€0.50; lower totals must be recorded at the cinema.

New databases receive the ticket-booking tables and grants from `init.sql`.
For an existing CSC Rahti database, apply
`migrations/20261118_add_checkout_reservations.sql` once using a database
administrator before deploying the backend update. The migration extends the
existing `role_auth` account used by the backend; keep its password in the
Rahti secret/environment configuration as `APP_AUTH_PASS`. `role_auth` needs
`UPDATE` on `screenings` so checkout can lock a screening row while creating a
seat hold; the checkout flow does not update screening data.
For existing databases, apply `migrations/20261120_add_booking_receipt_total.sql`
once as a database administrator before deploying the receipt update. It stores
the charged total so the receipt reflects the amount paid at checkout.

# Customer accounts

The app authenticates accounts by username. Registration inserts only
`username`, email, and a bcrypt password hash through the backend's `app_auth`
connection; MySQL supplies the default `user` role. For an existing CSC Rahti
database, apply `migrations/20261126_customer_accounts.sql` and then
`migrations/20261127_account_email_tickets.sql` once as a database administrator
before deploying the account and ticket-history update. The latter grants the
registered role access to its account email and paid bookings, and lets the
auth role read the email and save it at registration. It expects the
`users.email` and ticket-booking columns from `init.sql` and the existing
checkout migrations.

Set `APP_REGISTERED_PASS` in the backend deployment to the database password
for `app_registered`. Login and registration continue to use the existing
`APP_AUTH_PASS` connection; the frontend never connects directly to MySQL.
Registered accounts use their saved email for checkout, and paid ticket bookings
are associated with their account and shown on the account page.

# Admin reservations deployment

For existing databases, apply `migrations/20261126_admin_reservations.sql`
once as a database administrator after the checkout migrations and before
deploying the admin reservations feature. This adds customer contact fields
and an unpaid booking status, updates the taken-seat view, and grants the
admin role the booking permissions required by the feature.

The reservation list and customer search use `users.username` as the account
name and require the admin database role to have SELECT access to that column.

Apply `migrations/20261201_in_person_payments.sql` and then
`migrations/20261202_advance_reservations.sql` once on existing databases
before deploying the advance-reservation update. Fresh databases receive the
same schema through `init.sql`. Existing bookings remain legacy purchases.

Admins can create advance reservations for registered customers until two hours
before the screening and record an in-person payment before that deadline.
Unpaid seats become available at the deadline; the reservation and its original
seat numbers remain in the admin history. Moving a screening also moves active
reservation deadlines; reservations already expired are not revived. Signed-in
customers can also create reservations, view their own reservation history,
and cancel an active unpaid reservation. Online payment for existing
reservations is enabled by default; set `RESERVATION_CHECKOUT_ENABLED=false`
to disable new attempts. See the backend README for test-mode deployment and
recovery instructions. Any sessions created by the earlier
implementation must be reconciled with Stripe separately.
Apply `migrations/20261205_reservation_payment_hold.sql` after the employee
screening seats migration before deploying the new backend. It creates the
payment-attempt table and grants the auth role access. Pending
advance-reservation seats remain unavailable regardless of the checkout hold
timer. Screenings with a pending advance-reservation payment cannot be changed or deleted, and their
movies cannot be deleted. Unresolved payments require reconciliation.
Paid events for missing bookings, late reservation payments, or additional
payments against an already-paid reservation are logged as reconciliation
errors and rejected so Stripe can retry; these errors require staff review.
Customers may select up to six seats per checkout or advance reservation.
Each signed-in account can have one active checkout and one active unpaid
advance reservation across all screenings; an unpaid reservation does not
prevent a ticket checkout, but an active checkout prevents starting another
checkout or reservation. An ordinary ticket checkout that expires without
payment no longer blocks a new transaction; a pending advance-reservation
payment remains blocked until its outcome is resolved. New ordinary checkout
holds also remain blocked until Stripe confirms an outcome after applying the
ticket checkout recovery migration below. Guest checkout has the six-seat limit but does not
yet limit the number of simultaneous checkouts. Admin-created bookings are not
subject to these customer limits.
Pending-payment checkout bookings cannot be deleted from the admin interface.
Deleting a paid booking does not issue a refund or notify the customer.

## Seat selection holds and ticket checkout recovery

`migrations/20261205_seat_selection_holds.sql` creates the selection-session
and hold tables and adds unexpired selection holds to `v_taken_seats`. Apply it
after `20261205_reservation_payment_hold.sql`, followed by
`migrations/20261206_ticket_checkout_recovery.sql`, before deploying the new
backend. The second migration is required even if selection holds are disabled.
Both the backend `SEAT_SELECTION_HOLDS_ENABLED` and frontend build-time
`VITE_SEAT_SELECTION_HOLDS_ENABLED` flags are enabled by default. To disable
the feature, set both flags to `false` and rebuild the frontend. The frontend
and backend flags must match: enabling
only one breaks seat selection or checkout. When enabled, checkout and
reservation requests require a selection-session ID and secret and transfer
the held seats within their booking transaction. Refreshing or leaving the
ticket page cancels the selection; navigating to login preserves it and its
original deadline for a return to the same movie. The browser requests
cancellation on page exit; if that request cannot reach the server, the hold
expires after 15 minutes. Expired and consumed session rows currently require periodic
database cleanup. This migration alone does not enable the timer.
New ordinary ticket checkout holds remain active until Stripe confirms payment
or expiry; unresolved sessions need staff reconciliation. See the backend
README for recovery commands and limitations.

# Employee desk

For existing databases, apply `migrations/20261203_employee_tools.sql` after
the checkout, booking-receipt, admin-reservation, in-person-payment, and
advance-reservation migrations. It grants the employee role only the booking
column access needed for the employee desk; it does not grant employee access
to admin data.
Apply `migrations/20261204_employee_screening_seats.sql` after that migration
to enable the employee screening seating map. It stores employee seat blocks
separately, adds them to `v_taken_seats`, and grants the employee role access
only to create or remove those blocks. Apply it before deploying the screening
seat-management update. A seat with a real booking cannot be reopened from the
employee interface.
Configure `APP_EMPLOYEE_PASS` in the backend deployment for the existing
`app_employee` database account. Employee accounts are created by an admin.
The employee desk separates advance reservations from ticket bookings.
Advance reservations require a registered customer and expire two hours
before the screening if unpaid. Under Tickets, employees can also create unpaid
bookings for guests or registered customers, record in-person payments, and
view paid receipts. Paid advance reservations appear in both lists. Employees
can cancel unpaid bookings, change their own password, search registered users,
and mark available screening seats taken or reopen seats blocked by staff.

# Admin locations

Location management uses the existing `role_admin` cinema and auditorium
permissions and the admin reservation permissions. It lists open and closed
locations. A theater's cinema cannot be changed after creation, and seat counts
cannot change while the theater has reservations. Location deletion removes
associated screenings and bookings without issuing refunds or notifications;
it is blocked if a pending-payment booking exists.

# Admin user management

For an existing database, apply `migrations/20261127_admin_users.sql` as a
database administrator before deploying the user-management update. It grants
the admin role user-management permissions; existing admin-reservation booking
permissions are also required. Fresh databases receive the grants in `init.sql`.

Admin-created registered accounts have no usable password until a future email
verification and password-setup flow is implemented. The database stores the
marker `!pending-password-setup`, not a password; login rejects that marker.
Employee and admin passwords are generated and displayed once after creation;
securely pass them to the account holder. Employees can later change their own
password from the employee desk. Deleting a user can cascade-delete reservations, and does not refund paid
bookings or notify customers. Deletion is blocked for pending-payment bookings
and for the admin's own account.

Configure these backend environment variables in Rahti:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `PUBLIC_URL` (the public frontend origin)
- `FRONTEND_ORIGIN` (the same public frontend origin)
- `APP_AUTH_PASS`, `APP_REGISTERED_PASS`, and the existing database connection variables

Register the Stripe webhook at
`https://<frontend-origin>/api/stripe/webhook` for Checkout events
`checkout.session.completed`, `checkout.session.expired`,
`checkout.session.async_payment_succeeded`, and
`checkout.session.async_payment_failed`.

The frontend should leave `VITE_API_URL` unset when using its same-origin
Nginx API proxy. Nginx continues to listen on port 8080; the `/api/` proxy
removes that prefix before forwarding to the backend routes.