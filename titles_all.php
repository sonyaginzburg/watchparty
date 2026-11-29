<?php
require 'auth.php';
require 'db.php';

// Every row in group_titles (the table the form saves to), with the details
// from the related tables filled in. Newest first.
$rows = $pdo->query(
    "SELECT gt.group_title_id, gt.reason, gt.status, gt.added_at,
            g.name AS group_name, t.name AS title_name, t.media_type, t.release_year,
            ge.name AS genre_name, u.username AS added_by_name,
            (SELECT GROUP_CONCAT(s.name ORDER BY s.name SEPARATOR ', ')
               FROM title_services ts
               JOIN streaming_services s ON s.service_id = ts.service_id
              WHERE ts.title_id = t.title_id) AS services
       FROM group_titles gt
       JOIN watch_groups g ON g.group_id = gt.group_id
       JOIN titles t       ON t.title_id = gt.title_id
       LEFT JOIN genres ge ON ge.genre_id = t.genre_id
       JOIN users u        ON u.user_id = gt.added_by
      ORDER BY gt.added_at DESC"
)->fetchAll();

include 'header.php';
?>
<section class="page">
  <div class="wrap">
    <h1>All titles</h1>
    <p>Every title that has been added to a group's list (<?php echo count($rows); ?> so far).</p>

    <?php if (!$rows): ?>
      <p>Nothing has been added yet. <a href="add_title.php">Add the first title.</a></p>
    <?php else: ?>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Group</th>
              <th>Title</th>
              <th>Type</th>
              <th>Year</th>
              <th>Genre</th>
              <th>Streaming on</th>
              <th>Why watch it</th>
              <th>Status</th>
              <th>Added by</th>
              <th>Added on</th>
            </tr>
          </thead>
          <tbody>
            <?php foreach ($rows as $row): ?>
              <tr>
                <td><?php echo (int) $row['group_title_id']; ?></td>
                <td><?php echo e($row['group_name']); ?></td>
                <td><strong><?php echo e($row['title_name']); ?></strong></td>
                <td><?php echo ($row['media_type'] === 'show') ? 'TV show' : 'Movie'; ?></td>
                <td><?php echo $row['release_year'] ? e($row['release_year']) : '-'; ?></td>
                <td><?php echo $row['genre_name'] ? e($row['genre_name']) : '-'; ?></td>
                <td><?php echo $row['services'] ? e($row['services']) : '-'; ?></td>
                <td><?php echo $row['reason'] ? e($row['reason']) : '-'; ?></td>
                <td>
                  <span class="badge <?php echo ($row['status'] === 'watched') ? 'badge-watched' : ''; ?>">
                    <?php echo e(ucfirst($row['status'])); ?>
                  </span>
                </td>
                <td><?php echo e($row['added_by_name']); ?></td>
                <td><?php echo e(date('M j, Y g:i A', strtotime($row['added_at']))); ?></td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    <?php endif; ?>
  </div>
</section>
<?php include 'footer.php'; ?>