<?php
// This page must do its work BEFORE any HTML is sent,
// because sessions and cookies are sent in the HTTP headers.
session_start();
require 'db.php';

// Only accept the form being posted to this page.
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Location: login.php');
    exit;
}

$username = trim($_POST['username'] ?? '');
$password = $_POST['password'] ?? '';

// A real-looking hash that matches no password. It is used when the username does not exist,
// so a wrong username takes about as long to reject as a wrong password.
const DUMMY_HASH = '$2y$10$utA5YBYWvzNrgS5OmncK1OuYaT6U4jmLE6tOrlGqB/3bzBXeuFlVy';

// Find the person by username only. The password is NOT part of the query any more:
// the database stores a hash, and PHP checks the typed password against it.
$stmt = $pdo->prepare('SELECT user_id, username, password_hash FROM users WHERE username = ?');
$stmt->execute([$username]);
$user = $stmt->fetch();

$hash    = $user ? $user['password_hash'] : DUMMY_HASH;
$isValid = password_verify($password, $hash) && $user !== false;

if ($isValid) {
    session_regenerate_id(true);               // new session ID after login (stops session fixation)
    $_SESSION['LoggedIn'] = true;
    $_SESSION['user_id']  = (int) $user['user_id'];
    $_SESSION['username'] = $user['username']; // use the spelling stored in the database
    $username = $user['username'];

    // Remember the username for 30 days, for every page ('/'). It only pre-fills the login form.
    // httponly = JavaScript cannot read it; samesite = not sent along with requests from other sites.
    setcookie('username', $username, [
        'expires'  => time() + 60 * 60 * 24 * 30,
        'path'     => '/',
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
} else {
    $_SESSION['LoggedIn'] = false;
}

include 'header.php';
?>
<section class="page">
  <div class="wrap narrow">
    <?php if ($isValid): ?>
      <h1>You are logged in</h1>
      <p>Welcome back, <?php echo htmlspecialchars($username, ENT_QUOTES, 'UTF-8'); ?>.</p>
      <p><a class="btn" href="content.php">Go to the members-only page</a></p>
    <?php else: ?>
      <h1>Login failed</h1>
      <p class="error">That username and password do not match. Check both and try again.</p>
      <p><a class="btn" href="login.php">Back to log in</a></p>
    <?php endif; ?>
  </div>
</section>
<?php include 'footer.php'; ?>
