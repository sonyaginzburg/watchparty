<?php
require 'auth.php';
require 'db.php';
require 'tmdb.php';        // for tmdbIsPosterPathValid() only - no TMDB call is made here
require 'queue_rank.php';
require 'watch_date.php';

$groupId = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT);
if ($groupId === false || $groupId === null) {
    header('Location: groups.php');
    exit;
}

if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(16));
}

// Confirms the group exists AND I belong to it in one query, so a made-up
// id and a real group I'm not in get the exact same response.
$stmt = $pdo->prepare(
    'SELECT g.group_id, g.name, g.join_code
       FROM watch_groups g
       JOIN group_members gm ON gm.group_id = g.group_id
      WHERE g.group_id = ? AND gm.user_id = ?'
);
$stmt->execute([$groupId, $currentUserId]);
$group = $stmt->fetch();

if (!$group) {
    // Same message for a made-up id and a real group I'm not in.
    require_once 'flash.php';
    flash("You don't have access to that group.", 'warn');
    header('Location: groups.php');
    exit;
}

// Remember this as a convenience only - every future read of this cookie
// re-checks membership on the server, never trusts it alone. Set now,
// before any HTML output (header.php is the first include that prints any).
setcookie('last_group', (string) $groupId, [
    'expires'  => time() + 60 * 60 * 24 * 30,
    'path'     => '/',
    'httponly' => true,
    'samesite' => 'Lax',
]);

// Ranked queue: ordered by score (ups minus downs), 0/NULL-safe so a title with
// no votes still appears. The counts and my own vote come from the same single join.
$queueStmt = $pdo->prepare(
    "SELECT gt.group_title_id, gt.reason, gt.added_at,
            t.name AS title_name, t.media_type, t.release_year, t.poster_path,
            ge.name AS genre_name,
            u.username AS added_by_name,
            (SELECT GROUP_CONCAT(s.name ORDER BY s.name SEPARATOR ', ')
               FROM group_title_services ts
               JOIN streaming_services s ON s.service_id = ts.service_id
              WHERE ts.group_title_id = gt.group_title_id) AS services,
            " . QUEUE_SCORE_SQL . " AS score,
            " . QUEUE_COUNTS_SQL . "
       FROM group_titles gt
       JOIN titles t ON t.title_id = gt.title_id
       LEFT JOIN genres ge ON ge.genre_id = gt.genre_id
       JOIN users u ON u.user_id = gt.added_by
       LEFT JOIN votes v ON v.group_title_id = gt.group_title_id
      WHERE gt.group_id = ? AND gt.status = 'queued'
      GROUP BY gt.group_title_id, gt.reason, gt.added_at, t.title_id, t.name,
               t.media_type, t.release_year, t.poster_path, ge.name, u.username
      ORDER BY " . QUEUE_ORDER_SQL
);
$queueStmt->execute([$currentUserId, $groupId]);
$queue = $queueStmt->fetchAll();

// The same counts as the queue, but final: votes on a watched title no longer
// change (vote.php doesn't accept them).
$watchedStmt = $pdo->prepare(
    "SELECT gt.group_title_id, gt.watched_at,
            t.name AS title_name, t.media_type, t.release_year,
            ge.name AS genre_name, u.username AS added_by_name,
            " . QUEUE_COUNTS_SQL . "
       FROM group_titles gt
       JOIN titles t ON t.title_id = gt.title_id
       LEFT JOIN genres ge ON ge.genre_id = gt.genre_id
       JOIN users u ON u.user_id = gt.added_by
       LEFT JOIN votes v ON v.group_title_id = gt.group_title_id
      WHERE gt.group_id = ? AND gt.status = 'watched'
      GROUP BY gt.group_title_id, gt.watched_at, t.name, t.media_type, t.release_year, ge.name, u.username
      ORDER BY DATE(gt.watched_at) DESC, gt.group_title_id DESC"
);
$watchedStmt->execute([$currentUserId, $groupId]);
$watched = $watchedStmt->fetchAll();

