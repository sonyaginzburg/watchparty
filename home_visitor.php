<?php
// The logged-out home page. index.php includes this file for visitors only.
// It never opens the database. The example movies come from popular_movies.php.
if (!function_exists('e')) {          // opened directly instead of through index.php
    header('Location: index.php');
    exit;
}

require 'tmdb.php';
require 'popular_movies.php';

// The example queue, best first. The scores are made up. The ticket in the hero shows
// the first title, and the script at the bottom keeps the two in step while a visitor
// tries the votes.
$demoTitles = [];
foreach (popularMovies() as $i => $movie) {
    $demoTitles[] = $movie + ['type' => 'Movie', 'score' => [2, 2, 1, 1, 0][$i]];
}
if (!$demoTitles) {
    // Backup when there is no list from TMDB: the demo titles from sample_data.sql.
    // Recheck these poster paths by May 30, 2027 (see README.md).
    $demoTitles = [
        ['title' => 'Parasite', 'type' => 'Movie', 'genre' => 'Thriller', 'score' => 2,
         'poster_path' => '/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg'],
        ['title' => 'Everything Everywhere All at Once', 'type' => 'Movie', 'genre' => 'Sci-Fi', 'score' => 2,
         'poster_path' => '/u68AjlvlutfEIcpmbYpKcdi09ut.jpg'],
        ['title' => 'Severance', 'type' => 'TV show', 'genre' => 'Thriller', 'score' => 0,
         'poster_path' => '/pPHpeI2X1qEd1CS1SeyrdhZ4qnT.jpg'],
    ];
}
$tonight = $demoTitles[0];

function demoMeta($title) {
    return $title['type'] . ($title['genre'] ? ' · ' . $title['genre'] : '');
}
// A box with the title in it, and the poster on top. A poster that doesn't load removes
// itself (onerror), so the box is what you see. Screen readers skip it: the title is printed beside it.
function demoPoster($title, $class) {
    return '<span class="' . $class . ' no-poster poster-box" aria-hidden="true"><span>' . e($title['title']) . '</span>'
         . '<img src="https://image.tmdb.org/t/p/w342' . e($title['poster_path']) . '" alt="" onerror="this.remove()"></span>';
}
function demoScore($score) {
    return ($score > 0 ? '+' : '') . $score;
}

// The same thumb icons as group.php (the thumbs-down is the thumbs-up flipped).
$thumbPath = '<path d="M3 10h4v11H3z M7 10l4-7c1.5 0 2.5 1.2 2 2.8L12 10h7c1.2 0 2 1 1.8 2.2l-1.3 7c-.2 1-1 1.8-2 1.8H7z"/>';
$thumbOpen = '<svg class="vote-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"'
           . ' stroke-width="2" stroke-linejoin="round" aria-hidden="true" focusable="false">';
$thumbUp   = $thumbOpen . $thumbPath . '</svg>';
$thumbDown = $thumbOpen . '<g transform="matrix(1 0 0 -1 0 24)">' . $thumbPath . '</g></svg>';

$extraHead = '<script src="responsiveslides.min.js"></script>';
include 'header.php';
?>

<section class="v-hero m-home">
  <div class="wrap v-hero-grid">
    <div>
      <p class="v-kicker">For friends, roommates and family</p>
      <h1>We just solved your indecisiveness.</h1>
      <p class="v-lede">Everyone adds what they want to see and votes. When it's movie night, the winner is already at the top.</p>
      <div class="actions">
        <a class="btn btn-gold" href="register.php">Start a watch party</a>
        <a class="btn btn-outline-light" href="register.php">I have a join code</a>
      </div>
    </div>

    <div class="ticket" id="ticket">
      <?php echo demoPoster($tonight, 'ticket-poster'); ?>
      <div class="ticket-info">
        <p class="ticket-label">Tonight's pick</p>
        <p class="ticket-title"><?php echo e($tonight['title']); ?></p>
        <p class="ticket-meta"><?php echo e(demoMeta($tonight)); ?></p>
        <p class="ticket-score"><?php echo e(demoScore($tonight['score'])); ?></p>
      </div>
    </div>
  </div>
