/* Blocking theme initializer for @sprqvntrs/docs (load via <script src="..."> to stay CSP-clean). */
(function initDocsTheme() {
  try {
    var stored = window.localStorage.getItem('dk-theme');
    var root = document.documentElement;
    if (stored === 'light' || stored === 'dark') {
      root.setAttribute('data-theme', stored);
      return;
    }
    root.removeAttribute('data-theme');
  } catch {
    // Storage disabled or blocked; system color-scheme applies automatically via light-dark().
  }
})();
