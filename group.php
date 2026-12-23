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
    header('Location: groups.php?denied=1');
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

// owner_action.php redirects here with one of these flags (never the code
// itself - the notice re-reads the current join code from $group below).
$actionNotice = null;
if (isset($_GET['watched'])) {
    $actionNotice = 'watched';
} elseif (isset($_GET['removed'])) {
    $actionNotice = 'removed';
} elseif (isset($_GET['newcode'])) {
    $actionNotice = 'newcode';
}

include 'header.php';
?>
<section class="page">
  <div class="wrap">
    <p class="back-link"><a href="groups.php">&larr; All your groups</a></p>
    <div class="group-header">
      <h1><?php echo e($group['name']); ?></h1>
      <span class="join-code">Join code: <?php echo e($group['join_code']); ?></span>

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

    <?php if ($actionNotice === 'watched'): ?>
      <div class="notice notice-success" role="status"><p>Marked as watched.</p></div>
    <?php elseif ($actionNotice === 'removed'): ?>
      <div class="notice notice-success" role="status"><p>Removed from the queue.</p></div>
    <?php elseif ($actionNotice === 'newcode'): ?>
      <div class="notice notice-success" role="status"><p>New join code: <strong><?php echo e($group['join_code']); ?></strong></p></div>
    <?php endif; ?>

    <h2>Queue</h2>
    <?php if (!$queue): ?>
      <div class="empty-queue">
        <p class="empty-state">Nothing queued yet. Search for a title to add.</p>
        <p><a class="btn btn-add-title" href="search.php?group=<?php echo (int) $group['group_id']; ?>">Add a title</a></p>
      </div>
    <?php else: ?>
      <div class="table-scroll">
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
      <p class="empty-state">Nothing watched yet.</p>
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
  </div>
</section>
<?php include 'footer.php'; ?>
