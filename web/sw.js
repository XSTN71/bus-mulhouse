"use strict";
// Cache de l'application. Changer VERSION si la liste ESSENTIELS change.
const VERSION = "bus-mulhouse-v5";
const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
const ESSENTIELS = [
  "./", "theme.css", "style.css", "flux.js", "horaires.js", "panneau.js", "app.js", "manifest.webmanifest",
  "icones/icone-192.png", "data/donnees.json",
  LEAFLET + "leaflet.min.css", LEAFLET + "leaflet.min.js"
];
const PORTAIL = "https://data.mulhouse-alsace.fr/";

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ESSENTIELS.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    // Les autres sites du même domaine github.io partagent ce stockage : on ne vide que le nôtre.
    .then(noms => Promise.all(noms.filter(n => n.startsWith("bus-mulhouse-") && n !== VERSION).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

// Réseau d'abord (les mises à jour arrivent seules), cache si coupure ou réseau trop lent.
async function reseauDAbord(evenement) {
  const requete = evenement.request;
  const cache = await caches.open(VERSION);
  const garde = await cache.match(requete, { ignoreSearch: true });
  const reseau = fetch(requete, { cache: "no-cache" }).then(async reponse => {
    if (reponse.ok) await cache.put(requete, reponse.clone());
    else if (garde) return garde;
    return reponse;
  });
  if (!garde) return reseau;
  evenement.waitUntil(reseau.catch(() => {}));   // finit de rafraîchir le cache
  const delai = new Promise(fin => setTimeout(() => fin(garde), 4000));
  return Promise.race([reseau.catch(() => garde), delai]);
}

self.addEventListener("fetch", e => {
  const url = e.request.url;
  if (e.request.method !== "GET") return;
  if (url.startsWith(LEAFLET)) {                   // version figée : cache d'abord
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
  } else if (url.startsWith(self.registration.scope) || url.startsWith(PORTAIL)) {
    e.respondWith(reseauDAbord(e));
  }
  // Temps réel, VéloCité et fond de carte : jamais mis en cache ici.
});
