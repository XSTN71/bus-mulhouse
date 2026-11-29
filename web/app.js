"use strict";
const GROUPES = { tram: "Tram et tram-train", bus: "Bus urbains", periurbain: "Bus périurbains", scolaire: "Scolaires" };
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const badge = l => `<span class="badge" style="background:${esc(l.couleur)};color:${esc(l.texte)}">${esc(l.nom)}</span>`;
const hhmm = t => new Date(t * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const TACTILE = matchMedia("(pointer: coarse)").matches;
const ETROIT = matchMedia("(max-width: 700px)");

// Préférences propres à l'appareil ; la page fonctionne sans.
function lirePreference(cle) {
  try { return JSON.parse(localStorage.getItem(cle)); } catch { return null; }
}
function garderPreference(cle, valeur) {
  try { localStorage.setItem(cle, JSON.stringify(valeur)); } catch { /* stockage indisponible */ }
}

let D, retards = { ts: 0, courses: {} };
let actives = [], jourActif = "";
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

// --- Calendrier --------------------------------------------------------------
const aaaammjj = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;

function enService(s, d) {
  const jour = aaaammjj(d);
  if (s.moins.includes(jour)) return false;
  if (s.plus.includes(jour)) return true;
  return jour >= s.d && jour <= s.f && s.j[(d.getDay() + 6) % 7] === "1";
}

// Courses de la veille (passages après minuit) et du jour.
// L'appareil doit être réglé sur le fuseau de Mulhouse.
function chargerJour(maintenant) {
  const cle = aaaammjj(maintenant);
  if (cle === jourActif) return;
  jourActif = cle;
  actives = [];
  for (const decalage of [-1, 0]) {
    const midi = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate() + decalage, 12);
    const base = midi.getTime() / 1000 - 12 * 3600;   // référence horaire GTFS
    const ok = D.services.map(s => enService(s, midi));
    for (const [id, p, f, depart, s] of D.courses) {
      if (!ok[s]) continue;
      const profil = D.profils[f];
      actives.push({ cle: id + "|" + aaaammjj(midi), id, p: D.parcours[p], profil,
                     debut: base + depart, fin: base + depart + profil[profil.length - 1] });
    }
  }
}

// --- Horaires corrigés --------------------------------------------------------
function horaires(c) {
  const n = c.p.a.length;
  const arr = new Array(n), dep = new Array(n), saute = new Array(n).fill(false);
  for (let i = 0; i < n; i++) { arr[i] = c.debut + c.profil[2 * i]; dep[i] = c.debut + c.profil[2 * i + 1]; }
  const rt = retards.courses[c.id];
  if (!rt) return { arr, dep, saute, direct: false, annule: false, retard: null };

  const connus = c.p.q.map((seq, i) => {
    const u = rt.arrets[seq];
    if (!u) return null;
    const [ah, ar, dh, dr, passe] = u;
    saute[i] = !!passe;
    const a = ah != null ? ah - arr[i] : ar;
    const d = dh != null ? dh - dep[i] : dr;
    if (a == null && d == null) return null;
    return [a ?? d, d ?? a];
  });
  const premier = connus.find(x => x);
  // Un écart de plus de 2 h désigne la même course un autre jour.
  if (!rt.annule && (!premier || Math.abs(premier[0]) > 7200)) return { arr, dep, saute, direct: false, annule: false, retard: null };

  let report = premier ? premier[0] : 0, precedent = -Infinity;
  const retard = new Array(n);
  for (let i = 0; i < n; i++) {
    const k = connus[i] ?? [report, report];
    report = k[1];
    retard[i] = k[1];
    arr[i] = Math.max(precedent, arr[i] + k[0]);
    dep[i] = Math.max(arr[i], dep[i] + k[1]);
    precedent = dep[i];
  }
  return { arr, dep, saute, direct: true, annule: rt.annule, retard };
}

// --- Position -----------------------------------------------------------------
function pointSurTrace(trace, s) {
  const { pts, cum } = trace;
  let bas = 0, haut = cum.length - 1;
  while (haut - bas > 1) { const m = (bas + haut) >> 1; if (cum[m] <= s) bas = m; else haut = m; }
  const longueur = cum[haut] - cum[bas];
  const u = longueur ? Math.min(1, Math.max(0, (s - cum[bas]) / longueur)) : 0;
  return [pts[bas][0] + u * (pts[haut][0] - pts[bas][0]), pts[bas][1] + u * (pts[haut][1] - pts[bas][1])];
}

function position(c, h, t) {
  const n = c.p.a.length;
  if (t < h.arr[0] || t > h.arr[n - 1]) return null;
  let i = 0;
  while (i < n - 1 && h.arr[i + 1] <= t) i++;
  const trace = D.traces[c.p.t];
  if (i === n - 1 || t <= h.dep[i]) return { point: pointSurTrace(trace, c.p.d[i]), suivant: i };
  const duree = h.arr[i + 1] - h.dep[i];
  const u = duree > 0 ? (t - h.dep[i]) / duree : 1;
  return { point: pointSurTrace(trace, c.p.d[i] + u * (c.p.d[i + 1] - c.p.d[i])), suivant: i + 1 };
}

