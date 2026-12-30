// Registers /sw.js and automatically reloads the page when a new deploy
// takes control, so clients never have to clear browser cache manually.
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;

  const alreadyControlled = !!navigator.serviceWorker.controller;
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing || !alreadyControlled || document.querySelector('form, [role="dialog"]')) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        // Route chunks are lazy-loaded. Warm the cache while the PC has a connection.
        void navigator.serviceWorker.ready.then(ready=>{
          ready.active?.postMessage({type:'WARM_ROUTES'});
        });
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
