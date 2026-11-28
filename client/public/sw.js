// KoboPath service worker. Its only jobs: make KoboPath installable (so it
// can appear in Android's Share menu) and show a friendly page when there's
// no connection. It deliberately caches nothing, so every visit gets the
// latest version of the app.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const OFFLINE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>KoboPath</title><body style="margin:0;font-family:system-ui,sans-serif;background:#0a0a0a;color:#fafafa;display:grid;place-items:center;min-height:100vh;text-align:center;padding:24px">
<div><h1 style="font-size:22px">You’re offline</h1><p style="color:#a1a1aa">KoboPath needs an internet connection. Check your data or Wi-Fi and try again.</p>
<button onclick="location.reload()" style="margin-top:12px;padding:12px 20px;border:0;border-radius:10px;background:#2dd4bf;color:#04211d;font-weight:700">Try again</button></div>`;

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return; // let everything else go straight to the network
  event.respondWith(
    fetch(event.request).catch(
      () => new Response(OFFLINE, { headers: { "content-type": "text/html; charset=utf-8" } })
    )
  );
});
