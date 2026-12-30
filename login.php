<?php
session_start();

// CSRF token: proves the form was submitted from OUR page (login_response.php checks it).
if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(16));
}

include 'header.php';
?>
<section class="page">
  <div class="wrap narrow">
    <h1>Log in</h1>
    <?php /* "Logged out" and "Account created" notices come as a flash (header.php). */ ?>

    <?php if (!empty($_SESSION['LoggedIn'])): ?>
      <p>You are already logged in as <strong><?php echo htmlspecialchars($_SESSION['username'] ?? '', ENT_QUOTES, 'UTF-8'); ?></strong>.
         <a href="groups.php">Go to your groups</a> or <a href="logout.php">log out</a>.</p>
    <?php else: ?>
      <p>Log in to see your groups.</p>

      <form action="login_response.php" method="post" class="form">
        <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">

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
