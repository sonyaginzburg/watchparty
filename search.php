<?php
require 'auth.php';
require 'db.php';
require 'tmdb.php';

// My groups (id => name), for the "Adding to" line and its dropdown.
$stmt = $pdo->prepare(
    'SELECT g.group_id, g.name
       FROM watch_groups g
       JOIN group_members gm ON gm.group_id = g.group_id
      WHERE gm.user_id = ?
      ORDER BY g.name'
);
$stmt->execute([$currentUserId]);
$myGroups = [];
foreach ($stmt->fetchAll() as $g) {
    $myGroups[(int) $g['group_id']] = $g['name'];
}

// Which group will a title be added to? ?group= wins, then the last_group
// cookie. Either one counts only if it is a whole number AND one of my groups
// (the same rule used everywhere); anything else is ignored silently.
$groupId = null;
foreach ([$_GET['group'] ?? null, $_COOKIE['last_group'] ?? null] as $candidate) {
    $candidateId = filter_var($candidate, FILTER_VALIDATE_INT);
    if ($candidateId !== false && $candidateId !== null && isset($myGroups[$candidateId])) {
        $groupId = $candidateId;
        break;
    }
}
$groupName = ($groupId !== null) ? $myGroups[$groupId] : null;

$manualLink = 'add_title.php' . ($groupId !== null ? ('?group=' . $groupId) : '');

// Builds a link back to this search, with or without all=1.
function searchUrl($query, $groupId, $all) {
    $params = ['q' => $query];
    if ($groupId !== null) {
        $params['group'] = $groupId;
    }
    if ($all) {
        $params['all'] = 1;
    }
    return 'search.php?' . http_build_query($params);
}

$query    = trim((string) ($_GET['q'] ?? ''));
$searched = ($query !== '');
$showAll  = (($_GET['all'] ?? '') === '1');   // "Show all results": no relevance filter

$message  = null;  // friendly fallback text, shown with the manual-entry link
$results  = [];
$hidden   = false; // some results were filtered out or cut off
$fellBack = false; // nothing well known matched, so everything is shown

// In no group: there is nowhere to add a title, so don't search TMDB at all.
if ($searched && $myGroups) {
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
            $search = tmdbSearch($query, $showAll);

            if (!$search['ok']) {
                $message = "We couldn't reach TMDB right now.";
            } elseif (!$search['results']) {
                $message = 'No results for "' . $query . '". Check the spelling or try fewer words.';
            } else {
                $results  = $search['results'];
                $hidden   = $search['hidden'];
                $fellBack = $search['fell_back'];
            }
        }
    }
}

include 'header.php';
?>
<section class="page">
  <div class="wrap">
    <h1>Find a title to add</h1>

    <?php if (!$myGroups): ?>
      <div class="notice notice-warn" role="status">
        <p>Join or create a group first, then you can add titles.</p>
        <p><a class="btn btn-small" href="groups.php">Go to your groups</a></p>
      </div>
    <?php else: ?>
    <p>Search TMDB for a movie or show to add to your group's list.</p>

    <?php /* Where will the title go? "change"/"choose" opens a small group picker
             that reloads this same search for the chosen group (no JavaScript). */ ?>
    <div class="adding-to">
      <p>
        <strong>Adding to:</strong>
        <?php if ($groupName !== null): ?>
          <span class="adding-to-group"><?php echo e($groupName); ?></span>
        <?php else: ?>
          <span class="adding-to-none">no group chosen yet</span>
        <?php endif; ?>
      </p>
      <details class="adding-to-change">
        <summary><?php echo ($groupName !== null) ? 'change' : 'choose'; ?></summary>
        <form action="search.php" method="get" class="adding-to-form">
          <?php if ($query !== ''): ?>
            <input type="hidden" name="q" value="<?php echo e($query); ?>">
          <?php endif; ?>
          <?php if ($showAll): ?>
            <input type="hidden" name="all" value="1">
          <?php endif; ?>
          <label for="group-picker">Group</label>
          <select id="group-picker" name="group">
            <?php foreach ($myGroups as $id => $name): ?>
              <option value="<?php echo (int) $id; ?>" <?php echo ($id === $groupId) ? 'selected' : ''; ?>><?php echo e($name); ?></option>
            <?php endforeach; ?>
          </select>
          <input class="btn btn-small btn-ghost" type="submit" value="Use this group">
        </form>
      </details>
    </div>

    <form action="search.php" method="get" class="form">
      <?php if ($groupId !== null): ?>
        <input type="hidden" name="group" value="<?php echo (int) $groupId; ?>">
      <?php endif; ?>
      <label for="q">Title</label>
      <input type="text" id="q" name="q" required value="<?php echo e($query); ?>">
      <input class="btn" type="submit" value="Search">
    </form>
    <p class="manual-link">Can't find it? <a href="<?php echo e($manualLink); ?>">Add it manually.</a></p>

    <?php if ($message): ?>
      <div class="notice notice-warn" role="status">
        <p><?php echo e($message); ?></p>
        <p><a class="btn btn-small" href="<?php echo e($manualLink); ?>">Add it manually</a></p>
      </div>
    <?php elseif ($results): ?>
      <?php if ($fellBack): ?>
        <div class="notice notice-warn search-fallback" role="status">
          <p>No well-known matches, showing everything TMDB found.</p>
        </div>
      <?php endif; ?>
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
              <?php if ($groupName !== null): ?>
                <a class="btn btn-small" href="<?php echo e($chooseUrl); ?>"
                   aria-label="<?php echo e('Add ' . $result['name'] . ' to ' . $groupName); ?>">Add to <?php echo e($groupName); ?></a>
              <?php else: ?>
                <a class="btn btn-small" href="<?php echo e($chooseUrl); ?>">Choose this one</a>
              <?php endif; ?>
            </div>
          </div>
        <?php endforeach; ?>
      </div>

      <?php if ($showAll): ?>
        <p class="search-more"><a href="<?php echo e(searchUrl($query, $groupId, false)); ?>">Show fewer results</a></p>
      <?php elseif ($hidden): ?>
        <p class="search-more"><a href="<?php echo e(searchUrl($query, $groupId, true)); ?>">Show all results</a></p>
      <?php endif; ?>
      <p class="manual-link">Can't find it? <a href="<?php echo e($manualLink); ?>">Add it manually.</a></p>
    <?php endif; ?>
    <?php endif; /* in at least one group */ ?>
  </div>
</section>
<?php include 'footer.php'; ?>
