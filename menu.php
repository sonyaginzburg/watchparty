<nav class="site-nav" aria-label="Main">
  <ul id="navigation" class="slimmenu">
    <li><a href="index.php">Home</a></li>
    <li><a href="index.php#how">Explore</a>
      <ul>
        <li><a href="index.php#queue">Sample queue</a></li>
        <li><a href="index.php#how">How it works</a></li>
      </ul>
    </li>
    <li><a href="contact.php">Contact</a></li>
    <?php if (!empty($_SESSION['LoggedIn'])): ?>
      <li><a href="content.php">Members only</a></li>
      <li><a href="groups.php">Groups</a></li>
      <li><a href="titles_all.php">Titles</a>
        <ul>
          <li><a href="search.php">Find a title</a></li>
          <li><a href="add_title.php">Add a title</a></li>
          <li><a href="titles_all.php">All titles</a></li>
        </ul>
      </li>
      <li><a href="logout.php">Log out (<?php echo htmlspecialchars($_SESSION['username'] ?? '', ENT_QUOTES, 'UTF-8'); ?>)</a></li>
    <?php else: ?>
      <li><a href="login.php">Log in</a></li>
      <li><a href="register.php">Register</a></li>
      <li><a href="content.php">Members only</a></li>
    <?php endif; ?>
  </ul>
</nav>
