<?php
// Re-fetches TMDB titles whose stored details are older than 5 months.
//
// Why: TMDB's terms let us keep (cache) their data for up to 6 months, so
// anything copied from TMDB must be refreshed before then. Normal page loads
// never call TMDB (only search and add-from-TMDB do), so this script does it.
// Run it from the command line at least every 5 months:
//
//   C:\xampp\php\php.exe tmdb_refresh_stale.php
//
// For each stale title (tmdb_synced_at older than 5 months, or never set):
//   - TMDB has it      -> update name, year, overview, poster, set tmdb_synced_at
//                         (not the genre: members choose that on the add form)
//   - TMDB says 404    -> clear the TMDB-sourced fields (tmdb_id, overview, poster,
//                         tmdb_synced_at). The name, year and genre stay, so the title
//                         still shows on group lists, now like a typed-in title.
//   - any other error  -> leave the row alone; it is tried again on the next run.

// Command line only. A web request (Apache, or `php -S`, which is 'cli-server')
// is refused before anything else happens.
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('This script can only be run from the command line.');
}

require __DIR__ . '/db.php';
require __DIR__ . '/tmdb.php';

if (tmdbCredentials()['token'] === '') {
    fwrite(STDERR, "No TMDB token configured. Nothing was changed.\n");
    exit(1);
}

$pauseMicroseconds = 250000; // 0.25 s between requests, to be gentle with TMDB

$stale = $pdo->query(
    'SELECT title_id, tmdb_id, media_type, name
       FROM titles
      WHERE tmdb_id IS NOT NULL
        AND (tmdb_synced_at IS NULL OR tmdb_synced_at < NOW() - INTERVAL 5 MONTH)
      ORDER BY title_id'
)->fetchAll();

$update = $pdo->prepare(
    'UPDATE titles
        SET name = ?, release_year = ?, overview = ?, poster_path = ?, tmdb_synced_at = NOW()
      WHERE title_id = ?'
);
$clear = $pdo->prepare(
    'UPDATE titles
        SET tmdb_id = NULL, overview = NULL, poster_path = NULL, tmdb_synced_at = NULL
      WHERE title_id = ?'
);

$counts = ['updated' => 0, 'cleared' => 0, 'failed' => 0];
echo count($stale) . " stale TMDB title(s) to refresh.\n";

foreach ($stale as $i => $row) {
    if ($i > 0) {
        usleep($pauseMicroseconds);
    }

    $label   = '#' . $row['title_id'] . ' ' . $row['name'];
    $details = tmdbDetails($row['media_type'], (int) $row['tmdb_id']);

    if ($details['status'] === 'ok') {
        $t = $details['title'];
        $update->execute([
            $t['name'], $t['release_year'], $t['overview'], $t['poster_path'], $row['title_id'],
        ]);
        $counts['updated']++;
        echo "updated  $label\n";
    } elseif ($details['status'] === 'not_found') {
        $clear->execute([$row['title_id']]);
        $counts['cleared']++;
        echo "cleared  $label (no longer on TMDB)\n";
    } else {
        $counts['failed']++;
        echo "failed   $label (will retry next run)\n";
    }
}

echo "Done: {$counts['updated']} updated, {$counts['cleared']} cleared, {$counts['failed']} failed.\n";
exit($counts['failed'] > 0 ? 1 : 0);
