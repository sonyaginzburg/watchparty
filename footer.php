</main>
<footer class="site-footer">
  <div class="wrap footer-row">
    <p>&copy; <?php echo date('Y'); ?> WatchParty &middot; <a href="contact.php">Contact</a></p>
    <p class="tmdb-attribution">
      <img class="tmdb-logo" src="images/tmdb-logo.svg" alt="The Movie Database (TMDB)">
      This website uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.
    </p>
  </div>
</footer>
<script src="jquery.slimmenu.min.js"></script>
<script>
  $('#navigation').slimmenu({
    resizeWidth: '800',
    collapserTitle: 'Main Menu',
    animSpeed: 'medium',
    easingEffect: null,
    indentChildren: false,
    childrenIndenter: '&nbsp;'
  });
</script>
</body>
</html>