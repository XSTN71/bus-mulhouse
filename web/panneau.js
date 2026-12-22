"use strict";
// Panneau commun aux cartes 2D (app.js) et 3D (3d.js) : préférences, choix des lignes, services,
// « Autour de moi ». Chaque page définit un objet « carte » avec ce qui dépend du moteur d'affichage :
//   zoom()                   zoom à l'échelle de Leaflet
//   redessiner()             lignes et arrêts d'après « visibles », puis véhicules
//   creerGroupe(nom)         { afficher(oui), remplir(points, maj) } pour un service
//   montrerPosition(point, precision, couvert)   couvert : pixels cachés par le panneau en bas
//   montrerStation(arret)

const GROUPES = { tram: "Tram et tram-train", train: "Trains SNCF", bus: "Bus urbains", periurbain: "Bus périurbains", fluo: "Cars Fluo", fluoscol: "Cars Fluo scolaires", scolaire: "Scolaires" };
const TACTILE = matchMedia("(pointer: coarse)").matches;
// Écran où le panneau se replie : étroit, ou peu haut (téléphone en paysage).
const ETROIT = matchMedia("(max-width: 700px), (max-height: 500px)");
const BAS = matchMedia("(max-height: 500px)");   // peu haut : le panneau s'ouvre sur le côté
const visibles = new Set();

// Préférences propres à l'appareil ; la page fonctionne sans.
function lirePreference(cle) {
  try { return JSON.parse(localStorage.getItem(cle)); } catch { return null; }
}
function garderPreference(cle, valeur) {
  try { localStorage.setItem(cle, JSON.stringify(valeur)); } catch { /* stockage indisponible */ }
}

// Le bouton « retour » d'Android (Échap sur PC) ferme ce qui est ouvert au lieu de quitter l'application.
// Rend la fonction à appeler quand la fermeture s'est faite autrement.
function guetterFermeture(fermer) {
  if (!window.CloseWatcher) return () => {};
  const guetteur = new CloseWatcher();
  guetteur.onclose = fermer;
  return () => guetteur.destroy();
}

// Mesure d'audience (Umami) : actions anonymes, jamais de position ni de nom d'arrêt (voir les mentions légales).
// Le script Umami se charge en différé : un appel arrivé avant lui attend la fin du chargement de la page.
function mesurer(nom, donnees) {
  const envoyer = () => { try { window.umami?.track(nom, donnees); } catch { /* bloqué ou absent : sans effet */ } };
  if (window.umami || document.readyState === "complete") envoyer();
  else addEventListener("load", envoyer, { once: true });
}

// --- Passage 2D ↔ 3D -------------------------------------------------------------
// La vue quittée sert de départ à l'autre carte, et à la même après un rechargement.
// Gardée dans l'onglet (sessionStorage), jamais dans l'adresse : l'adresse des pages part dans la mesure d'audience.
// carte.vue() rend { lat, lon, zoom } (zoom à l'échelle de Leaflet), plus pitch et bearing en 3D.
// Le véhicule suivi passe aussi, avec l'état du centrage.
function garderVue() {
  // La 2D n'a ni inclinaison ni orientation : celles de la 3D restent pour le retour en 3D.
  const { pitch, bearing } = vueGardee() ?? {};
  const vehicule = suivi && { cle: suivi.cle, centrer: suivi.centrer };
  try { sessionStorage.setItem("vue", JSON.stringify({ pitch, bearing, ...carte.vue(), suivi: vehicule })); } catch { /* stockage indisponible ou carte pas prête */ }
}

function vueGardee() {
  try {
    const v = JSON.parse(sessionStorage.getItem("vue"));
    return [v?.lat, v?.lon, v?.zoom].every(Number.isFinite) ? v : null;
  } catch { return null; }
}

// « pagehide » couvre le lien, le retour et le rechargement ; « hidden » un téléphone qui ferme l'onglet sans prévenir.
addEventListener("pagehide", garderVue);
document.addEventListener("visibilitychange", () => { if (document.hidden) garderVue(); });

