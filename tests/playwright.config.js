const path = require('path');
const { defineConfig } = require('@playwright/test');
const { SERVER_CACHES } = require('./helpers/movie_cache');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const TESTS_ROOT = __dirname;

module.exports = defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  reporter: [['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:8081',
    // Posters are hotlinked from TMDB. The test browser can never reach that server.
    launchOptions: { args: ['--host-resolver-rules=MAP image.tmdb.org ~NOTFOUND'] },
  },
  globalSetup: require.resolve('./global-setup.js'),
  webServer: [
    {
      // Main app server, pointed at the fake TMDB server below with a dummy token.
      command: '"C:\\xampp\\php\\php.exe" -S 127.0.0.1:8081',
      cwd: PROJECT_ROOT,
      url: 'http://127.0.0.1:8081/login.php',
      reuseExistingServer: false,
      timeout: 20_000,
      env: {
        WATCHPARTY_DB: 'watchparty_test',
        WATCHPARTY_TMDB_BASE: 'http://127.0.0.1:8082',
        WATCHPARTY_TMDB_TOKEN: 'dummy-test-token-123',
        WATCHPARTY_MOVIE_CACHE: SERVER_CACHES[8081],
        WATCHPARTY_MAIL_OFF: '1', // contact.php saves messages but never sends real email
      },
    },
    {
      // Fake TMDB server: invented titles only, never real TMDB data.
      command: 'node fake-tmdb-server.js',
      cwd: TESTS_ROOT,
      url: 'http://127.0.0.1:8082/healthz',
      reuseExistingServer: false,
      timeout: 20_000,
      env: {
        PORT: '8082',
      },
    },
    {
      // A second app server with no TMDB token configured at all, used only
      // by the tests for a missing token (search, and the logged-out home page's backup titles). Separate port/process
      // because the token is fixed for the lifetime of a webServer entry.
      command: '"C:\\xampp\\php\\php.exe" -S 127.0.0.1:8083',
      cwd: PROJECT_ROOT,
      url: 'http://127.0.0.1:8083/login.php',
      reuseExistingServer: false,
      timeout: 20_000,
      env: {
        WATCHPARTY_DB: 'watchparty_test',
        WATCHPARTY_TMDB_TOKEN: '',
        WATCHPARTY_MOVIE_CACHE: SERVER_CACHES[8083],
        // Defense in depth: even if the empty-token handling ever regresses,
        // this still can't reach the real TMDB - it would hit our fake server.
        WATCHPARTY_TMDB_BASE: 'http://127.0.0.1:8082',
        WATCHPARTY_MAIL_OFF: '1',
      },
    },
  ],
});
