<?php
// The 5 popular movies on the logged-out home page (home_visitor.php).
// Needs tmdb.php. Never opens the database.
//
// The list is saved in a small JSON file, so TMDB is asked at most once a day:
//   under 24 hours old         -> use the saved list
//   older                      -> ask TMDB (at most 2 seconds) and save the new list
//   that failed                -> keep using the saved list until it is 7 days old,
//                                 and don't ask again for 30 minutes
//   nothing usable             -> return [], and home_visitor.php shows its backup titles
const POPULAR_COUNT     = 5;
const POPULAR_FRESH     = 86400;      // 24 hours, in seconds
const POPULAR_MAX_AGE   = 7 * 86400;  // 7 days
const POPULAR_RETRY     = 1800;       // 30 minutes
const POPULAR_TIMEOUT   = 2;          // seconds a visitor may wait for TMDB

// .gitignore skips this file and .htaccess blocks every .json file from the web.
// The tests point WATCHPARTY_MOVIE_CACHE at a file of their own.
function popularMoviesFile() {
    return getenv('WATCHPARTY_MOVIE_CACHE') ?: __DIR__ . '/popular_movies.cache.json';
}

// Reads the saved list. A missing, damaged or odd-looking file counts as "nothing saved".
function popularMoviesRead($file, $now) {
    $saved = ['fetched_at' => 0, 'tried_at' => 0, 'movies' => []];
    $data  = is_file($file) ? json_decode((string) @file_get_contents($file), true) : null;
    if (!is_array($data)) {
        return $saved;
    }
    $isPast = function ($time) use ($now) { return is_int($time) && $time > 0 && $time <= $now; };

    if ($isPast($data['tried_at'] ?? null)) {
        $saved['tried_at'] = $data['tried_at'];
    }
    $movies = $data['movies'] ?? null;
    if (!$isPast($data['fetched_at'] ?? null) || !is_array($movies) || count($movies) !== POPULAR_COUNT) {
        return $saved;
    }
    foreach ($movies as $m) {
        if (!is_array($m) || !is_string($m['title'] ?? null) || $m['title'] === ''
            || !(is_string($m['genre'] ?? null) || ($m['genre'] ?? null) === null)
            || !tmdbIsPosterPathValid($m['poster_path'] ?? null)) {
            return $saved;
        }
    }
    $saved['fetched_at'] = $data['fetched_at'];
    $saved['movies']     = array_values($movies);
    return $saved;
}

// Writes a new file and swaps it in, so nobody can read a half-written list.
function popularMoviesWrite($file, array $data) {
    $new = preg_replace('/\.json$/', '', $file) . '.' . bin2hex(random_bytes(4)) . '.json';
    if (@file_put_contents($new, json_encode($data, JSON_INVALID_UTF8_SUBSTITUTE)) === false) {
        return false;
    }
    if (!@rename($new, $file)) {
        @unlink($new);
        return false;
    }
    return true;
}

// Asks TMDB for popular movies now in US theaters, rated G to PG-13. Returns 5, or [].
function popularMoviesFetch($now) {
    $today = date('Y-m-d', $now);
    $data  = tmdbRequest('/discover/movie', [
        'region'                   => 'US',
        'with_release_type'        => '2|3',   // limited or wide theatrical release
        'release_date.gte'         => date('Y-m-d', strtotime('-90 days', $now)),
        'release_date.lte'         => $today,
        'primary_release_date.gte' => date('Y-m-d', strtotime('-1 year', $now)), // no old re-releases
        'primary_release_date.lte' => $today,
        'certification_country'    => 'US',
        'certification.gte'        => 'G',
        'certification.lte'        => 'PG-13',
        'include_adult'            => 'false',
        'sort_by'                  => 'popularity.desc',
        'language'                 => 'en-US',
        'page'                     => 1,
    ], $httpStatus, POPULAR_TIMEOUT);

    if ($data === false || !is_array($data['results'] ?? null)) {
        return [];
    }
    $movies = [];
    foreach ($data['results'] as $item) {
        if (!is_array($item) || ($item['adult'] ?? false) === true
            || !is_string($item['title'] ?? null) || trim($item['title']) === ''
            || !tmdbIsPosterPathValid($item['poster_path'] ?? null)) {
            continue;
        }
        $genreIds = is_array($item['genre_ids'] ?? null) ? $item['genre_ids'] : [];
        $movies[] = [
            'title'       => mb_substr(trim($item['title']), 0, 200),
            'genre'       => tmdbMapGenre('movie', array_map(function ($id) { return ['id' => $id]; }, $genreIds)),
            'poster_path' => $item['poster_path'],
        ];
        if (count($movies) === POPULAR_COUNT) {
            return $movies;
        }
    }
    return []; // fewer than 5 usable movies counts as a failed refresh
}

function popularMovies() {
    $file  = popularMoviesFile();
    $now   = time();
    $saved = popularMoviesRead($file, $now);

    if ($saved['movies'] && $now - $saved['fetched_at'] < POPULAR_FRESH) {
        return $saved['movies'];
    }

    if ($now - $saved['tried_at'] >= POPULAR_RETRY) {
        // Write the attempt down BEFORE asking, so other visitors don't wait too. If
        // that is impossible, don't ask at all: every visit would call TMDB.
        $saved['tried_at'] = $now;
        if (popularMoviesWrite($file, $saved)) {
            $movies = popularMoviesFetch($now);
            if ($movies) {
                popularMoviesWrite($file, ['fetched_at' => $now, 'tried_at' => $now, 'movies' => $movies]);
                return $movies;
            }
        }
    }

    return ($now - $saved['fetched_at'] < POPULAR_MAX_AGE) ? $saved['movies'] : [];
}
