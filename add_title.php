<?php
require 'auth.php';
require 'db.php';

// Reads one text value from the form safely (always returns a trimmed string).
function postText($key) {
    $value = $_POST[$key] ?? '';
    return is_string($value) ? trim($value) : '';
}

$errors = [];
$old = [   // what to show in the form (starts empty, refills after an error)
    'group_id' => '', 'media_type' => 'movie', 'name' => '', 'release_year' => '',
    'genre_id' => '', 'services' => [], 'reason' => '',
];

// Fill the drop-downs and checkboxes from the database.
$genres   = $pdo->query('SELECT genre_id, name FROM genres ORDER BY name')->fetchAll();
$services = $pdo->query('SELECT service_id, name FROM streaming_services ORDER BY name')->fetchAll();

// Only the groups this person belongs to.
$stmt = $pdo->prepare(
    'SELECT g.group_id, g.name
       FROM watch_groups g
       JOIN group_members m ON m.group_id = g.group_id
      WHERE m.user_id = ?
      ORDER BY g.name'
);
$stmt->execute([$currentUserId]);
$groups = $stmt->fetchAll();

$validGroupIds = array_map('strval', array_column($groups, 'group_id'));

// Preselect a group: prefer ?group=, fall back to the last_group cookie.
// Both are just convenience - only used if I'm actually a member of that
// group (same check either way), otherwise silently ignored. A POST below
// always overwrites this with whatever was actually submitted.
$preselectGroupId = filter_input(INPUT_GET, 'group', FILTER_VALIDATE_INT);
if ($preselectGroupId === false || $preselectGroupId === null
    || !in_array((string) $preselectGroupId, $validGroupIds, true)) {
    $preselectGroupId = filter_var($_COOKIE['last_group'] ?? null, FILTER_VALIDATE_INT);
    if ($preselectGroupId === false || $preselectGroupId === null
        || !in_array((string) $preselectGroupId, $validGroupIds, true)) {
        $preselectGroupId = null;
    }
}
if ($preselectGroupId !== null) {
    $old['group_id'] = (string) $preselectGroupId;
}

// A secret token that proves the form came from our own page.
if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(16));
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $old['group_id']     = postText('group_id');
    $old['media_type']   = postText('media_type');
    $old['name']         = postText('name');
    $old['release_year'] = postText('release_year');
    $old['genre_id']     = postText('genre_id');
    $old['reason']       = postText('reason');

    // ---------- Validation ----------
    if (!hash_equals($_SESSION['csrf'], postText('csrf'))) {
        $errors[] = 'Your session expired. Please try again.';
    }

    if (!in_array($old['group_id'], $validGroupIds, true)) {
        $errors[] = 'Please choose one of your groups.';
    }

    if (!in_array($old['media_type'], ['movie', 'show'], true)) {
        $errors[] = 'Please choose Movie or TV show.';
    }

    $nameLength = mb_strlen($old['name']);
    if ($nameLength < 1) {
        $errors[] = 'Please enter the title.';
    } elseif ($nameLength > 200) {
        $errors[] = 'The title must be 200 characters or fewer.';
    }

    $year = null;   // the year is optional
    if ($old['release_year'] !== '') {
        $latestYear = (int) date('Y') + 5;
        if (!ctype_digit($old['release_year']) || (int) $old['release_year'] < 1888 || (int) $old['release_year'] > $latestYear) {
            $errors[] = 'The release year must be a number between 1888 and ' . $latestYear . '.';
        } else {
            $year = (int) $old['release_year'];
        }
    }

    $validGenreIds = array_map('strval', array_column($genres, 'genre_id'));
    if (!in_array($old['genre_id'], $validGenreIds, true)) {
        $errors[] = 'Please choose a genre.';
    }

    $validServiceIds  = array_map('strval', array_column($services, 'service_id'));
    $selectedServices = [];
    $postedServices   = $_POST['services'] ?? [];
    if (is_array($postedServices)) {
        foreach ($postedServices as $serviceId) {
            if (is_string($serviceId) && in_array($serviceId, $validServiceIds, true)) {
                $selectedServices[] = (int) $serviceId;
            } else {
                $errors[] = 'One of the streaming services was not valid.';
                break;
            }
        }
    }
    $old['services'] = $selectedServices;

    if (mb_strlen($old['reason']) > 500) {
        $errors[] = 'The note must be 500 characters or fewer.';
    }

    // ---------- Save ----------
    if (!$errors) {
        try {
            $pdo->beginTransaction();

                        // 1. Find this title in the catalog (typed-in titles have no TMDB id), or add it.
            //    Same name and type counts as the same title, unless BOTH entries have a year and the
            //    years differ (that is how a remake, like Dune 1984 and Dune 2021, stays a separate title).
            $find = $pdo->prepare(
                'SELECT title_id, release_year FROM titles
                  WHERE tmdb_id IS NULL AND media_type = ? AND name = ?
                    AND (release_year IS NULL OR ? IS NULL OR release_year = ?)
                  ORDER BY (release_year IS NULL), title_id
                  LIMIT 1'
            );
            $find->execute([$old['media_type'], $old['name'], $year, $year]);
            $existing = $find->fetch();

            if ($existing) {
                $titleId = (int) $existing['title_id'];
                // The catalog entry had no year and this person knows it, so fill it in.
                if ($existing['release_year'] === null && $year !== null) {
                    $pdo->prepare('UPDATE titles SET release_year = ? WHERE title_id = ?')
                        ->execute([$year, $titleId]);
                }
            } else {
                $insertTitle = $pdo->prepare(
                    'INSERT INTO titles (media_type, name, release_year, genre_id) VALUES (?, ?, ?, ?)'
                );
                $insertTitle->execute([$old['media_type'], $old['name'], $year, (int) $old['genre_id']]);
                $titleId = (int) $pdo->lastInsertId();
            }

            // 2. Is it already on this group's list?
            $check = $pdo->prepare('SELECT 1 FROM group_titles WHERE group_id = ? AND title_id = ?');
            $check->execute([(int) $old['group_id'], $titleId]);

            if ($check->fetchColumn()) {
                $pdo->rollBack();
                $errors[] = 'That title is already on this group\'s list.';
            } else {
                // 3. Add it to the group's list.
                $reason = ($old['reason'] === '') ? null : $old['reason'];
                $addToList = $pdo->prepare(
                    'INSERT INTO group_titles (group_id, title_id, added_by, reason) VALUES (?, ?, ?, ?)'
                );
                $addToList->execute([(int) $old['group_id'], $titleId, $currentUserId, $reason]);
                $groupTitleId = (int) $pdo->lastInsertId();

                // 4. Link the title to the streaming services that were ticked.
                $link = $pdo->prepare('INSERT IGNORE INTO title_services (title_id, service_id) VALUES (?, ?)');
                foreach ($selectedServices as $serviceId) {
                    $link->execute([$titleId, $serviceId]);
                }

                $pdo->commit();

                // Send the person to the confirmation page (so a refresh can't save it twice).
                header('Location: add_title_confirm.php?id=' . $groupTitleId);
                exit;
            }
        } catch (PDOException $ex) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            error_log('add_title.php: ' . $ex->getMessage());
            $errors[] = 'Sorry, something went wrong while saving. Please try again.';
        }
    }
}

