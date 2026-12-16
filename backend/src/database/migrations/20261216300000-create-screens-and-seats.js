// S3-03: screens and their seat layouts (spec §3.3, §7.3 items 1 and 6, 12.4.14; R10).
//
// screens
// - Belongs to one theatre (ON DELETE RESTRICT: a theatre with screens cannot be deleted).
// - Name unique per theatre, any case.
// - layout_version is the current layout. S3-04 replaces a layout by writing a new version of
//   seats and bumping this number; old seats stay, because past shows reference them.
//
// seats (one physical seat of one layout version)
// - row_label + seat_number is what customers see ("A-7"); grid_row/grid_col is where it is
//   drawn. Aisles are not stored: they are skipped grid columns, so numbering runs across them.
// - Disabled seats are stored (drawn, never sold). Capacity = seats not disabled; not stored.
// - category is the pricing key for show_pricing in S4 (R10). Fixed list, owner-approved
//   2026-12-16.
// - Unique keys include layout_version, so a new layout can reuse labels (owner-approved
//   2026-12-16; Sprint Plan S3-03 row updated).
// - ON DELETE CASCADE from screens: seats are part of the screen. In S4, show_seats will
//   reference seats and shows will reference screens with RESTRICT, so a screen that was ever
//   scheduled cannot be deleted, cascade included.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

    await run(`
      CREATE TABLE screens (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        theatre_id     uuid NOT NULL REFERENCES theatres (id) ON DELETE RESTRICT,
        name           varchar(100) NOT NULL,
        layout_version integer NOT NULL DEFAULT 1,
        created_at     timestamptz NOT NULL DEFAULT now(),
        updated_at     timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT screens_name_trimmed_chk CHECK (name = btrim(name) AND name <> ''),
        CONSTRAINT screens_layout_version_chk CHECK (layout_version >= 1)
      )
    `);
    await run(`CREATE UNIQUE INDEX screens_theatre_name_uq ON screens (theatre_id, lower(name))`);

    await run(`
      CREATE TABLE seats (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        screen_id      uuid NOT NULL REFERENCES screens (id) ON DELETE CASCADE,
        layout_version integer NOT NULL,
        row_label      varchar(2) NOT NULL,
        seat_number    smallint NOT NULL,
        grid_row       smallint NOT NULL,
        grid_col       smallint NOT NULL,
        category       varchar(20) NOT NULL,
        is_disabled    boolean NOT NULL DEFAULT false,
        created_at     timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT seats_layout_version_chk CHECK (layout_version >= 1),
        CONSTRAINT seats_row_label_chk CHECK (row_label ~ '^[A-Z]{1,2}$'),
        CONSTRAINT seats_positive_chk CHECK (seat_number >= 1 AND grid_row >= 1 AND grid_col >= 1),
        CONSTRAINT seats_category_chk CHECK (category IN ('STANDARD', 'PREMIUM', 'RECLINER')),
        CONSTRAINT seats_label_uq UNIQUE (screen_id, layout_version, row_label, seat_number),
        CONSTRAINT seats_position_uq UNIQUE (screen_id, layout_version, grid_row, grid_col)
      )
    `);
    // The label key (leading screen_id, layout_version) also serves "seats of a layout".
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS seats', { transaction });
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS screens', { transaction });
  });
}
