"use strict";
// Lecture des sources en direct depuis le navigateur : GTFS-RT, VéloCité, open data m2A.

const URL_RT = "https://proxy.transport.data.gouv.fr/resource/solea-mulhouse-gtfs-rt";
// Flux national de la SNCF (environ 1 Mo, 170 Ko compressé) : lu moins souvent, et seulement si des trains sont affichés.
const URL_RT_TRAINS = "https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates";
// Cars Fluo du Haut-Rhin (Région Grand Est) : environ 670 Ko, lu toutes les 2 min et seulement si des cars sont affichés.
const URL_RT_FLUO = "https://proxy.transport.data.gouv.fr/resource/fluo-haut-rhin-68-gtfs-rt-trip-update";
const URL_GBFS = flux => `https://gbfs.nextbike.net/maps/gbfs/v2/nextbike_af/fr/${flux}.json`;
const URL_JEU = jeu => `https://data.mulhouse-alsace.fr/api/explore/v2.1/catalog/datasets/${jeu}`;
const URL_PORTAIL = jeu => `${URL_JEU(jeu)}/exports/json`;

// --- GTFS-RT (protobuf décodé à la main) -------------------------------------
function lireMessage(octets) {
  const champs = {};
  let i = 0;
  const varint = () => {
    let bas = 0, facteur = 1, n = 0, c;
    const debut = i;
    do {
      if (i >= octets.length) throw new Error("message protobuf tronqué");
      c = octets[i++];
      bas += (c & 127) * facteur;
      facteur *= 128;
      n++;
    } while (c >= 128);
    if (n <= 7) return bas;
    // Entier négatif (retard en avance) : 10 octets, hors précision d'un Number.
    let grand = 0n;
    for (let k = 0; k < n; k++) grand |= BigInt(octets[debut + k] & 127) << BigInt(7 * k);
    return Number(BigInt.asIntN(64, grand));
  };
  while (i < octets.length) {
    const cle = varint(), numero = Math.floor(cle / 8), genre = cle % 8;
    let valeur;
    if (genre === 0) valeur = varint();
    else if (genre === 2) { const n = varint(); valeur = octets.subarray(i, i + n); i += n; }
    else if (genre === 5) { valeur = octets.subarray(i, i + 4); i += 4; }
    else if (genre === 1) { valeur = octets.subarray(i, i + 8); i += 8; }
    else throw new Error(`type protobuf inconnu : ${genre}`);
    if (i > octets.length) throw new Error("message protobuf tronqué");
    (champs[numero] ??= []).push(valeur);
  }
  return champs;
}

// [heure absolue, retard en secondes] d'un StopTimeEvent.
function lireEvenement(arret, numero) {
  if (!arret[numero]) return [null, null];
  const e = lireMessage(arret[numero][0]);
  return [e[2]?.[0] ?? null, e[1]?.[0] ?? null];
}

function lireRetards(octets) {
  const flux = lireMessage(octets), entete = lireMessage(flux[1][0]);
  const courses = {}, texte = new TextDecoder();
  for (const brut of flux[2] ?? []) {
    const entite = lireMessage(brut);
    if (!entite[3]) continue;
    const maj = lireMessage(entite[3][0]), trajet = lireMessage(maj[1][0]);
    if (!trajet[1]) continue;
    const arrets = {};
    for (const brutArret of maj[2] ?? []) {
      const s = lireMessage(brutArret);
      const valeur = [...lireEvenement(s, 2), ...lireEvenement(s, 3), (s[5]?.[0] ?? 0) === 1 ? 1 : 0];
      // Soléa repère l'arrêt par son rang (stop_sequence), la SNCF par son identifiant (stop_id).
      if (s[1]) arrets[s[1][0]] = valeur;
      if (s[4]) arrets["s:" + texte.decode(s[4][0])] = valeur;
    }
    courses[texte.decode(trajet[1][0])] = { annule: (trajet[4]?.[0] ?? 0) === 3, arrets };
  }
  return { ts: entete[3]?.[0] ?? 0, courses };
}

// --- Couches « autour du réseau » --------------------------------------------
async function lireJson(url) {
  // Un service muet doit finir en erreur, pas rester en attente.
  const r = await fetch(url, { signal: AbortSignal.timeout?.(30000) });   // « ?. » : anciens iPhone
  if (!r.ok) throw new Error(`erreur ${r.status}`);
  return r.json();
}

const propre = v => v == null ? "" : String(v).trim();

