// Ana ekrana eklenebilmek için gereken en küçük servis çalışanı. Önbellek tutmaz, her şeyi ağdan alır.
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function () {});
