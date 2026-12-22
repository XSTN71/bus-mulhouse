"use strict";
// Calcul commun aux cartes 2D (app.js) et 3D (3d.js) : calendrier, horaires corrigés, positions, départs.

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const badge = l => `<span class="badge" style="background:${esc(l.couleur)};color:${esc(l.texte)}">${esc(l.nom)}</span>`;
const hhmm = t => new Date(t * 1000).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });

let D, retards = { ts: 0, courses: {} }, retardsTrains = { ts: 0, courses: {}, lu: 0 }, retardsFluo = { ts: 0, courses: {}, lu: 0 };
let actives = [], jourActif = "";

// Au-delà de 3 min, un relevé des retards ne sert plus. La même règle vaut pour les horaires et pour
// le message « Temps réel indisponible » : sinon des retards périmés restent appliqués sous ce message.
const releveFrais = t => t - retards.ts < 180;
// Le flux SNCF est renouvelé chaque minute environ et lu toutes les 90 s : 5 min de marge.
const releveTrainsFrais = t => t - retardsTrains.ts < 300;
// Le flux des cars Fluo suit la même règle : lu toutes les 2 min (il pèse 670 Ko), 5 min de marge.
const releveFluoFrais = t => t - retardsFluo.ts < 300;

// --- Trains et cars Fluo ------------------------------------------------------
// trains.json et fluo.json ont la forme de donnees.json (licences à part) : leurs index sont décalés à la suite.
// `marque` repère leurs parcours : { train: true } ou { fluo: true }.
function fusionner(T, marque) {
  const da = D.arrets.length, dl = D.lignes.length, ds = D.services.length;
  const dt = D.traces.length, dp = D.parcours.length, df = D.profils.length;
  // Un car Fluo qui s'arrête à un arrêt Soléa (même nom, moins de 200 m) n'ajoute pas de second repère :
  // ses départs se lisent sur l'arrêt déjà dessiné.
  if (marque.fluo) {
    for (const a of T.arrets) if (D.arrets.some(b => b[2] === a[2] && metres(a, b) < 200)) a[3] = 2;
  }
  if (marque.train) D.garesTrain = new Set(T.arrets.map((_, i) => da + i));
  D.arrets.push(...T.arrets);
  D.lignes.push(...T.lignes);
  D.services.push(...T.services);
  D.traces.push(...T.traces);
  D.profils.push(...T.profils);
  for (const p of T.parcours) D.parcours.push({ ...p, ...marque, l: p.l + dl, t: p.t + dt, a: p.a.map(a => a + da) });
  for (const [id, p, f, depart, s, numero] of T.courses) D.courses.push([id, p + dp, f + df, depart, s + ds, numero]);
}

// Les deux fichiers sont un supplément : sans eux (construction ratée, hors ligne sans cache), bus et trams restent.
async function chargerSupplements() {
  const lire = async url => {
    try { const r = await fetch(url); return r.ok ? await r.json() : null; } catch { return null; }
  };
  const [trains, fluo] = await Promise.all([lire("data/trains.json"), lire("data/fluo.json")]);
  if (trains) {
    fusionner(trains, { train: true });
    D.trains = { zone: trains.zone, validite: trains.validite, publie: trains.publie, recupere: trains.recupere };
  }
  if (fluo) {
    fusionner(fluo, { fluo: true });
    D.fluo = { validite: fluo.validite, publie: fluo.publie, recupere: fluo.recupere };
  }
}

// Drapeau d'un arrêt (4e champ) : 1 gare de la zone, 2 non dessiné, 3 gare de bout de ligne hors zone.
const gare = a => D.arrets[a][3] === 1;
const terminus = a => D.arrets[a][3] === 3;
const estGare = a => gare(a) || !!D.garesTrain?.has(a);

// Gares de bout de ligne des lignes affichées, les plus desservies d'abord.
function terminusAffiches() {
  const nombre = new Map();
  for (const [, p] of D.courses) {
    const par = D.parcours[p];
    if (!visibles.has(par.l)) continue;
    for (const a of [par.a[0], par.a[par.a.length - 1]]) if (terminus(a)) nombre.set(a, (nombre.get(a) ?? 0) + 1);
  }
  return [...nombre].sort((x, y) => y[1] - x[1]).map(e => e[0]);
}

