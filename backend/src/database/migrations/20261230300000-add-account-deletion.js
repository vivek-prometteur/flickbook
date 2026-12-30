// S11-07: account deletion (D14, R15, spec 12.7.16): the users row stays, because bookings and
// payments refer to it, but nothing in it identifies the person any more.
//
// - users.deleted_at: set once. A deleted row must have the placeholder email and name (CHECK), so
//   an account can never be marked deleted while its personal data is still there. The email
//   becomes free, so the person can register again.
// - refresh_tokens.revoked_reason ACCOUNT_DELETED.
// - webhook_events.payload: Razorpay sends the payer's email, phone and card or UPI details. We
//   use none of them, and from S11-07 they are dropped before a webhook is stored. This removes
//   them from the rows stored earlier. down cannot bring them back.

// Same list as payments.webhooks.js (STORED_ENTITY_FIELDS) at the time of this migration.
const KEPT_FIELDS = [
  'id',
  'entity',
  'amount',
  'currency',
  'status',
  'order_id',
  'payment_id',
  'receipt',
  'method',
  'captured',
  'amount_refunded',
  'refund_status',
  'amount_paid',
  'amount_due',
  'attempts',
  'fee',
  'tax',
  'error_code',
  'error_reason',
  'error_source',
  'error_step',
  'speed_requested',
  'speed_processed',
  'created_at',
];
const kept = KEPT_FIELDS.map((field) => `'${field}'`).join(', ');
const REASONS = `'ROTATED', 'LOGOUT', 'REUSE_DETECTED', 'ADMIN'`;

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run(`
      ALTER TABLE users
        ADD COLUMN deleted_at timestamptz,
        ADD CONSTRAINT users_deleted_chk CHECK (
          deleted_at IS NULL
          OR (email = 'deleted-' || id::text || '@deleted.invalid' AND full_name = 'Deleted user')
        )
    `);
    await run(`
      ALTER TABLE refresh_tokens
        DROP CONSTRAINT refresh_tokens_revoked_reason_chk,
        ADD CONSTRAINT refresh_tokens_revoked_reason_chk
          CHECK (revoked_reason IN (${REASONS}, 'ACCOUNT_DELETED'))
    `);
    await run(`
      UPDATE webhook_events
      SET payload = jsonb_set(payload, '{payload}', (
        SELECT COALESCE(jsonb_object_agg(part.kind, jsonb_build_object('entity', (
          SELECT COALESCE(jsonb_object_agg(field.key, field.value), '{}'::jsonb)
          FROM jsonb_each(CASE WHEN jsonb_typeof(part.value -> 'entity') = 'object'
                               THEN part.value -> 'entity' ELSE '{}'::jsonb END) AS field
          WHERE field.key IN (${kept})
        ))), '{}'::jsonb)
        FROM jsonb_each(CASE WHEN jsonb_typeof(webhook_events.payload -> 'payload') = 'object'
                             THEN webhook_events.payload -> 'payload' ELSE '{}'::jsonb END)
             AS part (kind, value)
      ))
      WHERE jsonb_typeof(payload) = 'object' AND payload ? 'payload'
    `);
  });
}

// down: the ended sessions of a deleted account stay ended, under the older reason ADMIN. The
// account itself keeps its placeholders; only the time it was deleted is lost.
/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run(`
      UPDATE refresh_tokens SET revoked_reason = 'ADMIN' WHERE revoked_reason = 'ACCOUNT_DELETED'
    `);
    await run(`
      ALTER TABLE refresh_tokens
        DROP CONSTRAINT refresh_tokens_revoked_reason_chk,
        ADD CONSTRAINT refresh_tokens_revoked_reason_chk CHECK (revoked_reason IN (${REASONS}))
    `);
    await run('ALTER TABLE users DROP COLUMN IF EXISTS deleted_at');
  });
}