// Everyone in the group, whoever joined earliest first (user_id breaks a tie).
// Only what the page shows is selected - never emails. This runs after the
// membership check above, so non-members never get this far.
$membersStmt = $pdo->prepare(
    "SELECT u.user_id, u.username
       FROM group_members gm
       JOIN users u ON u.user_id = gm.user_id
      WHERE gm.group_id = ?
      ORDER BY gm.joined_at ASC, gm.user_id ASC"
);
$membersStmt->execute([$groupId]);
$members = $membersStmt->fetchAll();
$memberCount = count($members);

// The "Members: maya (you), jordan" line. Names are escaped here, so they can be
// joined with commas and printed as they are.
$memberNames = [];
foreach ($members as $member) {
    $memberNames[] = '<span class="member-name">' . e($member['username']) . '</span>'
                   . ((int) $member['user_id'] === $currentUserId ? ' (you)' : '');
}

// "Movie · 2019 · Thriller", leaving out what we don't know.
function titleMeta($row) {
    $type = ($row['media_type'] === 'show') ? 'TV show' : 'Movie';
    return implode(' · ', array_filter([$type, $row['release_year'], $row['genre_name']]));
}

// Inline confirmations, both GET-driven (no data change). An id that isn't in
// this queue (any more) is ignored silently.
$queuedIds = array_map('intval', array_column($queue, 'group_title_id'));
$confirmRemoveId = filter_input(INPUT_GET, 'confirm_remove', FILTER_VALIDATE_INT);
if (!in_array($confirmRemoveId, $queuedIds, true)) { $confirmRemoveId = null; }
$confirmWatchId = filter_input(INPUT_GET, 'confirm_watch', FILTER_VALIDATE_INT);   // "When did you watch it?"
if (!in_array($confirmWatchId, $queuedIds, true)) { $confirmWatchId = null; }
$confirmNewCode = isset($_GET['confirm_newcode']);

// owner_action.php's notices (watched, removed, new code) arrive as a
// one-time flash, which header.php shows above the page.

include 'header.php';

// "Leave group" confirmation: shown on its own, without the queue, so the
// consequences can't be missed on a phone. Opening it changes nothing;
// leave_group.php does the work and checks everything again.
if (isset($_GET['confirm_leave'])):
    $onlyMember = ($memberCount === 1);
?>
<section class="page">
  <div class="wrap narrow leave-confirm">
    <h1>Leave <?php echo e($group['name']); ?>?</h1>
    <?php if ($onlyMember): ?>
      <div class="error-box" role="alert">
        <p><strong>You are the only member. Leaving will delete this group and its list.</strong></p>
        <p>Its queue, watched history and votes will be gone, and its join code will stop working. This can't be undone.</p>
      </div>
    <?php else: ?>
      <ul>
        <li>You will no longer see this group or its list.</li>
        <li>Your votes on queued titles will be removed. Votes on watched titles stay.</li>
        <li>Titles you added stay on the group's list.</li>
        <li>You can rejoin later with the join code, if the group isn't full.</li>
      </ul>
    <?php endif; ?>
    <div class="actions">
      <form action="leave_group.php" method="post">
        <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">
        <input type="hidden" name="group_id" value="<?php echo (int) $group['group_id']; ?>">
        <?php if ($onlyMember): ?>
          <?php /* Proves the delete warning was on screen; see leave_group.php. */ ?>
          <input type="hidden" name="confirm_delete" value="1">
        <?php endif; ?>
        <button type="submit" class="btn"><?php echo $onlyMember ? 'Leave and delete group' : 'Leave group'; ?></button>
      </form>
      <a class="btn btn-ghost" href="group.php?id=<?php echo (int) $group['group_id']; ?>">Cancel</a>
    </div>
  </div>
</section>
<?php
    include 'footer.php';
    exit;
