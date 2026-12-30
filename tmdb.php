<?php
// Thin, server-side-only wrapper around TMDB's API. The token is only ever
// sent in an Authorization header - it is never put in a URL, echoed, or
// logged. Any failure (missing token, network error, bad status, bad JSON)
// returns a plain ['ok' => false] instead of a raw error.

// Search relevance. TMDB search returns lots of obscure titles (a handful of
// votes, almost nobody looking at them) that crowd out the one you want. By
// default a result is kept only if it is reasonably well known:
//   TMDB_MIN_VOTES       - at least this many TMDB user votes, OR
//   TMDB_MIN_POPULARITY  - at least this TMDB "popularity" score (TMDB's own
//                          measure of recent interest; new releases score high
//                          before they have many votes, so they still show).
//   TMDB_MAX_RESULTS     - show at most this many results by default.
// "Show all results" (search.php?all=1) skips the filter and the cap.
const TMDB_MIN_VOTES      = 25;
const TMDB_MIN_POPULARITY = 20;
const TMDB_MAX_RESULTS    = 10;

function tmdbCredentials() {
    $token = getenv('WATCHPARTY_TMDB_TOKEN');
    $base  = getenv('WATCHPARTY_TMDB_BASE') ?: 'https://api.themoviedb.org/3';

    // Only an UNSET env var falls back to config.php. An env var explicitly
    // set to '' (as the test harness does to simulate "no token configured")
    // must be respected as-is - it must never silently pick up a real token
    // from config.php, or a test could end up calling the real TMDB API.
    if ($token === false) {
        $token = '';
        if (file_exists(__DIR__ . '/config.php')) {
            $config = require __DIR__ . '/config.php';
            if (is_array($config) && !empty($config['tmdb_token'])) {
                $token = $config['tmdb_token'];
            }
        }
    }

    return ['token' => $token, 'base' => $base];
}

// Strict on purpose: letters, digits, underscore, hyphen, then a .jpg/.jpeg/.png
// extension. Anything else is treated as "no poster" rather than risking a
// malformed or unexpected URL being built from it.
function tmdbIsPosterPathValid($posterPath) {
    return is_string($posterPath)
        && preg_match('/^\/[A-Za-z0-9_-]{1,100}\.(jpg|jpeg|png)$/', $posterPath) === 1;
}

// $httpStatus (optional, filled in by reference) lets a caller tell "TMDB
// says this does not exist" (404) apart from "TMDB is down" (anything else).
// $timeout: the most seconds to wait for the whole answer.
function tmdbRequest($path, array $query, &$httpStatus = null, $timeout = 5) {
    $httpStatus = null;
    $creds = tmdbCredentials();
    if ($creds['token'] === '') {
        return false; // no token configured - treat TMDB as unavailable, no network call made
    }

    $url = rtrim($creds['base'], '/') . $path . '?' . http_build_query($query);

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => min(3, $timeout),
        CURLOPT_TIMEOUT        => $timeout,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_HTTPHEADER     => [
            'Authorization: Bearer ' . $creds['token'],
            'Accept: application/json',
        ],
    ]);
    $body   = curl_exec($ch);
    $errno  = curl_errno($ch);
    $error  = curl_error($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    $httpStatus = ($errno === 0) ? (int) $status : null;

    if ($errno !== 0) {
        error_log('tmdb.php: cURL error ' . $errno . ' - ' . $error);
        return false;
    }
    if ($status !== 200) {
        error_log('tmdb.php: TMDB returned HTTP ' . $status);
        return false;
    }

    $data = json_decode($body, true);
    if (!is_array($data)) {
        error_log('tmdb.php: could not parse TMDB response as JSON');
        return false;
    }

    return $data;
}

