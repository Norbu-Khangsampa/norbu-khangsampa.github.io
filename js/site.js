// Phone menu and the footer's copy-email button.
(function () {
  var btn = document.querySelector('.menu');
  var nav = document.getElementById('site-nav');
  if (btn && nav) {
    var setOpen = function (open) {
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'Close' : 'Menu';
      nav.classList.toggle('open', open);
    };
    var isOpen = function () { return nav.classList.contains('open'); };
    btn.addEventListener('click', function () { setOpen(!isOpen()); });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen()) { setOpen(false); btn.focus(); }
    });
    // a press anywhere outside the menu closes it
    document.addEventListener('pointerdown', function (e) {
      if (isOpen() && !nav.contains(e.target) && !btn.contains(e.target)) setOpen(false);
    });
  }
  var copy = document.querySelector('[data-copy]');
  if (copy) {
    var label = copy.textContent, timer = null;
    // screen readers hear the result from this hidden line, not from the button's label
    var status = document.createElement('span');
    status.className = 'sr-only'; status.setAttribute('role', 'status');
    copy.removeAttribute('aria-live'); copy.after(status);
    copy.addEventListener('click', function () {
      var text = copy.getAttribute('data-copy');
      var say = function (words, message, ms) {
        copy.textContent = words; status.textContent = message;
        clearTimeout(timer);
        timer = setTimeout(function () { copy.textContent = label; status.textContent = ''; }, ms);
      };
      // If the browser won't copy, select the address so it can be copied by hand.
      var failed = function () {
        getSelection().selectAllChildren(document.querySelector('.foot .mail'));
        var touch = matchMedia('(pointer: coarse)').matches, mac = /Mac/.test(navigator.platform);
        say(touch ? 'Address selected' : mac ? 'Press Cmd+C' : 'Press Ctrl+C', 'Copy failed. The address above is selected.', 6000);
      };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { say('Copied', 'Email copied', 2000); }, failed);
      else failed();
    });
  }
})();
