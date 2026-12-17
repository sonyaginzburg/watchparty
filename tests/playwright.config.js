const path = require('path');
const { defineConfig } = require('@playwright/test');

const PROJECT_ROOT = path.resolve(__dirname, '..');

module.exports = defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  reporter: [['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:8081',
  },
  globalSetup: require.resolve('./global-setup.js'),
  webServer: {
    command: '"C:\\xampp\\php\\php.exe" -S 127.0.0.1:8081',
    cwd: PROJECT_ROOT,
    url: 'http://127.0.0.1:8081/login.php',
    reuseExistingServer: false,
    timeout: 20_000,
    env: {
      WATCHPARTY_DB: 'watchparty_test',
    },
  },
});