endif;
?>
<section class="page">
  <div class="wrap">
    <p class="back-row"><a class="btn btn-small btn-ghost" href="groups.php"><span aria-hidden="true">&larr;</span> All your groups</a></p>

    <div class="group-top">
      <div class="group-title">
        <h1><?php echo e($group['name']); ?></h1>
        <p class="group-members">Members: <?php echo implode(', ', $memberNames); ?></p>
      </div>
      <div class="invite-card">
        <p>Invite friends with this code</p>
        <div class="invite-row">
          <code id="join-code-value"><?php echo e($group['join_code']); ?></code>
          <?php /* Hidden until the script below runs, so it never shows without JavaScript. */ ?>
          <button type="button" class="btn btn-small btn-gold copy-code" id="copy-code" hidden
                  aria-label="Copy join code" title="Copy join code">Copy</button>
          <span class="copy-status" id="copy-status" aria-live="polite"></span>
        </div>
        <?php if ($confirmNewCode): ?>
          <p>Replace the join code? The old one stops working immediately.</p>
          <div class="actions">
            <form action="owner_action.php" method="post">
              <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">
              <input type="hidden" name="action" value="new_code">
              <input type="hidden" name="group_id" value="<?php echo (int) $group['group_id']; ?>">
              <button type="submit" class="btn btn-small btn-gold">Yes, generate new code</button>
            </form>
            <a class="btn btn-small btn-outline-light" href="group.php?id=<?php echo (int) $group['group_id']; ?>">Cancel</a>
          </div>
        <?php else: ?>
          <a class="new-code-link" href="group.php?id=<?php echo (int) $group['group_id']; ?>&amp;confirm_newcode=1">Get a new code</a>
        <?php endif; ?>
      </div>
    </div>

    <div class="queue-head">
      <h2>Up next</h2>
      <a class="btn btn-add-title" href="search.php?group=<?php echo (int) $group['group_id']; ?>"><span aria-hidden="true">+</span> Add a title</a>
    </div>
    <?php if (!$queue): ?>
      <p class="empty-state">Nothing queued yet. Search for a title to add.</p>
    <?php else: ?>
      <?php /* role="list": Safari stops announcing a list once its numbers are hidden with CSS. */ ?>
      <ol class="queue-list" role="list">
        <?php foreach ($queue as $i => $row): ?>
          <?php $myVote = ($row['my_vote'] !== null) ? (int) $row['my_vote'] : null; ?>
          <li class="queue-card<?php echo ($i === 0) ? ' is-top' : ''; ?>">
            <span class="rank-badge"><span class="visually-hidden">Rank </span><?php echo $i + 1; ?></span>
            <?php echo posterBox($row, 'queue-poster', $i >= 3); ?>
            <div class="queue-info">
              <?php if ($i === 0): ?><p class="pick-label">Tonight's pick</p><?php endif; ?>
              <h3><?php echo e($row['title_name']); ?></h3>
              <p><?php echo e(titleMeta($row)); ?></p>
              <p class="queue-extra">Added by <?php echo e($row['added_by_name']); ?><?php echo $row['services'] ? ' · Streaming on ' . e($row['services']) : ''; ?></p>
              <?php if ($row['reason']): ?><p class="queue-extra">Why watch it: <?php echo e($row['reason']); ?></p><?php endif; ?>
            </div>
            <div class="queue-votes">
              <?php /* The buttons' aria-labels replace the numbers inside them, so say the counts here. */ ?>
              <span class="visually-hidden"><?php echo (int) $row['ups']; ?> up, <?php echo (int) $row['downs']; ?> down</span>
              <form action="vote.php" method="post" class="vote-form">
                <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">
                <input type="hidden" name="group_title_id" value="<?php echo (int) $row['group_title_id']; ?>">
                <?php /* Where to come back to if the title is gone by the time this is sent. */ ?>
                <input type="hidden" name="group_id" value="<?php echo (int) $group['group_id']; ?>">
                <button type="submit" name="action" value="up"
                  class="vote-btn vote-up <?php echo ($myVote === 1) ? 'is-active' : ''; ?>"
                  aria-label="Vote up for <?php echo e($row['title_name']); ?>" title="Vote up"
                  aria-pressed="<?php echo ($myVote === 1) ? 'true' : 'false'; ?>"><?php echo thumbIcon('up'); ?><span class="vote-number"><?php echo (int) $row['ups']; ?></span></button>
                <button type="submit" name="action" value="down"
                  class="vote-btn vote-down <?php echo ($myVote === -1) ? 'is-active' : ''; ?>"
                  aria-label="Vote down for <?php echo e($row['title_name']); ?>" title="Vote down"
                  aria-pressed="<?php echo ($myVote === -1) ? 'true' : 'false'; ?>"><?php echo thumbIcon('down'); ?><span class="vote-number"><?php echo (int) $row['downs']; ?></span></button>
                <button type="submit" name="action" value="clear" class="vote-btn vote-clear"
                  aria-label="Clear my vote for <?php echo e($row['title_name']); ?>">Clear</button>
              </form>
            </div>
            <div class="queue-actions">
              <?php if ($confirmRemoveId === (int) $row['group_title_id']): ?>
                <span>Remove this title?</span>
                <form action="owner_action.php" method="post">
                  <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">
                  <input type="hidden" name="action" value="remove">
                  <input type="hidden" name="group_id" value="<?php echo (int) $group['group_id']; ?>">
                  <input type="hidden" name="group_title_id" value="<?php echo (int) $row['group_title_id']; ?>">
                  <button type="submit" class="btn btn-small" aria-label="Yes, remove <?php echo e($row['title_name']); ?>">Yes, remove</button>
                </form>
                <a class="btn btn-small btn-ghost" href="group.php?id=<?php echo (int) $group['group_id']; ?>" aria-label="Cancel removing <?php echo e($row['title_name']); ?>">Cancel</a>
              <?php elseif ($confirmWatchId === (int) $row['group_title_id']): ?>
                <form action="owner_action.php" method="post" class="watch-form">
                  <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">
                  <input type="hidden" name="action" value="watch">
                  <input type="hidden" name="group_id" value="<?php echo (int) $group['group_id']; ?>">
                  <input type="hidden" name="group_title_id" value="<?php echo (int) $row['group_title_id']; ?>">
                  <label for="watched_on">When did you watch it?</label>
                  <input type="date" id="watched_on" name="watched_on" required min="<?php echo WATCH_DATE_MIN; ?>"
                         max="<?php echo watchDateToday(); ?>" value="<?php echo watchDateToday(); ?>">
                  <button type="submit" class="btn btn-small" aria-label="Save the date for <?php echo e($row['title_name']); ?>">Save</button>
                  <a class="btn btn-small btn-ghost" href="group.php?id=<?php echo (int) $group['group_id']; ?>" aria-label="Cancel marking <?php echo e($row['title_name']); ?> as watched">Cancel</a>
                </form>
              <?php else: ?>
                <a class="btn btn-small btn-ghost" href="group.php?id=<?php echo (int) $group['group_id']; ?>&amp;confirm_watch=<?php echo (int) $row['group_title_id']; ?>" aria-label="Mark <?php echo e($row['title_name']); ?> as watched">Watched</a>
                <a class="btn btn-small btn-ghost" href="group.php?id=<?php echo (int) $group['group_id']; ?>&amp;confirm_remove=<?php echo (int) $row['group_title_id']; ?>" aria-label="Remove <?php echo e($row['title_name']); ?>">Remove</a>
              <?php endif; ?>
            </div>
          </li>
        <?php endforeach; ?>
      </ol>
    <?php endif; ?>

    <h2 class="watched-head">Watched</h2>
    <?php if (!$watched): ?>
      <p class="empty-state">Nothing watched yet. When someone marks a title as watched, it moves here.</p>
    <?php else: ?>
      <ul class="watched-list" role="list">
        <?php foreach ($watched as $row): ?>
          <li>
            <div>
              <strong><?php echo e($row['title_name']); ?></strong>
              <p><?php echo e(titleMeta($row)); ?> · Watched <?php echo e(date('M j, Y', strtotime($row['watched_at']))); ?> · Added by <?php echo e($row['added_by_name']); ?></p>
            </div>
            <?php echo voteCounts($row['ups'], $row['downs'], $row['my_vote']); ?>
          </li>
        <?php endforeach; ?>
      </ul>
    <?php endif; ?>

    <p class="leave-group"><a href="group.php?id=<?php echo (int) $group['group_id']; ?>&amp;confirm_leave=1">Leave group</a></p>
  </div>
