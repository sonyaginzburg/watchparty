<?php
require 'auth.php';
require 'db.php';
require 'queue_rank.php';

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
    'SELECT g.group_id, g.name, g.join_code, gm.role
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

$isOwner = ($group['role'] === 'owner');

// Thumbs up / thumbs down icons for the vote buttons, drawn inline (no image
// files, no icon library). The thumbs-down is the same path flipped upside
// down. currentColor means CSS sets the color; aria-hidden because the button's
// aria-label already says what it does. CSS fills the icon for my current vote.
$thumbPath = '<path d="M3 10h4v11H3z M7 10l4-7c1.5 0 2.5 1.2 2 2.8L12 10h7c1.2 0 2 1 1.8 2.2l-1.3 7c-.2 1-1 1.8-2 1.8H7z"/>';
$thumbSvgAttrs = 'class="vote-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"'
               . ' stroke-width="2" stroke-linejoin="round" aria-hidden="true" focusable="false"';
$thumbUpIcon   = '<svg ' . $thumbSvgAttrs . '>' . $thumbPath . '</svg>';
$thumbDownIcon = '<svg ' . $thumbSvgAttrs . '><g transform="matrix(1 0 0 -1 0 24)">' . $thumbPath . '</g></svg>';

// Remember this as a convenience only - every future read of this cookie
// re-checks membership on the server, never trusts it alone. Set now,
// before any HTML output (header.php is the first include that prints any).
setcookie('last_group', (string) $groupId, [
    'expires'  => time() + 60 * 60 * 24 * 30,
    'path'     => '/',
    'httponly' => true,
    'samesite' => 'Lax',
]);

// Ranked queue: score is SUM(votes), 0/NULL-safe so a title with no votes
// still appears. "my_vote" picks out just my own row out of all the votes
// on that title, via the same single join (no per-row query needed).
$queueStmt = $pdo->prepare(
    "SELECT gt.group_title_id, gt.reason, gt.added_at,
            t.name AS title_name, t.media_type, t.release_year,
            ge.name AS genre_name,
            u.username AS added_by_name,
            (SELECT GROUP_CONCAT(s.name ORDER BY s.name SEPARATOR ', ')
               FROM title_services ts
               JOIN streaming_services s ON s.service_id = ts.service_id
              WHERE ts.title_id = t.title_id) AS services,
            " . QUEUE_SCORE_SQL . " AS score,
            MAX(CASE WHEN v.user_id = ? THEN v.value END) AS my_vote
       FROM group_titles gt
       JOIN titles t ON t.title_id = gt.title_id
       LEFT JOIN genres ge ON ge.genre_id = t.genre_id
       JOIN users u ON u.user_id = gt.added_by
       LEFT JOIN votes v ON v.group_title_id = gt.group_title_id
      WHERE gt.group_id = ? AND gt.status = 'queued'
      GROUP BY gt.group_title_id, gt.reason, gt.added_at, t.title_id, t.name,
               t.media_type, t.release_year, ge.name, u.username
      ORDER BY " . QUEUE_ORDER_SQL
);
$queueStmt->execute([$currentUserId, $groupId]);
$queue = $queueStmt->fetchAll();

// Same score calculation as the queue, but the final/frozen number - votes
// on a watched title no longer change (vote.php rejects them).
$watchedStmt = $pdo->prepare(
    "SELECT gt.group_title_id, gt.watched_at,
            t.name AS title_name, t.media_type, t.release_year,
            ge.name AS genre_name, u.username AS added_by_name,
            COALESCE(SUM(v.value), 0) AS score
       FROM group_titles gt
       JOIN titles t ON t.title_id = gt.title_id
       LEFT JOIN genres ge ON ge.genre_id = t.genre_id
       JOIN users u ON u.user_id = gt.added_by
       LEFT JOIN votes v ON v.group_title_id = gt.group_title_id
      WHERE gt.group_id = ? AND gt.status = 'watched'
      GROUP BY gt.group_title_id, gt.watched_at, t.name, t.media_type, t.release_year, ge.name, u.username
      ORDER BY gt.watched_at DESC"
);
$watchedStmt->execute([$groupId]);
$watched = $watchedStmt->fetchAll();

// Everyone in the group: owner first, then whoever joined earliest (user_id
// breaks a tie). Only what the list shows is selected - never emails. This
// runs after the membership check above, so non-members never get this far.
$membersStmt = $pdo->prepare(
    "SELECT u.user_id, u.username, gm.role, gm.joined_at
       FROM group_members gm
       JOIN users u ON u.user_id = gm.user_id
      WHERE gm.group_id = ?
      ORDER BY (gm.role = 'owner') DESC, gm.joined_at ASC, gm.user_id ASC"
);
$membersStmt->execute([$groupId]);
$members = $membersStmt->fetchAll();
$memberCount = count($members);

