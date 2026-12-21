// S4-08: a theatre's timezone cannot change while it has a show that is not CANCELLED and has
// not ended (owner-approved 2026-12-18). Shows store UTC instants; their local times on the
// theatre's clock would silently shift. Past and cancelled shows do not block, so a wrong zone
// can still be fixed before scheduling or after the last show.
//
// - Enforced in the database (trigger), so no code path can skip it and the theatres module
//   needs no dependency on shows.
// - Race with show creation: the trigger locks the theatre's screens FOR UPDATE before it looks
//   for shows. Show creation share-locks its screen (S4-05) and reads the timezone after that,
//   so either the show commits first and the change is refused, or the change commits first
//   and the show is scheduled in the new zone.
// - SQLSTATE FB001 (custom), mapped by the theatres service to 409 THEATRE_HAS_SHOWS.
// - now() is the transaction start; end_time > now() means "has not ended".

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function up({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run(`
      CREATE FUNCTION theatres_timezone_guard() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM 1 FROM screens WHERE theatre_id = NEW.id ORDER BY id FOR UPDATE;
        IF EXISTS (
          SELECT 1
          FROM shows s
          JOIN screens sc ON sc.id = s.screen_id
          WHERE sc.theatre_id = NEW.id
            AND s.status <> 'CANCELLED'
            AND s.end_time > now()
        ) THEN
          RAISE EXCEPTION 'Theatre % has shows that have not ended; its timezone cannot change',
            NEW.id
            USING ERRCODE = 'FB001';
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    await run(`
      CREATE TRIGGER theatres_timezone_guard
        BEFORE UPDATE OF timezone ON theatres
        FOR EACH ROW
        WHEN (OLD.timezone IS DISTINCT FROM NEW.timezone)
        EXECUTE FUNCTION theatres_timezone_guard()
    `);
  });
}

/** @param {{ context: import('sequelize').QueryInterface }} params */
export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const run = (sql) => queryInterface.sequelize.query(sql, { transaction });
    await run('DROP TRIGGER IF EXISTS theatres_timezone_guard ON theatres');
    await run('DROP FUNCTION IF EXISTS theatres_timezone_guard()');
  });
}