</section>

<section class="v-demo m-home" aria-labelledby="demo-heading">
  <div class="wrap">
    <h2 id="demo-heading">What movie night looks like</h2>
    <?php /* The vote buttons only work with JavaScript, so they and this line stay hidden without it. */ ?>
    <p class="v-demo-try" hidden>Try it: give a thumbs up or down and watch the queue reorder.</p>

    <div class="demo-panel">
      <h3>Friday Movie Night <span class="demo-panel-note">&middot; example group</span></h3>
      <ol class="demo-queue<?php echo (count($demoTitles) === 3) ? ' demo-queue-three' : ''; ?>" id="demo-queue">
        <?php foreach ($demoTitles as $i => $movie): ?>
          <li class="demo-card<?php echo ($i === 0) ? ' is-top' : ''; ?>" data-score="<?php echo (int) $movie['score']; ?>">
            <p class="demo-rank"><?php echo ($i === 0) ? "Tonight's pick" : '#' . ($i + 1); ?></p>
            <?php echo demoPoster($movie, 'demo-poster'); ?>
            <div class="demo-info">
              <h4 class="demo-title"><?php echo e($movie['title']); ?></h4>
              <p class="demo-meta"><?php echo e(demoMeta($movie)); ?></p>
            </div>
            <div class="demo-foot">
              <span class="demo-score"><?php echo e(demoScore($movie['score'])); ?></span>
              <span class="demo-votes" hidden>
                <button type="button" class="vote-btn vote-up" data-vote="1" aria-pressed="false"
                        aria-label="Vote up for <?php echo e($movie['title']); ?>" title="Vote up"><?php echo $thumbUp; ?></button>
                <button type="button" class="vote-btn vote-down" data-vote="-1" aria-pressed="false"
                        aria-label="Vote down for <?php echo e($movie['title']); ?>" title="Vote down"><?php echo $thumbDown; ?></button>
              </span>
            </div>
          </li>
        <?php endforeach; ?>
      </ol>
      <p class="visually-hidden" id="demo-status" aria-live="polite"></p>
    </div>
  </div>
</section>

<section class="v-steps" aria-labelledby="steps-heading">
  <div class="wrap">
    <h2 id="steps-heading">Three steps to tonight's pick</h2>
    <?php /* No "rslides" class here: the plugin adds it. Without JavaScript this is a plain list of all three steps. */ ?>
    <ol class="steps-slides" id="steps-slides">
      <li><div class="step"><span class="step-number" aria-hidden="true">1</span><div>
        <h3>Start a group</h3><p>Send your friends the <span class="nowrap">6-character</span> code.</p></div></div></li>
      <li><div class="step"><span class="step-number" aria-hidden="true">2</span><div>
        <h3>Add what you want</h3><p>Search any movie or show.</p></div></div></li>
      <li><div class="step"><span class="step-number" aria-hidden="true">3</span><div>
        <h3>Vote and press play</h3><p>The top score is tonight's pick.</p></div></div></li>
    </ol>
    <div class="steps-controls" hidden>
      <div id="steps-dots"></div>
      <button type="button" class="steps-toggle" id="steps-toggle">Pause</button>
    </div>
  </div>
</section>

<section class="v-cta">
  <div class="wrap v-cta-row">
    <h2>Movie night is waiting.</h2>
    <a class="btn btn-ink" href="register.php">Create your account</a>
  </div>
</section>

