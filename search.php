<?php
require 'auth.php';
require 'db.php';
require 'tmdb.php';

// Only let ?group= preselect a group I'm actually a member of (same check
// add_title.php already uses) - otherwise ignore it silently, no error.
$stmt = $pdo->prepare('SELECT group_id FROM group_members WHERE user_id = ?');
$stmt->execute([$currentUserId]);
$myGroupIds = array_map('strval', array_column($stmt->fetchAll(), 'group_id'));

$requestedGroupId = filter_input(INPUT_GET, 'group', FILTER_VALIDATE_INT);
$groupId = null;
if ($requestedGroupId !== false && $requestedGroupId !== null
    && in_array((string) $requestedGroupId, $myGroupIds, true)) {
    $groupId = $requestedGroupId;
}

$manualLink = 'add_title.php' . ($groupId !== null ? ('?group=' . $groupId) : '');

$query    = trim((string) ($_GET['q'] ?? ''));
$searched = ($query !== '');

$message = null;  // friendly fallback text, shown with the manual-entry link
$results = [];

if ($searched) {
    if (mb_strlen($query) < 2) {
        $message = 'Type at least 2 characters to search.';
    } else {
        // Simple per-session rate limit: at most 10 searches per rolling minute.
        $now = time();
        if (empty($_SESSION['tmdb_rate']) || $_SESSION['tmdb_rate']['window_start'] < $now - 60) {
            $_SESSION['tmdb_rate'] = ['window_start' => $now, 'count' => 0];
        }

        if ($_SESSION['tmdb_rate']['count'] >= 10) {
            $message = "You're searching too fast. Please wait a moment and try again.";
        } else {
            $_SESSION['tmdb_rate']['count']++;
            $search = tmdbSearch($query);

            if (!$search['ok']) {
                $message = "We couldn't reach TMDB right now.";
            } elseif (!$search['results']) {
                $message = 'No results for "' . $query . '".';
            } else {
                $results = $search['results'];
            }
        }
    }
}

include 'header.php';
?>
<section class="page">
  <div class="wrap">
    <h1>Find a title</h1>
    <p>Search TMDB for a movie or show to add to your group's list.</p>

    <form action="search.php" method="get" class="form">
      <?php if ($groupId !== null): ?>
        <input type="hidden" name="group" value="<?php echo (int) $groupId; ?>">
      <?php endif; ?>
      <label for="q">Title</label>
      <input type="text" id="q" name="q" required value="<?php echo e($query); ?>">
      <input class="btn" type="submit" value="Search">
    </form>

    <?php if ($message): ?>
      <div class="notice notice-warn" role="status">
        <p><?php echo e($message); ?></p>
        <p><a class="btn btn-small" href="<?php echo e($manualLink); ?>">Add it manually</a></p>
      </div>
    <?php elseif ($results): ?>
      <div class="search-results">
        <?php foreach ($results as $result): ?>
          <?php
            $chooseParams = ['tmdb_id' => $result['tmdb_id'], 'media_type' => $result['media_type']];
            if ($groupId !== null) {
                $chooseParams['group'] = $groupId;
            }
            $chooseUrl = 'add_title.php?' . http_build_query($chooseParams);
          ?>
          <div class="search-card">
            <?php if ($result['poster_path']): ?>
              <img class="search-poster" src="https://image.tmdb.org/t/p/w342<?php echo e($result['poster_path']); ?>" alt="">
            <?php else: ?>
              <div class="search-poster search-poster-placeholder" aria-hidden="true">No poster</div>
            <?php endif; ?>
            <div class="search-card-body">
              <h3><?php echo e($result['name']); ?></h3>
              <p class="search-meta">
                <?php echo ($result['media_type'] === 'show') ? 'TV show' : 'Movie'; ?><?php echo $result['release_year'] ? ', ' . e($result['release_year']) : ''; ?>
              </p>
              <p class="search-overview"><?php echo e(mb_strimwidth($result['overview'], 0, 220, '…')); ?></p>
              <a class="btn btn-small" href="<?php echo e($chooseUrl); ?>">Choose this one</a>
            </div>
          </div>
        <?php endforeach; ?>
      </div>
    <?php endif; ?>
  </div>
</section>
<?php include 'footer.php'; ?>
