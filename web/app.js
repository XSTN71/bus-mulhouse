"use strict";
// Carte 2D (Leaflet). Le calcul est dans horaires.js, le panneau dans panneau.js.
const vehicules = new Map();
let enZoom = false;

if (!window.L) {
  panne("La carte n'a pas pu se charger. Vérifiez le réseau.");
  throw new Error("Leaflet absent");
}

const depart = vueGardee();   // vue laissée par la 3D, ou par cette page avant un rechargement
const plan = L.map("plan", {
  preferCanvas: true,
  renderer: L.canvas({ tolerance: TACTILE ? 10 : 2 })   // arrêts plus faciles à toucher
}).setView(depart ? [depart.lat, depart.lon] : [47.7495, 7.335], depart ? Math.round(depart.zoom) : 13);
// Leaflet dessine les boutons de zoom au-dessus des fiches : une fiche large
// (gare) passait dessous. On recadre la carte pour l'ouvrir sous les boutons.
const zoom = plan.zoomControl.getContainer();
L.Popup.mergeOptions({ autoPanPaddingTopLeft: L.point(5, zoom.offsetTop + zoom.offsetHeight + 8) });
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19, opacity: .65,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
}).addTo(plan);
const coucheLignes = L.layerGroup().addTo(plan);
const coucheArrets = L.layerGroup();
const coucheTerminus = L.layerGroup().addTo(plan);   // gares de bout de ligne : visibles à tout zoom
let reperesTerminus = new Map();
const coucheVehicules = L.layerGroup().addTo(plan);
const coucheMoi = L.layerGroup().addTo(plan);
// Largeur du texte : la fiche ajoute 66 px de marges sur écran tactile, plus 5 px d'écart de chaque côté.
const tailleFiche = () => Math.min(420, window.innerWidth - 80);
const hauteurFiche = () => Math.round(window.innerHeight * .6);

// --- Animation ----------------------------------------------------------------
function animer() {
  if (document.hidden) return;   // écran éteint : on économise la batterie
  const maintenant = new Date(), t = maintenant.getTime() / 1000;
  chargerJour(maintenant);
  const vus = new Set();
  let direct = 0, trains = 0;
  const { liste, annulees } = vehiculesEnCours(t, visibles);

  for (const { c, h, pos, ligne } of liste) {
    vus.add(c.cle);
    if (c.p.train) trains += dansZone(pos.point);
    else if (h.direct) direct++;

    let v = vehicules.get(c.cle);
    if (!v) {
      const rang = { tram: 1000, train: 800 }[ligne.groupe] ?? 500;
      v = { marqueur: L.marker(pos.point, { zIndexOffset: rang }).bindPopup("", { maxWidth: tailleFiche() }) };
      v.marqueur.on("popupopen", () => mesurer("fiche-vehicule", { groupe: ligne.groupe }));
      v.marqueur.addTo(coucheVehicules);
      vehicules.set(c.cle, v);
    }
    if (v.direct !== h.direct) {
      v.direct = h.direct;
      v.marqueur.setIcon(L.divIcon({
        className: classeVehicule(ligne, h.direct),
        iconSize: [largeurVehicule(ligne), 22],
        html: contenuVehicule(ligne)
      }));
    }
    v.marqueur.setLatLng(pos.point);
    v.marqueur.getElement()?.classList.toggle("suivi", suivi?.cle === c.cle);
    // Récrire seulement si le texte change : sinon le bouton disparaît sous le doigt.
    const fiche = ficheVehicule(ligne, c, h, pos) + `<div class="actions-fiche">${boutonSuivre(c)}</div>`;
    if (v.fiche !== fiche) v.marqueur.setPopupContent(v.fiche = fiche);
  }
  suivreVehicule(liste, t);

  for (const [cle, v] of vehicules) {
    if (!vus.has(cle)) { coucheVehicules.removeLayer(v.marqueur); vehicules.delete(cle); }
  }

  $("heure").textContent = maintenant.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris" });
  const resume = etatReseau(liste.length - liste.filter(x => x.c.p.train).length, direct, annulees, t, trains);
  $("compte").textContent = resume.compte;
  $("etat").textContent = resume.etat;
}

