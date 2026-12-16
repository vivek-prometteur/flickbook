// S3-02: cities and theatres (spec §3.3, §7.1, 12.2.11, delete guard 12.x "Admin deletes
// theatre"; R9).
//
// cities
// - Unique (lower(name), lower(state)): the same city name may exist in two states.
//
// theatres
// - Belongs to one city. ON DELETE RESTRICT: a city with theatres cannot be deleted; the
//   database is the guard, so a theatre added during a delete cannot slip through.
// - Unique (city_id, lower(name)) per city (owner-approved 2026-12-16).
// - timezone is an IANA name (e.g. Asia/Kolkata). PostgreSQL cannot validate it in a CHECK
//   (no subqueries), so the API validates it with Luxon; the CHECK only blocks blanks.
// - Screens (S3-03) will reference theatres with ON DELETE RESTRICT too.

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });

    await run(`
      CREATE TABLE cities (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name       varchar(100) NOT NULL,
        state      varchar(100) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT cities_name_trimmed_chk CHECK (name = btrim(name) AND name <> ''),
        CONSTRAINT cities_state_trimmed_chk CHECK (state = btrim(state) AND state <> '')
      )
    `);
    await run(`CREATE UNIQUE INDEX cities_name_state_uq ON cities (lower(name), lower(state))`);

    await run(`
      CREATE TABLE theatres (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        city_id    uuid NOT NULL REFERENCES cities (id) ON DELETE RESTRICT,
        name       varchar(150) NOT NULL,
        address    varchar(500) NOT NULL,
        timezone   varchar(64) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT theatres_name_trimmed_chk CHECK (name = btrim(name) AND name <> ''),
        CONSTRAINT theatres_address_trimmed_chk CHECK (address = btrim(address) AND address <> ''),
        CONSTRAINT theatres_timezone_not_blank_chk CHECK (btrim(timezone) <> '')
      )
    `);
    // Also serves "theatres in a city" lookups (leading city_id).
    await run(`CREATE UNIQUE INDEX theatres_city_name_uq ON theatres (city_id, lower(name))`);
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS theatres', { transaction });
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS cities', { transaction });
  });
}
