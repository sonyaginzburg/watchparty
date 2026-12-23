<?php
require 'auth.php';
require 'db.php';

// Every title that has been added to at least one group's list (queued or
// watched), each listed ONCE, A-Z. Only facts about the title itself are shown:
// never which group has it, who added it, or their note, because this page
// is visible to every member, including people who are not in those groups.
$rows = $pdo->query(
    "SELECT t.name AS title_name, t.media_type, t.release_year,
            ge.name AS genre_name,
            (SELECT GROUP_CONCAT(s.name ORDER BY s.name SEPARATOR ', ')
               FROM title_services ts
               JOIN streaming_services s ON s.service_id = ts.service_id
              WHERE ts.title_id = t.title_id) AS services
       FROM titles t
       LEFT JOIN genres ge ON ge.genre_id = t.genre_id
      WHERE t.title_id IN (SELECT gt.title_id FROM group_titles gt)
      ORDER BY t.name, t.release_year, t.title_id"
)->fetchAll();

include 'header.php';
?>
<section class="page">
  <div class="wrap">
    <h1>All titles</h1>
    <p>Every title added to a group on WatchParty (<?php echo count($rows); ?> so far).</p>

    <?php if (!$rows): ?>
      <p>Nothing has been added yet. <a href="search.php">Find a title to add.</a></p>
    <?php else: ?>
      <div class="table-scroll">
        <table class="data-table titles-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Type</th>
              <th>Year</th>
              <th>Genre</th>
              <th>Streaming on</th>
            </tr>
          </thead>
          <tbody>
            <?php foreach ($rows as $row): ?>
              <tr>
                <td><strong><?php echo e($row['title_name']); ?></strong></td>
                <td><?php echo ($row['media_type'] === 'show') ? 'TV show' : 'Movie'; ?></td>
                <td><?php echo $row['release_year'] ? e($row['release_year']) : '-'; ?></td>
                <td><?php echo $row['genre_name'] ? e($row['genre_name']) : '-'; ?></td>
                <td><?php echo $row['services'] ? e($row['services']) : '-'; ?></td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    <?php endif; ?>
  </div>
</section>
<?php include 'footer.php'; ?>