// Normalizes TMDB's combined movie/TV search into our own shape. Returns
//   ['ok' => true, 'results' => [...], 'hidden' => bool, 'fell_back' => bool]
//   ['ok' => false, 'results' => [], 'hidden' => false, 'fell_back' => false]
// hidden:    some results were left out (search.php then offers "Show all results")
// fell_back: nothing passed the relevance filter, so the unfiltered list is shown
// $showAll = true skips the filter and returns everything TMDB sent (up to 20).
function tmdbSearch($query, $showAll = false) {
    $failed = ['ok' => false, 'results' => [], 'hidden' => false, 'fell_back' => false];

    $data = tmdbRequest('/search/multi', [
        'query'         => $query,
        'include_adult' => 'false',
        'language'      => 'en-US',
    ]);

    if ($data === false || !isset($data['results']) || !is_array($data['results'])) {
        return $failed;
    }

    $results = [];
    foreach ($data['results'] as $item) {
        if (!is_array($item) || empty($item['id'])) {
            continue;
        }
        if (($item['adult'] ?? false) === true) {
            continue; // never show adult titles, even if TMDB sends one
        }

        $mediaTypeRaw = $item['media_type'] ?? null;
        if ($mediaTypeRaw === 'movie') {
            $mediaType = 'movie';
            $name = $item['title'] ?? '';
            $date = $item['release_date'] ?? '';
        } elseif ($mediaTypeRaw === 'tv') {
            $mediaType = 'show';
            $name = $item['name'] ?? '';
            $date = $item['first_air_date'] ?? '';
        } else {
            continue; // skip "person" results and anything unexpected
        }

        if (!is_string($name) || $name === '') {
            continue;
        }

        $year = null;
        if (is_string($date) && preg_match('/^(\d{4})-/', $date, $m)) {
            $year = (int) $m[1];
        }

        $posterPath = $item['poster_path'] ?? null;
        if (!tmdbIsPosterPathValid($posterPath)) {
            $posterPath = null;
        }

        $results[] = [
            'tmdb_id'      => (int) $item['id'],
            'media_type'   => $mediaType,
            'name'         => $name,
            'release_year' => $year,
            'overview'     => is_string($item['overview'] ?? null) ? $item['overview'] : '',
            'poster_path'  => $posterPath,
            'popularity'   => is_numeric($item['popularity'] ?? null) ? (float) $item['popularity'] : 0.0,
            'vote_count'   => is_numeric($item['vote_count'] ?? null) ? (int) $item['vote_count'] : 0,
        ];
    }

    // 1. Relevance filter (default mode only). If it would leave nothing, show
    //    the unfiltered list rather than an empty page.
    $fellBack = false;
    $kept     = $results;
    if (!$showAll) {
        $kept = array_values(array_filter($results, function ($r) {
            return $r['vote_count'] >= TMDB_MIN_VOTES || $r['popularity'] >= TMDB_MIN_POPULARITY;
        }));
        if (!$kept && $results) {
            $kept     = $results;
            $fellBack = true;
        }
    }

    // 2. Keep TMDB's own order, except that titles exactly matching the search
    //    text (ignoring case) move to the top, still in TMDB's order.
    $needle = mb_strtolower(trim($query));
    $exact  = [];
    $others = [];
    foreach ($kept as $r) {
        if (mb_strtolower(trim($r['name'])) === $needle) {
            $exact[] = $r;
        } else {
            $others[] = $r;
        }
    }
    $ordered = array_merge($exact, $others);

    // 3. Cut to the maximum (default 10; "show all" is everything TMDB sent, max 20).
    $limit = $showAll ? 20 : TMDB_MAX_RESULTS;
    $shown = array_slice($ordered, 0, $limit);

    return [
        'ok'        => true,
        'results'   => $shown,
        'hidden'    => count($shown) < count($results),
        'fell_back' => $fellBack,
    ];
}

