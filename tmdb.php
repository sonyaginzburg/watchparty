<?php
// Thin, server-side-only wrapper around TMDB's API. The token is only ever
// sent in an Authorization header - it is never put in a URL, echoed, or
// logged. Any failure (missing token, network error, bad status, bad JSON)
// returns a plain ['ok' => false] instead of a raw error.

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

function tmdbRequest($path, array $query) {
    $creds = tmdbCredentials();
    if ($creds['token'] === '') {
        return false; // no token configured - treat TMDB as unavailable, no network call made
    }

    $url = rtrim($creds['base'], '/') . $path . '?' . http_build_query($query);

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 3,
        CURLOPT_TIMEOUT        => 5,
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
// ['ok' => true, 'results' => [...]] or ['ok' => false, 'results' => []].
function tmdbSearch($query) {
    $data = tmdbRequest('/search/multi', [
        'query'         => $query,
        'include_adult' => 'false',
        'language'      => 'en-US',
    ]);

    if ($data === false || !isset($data['results']) || !is_array($data['results'])) {
        return ['ok' => false, 'results' => []];
    }

    $results = [];
    foreach ($data['results'] as $item) {
        if (empty($item['id'])) {
            continue;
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
        ];
    }

    return ['ok' => true, 'results' => $results];
}