</section>
<script>
// Keeps your place. Every action here (vote, remove, mark watched...) ends with a
// fresh copy of this page, which would open at the top. So just before leaving, note
// the scroll position in sessionStorage (this browser tab only), and use it once when
// the same group loads again. Without JavaScript the page simply opens at the top.
(function () {
  var KEY = 'groupScroll';
  var groupId = <?php echo (int) $group['group_id']; ?>;

  function save() {
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ id: groupId, y: window.scrollY }));
    } catch (err) { /* storage is turned off: the page opens at the top */ }
  }

  var saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
  } catch (err) { /* same */ }

  // Only when we really came from this page, not from a menu link later on.
  var cameFromHere = document.referrer.split('?')[0] === location.href.split('?')[0];
  if (saved && saved.id === groupId && cameFromHere) {
    if (saved.y > 0) { pinMessage(); }
    goBack();
    // The text changes height a little when the site's fonts arrive, so do it once
    // more then, unless the person has already started scrolling or typing.
    var busy = false;
    ['wheel', 'touchstart', 'mousedown', 'keydown'].forEach(function (type) {
      window.addEventListener(type, function () { busy = true; }, { once: true, passive: true });
    });
    if (document.fonts) {
      document.fonts.ready.then(function () { if (!busy) { goBack(); } });
    }
  }

  function goBack() {
    window.scrollTo(0, saved.y);
  }

  // The message ("Removed X...") is at the top of the page, out of sight when you are
  // scrolled down. Pin it to the top of the window, with a Close button.
  function pinMessage() {
    var message = document.querySelector('.flash-area');
    if (!message) { return; }
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'flash-close';   // style.css draws the x
    close.setAttribute('aria-label', 'Close message');
    close.addEventListener('click', function () { message.remove(); });
    message.querySelector('.notice').appendChild(close);
    message.classList.add('flash-pinned');
    document.body.appendChild(message);   // out of the page's flow, so it doesn't push the list down
  }

  document.querySelectorAll('main form').forEach(function (form) { form.addEventListener('submit', save); });
  document.querySelectorAll('main a[href^="group.php?"]').forEach(function (link) { link.addEventListener('click', save); });
})();
</script>
<script>
// Copy button for the join code. Progressive enhancement: the
// button starts hidden and only this script shows it. It uses the Clipboard
// API; if that is missing or refused (e.g. a plain-http site), it selects the
// code so the person can press Ctrl+C. The status text is in an aria-live
// region, so screen readers announce "Copied!".
(function () {
  var button = document.getElementById('copy-code');
  var codeEl = document.getElementById('join-code-value');
  var status = document.getElementById('copy-status');
  if (!button || !codeEl || !status) { return; }
  var clearTimer = null;

  function say(text) {
    status.textContent = text;
    clearTimeout(clearTimer);
    clearTimer = setTimeout(function () { status.textContent = ''; }, 4000);
  }

  function selectCode() {
    var range = document.createRange();
    range.selectNodeContents(codeEl);
    var selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    say('Press Ctrl+C to copy the code.');
  }

  button.hidden = false;
  button.addEventListener('click', function () {
    var code = codeEl.textContent.trim();
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(code).then(function () { say('Copied!'); }, selectCode);
    } else {
      selectCode();
    }
  });
})();
</script>
<?php include 'footer.php'; ?>
