// S2-08: audit_logs (spec §4.4 "audit records for sensitive admin actions", 12.9.7; CLAUDE.md §4.10).
//
// - Append-only: a trigger rejects UPDATE, DELETE and TRUNCATE, so a bug or a compromised app
//   account cannot rewrite history. Only DROP (this migration's down) removes it.
// - No PII in before/after/metadata: store ids and changed fields, never emails or names. Rows
//   can then stay untouched when an account is anonymized (D14).
// - actor_type SYSTEM covers workers and automatic security actions (e.g. refresh-token reuse).
// - actor_user_id and entity ids are kept even though users are never hard-deleted (D14); the FK
//   has no CASCADE, so deleting a user with audit history fails.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

    await run(`
      CREATE TABLE audit_logs (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_type    varchar(10) NOT NULL,
        actor_user_id uuid REFERENCES users (id),
        action        varchar(64) NOT NULL,
        entity_type   varchar(40) NOT NULL,
        entity_id     varchar(64),
        before        jsonb,
        after         jsonb,
        reason        varchar(500),
        metadata      jsonb,
        request_id    varchar(128),
        created_at    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT audit_logs_actor_type_chk CHECK (actor_type IN ('USER', 'SYSTEM')),
        CONSTRAINT audit_logs_actor_pair_chk
          CHECK ((actor_type = 'USER') = (actor_user_id IS NOT NULL)),
        CONSTRAINT audit_logs_action_format_chk CHECK (action ~ '^[a-z][a-z0-9_]*(\\.[a-z0-9_]+)+$')
      )
    `);

    // Admin audit screen (S11-05): history of one record, actions by one admin, newest first.
    await run(`
      CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id, created_at DESC)
    `);
    await run(`
      CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_user_id, created_at DESC)
        WHERE actor_user_id IS NOT NULL
    `);
    await run(`CREATE INDEX audit_logs_created_at_idx ON audit_logs (created_at DESC)`);

    await run(`
      CREATE FUNCTION audit_logs_reject_change() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'audit_logs is append-only (% rejected)', TG_OP
          USING ERRCODE = 'insufficient_privilege';
      END;
      $$
    `);
    await run(`
      CREATE TRIGGER audit_logs_no_update_delete
        BEFORE UPDATE OR DELETE ON audit_logs
        FOR EACH ROW EXECUTE FUNCTION audit_logs_reject_change()
    `);
    await run(`
      CREATE TRIGGER audit_logs_no_truncate
        BEFORE TRUNCATE ON audit_logs
        FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_reject_change()
    `);
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    // DROP TABLE removes the triggers with it.
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS audit_logs', { transaction });
    await queryInterface.sequelize.query('DROP FUNCTION IF EXISTS audit_logs_reject_change()', {
      transaction,
    });
  });
}