<script>
// ---------- The example queue: a demo only, nothing is sent or saved ----------
$(function () {
  var $queue = $('#demo-queue');
  var cards = $queue.children().toArray();          // the original order, used to break ties
  $('.v-demo-try, .demo-votes').removeAttr('hidden');

  function score(card) { return $(card).data('score') + ($(card).data('vote') || 0); }
  function scoreText(n) { return (n > 0 ? '+' : '') + n; }

  $queue.on('click', '.vote-btn', function () {
    var button = this;
    var card = $(button).closest('.demo-card')[0];
    var vote = $(button).data('vote');
    $(card).data('vote', $(card).data('vote') === vote ? 0 : vote);   // same thumb again = clear

    $(card).find('.vote-btn').each(function () {
      var on = $(this).data('vote') === $(card).data('vote');
      $(this).toggleClass('is-active', on).attr('aria-pressed', on ? 'true' : 'false');
    });

    var sorted = cards.slice().sort(function (a, b) {
      return score(b) - score(a) || cards.indexOf(a) - cards.indexOf(b);
    });
    $queue.append(sorted);                          // moves the existing cards into the new order
    $.each(sorted, function (i, el) {
      $(el).toggleClass('is-top', i === 0);
      $(el).find('.demo-rank').text(i === 0 ? "Tonight's pick" : '#' + (i + 1));
      $(el).find('.demo-score').text(scoreText(score(el)));
    });

    // The ticket always shows the top card.
    var $top = $(sorted[0]), $ticket = $('#ticket');
    $ticket.find('.ticket-poster').empty().append($top.find('.demo-poster').contents().clone());
    $ticket.find('.ticket-title').text($top.find('.demo-title').text());
    $ticket.find('.ticket-meta').text($top.find('.demo-meta').text());
    $ticket.find('.ticket-score').text($top.find('.demo-score').text());

    button.focus({ preventScroll: true });          // moving a card drops the focus: put it back
    $('#demo-status').text($(card).find('.demo-title').text() + ': ' + scoreText(score(card))
      + ', number ' + (sorted.indexOf(card) + 1) + ' in the queue.');
  });
});

// ---------- The three steps: ResponsiveSlides, plus our own Pause/Play ----------
// The plugin has no pause command, so its own timer is off (auto: false). It still
// does the slides, the fade and the dots; our timer just "clicks" the next dot.
$(function () {
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var playing = !calm;      // the Pause/Play button; starts paused for reduced motion
  var held = false;         // mouse over the slides, or keyboard focus on a dot
  var timer = null;
  var $dots;

  function schedule() {     // (re)start the wait, so every step gets its full 2.5 seconds
    clearTimeout(timer);
    if (playing && !held) { timer = setTimeout(next, 2500); }
  }
  function next() {
    var now = $dots.index($('#steps-dots .rslides_here a'));
    $dots.eq((now + 1) % $dots.length).trigger('click');
    schedule();
  }
  function hold(on) { held = on; schedule(); }
  function showButton() {
    $('#steps-toggle').text(playing ? 'Pause' : 'Play')
      .attr('aria-label', playing ? 'Pause the slideshow' : 'Play the slideshow');
  }

  $('#steps-slides').responsiveSlides({
    auto: false,
    speed: calm ? 0 : 500,          // fade time, in milliseconds
    pager: true,                    // the dots
    navContainer: '#steps-dots',    // where the dots go
    before: function (i) { $dots.removeAttr('aria-current').eq(i).attr('aria-current', 'true'); schedule(); }
  });
  $('.steps-controls').removeAttr('hidden');
  $dots = $('#steps-dots a');
  $dots.each(function (i) { $(this).attr('aria-label', 'Show step ' + (i + 1)); });
  $dots.eq(0).attr('aria-current', 'true');

  $('#steps-slides, #steps-dots').hover(function () { hold(true); }, function () { hold(false); });
  $dots.on('focus', function () { if (this.matches(':focus-visible')) { hold(true); } })
       .on('blur', function () { hold(false); });
  $('#steps-toggle').on('click', function () { playing = !playing; showButton(); schedule(); });

  showButton();
  schedule();
});
</script>

<?php include 'footer.php'; ?>
