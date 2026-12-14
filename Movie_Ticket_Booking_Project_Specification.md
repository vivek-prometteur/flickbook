# Movie Ticket Booking Platform

## Project Specification, System Design, Architecture & AI Implementation Guide

**Document type:** Product + Engineering Specification\
**Project status:** Planning / pre-implementation\
**Architecture:** Modular Monolith\
**Primary stack:** React, Node.js, Express, PostgreSQL, Redis\
**Language:** JavaScript (ES6+)\
**Document purpose:** This is the single source of truth for AI-assisted
planning and implementation. Read this document before proposing
architecture, changing requirements, generating code, or implementing
features.

------------------------------------------------------------------------

# 1. Instructions for AI Assistants

Treat this document as the canonical project specification.

## 1.1 Mandatory working rules

1. Read this document fully before starting a task.
2. Do not silently change the technology stack, architecture, naming
    conventions, business rules, or project scope.
3. Do not introduce microservices. The initial architecture is a
    **modular monolith**.
4. Do not introduce Redux by default. Use TanStack Query for server
    state and React state/Context for suitable client state.
5. PostgreSQL is the source of truth for shows, seat availability,
    reservations, bookings, payments, and refunds.
6. Redis is used for caching, temporary coordination, rate limiting,
    and BullMQ infrastructure. Redis must not be the sole authority for
    whether a seat is booked.
7. Never trust frontend state for seat availability, reservation
    ownership, payment success, price, or booking confirmation.
8. Never keep a database transaction open while a user is completing
    payment or interacting with the payment gateway.
9. Every operation that may be retried must be designed for idempotency
    where appropriate.
10. Validate all input on the backend. Frontend validation is for user
    experience, not security.
11. Use database constraints and transactions for data integrity. Do not
    rely only on application-level checks.
12. Use UTC for persisted timestamps. Convert to the theatre's local
    timezone for display and scheduling rules.
13. Preserve historical bookings and payment records. Do not hard-delete
    records that are needed for financial, audit, or customer-history
    purposes.
14. Implement features in the sequence described in this document. Do
    not jump to advanced infrastructure before the core booking model is
    correct.
15. If a requirement is ambiguous or conflicts with this document,
    explain the conflict and ask one focused question before
    implementing. Do not invent a business rule.
16. Prefer simple, maintainable solutions over unnecessary abstractions.
17. Do not claim a feature is implemented unless code and tests actually
    support it.
18. When proposing a change, explain affected modules, database changes,
    API changes, background jobs, events, tests, and migration impact.
19. Use JavaScript, not TypeScript, unless the project owner explicitly
    changes this requirement.
20. Do not add a new dependency without explaining why it is needed and
    what responsibility it owns.

## 1.2 Required response format for implementation tasks

For substantial implementation tasks, respond using this order:

1. **Understanding:** Restate the requested behavior briefly.
2. **Existing architecture impact:** Identify affected modules and
    files.
3. **Design:** Explain the flow and important decisions.
4. **Data changes:** List schema, migration, index, and constraint
    changes.
5. **Implementation:** Make the smallest coherent implementation.
6. **Failure cases:** Explain relevant edge cases and recovery.
7. **Tests:** Add or identify unit, integration, concurrency, and
    end-to-end tests as appropriate.
8. **Verification:** Run available checks and report actual results.
9. **Documentation:** Update this specification or a relevant technical
    document if the behavior or decision has changed.

Do not generate the entire application in one uncontrolled code dump.
Work in small, verifiable phases.

------------------------------------------------------------------------

# 2. Product Overview

## 2.1 Product vision

Build a production-oriented movie ticket booking platform similar in
concept to BookMyShow. Users can discover movies, browse theatres and
showtimes, view seat availability, temporarily reserve seats, pay
online, receive tickets, and manage bookings.

The project is intended to demonstrate practical full-stack engineering
and system design, especially:

- Relational data modelling
- Transactional consistency
- Concurrent seat reservation
- Temporary reservation expiration
- Payment reliability
- Idempotency
- Background processing
- Real-time updates
- Caching
- Fault tolerance
- Testing and observability
- Deployment and operational readiness

## 2.2 Initial scope

The first release is a **movie ticket booking platform**.

Do not build a generic event, concert, flight, hotel, or multi-purpose
booking platform in the initial release. The architecture should be
clean enough to evolve later, but do not prematurely generalize the
domain.

## 2.3 User roles

### Customer

- Register and log in.
- Browse movies.
- Search and filter movies.
- View movie details.
- Browse theatres and showtimes.
- View a show's seat map and availability.
- Select seats.
- Create a temporary reservation.
- Complete payment.
- View confirmed tickets and booking history.
- Cancel a booking if policy allows.
- Track refund status.

### Admin

- Manage movies.
- Manage theatres and screens.
- Manage screen seat layouts subject to historical booking
    constraints.
- Create and manage shows.
- Configure show and ticket pricing.
- Cancel or reschedule shows.
- View bookings and payments.
- Initiate permitted operational actions.
- Review audit logs.

### System / Background Worker

- Expire reservations.
- Transition shows to completed.
- Process notifications.
- Reconcile payment states.
- Process refunds and retries.
- Perform safe maintenance tasks.

------------------------------------------------------------------------

# 3. Functional Requirements

## 3.1 Authentication and users

- User registration and login.
- Secure password hashing.
- Access-token and refresh-token flow.
- Logout and refresh-token revocation.
- Role-based authorization for admin operations.
- User profile and booking history.
- Rate limiting for authentication endpoints.
- Secure cookie handling where cookie-based refresh tokens are used.

## 3.2 Movie catalogue

- Create, update, view, and archive movies.
- Store title, description, language, duration, release date,
    certification, poster, and status.
- Support upcoming, active, and archived catalogue visibility.
- Do not delete movies that are referenced by historical shows or
    bookings.
- Invalidate relevant caches after catalogue updates.

## 3.3 Theatre, screen, and seat management

- A theatre contains one or more screens.
- A screen has a physical seat layout.
- A seat belongs to one screen.
- A show is assigned to one screen.
- Each show has show-specific seat inventory and pricing.
- Prevent conflicting show schedules on the same screen.
- Protect historical bookings if an admin changes a screen layout.

