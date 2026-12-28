// S8-04: refunds (spec §7.4, §9.3, §11.5; D5, D11, R7; CLAUDE.md §4.7).
//
// One row = the money of one captured payment that must go back to the customer. Written PENDING
// in the same transaction that finds the payment cannot become a booking; the refund worker
// (S9-03) sends it to Razorpay later, so what is owed is never lost if the gateway is down.
// - payment_id UNIQUE: at most one refund per payment (no partial refunds in v1, D11), so
//   duplicate webhooks and jobs cannot refund twice. A failed refund is retried on its own row.
//   RESTRICT: refunds and payments are never deleted.
// - Money in integer paise, INR (D16). The amount is computed by the service.
// - reason: why the money goes back (CHECK). S9 adds the cancellation reasons.
// - status: the five states of the plan (S9-01 adds the transitions); a new row is PENDING.
// - Index (status, created_at): the worker and reconciliation read by status, oldest first.
// Gateway refund id and retry columns come with the worker that writes them (S9-01, S9-03).

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run(`
      CREATE TABLE refunds (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        payment_id   uuid NOT NULL REFERENCES payments (id) ON DELETE RESTRICT,
        amount_paise integer NOT NULL,
        currency     char(3) NOT NULL DEFAULT 'INR',
        reason       varchar(30) NOT NULL,
        status       varchar(30) NOT NULL DEFAULT 'PENDING',
        created_at   timestamptz NOT NULL DEFAULT now(),
        updated_at   timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT refunds_payment_uq UNIQUE (payment_id),
        CONSTRAINT refunds_amount_chk CHECK (amount_paise > 0),
        CONSTRAINT refunds_currency_chk CHECK (currency = 'INR'),
        CONSTRAINT refunds_reason_chk CHECK (
          reason IN ('LATE_PAYMENT', 'DUPLICATE_PAYMENT', 'SHOW_NOT_SCHEDULED', 'BOOKING_FAILED')
        ),
        CONSTRAINT refunds_status_chk CHECK (
          status IN ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'REQUIRES_RECONCILIATION')
        )
      )
    `);
    await run('CREATE INDEX refunds_status_created_idx ON refunds (status, created_at)');
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP TABLE IF EXISTS refunds');
}
