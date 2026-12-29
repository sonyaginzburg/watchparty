<?php
require 'auth.php';

include 'header.php';
?>
<section class="page">
  <div class="wrap narrow">
    <h1>Hello, <?php echo e($currentUsername); ?>!</h1>
    <p>This page is only for logged-in members. Your group's private watchlist will live here.</p>
  </div>
</section>
<?php include 'footer.php'; ?>