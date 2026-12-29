// S9-04: when to ask Razorpay about a refund again, and which webhook reported a change (spec
// 12.4.15, 12.6.4). Same idea as 20261228200000 for payments.
//
// - reconcile_attempts: checks made so far; the wait doubles with each one.
// - next_reconcile_at: NULL = never checked (due a fixed time after the last change). Moved ahead
//   when a check is claimed, so two workers never check the same refund.
// - refunds_unfinished_idx: refunds accepted by Razorpay but not finished, or waiting for a person.
// - refund_events.webhook_event_id: one webhook gives at most one history row per refund (second
//   guard behind webhook_events' dedupe).

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run(`
      ALTER TABLE refunds
        ADD COLUMN reconcile_attempts integer NOT NULL DEFAULT 0,
        ADD COLUMN next_reconcile_at timestamptz,
        ADD CONSTRAINT refunds_reconcile_attempts_chk CHECK (reconcile_attempts >= 0)
    `);
    await run(`
      CREATE INDEX refunds_unfinished_idx ON refunds (updated_at)
        WHERE status = 'REQUIRES_RECONCILIATION'
           OR (status = 'PROCESSING' AND gateway_refund_id IS NOT NULL)
    `);
    await run(`
      ALTER TABLE refund_events
        ADD COLUMN webhook_event_id uuid REFERENCES webhook_events (id) ON DELETE RESTRICT,
        ADD CONSTRAINT refund_events_webhook_source_chk
          CHECK (webhook_event_id IS NULL OR source = 'WEBHOOK')
    `);
    await run(`
      CREATE UNIQUE INDEX refund_events_webhook_uq ON refund_events (refund_id, webhook_event_id)
        WHERE webhook_event_id IS NOT NULL
    `);
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    // Dropping a column drops its constraints and indexes with it.
    await run('ALTER TABLE refund_events DROP COLUMN IF EXISTS webhook_event_id');
    await run('DROP INDEX IF EXISTS refunds_unfinished_idx');
    await run(`
      ALTER TABLE refunds
        DROP COLUMN IF EXISTS next_reconcile_at, DROP COLUMN IF EXISTS reconcile_attempts
    `);
  });
}
