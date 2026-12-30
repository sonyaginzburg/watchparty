<?php
if (session_status() === PHP_SESSION_NONE) { session_start(); }

// Short helper: makes text safe to print inside HTML. (This public page can't
// include auth.php, which redirects visitors to the login page.)
function e($text) { return htmlspecialchars((string) $text, ENT_QUOTES, 'UTF-8'); }

// Visitors get their own page (home_visitor.php) and never touch the database:
// it is only opened inside the logged-in branch below.
$continueGroup = null;  // the group in a valid last_group cookie
$carouselGroup = null;  // the group this page is about
$topPicks      = [];    // up to 5 queued titles, best first

if (!empty($_SESSION['LoggedIn']) && !empty($_SESSION['user_id'])) {
    require 'db.php';
    require 'tmdb.php';        // for tmdbIsPosterPathValid() only - no TMDB call is made here
    require 'queue_rank.php';  // the same ranking as group.php
    $userId = (int) $_SESSION['user_id'];

    // 1. last_group is a convenience only: validate it as an integer and
    //    re-check membership on the server before using it.
    $lastGroupId = filter_var($_COOKIE['last_group'] ?? null, FILTER_VALIDATE_INT);
    if ($lastGroupId !== false && $lastGroupId !== null) {
        $stmt = $pdo->prepare(
            'SELECT g.group_id, g.name
               FROM watch_groups g
               JOIN group_members gm ON gm.group_id = g.group_id
              WHERE g.group_id = ? AND gm.user_id = ?'
        );
        $stmt->execute([$lastGroupId, $userId]);
        $continueGroup = $stmt->fetch();
    }

    // 2. Group to show: the valid cookie group, otherwise the group I joined
    //    most recently (group_id breaks a tie on the same join time).
    $carouselGroup = $continueGroup;
    if (!$carouselGroup) {
        $stmt = $pdo->prepare(
            'SELECT g.group_id, g.name
               FROM watch_groups g
               JOIN group_members gm ON gm.group_id = g.group_id
              WHERE gm.user_id = ?
              ORDER BY gm.joined_at DESC, g.group_id DESC
              LIMIT 1'
        );
        $stmt->execute([$userId]);
        $carouselGroup = $stmt->fetch();
    }

    // 3. Its top 5 queued titles, ranked exactly like group.php.
    if ($carouselGroup) {
        $stmt = $pdo->prepare(
            "SELECT t.name AS title_name, t.media_type, t.release_year, t.poster_path,
                    ge.name AS genre_name,
                    " . QUEUE_SCORE_SQL . " AS score
               FROM group_titles gt
               JOIN titles t ON t.title_id = gt.title_id
               LEFT JOIN genres ge ON ge.genre_id = t.genre_id
               LEFT JOIN votes v ON v.group_title_id = gt.group_title_id
              WHERE gt.group_id = ? AND gt.status = 'queued'
              GROUP BY gt.group_title_id, gt.added_at, t.name, t.media_type,
                       t.release_year, t.poster_path, ge.name
              ORDER BY " . QUEUE_ORDER_SQL . "
              LIMIT 5"
        );
        $stmt->execute([(int) $carouselGroup['group_id']]);
        $topPicks = $stmt->fetchAll();
    }
} else {
    require 'home_visitor.php';
    exit;
}
$showPicks = (bool) $topPicks;

// The words for one pick, shared by the ticket and the cards.
function pickMeta($pick) {
    return (($pick['media_type'] === 'show') ? 'TV show' : 'Movie')
         . ($pick['genre_name'] ? ' · ' . $pick['genre_name'] : '');
}
function pickScore($pick) {
    $score = (int) $pick['score'];
    return ($score > 0 ? '+' : '') . $score;
}
// The TMDB poster, or a dark box with the title in it when there is none. The
// title is always printed beside it as well, so screen readers skip this one.
function pickPoster($pick, $class) {
    if (tmdbIsPosterPathValid($pick['poster_path'])) {
        return '<img class="' . $class . '" src="https://image.tmdb.org/t/p/w342' . e($pick['poster_path'])
             . '" alt="" width="342" height="513">';
    }
    return '<span class="' . $class . ' no-poster" aria-hidden="true"><span>' . e($pick['title_name']) . '</span></span>';
}

include 'header.php';
?>

<section class="v-hero m-home">
  <div class="wrap<?php echo $showPicks ? ' v-hero-grid' : ''; ?>">
    <div>
      <h1>Hi <?php echo e($_SESSION['username'] ?? ''); ?>, what are we watching?</h1>
      <?php if (!$carouselGroup): ?>
        <p class="v-lede">You're not in a group yet.</p>
        <div class="actions">
          <a class="btn btn-gold" href="groups.php">Create or join a group</a>
        </div>
      <?php else: ?>
        <p class="v-lede"><?php echo $showPicks
            ? "Tonight's pick in " . e($carouselGroup['name']) . ', by votes so far.'
            : 'Nothing queued in ' . e($carouselGroup['name']) . ' yet.'; ?></p>
        <div class="actions">
          <a class="btn btn-gold" href="search.php?group=<?php echo (int) $carouselGroup['group_id']; ?>"><?php echo $showPicks ? 'Add a title' : 'Find a title'; ?></a>
          <a class="btn btn-outline-light" href="group.php?id=<?php echo (int) $carouselGroup['group_id']; ?>">Open group</a>
        </div>
      <?php endif; ?>
    </div>

    <?php if ($showPicks): $tonight = $topPicks[0]; ?>
    <div class="ticket" id="ticket">
      <?php echo pickPoster($tonight, 'ticket-poster'); ?>
      <div class="ticket-info">
        <p class="ticket-label">Tonight's pick</p>
        <p class="ticket-title"><?php echo e($tonight['title_name']); ?></p>
        <p class="ticket-meta"><?php echo e(pickMeta($tonight)); ?></p>
        <p class="ticket-score"><?php echo e(pickScore($tonight)); ?></p>
      </div>
    </div>
    <?php endif; ?>
  </div>
</section>

<?php if ($showPicks): ?>
<section class="v-demo m-home" aria-labelledby="top-picks-heading">
  <div class="wrap">
    <div class="demo-panel">
      <h2 id="top-picks-heading">Top picks in <?php echo e($carouselGroup['name']); ?></h2>
      <ol class="demo-queue">
        <?php foreach ($topPicks as $i => $pick): ?>
          <li>
            <a class="demo-card<?php echo ($i === 0) ? ' is-top' : ''; ?>" href="group.php?id=<?php echo (int) $carouselGroup['group_id']; ?>">
              <span class="demo-rank"><?php echo ($i === 0) ? "Tonight's pick" : '#' . ($i + 1); ?></span>
              <?php echo pickPoster($pick, 'demo-poster'); ?>
              <span class="demo-info">
                <strong class="demo-title"><?php echo e($pick['title_name']); ?></strong>
                <span class="demo-meta"><?php echo e(pickMeta($pick)); ?></span>
              </span>
              <span class="demo-foot"><span class="demo-score"><?php echo e(pickScore($pick)); ?></span></span>
            </a>
          </li>
        <?php endforeach; ?>
      </ol>
    </div>
  </div>
</section>
<?php endif; ?>

<?php include 'footer.php'; ?>