// --- Lignes et arrêts -----------------------------------------------------------
function dessinerReseau() {
  coucheLignes.clearLayers();
  coucheArrets.clearLayers();
  const traces = new Map(), arrets = new Set();
  for (const p of D.parcours) {
    if (!visibles.has(p.l)) continue;
    traces.set(p.t, p.l);
    p.a.forEach(a => arrets.add(a));
  }
  // Les voies ferrées d'abord, les bus par-dessus, les trams en haut.
  const rang = l => ({ train: 0, tram: 2 }[D.lignes[l].groupe] ?? 1);
  const ordre = [...traces].sort((a, b) => rang(a[1]) - rang(b[1]));
  for (const [t, l] of ordre) {
    const ligne = D.lignes[l], tram = ligne.groupe === "tram";
    L.polyline(D.traces[t].pts, { color: ligne.couleur, weight: tram ? 4.5 : ligne.groupe === "train" ? 3.5 : 2.5, opacity: .8,
                                  interactive: false, dashArray: D.traces[t].droit ? "6 6" : null }).addTo(coucheLignes);
  }
  for (const a of arrets) {
    if (D.arrets[a][3] === 2 || terminus(a)) continue;   // gare traversée hors zone, doublon d'un arrêt Soléa, ou bout de ligne (ci-dessous)
    const [lat, lon] = D.arrets[a];
    L.circleMarker([lat, lon], gare(a) ? { radius: TACTILE ? 7 : 6, color: "#1B2733", weight: 3, fillColor: "#FFFFFF", fillOpacity: 1 }
                                       : { radius: TACTILE ? 5 : 4, color: "#1B2733", weight: 1.2, fillColor: "#FFFFFF", fillOpacity: 1 })
      .bindPopup(() => ficheArret(a), { maxWidth: tailleFiche(), maxHeight: hauteurFiche() })
      .on("popupopen", () => mesurer("fiche-arret", { type: gare(a) ? "gare" : "arret" })).addTo(coucheArrets);
  }
  dessinerTerminus();
}

function dessinerTerminus() {
  coucheTerminus.clearLayers();
  reperesTerminus = new Map(terminusAffiches().map(a => {
    const [lat, lon, nom] = D.arrets[a];
    const repere = L.circleMarker([lat, lon], { radius: TACTILE ? 7 : 6, color: "#1B2733", weight: 3, fillColor: "#FFFFFF", fillOpacity: 1 })
      .bindPopup(() => ficheArret(a), { maxWidth: tailleFiche(), maxHeight: hauteurFiche() })
      .bindTooltip(esc(nom), { permanent: true, direction: "right", offset: [6, 0], className: "nom-gare" })
      .on("popupopen", () => mesurer("fiche-arret", { type: "gare" })).addTo(coucheTerminus);
    return [a, repere];
  }));
  nommerTerminus();
}

// Les noms qui se chevaucheraient sont tus ; la pastille reste, et sa fiche donne le nom.
function nommerTerminus() {
  const lisibles = nomsLisibles([...reperesTerminus.keys()], ([lat, lon]) => plan.latLngToContainerPoint([lat, lon]));
  for (const [a, repere] of reperesTerminus) lisibles.has(a) ? repere.openTooltip() : repere.closeTooltip();
}

function afficherArrets() {
  if (plan.getZoom() >= 13) coucheArrets.addTo(plan); else coucheArrets.remove();
}

// --- Services ---------------------------------------------------------------------
function marqueur(nom, p, maj) {
  if (nom === "arceaux") {
    const teinte = getComputedStyle(document.documentElement).getPropertyValue("--texte-discret").trim();
    return L.circleMarker([p.lat, p.lon], { radius: 3, weight: 1, color: teinte, fillColor: teinte, fillOpacity: .8 })
      .bindPopup(fiche(p), { maxWidth: tailleFiche() }).on("click", () => mesurer("fiche-service", { nom }));
  }
  const { classe, symbole } = apparence(nom, p);
  const icone = L.divIcon({ className: `poi ${classe}`, iconSize: [22, 20], html: `<div>${esc(symbole)}</div>` });
  // Sous les véhicules, toujours.
  return L.marker([p.lat, p.lon], { icon: icone, zIndexOffset: -2000, title: p.titre })
    .bindPopup(fiche(p, nom === "velocite" ? maj : 0), { maxWidth: tailleFiche() })
    .on("click", () => mesurer("fiche-service", { nom }));
}

// Des milliers d'arbres : seuls ceux de la vue sont dessinés, chacun à la taille de sa couronne.
function groupeArbres() {
  plan.createPane("arbres").style.zIndex = 350;   // sous les lignes et les arrêts
  const dessin = L.canvas({ pane: "arbres" }), groupe = L.layerGroup();
  let points = [];
  const tracer = () => {
    if (!plan.hasLayer(groupe)) return;
    const vue = plan.getBounds().pad(.2);
    const teinte = getComputedStyle(document.documentElement).getPropertyValue("--succes").trim();
    groupe.clearLayers();
    for (const p of points) {
      if (!vue.contains([p.lat, p.lon])) continue;
      L.circle([p.lat, p.lon], { radius: p.d / 2, renderer: dessin, color: teinte, weight: 1.5, fillOpacity: .2, interactive: false })
        .addTo(groupe);
    }
  };
  plan.on("moveend", tracer);
  groupe.afficher = oui => {
    if (!oui) groupe.remove();
    else if (!plan.hasLayer(groupe)) { groupe.addTo(plan); tracer(); }
  };
  groupe.remplir = nouveaux => { points = nouveaux; tracer(); };
  return groupe;
}

