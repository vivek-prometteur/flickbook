// S11-06: what an admin override leaves behind (spec 12.8.6, 12.8.9).
// - refunds.reason ADMIN_REFUND: an admin cancelled a booking and refunded it.
// - payment_events.source ADMIN: an admin closed a payment that was waiting for a person.
//
// down fails if such a row exists: refunds and payment history are never relabelled to make a
// rollback pass.

const REASONS = `'LATE_PAYMENT', 'DUPLICATE_PAYMENT', 'SHOW_NOT_SCHEDULED', 'BOOKING_FAILED',
  'BOOKING_CANCELLED', 'SHOW_CANCELLED'`;
const SOURCES = `'API', 'VERIFY', 'WEBHOOK', 'RECONCILIATION', 'SYSTEM'`;

async function setLists(queryInterface, { reasons, sources }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run(`
      ALTER TABLE refunds
        DROP CONSTRAINT refunds_reason_chk,
        ADD CONSTRAINT refunds_reason_chk CHECK (reason IN (${reasons}))
    `);
    await run(`
      ALTER TABLE payment_events
        DROP CONSTRAINT payment_events_source_chk,
        ADD CONSTRAINT payment_events_source_chk CHECK (source IN (${sources}))
    `);
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context }) {
  await setLists(context, {
    reasons: `${REASONS}, 'ADMIN_REFUND'`,
    sources: `${SOURCES}, 'ADMIN'`,
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context }) {
  await setLists(context, { reasons: REASONS, sources: SOURCES });
}
