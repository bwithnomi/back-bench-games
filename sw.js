// Saves the game on the phone so it opens offline (playing the computer works without internet).
// Game files: fetched fresh when online, saved copy when offline. Voice clips and fonts: saved copy first.
const CACHE = "back-bench-v7";
const SHELL = ["./", "index.html", "home.css", "cricket.html", "style.css", "game.js", "sound.js", "relay.js", "favicon.svg",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "dots.html", "dots.js", "dots.css", "zero.html", "zero.js", "zero.css", "book.html", "book.js", "book.css", "badshah.html", "badshah.js", "badshah.css", "njjc.html", "njjc.js", "njjc.css", "phansi.html", "phansi.js", "phansi.css"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const saveCopy = (req, res) => {
  if (res && (res.ok || res.type === "opaque")) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
  return res;
};

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const font = url.host === "fonts.googleapis.com" || url.host === "fonts.gstatic.com";
  if (url.origin !== location.origin && !font) return;

  if (font || url.pathname.includes("/sounds/")) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => saveCopy(req, res))));
    return;
  }
  // Pages and game files: try the network (so updates arrive at once), fall back to the saved copy.
  // Each page is saved under its own name, without any ?room= code.
  const page = (url.pathname.match(/(dots|cricket|zero|book|badshah|njjc|phansi)(\.html)?$/) || [])[1];
  const key = req.mode === "navigate" ? (page ? page + ".html" : "index.html") : req;
  e.respondWith(
    fetch(req, { cache: "no-cache" }).then((res) => saveCopy(key, res)) // always check for a newer version
      .catch(() => caches.match(key, { ignoreSearch: true }).then((hit) => hit || caches.match("./")))
  );
});