// TMDB genre id => one of OUR genre names (the `genres` table). Movies and TV
// use different lists: TV merges some genres ("Action & Adventure",
// "Sci-Fi & Fantasy") and has its own ids for them. Ids not listed here
// (Family, War, Western, History, Music, Reality, Kids, ...) have no good
// match in our 10 genres, so they are skipped. This is only a suggestion:
// the member can change the genre on the add form.
const TMDB_MOVIE_GENRES = [
    28    => 'Action',       // Action
    12    => 'Action',       // Adventure
    16    => 'Animation',
    35    => 'Comedy',
    80    => 'Thriller',     // Crime
    99    => 'Documentary',
    18    => 'Drama',
    14    => 'Sci-Fi',       // Fantasy
    27    => 'Horror',
    9648  => 'Mystery',
    10749 => 'Romance',
    878   => 'Sci-Fi',       // Science Fiction
    53    => 'Thriller',
];
const TMDB_TV_GENRES = [
    10759 => 'Action',       // Action & Adventure
    16    => 'Animation',
    35    => 'Comedy',
    80    => 'Thriller',     // Crime
    99    => 'Documentary',
    18    => 'Drama',
    9648  => 'Mystery',
    10765 => 'Sci-Fi',       // Sci-Fi & Fantasy
];

// Returns our genre name for the first TMDB genre that has a match, or null.
// TMDB lists a title's main genre first, so "first match wins" is a fair pick.
function tmdbMapGenre($mediaType, $tmdbGenres) {
    $map = ($mediaType === 'movie') ? TMDB_MOVIE_GENRES : TMDB_TV_GENRES;
    if (!is_array($tmdbGenres)) {
        return null;
    }
    foreach ($tmdbGenres as $genre) {
        $id = is_array($genre) ? ($genre['id'] ?? null) : null;
        if (is_int($id) && isset($map[$id])) {
            return $map[$id];
        }
    }
    return null;
}

// Looks up our genre_id for a mapped genre name (null stays null).
function tmdbGenreId(PDO $pdo, $genreName) {
    if ($genreName === null) {
        return null;
    }
    $stmt = $pdo->prepare('SELECT genre_id FROM genres WHERE name = ?');
    $stmt->execute([$genreName]);
    $id = $stmt->fetchColumn();
    return ($id === false) ? null : (int) $id;
}

// Fetches ONE title straight from TMDB by id. This is how the server gets
// trustworthy data: the browser only ever sends tmdb_id + media_type, and
// everything else (name, year, overview, poster, genre) comes from here.
// Returns one of:
//   ['status' => 'ok', 'title' => [...]]
//   ['status' => 'not_found']   TMDB answered 404: the title no longer exists
//   ['status' => 'error']       anything else (no token, timeout, bad data...)
function tmdbDetails($mediaType, $tmdbId) {
    if (!in_array($mediaType, ['movie', 'show'], true)
        || !is_int($tmdbId) || $tmdbId < 1 || $tmdbId > 4294967295) {
        return ['status' => 'error'];
    }

    $path = (($mediaType === 'movie') ? '/movie/' : '/tv/') . $tmdbId;
    $data = tmdbRequest($path, ['language' => 'en-US'], $httpStatus);

    if ($data === false) {
        return ['status' => ($httpStatus === 404) ? 'not_found' : 'error'];
    }
    if ((int) ($data['id'] ?? 0) !== $tmdbId) {
        return ['status' => 'error']; // not the title we asked for
    }

    $name = ($mediaType === 'movie') ? ($data['title'] ?? '') : ($data['name'] ?? '');
    $date = ($mediaType === 'movie') ? ($data['release_date'] ?? '') : ($data['first_air_date'] ?? '');
    if (!is_string($name) || trim($name) === '') {
        return ['status' => 'error'];
    }

    $year = null;
    if (is_string($date) && preg_match('/^(\d{4})-/', $date, $m)) {
        $y = (int) $m[1];
        if ($y >= 1888 && $y <= (int) date('Y') + 5) { // same range as the manual form
            $year = $y;
        }
    }

    $overview = is_string($data['overview'] ?? null) ? trim($data['overview']) : '';

    $posterPath = $data['poster_path'] ?? null;
    if (!tmdbIsPosterPathValid($posterPath)) {
        $posterPath = null;
    }

    return ['status' => 'ok', 'title' => [
        'tmdb_id'      => $tmdbId,
        'media_type'   => $mediaType,
        'name'         => mb_substr(trim($name), 0, 200), // fits titles.name
        'release_year' => $year,
        'overview'     => ($overview === '') ? null : $overview,
        'poster_path'  => $posterPath,
        'genre_name'   => tmdbMapGenre($mediaType, $data['genres'] ?? []),
    ]];
}
