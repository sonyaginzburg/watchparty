<?php
// Marks the menu link for the page being shown (style.css underlines it in gold).
// $also lists pages without a link of their own that belong under this one.
function navCurrent($file, $also = []) {
    $here = basename($_SERVER['SCRIPT_NAME']);
    if ($here === $file) { return ' aria-current="page"'; }
    return in_array($here, $also, true) ? ' aria-current="true"' : '';
}

// My groups, for the Groups drop-down. Only when logged in, so visitors' pages never
// open the database. (require_once: most pages have already loaded db.php.) The names
// start with "menu" so they can't overwrite a page's own $group or $stmt.
$menuGroups = [];
if (!empty($_SESSION['LoggedIn']) && !empty($_SESSION['user_id'])) {
    require_once 'db.php';
    $menuStmt = $pdo->prepare(
        'SELECT g.group_id, g.name
           FROM watch_groups g
           JOIN group_members gm ON gm.group_id = g.group_id
          WHERE gm.user_id = ?
          ORDER BY g.name, g.group_id'
    );
    $menuStmt->execute([(int) $_SESSION['user_id']]);
    $menuGroups = $menuStmt->fetchAll();
}
?>
<nav class="site-nav" aria-label="Main">
  <ul id="navigation" class="slimmenu">
    <li><a href="index.php"<?php echo navCurrent('index.php'); ?>>Home</a></li>
    <?php if (!empty($_SESSION['LoggedIn'])): ?>
      <li><a href="groups.php"<?php echo navCurrent('groups.php', ['group.php']); ?>>Groups</a>
        <ul class="menu-groups">
          <?php foreach ($menuGroups as $menuGroup): ?>
            <li><a href="group.php?id=<?php echo (int) $menuGroup['group_id']; ?>"><?php echo htmlspecialchars($menuGroup['name'], ENT_QUOTES, 'UTF-8'); ?></a></li>
          <?php endforeach; ?>
          <li<?php echo $menuGroups ? ' class="menu-break"' : ''; ?>><a href="groups.php"<?php echo navCurrent('groups.php'); ?>>All groups</a></li>
          <li><a href="groups.php#join-or-create">Join or create a group</a></li>
        </ul>
      </li>
      <li><a href="titles_all.php"<?php echo navCurrent('titles_all.php', ['search.php', 'add_title.php', 'add_title_confirm.php']); ?>>Titles</a>
        <ul>
          <li><a href="search.php"<?php echo navCurrent('search.php'); ?>>Find a title</a></li>
          <li><a href="titles_all.php"<?php echo navCurrent('titles_all.php'); ?>>All titles</a></li>
        </ul>
      </li>
      <li><a href="logout.php">Log out (<?php echo htmlspecialchars($_SESSION['username'] ?? '', ENT_QUOTES, 'UTF-8'); ?>)</a></li>
    <?php else: ?>
      <li><a href="login.php"<?php echo navCurrent('login.php'); ?>>Log in</a></li>
    <?php endif; ?>
  </ul>
</nav>
