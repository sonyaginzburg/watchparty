<?php
// Leaves a group. Only the form on group.php?confirm_leave=1 posts here.
// What happens is decided here on the server:
//   - others remain:   my membership and queued votes are removed
//   - the only member: the whole group is deleted
require 'auth.php';
require 'db.php';
require_once 'flash.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Location: groups.php');
    exit;
}

// Same as owner_action.php and vote.php: a bad or expired token changes
// nothing and sends the person back with a friendly nudge.
if (!hash_equals($_SESSION['csrf'] ?? '', (string) ($_POST['csrf'] ?? ''))) {
    flash('Your session expired. Please try again.', 'warn');
    header('Location: groups.php');
    exit;
}

function rejectLeave($message) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    exit($message);
}

$groupId = filter_var($_POST['group_id'] ?? null, FILTER_VALIDATE_INT);
if ($groupId === false || $groupId === null) {
    rejectLeave('Forbidden: invalid target.');
}

try {
    $pdo->beginTransaction();

    // FOR UPDATE locks this group's row until commit. A second person leaving
    // (or joining) at the same moment waits here, so two people can't both
    // see "someone else is still here" and leave an empty group behind.
    $lock = $pdo->prepare('SELECT name FROM watch_groups WHERE group_id = ? FOR UPDATE');
    $lock->execute([$groupId]);
    $groupName = $lock->fetchColumn();

    $count = $pdo->prepare(
        'SELECT COUNT(*) AS members, COALESCE(SUM(user_id = ?), 0) AS mine
           FROM group_members WHERE group_id = ?'
    );
    $count->execute([$currentUserId, $groupId]);
    $current = $count->fetch();

    // Same answer for a made-up id and a real group I'm not in.
    if ($groupName === false || (int) $current['mine'] === 0) {
        $pdo->rollBack();
        rejectLeave("Forbidden: you're not a member of that group.");
    }

    if ((int) $current['members'] === 1) {
        // I'm the only member, so leaving deletes the group. If everyone else
        // left while my confirmation page was open, I never saw that warning:
        // change nothing and show the page again.
        if (($_POST['confirm_delete'] ?? '') !== '1') {
            $pdo->rollBack();
            flash('Something changed: you are now the only member. Please check again before leaving.', 'warn');
            header('Location: group.php?id=' . $groupId . '&confirm_leave=1');
            exit;
        }

        // The foreign keys (ON DELETE CASCADE) remove the group's members and
        // list entries, and the votes on those entries. The shared titles
        // catalog is not touched.
        $pdo->prepare('DELETE FROM watch_groups WHERE group_id = ?')->execute([$groupId]);
        $notice = 'You left ' . $groupName . '. The group was deleted.';
    } else {
        // Queued scores should reflect current members, so my votes there go.
        // Votes on watched titles stay: those final scores are history.
        $pdo->prepare(
            "DELETE v FROM votes v
               JOIN group_titles gt ON gt.group_title_id = v.group_title_id
              WHERE gt.group_id = ? AND gt.status = 'queued' AND v.user_id = ?"
        )->execute([$groupId, $currentUserId]);

        $pdo->prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?')
            ->execute([$groupId, $currentUserId]);
        $notice = 'You left ' . $groupName . '.';
    }

    $pdo->commit();
} catch (PDOException $ex) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('leave_group.php: ' . $ex->getMessage());
    flash('Sorry, something went wrong and you are still in the group. Please try again.', 'warn');
    header('Location: groups.php');
    exit;
}

flash($notice);
header('Location: groups.php');
exit;
