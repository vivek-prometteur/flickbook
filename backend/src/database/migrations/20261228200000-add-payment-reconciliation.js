// S8-06: when to ask Razorpay about a payment again (spec 12.4.7, 12.4.9, 12.4.16, 12.6.3).
//
// - reconcile_attempts: checks made so far; the wait doubles with each one.
// - next_reconcile_at: NULL = never checked (due a fixed time after created_at). Moved ahead when
//   a check is claimed, so it is also the claim: two workers never check the same payment.
// - payments_unresolved_idx: the payments the job looks at; they leave the index once settled.
// - payments_unsettled_idx: captured payments without a booking (each needs a refund instead).

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run(`
      ALTER TABLE payments
        ADD COLUMN reconcile_attempts integer NOT NULL DEFAULT 0,
        ADD COLUMN next_reconcile_at timestamptz,
        ADD CONSTRAINT payments_reconcile_attempts_chk CHECK (reconcile_attempts >= 0)
    `);
    await run(`
      CREATE INDEX payments_unresolved_idx ON payments (created_at)
        WHERE status IN ('CREATED', 'PENDING', 'REQUIRES_RECONCILIATION')
    `);
    await run(`
      CREATE INDEX payments_unsettled_idx ON payments (created_at)
        WHERE status = 'SUCCEEDED' AND booking_id IS NULL
    `);
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run('DROP INDEX IF EXISTS payments_unsettled_idx');
    await run('DROP INDEX IF EXISTS payments_unresolved_idx');
    await run(`
      ALTER TABLE payments
        DROP COLUMN IF EXISTS next_reconcile_at,
        DROP COLUMN IF EXISTS reconcile_attempts
    `);
  });
}