function point(f, titre, details, extra) {
  return { lat: f.geo_point_2d.lat, lon: f.geo_point_2d.lon, titre, details: details.filter(Boolean), ...extra };
}

const JEUX = {
  parkings: ["68224_parkings-en-ouvrage-sur-le-territoire-de-mulhouse", f => {
    const infos = propre(f.informat), site = propre(f.site), places = propre(f.nb_place);
    const relais = (infos + site).toLowerCase().includes("relais");
    return point(f, `Parking ${propre(f.nom_park)}`,
      [places && `${places} places`, propre(f.gratuite), propre(f.acces), relais ? infos : ""],
      { url: /^https?:\/\//.test(site) ? site : "", symbole: relais ? "P+" : "P" });
  }],
  autopartage: ["68224_stations-autopartage-sur-mulhouse", f => {
    const places = propre(f.nbre_place);
    return point(f, `Autopartage ${propre(f.station)}`.trim(),
      [propre(f.localisati), places && `${places} place(s) réservée(s)`], { symbole: "A" });
  }],
  recharge: ["m2a_borne_irve_izivia-m2a", f => {
    const points = propre(f.nb_pts_cha);
    return point(f, `Recharge Izivia ${propre(f.id)}`,
      [`${propre(f.adresse)}, ${propre(f.com_nom)}`, points && `${points} points de charge`, propre(f.puissance)],
      { symbole: "⚡" });
  }],
  fontaines: ["68224_borne-fontaine-deau-potable_mulhouse", f => {
    // Le fichier distingue cinq types, sans dire si le point est en service ni à quelle saison.
    const types = { normale: "Fontaine", Bouche_a_Boire: "Bouche à boire", robinet: "Robinet", kiosque: "Kiosque", estivale: "Fontaine estivale" };
    return point(f, `${types[propre(f.type)] ?? "Point d'eau"} d'eau potable`, [propre(f.localisati)], { symbole: "F" });
  }],
  arceaux: ["68224_arceau_velo_mulhouse", f => {
    const nombre = propre(f.nombre);
    return point(f, "Arceaux à vélo", [nombre && `${nombre} arceau(x)`, propre(f.type)]);
  }]
};

let stationsVelo = { lu: 0, liste: [] };

async function lireVelocite() {
  if (Date.now() - stationsVelo.lu > 3600e3) {
    stationsVelo = { liste: (await lireJson(URL_GBFS("station_information"))).data.stations, lu: Date.now() };
  }
  const statut = await lireJson(URL_GBFS("station_status"));
  const etats = new Map(statut.data.stations.map(s => [s.station_id, s]));
  const points = [];
  for (const s of stationsVelo.liste) {
    const e = etats.get(s.station_id);
    if (!e) continue;
    const ouverte = (e.is_installed ?? true) && (e.is_renting ?? true);
    const velos = e.num_bikes_available ?? 0;
    points.push({
      lat: s.lat, lon: s.lon, titre: `VéloCité ${s.name}`,
      details: [`${velos} vélo(s) disponible(s)`, `${e.num_docks_available ?? 0} place(s) libre(s)`,
                ouverte ? "" : "Station fermée à la location"].filter(Boolean),
      velos: ouverte ? velos : 0
    });
  }
  return { maj: statut.last_updated, points };
}

// Arbres : fichier préparé par outils/creer_arbres.py, cinq nombres par arbre.
async function lireArbres() {
  const { origine: [lat0, lon0], arbres: a } = await lireJson("arbres.json");
  const points = [];
  for (let i = 0; i < a.length; i += 5) {
    points.push({ lat: lat0 + a[i] / 1e6, lon: lon0 + a[i + 1] / 1e6, h: a[i + 2], d: a[i + 3] / 10, forme: a[i + 4] });
  }
  return { maj: 0, points };
}

async function lireCouche(nom) {
  if (nom === "velocite") return lireVelocite();
  if (nom === "arbres") return lireArbres();
  const [jeu, convertir] = JEUX[nom];
  // La Licence Ouverte demande la date de mise à jour ; sans elle, les points s'affichent quand même.
  const [fiches, date] = await Promise.all([
    lireJson(URL_PORTAIL(jeu)),
    lireJson(URL_JEU(jeu)).then(j => j.metas.default.data_processed, () => null)
  ]);
  return { maj: 0, points: fiches.filter(f => f.geo_point_2d).map(f => ({ ...convertir(f), date })) };
}

if (typeof module !== "undefined") module.exports = { lireRetards };
