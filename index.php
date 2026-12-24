<?php
if (session_status() === PHP_SESSION_NONE) { session_start(); }

// Short helper: makes text safe to print inside HTML. (This public page can't
// include auth.php, which redirects visitors to the login page.)
function e($text) { return htmlspecialchars((string) $text, ENT_QUOTES, 'UTF-8'); }

// The public home page must not touch the database at all for visitors: the
// database is only opened inside the logged-in branch below.
$continueGroup = null;  // "Back to <group>": only from a valid last_group cookie
$carouselGroup = null;  // the group whose top picks fill the slideshow
$topPicks      = [];    // up to 5 queued titles; empty = show the static slides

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

    // 2. Carousel group: the valid cookie group, otherwise the group I joined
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
}
$showPicks = (bool) $topPicks;

// Scripts for the home-page slideshow. header.php prints this inside <head>.
// With a single slide there is nothing to rotate, so the plugin is not started
// at all (no lone pager dot, no fade loop); that one card simply shows.
$startSlides = (!$showPicks || count($topPicks) > 1) ? 'true' : 'false';
$extraHead = <<<HTML
  <script src="https://ajax.googleapis.com/ajax/libs/jquery/1.8.3/jquery.min.js"></script>
  <script src="responsiveslides.min.js"></script>
  <script>
    $(function () {
      if (!{$startSlides}) { return; }
      $(".rslides").responsiveSlides({
        auto: true,       // change slides automatically
        speed: 500,       // fade time, in milliseconds
        timeout: 4000,    // time on each slide, in milliseconds
        pager: true,      // show the dots under the slideshow
        pause: true       // pause while the mouse is over it
      });
    });
  </script>
HTML;
include 'header.php';
?>

<section class="hero">
  <div class="wrap hero-grid<?php echo $showPicks ? ' hero-grid-single' : ''; ?>">
    <div class="hero-copy">
      <h1>Stop debating. Start watching.</h1>
      <p class="lede">Make a shared watchlist with your friends, add movies and shows, and vote. The title with the most votes goes to the top of the queue.</p>
      <?php if ($continueGroup): ?>
        <p><a href="group.php?id=<?php echo (int) $continueGroup['group_id']; ?>">Back to <?php echo e($continueGroup['name']); ?></a></p>
      <?php endif; ?>

      <?php /* A clear next step for the cases that only get the static slides. */ ?>
      <?php if (empty($_SESSION['LoggedIn'])): ?>
        <p class="home-next">
          <a class="btn" href="register.php">Create an account</a>
          <a href="login.php">Log in</a>
        </p>
      <?php elseif (!$carouselGroup): ?>
        <p class="home-next">You're not in a group yet. <a href="groups.php">Create or join one</a>.</p>
      <?php elseif (!$showPicks): ?>
        <p class="home-next">Nothing queued in <?php echo e($carouselGroup['name']); ?> yet.
          <a href="search.php?group=<?php echo (int) $carouselGroup['group_id']; ?>">Find a title to add</a>.</p>
      <?php endif; ?>
    </div>

    <?php if (!$showPicks): /* the example queue; the real top picks replace it below */ ?>
    <div class="hero-queue" id="queue">
      <ol class="queue">
        <li class="stub stub-top">
          <div class="stub-body">
            <p class="stub-title">Parasite</p>
            <p class="stub-meta">Movie, 2019. Thriller</p>
          </div>
          <div class="stub-score"><strong>+5</strong><span>votes</span></div>
        </li>
        <li class="stub">
          <div class="stub-body">
            <p class="stub-title">Everything Everywhere All at Once</p>
            <p class="stub-meta">Movie, 2022. Sci-Fi</p>
          </div>
          <div class="stub-score"><strong>+3</strong><span>votes</span></div>
        </li>
        <li class="stub">
          <div class="stub-body">
            <p class="stub-title">Severance</p>
            <p class="stub-meta">Show, 2022. Thriller</p>
          </div>
          <div class="stub-score"><strong>+1</strong><span>vote</span></div>
        </li>
      </ol>
      <p class="queue-note">An example of a group's queue. The top pick is in red.</p>
    </div>
    <?php endif; ?>
  </div>
</section>

<?php if ($showPicks): ?>
<section class="slideshow top-picks" aria-labelledby="top-picks-heading">
  <div class="wrap">
    <h2 id="top-picks-heading">Top picks in <?php echo e($carouselGroup['name']); ?></h2>
    <ul class="rslides pick-slides">
      <?php foreach ($topPicks as $i => $pick): ?>
        <?php
          $score     = (int) $pick['score'];
          $scoreText = ($score > 0 ? '+' : '') . $score;
          $meta      = (($pick['media_type'] === 'show') ? 'TV show' : 'Movie')
                     . ($pick['release_year'] ? ', ' . $pick['release_year'] : '');
          $hasPoster = tmdbIsPosterPathValid($pick['poster_path']);
        ?>
        <li>
          <a class="pick-card<?php echo $hasPoster ? ' pick-card-poster' : ' pick-card-text'; ?>"
             href="group.php?id=<?php echo (int) $carouselGroup['group_id']; ?>">
            <?php if ($hasPoster): ?>
              <img class="pick-poster" src="https://image.tmdb.org/t/p/w342<?php echo e($pick['poster_path']); ?>"
                   alt="<?php echo e($pick['title_name']); ?>">
            <?php endif; ?>
            <span class="pick-body">
              <span class="pick-rank">#<?php echo $i + 1; ?></span>
              <span class="pick-title"><?php echo e($pick['title_name']); ?></span>
              <span class="pick-meta"><?php echo e($meta); ?><?php echo $pick['genre_name'] ? ' &middot; ' . e($pick['genre_name']) : ''; ?></span>
              <span class="pick-score"><strong><?php echo e($scoreText); ?></strong> <?php echo (abs($score) === 1) ? 'vote' : 'votes'; ?></span>
            </span>
          </a>
        </li>
      <?php endforeach; ?>
    </ul>
  </div>
</section>
<?php else: ?>
<section class="slideshow" aria-label="About WatchParty">
  <div class="wrap">
    <ul class="rslides">
      <li><img src="images/slide1.png" alt="Stop debating. Start watching. One shared list, one vote each, one pick."></li>
      <li><img src="images/slide2.png" alt="Make a group and bring your crew with a join code."></li>
      <li><img src="images/slide3.png" alt="Add the movies and shows you want to watch, with a note on why."></li>
      <li><img src="images/slide4.png" alt="Vote up or down. The top score is tonight's pick."></li>
    </ul>
  </div>
</section>
<?php endif; ?>

<section class="how" id="how">
  <div class="wrap">
    <h2>How WatchParty works</h2>
    <ol class="how-steps">
      <li>
        <h3>Make or join a group</h3>
        <p>Create a group and share its join code, or enter a code a friend sent you.</p>
      </li>
      <li>
        <h3>Add what you want to watch</h3>
        <p>Search for any movie or show and add it to the group's list with a note on why.</p>
      </li>
      <li>
        <h3>Vote and pick</h3>
        <p>Everyone votes up or down. The highest score is tonight's pick.</p>
      </li>
    </ol>
  </div>
</section>

<?php include 'footer.php'; ?>
