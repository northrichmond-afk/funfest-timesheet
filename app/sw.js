// Caches the app shell so it opens without signal. Never caches Supabase API calls.
const CACHE = 'ff-shell-v87';
const SHELL = [
  './', './index.html', './app.js', './details.js', './forms.js', './apply.js', './children.js', './witness.js', './safety.js', './risk.js', './app.css', './manifest.webmanifest', './icon-192.png', './apple-touch-icon.png',
  '../shared/styles.css', '../shared/config.js', '../shared/supabase.js', '../shared/hours.js', '../shared/ui.js', '../shared/keep.js', '../shared/search.js', '../shared/login.js', '../shared/native.js', '../shared/staffdetails.js', '../shared/suitability.js', '../shared/notifications.js', '../shared/myrota.js', '../shared/breaks.js', '../shared/phone.js', '../shared/signature.js', '../shared/scanner.js', '../shared/checkin.js', '../shared/accidents.js', '../shared/bodymap.js', '../shared/roles.js', '../shared/safety.js', '../shared/safetyform.js', '../shared/risk.js', '../shared/riskform.js', '../shared/riskdoc.js', '../shared/riskstamp.js', '../shared/familydialog.js', '../shared/outdialog.js', '../shared/medicine.js', '../shared/register.js', '../shared/recruitment.js', '../shared/brand/fun-fest-logo.png', '../shared/brand/favicon.png',
  '../shared/fonts/gochi-hand-latin-400-normal.woff2', '../shared/fonts/open-sans-latin-400-normal.woff2',
  '../shared/fonts/open-sans-latin-600-normal.woff2', '../shared/fonts/open-sans-latin-700-normal.woff2',
  '../shared/fonts/catamaran-latin-600-normal.woff2', '../shared/fonts/catamaran-latin-800-normal.woff2',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.hostname.endsWith('supabase.co')) return;
  // Network first (so updates arrive), fall back to cache when offline
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok && (url.origin === location.origin || url.hostname === 'esm.sh')) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
