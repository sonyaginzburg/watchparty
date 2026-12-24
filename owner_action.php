<?php
require 'auth.php';
require 'db.php';
require 'join_code.php';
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

$action = $_POST['action'] ?? '';

if ($action === 'watch' || $action === 'remove') {
    $groupTitleId = filter_var($_POST['group_title_id'] ?? null, FILTER_VALIDATE_INT);
    if ($groupTitleId === false || $groupTitleId === null) {
        rejectAction('Forbidden: invalid target.');
    }

    // Must be the OWNER of the group that owns this row, not just a member.
    // Removing additionally requires the row to still be queued - a watched
    // entry can never be removed, so that case gets the same 403.
    $sql = "SELECT gt.group_id, t.name AS title_name
              FROM group_titles gt
              JOIN titles t ON t.title_id = gt.title_id
              JOIN group_members gm ON gm.group_id = gt.group_id
             WHERE gt.group_title_id = ? AND gm.user_id = ? AND gm.role = 'owner'";
    if ($action === 'remove') {
        $sql .= " AND gt.status = 'queued'";
    }
    $owns = $pdo->prepare($sql);
    $owns->execute([$groupTitleId, $currentUserId]);
    $row = $owns->fetch();

    if (!$row) {
        rejectAction("Forbidden: you're not the owner of that group.");
    }

    $groupId = (int) $row['group_id'];

    if ($action === 'watch') {
        // The status='queued' guard makes a repeat click harmless: the
        // second UPDATE matches nothing, so watched_at keeps its original value.
        $pdo->prepare(
            "UPDATE group_titles SET status = 'watched', watched_at = NOW()
              WHERE group_title_id = ? AND status = 'queued'"
        )->execute([$groupTitleId]);
        flash('Marked ' . $row['title_name'] . ' as watched.');
        header('Location: group.php?id=' . $groupId);
        exit;
    }

    // remove - votes cascade via the FK; the titles catalog row is untouched.
    $pdo->prepare('DELETE FROM group_titles WHERE group_title_id = ?')->execute([$groupTitleId]);
    flash('Removed ' . $row['title_name'] . ' from the queue.');
    header('Location: group.php?id=' . $groupId);
    exit;
}

if ($action === 'new_code') {
    $groupId = filter_var($_POST['group_id'] ?? null, FILTER_VALIDATE_INT);
    if ($groupId === false || $groupId === null) {
        rejectAction('Forbidden: invalid target.');
    }

    $owns = $pdo->prepare(
        "SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ? AND role = 'owner'"
    );
    $owns->execute([$groupId, $currentUserId]);
    if (!$owns->fetchColumn()) {
        rejectAction("Forbidden: you're not the owner of that group.");
    }

    // Collisions are very unlikely (31^6, about 887 million possible codes), but
    // retry a few times on a duplicate-key error rather than failing the owner.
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
