// Rebuilds the watchparty_test database from the project's schema.sql and
// sample_data.sql, once before the whole test run. This must NEVER touch
// the real "watchparty" database, so we rewrite only the two statements
// that name the database, then double-check nothing unmodified is left
// before any SQL is sent to MySQL.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { SERVER_CACHES } = require('./helpers/movie_cache');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const MYSQL_EXE = 'C:\\xampp\\mysql\\bin\\mysql.exe';
const TEST_DB = 'watchparty_test';

// Only these two statement shapes are rewritten. Comment text like
// "watchparty123" (a demo password) is left alone on purpose.
function rewriteForTestDb(sql, filename) {
  let out = sql
    .replace(
      /CREATE DATABASE IF NOT EXISTS watchparty\b/g,
      `CREATE DATABASE IF NOT EXISTS ${TEST_DB}`
    )
    .replace(/USE watchparty;/g, `USE ${TEST_DB};`);

  const stillHasRealCreate = /CREATE DATABASE IF NOT EXISTS watchparty(?!_test)\b/i.test(out);
  const stillHasRealUse = /USE watchparty(?!_test)\s*;/i.test(out);

  if (stillHasRealCreate || stillHasRealUse) {
    throw new Error(
      `Refusing to run ${filename}: it still references the real "watchparty" ` +
      'database after substitution. Aborting before sending anything to MySQL.'
    );
  }

  return out;
}

// The demo titles carry real TMDB ids and posters in sample_data.sql. Tests use
// invented ones instead, dated today so the refresh test never finds them stale.
const FAKE_DEMO_TITLES_SQL = `
  UPDATE titles SET tmdb_id = 900101, poster_path = '/demo-one.jpg',   tmdb_synced_at = NOW() WHERE title_id = 1;
  UPDATE titles SET tmdb_id = 900102, poster_path = '/demo-two.jpg',   tmdb_synced_at = NOW() WHERE title_id = 2;
  UPDATE titles SET tmdb_id = 900103, poster_path = '/demo-three.jpg', tmdb_synced_at = NOW() WHERE title_id = 3;
`;

function runSql(sql, label) {
  const result = spawnSync(MYSQL_EXE, ['-u', 'root'], { input: sql, encoding: 'utf8' });
  if (result.error) {
    throw new Error(`${label}: could not run mysql.exe (${result.error.message})`);
  }
  if (result.status !== 0) {
    throw new Error(`${label} failed (exit ${result.status}):\n${result.stderr}`);
  }
  return result.stdout;
}

module.exports = async function globalSetup() {
  // Start without a saved list of popular movies (the test servers' files only).
  for (const file of Object.values(SERVER_CACHES)) { fs.rmSync(file, { force: true }); }

  const schemaRaw = fs.readFileSync(path.join(PROJECT_ROOT, 'schema.sql'), 'utf8');
  const sampleRaw = fs.readFileSync(path.join(PROJECT_ROOT, 'sample_data.sql'), 'utf8');

  // Rewrite AND verify both files before anything is sent to MySQL.
  const schemaSql = rewriteForTestDb(schemaRaw, 'schema.sql');
  const sampleSql = rewriteForTestDb(sampleRaw, 'sample_data.sql');

  runSql(schemaSql, 'schema.sql (rebuilding watchparty_test)');
  runSql(sampleSql, 'sample_data.sql (seeding watchparty_test)');
  runSql(`USE ${TEST_DB};${FAKE_DEMO_TITLES_SQL}`, 'invented TMDB values for the demo titles');
};

// For demo_posters.spec.js, which runs an upgrade script with the same safety check.
Object.assign(module.exports, { rewriteForTestDb, runSql, FAKE_DEMO_TITLES_SQL });
