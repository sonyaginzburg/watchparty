<?php
// Include this at the top of any members-only page.
// It sends visitors who are not logged in to the login page.
if (session_status() === PHP_SESSION_NONE) { session_start(); }

if (empty($_SESSION['LoggedIn']) || empty($_SESSION['user_id'])) {
    header('Location: login.php');
    exit;
}

// Who is logged in (set by login_response.php).
$currentUserId   = (int) $_SESSION['user_id'];
$currentUsername = $_SESSION['username'] ?? '';

// Short helper: makes text safe to print inside HTML.
function e($text) {
    return htmlspecialchars((string) $text, ENT_QUOTES, 'UTF-8');
}
