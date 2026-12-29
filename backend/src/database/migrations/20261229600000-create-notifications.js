// S10-04: notifications, one row per email to one customer, with its delivery state (spec §3.8,
// 12.6.5, 12.7.17). Written by the outbox subscribers, sent by the notification worker.
//
// - dedupe_key UNIQUE: what the email is about (e.g. "booking-confirmed:<booking id>"). Outbox
//   events can arrive twice; the second insert is ignored, so nobody gets the same email twice.
// - data: ids and times only, never PII. Name and address are read from users when it is sent, so
//   an anonymized account (D14) leaves nothing behind here.
// - PENDING → SENT; FAILED once the attempts are used up; SKIPPED when it is no longer true by the
//   time it could be sent (a confirmation of a booking cancelled since). sent_at exactly when SENT.
// - attempts / next_attempt_at: retries live here, not in Redis, so losing Redis loses no email.
// - No link from or to bookings and refunds: delivery never touches them.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run(`
      CREATE TABLE notifications (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id         uuid NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
        type            varchar(40) NOT NULL,
        dedupe_key      varchar(120) NOT NULL,
        data            jsonb NOT NULL,
        status          varchar(20) NOT NULL DEFAULT 'PENDING',
        attempts        integer NOT NULL DEFAULT 0,
        next_attempt_at timestamptz NOT NULL DEFAULT now(),
        last_error      varchar(200),
        sent_at         timestamptz,
        created_at      timestamptz NOT NULL DEFAULT now(),
        updated_at      timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT notifications_dedupe_key_uq UNIQUE (dedupe_key),
        CONSTRAINT notifications_type_chk CHECK (type IN (
          'BOOKING_CONFIRMED', 'SHOW_CANCELLED', 'SHOW_RESCHEDULED',
          'REFUND_INITIATED', 'REFUND_COMPLETED'
        )),
        CONSTRAINT notifications_status_chk
          CHECK (status IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED')),
        CONSTRAINT notifications_sent_chk CHECK ((status = 'SENT') = (sent_at IS NOT NULL)),
        CONSTRAINT notifications_data_chk CHECK (jsonb_typeof(data) = 'object'),
        CONSTRAINT notifications_attempts_chk CHECK (attempts >= 0)
      )
    `);
    await run(`
      CREATE INDEX notifications_pending_idx ON notifications (next_attempt_at, id)
        WHERE status = 'PENDING'
    `);
    await run('CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at)');
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP TABLE IF EXISTS notifications');
}