## 3.4 Show management

- Create shows with start and end times.
- Validate that the show is not created in the past.
- Validate screen schedule conflicts.
- Store timestamps in UTC and retain the theatre timezone for local
    display and scheduling.
- Support scheduled, booking-open, cancelled, completed, and other
    explicitly defined lifecycle states.
- Apply a configurable booking cutoff policy.
- Cancel or reschedule shows through controlled workflows.
- Do not delete completed shows that have booking history.

## 3.5 Seat selection and reservations

- Display seat availability for a particular show.
- Allow users to select one or more seats.
- Create a temporary reservation with an expiration timestamp.
- Reserve all requested seats atomically or reserve none.
- Prevent two users from reserving the same show seat.
- Only the reservation owner may act on that reservation.
- Reject expired reservations.
- Reject reservations for cancelled, completed, or non-bookable shows.
- Provide a server-authoritative reservation countdown.
- Release expired reservations safely.
- Revalidate reservation ownership and status before payment
    confirmation.

## 3.6 Payments

- Create payment orders on the backend.
- Integrate Razorpay in test mode initially.
- Never trust a frontend success callback as final payment proof.
- Verify payment signatures and webhook signatures according to
    gateway documentation.
- Store gateway references and payment state transitions.
- Handle duplicate webhooks idempotently.
- Handle pending, failed, successful, and unknown payment states.
- Reconcile payment state with the gateway when callbacks are missing
    or ambiguous.
- Handle late payment success after reservation expiration without
    double-booking.
- Support refund initiation, processing, failure, and reconciliation.

## 3.7 Bookings and tickets

- Create a confirmed booking only after authoritative payment
    verification and seat ownership validation.
- Generate a unique booking reference.
- Generate a ticket QR code or verifiable ticket token.
- Provide booking history and ticket retrieval.
- Enforce cancellation rules.
- Prevent a ticket from being used more than once at entry.
- Preserve booking and payment history.

## 3.8 Notifications

- Send booking confirmation.
- Send show cancellation or rescheduling notifications.
- Send refund status notifications.
- Retry transient delivery failures.
- Track notification delivery status.
- Do not block the booking API while sending external notifications.

## 3.9 Real-time updates

- Broadcast seat reservation, release, and booking state changes to
    users viewing the relevant show.
- Use show-specific Socket.IO rooms.
- Treat socket events as updates, not as the source of truth.
- Refetch or resynchronize authoritative seat state after reconnecting
    or detecting missed events.

------------------------------------------------------------------------

# 4. Non-Functional Requirements

## 4.1 Correctness and consistency

- A show seat must not be confirmed for two bookings.
- A multi-seat reservation must be all-or-nothing.
- Payment processing must be idempotent.
- Booking confirmation must be based on verified payment and valid
    seat ownership.
- Background jobs must tolerate retries and duplicate execution.
- Data integrity must be enforced by database constraints wherever
    possible.

## 4.2 Availability and resilience

- A temporary Redis outage must not permit double booking.
- A worker restart must not permanently lose pending work.
- A missed socket event must be recoverable through a fresh API read.
- A failed notification must not roll back a confirmed booking.
- Payment ambiguity must enter a reconciliation path rather than being
    guessed.

## 4.3 Performance and scalability

- Paginate movie, theatre, show, and booking list endpoints.
- Index common filters and relationships.
- Cache suitable read-heavy catalogue data.
- Avoid unbounded database queries and unbounded socket broadcasts.
- Keep API and worker processes independently deployable while sharing
    the modular-monolith codebase.
- Use load tests to measure concurrency behavior rather than claiming
    unsupported capacity.

## 4.4 Security

- Hash passwords using a suitable password hashing algorithm.
- Use authorization checks on every protected resource.
- Validate and normalize input.
- Use parameterized database queries.
- Protect cookies and refresh-token flows against relevant CSRF and
    XSS threats.
- Rate-limit sensitive endpoints.
- Verify payment webhook signatures.
- Never log passwords, access tokens, refresh tokens, payment secrets,
    or unnecessary personal data.
- Maintain audit records for sensitive admin actions.

## 4.5 Observability

- Structured application logs using Pino.
- Correlation/request IDs.
- Error reporting.
- Queue failure visibility.
- Payment and refund reconciliation visibility.
- Metrics for API latency, error rates, queue backlog, reservation
    expiry, payment outcomes, and booking conflicts.

------------------------------------------------------------------------

# 5. Technology Stack --- Fixed Initial Decisions

Do not replace these technologies without an explicit architecture
decision.

## 5.1 Frontend

  -----------------------------------------------------------------------
  Concern                 Technology              Responsibility
  ----------------------- ----------------------- -----------------------
  UI framework            React 19                Component-based UI

  Build tool              Vite                    Development and
                                                  production build

  Language                JavaScript ES6+         Application code

  Routing                 React Router            Client-side navigation

  Server state            TanStack Query          Fetching, caching,
                                                  invalidation, mutations

  Local UI state          React                   Component interaction
                          useState/useReducer     state

  Shared client state     React Context when      Small cross-tree client
                          justified               concerns

  Forms                   React Hook Form         Form state and
                                                  submission

  Validation              Zod                     Client-side form
                                                  schemas; backend
                                                  validates independently

  Styling                 Tailwind CSS            Utility-first styling

  UI components           shadcn/ui               Accessible reusable UI
                                                  primitives

  HTTP                    Axios                   API communication

  Real-time               Socket.IO Client        Live show/seat updates

Testing                 Vitest + Testing        Unit, component, and
                          Library + Playwright    E2E tests
  -----------------------------------------------------------------------

### Frontend state-management rules

**Use TanStack Query for server-owned data:** - Movies - Theatres -
Screens where needed - Shows - Seat availability snapshots -
Reservations fetched from the backend - Booking history - Payment
status - Refund status - Admin catalogue and operational data

**Use React local state for transient UI state:** - Currently selected
seats before reservation - Open/closed dialogs - Tabs and accordions -
Temporary form interaction - Seat-map selection interaction

**Use URL search parameters for shareable/navigation state:** - Search
query - Selected city or filter - Pagination - Selected movie/show where
appropriate

