<?php
// Actions any member of a group can take: mark a title watched, remove a title,
// make a new join code. (The file is named after the owner, who used to be the
// only one allowed to.)
require 'auth.php';
require 'db.php';
require 'join_code.php';
require 'watch_date.php';
require_once 'flash.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Location: groups.php');
    exit;
}

// A stale/forged token or an expired session isn't an attack attempt worth
// a 403 for - just send the person back with a friendly nudge to try again.
if (!hash_equals($_SESSION['csrf'] ?? '', (string) ($_POST['csrf'] ?? ''))) {
    flash('Your session expired. Please try again.', 'warn');
    header('Location: groups.php');
    exit;
}

function rejectAction($message) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    exit($message);
}

function isGroupMember($pdo, $groupId, $userId) {
    $stmt = $pdo->prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?');
    $stmt->execute([$groupId, $userId]);
    return (bool) $stmt->fetchColumn();
}

$action = $_POST['action'] ?? '';

if ($action === 'watch' || $action === 'remove') {
    $groupTitleId = filter_var($_POST['group_title_id'] ?? null, FILTER_VALIDATE_INT);
    if ($groupTitleId === false || $groupTitleId === null) {
        rejectAction('Forbidden: invalid target.');
    }

    try {
        $pdo->beginTransaction();

        // I must be a member of the group this title belongs to, and it must still
        // be queued. FOR UPDATE locks the row until commit, so two people acting on
        // the same title at the same moment take turns, and the second finds it gone.
        $find = $pdo->prepare(
            "SELECT gt.group_id, t.name AS title_name
               FROM group_titles gt
               JOIN titles t ON t.title_id = gt.title_id
               JOIN group_members gm ON gm.group_id = gt.group_id
              WHERE gt.group_title_id = ? AND gm.user_id = ? AND gt.status = 'queued'
              FOR UPDATE"
        );
        $find->execute([$groupTitleId, $currentUserId]);
        $row = $find->fetch();

        // Checked only now, so people outside the group get the same 403 for any date.
        $dateError = ($row && $action === 'watch') ? watchDateError($_POST['watched_on'] ?? null) : null;

        if ($dateError !== null) {
            // Nothing is saved; the message is shown below.
        } elseif ($row && $action === 'watch') {
            // Saved as noon, so a small time zone difference can't move it to another day.
            $pdo->prepare("UPDATE group_titles SET status = 'watched', watched_at = ? WHERE group_title_id = ?")
                ->execute([$_POST['watched_on'] . ' 12:00:00', $groupTitleId]);
        } elseif ($row) {
            // remove - votes cascade via the FK; the titles catalog row is untouched.
            $pdo->prepare('DELETE FROM group_titles WHERE group_title_id = ?')->execute([$groupTitleId]);
        }
        $pdo->commit();
    } catch (PDOException $ex) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('owner_action.php: ' . $ex->getMessage());
        flash("Sorry, that couldn't be saved. Please try again.", 'warn');
        header('Location: groups.php');
        exit;
    }

    if ($dateError !== null) {
        // Back to the same open step, to choose again.
        flash($dateError, 'warn');
        header('Location: group.php?id=' . (int) $row['group_id'] . '&confirm_watch=' . $groupTitleId);
        exit;
    }

    if ($row) {
        $groupId = (int) $row['group_id'];
        flash($action === 'watch'
            ? 'Marked ' . $row['title_name'] . ' as watched.'
            : 'Removed ' . $row['title_name'] . ' from the queue.');
    } else {
        // Usually another member got there first. Same as vote.php: go back to the
        // group named in the form, but only if I'm a member of it. A bad id and a
        // title in someone else's group get the same answer, so it gives nothing away.
        $groupId = (int) filter_var($_POST['group_id'] ?? null, FILTER_VALIDATE_INT);
        if (!isGroupMember($pdo, $groupId, $currentUserId)) {
            rejectAction("Forbidden: you can't do that.");
        }
        flash('That title was already removed or marked watched.', 'warn');
    }
    header('Location: group.php?id=' . $groupId);
    exit;
}

if ($action === 'new_code') {
    $groupId = filter_var($_POST['group_id'] ?? null, FILTER_VALIDATE_INT);
    if ($groupId === false || $groupId === null) {
        rejectAction('Forbidden: invalid target.');
    }

    if (!isGroupMember($pdo, $groupId, $currentUserId)) {
        rejectAction("Forbidden: you're not a member of that group.");
    }

    // Collisions are very unlikely (31^6, about 887 million possible codes), but
    // retry a few times on a duplicate-key error rather than failing the person.
    for ($attempt = 0; $attempt < 5; $attempt++) {
        $newCode = generateJoinCode();
        try {
            $pdo->prepare('UPDATE watch_groups SET join_code = ? WHERE group_id = ?')
                ->execute([$newCode, $groupId]);
            flash('New join code created: ' . $newCode . '.');
            break;
        } catch (PDOException $ex) {
            if ($ex->getCode() !== '23000') {
                throw $ex;
            }
            // else: duplicate code, loop again with a freshly generated one
        }
    }

    header('Location: group.php?id=' . $groupId);
    exit;
}

rejectAction('Forbidden: invalid action.');
