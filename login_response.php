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

// Ask the database for a row that matches BOTH the username and the password.
// The ? placeholders keep what the person typed separate from the SQL, so nobody can inject SQL.
$stmt = $pdo->prepare('SELECT username FROM AuthorizedUsers WHERE username = ? AND password = ?');
$stmt->execute([$username, $password]);
$rows = $stmt->fetchAll();

// Exactly one matching row means a valid login. Zero rows means wrong username or password.
$isValid = (count($rows) === 1);

if ($isValid) {
    session_regenerate_id(true);
    $_SESSION['LoggedIn'] = true;
    $username = $rows[0]['username'];   // use the spelling stored in the database
    // NEW for Assignment : find this person in the users table, so the site knows who they are.
    $who = $pdo->prepare('SELECT user_id FROM users WHERE username = ?');
    $who->execute([$username]);
    $_SESSION['user_id']  = (int) $who->fetchColumn();   // 0 if not found
    $_SESSION['username'] = $username;
    // Remember the username in a cookie for 30 days, for every page on the site ('/').
    setcookie('username', $username, time() + 60 * 60 * 24 * 30, '/');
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