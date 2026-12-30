<?php
// Ends the login. Runs before any HTML, then sends the visitor to the login page.
session_start();
$wasLoggedIn = !empty($_SESSION['LoggedIn']);

$_SESSION = [];                                   // forget everything stored for this visitor

if (ini_get('session.use_cookies')) {             // also delete the browser's session cookie
    $p = session_get_cookie_params();
    setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'], $p['secure'], $p['httponly']);
}
session_destroy();

// Start a brand-new, empty session (new id) just to carry the one-time
// "logged out" notice to login.php. Nothing from the old login is in it.
// (Visiting logout.php while already logged out shows no notice.)
if ($wasLoggedIn) {
    session_id(session_create_id());
    session_start();
    require_once 'flash.php';
    flash('You have been logged out.');
}

header('Location: login.php');
exit;