// Celles dont le nom tient à l'écran sans en recouvrir un autre. `projeter` : arrêt -> {x, y} en pixels.
function nomsLisibles(gares, projeter) {
  const prises = [], lisibles = new Set();
  for (const a of gares) {
    const { x, y } = projeter(D.arrets[a]);
    const boite = [x + 6, y - 9, x + 16 + 7 * D.arrets[a][2].length, y + 9];
    if (prises.some(b => boite[0] < b[2] && b[0] < boite[2] && boite[1] < b[3] && b[1] < boite[3])) continue;
    prises.push(boite);
    lisibles.add(a);
  }
  return lisibles;
}
const dansZone = ([lat, lon]) => { const z = D.trains.zone; return lat >= z[0] && lat <= z[1] && lon >= z[2] && lon <= z[3]; };
const nomCourse = c => c.numero ? `${badge(D.lignes[c.p.l])} ${esc(c.numero)}` : badge(D.lignes[c.p.l]);

// Panne au démarrage : dire quoi, et proposer de recommencer.
function panne(texte) {
  mesurer("panne-demarrage", { page: document.title });
  $("compte").textContent = `${texte} `;
  const bouton = document.createElement("button");
  bouton.textContent = "Réessayer";
  bouton.onclick = () => location.reload();
  $("compte").append(bouton);
}