function texteRetard(sec) {
  const m = Math.round(sec / 60);
  if (m === 0) return "à l'heure";
  return m > 0 ? `<span class="alerte">retard ${m} min</span>` : `<span class="succes">avance ${-m} min</span>`;
}

// --- Animation ----------------------------------------------------------------
function animer() {
  if (document.hidden) return;   // écran éteint : on économise la batterie
  const maintenant = new Date(), t = maintenant.getTime() / 1000;
  chargerJour(maintenant);
  const fraicheur = retards.ts ? t - retards.ts : Infinity;
  const vus = new Set();
  let direct = 0, annulees = 0;

  for (const c of actives) {
    if (t < c.debut - 900 || t > c.fin + 3600) continue;
    const ligne = D.lignes[c.p.l];
    if (!visibles.has(c.p.l)) continue;
    const h = horaires(c);
    const pos = position(c, h, t);
    if (!pos) continue;
    if (h.annule) { annulees++; continue; }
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
        className: `vehicule ${ligne.groupe} ${h.direct ? "" : "theorique"}`,
        iconSize: [Math.max(24, 8 + 7 * ligne.nom.length), 22],
        html: `<div style="background:${esc(ligne.couleur)};color:${esc(ligne.texte)}">${esc(ligne.nom)}</div>`
      }));
    }
    v.marqueur.setLatLng(pos.point);

    const j = pos.suivant;
    v.marqueur.setPopupContent(
      `${badge(ligne)} <b>→ ${esc(c.p.dir)}</b><br>` +
      `Prochain arrêt : ${esc(D.arrets[c.p.a[j]][2])} à ${hhmm(h.arr[j])}<br>` +
      (h.direct ? texteRetard(h.retard[j]) : '<span class="discret">horaire théorique</span>'));
  }

  for (const [cle, v] of vehicules) {
    if (!vus.has(cle)) { coucheVehicules.removeLayer(v.marqueur); vehicules.delete(cle); }
  }

  $("heure").textContent = maintenant.toLocaleTimeString("fr-FR");
  $("compte").textContent = `${vus.size} véhicules, ${direct} en temps réel` + (annulees ? ` · ${annulees} annulé(s)` : "");
  $("etat").textContent = fraicheur < 180 ? "" : "· Temps réel indisponible : horaires théoriques";
}

async function rafraichirRetards() {
  if (document.hidden) return;
  try {
    const reponse = await fetch(URL_RT, { cache: "no-store" });
    if (!reponse.ok) throw new Error(reponse.status);
    const r = lireRetards(new Uint8Array(await reponse.arrayBuffer()));
    retards = Date.now() / 1000 - r.ts < 180 ? r : { ts: 0, courses: {} };
  } catch {
    // Coupure brève : on garde le dernier relevé tant qu'il a moins de 3 min.
    if (Date.now() / 1000 - retards.ts >= 180) retards = { ts: 0, courses: {} };
  }
}

// --- Lignes et arrêts -----------------------------------------------------------
const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 74700);

// Une station = les quais de même nom à moins de 200 m du quai choisi.
function quaisVoisins(arret) {
  const ici = D.arrets[arret];
  return new Set(D.arrets.map((a, i) => [a, i])
    .filter(([a]) => a[2] === ici[2] && metres(a, ici) < 200)
    .map(([, i]) => i));
}

function departs(arret, nombre) {
  const t = Date.now() / 1000, passages = [], quais = quaisVoisins(arret);
  for (const c of actives) {
    if (c.fin + 3600 < t || c.debut > t + 4 * 3600) continue;
    const i = c.p.a.findIndex(a => quais.has(a));
    if (i < 0 || i === c.p.a.length - 1) continue;   // terminus : pas de départ
    const h = horaires(c);
    if (h.annule || h.saute[i] || h.dep[i] < t) continue;
    passages.push({ quand: h.dep[i], c, h, i });
  }
  passages.sort((a, b) => a.quand - b.quand);
  const lignes = passages.slice(0, nombre).map(x =>
    `<div class="passage">${hhmm(x.quand)} ${badge(D.lignes[x.c.p.l])} ${esc(x.c.p.dir)} ` +
    (x.h.direct ? texteRetard(x.h.retard[x.i]) : '<span class="discret">théorique</span>') + "</div>");
  return lignes.join("") || "<div>Aucun départ dans les 4 h.</div>";
}

// Android : « geo: » ouvre l'application GPS du téléphone. Ailleurs : Google Maps.
const ANDROID = /Android/i.test(navigator.userAgent);
function itineraire(lat, lon, nom) {
  const url = ANDROID
    ? `geo:0,0?q=${lat},${lon}(${encodeURIComponent(nom.replace(/[()]/g, " "))})`
    : `https://www.google.com/maps/dir/?api=1&destination=${lat}%2C${lon}`;
  return `<a class="y-aller" href="${esc(url)}"${ANDROID ? "" : ' target="_blank" rel="noopener"'}>Y aller</a>`;
}

const ficheArret = a => {
  const [lat, lon, nom] = D.arrets[a];
  return `<b>${esc(nom)}</b>${departs(a, 8)}${itineraire(lat, lon, `Arrêt ${nom}`)}`;
};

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
