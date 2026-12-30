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

  // Keyboard use. slimmenu makes its arrows and the phone "Main Menu" button from plain
  // <span>/<div>s that only a mouse can use. This makes them real stops for the Tab key:
  // Enter or Space opens and closes, Escape closes. aria-expanded tells screen readers
  // which of the two it is.
  (function () {
    var $menu = $('#navigation');
    var $button = $('.site-nav .collapse-button');
    var $arrows = $menu.find('.sub-toggle');

    function isPhone() { return $menu.hasClass('collapsed'); }
    function say($el, open) { $el.attr('aria-expanded', open ? 'true' : 'false'); }

    // Is this arrow's list open? Normally, that is whether it is on screen. But a list takes
    // 0.4 seconds to slide shut and is on screen all that time, so while it slides on a phone,
    // go by what it was last told to do. (On a computer hovering opens lists too, without
    // changing aria-expanded, so there it is always what is on screen.)
    function isOpen($arrow) {
      var $list = $arrow.siblings('ul');
      if (isPhone() && $list.is(':animated')) { return $arrow.attr('aria-expanded') === 'true'; }
      return $list.is(':visible');
    }

    // slimmenu's own click handler does the opening and closing. It goes by the class
    // "expanded", so set that to what is really on screen first.
    function setOpen($arrow, open) {
      if (isOpen($arrow) === open) { return; }
      $arrow.toggleClass('expanded', !open).trigger('click');
    }

    $button.attr({ role: 'button', tabindex: 0, 'aria-label': 'Main Menu', 'aria-controls': 'navigation', 'aria-expanded': 'false' });
    $button.on('click', function () { say($button, $button.attr('aria-expanded') !== 'true'); });

    $arrows.each(function () {
      var $link = $(this).siblings('a');
      $(this).attr({ role: 'button', tabindex: 0, 'aria-label': $link.text() + ' menu', 'aria-expanded': 'false' })
        .insertAfter($link);   // before its list, so Tab goes from the arrow into the list
    });
    $menu.on('click', '.sub-toggle', function () { say($(this), $(this).hasClass('expanded')); });

    $button.add($arrows).on('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') { return; }
      event.preventDefault();   // Space would scroll the page
      if (event.originalEvent && event.originalEvent.repeat) { return; }   // holding the key down is one press
      if (this === $button[0]) { $button.trigger('click'); } else { setOpen($(this), !isOpen($(this))); }
    });

    $('.site-nav').on('keydown', function (event) {
      if (event.key !== 'Escape' || (event.originalEvent && event.originalEvent.repeat)) { return; }
      var $arrow = $(event.target).closest('.has-submenu').children('.sub-toggle');
      if (isOpen($arrow)) {
        setOpen($arrow, false);
        $arrow.trigger('focus');
      } else if (isPhone() && $button.attr('aria-expanded') === 'true') {
        $button.trigger('click').trigger('focus');
      }
    });

    // On a computer a list closes when Tab moves on, or when the mouse leaves it.
    $menu.on('focusout', '.has-submenu', function (event) {
      if (!isPhone() && event.relatedTarget && !this.contains(event.relatedTarget)) {
        setOpen($(this).children('.sub-toggle'), false);
      }
    }).on('mouseleave', '.has-submenu', function () {
      if (!isPhone()) { say($(this).children('.sub-toggle').removeClass('expanded'), false); }
    });

    // slimmenu closes everything when the window changes width.
    $(window).on('resize', function () {
      say($button, $menu.is(':visible'));
      $arrows.each(function () { say($(this), $(this).siblings('ul').is(':visible')); });
    });

    // "Join or create a group" on groups.php itself only jumps down the page, so close the phone menu.
    $menu.on('click', 'a[href*="#"]', function () {
      if (isPhone() && this.pathname === location.pathname) {
        $menu.hide();
        say($button, false);
      }
    });
  })();
</script>
</body>
</html>