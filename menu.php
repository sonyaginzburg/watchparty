<?php
// Marks the menu link for the page being shown (style.css underlines it in gold).
// $also lists pages without a link of their own that belong under this one.
function navCurrent($file, $also = []) {
    $here = basename($_SERVER['SCRIPT_NAME']);
    if ($here === $file) { return ' aria-current="page"'; }
    return in_array($here, $also, true) ? ' aria-current="true"' : '';
}
?>
<nav class="site-nav" aria-label="Main">
  <ul id="navigation" class="slimmenu">
    <li><a href="index.php"<?php echo navCurrent('index.php'); ?>>Home</a></li>
    <?php if (!empty($_SESSION['LoggedIn'])): ?>
      <li><a href="groups.php"<?php echo navCurrent('groups.php', ['group.php']); ?>>Groups</a></li>
      <li><a href="titles_all.php"<?php echo navCurrent('titles_all.php', ['search.php', 'add_title.php', 'add_title_confirm.php']); ?>>Titles</a>
        <ul>
          <li><a href="search.php"<?php echo navCurrent('search.php'); ?>>Find a title</a></li>
          <li><a href="titles_all.php"<?php echo navCurrent('titles_all.php'); ?>>All titles</a></li>
        </ul>
      </li>
      <li><a href="content.php"<?php echo navCurrent('content.php'); ?>>Members</a></li>
      <li><a href="logout.php">Log out (<?php echo htmlspecialchars($_SESSION['username'] ?? '', ENT_QUOTES, 'UTF-8'); ?>)</a></li>
    <?php else: ?>
      <li><a href="login.php"<?php echo navCurrent('login.php'); ?>>Log in</a></li>
    <?php endif; ?>
  </ul>
</nav>
