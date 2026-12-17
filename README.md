## Testing

Automated browser tests live in `tests/` (Playwright) and are kept separate from the PHP app:
they never touch the real `watchparty` database, only a `watchparty_test` database that gets
rebuilt from `schema.sql` and `sample_data.sql` before each run.

First-time setup:

```
cd tests
npm install
npx playwright install chromium
```

Run the tests:

```
cd tests
npm test            # run all tests headless
npm run test:headed # same, but show the browser
npm run test:report # open the HTML report from the last run
```

The tests start their own PHP server on `http://127.0.0.1:8081` (pointed at `watchparty_test`)
and shut it down afterward. Your normal `http://localhost/watchparty` (via Apache/XAMPP) and the
real `watchparty` database are never touched.
