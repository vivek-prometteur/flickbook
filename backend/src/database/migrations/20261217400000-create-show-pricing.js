// S4-04: show_pricing (spec §3.3 "show-specific pricing", R10).
//
// - One price per seat category per show, in integer paise (CLAUDE.md §4.5), > 0 (no free seats
//   in v1). Primary key (show_id, category).
// - category uses the same fixed list as seats.category (CHECK), so a price can always be
//   matched to seats.
// - S4-05 copies the price into show_seats.price_paise when the show's seats are generated; that
//   copy is the snapshot customers pay, so a later change here never alters held or sold seats.
// - Written in the same transaction as the show (POST /admin/shows). ON DELETE CASCADE: prices
//   are part of the show (shows themselves are never deleted, only cancelled or completed).

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.query(`
    CREATE TABLE show_pricing (
      show_id     uuid NOT NULL REFERENCES shows (id) ON DELETE CASCADE,
      category    varchar(20) NOT NULL,
      price_paise integer NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      updated_at  timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT show_pricing_pkey PRIMARY KEY (show_id, category),
      CONSTRAINT show_pricing_category_chk CHECK (category IN ('STANDARD', 'PREMIUM', 'RECLINER')),
      CONSTRAINT show_pricing_price_chk CHECK (price_paise > 0)
    )
  `);
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query('DROP TABLE IF EXISTS show_pricing');
}
