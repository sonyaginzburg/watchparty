<?php
// Ends the login. Runs before any HTML, then sends the visitor to the login page.
session_start();

$_SESSION = [];                                   // forget everything stored for this visitor

if (ini_get('session.use_cookies')) {             // also delete the browser's session cookie
    $p = session_get_cookie_params();
    setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'], $p['secure'], $p['httponly']);
}
session_destroy();

header('Location: login.php?out=1');
exit;
