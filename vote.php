<?php
require 'auth.php';
require 'db.php';

// Only accept the vote buttons on group.php, never a plain link.
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Location: groups.php');
    exit;
}

// A stale/forged token or an expired session isn't an attack attempt worth
// a 403 for - just send the person back with a friendly nudge to try again.
if (!hash_equals($_SESSION['csrf'] ?? '', (string) ($_POST['csrf'] ?? ''))) {
    require_once 'flash.php';
    flash('Your session expired. Please try again.', 'warn');
    header('Location: groups.php');
    exit;
}

function rejectVote($message) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    exit($message);
}

$groupTitleId = filter_var($_POST['group_title_id'] ?? null, FILTER_VALIDATE_INT);
$action       = $_POST['action'] ?? '';

if ($groupTitleId === false || $groupTitleId === null) {
    rejectVote('Forbidden: invalid vote target.');
}

// The one security-critical check: this group_title must belong to a group
// I'm actually a member of, AND still be queued (a watched title is frozen -
// its score is final). A bad id, someone else's group, and an already-watched
// title all look identical here.
$membership = $pdo->prepare(
    "SELECT gt.group_id
       FROM group_titles gt
       JOIN group_members gm ON gm.group_id = gt.group_id
      WHERE gt.group_title_id = ? AND gm.user_id = ? AND gt.status = 'queued'"
);
$membership->execute([$groupTitleId, $currentUserId]);
$row = $membership->fetch();

if (!$row) {
    rejectVote("Forbidden: you can't vote on that.");
}

if (!in_array($action, ['up', 'down', 'clear'], true)) {
    rejectVote('Forbidden: invalid vote action.');
}

$groupId = (int) $row['group_id'];

switch ($action) {
    case 'up':
        $pdo->prepare(
            'INSERT INTO votes (group_title_id, user_id, value) VALUES (?, ?, 1)
             ON DUPLICATE KEY UPDATE value = 1'
        )->execute([$groupTitleId, $currentUserId]);
        break;
    case 'down':
        $pdo->prepare(
            'INSERT INTO votes (group_title_id, user_id, value) VALUES (?, ?, -1)
             ON DUPLICATE KEY UPDATE value = -1'
        )->execute([$groupTitleId, $currentUserId]);
        break;
    case 'clear':
        $pdo->prepare('DELETE FROM votes WHERE group_title_id = ? AND user_id = ?')
            ->execute([$groupTitleId, $currentUserId]);
        break;
}

header('Location: group.php?id=' . $groupId);
exit;
