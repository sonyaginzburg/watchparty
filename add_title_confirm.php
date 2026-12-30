<?php
require 'auth.php';
require 'db.php';

$id  = filter_input(INPUT_GET, 'id', FILTER_VALIDATE_INT);
$row = false;

if ($id) {
    // Read the saved entry back from the database.
    // The join on group_members means people can only see entries from their own groups.
    $stmt = $pdo->prepare(
        "SELECT gt.reason, gt.added_at,
                g.group_id, g.name AS group_name, t.name AS title_name, t.media_type, t.release_year, t.poster_path,
                ge.name AS genre_name, u.username AS added_by_name,
                (SELECT GROUP_CONCAT(s.name ORDER BY s.name SEPARATOR ', ')
                   FROM group_title_services ts
                   JOIN streaming_services s ON s.service_id = ts.service_id
                  WHERE ts.group_title_id = gt.group_title_id) AS services
           FROM group_titles gt
           JOIN watch_groups g   ON g.group_id = gt.group_id
           JOIN group_members m  ON m.group_id = gt.group_id AND m.user_id = ?
           JOIN titles t         ON t.title_id = gt.title_id
           LEFT JOIN genres ge   ON ge.genre_id = gt.genre_id
           JOIN users u          ON u.user_id = gt.added_by
          WHERE gt.group_title_id = ?"
    );
    $stmt->execute([$currentUserId, $id]);
    $row = $stmt->fetch();
}

include 'header.php';
?>
<section class="page">
  <div class="wrap narrow">
    <?php if ($row): ?>
      <?php /* "Added X to <group>." arrives as a one-time flash above this heading. */ ?>
      <h1>Thanks, <?php echo e($currentUsername); ?>!</h1>
      <p class="lede">Here is what we saved:</p>

      <?php if ($row['poster_path']): ?>
        <img class="confirm-poster" src="https://image.tmdb.org/t/p/w342<?php echo e($row['poster_path']); ?>" alt="">
      <?php endif; ?>

      <dl class="summary">
        <dt>Group</dt>
        <dd><?php echo e($row['group_name']); ?></dd>

        <dt>Title</dt>
        <dd><?php echo e($row['title_name']); ?></dd>

        <dt>Type</dt>
        <dd><?php echo ($row['media_type'] === 'show') ? 'TV show' : 'Movie'; ?></dd>

        <dt>Release year</dt>
        <dd><?php echo $row['release_year'] ? e($row['release_year']) : 'Not given'; ?></dd>

        <dt>Genre</dt>
        <dd><?php echo $row['genre_name'] ? e($row['genre_name']) : 'Not set'; ?></dd>

        <dt>Streaming on</dt>
        <dd><?php echo $row['services'] ? e($row['services']) : 'None selected'; ?></dd>

        <dt>Why watch it</dt>
        <dd><?php echo $row['reason'] ? e($row['reason']) : 'No note'; ?></dd>

        <dt>Added by</dt>
        <dd><?php echo e($row['added_by_name']); ?></dd>

        <dt>Added on</dt>
        <dd><?php echo e(date('M j, Y g:i A', strtotime($row['added_at']))); ?></dd>
      </dl>

      <div class="actions">
        <a class="btn" href="group.php?id=<?php echo (int) $row['group_id']; ?>">Back to the queue</a>
        <a class="btn" href="search.php?group=<?php echo (int) $row['group_id']; ?>">Add another title</a>
        <a class="btn btn-ghost" href="titles_all.php">See my titles</a>
      </div>
    <?php else: ?>
      <h1>Not found</h1>
      <p class="error">We could not find that entry.</p>
      <p><a class="btn" href="add_title.php">Back to the form</a></p>
    <?php endif; ?>
  </div>
</section>
<?php include 'footer.php'; ?>