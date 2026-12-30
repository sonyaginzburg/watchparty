<?php
// Start the session before any HTML is sent (safe even if the page already started it).
if (session_status() === PHP_SESSION_NONE) { session_start(); }
require_once 'flash.php';
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>WatchParty</title>
  <link rel="stylesheet" href="slimmenu.min.css" type="text/css">
  <link rel="stylesheet" href="style.css">
  <script src="https://code.jquery.com/jquery-3.6.0.min.js"
          integrity="sha256-/xUj+3OJU5yExlq6GSYGSHk7tPXikynS7ogEvDej/m4="
          crossorigin="anonymous"></script>
  <?php echo $extraHead ?? ''; ?>
</head>
<body>
<header class="site-header">
  <div class="wrap header-row">
    <a class="brand" href="index.php">
      <img src="logo.png" alt="WatchParty home" width="196" height="40">
    </a>
    <?php include 'menu.php'; ?>
  </div>
</header>
<main>
<?php showFlash(); /* a one-time notice from the previous action, if any */ ?>