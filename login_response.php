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

// Was the form sent from our own login page? Checked before anything else, so a refused
// form never tests a password, never counts as a failed login, and never logs anyone out.
// A new visitor's session may have no token yet, and two empty texts are equal, so an
// empty session token must be refused too.
$sessionToken = $_SESSION['csrf'] ?? '';
$postedToken  = $_POST['csrf'] ?? '';
if ($sessionToken === '' || !is_string($postedToken) || !hash_equals($sessionToken, $postedToken)) {
    require_once 'flash.php';
    flash('Your session expired. Please try again.', 'warn');
    header('Location: login.php');
    exit;
}

// Failed logins allowed in any LOGIN_WINDOW_MINUTES minutes. The first limit is
// per username AND IP address, so a stranger elsewhere can't lock a member out.
// The second covers one address trying many different usernames.
const LOGIN_LIMIT_PER_NAME = 10;
const LOGIN_LIMIT_PER_IP   = 50;
const LOGIN_WINDOW_MINUTES = 10;

// A tampered form can send an array or broken text. Anything that can't be a
// real username (they are at most 30 characters) becomes '', which matches nobody.
$username = $_POST['username'] ?? '';
$password = $_POST['password'] ?? '';
$username = (is_string($username) && mb_check_encoding($username, 'UTF-8')) ? trim($username) : '';
if (mb_strlen($username) > 30) { $username = ''; }
if (!is_string($password)) { $password = ''; }
$ip = $_SERVER['REMOTE_ADDR'];

// Recent failures from this address: all of them, and those for this username.
$count = $pdo->prepare(
    'SELECT COUNT(*) AS for_ip, COALESCE(SUM(username = ?), 0) AS for_name
       FROM login_attempts
      WHERE ip_address = ? AND attempted_at >= NOW() - INTERVAL ? MINUTE'
);
$count->execute([$username, $ip, LOGIN_WINDOW_MINUTES]);
$recent = $count->fetch();
$tooMany = $recent['for_name'] >= LOGIN_LIMIT_PER_NAME || $recent['for_ip'] >= LOGIN_LIMIT_PER_IP;

// A real-looking hash that matches no password. It is used when the username does not exist,
// so a wrong username takes about as long to reject as a wrong password.
const DUMMY_HASH = '$2y$10$utA5YBYWvzNrgS5OmncK1OuYaT6U4jmLE6tOrlGqB/3bzBXeuFlVy';

// Find the person by username only. The password is NOT part of the query any more:
// the database stores a hash, and PHP checks the typed password against it.
$stmt = $pdo->prepare('SELECT user_id, username, password_hash FROM users WHERE username = ?');
$stmt->execute([$username]);
$user = $stmt->fetch();

$hash    = $user ? $user['password_hash'] : DUMMY_HASH;
// Over the limit, even the right password is refused.
$isValid = !$tooMany && password_verify($password, $hash) && $user !== false;

if ($isValid) {
    // A good login wipes the count for this username from this address.
    $pdo->prepare('DELETE FROM login_attempts WHERE username = ? AND ip_address = ?')
        ->execute([$username, $ip]);
} elseif (!$tooMany) {
    // Count the failure, whether or not the username exists, and tidy up old rows.
    // Refused tries are not counted, so retrying never makes the wait longer.
    $pdo->prepare('DELETE FROM login_attempts WHERE attempted_at < NOW() - INTERVAL ? MINUTE')
        ->execute([LOGIN_WINDOW_MINUTES]);
    $pdo->prepare('INSERT INTO login_attempts (username, ip_address) VALUES (?, ?)')
        ->execute([$username, $ip]);
}

if ($isValid) {
    session_regenerate_id(true);               // new session ID after login (stops session fixation)
    $_SESSION['csrf'] = bin2hex(random_bytes(16));   // fresh token for the logged-in session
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

    header('Location: groups.php');
    exit;
}

// Failed: forget any earlier login in this browser, not just the LoggedIn flag.
unset($_SESSION['LoggedIn'], $_SESSION['user_id'], $_SESSION['username']);

include 'header.php';
?>
<section class="page">
  <div class="wrap narrow">
    <h1>Login failed</h1>
    <?php if ($tooMany): ?>
      <p class="error">Too many failed logins. Please wait a few minutes and try again.</p>
    <?php else: ?>
      <p class="error">That username and password do not match. Check both and try again.</p>
    <?php endif; ?>
    <p><a class="btn" href="login.php">Back to log in</a></p>
  </div>
</section>
<?php include 'footer.php'; ?>