let finPanneau = null;

function ouvrirPanneau(ouvert) {
  document.body.classList.toggle("panneau-ouvert", ouvert);
  $("menu").setAttribute("aria-expanded", ouvert);
  if (ouvert && ETROIT.matches) finPanneau ??= guetterFermeture(() => ouvrirPanneau(false));
  else { finPanneau?.(); finPanneau = null; }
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
    mesurer("autour-de-moi-arret", { rang: +b.dataset.k + 1 });
    lacherCentre();
    ouvrirPanneau(false);
    carte.montrerStation(proches[+b.dataset.k].a);
  });
}

function autourDeMoi() {
  const bouton = $("ici");
  const echec = (texte, resultat) => {
    mesurer("autour-de-moi", { resultat });
    bouton.disabled = false;
    $("proches").innerHTML = `<p class="erreur">${texte}</p>`;
    ouvrirPanneau(true);
  };
  if (!navigator.geolocation) return echec("Cet appareil ne fournit pas de position.", "indisponible");
  bouton.disabled = true;
  navigator.geolocation.getCurrentPosition(p => {
    mesurer("autour-de-moi", { resultat: "ok" });
    bouton.disabled = false;
    ici = [p.coords.latitude, p.coords.longitude];
    lacherCentre();
    proches = stationsProches(ici, 5);
    afficherProches();
    ouvrirPanneau(true);
    $("panneau").scrollTop = 0;
    // En portrait le panneau couvre le bas : on centre sur la partie visible.
    carte.montrerPosition(ici, p.coords.accuracy, ETROIT.matches && !BAS.matches ? $("panneau").offsetHeight : 0);
  }, e => e.code === 1 ? echec("Position refusée : autorisez la localisation pour ce site.", "refusee")
                     : echec("Position introuvable.", "introuvable"),
  { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}

// --- Suivre un véhicule ---------------------------------------------------------
// La carte garde le véhicule au centre ; le panneau liste ses arrêts suivants. Toucher ou déplacer
// la carte lâche le centrage, « Recentrer » le reprend. Chaque page appelle suivreVehicule() à chaque image.
let suivi = null;   // { cle, centrer, debut, html }

const boutonSuivre = c => `<button class="btn-primaire" data-suivre="${esc(c.cle)}">Suivre</button>`;

// repris : suivi venu de l'autre carte, { cle, centrer }.
function suivre(cle, repris = null) {
  const c = actives.find(x => x.cle === cle);
  if (!c) return;
  if (!repris) mesurer("suivi", { groupe: D.lignes[c.p.l].groupe });   // une reprise n'est pas un nouveau suivi
  // Repris sans centrage : la personne regardait ailleurs, on ne la ramène pas.
  suivi = { cle, centrer: repris?.centrer ?? true, debut: true, html: "" };
  carte.fermerFiches();
  ouvrirPanneau(true);
  $("panneau").scrollTop = 0;
  animer();
}

// Suivi en cours sur l'autre carte (ou avant un rechargement) : il continue ici, si le véhicule roule encore.
function reprendreSuivi() {
  const ancien = vueGardee()?.suivi;
  if (!ancien || !vehiculesEnCours(Date.now() / 1000, visibles).liste.some(x => x.c.cle === ancien.cle)) return;
  suivre(ancien.cle, ancien);
}

function arreterSuivi() {
  suivi = null;
  $("suivi").innerHTML = "";
}

// Ce que la personne fait sur la carte passe avant le centrage.
function lacherCentre() {
  if (suivi?.centrer) suivi.centrer = false;
}

function delai(sec) {
  const m = Math.floor(sec / 60);
  if (m < 1) return "moins d'1 min";
  return m < 60 ? `dans ${m} min` : `dans ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

function listeSuivi({ c, h, pos }, t) {
  const n = c.p.a.length, lignes = [];
  for (let i = pos.suivant; i < n; i++) {
    const nom = esc(D.arrets[c.p.a[i]][2]);
    if (h.saute[i]) {
      lignes.push(`<li class="supprime"><span class="heure"><s>${hhmm(h.arr[i])}</s></span><span><s>${nom}</s> <span class="erreur">non desservi</span></span></li>`);
      continue;
    }
    const quand = h.arr[i] <= t ? "à l'arrêt" : delai(h.arr[i] - t);
    lignes.push(`<li><span class="heure">${hhmm(h.arr[i])}</span><span>${nom}</span><span class="discret">${quand}</span></li>`);
  }
  // Un train est coupé à la gare qui suit la zone : son vrai terminus est plus loin.
  const dernier = D.arrets[c.p.a[n - 1]][2];
  const suite = c.p.train && dernier !== c.p.dir ? `<p class="discret">La liste s'arrête à ${esc(dernier)}. Le train continue jusqu'à ${esc(c.p.dir)}.</p>` : "";
  return `<ol>${lignes.join("")}</ol>${suite}`;
}

function suivreVehicule(liste, t) {
  if (!suivi) return;
  const e = liste.find(x => x.c.cle === suivi.cle);
  let html;
  if (!e) {
    html = '<h3>Suivi</h3><p>Ce véhicule n\'est plus sur la carte : course terminée, annulée ou ligne masquée.</p>' +
      '<div class="boutons"><button data-suivi="arreter">Fermer</button></div>';
  } else {
    const etat = e.h.direct ? `Avec le retard annoncé : ${texteRetard(e.h.retard[e.pos.suivant])}` : "Horaire théorique, sans retard connu";
    // Les boutons avant la liste : une ligne de bus a parfois plus de 30 arrêts.
    html = `<h3>Suivi ${nomCourse(e.c)} → ${esc(e.c.p.dir)}</h3><p class="discret">${etat}. Heures estimées, pas de GPS.</p>` +
      '<div class="boutons">' + (suivi.centrer ? "" : '<button class="btn-primaire" data-suivi="recentrer">Recentrer</button>') +
      '<button data-suivi="arreter">Arrêter le suivi</button></div>' + listeSuivi(e, t);
    if (suivi.centrer) {
      // En portrait le panneau couvre le bas : on centre sur la partie visible.
      const couvert = ETROIT.matches && !BAS.matches && document.body.classList.contains("panneau-ouvert") ? $("panneau").offsetHeight : 0;
      carte.centrer(e.pos.point, couvert, suivi.debut);
      suivi.debut = false;
    }
  }
  // Récrire seulement si le texte change : sinon les boutons disparaissent sous le doigt.
  if (html !== suivi.html) $("suivi").innerHTML = suivi.html = html;
}

// --- Recherche d'un arrêt ou d'un véhicule ---------------------------------------
// Sans accents ni majuscules : « gare centrale » trouve « GARE CENTRALE », « eglise » trouve « Église ».
const normaliser = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, " ").trim();

let nomsArrets = [];   // [{ a, nom }] : un arrêt par nom, sauf homonymes éloignés

function preparerRecherche() {
  const desservis = [...new Set(D.parcours.flatMap(p => p.a))];
  nomsArrets = [];
  for (const a of desservis) {
    const nom = D.arrets[a][2];
    if (!nomsArrets.some(x => D.arrets[x.a][2] === nom && metres(D.arrets[x.a], D.arrets[a]) < 500)) {
      nomsArrets.push({ a, nom: normaliser(nom) });
    }
  }
}

function chercher(texte) {
  // « ligne 2 », « tram 1 », « bus C5 » : le mot devant ne compte pas.
  const q = normaliser(texte).replace(/^(ligne|tram|bus|train) /, "");
  if (!q) return [];
  // Le nom exact d'abord, puis ceux qui commencent par le texte, puis les plus proches du centre de la carte :
  // « gare » donne la gare de Mulhouse avant celle de Bantzenheim.
  const { lat, lon } = carte.vue(), centre = [lat, lon];
  const rang = x => [x.nom !== q, !x.nom.startsWith(q), metres(centre, D.arrets[x.a])];
  const avant = (x, y) => { const [a, b] = [rang(x), rang(y)]; return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; };
  const arrets = q.length < 2 ? [] : nomsArrets
    .filter(x => x.nom.includes(q))
    .sort(avant)
    .slice(0, 8)
    .map(x => ({ type: "arret", a: x.a }));
  // Véhicules des lignes affichées : par ligne, par numéro de train, ou par direction.
  const { liste } = vehiculesEnCours(Date.now() / 1000, visibles);
  // « 2 » cherche la ligne 2, pas les 200 à 217 ; « C5 » trouve C5a et C5b.
  const exacte = D.lignes.some(l => normaliser(l.nom) === q);
  const vehicules = liste
    .filter(e => (exacte ? normaliser(e.ligne.nom) === q : normaliser(e.ligne.nom).startsWith(q)) || (e.c.numero && normaliser(e.c.numero).startsWith(q)) ||
                 (q.length >= 3 && normaliser(e.c.p.dir).includes(q)))
    .sort((x, y) => x.ligne.nom.localeCompare(y.ligne.nom, "fr", { numeric: true }) || x.c.p.dir.localeCompare(y.c.p.dir, "fr"))
    .slice(0, 8)
    .map(e => ({ type: "vehicule", e }));
  return [...arrets, ...vehicules];
}

function afficherResultats() {
  const zone = $("resultats"), texte = $("recherche").value;
  const trouves = chercher(texte);
  zone.resultats = trouves;
  if (!normaliser(texte)) { zone.innerHTML = ""; return; }
  zone.innerHTML = trouves.length
    ? trouves.map((r, k) => r.type === "arret"
        ? `<button class="resultat" data-r="${k}">${esc(D.arrets[r.a][2])} <span class="discret">${estGare(r.a) ? "gare" : "arrêt"}</span></button>`
        : `<button class="resultat" data-r="${k}">${nomCourse(r.e.c)} → ${esc(r.e.c.p.dir)} ` +
          `<span class="discret">prochain arrêt ${esc(D.arrets[r.e.c.p.a[r.e.pos.suivant]][2])}</span></button>`).join("")
    : '<p class="discret">Aucun arrêt ni véhicule en circulation sur les lignes affichées.</p>';
}

function choisirResultat(r) {
  if (!r) return;
  mesurer("recherche", { type: r.type });   // le type seulement, jamais le texte cherché
  lacherCentre();
  $("resultats").innerHTML = "";
  $("recherche").blur();   // ferme le clavier du téléphone
  ouvrirPanneau(false);
  if (r.type === "arret") carte.montrerStation(r.a);
  else carte.montrerVehicule(r.e.c.cle);
}

function brancherRecherche() {
  preparerRecherche();
  const champ = $("recherche");
  champ.disabled = false;
  champ.oninput = afficherResultats;
  champ.onkeydown = e => {
    if (e.key === "Enter") { e.preventDefault(); choisirResultat($("resultats").resultats?.[0]); }
    if (e.key === "Escape") { champ.value = ""; afficherResultats(); }
  };
  $("resultats").onclick = e => {
    const b = e.target.closest("[data-r]");
    if (b) choisirResultat($("resultats").resultats[+b.dataset.r]);
  };
}

// Fiches d'arrêt ouvertes : les départs passés s'en vont, les retards se mettent à jour.
function actualiserFiches() {
  if (document.hidden) return;
  for (const zone of document.querySelectorAll("[data-arret], [data-arrivees]")) {
    const arrivees = "arrivees" in zone.dataset, a = +(arrivees ? zone.dataset.arrivees : zone.dataset.arret);
    const liste = departs(a, gare(a) ? 5 : 8, arrivees);
    if (zone.liste !== liste) zone.innerHTML = zone.liste = liste;
  }
}

// --- Couches « autour du réseau » -------------------------------------------
const COUCHES = {
  velocite:    { titre: "VéloCité (en direct)", symbole: "12", periode: 60 },
  parkings:    { titre: "Parkings et P+Tram", symbole: "P" },
  autopartage: { titre: "Autopartage", symbole: "A" },
  recharge:    { titre: "Recharge électrique", symbole: "⚡" },
  fontaines:   { titre: "Fontaines d'eau potable", symbole: "F" },
  arceaux:     { titre: "Arceaux vélo (zoom 15)", symbole: "•", zoomMini: 15 },
  arbres:      { titre: "Arbres de la Ville (zoom 16)", symbole: "", zoomMini: 16 }
};

// Classe de couleur et texte du repère d'un point de service.
function apparence(nom, p) {
  if (nom !== "velocite") return { classe: nom, symbole: p.symbole };
  if (p.perime) return { classe: nom + " perime", symbole: "?" };
  return { classe: nom + (p.velos === 0 ? " vide" : p.velos <= 2 ? " peu" : ""), symbole: String(p.velos) };
}

function fiche(p, maj) {
  return `<b>${esc(p.titre)}</b><br>` + p.details.map(esc).join("<br>") +
    (p.url ? `<br><a href="${esc(p.url)}" target="_blank" rel="noopener">Site du parking</a>` : "") +
    (maj ? `<br><span class="discret">relevé à ${hhmm(maj)}</span>` : "") +
    (p.date ? `<br><span class="discret">Données du ${new Date(p.date).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}</span>` : "") +
    `<br>${itineraire(p.lat, p.lon, p.titre)}`;
}

function afficherCouche(c) {
  c.groupe.afficher(c.case.checked && carte.zoom() >= (c.zoomMini || 0));
}

const afficherCouches = () => Object.values(COUCHES).forEach(afficherCouche);

// Station dont on ne connaît plus le nombre de vélos : elle reste sur la carte, sans chiffre.
const sansChiffres = p => ({ ...p, perime: true, details: ["Nombre de vélos inconnu : le service ne répond pas."] });

async function chargerCouche(nom) {
  const c = COUCHES[nom];
  let r;
  try {
    r = await lireCouche(nom);
  } catch {
    c.etat.textContent = "indisponible (pas de réseau ?)";
    // Des vélos comptés il y a plus de 3 min induiraient en erreur.
    if (c.periode && c.chargee && Date.now() - c.lu > 180000) c.groupe.remplir(c.points.map(sansChiffres), 0);
    return;
  }
  c.etat.textContent = "";
  c.points = r.points;
  c.lu = Date.now();
  c.groupe.remplir(r.points, r.maj);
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
    c.groupe = carte.creerGroupe(nom);
    c.activer = async () => {
      afficherCouche(c);
      if (c.case.checked && (!c.chargee || c.periode)) await chargerCouche(nom);
      afficherCouche(c);
    };
    c.case.onchange = () => {
      mesurer("service", { nom, etat: c.case.checked ? "affiche" : "masque" });
      garderPreference("couches", Object.keys(COUCHES).filter(n => COUCHES[n].case.checked));
      c.activer();
    };
    if (c.periode) setInterval(() => { if (c.case.checked && !document.hidden) chargerCouche(nom); }, c.periode * 1000);
    $("couches").append(ligne, c.etat);
    if (cochees.has(nom)) { c.case.checked = true; c.activer(); }
  }
}

// --- Choix des lignes ------------------------------------------------------------
function appliquerSelection() {
  document.querySelectorAll(".puce").forEach(b => b.setAttribute("aria-pressed", visibles.has(+b.dataset.l)));
  carte.redessiner();
}

function changerSelection() {
  garderPreference("lignes", [...visibles].map(i => D.lignes[i].nom));
  if (D.trains) garderPreference("trains-vus", true);
  if (D.fluo) garderPreference("fluo-vus", true);
  appliquerSelection();
}

function construirePanneau() {
  const zone = $("lignes");
  const gardees = lirePreference("lignes");
  // Un choix de lignes gardé d'avant les trains ne doit pas les cacher : ils s'affichent jusqu'au prochain choix.
  const trainsNeufs = !lirePreference("trains-vus"), fluoNeuf = !lirePreference("fluo-vus");
  D.lignes.forEach((l, i) => {
    const neuf = (l.groupe === "train" && trainsNeufs) || (l.groupe === "fluo" && fluoNeuf);
    if (gardees ? gardees.includes(l.nom) || neuf : l.groupe !== "scolaire" && l.groupe !== "fluoscol") visibles.add(i);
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
      mesurer("lignes", { choix: "groupe", groupe, etat: tous ? "masque" : "affiche" });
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
      b.onclick = () => {
        visibles.has(i) ? visibles.delete(i) : visibles.add(i);
        mesurer("lignes", { choix: "ligne", ligne: l.nom, etat: visibles.has(i) ? "affiche" : "masque" });
        changerSelection();
      };
      puces.append(b);
    }
    zone.append(h, puces);
  }
  document.querySelectorAll("[data-choix]").forEach(b => b.onclick = () => {
    mesurer("lignes", { choix: b.dataset.choix });
    visibles.clear();
    D.lignes.forEach((l, i) => {
      if (b.dataset.choix === "tout" || (b.dataset.choix === "tram" && l.groupe === "tram")) visibles.add(i);
    });
    changerSelection();
  });
}

// --- Branchements ------------------------------------------------------------------
function afficherValidite() {
  const jj = s => `${s.slice(6)}/${s.slice(4, 6)}/${s.slice(0, 4)}`;
  const perimes = aaaammjj(new Date()) > D.validite[1];
  $("validite").textContent = `Horaires valables du ${jj(D.validite[0])} au ${jj(D.validite[1])}.` +
    (D.publie ? ` Publiés le ${jj(D.publie)}.` : "") +
    (D.recupere ? ` Récupérés le ${jj(D.recupere)}.` : "") +
    (perimes ? " Ils sont périmés." : "") +
    (D.trains ? ` Trains : horaires SNCF Voyageurs récupérés le ${jj(D.trains.recupere)}, tracés Train Nomade d'après OpenStreetMap (licence ODbL).` : "") +
    (D.fluo ? ` Cars Fluo : horaires de la Région Grand Est récupérés le ${jj(D.fluo.recupere)}.` : "");
  $("validite").classList.toggle("erreur", perimes);
}

// Boutons et rafraîchissements du panneau, une fois la carte prête.
function brancherPanneau() {
  brancherRecherche();
  reprendreSuivi();
  $("ici").disabled = false;
  $("ici").onclick = autourDeMoi;
  $("menu").onclick = () => {
    const ouvert = !document.body.classList.contains("panneau-ouvert");
    if (ouvert) mesurer("menu");
    ouvrirPanneau(ouvert);
  };
  $("fermer").onclick = () => ouvrirPanneau(false);
  ETROIT.addEventListener("change", () => ouvrirPanneau(false));
  // Lien « Y aller » des fiches, créé à la volée : un seul écouteur pour toutes.
  document.addEventListener("click", e => { if (e.target.closest(".y-aller")) mesurer("y-aller"); });
  document.addEventListener("click", e => {
    const vehicule = e.target.closest("[data-suivre]"), action = e.target.closest("[data-suivi]")?.dataset.suivi;
    if (vehicule) suivre(vehicule.dataset.suivre);
    else if (action === "arreter") arreterSuivi();
    else if (action === "recentrer" && suivi) { suivi.centrer = true; animer(); }
  });
  addEventListener("appinstalled", () => mesurer("appli-installee"));
  if (matchMedia("(display-mode: standalone)").matches) mesurer("lancement-appli");
  setInterval(() => { if (!document.hidden) afficherProches(); }, 30000);
  setInterval(actualiserFiches, 15000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    afficherProches();
    actualiserFiches();
    for (const [nom, c] of Object.entries(COUCHES)) if (c.periode && c.case.checked) chargerCouche(nom);
  });
}