// --- Calendrier --------------------------------------------------------------
// Dates et heures se lisent à Mulhouse, quel que soit le fuseau réglé sur l'appareil.
const horlogeMulhouse = new Intl.DateTimeFormat("en-US",
  { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
const aMulhouse = instant => Object.fromEntries(horlogeMulhouse.formatToParts(instant).map(p => [p.type, p.value]));
const aaaammjj = instant => { const p = aMulhouse(instant); return p.year + p.month + p.day; };

// Midi à Mulhouse, « decalage » jours après celui de l'instant donné.
function midiMulhouse(instant, decalage) {
  const p = aMulhouse(instant);
  const midiUtc = Date.UTC(+p.year, p.month - 1, +p.day + decalage, 12);
  return new Date(midiUtc - (aMulhouse(midiUtc).hour - 12) * 3600e3);
}

// « midi » tombe vers 10 ou 11 h UTC : son jour de semaine UTC est celui de Mulhouse.
function enService(s, midi) {
  const jour = aaaammjj(midi);
  if (s.moins.includes(jour)) return false;
  if (s.plus.includes(jour)) return true;
  return jour >= s.d && jour <= s.f && s.j[(midi.getUTCDay() + 6) % 7] === "1";
}

// Courses de la veille (passages après minuit) et du jour.
function chargerJour(maintenant) {
  const cle = aaaammjj(maintenant);
  if (cle === jourActif) return;
  jourActif = cle;
  actives = [];
  for (const decalage of [-1, 0]) {
    const midi = midiMulhouse(maintenant, decalage);
    const base = midi.getTime() / 1000 - 12 * 3600;   // référence horaire GTFS
    const ok = D.services.map(s => enService(s, midi));
    for (const [id, p, f, depart, s, numero] of D.courses) {
      if (!ok[s]) continue;
      const profil = D.profils[f];
      actives.push({ cle: id + "|" + aaaammjj(midi), id, p: D.parcours[p], profil, numero,
                     debut: base + depart, fin: base + depart + profil[profil.length - 1] });
    }
  }
}

// --- Horaires corrigés --------------------------------------------------------
function horaires(c) {
  const n = c.p.a.length;
  const arr = new Array(n), dep = new Array(n), saute = new Array(n).fill(false);
  for (let i = 0; i < n; i++) { arr[i] = c.debut + c.profil[2 * i]; dep[i] = c.debut + c.profil[2 * i + 1]; }
  const t = Date.now() / 1000;
  const rt = c.p.train ? (releveTrainsFrais(t) ? retardsTrains.courses[c.id] : undefined)
           : c.p.fluo ? (releveFluoFrais(t) ? retardsFluo.courses[c.id] : undefined)
                      : (releveFrais(t) ? retards.courses[c.id] : undefined);
  if (!rt) return { arr, dep, saute, direct: false, annule: false, retard: null };

  const connus = c.p.q.map((seq, i) => {
    const u = c.p.sid ? rt.arrets["s:" + c.p.sid[i]] : rt.arrets[seq];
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

// Distance parcourue le long du tracé à l'instant t, et rang du prochain arrêt.
function avancement(c, h, t) {
  const n = c.p.a.length;
  if (t < h.arr[0] || t > h.arr[n - 1]) return null;
  let i = 0;
  while (i < n - 1 && h.arr[i + 1] <= t) i++;
  if (i === n - 1 || t <= h.dep[i]) return { s: c.p.d[i], suivant: i };
  const duree = h.arr[i + 1] - h.dep[i];
  const u = duree > 0 ? (t - h.dep[i]) / duree : 1;
  return { s: c.p.d[i] + u * (c.p.d[i + 1] - c.p.d[i]), suivant: i + 1 };
}

function position(c, h, t) {
  const a = avancement(c, h, t);
  return a && { point: pointSurTrace(D.traces[c.p.t], a.s), suivant: a.suivant };
}

function texteRetard(sec) {
  const m = Math.round(sec / 60);
  if (m === 0) return "à l'heure";
  return m > 0 ? `<span class="alerte">retard ${m} min</span>` : `<span class="succes">avance ${-m} min</span>`;
}

async function lireFlux(url) {
  const reponse = await fetch(url, { cache: "no-store" });
  if (!reponse.ok) throw new Error(reponse.status);
  return lireRetards(new Uint8Array(await reponse.arrayBuffer()));
}

// Coupure brève : le dernier relevé reste, et sert tant qu'il est frais.
async function rafraichirRetards() {
  if (document.hidden) return;
  await Promise.all([
    lireFlux(URL_RT).then(r => { retards = r; }, () => {}),
    rafraichirTrains(),
    rafraichirFluo()
  ]);
}

async function rafraichirTrains() {
  const maintenant = Date.now();
  if (!D.trains || maintenant - retardsTrains.lu < 90e3) return;
  if (!D.lignes.some((l, i) => l.groupe === "train" && visibles.has(i))) return;
  retardsTrains.lu = maintenant;
  try { retardsTrains = { ...(await lireFlux(URL_RT_TRAINS)), lu: maintenant }; } catch { /* idem */ }
}

async function rafraichirFluo() {
  const maintenant = Date.now();
  if (!D.fluo || maintenant - retardsFluo.lu < 120e3) return;
  if (!D.lignes.some((l, i) => l.groupe.startsWith("fluo") && visibles.has(i))) return;
  retardsFluo.lu = maintenant;
  try { retardsFluo = { ...(await lireFlux(URL_RT_FLUO)), lu: maintenant }; } catch { /* idem */ }
}

const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 74700);

// Une station = les quais de même nom à moins de 200 m du quai choisi.
function quaisVoisins(arret) {
  const ici = D.arrets[arret];
  return new Set(D.arrets.map((a, i) => [a, i])
    .filter(([a]) => a[2] === ici[2] && metres(a, ici) < 200)
    .map(([, i]) => i));
}

// Départs (ou arrivées) des 4 prochaines heures. Pour un train, le départ va vers son vrai terminus
// et l'arrivée vient de sa vraie origine, même hors de la zone gardée.
function departs(arret, nombre, arrivees = false) {
  const t = Date.now() / 1000, passages = [], quais = quaisVoisins(arret);
  for (const c of actives) {
    if (c.fin + 3600 < t || c.debut > t + 4 * 3600) continue;
    const i = c.p.a.findIndex(a => quais.has(a));
    if (i < 0) continue;
    // Pas de départ au terminus, pas d'arrivée à l'origine. Un train coupé à la zone garde la gare
    // d'avant et celle d'après : une gare de la zone n'est en bout de liste que s'il y finit vraiment.
    if (arrivees ? i === 0 : i === c.p.a.length - 1) continue;
    const h = horaires(c), quand = arrivees ? h.arr[i] : h.dep[i];
    if (quand < t) continue;
    // Un départ supprimé reste dans la liste : sinon le voyageur l'attend sans savoir.
    passages.push({ quand, c, h, i, motif: h.annule ? "annulé" : h.saute[i] ? "non desservi" : "" });
  }
  passages.sort((a, b) => a.quand - b.quand);
  const lignes = [];
  let assures = 0;   // « nombre » compte les départs assurés : les supprimés s'ajoutent
  for (const x of passages) {
    if (assures === nombre || lignes.length === 2 * nombre) break;
    const quoi = `${hhmm(x.quand)} ${nomCourse(x.c)} ${arrivees ? "de " + esc(x.c.p.o) : esc(x.c.p.dir)}`;
    if (x.motif) {
      lignes.push(`<div class="passage supprime"><s>${quoi}</s> <span class="erreur">${x.motif}</span></div>`);
    } else {
      assures++;
      lignes.push(`<div class="passage">${quoi} ` +
        (x.h.direct ? texteRetard(x.h.retard[x.i]) : '<span class="discret">théorique</span>') + "</div>");
    }
  }
  return lignes.join("") || `<div>Aucun${arrivees ? "e arrivée" : " départ"} dans les 4 h.</div>`;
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
  // La liste est à part : elle se rafraîchit sans toucher au bouton « Y aller ».
  if (estGare(a)) {
    return `<b>${esc(nom)}</b><div class="sous-titre">Départs</div><div data-arret="${a}">${departs(a, 5)}</div>` +
      `<div class="sous-titre">Arrivées</div><div data-arrivees="${a}">${departs(a, 5, true)}</div>` +
      `<div class="discret">${gare(a) ? "Trains SNCF" : "Seuls les trains de la région de Mulhouse sont listés"}, sans les numéros de voie.</div>` +
      itineraire(lat, lon, gare(a) ? nom : `Gare de ${nom}`);
  }
  return `<b>${esc(nom)}</b><div data-arret="${a}">${departs(a, 8)}</div>${itineraire(lat, lon, `Arrêt ${nom}`)}`;
};

// --- Véhicules ------------------------------------------------------------------
// Positions à l'instant t des courses des lignes affichées.
function vehiculesEnCours(t, visibles) {
  const liste = [];
  let annulees = 0;
  for (const c of actives) {
    if (t < c.debut - 900 || t > c.fin + 3600) continue;
    if (!visibles.has(c.p.l)) continue;
    const h = horaires(c);
    const pos = position(c, h, t);
    if (!pos) continue;
    if (h.annule) { annulees++; continue; }
    liste.push({ c, h, pos, ligne: D.lignes[c.p.l] });
  }
  return { liste, annulees };
}

const classeVehicule = (ligne, direct) => `vehicule ${ligne.groupe} ${direct ? "" : "theorique"}`;
const largeurVehicule = ligne => Math.max(24, 8 + 7 * ligne.nom.length);
const contenuVehicule = ligne => `<div style="background:${esc(ligne.couleur)};color:${esc(ligne.texte)}">${esc(ligne.nom)}</div>`;

function ficheVehicule(ligne, c, h, pos) {
  const j = pos.suivant;
  return `${nomCourse(c)} <b>→ ${esc(c.p.dir)}</b><br>` + (c.p.o ? `<span class="discret">de ${esc(c.p.o)}</span><br>` : "") +
    `Prochain arrêt : ${esc(D.arrets[c.p.a[j]][2])} à ${hhmm(h.arr[j])}<br>` +
    (h.direct ? texteRetard(h.retard[j]) : '<span class="discret">horaire théorique</span>');
}

// Les trains se comptent à part, et seulement dans la zone : un TGV vers Paris n'est plus à Mulhouse.
function etatReseau(nombre, direct, annulees, t, trains = 0) {
  return {
    compte: `${nombre} véhicules, ${direct} en temps réel` + (trains ? ` · ${trains} train${trains > 1 ? "s" : ""}` : "") +
      (annulees ? ` · ${annulees} annulé(s)` : ""),
    etat: releveFrais(t) ? "" : "· Temps réel indisponible : horaires théoriques"
  };
}
