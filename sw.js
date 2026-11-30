// Offline: the app shell is cached on install; your data is cached by the app itself (last snapshot).
const V = 'pp-v12';
const SHELL = ['./', 'index.html', 'manifest.json', 'css/base.css', 'css/components.css', 'css/themes.css',
  'js/app.js', 'js/api.js', 'js/store.js', 'js/util.js', 'js/icons.js', 'js/sheet.js', 'js/toast.js', 'js/motion.js', 'js/drag.js', 'js/tasks.js',
  'js/config.js', 'js/loader.js', 'js/views/profile.js', 'js/lib/toenter.js', 'js/import.js', 'js/google.js', 'js/local.js', 'js/lib/engine.js', 'js/lib/md5.js', 'js/lib/suggest.js', 'js/lib/grades.js', 'js/lib/charts.js', 'js/lib/quickadd.js', 'js/lib/workload.js', 'js/lib/balance.js',
  'js/views/today.js', 'js/views/edit.js', 'js/views/look.js', 'js/views/calendar.js', 'js/views/grades.js', 'js/views/insights.js', 'js/views/focus.js', 'js/views/setup.js',
  'fonts/inter.woff2', 'fonts/serif.woff2', 'fonts/barlow-600.woff2', 'fonts/barlow-700.woff2', 'fonts/barlow-800.woff2',
  'img/pelican.png', 'img/school.jpg', 'img/school-color.jpg', 'img/front.jpg', 'img/atrium.jpg', 'img/courtyard.jpg', 'img/icon-180.png', 'img/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;        // backend calls go straight to the network
  e.respondWith(caches.match(e.request).then(hit => {
    const net = fetch(e.request).then(r => { if (r.ok) caches.open(V).then(c => c.put(e.request, r.clone())); return r; }).catch(() => hit);
    return hit || net;                                                             // instant from cache, refreshed in the background
  }));
});
