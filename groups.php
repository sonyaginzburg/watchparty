<?php
require 'auth.php';
require 'db.php';

// Letters and digits only, with 0/O/1/I left out so a join code is never
// ambiguous when someone reads it out loud or copies it by hand.
const JOIN_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateJoinCode() {
    $code = '';
    $max  = strlen(JOIN_CODE_ALPHABET) - 1;
    for ($i = 0; $i < 8; $i++) {
        $code .= JOIN_CODE_ALPHABET[random_int(0, $max)];
    }
    return $code;
}

if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(16));
}

$errors = [];
$old = ['group_name' => '', 'join_code' => ''];

// group.php sends you back here (never revealing whether the group id was
// bad or just not yours) when you try to open a group you don't belong to.
if ($_SERVER['REQUEST_METHOD'] !== 'POST' && isset($_GET['denied'])) {
    $errors[] = "You don't have access to that group.";
}

// vote.php sends you back here on a stale/expired CSRF token.
$expired = ($_SERVER['REQUEST_METHOD'] !== 'POST' && isset($_GET['expired']));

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

            // Collisions are astronomically unlikely (32^8 possible codes), but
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
                header('Location: groups.php?created=' . $newGroupId);
                exit;
            }
        }
    } elseif ($action === 'join') {
        $joinCode = strtoupper(trim($_POST['join_code'] ?? ''));
        $old['join_code'] = $joinCode;

        if ($joinCode === '') {
            $errors[] = 'Please enter a join code.';
        }

        if (!$errors) {
            $find = $pdo->prepare('SELECT group_id FROM watch_groups WHERE join_code = ?');
            $find->execute([$joinCode]);
            $found = $find->fetch();

            if (!$found) {
                $errors[] = 'No group found with that code.';
            } else {
                $groupId = (int) $found['group_id'];

                $checkMember = $pdo->prepare(
                    'SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?'
                );
                $checkMember->execute([$groupId, $currentUserId]);

                if ($checkMember->fetchColumn()) {
                    $errors[] = "You're already a member of that group.";
                } else {
                    try {
                        $pdo->prepare(
                            'INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)'
                        )->execute([$groupId, $currentUserId, 'member']);

                        $_SESSION['csrf'] = bin2hex(random_bytes(16));
                        header('Location: groups.php?joined=' . $groupId);
                        exit;
                    } catch (PDOException $ex) {
                        error_log('groups.php join: ' . $ex->getMessage());
                        $errors[] = 'Sorry, something went wrong while joining the group. Please try again.';
                    }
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

// After create/join we redirect here with ?created= or ?joined=<group_id>.
// Only show the notice (and the join code) if that id is one of MY groups -
// otherwise changing the number in the URL could leak another group's code.
$notice = null;
$noticeGroup = null;
if (isset($_GET['created']) || isset($_GET['joined'])) {
    $noticeGroupId = (int) ($_GET['created'] ?? $_GET['joined']);
    foreach ($myGroups as $group) {
        if ((int) $group['group_id'] === $noticeGroupId) {
            $notice = isset($_GET['created']) ? 'created' : 'joined';
            $noticeGroup = $group;
            break;
        }
    }
}

include 'header.php';
?>
<section class="page">
  <div class="wrap narrow">
    <h1>Your groups</h1>
    <p>Create a group for your friends, or join one with a code they share with you.</p>

    <?php if ($notice === 'created' && $noticeGroup): ?>
      <div class="notice notice-success" role="status">
        <p>Group "<?php echo e($noticeGroup['name']); ?>" created! Share join code
           <strong><?php echo e($noticeGroup['join_code']); ?></strong> with your friends.</p>
      </div>
    <?php elseif ($notice === 'joined' && $noticeGroup): ?>
      <div class="notice notice-success" role="status">
        <p>You joined "<?php echo e($noticeGroup['name']); ?>"!</p>
      </div>
    <?php endif; ?>

    <?php if ($expired): ?>
      <div class="notice notice-warn" role="status">
        <p>Your session expired. Please try again.</p>
      </div>
    <?php endif; ?>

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
      <p>You are not in any groups yet.</p>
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
      <input type="text" id="join_code" name="join_code" maxlength="12" required
             value="<?php echo e($old['join_code']); ?>">

      <input class="btn" type="submit" value="Join group">
    </form>
  </div>
</section>
<?php include 'footer.php'; ?>
