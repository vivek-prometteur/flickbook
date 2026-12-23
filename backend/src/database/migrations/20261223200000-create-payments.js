// S7-01: payments, payment_events, webhook_events (spec §7, §9, §11.4; R1, R8; CLAUDE.md §4.5, §4.7).
//
// payments: one payment attempt (one gateway order) for one reservation.
// - reservation_id NOT NULL (R1), RESTRICT: payments are never deleted. booking_id (nullable
//   until confirmation, R1) is added by the Sprint 8 bookings migration together with its FK.
// - Money in integer paise: amount_paise = subtotal_paise + fee_paise (D9 flat fee) + tax_paise
//   (0 while GST is deferred); copied into the booking in Sprint 8 (R12). currency INR (D16).
// - status: the six states of spec §11.4 (CHECK); transitions in the S7-02 state machine.
// - gateway_order_id is NULL while CREATED: the row is written before the gateway call, which
//   never runs inside a transaction (CLAUDE.md §4.3). PENDING and SUCCEEDED need it; SUCCEEDED
//   also needs gateway_payment_id (the captured payment). FAILED, CANCELLED and
//   REQUIRES_RECONCILIATION may lack it (e.g. order creation itself failed or timed out).
// - Gateway ids UNIQUE per gateway (spec §7.4). One order may see several gateway payments
//   (a failed card, then a successful UPI); each is a payment_events row, this column keeps the
//   one that succeeded.
// - At most one open (CREATED/PENDING) payment per reservation, so parallel "pay" requests
//   cannot create two gateway orders (S7-03 is idempotent per reservation).
// - Index (reservation_id, status) per R1.
//
// payment_events: history of each payment (spec §9.1 "preserve gateway event history").
// - Append-only by intent: a trigger rejects UPDATE. DELETE is not blocked (no code path deletes;
//   integration tests must be able to clean up their rows).
// - Gateway-reported amount/currency kept as received (any ISO code, amount ≥ 0) so a mismatch
//   can be recorded (S7-07). details: non-PII extras only (error code/reason, method); never
//   email, phone, card or VPA.
// - webhook_event_id: the webhook that caused it; one webhook → at most one event per payment
//   (second guard against double processing behind webhook_events' dedupe).
//
// webhook_events: every gateway webhook with a valid signature (bad signatures are refused with
// 400 and never stored, S7-06).
// - event_id = x-razorpay-event-id (unique per event; automatic retries keep it, checked in the
//   Razorpay docs 2026-12-23), or 'sha256:<raw body hash>' when the header is missing (R8);
//   event_id_source says which. UNIQUE (gateway, event_id) is the dedupe.
// - payload: the parsed body, so the worker processes it from PostgreSQL (the queue carries the
//   row id only). It contains customer email/phone: D14 anonymization must clear it (S11).
// - status RECEIVED / PROCESSED / IGNORED / FAILED; processed_at set exactly when PROCESSED or
//   IGNORED. Partial index on the unfinished ones for re-driving them.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    const statuses = `'CREATED', 'PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'REQUIRES_RECONCILIATION'`;

    await run(`
      CREATE TABLE payments (
        id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        reservation_id     uuid NOT NULL REFERENCES reservations (id) ON DELETE RESTRICT,
        gateway            varchar(20) NOT NULL DEFAULT 'RAZORPAY',
        gateway_order_id   varchar(64),
        gateway_payment_id varchar(64),
        status             varchar(30) NOT NULL DEFAULT 'CREATED',
        subtotal_paise     integer NOT NULL,
        fee_paise          integer NOT NULL,
        tax_paise          integer NOT NULL DEFAULT 0,
        amount_paise       integer NOT NULL,
        currency           char(3) NOT NULL DEFAULT 'INR',
        created_at         timestamptz NOT NULL DEFAULT now(),
        updated_at         timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT payments_gateway_chk CHECK (gateway IN ('RAZORPAY')),
        CONSTRAINT payments_status_chk CHECK (status IN (${statuses})),
        CONSTRAINT payments_money_chk CHECK (
          subtotal_paise > 0 AND fee_paise >= 0 AND tax_paise >= 0
          AND amount_paise = subtotal_paise + fee_paise + tax_paise
        ),
        CONSTRAINT payments_currency_chk CHECK (currency = 'INR'),
        CONSTRAINT payments_order_id_chk
          CHECK (status NOT IN ('PENDING', 'SUCCEEDED') OR gateway_order_id IS NOT NULL),
        CONSTRAINT payments_payment_id_chk
          CHECK (status <> 'SUCCEEDED' OR gateway_payment_id IS NOT NULL),
        CONSTRAINT payments_gateway_order_uq UNIQUE (gateway, gateway_order_id),
        CONSTRAINT payments_gateway_payment_uq UNIQUE (gateway, gateway_payment_id)
      )
    `);
    await run('CREATE INDEX payments_reservation_status_idx ON payments (reservation_id, status)');
    await run(`
      CREATE UNIQUE INDEX payments_one_open_per_reservation_uq ON payments (reservation_id)
        WHERE status IN ('CREATED', 'PENDING')
    `);

    await run(`
      CREATE TABLE webhook_events (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        gateway         varchar(20) NOT NULL DEFAULT 'RAZORPAY',
        event_id        varchar(128) NOT NULL,
        event_id_source varchar(10) NOT NULL,
        event_type      varchar(64) NOT NULL,
        payload         jsonb NOT NULL,
        status          varchar(20) NOT NULL DEFAULT 'RECEIVED',
        attempts        integer NOT NULL DEFAULT 0,
        last_error      varchar(500),
        processed_at    timestamptz,
        created_at      timestamptz NOT NULL DEFAULT now(),
        updated_at      timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT webhook_events_gateway_chk CHECK (gateway IN ('RAZORPAY')),
        CONSTRAINT webhook_events_event_uq UNIQUE (gateway, event_id),
        CONSTRAINT webhook_events_source_chk CHECK (
          (event_id_source = 'HEADER' AND event_id !~ '^sha256:')
          OR (event_id_source = 'BODY_HASH' AND event_id ~ '^sha256:[0-9a-f]{64}$')
        ),
        CONSTRAINT webhook_events_status_chk
          CHECK (status IN ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED')),
        CONSTRAINT webhook_events_processed_chk
          CHECK ((status IN ('PROCESSED', 'IGNORED')) = (processed_at IS NOT NULL)),
        CONSTRAINT webhook_events_attempts_chk CHECK (attempts >= 0)
      )
    `);
    await run(`
      CREATE INDEX webhook_events_unfinished_idx ON webhook_events (created_at)
        WHERE status IN ('RECEIVED', 'FAILED')
    `);

    await run(`
      CREATE TABLE payment_events (
        id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        payment_id         uuid NOT NULL REFERENCES payments (id) ON DELETE RESTRICT,
        webhook_event_id   uuid REFERENCES webhook_events (id) ON DELETE RESTRICT,
        source             varchar(20) NOT NULL,
        event_type         varchar(64) NOT NULL,
        from_status        varchar(30),
        to_status          varchar(30),
        gateway_payment_id varchar(64),
        amount_paise       integer,
        currency           char(3),
        details            jsonb,
        created_at         timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT payment_events_source_chk
          CHECK (source IN ('API', 'VERIFY', 'WEBHOOK', 'RECONCILIATION', 'SYSTEM')),
        CONSTRAINT payment_events_from_status_chk
          CHECK (from_status IS NULL OR from_status IN (${statuses})),
        CONSTRAINT payment_events_to_status_chk
          CHECK (to_status IS NULL OR to_status IN (${statuses})),
        CONSTRAINT payment_events_webhook_source_chk
          CHECK (webhook_event_id IS NULL OR source = 'WEBHOOK'),
        CONSTRAINT payment_events_amount_chk CHECK (amount_paise IS NULL OR amount_paise >= 0),
        CONSTRAINT payment_events_currency_chk
          CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$')
      )
    `);
    await run(
      'CREATE INDEX payment_events_payment_created_idx ON payment_events (payment_id, created_at)',
    );
    await run(`
      CREATE UNIQUE INDEX payment_events_webhook_uq ON payment_events (payment_id, webhook_event_id)
        WHERE webhook_event_id IS NOT NULL
    `);
    await run(`
      CREATE FUNCTION payment_events_reject_update() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'payment_events is append-only (UPDATE rejected)'
          USING ERRCODE = 'insufficient_privilege';
      END;
      $$
    `);
    await run(`
      CREATE TRIGGER payment_events_no_update
        BEFORE UPDATE ON payment_events
        FOR EACH ROW EXECUTE FUNCTION payment_events_reject_update()
    `);
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    // DROP TABLE removes the trigger and indexes with it.
    await run('DROP TABLE IF EXISTS payment_events');
    await run('DROP FUNCTION IF EXISTS payment_events_reject_update()');
    await run('DROP TABLE IF EXISTS webhook_events');
    await run('DROP TABLE IF EXISTS payments');
  });
}
