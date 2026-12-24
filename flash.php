<?php
// One-time notices after a redirect (Post/Redirect/Get), often called "flash"
// messages. An action page calls flash('Marked Parasite as watched.') just
// before it redirects; header.php calls showFlash() on the next page, which
// prints the notice once and forgets it, so a reload doesn't show it again.
//
// The text is plain text only: it is always escaped when printed, so a group
// named <script> shows up as those characters, never as HTML.
//
// The session must already be started (auth.php, header.php and the pages
// that call session_start() all do that before any output).

// Pages that don't include auth.php (login.php, logout.php) still need e().
if (!function_exists('e')) {
    function e($text) {
        return htmlspecialchars((string) $text, ENT_QUOTES, 'UTF-8');
    }
}

// $type: 'success' (green) or 'warn' (yellow), the two existing notice styles.
function flash($text, $type = 'success') {
    $_SESSION['flash'] = [
        'text' => (string) $text,
        'type' => ($type === 'warn') ? 'warn' : 'success',
    ];
}

function showFlash() {
    if (empty($_SESSION['flash']['text'])) {
        return;
    }
    $flash = $_SESSION['flash'];
    unset($_SESSION['flash']);                     // shown once, then gone
    $class = ($flash['type'] === 'warn') ? 'notice-warn' : 'notice-success';
    echo '<div class="wrap flash-area"><div class="notice ' . $class . ' flash" role="status"><p>'
       . e($flash['text']) . '</p></div></div>';
}
