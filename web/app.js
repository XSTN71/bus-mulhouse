"use strict";
const GROUPES = { tram: "Tram et tram-train", bus: "Bus urbains", periurbain: "Bus périurbains", scolaire: "Scolaires" };
const TACTILE = matchMedia("(pointer: coarse)").matches;
const ETROIT = matchMedia("(max-width: 700px)");

// Préférences propres à l'appareil ; la page fonctionne sans.
function lirePreference(cle) {
  try { return JSON.parse(localStorage.getItem(cle)); } catch { return null; }
}
function garderPreference(cle, valeur) {
  try { localStorage.setItem(cle, JSON.stringify(valeur)); } catch { /* stockage indisponible */ }
}

const visibles = new Set(), vehicules = new Map();

const plan = L.map("plan", {
  preferCanvas: true,
  renderer: L.canvas({ tolerance: TACTILE ? 10 : 2 })   // arrêts plus faciles à toucher
}).setView([47.7495, 7.335], 13);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19, opacity: .65,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
}).addTo(plan);
const coucheLignes = L.layerGroup().addTo(plan);
const coucheArrets = L.layerGroup();
const coucheVehicules = L.layerGroup().addTo(plan);
const coucheMoi = L.layerGroup().addTo(plan);
const tailleFiche = () => Math.min(420, window.innerWidth - 60);

