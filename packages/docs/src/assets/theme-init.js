/* Blocking head initializer for @sprqvntrs/docs (load via <script src="..."> to stay CSP-clean). */
(() => {
  const root = document.documentElement;
  root.setAttribute('data-js', '');
  try {
    const storedTheme = window.localStorage.getItem('dk-theme');
    if (storedTheme === 'light' || storedTheme === 'dark') {
      root.setAttribute('data-theme', storedTheme);
    } else {
      root.removeAttribute('data-theme');
    }
    const storedCalm = window.localStorage.getItem('dk-calm');
    if (storedCalm === '1' || storedCalm === 'true') {
      root.setAttribute('data-calm', '');
    } else {
      root.removeAttribute('data-calm');
    }
  } catch {
    // Storage disabled or blocked; system color-scheme and motion preferences apply automatically.
  }
})();