**Use React Context only when genuinely useful:** - Authenticated
user/session presentation state - Theme or other small global UI
concerns

Do not add Redux Toolkit by default. If a future requirement
demonstrates substantial complex client-owned state, document the
requirement and evaluate Redux Toolkit separately. Do not duplicate
TanStack Query's server cache in Redux.

### Critical frontend booking distinction

- `selectedSeats`: seats currently selected locally by the user.
- `reservation`: a server-created reservation with an ID, owner,
    status, and expiration.
- `bookedSeats`: seats confirmed by the backend.

These are different states. A locally selected seat is not reserved. A
reserved seat is not yet a confirmed booking.

### Frontend folder structure

``` text
frontend/
  src/
    app/
      App.jsx
      router.jsx
      providers.jsx
    features/
      auth/
      movies/
      theatres/
      screens/
      shows/
      seats/
      reservations/
      bookings/
      payments/
      refunds/
      admin/
    components/
      ui/
      common/
      layout/
    hooks/
    lib/
      axios.js
      queryClient.js
      socket.js
    utils/
    styles/
```

Each feature should own its relevant pages, components, hooks, API
service functions, and schemas where appropriate. Avoid giant components
and a single global API file.

## 5.2 Backend

  -----------------------------------------------------------------------
  Concern                 Technology              Responsibility
  ----------------------- ----------------------- -----------------------
  Runtime                 Node.js                 JavaScript server
                                                  runtime

  HTTP framework          Express                 API routing and
                                                  middleware

  Language                JavaScript ES6+         Backend code

  Architecture            Modular Monolith        Domain/module
                                                  separation

  Database                PostgreSQL              Durable relational
                                                  source of truth

  ORM                     Sequelize               Models, migrations,
                                                  ordinary queries

  Advanced SQL            Parameterized raw SQL   Row locking and
                          where justified         specialized queries

  Cache                   Redis                   Cache, rate limits,
                                                  temporary coordination

  Queue                   BullMQ                  Durable background job
                                                  processing

  Real-time               Socket.IO               Live updates

  Validation              Zod                     Request validation

  Authentication          JWT access +            Authentication
                          refresh-token design

  Logging                 Pino                    Structured logs

Testing                 Vitest + Supertest      Unit and API
                                                  integration tests
  -----------------------------------------------------------------------

## 5.3 Infrastructure

  Concern                  Technology
  ------------------------ ---------------------------------------------
  Containerization         Docker
  Local orchestration      Docker Compose
  Frontend hosting         Vercel
  API and worker hosting   A suitable persistent Node.js host
  Database hosting         Managed PostgreSQL or PostgreSQL deployment
  Redis hosting            Managed Redis or compatible service
  Payment gateway          Razorpay test mode initially
  CI/CD                    GitHub Actions
  Load testing             k6 or Artillery
  Browser E2E              Playwright

The API and worker should run as separate processes. They can share
application modules and domain services but must have distinct process
entry points.

------------------------------------------------------------------------

# 6. Architecture Style and Backend Design

## 6.1 Modular Monolith

The initial application is one deployable backend codebase with
well-defined modules. Do not split it into microservices at the
beginning.

Modules should communicate through explicit service interfaces or
application-level events. Avoid importing another module's internal
repository or model implementation directly.

## 6.2 Layered request flow

``` text
HTTP Request
    |
    v
Route
    |
    v
Middleware
  - Authentication
  - Authorization
  - Validation
  - Rate limiting where required
    |
    v
Controller
  - Read validated input
  - Call application service
  - Return HTTP response
    |
    v
Service / Use Case
  - Business rules
  - Transaction boundary
  - Coordination
    |
    v
Repository / Data Access
  - Sequelize
  - Parameterized SQL
    |
    v
PostgreSQL
```

### Layer responsibilities

**Route** - Defines HTTP method and path. - Connects middleware and
controller. - Contains no business logic.

**Middleware** - Authentication. - Authorization. - Input validation. -
Rate limiting. - Request correlation and other cross-cutting concerns.

**Controller** - Handles HTTP input/output. - Calls service methods. -
Maps application results to suitable HTTP responses. - Does not
implement booking or payment business rules.

**Service** - Implements domain/application workflows. - Coordinates
repositories and transactions. - Enforces business rules. - Publishes or
schedules side effects through safe mechanisms.

**Repository** - Encapsulates persistence operations. - Provides focused
data-access methods. - Does not own HTTP concerns. - Does not make
business decisions.

**Model** - Defines Sequelize model mapping and basic model-level
configuration. - Database constraints remain important and must not be
replaced by model validation alone.

## 6.3 Backend module structure

``` text
backend/
  src/
    config/
      env.js
      database.js
      redis.js
      logger.js

    modules/
      auth/
      users/
      movies/
      theatres/
      screens/
      seats/
      shows/
      reservations/
      bookings/
      payments/
      refunds/
      notifications/
      audit/

    middleware/
      authenticate.js
      authorize.js
      validate.js
      errorHandler.js
      requestContext.js

    queues/
      definitions/
      producers/

    workers/
      reservationExpiration.worker.js
      notification.worker.js
      paymentReconciliation.worker.js
      refund.worker.js

    jobs/
      showLifecycle.job.js
      reconciliationScheduler.job.js

    sockets/
      index.js
      rooms/
      handlers/

    database/
      migrations/
      seeders/

    shared/
      errors/
      constants/
      utils/

    app.js
    apiServer.js
    workerServer.js

  tests/
  Dockerfile
  package.json
```

A typical domain module may contain:

``` text
reservations/
  reservation.routes.js
  reservation.controller.js
  reservation.service.js
  reservation.repository.js
  reservation.model.js
  reservation.validation.js
  reservation.constants.js
```

Do not create empty files for every possible layer if a module does not
need them. Keep the structure consistent without adding ceremony.

------------------------------------------------------------------------

# 7. Database Design

