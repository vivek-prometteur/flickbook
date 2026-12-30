// S11-01: tickets, one per booking (R4; spec §3.6, 12.5.4, 12.5.5, 12.5.11), and the theatre a
// THEATRE_STAFF user works at (D12).
//
// - token_hash: SHA-256 of the token in the QR code. The token itself is never stored.
// - VALID → USED (scanned at the door, by whom and when) or VOID (booking cancelled). Both are
//   final. The scan is one UPDATE … WHERE status = 'VALID', so of two scans, or a scan and a
//   cancellation, exactly one wins.
// - users.theatre_id: only for THEATRE_STAFF. Staff made before this migration have none and
//   cannot scan until an admin assigns one.
//
// Bookings made before this migration get a ticket with a random hash that belongs to no token;
// the real one is written when the customer first opens the ticket (tickets.service.js).

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run(`
      CREATE TABLE tickets (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        booking_id uuid NOT NULL REFERENCES bookings (id) ON DELETE RESTRICT,
        token_hash char(64) NOT NULL,
        status     varchar(20) NOT NULL DEFAULT 'VALID',
        scanned_at timestamptz,
        scanned_by uuid REFERENCES users (id) ON DELETE RESTRICT,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT tickets_booking_uq UNIQUE (booking_id),
        CONSTRAINT tickets_token_hash_uq UNIQUE (token_hash),
        CONSTRAINT tickets_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
        CONSTRAINT tickets_status_chk CHECK (status IN ('VALID', 'USED', 'VOID')),
        CONSTRAINT tickets_scanned_chk CHECK (
          (status = 'USED') = (scanned_at IS NOT NULL)
          AND (scanned_at IS NULL) = (scanned_by IS NULL)
        )
      )
    `);
    await run(`
      INSERT INTO tickets (booking_id, token_hash, status)
      SELECT id, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'),
             CASE status WHEN 'CONFIRMED' THEN 'VALID' ELSE 'VOID' END
      FROM bookings
    `);
    await run(`
      ALTER TABLE users
        ADD COLUMN theatre_id uuid REFERENCES theatres (id) ON DELETE RESTRICT,
        ADD CONSTRAINT users_theatre_role_chk
          CHECK (theatre_id IS NULL OR role = 'THEATRE_STAFF')
    `);
    // For the RESTRICT check when a theatre is deleted.
    await run(`
      CREATE INDEX users_theatre_idx ON users (theatre_id) WHERE theatre_id IS NOT NULL
    `);
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run('ALTER TABLE users DROP COLUMN IF EXISTS theatre_id');
    await run('DROP TABLE IF EXISTS tickets');
  });
}