include 'header.php';
?>
<section class="page">
  <div class="wrap narrow">
    <h1>Add a title</h1>
    <p>Add a movie or show to one of your group's lists.</p>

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

    <?php if (!$groups): ?>
      <p>You are not in any groups yet, so there is no list to add to.</p>
    <?php else: ?>
    <form action="add_title.php" method="post" class="form">
      <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">

      <label for="group_id">Group</label>
      <select id="group_id" name="group_id" required>
        <option value="">Choose a group</option>
        <?php foreach ($groups as $group): ?>
          <option value="<?php echo (int) $group['group_id']; ?>"
            <?php echo ((string) $group['group_id'] === $old['group_id']) ? 'selected' : ''; ?>>
            <?php echo e($group['name']); ?>
          </option>
        <?php endforeach; ?>
      </select>

      <fieldset class="choice-group">
        <legend>Type</legend>
        <label class="choice">
          <input type="radio" name="media_type" value="movie" <?php echo ($old['media_type'] === 'movie') ? 'checked' : ''; ?>> Movie
        </label>
        <label class="choice">
          <input type="radio" name="media_type" value="show" <?php echo ($old['media_type'] === 'show') ? 'checked' : ''; ?>> TV show
        </label>
      </fieldset>

      <label for="name">Title</label>
      <input type="text" id="name" name="name" maxlength="200" required value="<?php echo e($old['name']); ?>">

      <label for="release_year">Release year (optional)</label>
      <input type="number" id="release_year" name="release_year" min="1888" max="<?php echo (int) date('Y') + 5; ?>" value="<?php echo e($old['release_year']); ?>">
      
      <label for="genre_id">Genre</label>
      <select id="genre_id" name="genre_id" required>
        <option value="">Choose a genre</option>
        <?php foreach ($genres as $genre): ?>
          <option value="<?php echo (int) $genre['genre_id']; ?>"
            <?php echo ((string) $genre['genre_id'] === $old['genre_id']) ? 'selected' : ''; ?>>
            <?php echo e($genre['name']); ?>
          </option>
        <?php endforeach; ?>
      </select>

      <fieldset class="choice-group">
        <legend>Where can you watch it? (optional)</legend>
        <?php foreach ($services as $service): ?>
          <label class="choice">
            <input type="checkbox" name="services[]" value="<?php echo (int) $service['service_id']; ?>"
              <?php echo in_array((int) $service['service_id'], $old['services'], true) ? 'checked' : ''; ?>>
            <?php echo e($service['name']); ?>
          </label>
        <?php endforeach; ?>
      </fieldset>

      <label for="reason">Why should we watch it? (optional)</label>
      <textarea id="reason" name="reason" rows="4" maxlength="500"><?php echo e($old['reason']); ?></textarea>

      <input class="btn" type="submit" value="Add to the list">
    </form>
    <?php endif; ?>
  </div>
</section>
<?php include 'footer.php'; ?>