## 7.1 Core entities

  -----------------------------------------------------------------------
  Table                               Purpose
  ----------------------------------- -----------------------------------
  users                               Customer and admin accounts

  refresh_tokens or sessions          Refresh-token/session management

  movies                              Movie catalogue

  theatres                            Theatre information and timezone

  screens                             Screens belonging to theatres

  seats                               Physical seat definitions for a
                                      screen

  shows                               Movie schedule on a screen

  show_seats                          Per-show seat inventory and price

  reservations                        Temporary reservation header

  reservation_seats                   Seats included in a reservation

  bookings                            Confirmed booking header

  booking_seats                       Seats included in a confirmed
                                      booking

  payments                            Payment attempts and gateway
                                      references

  refunds                             Refund records and status

  notifications                       Notification delivery records

  audit_logs                          Sensitive administrative and
                                      operational actions

  outbox_events                       Durable events awaiting
                                      publication, when outbox pattern is
                                      implemented

webhook_events                      Processed/received gateway webhook
                                      records where needed
  -----------------------------------------------------------------------

## 7.2 Key relationships

``` text
Theatre
  └── Screen
        ├── Seat
        └── Show
              └── ShowSeat
                    ├── ReservationSeat
                    │     └── Reservation
                    └── BookingSeat
                          └── Booking
                                └── Payment
                                      └── Refund

Movie
  └── Show

User
  ├── Reservation
  ├── Booking
  └── Notification
```

## 7.3 Important schema decisions

1. A physical `Seat` belongs to a `Screen`.
2. A `ShowSeat` represents that physical seat's inventory for one
    particular show.
3. Enforce uniqueness of `(show_id, seat_id)` in `show_seats`.
4. A reservation is a temporary claim, not a confirmed booking.
5. A booking is a durable confirmed commercial record.
6. Preserve historical seat labels and relevant price snapshots in
    booking records so later screen-layout or pricing changes do not
    rewrite history.
7. Store money as integer minor units (for example, paise) or an
    appropriately precise decimal type. Never use floating-point
    arithmetic for monetary calculations.
8. Store timestamps in UTC. Store the theatre timezone as an IANA
    timezone identifier.
9. Use foreign keys for referential integrity.
10. Use explicit status fields and documented state transitions.
11. Use migrations for schema changes. Do not rely on automatic
    production schema synchronization.
12. Add indexes based on actual access patterns and query plans.

## 7.4 Important constraints and indexes

Candidate constraints to design and verify:

- Unique user email.
- Unique physical seat identifier within a screen.
- Unique `(show_id, seat_id)` in show inventory.
- Unique reservation reference.
- Unique booking reference.
- Unique payment gateway reference where the gateway guarantees
    uniqueness.
- Unique idempotency key within its defined operation/account scope.
- Unique webhook event ID within gateway scope.
- Positive ticket price and valid monetary amounts.
- Foreign keys for all required relationships.
- Prevent multiple active claims for one show seat through a carefully
    designed database invariant.

The exact active-reservation invariant must be designed before
implementation. A simple unique constraint on all reservation history
rows is not sufficient if expired reservation history is retained.
Consider a dedicated current seat-claim representation, a partial unique
index, or a transactionally enforced inventory state. Document the
selected design and test it under concurrency.

Candidate indexes: - `shows(screen_id, start_time, end_time)` for
schedule checks, with an appropriate conflict-prevention strategy. -
`shows(movie_id, start_time, status)` for movie show listings. -
`show_seats(show_id, status)` for seat availability. -
`reservations(user_id, created_at)`. -
`reservations(status, expires_at)` for expiration processing. -
`bookings(user_id, created_at)`. - `payments(booking_id, status)`. -
`refunds(status, created_at)`.

Do not add every index blindly. Verify query patterns, cardinality,
write overhead, and execution plans.

------------------------------------------------------------------------

# 8. Seat Reservation and Concurrency Design

This is the most critical domain workflow.

## 8.1 Invariants

The system must maintain these invariants:

1. A show seat cannot be actively reserved by two customers.
2. A show seat cannot be confirmed in two bookings.
3. A multi-seat reservation is atomic: all requested seats succeed or
    none do.
4. Only the owner can use or cancel their reservation, subject to
    policy.
5. An expired reservation cannot be used to confirm a booking.
6. A cancelled or completed show cannot accept a new reservation.
7. The database is authoritative for the final reservation and booking
    state.
8. Redis lock/key expiration alone must never determine final booking
    ownership.

## 8.2 Recommended reservation workflow

1. Authenticate the customer.
2. Validate show ID and seat IDs.
3. Start a short PostgreSQL transaction.
4. Lock the requested `show_seats` rows in a deterministic order using
    row-level locking.
5. Verify that all requested rows exist and belong to the requested
    show.
6. Verify the show is currently bookable according to server time and
    business rules.
7. Verify all seats are available or their previous claims have safely
    expired.
8. Create a reservation with `expires_at` and a defined status.
9. Atomically associate all requested seats with that reservation or
    update the chosen inventory representation.
10. Commit the transaction.
11. Schedule expiration processing and any post-commit event publication
    safely.
12. Return the reservation ID, status, server expiration timestamp, and
    price snapshot.

If any seat is unavailable, roll back the whole transaction.

## 8.3 Transaction rules

- Keep transactions short.
- Lock rows in a consistent order to reduce deadlocks.
- Do not call Razorpay, email providers, or other external services
    inside the database transaction.
- Handle deadlocks and serialization/lock conflicts with bounded
    retries where safe.
- Do not retry a non-idempotent operation without an idempotency
    design.
- Make the transaction's commit point explicit.
- Do not assume a Redis lock replaces PostgreSQL transactional
    protection.

## 8.4 Reservation expiration

The database `expires_at` is authoritative.

Possible mechanisms: - Redis TTL for fast temporary key expiration. -
BullMQ delayed job for reservation-expiration processing. - A periodic
sweeper as recovery if a delayed job is missed.

The expiration operation must: 1. Load the reservation. 2. Verify it is
still active and truly expired using database time or a consistent
server-time rule. 3. Lock relevant records as needed. 4. Verify it has
not already been confirmed, cancelled, or otherwise transitioned. 5.
Release only seats owned by that reservation. 6. Mark the reservation
expired. 7. Commit atomically. 8. Publish a seat-release event after
commit through a reliable event strategy.

Duplicate expiration jobs must be harmless.

------------------------------------------------------------------------

