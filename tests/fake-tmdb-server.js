// A tiny stand-in for TMDB, used only by tests. Returns INVENTED titles only
// - never real movies/shows - so nothing TMDB-sourced ever lands in the repo.
const http = require('http');
const url = require('url');

const PORT = process.env.PORT || 8082;

const MOVIE_RESULT = {
  id: 900001,
  media_type: 'movie',
  title: 'Wonderslug Rises',
  release_date: '2021-05-04',
  overview: 'A reluctant mollusk discovers extraordinary powers and must save its tide pool.',
  poster_path: '/wonderslug-poster.jpg',
  genre_ids: [28, 12],
};

const SHOW_RESULT = {
  id: 900002,
  media_type: 'tv',
  name: 'The Parchment Office',
  first_air_date: '2019-09-12',
  overview: 'Bureaucrats in a fantasy kingdom process magical paperwork with mixed results.',
  poster_path: '/parchment-office.png',
  genre_ids: [35],
};

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);

  if (parsed.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }

  if (parsed.pathname === '/search/multi') {
    const query = String(parsed.query.query || '').toLowerCase();

    if (query.includes('zzzzerror500')) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status_message: 'Internal error (invented, for tests)' }));
      return;
    }

    if (query.includes('zzzzslow')) {
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ results: [MOVIE_RESULT] }));
      }, 6000);
      return;
    }

    if (query.includes('zzzznoresults')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ results: [] }));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ results: [MOVIE_RESULT, SHOW_RESULT] }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status_message: 'Not found (fake TMDB server)' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Fake TMDB server listening on 127.0.0.1:${PORT}`);
});