// --- Ce que le panneau attend de la carte --------------------------------------------
const carte = {
  zoom: () => plan.getZoom(),

  vue() {
    const { lat, lng } = plan.getCenter();
    return { lat, lon: lng, zoom: plan.getZoom() };
  },

  redessiner() {
    dessinerReseau();
    animer();
  },

  creerGroupe(nom) {
    if (nom === "arbres") return groupeArbres();
    const groupe = L.layerGroup();
    groupe.afficher = oui => oui ? groupe.addTo(plan) : groupe.remove();
    groupe.remplir = (points, maj) => {
      // Ne pas refermer la fiche que l'utilisateur est en train de lire.
      // (Réouverte ici, elle ne compte pas : la mesure suit le clic, pas « popupopen ».)
      let ouverte = null;
      groupe.eachLayer(m => { if (m.isPopupOpen()) ouverte = m.getLatLng(); });
      groupe.clearLayers();
      for (const p of points) {
        const m = marqueur(nom, p, maj).addTo(groupe);
        if (ouverte && ouverte.equals([p.lat, p.lon])) m.openPopup();
      }
    };
    return groupe;
  },

  montrerPosition(point, precision, couvert) {
    coucheMoi.clearLayers();
    L.circle(point, { radius: precision, weight: 1, fillOpacity: .08, interactive: false }).addTo(coucheMoi);
    L.circleMarker(point, { radius: 7, color: "#FFFFFF", weight: 3, fillColor: "#1F5A8C", fillOpacity: 1, interactive: false }).addTo(coucheMoi);
    plan.setView(plan.unproject(plan.project(point, 16).add([0, couvert / 2]), 16), 16, { animate: false });
  },

  // Véhicule suivi : au centre de la partie visible, sans animation (il avance par sauts d'une seconde).
  centrer(point, couvert, debut) {
    if (enZoom) return;   // ne pas couper un zoom en cours
    const z = debut ? Math.max(plan.getZoom(), 15) : plan.getZoom();
    plan.setView(plan.unproject(plan.project(point, z).add([0, couvert / 2]), z), z, { animate: false });
  },

  fermerFiches: () => plan.closePopup(),

  montrerVehicule(cle) {
    const v = vehicules.get(cle);
    if (!v) return;
    plan.setView(v.marqueur.getLatLng(), Math.max(plan.getZoom(), 16), { animate: false });
    v.marqueur.openPopup();
  },

  montrerStation(a) {
    const [lat, lon] = D.arrets[a];
    // Sans animation : pendant un zoom animé, Leaflet ne décale pas la carte pour montrer toute la fiche.
    plan.setView([lat, lon], 17, { animate: false });
    L.popup({ maxWidth: tailleFiche(), maxHeight: hauteurFiche() }).setLatLng([lat, lon]).setContent(ficheArret(a)).openOn(plan);
  }
};

// --- Démarrage -----------------------------------------------------------------
async function demarrer() {
  D = await (await fetch("data/donnees.json")).json();
  await chargerSupplements();
  afficherValidite();

  construirePanneau();
  construireCouches();
  chargerJour(new Date());
  appliquerSelection();
  afficherArrets();
  plan.on("zoomend", afficherArrets);
  plan.on("zoomend", nommerTerminus);
  plan.on("zoomend", afficherCouches);

  brancherPanneau();
  plan.on("click", () => { if (ETROIT.matches) ouvrirPanneau(false); });
  plan.on("popupopen", e => e.popup.once("remove", guetterFermeture(() => plan.closePopup(e.popup))));
  // Déplacer la carte ou ouvrir une autre fiche lâche le véhicule suivi.
  plan.on("dragstart", lacherCentre);
  plan.on("popupopen", () => { if (suivi && !vehicules.get(suivi.cle)?.marqueur.isPopupOpen()) lacherCentre(); });
  plan.on("zoomstart", () => enZoom = true);
  plan.on("zoomend", () => enZoom = false);
  ETROIT.addEventListener("change", () => plan.invalidateSize());

  const actualiser = async () => { await rafraichirRetards(); animer(); };
  actualiser();   // sans attendre : la carte reste utilisable hors ligne
  setInterval(animer, 1000);
  setInterval(actualiser, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) actualiser(); });
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
demarrer().catch(e => { console.error(e); panne("La carte n'a pas pu démarrer. Vérifiez le réseau."); });