# 9. Payment and Booking Consistency

## 9.1 Payment rules

- The backend creates the payment order.
- The backend stores the expected amount and currency.
- The frontend may display the gateway checkout, but cannot declare
    payment success.
- Verify gateway signatures using official gateway rules.
- Verify webhooks independently.
- Persist gateway event identifiers and make processing idempotent.
- Never trust a client-provided amount as authoritative.
- Reconcile ambiguous payment states with the gateway.
- Do not assume a payment failure response proves that no charge
    occurred.

## 9.2 Booking confirmation workflow

1. Customer has a valid reservation.
2. Backend creates or retrieves an idempotent payment attempt.
3. Customer completes payment through the gateway.
4. Gateway sends a verified webhook or backend verifies payment status
    through the gateway.
5. Backend starts a short database transaction.
6. Backend locks the reservation and relevant seat records.
7. Backend verifies payment amount, currency, gateway reference,
    reservation owner, reservation state, expiry policy, and seat
    ownership.
8. Backend confirms the booking and updates seat inventory atomically.
9. Backend records payment state and booking state.
10. Backend records an outbox event or otherwise guarantees post-commit
    work can be recovered.
11. After commit, workers issue tickets and notifications.

Do not hold a database transaction open during the external payment
process.

## 9.3 Late payment after reservation expiry

This must be an explicitly designed workflow.

If payment succeeds after the reservation expires: - Do not blindly
confirm the old reservation. - Check whether the seats are still
available and whether policy permits recovery. - If the seats have been
acquired by another customer, do not create a conflicting booking. -
Initiate refund or manual reconciliation according to the defined
policy. - Record all transitions and notify the customer.

The initial safe policy should favor refund/reconciliation over taking
seats away from another valid customer.

## 9.4 Idempotency

Use idempotency for: - Reservation creation where retry semantics
require it. - Payment order creation. - Payment webhook processing. -
Booking confirmation. - Refund initiation. - Notification/event
processing where duplicate delivery would be harmful.

Define key scope, persistence, expiry/retention, request fingerprint,
and behavior when the same key is reused with a different payload.

------------------------------------------------------------------------

# 10. Redis, BullMQ, Cron, and Socket.IO Responsibilities

These tools solve different problems. Do not treat them as
interchangeable.

## 10.1 Redis

Use Redis for: - Read-heavy catalogue caching. - Rate-limit counters. -
Temporary coordination where appropriate. - Socket.IO adapter
infrastructure if multi-instance broadcasting is required. - BullMQ's
Redis-backed queue storage. - Optional short-lived reservation
lookup/cache keys.

Rules: - PostgreSQL remains authoritative. - Cache invalidation must be
designed. - Redis loss must not create double bookings. - Do not store
irreplaceable booking/payment records only in Redis.

## 10.2 BullMQ

Use BullMQ for asynchronous and retryable work: - Reservation-expiration
processing. - Notification delivery. - Payment reconciliation tasks. -
Refund processing. - Ticket generation where asynchronous processing is
justified. - Other recoverable background workflows.

Use: - Bounded retries. - Exponential backoff for transient failures. -
Job IDs or application idempotency records to avoid harmful duplicate
effects. - Failed-job visibility and operational alerts. - Appropriate
retention/cleanup policies.

BullMQ is not a replacement for PostgreSQL transactions or a
general-purpose cron database.

## 10.3 Cron / scheduled jobs

Use scheduled jobs for periodic sweeps and lifecycle maintenance: - Mark
eligible ended shows as completed. - Find reservations that have expired
but were not processed. - Find stale pending payments for
reconciliation. - Find refunds requiring status checks. - Find stuck or
unprocessed outbox records if applicable. - Perform retention-safe
cleanup.

A cron job must: - Be safe to execute repeatedly. - Process bounded
batches. - Use database predicates and transactions. - Be safe when more
than one application instance may run it. - Use a scheduler/leader
mechanism or tolerate duplicate execution. - Emit logs and metrics. -
Never delete historical booking/payment data as routine cleanup.

### Show lifecycle rule

An ended show is marked `COMPLETED`; it is not deleted.

A movie is not deleted because one show ended. A movie may have multiple
shows and historical bookings.

The API must determine bookability using timestamps and status, not rely
exclusively on a periodic job. Cron updates lifecycle status;
request-time validation protects correctness if the job is delayed or
unavailable.

## 10.4 Socket.IO

Use Socket.IO for: - `seat:reserved` - `seat:released` - `seat:booked` -
`show:cancelled` - Other explicitly defined real-time updates.

Use rooms such as `show:{showId}`.

Rules: - Authorize room subscriptions. - Do not broadcast sensitive
customer/payment information. - Emit only after the corresponding
database transaction commits. - Prefer a transactional outbox for
reliable publication once the system reaches that complexity. - Treat
events as notifications that data changed, not as the authoritative
state. - On reconnect, refetch the current show-seat snapshot.

------------------------------------------------------------------------

# 11. Lifecycle and State Machines

Do not use arbitrary status strings throughout the code. Define allowed
states and transitions centrally.

## 11.1 Show lifecycle

Suggested initial states: - `SCHEDULED` - `CANCELLED` - `COMPLETED`

If booking-open/closed status is needed, decide whether it is a stored
state or derived from schedule and booking-window rules. Avoid redundant
state that can contradict timestamps.

Rules: - A show ending does not delete the show. - A completed show
cannot accept reservations. - A cancelled show cannot accept
reservations. - A show cannot be completed before its end time under
ordinary operation. - Administrative cancellation must trigger a defined
booking/refund workflow.

## 11.2 Reservation lifecycle

Suggested states: - `ACTIVE` - `EXPIRED` - `CANCELLED` - `CONFIRMED`

Rules: - Only `ACTIVE` reservations before expiry may proceed through
normal confirmation. - Expiration and confirmation must be
transactionally coordinated. - A confirmed reservation must not later be
expired by a delayed job. - Terminal transitions must be idempotent.

## 11.3 Booking lifecycle

Suggested states: - `CONFIRMED` - `CANCELLED` - `COMPLETED` or another
explicitly justified terminal state

Do not overload booking status with payment status. Keep payment and
refund states separate.

