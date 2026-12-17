<?php
if (session_status() === PHP_SESSION_NONE) { session_start(); }

// last_group is a convenience only: validate it as an integer and re-check
// membership on the server before using it. The public home page must not
// touch the database at all unless both of these are true.
$continueGroup = null;
if (!empty($_SESSION['LoggedIn']) && !empty($_SESSION['user_id'])) {
    $lastGroupId = filter_var($_COOKIE['last_group'] ?? null, FILTER_VALIDATE_INT);
    if ($lastGroupId !== false && $lastGroupId !== null) {
        require 'db.php';
        $stmt = $pdo->prepare(
            'SELECT g.group_id, g.name
               FROM watch_groups g
               JOIN group_members gm ON gm.group_id = g.group_id
              WHERE g.group_id = ? AND gm.user_id = ?'
        );
        $stmt->execute([$lastGroupId, (int) $_SESSION['user_id']]);
        $continueGroup = $stmt->fetch();
    }
}

// Scripts for the home-page slideshow. header.php prints this inside <head>.
$extraHead = <<<'HTML'
  <script src="https://ajax.googleapis.com/ajax/libs/jquery/1.8.3/jquery.min.js"></script>
  <script src="responsiveslides.min.js"></script>
  <script>
    $(function () {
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
  <div class="wrap hero-grid">
    <div class="hero-copy">
      <h1>Stop debating. Start watching.</h1>
      <p class="lede">Make a shared watchlist with your friends, add movies and shows, and vote. The title with the most votes goes to the top of the queue.</p>
      <?php if ($continueGroup): ?>
        <p><a href="group.php?id=<?php echo (int) $continueGroup['group_id']; ?>">Back to <?php echo htmlspecialchars($continueGroup['name'], ENT_QUOTES, 'UTF-8'); ?></a></p>
      <?php endif; ?>
    </div>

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
  </div>
</section>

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
