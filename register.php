<?php
session_start();
require 'db.php';

// Short helper: makes text safe to print inside HTML.
function e($text) { return htmlspecialchars((string) $text, ENT_QUOTES, 'UTF-8'); }
require_once 'flash.php';

// Already logged in? No need to register.
if (!empty($_SESSION['LoggedIn'])) {
    header('Location: content.php');
    exit;
}

// CSRF token: proves the form was submitted from OUR page.
if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(16));
}

$errors = [];
$old = ['username' => '', 'email' => ''];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $username = trim($_POST['username'] ?? '');
    $email    = trim($_POST['email'] ?? '');
    $password = $_POST['password'] ?? '';
    $confirm  = $_POST['confirm'] ?? '';
    $old = ['username' => $username, 'email' => $email];

    if (!hash_equals($_SESSION['csrf'], (string) ($_POST['csrf'] ?? ''))) {
        $errors[] = 'Your session expired. Please try again.';
    }

    // Validate on the server (never rely on the browser alone).
    if (!preg_match('/^[A-Za-z0-9_]{3,30}$/', $username)) {
        $errors[] = 'Username must be 3 to 30 characters: letters, numbers and underscores only.';
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 100) {
        $errors[] = 'Please enter a valid email address.';
    }
    if (strlen($password) < 8) {
        $errors[] = 'Password must be at least 8 characters.';
    }
    if ($password !== $confirm) {
        $errors[] = 'The two passwords do not match.';
    }

    // Is the username or email already taken?
    if (!$errors) {
        $check = $pdo->prepare('SELECT username, email FROM users WHERE username = ? OR email = ?');
        $check->execute([$username, $email]);
        foreach ($check->fetchAll() as $row) {
            if (strcasecmp($row['username'], $username) === 0) { $errors[] = 'That username is already taken.'; }
            if (strcasecmp($row['email'], $email) === 0)       { $errors[] = 'That email is already registered.'; }
        }
        $errors = array_unique($errors);
    }

    if (!$errors) {
        try {
            $insert = $pdo->prepare(
                'INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)'
            );
            // password_hash() makes a salted bcrypt hash. The real password is never stored.
            $insert->execute([$username, $email, password_hash($password, PASSWORD_DEFAULT), 'user']);

            $_SESSION['csrf'] = bin2hex(random_bytes(16));       // fresh token
            flash('Account created. You can log in now.');      // shown once on login.php
            header('Location: login.php');                       // Post/Redirect/Get: no double submit
            exit;
        } catch (PDOException $ex) {
            // 23000 = duplicate key: someone grabbed the name a split second ago.
            $errors[] = ($ex->getCode() === '23000')
                ? 'That username or email is already registered.'
                : 'Sorry, we could not create your account. Please try again.';
        }
    }
}

include 'header.php';
?>
<section class="page">
  <div class="wrap narrow">
    <h1>Create your account</h1>
    <p>Make a free account to build a shared watchlist with your friends.</p>

    <?php if ($errors): ?>
      <div class="error-box" role="alert">
        <ul>
          <?php foreach ($errors as $msg): ?><li><?php echo e($msg); ?></li><?php endforeach; ?>
        </ul>
      </div>
    <?php endif; ?>

    <form action="register.php" method="post" class="form" novalidate>
      <input type="hidden" name="csrf" value="<?php echo e($_SESSION['csrf']); ?>">

      <label for="username">Username</label>
      <input type="text" id="username" name="username" maxlength="30" required autofocus
             value="<?php echo e($old['username']); ?>">

      <label for="email">Email</label>
      <input type="email" id="email" name="email" maxlength="100" required
             value="<?php echo e($old['email']); ?>">

      <label for="password">Password (at least 8 characters)</label>
      <input type="password" id="password" name="password" required>

      <label for="confirm">Confirm password</label>
      <input type="password" id="confirm" name="confirm" required>

      <input class="btn" type="submit" value="Create account">
    </form>
    <p>Already have an account? <a href="login.php">Log in</a>.</p>
  </div>
</section>
<?php include 'footer.php'; ?>
