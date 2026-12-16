<?php include 'header.php'; ?>
<section class="page">
  <div class="wrap narrow">
    <h1>Log in</h1>

    <?php if (isset($_GET['out'])): ?>
      <div class="notice notice-success" role="status"><p>You have been logged out.</p></div>
    <?php endif; ?>

    <?php if (isset($_GET['registered'])): ?>
      <div class="notice notice-success" role="status"><p>Account created. You can log in now.</p></div>
    <?php endif; ?>

    <?php if (!empty($_SESSION['LoggedIn'])): ?>
      <p>You are already logged in as <strong><?php echo htmlspecialchars($_SESSION['username'] ?? '', ENT_QUOTES, 'UTF-8'); ?></strong>.
         <a href="content.php">Members-only page</a> or <a href="logout.php">log out</a>.</p>
    <?php else: ?>
      <p>Log in to see the members-only pages.</p>

      <form action="login_response.php" method="post" class="form">
        <label for="username">Username</label>
        <input type="text" id="username" name="username" required autofocus
               value="<?php echo htmlspecialchars($_COOKIE['username'] ?? '', ENT_QUOTES, 'UTF-8'); ?>">

        <label for="password">Password</label>
        <input type="password" id="password" name="password" required>

        <input class="btn" type="submit" value="Log in">
      </form>
      <p>New here? <a href="register.php">Create an account</a>.</p>
    <?php endif; ?>
  </div>
</section>
<?php include 'footer.php'; ?>
