// S4-05: show_seats, the per-show seat inventory (spec §7.3 items 2–3, §8; R2, R10).
//
// - One row per sellable seat of the screen's layout at the time the show was created. Disabled
//   seats get no row, so they can never be reserved (owner-approved 2026-12-17); the seat map
//   still draws them from seats.
// - (show_id, seat_id) is unique: a seat appears once per show.
// - price_paise is the snapshot copied from show_pricing for the seat's category (R10); later
//   price changes never alter it. Integer paise, > 0.
// - status AVAILABLE / RESERVED / BOOKED (owner-approved 2026-12-17). Every row starts
//   AVAILABLE. S5-01 adds reservation_id (FK to reservations) and the CHECK pairing it with
//   status; together they are the authoritative seat claim (R2), locked FOR UPDATE in seat_id
//   order.
// - show_id ON DELETE CASCADE (inventory is part of the show; shows are never deleted).
//   seat_id ON DELETE RESTRICT: a seat that was ever put on sale is never removed (seats only
//   go when their screen is deleted, which shows already block).
// - No (show_id, status) index yet (spec §7.4 candidate): per-show reads use the unique key's
//   leading show_id; add one only if Sprint 5 query plans need it.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.query(`
    CREATE TABLE show_seats (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      show_id     uuid NOT NULL REFERENCES shows (id) ON DELETE CASCADE,
      seat_id     uuid NOT NULL REFERENCES seats (id) ON DELETE RESTRICT,
      price_paise integer NOT NULL,
      status      varchar(20) NOT NULL DEFAULT 'AVAILABLE',
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT show_seats_show_seat_uq UNIQUE (show_id, seat_id),
      CONSTRAINT show_seats_price_chk CHECK (price_paise > 0),
      CONSTRAINT show_seats_status_chk CHECK (status IN ('AVAILABLE', 'RESERVED', 'BOOKED'))
    )
  `);
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP TABLE IF EXISTS show_seats');
}
