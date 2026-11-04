// js/theme-boot.js — applies the saved light/dark choice, text size and header folding before the page is
// first drawn (no flash).
// A file of its own because the page's security policy allows no inline scripts.
(function () {
    try {
        const t = localStorage.getItem('sheet-theme');
        if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
        // Text size: Large or Larger (js/app.js setTextSize).
        const ts = localStorage.getItem('sheet-text-size');
        if (ts === 'large' || ts === 'larger') document.documentElement.setAttribute('data-text-size', ts);
        // The header folded to one line unless the player opened it (js/app.js setHeaderFolded).
        if (localStorage.getItem('sheet-header-folded') !== '0') document.documentElement.classList.add('header-folded');
    } catch (e) { /* storage unavailable: the default theme */ }
})();
