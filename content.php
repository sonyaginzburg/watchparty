<?php
session_start();

// Logged in only if the session variable exists AND is true.
$loggedIn = isset($_SESSION['LoggedIn']) && $_SESSION['LoggedIn'] === true;

// If not logged in, send the visitor back to the login page after 5 seconds.
// The meta tag has to go inside <head>, so we hand it to header.php.
if (!$loggedIn) {
    $extraHead = '<meta http-equiv="refresh" content="5;url=login.php">';
}

include 'header.php';
?>
<section class="page">
  <div class="wrap narrow">
    <?php if ($loggedIn): ?>
      <h1>Hello, <?php echo htmlspecialchars($_SESSION['username'] ?? 'friend', ENT_QUOTES, 'UTF-8'); ?>!</h1>
      <p>This page is only for logged-in members. Your group's private watchlist will live here.</p>
    <?php else: ?>
      <h1>Members only</h1>
      <p class="error">You are not logged in, so you can't see this page. Sending you to the log in page in 5 seconds.</p>
      <p><a class="btn" href="login.php">Go to log in now</a></p>
    <?php endif; ?>
  </div>
</section>
<?php include 'footer.php'; ?>