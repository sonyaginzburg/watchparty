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
  popularity: 85.2,
  vote_count: 1200,
};

const SHOW_RESULT = {
  id: 900002,
  media_type: 'tv',
  name: 'The Parchment Office',
  first_air_date: '2019-09-12',
  overview: 'Bureaucrats in a fantasy kingdom process magical paperwork with mixed results.',
  poster_path: '/parchment-office.png',
  genre_ids: [35],
  popularity: 40.5,
  vote_count: 300,
};

// Search relevance fixtures (all invented). Listed in "TMDB's order", which is
// deliberately NOT popularity order, so the tests can tell the two apart.
// Filter: keep if vote_count >= 25 OR popularity >= 20.
function movie(id, title, popularity, voteCount, extra = {}) {
  return { id, media_type: 'movie', title, release_date: '2010-01-01', overview: `${title} (invented).`, poster_path: null, popularity, vote_count: voteCount, ...extra };
}
function tv(id, name, popularity, voteCount) {
  return { id, media_type: 'tv', name, first_air_date: '2010-01-01', overview: `${name} (invented).`, poster_path: null, popularity, vote_count: voteCount };
}
const MANY_RESULTS = [
  movie(910001, 'Cobblestone Orchestra', 60, 900),   // kept
  movie(910002, 'Murmur of the Bog', 2.1, 3),        // obscure
  tv(910003, 'Lantern Keepers', 35, 150),            // kept
  { id: 910004, media_type: 'person', name: 'Invented Person', popularity: 99, vote_count: 0 }, // never shown
  movie(910005, 'Glass Pigeons', 55, 5),             // kept: popular, few votes
  movie(910006, 'Tin Harbor', 4, 25),                // kept: exactly 25 votes, low popularity
  movie(910007, 'Quiet Static', 1.0, 0),             // obscure
  movie(910008, 'Invented Adult Feature', 90, 900, { adult: true }), // never shown
  tv(910009, 'Velvet Ferry', 20, 3),                 // kept: exactly 20 popularity, few votes
  movie(910010, 'Paper Comets', 1.5, 60),            // kept: votes only, lowest popularity of the kept ones
  tv(910011, 'Hollow Mile', 21, 26),                 // kept
  movie(910012, 'Saffron Tunnel', 40, 80),           // kept
  movie(910013, 'Dusty Ledger', 0.5, 2),             // obscure
  movie(910014, 'Brass Meadow', 22, 50),             // kept
  tv(910015, 'Kettle Island', 45, 200),              // kept, but 11th once ZzzzMany moves up -> cut
  movie(910016, 'ZzzzMany', 30, 100),                // kept; exact match for the query "zzzzmany"
];
// Every result is obscure, so the filter would leave nothing -> fallback.
const ALL_OBSCURE_RESULTS = [
  movie(920001, 'Lint Collector', 1.2, 4),
  tv(920002, 'Puddle Patrol', 3.3, 1),
  movie(920003, 'Faint Humming', 0.8, 0),
];

// Details endpoints (/movie/:id and /tv/:id), the shape TMDB returns for one
// title: full genre objects instead of genre_ids. All invented.
const MOVIE_DETAILS = {
  // Action + Adventure -> our "Action"
  900001: { ...MOVIE_RESULT, genres: [{ id: 28, name: 'Action' }, { id: 12, name: 'Adventure' }] },
  // Western + War have no match in our genres -> genre left unset
  900003: {
    id: 900003, title: 'Tumbleweed Accountants', release_date: '2015-02-14',
    overview: 'Two bookkeepers audit a ghost town that refuses to balance its ledgers.',
    poster_path: null, genres: [{ id: 37, name: 'Western' }, { id: 10752, name: 'War' }],
  },
  // Crime -> our "Thriller"
  900004: {
    id: 900004, title: 'The Teaspoon Heist', release_date: '2018-10-10',
    overview: 'A crew of retired waiters plans to steal the world\'s smallest spoon.',
    poster_path: '/teaspoon-heist.jpg', genres: [{ id: 80, name: 'Crime' }],
  },
  // Fantasy (movie) -> our "Sci-Fi"
  900005: {
    id: 900005, title: 'Dragon Tax Season', release_date: '2022-04-15',
    overview: 'A dragon must file fourteen centuries of overdue returns.',
    poster_path: '/dragon-tax.jpg', genres: [{ id: 14, name: 'Fantasy' }],
  },
  // Crime -> suggests Thriller; used only by the "saved genre wins" test.
  900006: {
    id: 900006, title: 'The Velvet Lawnmower Society', release_date: '2019-06-21',
    overview: 'A suburban gardening club hides a long-running scheme under its hedges.',
    poster_path: '/velvet-lawnmower.jpg', genres: [{ id: 80, name: 'Crime' }],
  },
  // Used by the refresh-script test: the "current" TMDB version of a stale row.
  900010: {
    id: 900010, title: 'Lighthouse of Spoons (Restored)', release_date: '2012-07-01',
    overview: 'A keeper collects cutlery washed ashore and finds a map in the patterns.',
    poster_path: '/lighthouse-spoons.jpg', genres: [{ id: 9648, name: 'Mystery' }],
  },
};
const TV_DETAILS = {
  // "Sci-Fi & Fantasy" (a TV-only id) first -> our "Sci-Fi"
  900002: { ...SHOW_RESULT, genres: [{ id: 10765, name: 'Sci-Fi & Fantasy' }, { id: 35, name: 'Comedy' }] },
  // Crime (TV uses the same id 80) -> our "Thriller"
  900013: {
    id: 900013, name: 'Pigeon Precinct', first_air_date: '2017-01-20',
    overview: 'Pigeon detectives patrol the rooftops of a city that ignores them.',
    poster_path: '/pigeon-precinct.jpg', genres: [{ id: 80, name: 'Crime' }],
  },
  900011: {
    id: 900011, name: 'Moss Detectives', first_air_date: '2020-03-03',
    overview: 'Lichen-based investigators solve very slow crimes.',
    poster_path: '/moss-detectives.jpg', genres: [{ id: 9648, name: 'Mystery' }],
  },
};
// Any id not listed above gets TMDB's 404, which is how "this title no longer
// exists" looks. This id answers 500 instead, to simulate TMDB being down.
const ERROR_ID = '900500';

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);

  if (parsed.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }

  const details = parsed.pathname.match(/^\/(movie|tv)\/(\d+)$/);
  if (details) {
    const [, kind, id] = details;
    if (id === ERROR_ID) {
      sendJson(res, 500, { status_message: 'Internal error (invented, for tests)' });
      return;
    }
    const found = (kind === 'movie' ? MOVIE_DETAILS : TV_DETAILS)[id];
    if (!found) {
      sendJson(res, 404, { status_code: 34, status_message: 'The resource you requested could not be found.' });
      return;
    }
    const { media_type, genre_ids, ...body } = found; // details responses have neither
    sendJson(res, 200, body);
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

    if (query.includes('zzzzmany')) {
      sendJson(res, 200, { results: MANY_RESULTS });
      return;
    }

    if (query.includes('zzzzallobscure')) {
      sendJson(res, 200, { results: ALL_OBSCURE_RESULTS });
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
