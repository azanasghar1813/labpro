// Registers /sw.js and automatically reloads the page when a new deploy
// takes control, so clients never have to clear browser cache manually.
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        // Check for updates every 60 seconds and when tab regains focus.
        setInterval(() => { void reg.update(); }, 60_000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void reg.update();
        });
      })
      .catch(() => {
        // Ignore registration errors in unsupported/dev environments.
      });
  });
}