// --- Animation ----------------------------------------------------------------
function animer() {
  if (document.hidden) return;   // écran éteint : on économise la batterie
  const maintenant = new Date(), t = maintenant.getTime() / 1000;
  chargerJour(maintenant);
  const vus = new Set();
  let direct = 0;
  const { liste, annulees } = vehiculesEnCours(t, visibles);

  for (const { c, h, pos, ligne } of liste) {
    vus.add(c.cle);
    if (h.direct) direct++;

    let v = vehicules.get(c.cle);
    if (!v) {
      const tram = ligne.groupe === "tram";
      v = { marqueur: L.marker(pos.point, { zIndexOffset: tram ? 1000 : 500 }).bindPopup("", { maxWidth: tailleFiche() }) };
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

    v.marqueur.setPopupContent(ficheVehicule(ligne, c, h, pos));
  }

  for (const [cle, v] of vehicules) {
    if (!vus.has(cle)) { coucheVehicules.removeLayer(v.marqueur); vehicules.delete(cle); }
  }

  $("heure").textContent = maintenant.toLocaleTimeString("fr-FR");
  const resume = etatReseau(vus.size, direct, annulees, t);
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
  // Les bus d'abord, les trams par-dessus.
  const ordre = [...traces].sort((a, b) => (D.lignes[a[1]].groupe === "tram") - (D.lignes[b[1]].groupe === "tram"));
  for (const [t, l] of ordre) {
    const ligne = D.lignes[l], tram = ligne.groupe === "tram";
    L.polyline(D.traces[t].pts, { color: ligne.couleur, weight: tram ? 4.5 : 2.5, opacity: .8, interactive: false,
                                  dashArray: D.traces[t].droit ? "6 6" : null }).addTo(coucheLignes);
  }
  for (const a of arrets) {
    const [lat, lon] = D.arrets[a];
    L.circleMarker([lat, lon], { radius: TACTILE ? 5 : 4, color: "#1B2733", weight: 1.2, fillColor: "#FFFFFF", fillOpacity: 1 })
      .bindPopup(() => ficheArret(a), { maxWidth: tailleFiche() }).addTo(coucheArrets);
  }
}

function afficherArrets() {
  if (plan.getZoom() >= 13) coucheArrets.addTo(plan); else coucheArrets.remove();
}

// --- Autour de moi ------------------------------------------------------------
let proches = [], ici = null;

function stationsProches(point, nombre) {
  const desservis = new Set(D.parcours.flatMap(p => p.a));
  const tries = [...desservis].map(a => ({ a, m: metres(point, D.arrets[a]) })).sort((x, y) => x.m - y.m);
  const choisies = [];
  for (const s of tries) {
    const nom = D.arrets[s.a][2];
    if (!choisies.some(c => D.arrets[c.a][2] === nom && metres(D.arrets[c.a], D.arrets[s.a]) < 300)) choisies.push(s);
    if (choisies.length === nombre) break;
  }
  return choisies;
}

function afficherProches() {
  const zone = $("proches");
  if (!ici) return;
  zone.innerHTML = "<h3>Autour de moi</h3>" +
    (proches[0].m > 5000 ? '<p class="alerte">Vous êtes à plus de 5 km du réseau.</p>' : "") +
    proches.map((s, k) =>
      `<section><button class="station" data-k="${k}">${esc(D.arrets[s.a][2])} <span class="discret">${Math.round(s.m)} m</span></button>` +
      `${departs(s.a, 3)}</section>`).join("") +
    '<p class="discret">Distances à vol d\'oiseau.</p>';
  zone.querySelectorAll("[data-k]").forEach(b => b.onclick = () => {
    const a = proches[+b.dataset.k].a, [lat, lon] = D.arrets[a];
    ouvrirPanneau(false);
    plan.setView([lat, lon], 17);
    L.popup({ maxWidth: tailleFiche() }).setLatLng([lat, lon]).setContent(ficheArret(a)).openOn(plan);
  });
}

function autourDeMoi() {
  const bouton = $("ici");
  const echec = texte => {
    bouton.disabled = false;
    $("proches").innerHTML = `<p class="erreur">${texte}</p>`;
    ouvrirPanneau(true);
  };
  if (!navigator.geolocation) return echec("Cet appareil ne fournit pas de position.");
  bouton.disabled = true;
  navigator.geolocation.getCurrentPosition(p => {
    bouton.disabled = false;
    ici = [p.coords.latitude, p.coords.longitude];
    proches = stationsProches(ici, 5);
    coucheMoi.clearLayers();
    L.circle(ici, { radius: p.coords.accuracy, weight: 1, fillOpacity: .08, interactive: false }).addTo(coucheMoi);
    L.circleMarker(ici, { radius: 7, color: "#FFFFFF", weight: 3, fillColor: "#1F5A8C", fillOpacity: 1, interactive: false }).addTo(coucheMoi);
    afficherProches();
    ouvrirPanneau(true);
    $("panneau").scrollTop = 0;
    // Sur téléphone le panneau couvre le bas : on centre sur la partie visible.
    const couvert = ETROIT.matches ? $("panneau").offsetHeight : 0;
    plan.setView(plan.unproject(plan.project(ici, 16).add([0, couvert / 2]), 16), 16, { animate: false });
  }, e => echec(e.code === 1 ? "Position refusée : autorisez la localisation pour ce site." : "Position introuvable."),
  { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}

// --- Panneau -------------------------------------------------------------------
function ouvrirPanneau(ouvert) {
  document.body.classList.toggle("panneau-ouvert", ouvert);
  $("menu").setAttribute("aria-expanded", ouvert);
}

// --- Couches « autour du réseau » -------------------------------------------
const COUCHES = {
  velocite:    { titre: "VéloCité (en direct)", symbole: "12", periode: 60 },
  parkings:    { titre: "Parkings et P+Tram", symbole: "P" },
  autopartage: { titre: "Autopartage", symbole: "A" },
  recharge:    { titre: "Recharge électrique", symbole: "⚡" },
  arceaux:     { titre: "Arceaux vélo (zoom 15)", symbole: "•", zoomMini: 15 }
};

const icone = (classe, symbole) => L.divIcon({ className: `poi ${classe}`, iconSize: [22, 20], html: `<div>${esc(symbole)}</div>` });

function fiche(p, maj) {
  return `<b>${esc(p.titre)}</b><br>` + p.details.map(esc).join("<br>") +
    (p.url ? `<br><a href="${esc(p.url)}" target="_blank" rel="noopener">Site du parking</a>` : "") +
    (maj ? `<br><span class="discret">relevé à ${hhmm(maj)}</span>` : "") +
    `<br>${itineraire(p.lat, p.lon, p.titre)}`;
}

function marqueur(nom, p, maj) {
  if (nom === "arceaux") {
    const teinte = getComputedStyle(document.documentElement).getPropertyValue("--texte-discret").trim();
    return L.circleMarker([p.lat, p.lon], { radius: 3, weight: 1, color: teinte, fillColor: teinte, fillOpacity: .8 })
      .bindPopup(fiche(p), { maxWidth: tailleFiche() });
  }
  let classe = nom, symbole = p.symbole;
  if (nom === "velocite") {
    symbole = p.velos;
    classe += p.velos === 0 ? " vide" : p.velos <= 2 ? " peu" : "";
  }
  // Sous les véhicules, toujours.
  return L.marker([p.lat, p.lon], { icon: icone(classe, symbole), zIndexOffset: -2000, title: p.titre })
    .bindPopup(fiche(p, nom === "velocite" ? maj : 0), { maxWidth: tailleFiche() });
}

function afficherCouche(c) {
  const voulue = c.case.checked && plan.getZoom() >= (c.zoomMini || 0);
  if (voulue) c.groupe.addTo(plan); else c.groupe.remove();
}

async function chargerCouche(nom) {
  const c = COUCHES[nom];
  let r;
  try {
    r = await lireCouche(nom);
  } catch {
    c.etat.textContent = "indisponible (pas de réseau ?)";
    return;
  }
  c.etat.textContent = "";
  // Ne pas refermer la fiche que l'utilisateur est en train de lire.
  let ouverte = null;
  c.groupe.eachLayer(m => { if (m.isPopupOpen()) ouverte = m.getLatLng(); });
  c.groupe.clearLayers();
  for (const p of r.points) {
    const m = marqueur(nom, p, r.maj).addTo(c.groupe);
    if (ouverte && ouverte.equals([p.lat, p.lon])) m.openPopup();
  }
  c.chargee = true;
}

function construireCouches() {
  const cochees = new Set(lirePreference("couches") ?? []);
  for (const [nom, c] of Object.entries(COUCHES)) {
    const ligne = document.createElement("label");
    ligne.className = "couche";
    ligne.innerHTML = `<input type="checkbox"><span class="poi ${nom}"><div>${c.symbole}</div></span><span>${c.titre}</span>`;
    c.etat = document.createElement("div");
    c.etat.className = "erreur discret";
    c.case = ligne.querySelector("input");
    c.groupe = L.layerGroup();
    c.activer = async () => {
      afficherCouche(c);
      if (c.case.checked && (!c.chargee || c.periode)) await chargerCouche(nom);
      afficherCouche(c);
    };
    c.case.onchange = () => {
      garderPreference("couches", Object.keys(COUCHES).filter(n => COUCHES[n].case.checked));
      c.activer();
    };
    if (c.periode) setInterval(() => { if (c.case.checked && !document.hidden) chargerCouche(nom); }, c.periode * 1000);
    $("couches").append(ligne, c.etat);
    if (cochees.has(nom)) { c.case.checked = true; c.activer(); }
  }
  plan.on("zoomend", () => Object.values(COUCHES).forEach(afficherCouche));
}

// --- Choix des lignes ------------------------------------------------------------
function appliquerSelection() {
  document.querySelectorAll(".puce").forEach(b => b.setAttribute("aria-pressed", visibles.has(+b.dataset.l)));
  dessinerReseau();
  animer();
}

function changerSelection() {
  garderPreference("lignes", [...visibles].map(i => D.lignes[i].nom));
  appliquerSelection();
}

function construirePanneau() {
  const zone = $("lignes");
  const gardees = lirePreference("lignes");
  D.lignes.forEach((l, i) => {
    if (gardees ? gardees.includes(l.nom) : l.groupe !== "scolaire") visibles.add(i);
  });
  for (const [groupe, titre] of Object.entries(GROUPES)) {
    const membres = D.lignes.map((l, i) => [l, i]).filter(([l]) => l.groupe === groupe)
      .sort((a, b) => a[0].nom.localeCompare(b[0].nom, "fr", { numeric: true }));
    if (!membres.length) continue;
    const h = document.createElement("h3");
    h.textContent = titre;
    h.className = "groupe";
    h.title = "Afficher ou masquer tout le groupe";
    h.onclick = () => {
      const tous = membres.every(([, i]) => visibles.has(i));
      membres.forEach(([, i]) => tous ? visibles.delete(i) : visibles.add(i));
      changerSelection();
    };
    const puces = document.createElement("div");
    puces.className = "puces";
    for (const [l, i] of membres) {
      const b = document.createElement("button");
      b.className = "puce";
      b.dataset.l = i;
      b.textContent = l.nom;
      b.title = l.long;
      b.style.background = l.couleur;
      b.style.color = l.texte;
      b.onclick = () => { visibles.has(i) ? visibles.delete(i) : visibles.add(i); changerSelection(); };
      puces.append(b);
    }
    zone.append(h, puces);
  }
  document.querySelectorAll("[data-choix]").forEach(b => b.onclick = () => {
    visibles.clear();
    D.lignes.forEach((l, i) => {
      if (b.dataset.choix === "tout" || (b.dataset.choix === "tram" && l.groupe === "tram")) visibles.add(i);
    });
    changerSelection();
  });
}

// --- Démarrage -----------------------------------------------------------------
async function demarrer() {
  D = await (await fetch("data/donnees.json")).json();
  const jj = s => `${s.slice(6)}/${s.slice(4, 6)}/${s.slice(0, 4)}`;
  const perimes = aaaammjj(new Date()) > D.validite[1];
  $("validite").textContent = `Horaires valables du ${jj(D.validite[0])} au ${jj(D.validite[1])}.` +
    (D.recupere ? ` Récupérés le ${jj(D.recupere)}.` : "") +
    (perimes ? " Ils sont périmés." : "");
  $("validite").classList.toggle("erreur", perimes);

  construirePanneau();
  construireCouches();
  chargerJour(new Date());
  appliquerSelection();
  afficherArrets();
  plan.on("zoomend", afficherArrets);

  $("ici").disabled = false;
  $("ici").onclick = autourDeMoi;
  $("menu").onclick = () => ouvrirPanneau(!document.body.classList.contains("panneau-ouvert"));
  $("fermer").onclick = () => ouvrirPanneau(false);
  plan.on("click", () => { if (ETROIT.matches) ouvrirPanneau(false); });
  ETROIT.addEventListener("change", () => plan.invalidateSize());

  const actualiser = async () => { await rafraichirRetards(); animer(); };
  actualiser();   // sans attendre : la carte reste utilisable hors ligne
  setInterval(animer, 1000);
  setInterval(actualiser, 30000);
  setInterval(() => { if (!document.hidden) afficherProches(); }, 30000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    actualiser();
    afficherProches();
    for (const [nom, c] of Object.entries(COUCHES)) if (c.periode && c.case.checked) chargerCouche(nom);
  });
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
demarrer().catch(e => { $("compte").textContent = "Erreur : " + e.message; });
