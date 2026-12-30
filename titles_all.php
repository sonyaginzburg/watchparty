<?php
require 'auth.php';
require 'db.php';

// "My titles": every title on a list (queued or watched) of a group I'm in, each
// listed ONCE, A-Z. Every part of it starts from my own memberships, so a title,
// genre or service that only another group has is never read. If my groups chose
// different genres or services for a title, all of them are listed.
$stmt = $pdo->prepare(
    "SELECT t.title_id, t.name AS title_name, t.media_type, t.release_year,
            GROUP_CONCAT(DISTINCT ge.name ORDER BY ge.name SEPARATOR ', ') AS genre_name,
            GROUP_CONCAT(DISTINCT s.name ORDER BY s.name SEPARATOR ', ') AS services
       FROM group_members gm
       JOIN group_titles gt ON gt.group_id = gm.group_id
       JOIN titles t ON t.title_id = gt.title_id
       LEFT JOIN genres ge ON ge.genre_id = gt.genre_id
       LEFT JOIN group_title_services ts ON ts.group_title_id = gt.group_title_id
       LEFT JOIN streaming_services s ON s.service_id = ts.service_id
      WHERE gm.user_id = ?
      GROUP BY t.title_id, t.name, t.media_type, t.release_year
      ORDER BY t.name, t.release_year, t.title_id"
);
$stmt->execute([$currentUserId]);
$rows = $stmt->fetchAll();

// Which of my groups have each title (the "Your groups" column).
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
    <h1>My titles</h1>

    <?php if (!$rows): ?>
      <p class="empty-state">No titles in your groups yet. <a href="search.php">Add a title</a></p>
    <?php else: ?>
      <p>Every title in your groups, queued or watched (<?php echo count($rows); ?> so far).</p>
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
                  <ul class="title-groups" role="list">
                    <?php foreach ($myGroupsByTitle[$row['title_id']] ?? [] as $group): ?>
                      <li><a href="group.php?id=<?php echo (int) $group['group_id']; ?>"><?php echo e($group['name']); ?></a> <span><i>&middot;</i> <?php echo ($group['status'] === 'watched') ? 'Watched' : 'Queued'; ?></span></li>
                    <?php endforeach; ?>
                  </ul>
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
