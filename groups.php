<?php
require 'auth.php';
require 'db.php';
require 'join_code.php';
require_once 'flash.php';

if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(16));
}

$errors = [];
$old = ['group_name' => '', 'join_code' => ''];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $action = $_POST['action'] ?? '';

    if (!hash_equals($_SESSION['csrf'], (string) ($_POST['csrf'] ?? ''))) {
        $errors[] = 'Your session expired. Please try again.';
    }

    if ($action === 'create') {
        $groupName = trim($_POST['group_name'] ?? '');
        $old['group_name'] = $groupName;

        $nameLength = mb_strlen($groupName);
        if ($nameLength < 3 || $nameLength > 50) {
            $errors[] = 'Group name must be 3 to 50 characters.';
        }

        if (!$errors) {
            $newGroupId = null;

            // Collisions are very unlikely (31^6, about 887 million possible codes), but
            // retry a few times on a duplicate-key error rather than failing the user.
            for ($attempt = 0; $attempt < 5 && $newGroupId === null; $attempt++) {
                $joinCode = generateJoinCode();
                try {
                    $pdo->beginTransaction();

                    $insertGroup = $pdo->prepare(
                        'INSERT INTO watch_groups (name, join_code, owner_id) VALUES (?, ?, ?)'
                    );
                    $insertGroup->execute([$groupName, $joinCode, $currentUserId]);
                    $newGroupId = (int) $pdo->lastInsertId();

                    $insertMember = $pdo->prepare(
                        'INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)'
                    );
                    $insertMember->execute([$newGroupId, $currentUserId, 'owner']);

                    $pdo->commit();
                } catch (PDOException $ex) {
                    if ($pdo->inTransaction()) {
                        $pdo->rollBack();
                    }
                    $newGroupId = null;
                    if ($ex->getCode() !== '23000') {
                        error_log('groups.php create: ' . $ex->getMessage());
                        $errors[] = 'Sorry, something went wrong while creating the group. Please try again.';
                        break;
                    }
                    // else: duplicate join_code, loop again with a freshly generated one
                }
            }

            if (!$errors && $newGroupId === null) {
                $errors[] = 'Sorry, something went wrong while creating the group. Please try again.';
            }

            if (!$errors) {
                $_SESSION['csrf'] = bin2hex(random_bytes(16));
                flash('Group "' . $groupName . '" created. Share join code ' . $joinCode . ' with your friends.');
                header('Location: groups.php');
                exit;
            }
        }
    } elseif ($action === 'join') {
        $joinCode = strtoupper(trim($_POST['join_code'] ?? ''));
        $old['join_code'] = $joinCode;

        if ($joinCode === '') {
            $errors[] = 'Please enter a join code.';
        } elseif (!isJoinCodeShaped($joinCode)) {
            // Checked before the database, so a typo like this never counts as a failed attempt.
            $errors[] = 'A join code is 6 letters and numbers, like K7QM4X.';
        }

        // Guessing limit: at most JOIN_ATTEMPT_LIMIT failed codes per user in the
        // last JOIN_ATTEMPT_WINDOW_MINUTES minutes. While over it, even a correct
        // code is refused without being looked up.
        if (!$errors) {
            $pdo->prepare(
                'DELETE FROM join_attempts WHERE user_id = ? AND attempted_at < NOW() - INTERVAL ? MINUTE'
            )->execute([$currentUserId, JOIN_ATTEMPT_WINDOW_MINUTES]);

            $countFails = $pdo->prepare('SELECT COUNT(*) FROM join_attempts WHERE user_id = ?');
            $countFails->execute([$currentUserId]);
            if ((int) $countFails->fetchColumn() >= JOIN_ATTEMPT_LIMIT) {
                $errors[] = 'Too many attempts, try again in a few minutes.';
            }
        }

        if (!$errors) {
            $find = $pdo->prepare('SELECT group_id, name FROM watch_groups WHERE join_code = ?');
            $find->execute([$joinCode]);
            $found = $find->fetch();

            if (!$found) {
                // Remember the failure (for the limit above).
                $pdo->prepare('INSERT INTO join_attempts (user_id) VALUES (?)')->execute([$currentUserId]);
                // Same wording whatever the reason: it never says whether a group exists.
                $errors[] = "That join code didn't work. Check it with the person who shared it.";
            } else {
                $groupId = (int) $found['group_id'];

                try {
                    $pdo->beginTransaction();

                    // FOR UPDATE locks this group's row until commit. Someone else joining
                    // (or leaving) at the same moment waits here, so two people can't both
                    // count 19 members and both take the last place.
                    $lock = $pdo->prepare('SELECT join_code FROM watch_groups WHERE group_id = ? FOR UPDATE');
                    $lock->execute([$groupId]);
                    $currentCode = $lock->fetchColumn();

                    $count = $pdo->prepare(
                        'SELECT COUNT(*) AS members, COALESCE(SUM(user_id = ?), 0) AS mine
                           FROM group_members WHERE group_id = ?'
                    );
                    $count->execute([$currentUserId, $groupId]);
                    $current = $count->fetch();

                    if ($currentCode !== $joinCode) {
                        // The group was deleted, or got a new code, a split second ago.
                        $errors[] = "That join code didn't work. Check it with the person who shared it.";
                    } elseif ((int) $current['mine'] > 0) {
                        $errors[] = "You're already a member of that group.";
                    } elseif ((int) $current['members'] >= MAX_GROUP_MEMBERS) {
                        $errors[] = 'This group is full. A group can have at most ' . MAX_GROUP_MEMBERS . ' members.';
                    } else {
                        $pdo->prepare(
                            'INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)'
                        )->execute([$groupId, $currentUserId, 'member']);
                    }
                    $pdo->commit();
                } catch (PDOException $ex) {
                    if ($pdo->inTransaction()) {
                        $pdo->rollBack();
                    }
                    error_log('groups.php join: ' . $ex->getMessage());
                    $errors[] = 'Sorry, something went wrong while joining the group. Please try again.';
                }

                if (!$errors) {
                    $_SESSION['csrf'] = bin2hex(random_bytes(16));
                    flash('You joined ' . $found['name'] . '.');
                    header('Location: groups.php');
                    exit;
                }
            }
        }
    } else {
        $errors[] = 'Unknown form submission.';
    }
}

