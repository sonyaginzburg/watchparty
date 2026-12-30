<?php
require 'auth.php';
require 'db.php';

// Every title that has been added to at least one group's list (queued or
// watched), each listed ONCE, A-Z. This page is visible to every member, so this
// query returns only facts about the title itself: never which group has it, who
// added it, or their note. My own groups come from a second query below.
$rows = $pdo->query(
    "SELECT t.title_id, t.name AS title_name, t.media_type, t.release_year,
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

// Which of MY groups have each title. It starts from my own memberships, so nothing
// about any other group (name, id or how many) is ever read here.
$myGroupsByTitle = [];
$stmt = $pdo->prepare(
    'SELECT gt.title_id, gt.status, g.group_id, g.name
       FROM group_members gm
       JOIN watch_groups g ON g.group_id = gm.group_id
       JOIN group_titles gt ON gt.group_id = gm.group_id
      WHERE gm.user_id = ?
      ORDER BY g.name, g.group_id'
);
$stmt->execute([$currentUserId]);
foreach ($stmt as $row) {
    $myGroupsByTitle[$row['title_id']][] = $row;
}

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
              <th>Your groups</th>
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
                <td>
                  <?php $inGroups = $myGroupsByTitle[$row['title_id']] ?? []; ?>
                  <?php if (!$inGroups): ?>-<?php else: ?>
                    <ul class="title-groups" role="list">
                      <?php foreach ($inGroups as $group): ?>
                        <li><a href="group.php?id=<?php echo (int) $group['group_id']; ?>"><?php echo e($group['name']); ?></a> <span><i>&middot;</i> <?php echo ($group['status'] === 'watched') ? 'Watched' : 'Queued'; ?></span></li>
                      <?php endforeach; ?>
                    </ul>
                  <?php endif; ?>
                </td>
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
