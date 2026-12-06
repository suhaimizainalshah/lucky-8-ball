// Lucky 8 Ball — common.js
// Shared helpers: light/dark theme toggle, persisted in localStorage.

(function () {
  const KEY = 'lucky-8-ball-theme';
  const root = document.documentElement;

  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      const dark = theme === 'dark';
      btn.setAttribute('aria-pressed', String(dark));
      btn.textContent = dark ? '☀️ Light' : '🌙 Dark';
    });
    try { localStorage.setItem(KEY, theme); } catch (e) { /* private mode */ }
  }

  function initTheme() {
    let theme = 'light';
    try { theme = localStorage.getItem(KEY) || theme; } catch (e) { /* ignore */ }
    if (!theme) theme = 'light';
    applyTheme(theme);
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTheme);
  } else {
    initTheme();
  }

  window.LuckyCommon = { applyTheme, initTheme };
})();
