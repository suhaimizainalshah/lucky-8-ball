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

  // Installable web app: register the service worker so the game can be
  // installed on a phone and played with no connection. Only on https or
  // localhost (never file://); failures are swallowed silently.
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const host = window.location.hostname;
    const secure = window.location.protocol === 'https:'
      || host === 'localhost' || host === '127.0.0.1';
    if (!secure) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* offline is a nicety, never a blocker */ });
    });
  }
  registerServiceWorker();

  window.LuckyCommon = { applyTheme, initTheme };
})();