## 11.4 Payment lifecycle

Suggested states: - `CREATED` - `PENDING` - `SUCCEEDED` - `FAILED` -
`CANCELLED` - `UNKNOWN` or `REQUIRES_RECONCILIATION` where needed

Define valid transitions and preserve gateway event history.

## 11.5 Refund lifecycle

Suggested states: - `NOT_REQUIRED` - `PENDING` - `PROCESSING` -
`SUCCEEDED` - `FAILED` - `REQUIRES_RECONCILIATION`

Support partial refunds only if the product policy requires them. Do not
assume every gateway refund is immediate.

------------------------------------------------------------------------

# 12. Complete Scenario and Edge-Case Register

The following scenarios are part of the planned scope. Each must be
assigned to an implementation phase and have appropriate acceptance
tests. Some are core-release requirements; others are operational
hardening. Do not omit a scenario silently.

## 12.1 Movie catalogue

1. Movie release date is in the future: show as upcoming.
2. Movie release date has passed: make it eligible for active listings
    according to catalogue policy.
3. Movie has no upcoming shows: hide from current booking discovery,
    but preserve the movie.
4. Movie is archived: prevent new booking discovery while preserving
    history.
5. Movie details change: invalidate relevant cache.
6. Duplicate movie creation: reject using an appropriate unique
    business identifier.
7. Movie poster/image fails: show a fallback image.
8. Movie is referenced by historical shows/bookings: prevent unsafe
    hard deletion.

## 12.2 Theatre and show scheduling

1. Show is created in the past: reject.
 2. Two shows overlap on the same screen: prevent schedule conflict.
 3. Show begins within the booking cutoff: reject or close booking
    according to policy.
 4. Show ends: mark completed; do not delete.
 5. Show is cancelled: prevent new reservations and trigger
    affected-customer workflow.
 6. Show timing changes: validate conflicts and notify affected
    customers.
 7. Screen becomes unavailable: cancel or reschedule affected shows.
 8. Movie has no available screen: reject show creation.
 9. Duplicate show is submitted: prevent duplicate schedule.
10. Show crosses midnight: calculate end timestamp correctly.
11. Theatre timezone differs from server timezone: preserve correct
    local schedule.
12. Daylight-saving transition occurs in a supported timezone: use
    timezone-aware date handling.
13. Admin changes a show while a customer is checking out: revalidate
    show state before reservation/confirmation.

## 12.3 Seat and reservation concurrency

 1. Two users request the same seat concurrently: only one reservation
    succeeds.
 2. One of several requested seats is unavailable: reserve none.
 3. User abandons checkout: reservation expires.
 4. User closes the browser: reservation expires server-side.
 5. User loses network connection: server-side expiry still applies.
 6. Reservation expires during payment: revalidate before confirmation.
 7. Redis becomes unavailable: database consistency remains safe.
 8. Two workers process the same expiration: operation remains
    idempotent.
 9. User requests an expired reservation: reject.
10. User modifies another user's reservation: reject.
11. User reserves after booking cutoff: reject.
12. Client retries reservation request: use idempotency semantics.
13. Expiration worker crashes: sweeper recovers expired reservations.
14. Screen layout changes after booking: preserve the historical
    booked-seat snapshot.
15. Seat is disabled or removed after reservations exist: block unsafe
    change or apply a controlled migration.
16. Deadlock occurs during concurrent multi-seat reservation: use
    deterministic locking and bounded safe retry.
17. Client shows stale availability: backend rejects stale request and
    client refreshes.

## 12.4 Payments

 1. Payment succeeds: confirm booking after authoritative verification.
 2. Payment fails: apply defined release/retry policy.
 3. Payment is pending: do not prematurely confirm.
 4. Same webhook arrives more than once: process once.
 5. Webhook signature is invalid: reject and log safely.
 6. Payment succeeds but frontend times out: verify with gateway.
 7. Payment succeeds but database update fails: reconciliation recovers
    state.
 8. Payment arrives after reservation expiry: refund/reconcile safely.
 9. Payment gateway is unavailable: maintain a pending/unknown state and
    reconcile.
10. User initiates multiple payment attempts: prevent duplicate booking
    and reconcile all attempts.
11. Refund succeeds: update refund state.
12. Refund fails: retry or alert operations.
13. Partial refund is requested: enforce policy and track exact amounts
    if supported.
14. Payment amount/currency does not match expected values: reject
    confirmation and investigate.
15. Gateway sends out-of-order events: enforce valid state transitions
    and query gateway when ambiguous.
16. Payment status remains unknown: schedule reconciliation and do not
    guess.

## 12.5 Booking and ticketing

 1. Booking is confirmed: create unique booking reference.
 2. User cancels booking: enforce cancellation policy.
 3. Admin cancels show: trigger refund workflow.
 4. Ticket QR is scanned twice: reject duplicate entry.
 5. Ticket token is forged or modified: verify server-side.
 6. User retrieves old booking: preserve history.
 7. Confirmation email fails: retry asynchronously.
 8. User loses ticket: allow authorized retrieval/regeneration.
 9. User accesses another user's booking: reject.
10. Booking modification is requested: enforce explicit policy and audit
    it.
11. Booking is cancelled while ticket is being scanned: define atomic
    entry/cancellation behavior.

## 12.6 Background processing and maintenance

 1. Show lifecycle job is delayed: API still rejects non-bookable shows
    by timestamp/status.
 2. Reservation expiration job is delayed: sweeper finds expired
    reservations.
 3. Payment remains pending: reconciliation job checks gateway.
 4. Refund remains pending: reconciliation checks gateway.
 5. Notification delivery fails: retry with backoff.
 6. Job executes twice: idempotent processing.
 7. Job crashes halfway: transaction and retry allow safe recovery.
 8. Worker goes offline: queued work remains recoverable.
 9. Cron executes on multiple instances: avoid unsafe duplicate side
    effects.
10. Redis data is lost: rebuild transient state from PostgreSQL.
11. Cache is stale: TTL/invalidation and authoritative API reads correct
    it.
12. Outbox event is not published: publisher retries.
13. Queue backlog grows: monitor and alert.
14. Old temporary data accumulates: retention-safe cleanup.
15. Cleanup task runs: never delete required financial/audit/booking
    history.

