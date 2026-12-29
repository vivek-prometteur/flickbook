// S9-03: sending refunds to Razorpay (spec §10.2, §11.5, 12.4.12, 12.6.7; CLAUDE.md §4.3, §4.9).
//
// refunds:
// - attempts: calls started so far. next_attempt_at: when the next one is due. Claiming a refund
//   moves it ahead, so it is also the claim: two workers never send the same refund.
// - refunds_to_send_idx: the refunds the worker still has to get accepted. Once Razorpay has
//   given an id (gateway_refund_id) there is nothing more to send.
//
// refund_events: history of each refund, like payment_events (spec §11.4), and the source of the
// customer's timeline (S9-06). Append-only: a trigger rejects UPDATE. DELETE is not blocked (no
// code path deletes; integration tests must be able to clean up). details: error codes and
// texts of the gateway only, no PII. Refunds that exist already get their first row here.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    const statuses = `'PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'REQUIRES_RECONCILIATION'`;
    await run(`
      ALTER TABLE refunds
        ADD COLUMN attempts integer NOT NULL DEFAULT 0,
        ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now(),
        ADD CONSTRAINT refunds_attempts_chk CHECK (attempts >= 0)
    `);
    await run(`
      CREATE INDEX refunds_to_send_idx ON refunds (next_attempt_at)
        WHERE status IN ('PENDING', 'PROCESSING', 'FAILED') AND gateway_refund_id IS NULL
    `);
    await run(`
      CREATE TABLE refund_events (
        id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        refund_id         uuid NOT NULL REFERENCES refunds (id) ON DELETE RESTRICT,
        source            varchar(20) NOT NULL,
        event_type        varchar(64) NOT NULL,
        from_status       varchar(30),
        to_status         varchar(30),
        gateway_refund_id varchar(64),
        details           jsonb,
        created_at        timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT refund_events_source_chk
          CHECK (source IN ('SYSTEM', 'WORKER', 'WEBHOOK', 'RECONCILIATION', 'ADMIN')),
        CONSTRAINT refund_events_from_status_chk
          CHECK (from_status IS NULL OR from_status IN (${statuses})),
        CONSTRAINT refund_events_to_status_chk
          CHECK (to_status IS NULL OR to_status IN (${statuses}))
      )
    `);
    await run(
      'CREATE INDEX refund_events_refund_created_idx ON refund_events (refund_id, created_at)',
    );
    await run(`
      INSERT INTO refund_events (refund_id, source, event_type, to_status, created_at)
      SELECT id, 'SYSTEM', 'refund.requested', 'PENDING', created_at FROM refunds
    `);
    await run(`
      CREATE FUNCTION refund_events_reject_update() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'refund_events is append-only (UPDATE rejected)'
          USING ERRCODE = 'insufficient_privilege';
      END;
      $$
    `);
    await run(`
      CREATE TRIGGER refund_events_no_update
        BEFORE UPDATE ON refund_events
        FOR EACH ROW EXECUTE FUNCTION refund_events_reject_update()
    `);
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run('DROP TABLE IF EXISTS refund_events');
    await run('DROP FUNCTION IF EXISTS refund_events_reject_update()');
    await run('DROP INDEX IF EXISTS refunds_to_send_idx');
    await run(`
      ALTER TABLE refunds DROP COLUMN IF EXISTS attempts, DROP COLUMN IF EXISTS next_attempt_at
    `);
  });
}