// Owner-only inline confirmations, both GET-driven (no data change) and
// both ignored silently (no error) for anyone/anything that doesn't qualify.
$confirmRemoveId = null;
if ($isOwner) {
    $requestedRemoveId = filter_input(INPUT_GET, 'confirm_remove', FILTER_VALIDATE_INT);
    if ($requestedRemoveId !== false && $requestedRemoveId !== null) {
        foreach ($queue as $row) {
            if ((int) $row['group_title_id'] === $requestedRemoveId) {
                $confirmRemoveId = $requestedRemoveId;
                break;
            }
        }
    }
}
$confirmNewCode = $isOwner && isset($_GET['confirm_newcode']);

// owner_action.php's notices (watched, removed, new code) arrive as a
// one-time flash, which header.php shows above the page.

include 'header.php';

// "Leave group" confirmation: shown on its own, without the queue, so the
// consequences can't be missed on a phone. Opening it changes nothing;
// leave_group.php does the work and checks everything again.
if (isset($_GET['confirm_leave'])):
    $onlyMember = ($memberCount === 1);
    // $members is owner first, then earliest joined, so when I'm the owner
    // the second person is the one who takes over.
    $nextOwner = ($isOwner && !$onlyMember) ? $members[1]['username'] : null;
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
      <?php if ($nextOwner !== null): ?>
        <div class="notice notice-warn">
          <p><strong><?php echo e($nextOwner); ?></strong> will become the owner, as the member who has been in the group longest.</p>
        </div>
      <?php endif; ?>
      <ul>
        <li>You will no longer see this group or its list.</li>
        <li>Your votes on queued titles will be removed. Votes on watched titles stay.</li>
        <li>Titles you added stay on the group's list.</li>
        <li>You can rejoin later with the join code<?php echo $isOwner ? ', as a regular member' : ''; ?>.</li>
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
    <p class="back-link"><a href="groups.php">&larr; All your groups</a></p>
    <div class="group-header">
      <h1><?php echo e($group['name']); ?></h1>
      <span class="join-code">Join code: <code id="join-code-value"><?php echo e($group['join_code']); ?></code></span>
      <?php if ($isOwner): ?>
        <?php /* Hidden until the script below runs, so it never shows without JavaScript. */ ?>
        <button type="button" class="btn btn-small btn-ghost copy-code" id="copy-code" hidden
                aria-label="Copy join code" title="Copy join code">Copy</button>
        <span class="copy-status" id="copy-status" aria-live="polite"></span>
      <?php endif; ?>
      <a class="member-count" href="#members"><?php echo $memberCount . ($memberCount === 1 ? ' member' : ' members'); ?></a>

      <?php /* The main action on this page: full-size button, first in line. */ ?>
      <a class="btn btn-add-title" href="search.php?group=<?php echo (int) $group['group_id']; ?>">Add a title</a>

      <?php if ($isOwner): ?>
        <?php if ($confirmNewCode): ?>
          <span class="actions">
            <span>Replace the join code? The old one stops working immediately.</span>
            <form action="owner_action.php" method="post">
              <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">
              <input type="hidden" name="action" value="new_code">
              <input type="hidden" name="group_id" value="<?php echo (int) $group['group_id']; ?>">
              <button type="submit" class="btn btn-small">Yes, generate new code</button>
            </form>
            <a class="btn btn-small btn-ghost" href="group.php?id=<?php echo (int) $group['group_id']; ?>">Cancel</a>
          </span>
        <?php else: ?>
          <a class="btn btn-small btn-ghost" href="group.php?id=<?php echo (int) $group['group_id']; ?>&confirm_newcode=1">New join code</a>
        <?php endif; ?>
      <?php endif; ?>
    </div>

    <h2>Queue</h2>
    <?php if (!$queue): ?>
      <div class="empty-queue">
        <p class="empty-state">Nothing queued yet. Search for a title to add.</p>
        <p><a class="btn btn-add-title" href="search.php?group=<?php echo (int) $group['group_id']; ?>">Add a title</a></p>
      </div>
    <?php else: ?>
      <div class="table-scroll" id="queue-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Title</th>
              <th>Genre</th>
              <th>Streaming on</th>
              <th>Why watch it</th>
              <th>Added by</th>
              <th>Score</th>
              <th>Your vote</th>
              <?php if ($isOwner): ?><th>Owner actions</th><?php endif; ?>
            </tr>
          </thead>
          <tbody>
            <?php $rank = 1; foreach ($queue as $row): ?>
              <?php $myVote = ($row['my_vote'] !== null) ? (int) $row['my_vote'] : null; ?>
              <tr>
                <td><span class="rank-badge"><?php echo $rank++; ?></span></td>
                <td>
                  <strong><?php echo e($row['title_name']); ?></strong>
                  (<?php echo ($row['media_type'] === 'show') ? 'TV show' : 'Movie'; ?><?php echo $row['release_year'] ? ', ' . e($row['release_year']) : ''; ?>)
                </td>
                <td><?php echo $row['genre_name'] ? e($row['genre_name']) : '-'; ?></td>
                <td><?php echo $row['services'] ? e($row['services']) : '-'; ?></td>
                <td><?php echo $row['reason'] ? e($row['reason']) : '-'; ?></td>
                <td><?php echo e($row['added_by_name']); ?></td>
                <td>
                  <span class="<?php echo ((int) $row['score'] === 0) ? 'score-zero' : 'score'; ?>">
                    <?php echo (int) $row['score']; ?>
                  </span>
                </td>
                <td>
                  <form action="vote.php" method="post" class="vote-form">
                    <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">
                    <input type="hidden" name="group_title_id" value="<?php echo (int) $row['group_title_id']; ?>">
                    <button type="submit" name="action" value="up"
                      class="vote-btn vote-up <?php echo ($myVote === 1) ? 'is-active' : ''; ?>"
                      aria-label="Vote up for <?php echo e($row['title_name']); ?>" title="Vote up"
                      aria-pressed="<?php echo ($myVote === 1) ? 'true' : 'false'; ?>"><?php echo $thumbUpIcon; ?></button>
                    <button type="submit" name="action" value="down"
                      class="vote-btn vote-down <?php echo ($myVote === -1) ? 'is-active' : ''; ?>"
                      aria-label="Vote down for <?php echo e($row['title_name']); ?>" title="Vote down"
                      aria-pressed="<?php echo ($myVote === -1) ? 'true' : 'false'; ?>"><?php echo $thumbDownIcon; ?></button>
                    <button type="submit" name="action" value="clear" class="vote-btn vote-clear"
                      aria-label="Clear my vote for <?php echo e($row['title_name']); ?>">Clear</button>
                  </form>
                </td>
                <?php if ($isOwner): ?>
                  <td>
                    <?php if ($confirmRemoveId === (int) $row['group_title_id']): ?>
                      <span class="actions">
                        <span>Remove this title?</span>
                        <form action="owner_action.php" method="post">
                          <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">
                          <input type="hidden" name="action" value="remove">
                          <input type="hidden" name="group_title_id" value="<?php echo (int) $row['group_title_id']; ?>">
                          <button type="submit" class="btn btn-small">Yes, remove</button>
                        </form>
                        <a class="btn btn-small btn-ghost" href="group.php?id=<?php echo (int) $group['group_id']; ?>">Cancel</a>
                      </span>
                    <?php else: ?>
                      <span class="actions">
                        <form action="owner_action.php" method="post">
                          <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">
                          <input type="hidden" name="action" value="watch">
                          <input type="hidden" name="group_title_id" value="<?php echo (int) $row['group_title_id']; ?>">
                          <button type="submit" class="btn btn-small btn-ghost">Mark watched</button>
                        </form>
                        <a class="btn btn-small btn-ghost" href="group.php?id=<?php echo (int) $group['group_id']; ?>&confirm_remove=<?php echo (int) $row['group_title_id']; ?>">Remove</a>
                      </span>
                    <?php endif; ?>
                  </td>
                <?php endif; ?>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    <?php endif; ?>

    <h2>Watched</h2>
    <?php if (!$watched): ?>
      <p class="empty-state">Nothing watched yet. When the owner marks a title as watched, it moves here.</p>
    <?php else: ?>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Genre</th>
              <th>Watched on</th>
              <th>Final score</th>
              <th>Added by</th>
            </tr>
          </thead>
          <tbody>
            <?php foreach ($watched as $row): ?>
              <tr>
                <td>
                  <strong><?php echo e($row['title_name']); ?></strong>
                  (<?php echo ($row['media_type'] === 'show') ? 'TV show' : 'Movie'; ?><?php echo $row['release_year'] ? ', ' . e($row['release_year']) : ''; ?>)
                </td>
                <td><?php echo $row['genre_name'] ? e($row['genre_name']) : '-'; ?></td>
                <td><?php echo e(date('M j, Y g:i A', strtotime($row['watched_at']))); ?></td>
                <td>
                  <span class="<?php echo ((int) $row['score'] === 0) ? 'score-zero' : 'score'; ?>">
                    <?php echo (int) $row['score']; ?>
                  </span>
                </td>
                <td><?php echo e($row['added_by_name']); ?></td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    <?php endif; ?>

    <h2 id="members">Members</h2>
    <ul class="member-list">
      <?php foreach ($members as $member): ?>
        <li>
          <strong class="member-name"><?php echo e($member['username']); ?></strong>
          <?php if ($member['role'] === 'owner'): ?><span class="badge">Owner</span><?php endif; ?>
          <?php if ((int) $member['user_id'] === $currentUserId): ?><span class="badge badge-watched">You</span><?php endif; ?>
          <span class="member-joined">Joined <?php echo e(date('M j, Y', strtotime($member['joined_at']))); ?></span>
        </li>
      <?php endforeach; ?>
    </ul>
    <p class="leave-group"><a class="btn btn-small btn-ghost" href="group.php?id=<?php echo (int) $group['group_id']; ?>&amp;confirm_leave=1">Leave group</a></p>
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
  var table = document.getElementById('queue-scroll');   // scrolls sideways on phones; missing if the queue is empty

  function save() {
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ id: groupId, y: window.scrollY, x: table ? table.scrollLeft : 0 }));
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
    if (table) { table.scrollLeft = saved.x; }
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
<?php if ($isOwner): ?>
<script>
// Copy button for the join code (owner only). Progressive enhancement: the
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
<?php endif; ?>
<?php include 'footer.php'; ?>