// The groups I belong to, with my role in each.
$stmt = $pdo->prepare(
    'SELECT g.group_id, g.name, g.join_code, gm.role
       FROM watch_groups g
       JOIN group_members gm ON gm.group_id = g.group_id
      WHERE gm.user_id = ?
      ORDER BY g.name'
);
$stmt->execute([$currentUserId]);
$myGroups = $stmt->fetchAll();

// last_group is a convenience only - validate it as an integer and check it
// against the groups I actually belong to (already loaded above) before
// using it for anything. A tampered or stale cookie is simply ignored.
$continueGroup = null;
$lastGroupId = filter_var($_COOKIE['last_group'] ?? null, FILTER_VALIDATE_INT);
if ($lastGroupId !== false && $lastGroupId !== null) {
    foreach ($myGroups as $group) {
        if ((int) $group['group_id'] === $lastGroupId) {
            $continueGroup = $group;
            break;
        }
    }
}

// Notices after create/join (and "no access" / "session expired" from other
// pages) arrive as a one-time flash, shown by header.php. Nothing in the URL,
// so there is no id to change to peek at another group's code.

include 'header.php';
?>
<section class="page">
  <div class="wrap narrow">
    <h1>Your groups</h1>
    <p>Create a group for your friends, or join one with a code they share with you.</p>

    <?php if ($continueGroup): ?>
      <p><a href="group.php?id=<?php echo (int) $continueGroup['group_id']; ?>">Continue where you left off: <?php echo e($continueGroup['name']); ?></a></p>
    <?php endif; ?>

    <?php if ($errors): ?>
      <div class="error-box" role="alert">
        <p><strong>Please fix the following:</strong></p>
        <ul>
          <?php foreach ($errors as $error): ?>
            <li><?php echo e($error); ?></li>
          <?php endforeach; ?>
        </ul>
      </div>
    <?php endif; ?>

    <?php if (!$myGroups): ?>
      <p class="empty-state">You're not in any groups yet. Create one below, or join with a code a friend shared.</p>
    <?php else: ?>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Group</th>
              <th>Your role</th>
              <th>Join code</th>
              <th>Queue</th>
            </tr>
          </thead>
          <tbody>
            <?php foreach ($myGroups as $group): ?>
              <tr>
                <td><strong><?php echo e($group['name']); ?></strong></td>
                <td>
                  <span class="badge <?php echo ($group['role'] === 'member') ? 'badge-watched' : ''; ?>">
                    <?php echo e(ucfirst($group['role'])); ?>
                  </span>
                </td>
                <td><?php echo e($group['join_code']); ?></td>
                <td><a href="group.php?id=<?php echo (int) $group['group_id']; ?>">Open</a></td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    <?php endif; ?>

    <h2>Create a group</h2>
    <form action="groups.php" method="post" class="form">
      <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">
      <input type="hidden" name="action" value="create">

      <label for="group_name">Group name</label>
      <input type="text" id="group_name" name="group_name" minlength="3" maxlength="50" required
             value="<?php echo e($old['group_name']); ?>">

      <input class="btn" type="submit" value="Create group">
    </form>

    <h2>Join a group</h2>
    <form action="groups.php" method="post" class="form">
      <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">
      <input type="hidden" name="action" value="join">

      <label for="join_code">Join code</label>
      <input type="text" id="join_code" name="join_code" maxlength="12" required autocomplete="off" placeholder="K7QM4X"
             value="<?php echo e($old['join_code']); ?>">

      <input class="btn" type="submit" value="Join group">
    </form>
  </div>
</section>
<?php include 'footer.php'; ?>
