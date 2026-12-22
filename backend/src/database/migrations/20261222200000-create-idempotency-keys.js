// S5-05: idempotency_keys (R3; spec §9.4, 12.3.12, 12.7.12; CLAUDE.md §4.9).
//
// One row per (scope, user, client key): the first request with a key claims the row
// (IN_PROGRESS), runs, and stores its response (COMPLETED); a retry with the same key and the
// same request gets that stored response back instead of running again.
// - scope: the operation, e.g. 'reservations:create'. Keys of different operations never mix.
// - user_id: keys are per user, so one user can never replay another's response. ON DELETE
//   CASCADE: these rows are disposable (users are anonymized, not deleted, D14, anyway).
// - key: the client's Idempotency-Key header (1–255 visible ASCII characters).
// - request_hash: SHA-256 (hex) of the canonical validated body. Same key with a different
//   hash → 422 IDEMPOTENCY_KEY_REUSED.
// - status IN_PROGRESS / COMPLETED (CHECK); response_status + response_body are set exactly
//   when COMPLETED (CHECK).
// - expires_at: after it the key may be reused for a new request; S12-08 purges old rows in
//   batches using idempotency_keys_expires_idx.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run(`
      CREATE TABLE idempotency_keys (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        scope           varchar(50) NOT NULL,
        user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        key             varchar(255) NOT NULL,
        request_hash    char(64) NOT NULL,
        status          varchar(20) NOT NULL DEFAULT 'IN_PROGRESS',
        response_status smallint,
        response_body   jsonb,
        expires_at      timestamptz NOT NULL,
        created_at      timestamptz NOT NULL DEFAULT now(),
        updated_at      timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT idempotency_keys_scope_user_key_uq UNIQUE (scope, user_id, key),
        CONSTRAINT idempotency_keys_status_chk CHECK (status IN ('IN_PROGRESS', 'COMPLETED')),
        CONSTRAINT idempotency_keys_response_chk CHECK (
          (status = 'IN_PROGRESS' AND response_status IS NULL AND response_body IS NULL)
          OR (status = 'COMPLETED' AND response_status BETWEEN 100 AND 599
              AND response_body IS NOT NULL)
        ),
        CONSTRAINT idempotency_keys_expiry_chk CHECK (expires_at > created_at)
      )
    `);
    await run('CREATE INDEX idempotency_keys_expires_idx ON idempotency_keys (expires_at)');
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP TABLE IF EXISTS idempotency_keys');
}
