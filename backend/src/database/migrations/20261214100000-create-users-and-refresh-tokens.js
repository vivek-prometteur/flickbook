// S2-01: user accounts and refresh-token sessions (spec §3.1, §7.4; D12, D13).
//
// users
// - Email is stored lowercased and trimmed; a CHECK enforces it, so the plain UNIQUE constraint
//   is case-insensitive in effect ("A@x.com" and "a@x.com" cannot both exist).
// - Role is text + CHECK (easier to extend than a Postgres ENUM). THEATRE_STAFF is approved (D12);
//   its theatre scope (theatre_id) is added in Sprint 11 when theatres exist.
//
// refresh_tokens (D13: 7-day rotating tokens, family revoke on reuse)
// - Only a SHA-256 hash of the token is stored, never the token itself.
// - family_id groups every token produced by rotation from one login. Presenting an already
//   revoked token revokes the whole family.
// - Rows are kept after revocation (revoked_at + reason) so reuse can be detected.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

    await run(`
      CREATE TABLE users (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email         varchar(254) NOT NULL,
        password_hash text NOT NULL,
        full_name     varchar(100) NOT NULL,
        role          varchar(20) NOT NULL DEFAULT 'CUSTOMER',
        created_at    timestamptz NOT NULL DEFAULT now(),
        updated_at    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT users_email_key UNIQUE (email),
        CONSTRAINT users_email_normalized_chk CHECK (email = lower(btrim(email))),
        CONSTRAINT users_full_name_not_blank_chk CHECK (btrim(full_name) <> ''),
        CONSTRAINT users_role_chk CHECK (role IN ('CUSTOMER', 'ADMIN', 'THEATRE_STAFF'))
      )
    `);

    await run(`
      CREATE TABLE refresh_tokens (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        family_id      uuid NOT NULL,
        token_hash     char(64) NOT NULL,
        expires_at     timestamptz NOT NULL,
        revoked_at     timestamptz,
        revoked_reason varchar(20),
        replaced_by_id uuid REFERENCES refresh_tokens (id),
        created_at     timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT refresh_tokens_token_hash_key UNIQUE (token_hash),
        CONSTRAINT refresh_tokens_expiry_chk CHECK (expires_at > created_at),
        CONSTRAINT refresh_tokens_revoked_reason_chk
          CHECK (revoked_reason IN ('ROTATED', 'LOGOUT', 'REUSE_DETECTED', 'ADMIN')),
        CONSTRAINT refresh_tokens_revoked_pair_chk
          CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL)),
        CONSTRAINT refresh_tokens_replaced_by_chk
          CHECK (replaced_by_id IS NULL OR revoked_reason = 'ROTATED')
      )
    `);

    // Family revoke on reuse (D13) looks up all tokens in one family.
    await run(`CREATE INDEX refresh_tokens_family_id_idx ON refresh_tokens (family_id)`);
    // "Revoke all live sessions for a user" (password change, role change, account deletion).
    await run(`
      CREATE INDEX refresh_tokens_user_id_active_idx
        ON refresh_tokens (user_id) WHERE revoked_at IS NULL
    `);
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS refresh_tokens', { transaction });
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS users', { transaction });
  });
}
