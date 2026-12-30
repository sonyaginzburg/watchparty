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
if (!in_array($action, ['up', 'down', 'clear'], true)) {
    rejectVote('Forbidden: invalid vote action.');
}

try {
    $pdo->beginTransaction();

    // The one security-critical check: this group_title must belong to a group
    // I'm actually a member of, AND still be queued (a watched title is frozen -
    // its votes are final). FOR UPDATE locks the row until commit, so the owner
    // can't remove it or mark it watched between this check and saving the vote.
    $membership = $pdo->prepare(
        "SELECT gt.group_id
           FROM group_titles gt
           JOIN group_members gm ON gm.group_id = gt.group_id
          WHERE gt.group_title_id = ? AND gm.user_id = ? AND gt.status = 'queued'
          FOR UPDATE"
    );
    $membership->execute([$groupTitleId, $currentUserId]);
    $groupId = $membership->fetchColumn();

    if ($groupId !== false) {
        if ($action === 'clear') {
            $pdo->prepare('DELETE FROM votes WHERE group_title_id = ? AND user_id = ?')
                ->execute([$groupTitleId, $currentUserId]);
        } else {
            $pdo->prepare(
                'INSERT INTO votes (group_title_id, user_id, value) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE value = VALUES(value)'
            )->execute([$groupTitleId, $currentUserId, ($action === 'up') ? 1 : -1]);
        }
    }
    $pdo->commit();
} catch (PDOException $ex) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('vote.php: ' . $ex->getMessage());
    require_once 'flash.php';
    flash("Sorry, your vote couldn't be saved. Please try again.", 'warn');
    header('Location: groups.php');
    exit;
}

if ($groupId === false) {
    // Usually the title was removed or marked watched after this person's page
    // loaded. The form says which group they were on; if they are a member of it,
    // go back there with a message. A bad id, a watched title and a title in
    // someone else's group all get the same answer, so it gives nothing away.
    $fromGroupId = filter_var($_POST['group_id'] ?? null, FILTER_VALIDATE_INT);
    $isMember = $pdo->prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?');
    $isMember->execute([(int) $fromGroupId, $currentUserId]);
    if (!$isMember->fetchColumn()) {
        rejectVote("Forbidden: you can't vote on that.");
    }
    require_once 'flash.php';
    flash("That title was removed or marked watched, so your vote wasn't counted.", 'warn');
    $groupId = $fromGroupId;
}

header('Location: group.php?id=' . (int) $groupId);
exit;
