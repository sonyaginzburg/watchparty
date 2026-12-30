// Read-only escape hatch for assertions that can only be verified at the
// database level (e.g. "this catalog row still exists after a delete").
// Hard-locked to watchparty_test and to SELECT, so it can never touch the
// real database or mutate anything, even by mistake.
const { spawn, spawnSync } = require('child_process');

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
function refuseOtherDbs(sql) {
  if (/\bUSE\b|\bDATABASE\b|\bwatchparty(?!_test)\b|\bwatchparty_test\./i.test(sql)) {
    throw new Error('execTestDb refuses statements that name or switch databases.');
  }
}

function execTestDb(sql) {
  refuseOtherDbs(sql);
  const result = spawnSync(MYSQL_EXE, ['-u', 'root', TEST_DB], { input: sql, encoding: 'utf8' });
  if (result.error) {
    throw new Error(`execTestDb: could not run mysql.exe (${result.error.message})`);
  }
  if (result.status !== 0) {
    throw new Error(`execTestDb failed (exit ${result.status}):\n${result.stderr}`);
  }
}

// Runs sql in a transaction and keeps its locks for some seconds before committing, so
// a test can send requests that arrive "at the same moment". Resolves once the locks
// are held, with a function that waits for the commit.
function holdTestDb(sql, seconds = 1.5) {
  refuseOtherDbs(sql);
  const mysql = spawn(MYSQL_EXE, ['-u', 'root', '--unbuffered', '--skip-column-names', TEST_DB]);
  const done = new Promise((resolve, reject) => {
    let errors = '';
    mysql.stderr.on('data', (d) => { errors += d; });
    mysql.on('error', reject);
    mysql.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`holdTestDb failed: ${errors}`))));
  });
  const held = new Promise((resolve) => {
    let out = '';
    mysql.stdout.on('data', (d) => { out += d; if (out.includes('locks-held')) { resolve(() => done); } });
  });
  mysql.stdin.end(`START TRANSACTION;\n${sql};\nSELECT 'locks-held';\nSELECT SLEEP(${Number(seconds)});\nCOMMIT;\n`);
  return Promise.race([held, done.then(() => { throw new Error('holdTestDb ended early'); })]);
}

module.exports = { queryTestDb, execTestDb, holdTestDb };
