// Where each test server saves its list of popular movies (popular_movies.php).
// In the temp folder, so the site's own popular_movies.cache.json is never used.
const os = require('os');
const path = require('path');

const file = (name) => path.join(os.tmpdir(), `watchparty-test-movies-${name}.json`);
module.exports = { file, SERVER_CACHES: { 8081: file('8081'), 8083: file('8083') } };
