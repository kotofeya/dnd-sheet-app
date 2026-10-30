// js/theme-boot.js — applies the saved light/dark choice before the page is first drawn (no flash).
// A file of its own because the page's security policy allows no inline scripts.
(function () {
    try {
        const t = localStorage.getItem('sheet-theme');
        if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
    } catch (e) { /* storage unavailable: the default theme */ }
})();
