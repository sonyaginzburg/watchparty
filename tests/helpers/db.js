// Read-only escape hatch for assertions that can only be verified at the
// database level (e.g. "this catalog row still exists after a delete").
// Hard-locked to watchparty_test and to SELECT, so it can never touch the
// real database or mutate anything, even by mistake.
const { spawnSync } = require('child_process');

const MYSQL_EXE = 'C:\\xampp\\mysql\\bin\\mysql.exe';
const TEST_DB = 'watchparty_test';

function queryTestDb(sql) {
  if (!/^\s*SELECT\b/i.test(sql)) {
    throw new Error('queryTestDb only accepts SELECT statements.');
  }

  const result = spawnSync(MYSQL_EXE, ['-u', 'root', '--batch', '--raw', TEST_DB], {
    input: sql,
    encoding: 'utf8',
  });
  if (result.error) {
    throw new Error(`queryTestDb: could not run mysql.exe (${result.error.message})`);
  }
  if (result.status !== 0) {
    throw new Error(`queryTestDb failed (exit ${result.status}):\n${result.stderr}`);
  }

  const lines = result.stdout.replace(/\r/g, '').split('\n').filter((l) => l.length > 0);
  if (lines.length === 0) {
    return [];
  }
  const headers = lines[0].split('\t');
  return lines.slice(1).map((line) => {
    const cells = line.split('\t');
    const row = {};
    headers.forEach((h, i) => {
      row[h] = cells[i];
    });
    return row;
  });
}

// Write access for test SETUP only (e.g. backdating tmdb_synced_at so the
// refresh script has something stale to work on). Same hard lock: the mysql
// client is opened on watchparty_test, and any statement that could switch to
// or touch another database is refused before it is sent.
function execTestDb(sql) {
  if (/\bUSE\b|\bDATABASE\b|\bwatchparty(?!_test)\b|\bwatchparty_test\./i.test(sql)) {
    throw new Error('execTestDb refuses statements that name or switch databases.');
  }
  const result = spawnSync(MYSQL_EXE, ['-u', 'root', TEST_DB], { input: sql, encoding: 'utf8' });
  if (result.error) {
    throw new Error(`execTestDb: could not run mysql.exe (${result.error.message})`);
  }
  if (result.status !== 0) {
    throw new Error(`execTestDb failed (exit ${result.status}):\n${result.stderr}`);
  }
}

module.exports = { queryTestDb, execTestDb };