## 12.7 Security and reliability

 1. Brute-force login: rate limit and monitor.
 2. Access token expires: refresh according to session policy.
 3. Refresh token is reused/revoked: apply session-revocation policy.
 4. Unauthorized admin operation: reject.
 5. SQL injection attempt: parameterized queries and validation.
 6. XSS attempt: output handling and CSP.
 7. CSRF attempt: appropriate cookie and CSRF protections.
 8. Excessive reservation requests: rate limit and abuse controls.
 9. PostgreSQL unavailable: fail safely; do not claim reservation
    success.
10. Redis unavailable: degrade non-critical functions safely.
11. Socket disconnects: reconnect and resynchronize.
12. API request times out: retry safely with idempotency.
13. Sensitive data appears in logs: redact.
14. Production exception occurs: structured logs and error alert.
15. Admin changes a critical record: audit log.
16. Database connection pool is exhausted: monitor, bound concurrency,
    and recover.
17. External notification provider is unavailable: queue and retry
    without blocking booking.
18. Deployment occurs during active reservations: preserve
    backward-compatible schema and job behavior.

## 12.8 Admin and operations

1. Admin changes ticket price: apply to future reservations; preserve
    existing price snapshots.
2. Admin changes screen layout: preserve historical seat references
     and bookings.
3. Admin deletes theatre: prevent unsafe deletion when dependencies
     exist.
4. Admin cancels the wrong show: audit and controlled recovery.
5. Admin changes show time: recheck screen conflicts.
6. Admin manually initiates refund or booking correction: require
     authorization and audit.
7. Admin changes user role: record security audit event.
8. Two admins edit the same show: use versioning/optimistic
     concurrency or an equivalent conflict policy.
9. Admin tries to override a confirmed booking: require a controlled
     operation with audit trail.

------------------------------------------------------------------------

# 13. API Design Conventions

Use versioned REST endpoints, for example `/api/v1`.

Initial endpoint groups (exact paths and payloads must be designed
before implementation):

## Authentication

- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/auth/me`

## Movies

- `GET /api/v1/movies`
- `GET /api/v1/movies/:movieId`
- Admin create/update/archive endpoints.

## Theatres and shows

- `GET /api/v1/theatres`
- `GET /api/v1/theatres/:theatreId`
- `GET /api/v1/movies/:movieId/shows`
- `GET /api/v1/shows/:showId`
- `GET /api/v1/shows/:showId/seats`
- Admin show/screen management endpoints.

## Reservations

- `POST /api/v1/reservations`
- `GET /api/v1/reservations/:reservationId`
- `DELETE /api/v1/reservations/:reservationId` or a documented
    cancellation action.

## Payments and bookings

- `POST /api/v1/payments/orders`
- `POST /api/v1/payments/webhooks/razorpay`
- `GET /api/v1/payments/:paymentId`
- `GET /api/v1/bookings`
- `GET /api/v1/bookings/:bookingId`
- Booking cancellation endpoint.
- Refund status endpoint.

API conventions: - Consistent response envelope where useful. - Correct
HTTP status codes. - Stable machine-readable error codes. - Pagination
for collections. - Request validation. - Authorization on resource
ownership. - Idempotency keys for retryable creation/financial
operations. - Do not expose internal stack traces or secrets.

------------------------------------------------------------------------

# 14. Testing Strategy and Acceptance Criteria

## 14.1 Unit tests

Test: - Domain state transitions. - Booking cutoff calculations. - Show
bookability. - Reservation expiration decisions. - Price calculation. -
Cancellation/refund policy. - Idempotency behavior. - Authorization
rules.

## 14.2 Integration tests

Test: - Database transactions. - Row-level locking. - Unique
constraints. - Reservation creation and release. - Payment webhook
processing. - Booking confirmation. - Refund state transitions. - Queue
producers and workers. - Cache invalidation.

Use a real PostgreSQL test instance for concurrency and transaction
tests. Mocking the database cannot prove row-locking behavior.

## 14.3 Concurrency tests

Mandatory scenarios: 1. Send many simultaneous requests for the same
show seat. Exactly one active reservation may win. 2. Request multiple
seats where one is unavailable. No partial reservation may remain. 3.
Run expiration and payment confirmation concurrently. Only a valid
terminal transition may win. 4. Deliver the same payment webhook
repeatedly. Only one financial/booking transition may occur. 5. Run
duplicate expiration jobs. Seats must not be released if the reservation
has already been confirmed. 6. Attempt to confirm a reservation after
another valid reservation owns the seat. Do not double-book.

## 14.4 End-to-end tests

Test complete customer journeys: - Register/login. - Browse movies and
shows. - Select seats. - Reserve seats. - Complete test payment. - View
ticket. - Cancel where permitted. - View refund status.

Also test admin journeys: - Create movie. - Create theatre and screen. -
Configure seats. - Schedule show. - Cancel/reschedule show. - Review
bookings.

## 14.5 Load testing

Use k6 or Artillery for: - Movie/show browsing load. - Seat-map read
traffic. - Contended reservation requests. - API rate limiting. - Socket
connection and event fan-out.

Do not claim a concurrency or throughput target until measured in a
documented environment.

------------------------------------------------------------------------

# 15. Development Roadmap

Build in the following order. Each phase must have working code, tests,
and documented decisions before moving to the next major phase.

## Phase 0 --- Requirements and design (no feature coding)

Deliverables: - SRS. - Functional requirements. - Non-functional
requirements. - User roles and permissions. - Business rules. -
Scenario/edge-case register. - HLD architecture diagram. - ER diagram. -
Database schema draft. - State-transition diagrams. - API contract
draft. - ADRs for major decisions.

## Phase 1 --- Project foundation

- Create frontend and backend projects.
- Configure environment variables.
- Configure Docker Compose for local PostgreSQL and Redis.
- Configure Sequelize and migrations.
- Configure Express error handling and request validation.
- Configure logging.
- Add health/readiness endpoints.
- Add linting and test setup.
- Add CI checks.

## Phase 2 --- Authentication and catalogue

- Registration/login/refresh/logout.
- Role-based access control.
- Movie CRUD/archive.
- Theatre/screen/seat management.
- Show scheduling.
- Schedule conflict prevention.
- Catalogue frontend and admin pages.

## Phase 3 --- Seat inventory and reservation engine

- Show-seat inventory creation.
- Seat map API.
- Atomic multi-seat reservation.
- PostgreSQL concurrency protection.
- Reservation status and expiry.
- Reservation expiration worker/sweeper.
- Reservation UI and countdown.
- Concurrency integration tests.

## Phase 4 --- Booking and payment

- Booking/payment domain model.
- Razorpay test-mode integration.
- Payment order creation.
- Webhook verification.
- Idempotent webhook processing.
- Booking confirmation.
- Late-payment reconciliation.
- Cancellation and refunds.
- Payment/booking integration tests.

## Phase 5 --- Real-time and background workflows

- Socket.IO show rooms.
- Seat update events.
- Reconnect/resynchronization.
- BullMQ workers.
- Notification delivery and retry.
- Payment/refund reconciliation.
- Transactional outbox if required for reliable event publication.

## Phase 6 --- Customer and admin experience

- Complete customer flows.
- Booking history.
- Ticket QR retrieval.
- Admin dashboards.
- Show cancellation/rescheduling.
- Audit logs.
- Responsive and accessible UI.

## Phase 7 --- Production hardening

- Docker production configuration.
- CI/CD.
- Load and concurrency tests.
- Security review.
- Structured monitoring and alerts.
- Database backup/recovery plan.
- Queue monitoring.
- Deployment and operational documentation.

------------------------------------------------------------------------

# 16. Architecture Decision Records (ADRs)

Create an ADR for each significant decision.

Initial decisions:

  -----------------------------------------------------------------------
  ADR                     Decision                Reason
  ----------------------- ----------------------- -----------------------
  ADR-001                 Modular monolith        Simpler operations and
                                                  clear module boundaries

  ADR-002                 PostgreSQL              Relational integrity
                                                  and transactions

  ADR-003                 TanStack Query + React  Separate server state
                          state                   from client UI state

  ADR-004                 No Redux initially      Avoid duplicate server
                                                  cache and unnecessary
                                                  complexity

  ADR-005                 Redis                   Cache, rate limits,
                                                  queue infrastructure,
                                                  temporary coordination

  ADR-006                 BullMQ                  Retryable asynchronous
                                                  work

  ADR-007                 Socket.IO               Real-time seat and show
                                                  updates

  ADR-008                 PostgreSQL row locking  Authoritative
                                                  concurrency control

  ADR-009                 Razorpay test mode      Payment workflow
                                                  integration

ADR-010                 Docker Compose          Reproducible local
                                                  infrastructure
  -----------------------------------------------------------------------

An ADR should contain: - Context/problem. - Considered options. -
Decision. - Consequences and trade-offs. - Date and status.

------------------------------------------------------------------------

# 17. Definition of Done

A feature is not complete merely because its happy path works.

A feature is complete only when applicable criteria are met:

- Requirements and business rules are documented.
- API contract is defined.
- Input validation exists.
- Authentication/authorization is correct.
- Database constraints and migrations are included.
- Transaction boundaries are correct.
- Relevant edge cases are handled.
- Retry/idempotency behavior is defined.
- Logs and error handling are appropriate.
- Unit/integration tests exist.
- Concurrency tests exist for concurrency-sensitive features.
- Frontend loading, empty, error, and success states exist.
- Cache invalidation and real-time behavior are considered.
- Documentation is updated.
- Checks have been run and actual outcomes reported.

------------------------------------------------------------------------

# 18. Explicitly Out of Scope for Initial Release

Do not implement these unless the project owner explicitly approves a
scope change:

- Microservices.
- Kubernetes.
- Multi-region active-active architecture.
- Generic event/concert/flight/hotel booking.
- Complex recommendation/AI systems.
- Multiple payment gateways.
- Production real-money payments before security and compliance
    review.
- Distributed database sharding.
- Premature event-streaming infrastructure such as Kafka.
- Complex loyalty, coupons, memberships, or referral systems before
    core booking is stable.

These may be future extensions, not initial requirements.

------------------------------------------------------------------------

# 19. Project Working Protocol for AI Coding Tools

When asked to implement a phase:

1. Read this specification.
2. Inspect the actual repository and existing code before editing.
3. Identify completed, partial, and missing work.
4. Do not overwrite working code without understanding it.
5. Propose a small implementation plan.
6. Identify schema/API/event/worker changes.
7. Implement one coherent vertical slice at a time.
8. Add migrations, tests, and documentation with the feature.
9. Run tests and report actual results.
10. Update the project progress checklist.
11. If the implementation reveals a design flaw, explain it and propose
    an ADR rather than silently changing architecture.

When asked to review: - Compare actual implementation against this
document. - Identify correctness, security, consistency, performance,
maintainability, and test gaps. - Prioritize critical data-integrity and
payment risks. - Distinguish confirmed defects from recommendations. -
Do not assume a feature exists because it is described here.

When asked to plan: - Reference the phase and relevant requirements. -
Identify dependencies and acceptance criteria. - Do not skip
prerequisite design work.

------------------------------------------------------------------------

# 20. Initial Next Task

**Do not start implementing the application yet.**

The first task is to complete Phase 0.

Produce these deliverables in order:

1. Final SRS with functional and non-functional requirements.
2. Detailed business rules and policy decisions that still need owner
    approval.
3. Scenario register with priority: P0 (critical), P1 (required), P2
    (hardening), P3 (future).
4. HLD with component responsibilities and request/event flows.
5. ER diagram and proposed PostgreSQL schema.
6. Reservation, booking, payment, refund, and show lifecycle state
    diagrams.
7. API contract draft with request/response/error examples.
8. ADR documents for the major technology and architecture decisions.
9. Phase-by-phase implementation backlog with acceptance criteria.

Where a business policy is not yet specified---such as booking cutoff,
reservation duration, cancellation window, refund eligibility, or
late-payment handling---list it as an open decision. Recommend a
default, but do not treat the recommendation as approved until the
project owner confirms it.

**End of specification.**
