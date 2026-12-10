"use strict";
// Vue 3D : « Place du conducteur ». La caméra suit le tracé d'un véhicule d'après son horaire corrigé :
// ce n'est pas sa position GPS. « plan », « vehicules » et « services » viennent de 3d.js.

const HAUTEUR_YEUX = 3.2;                                   // mètres au-dessus du sol
const VISEE = 30;                                           // la caméra vise le sol à cette distance
const ACCELERE = 8;
const GABARITS = { tram: [32, 2.6, 3.4], autre: [12, 2.5, 3.1] };   // longueur, largeur, hauteur approximatives (m)
const M_LAT = 111195, M_LON = 74800;                        // mètres par degré à Mulhouse
const GESTES = ["dragPan", "scrollZoom", "boxZoom", "dragRotate", "keyboard", "doubleClickZoom", "touchZoomRotate", "touchPitch"];
const CIEL = { "sky-color": "#8EC1EE", "horizon-color": "#E8F0F6", "fog-color": "#DCE3E8",
               "sky-horizon-blend": .6, "horizon-fog-blend": .6, "fog-ground-blend": .7 };

let conduite = null;   // trajet en cours, ou null

const boutonConduire = c => D.traces[c.p.t].droit ? "" :   // tracé inconnu : la caméra traverserait les maisons
  `<button class="btn-accent conduire" data-conduire="${esc(c.cle)}">Place du conducteur</button>`;

// --- Géométrie ------------------------------------------------------------------
// Point [longitude, latitude] à la distance s, lissé : certains tracés font des zigzags.
function pointLisse(trace, s) {
  let lat = 0, lon = 0;
  for (const d of [-12, -8, -4, 0, 4, 8, 12]) {
    const [a, b] = pointSurTrace(trace, s + d);
    lat += a / 7;
    lon += b / 7;
  }
  return [lon, lat];
}

// Le tracé tel que la caméra le suit, un point tous les 5 mètres.
function traceLisse(trace) {
  const fin = trace.cum[trace.cum.length - 1], points = [];
  for (let s = 0; s < fin; s += 5) points.push(pointLisse(trace, s));
  points.push(pointLisse(trace, fin));
  return points;
}

// En portrait, le champ de vision par défaut ne montre que 2 ou 3 mètres de large devant le véhicule.
// On vise environ 50° en largeur, dans les limites de 45 à 80° en hauteur.
function elargirChamp() {
  const { clientWidth: l, clientHeight: h } = plan.getContainer();
  const hauteur = 2 * Math.atan(Math.tan(25 * Math.PI / 180) * h / l) * 180 / Math.PI;
  plan.setVerticalFieldOfView(Math.min(80, Math.max(45, hauteur)));
}

// Cap du tracé en radians (0 = est, sens trigonométrique), d'après les 25 mètres qui suivent.
function capSurTrace(trace, s) {
  const fin = trace.cum[trace.cum.length - 1];
  const de = Math.min(s, fin - 25);
  const [x1, y1] = pointLisse(trace, de), [x2, y2] = pointLisse(trace, de + 25);
  return Math.atan2((y2 - y1) * M_LAT, (x2 - x1) * M_LON);
}

const decale = ([lon, lat], est, nord) => [lon + est / M_LON, lat + nord / M_LAT];

// Distance en mètres d'un point { lat, lon } à une ligne de points [longitude, latitude].
function ecartALaLigne(p, ligne) {
  let mini = Infinity;
  for (let i = 1; i < ligne.length; i++) {
    const ax = (ligne[i - 1][0] - p.lon) * M_LON, ay = (ligne[i - 1][1] - p.lat) * M_LAT;
    const dx = (ligne[i][0] - p.lon) * M_LON - ax, dy = (ligne[i][1] - p.lat) * M_LAT - ay;
    const u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    mini = Math.min(mini, Math.hypot(ax + u * dx, ay + u * dy));
  }
  return mini;
}

// Bloc à la taille d'un bus ou d'un tram, orienté selon son tracé.
function bloc(trace, s, ligne) {
  const [longueur, largeur, hauteur] = GABARITS[ligne.groupe] ?? GABARITS.autre;
  const centre = pointLisse(trace, s), cap = capSurTrace(trace, s);
  const ax = Math.cos(cap) * longueur / 2, ay = Math.sin(cap) * longueur / 2;
  const bx = -Math.sin(cap) * largeur / 2, by = Math.cos(cap) * largeur / 2;
  const coins = [[ax + bx, ay + by], [ax - bx, ay - by], [-ax - bx, -ay - by], [-ax + bx, -ay + by], [ax + bx, ay + by]];
  return { type: "Feature", properties: { couleur: ligne.couleur, hauteur },
           geometry: { type: "Polygon", coordinates: [coins.map(([x, y]) => decale(centre, x, y))] } };
}

// --- Décor ------------------------------------------------------------------------
// Largeur donnée en mètres, convertie en pixels selon le zoom (latitude de Mulhouse).
const enMetres = l => ["interpolate", ["exponential", 2], ["zoom"], 14, l / 3.21, 22, l / 0.012546];
const ARRONDI = { "line-cap": "round", "line-join": "round" };
let decorPret = false, peintureCarte;

// Le fond OpenStreetMap est illisible au ras du sol : le sol est redessiné avec les tuiles de l'IGN.
function creerDecor() {
  const sol = (id, couche, type, paint, layout = {}) =>
    plan.addLayer({ id: `sol-${id}`, type, source: "ign", "source-layer": couche, paint, layout }, "precision");
  plan.addLayer({ id: "sol-herbe", type: "background", paint: { "background-color": "#C9CCC4" } }, "precision");
  sol("vert", "ocs_vegetation_surf", "fill", { "fill-color": "#93B873" });
  sol("eau", "hydro_surf", "fill", { "fill-color": "#7FB0D8" });
  sol("parkings", "routier_surf", "fill", { "fill-color": "#8D9197" });
  sol("trottoirs", "routier_route", "line", { "line-color": "#E3E1DC", "line-width": enMetres(11) }, ARRONDI);
  sol("chaussees", "routier_route", "line", { "line-color": "#6B7078", "line-width": enMetres(7) }, ARRONDI);
  sol("axes", "routier_route", "line", { "line-color": "#F4F4F0", "line-width": enMetres(.15), "line-dasharray": [20, 30] });
  sol("chemins", "routier_chemin", "line", { "line-color": "#D9D3C4", "line-width": enMetres(3) });
  sol("rails", "ferre", "line", { "line-color": "#3B3F45", "line-width": enMetres(.12), "line-gap-width": enMetres(1.35) });

  for (const nom of ["trajet", "quais", "voisins"]) plan.addSource(nom, { type: "geojson", data: collection([]) });
  plan.addLayer({ id: "sol-trajet", type: "line", source: "trajet", layout: ARRONDI,
                  paint: { "line-color": ["get", "couleur"], "line-width": enMetres(.5), "line-opacity": .85 } }, "immeubles");
  plan.addLayer({ id: "sol-quais", type: "circle", source: "quais",
                  paint: { "circle-color": "#FFFFFF", "circle-radius": 9, "circle-stroke-width": 4,
                           "circle-stroke-color": ["get", "couleur"], "circle-pitch-alignment": "map" } }, "immeubles");
  plan.addLayer({ id: "sol-voisins", type: "fill-extrusion", source: "voisins",
                  paint: { "fill-extrusion-color": ["get", "couleur"], "fill-extrusion-height": ["get", "hauteur"], "fill-extrusion-base": .3 } });
  decorPret = true;
}

function montrerDecor(oui) {
  if (!decorPret) creerDecor();
  const voir = (id, v) => { if (plan.getLayer(id)) plan.setLayoutProperty(id, "visibility", v ? "visible" : "none"); };
  plan.getStyle().layers.filter(c => c.id.startsWith("sol-")).forEach(c => voir(c.id, oui));
  for (const id of ["sol", "lignes", "arrets", "precision"]) voir(id, !oui);

  // Le relief est coupé pendant le trajet, puis remis tel qu'il était.
  const relief = $("relief").getAttribute("aria-pressed") === "true";
  for (const id of ["teintes", "ombrage"]) voir(id, !oui && relief);
  plan.setTerrain(!oui && relief ? { source: "relief", exaggeration: GROSSISSEMENT } : null);

  if (oui) {
    plan.moveLayer("arbres", "immeubles");   // au-dessus du trajet peint au sol
    peintureCarte = ["immeubles", "tours"].map(id => [id, plan.getPaintProperty(id, "fill-extrusion-color")]);
    plan.setPaintProperty("immeubles", "fill-extrusion-color",
      ["match", ["get", "symbo"], "EGLISE_SURF", "#C77B55", "BATI_PUBLIC", "#C9B79A", "HANGAR_COMMERCIAL", "#9FA9B5", "#D8CFC2"]);
    plan.setPaintProperty("tours", "fill-extrusion-color", "#A9A39A");
  } else {
    peintureCarte.forEach(([id, couleur]) => plan.setPaintProperty(id, "fill-extrusion-color", couleur));
  }
  ["immeubles", "tours"].forEach(id => plan.setPaintProperty(id, "fill-extrusion-opacity", oui ? 1 : $("opacite").value / 100));
  plan.setSky(oui ? CIEL : undefined);
  GESTES.forEach(g => plan[g][oui ? "disable" : "enable"]());
  afficherCouches();   // pendant le trajet, les services sont masqués ; les arbres restent s'ils sont cochés
}

// --- Trajet -----------------------------------------------------------------------
let verrouEcran;

async function garderEcranAllume() {
  try { verrouEcran = await navigator.wakeLock?.request("screen"); } catch { /* refusé : l'écran suivra son réglage */ }
}

function prendrePlace(cle) {
  const c = actives.find(x => x.cle === cle);
  if (conduite || !c || D.traces[c.p.t].droit) return;
  const ligne = D.lignes[c.p.l], trace = D.traces[c.p.t];

  // Toutes les fiches se ferment : cachées mais ouvertes, elles prendraient le premier « retour ».
  document.querySelectorAll(".maplibregl-popup-close-button").forEach(b => b.click());
  ouvrirPanneau(false);
  mesurer("conduite", { groupe: ligne.groupe });
  arreterSuivi();   // la caméra suit déjà le véhicule, à sa façon
  conduite = { c, ligne, trace, s: null, cap: null, vitesse: 1, horloge: Date.now() / 1000, avant: performance.now(),
               debut: performance.now(),
               voisinsA: 0, texteA: 0, arbresS: null, points: traceLisse(trace),
               champ: plan.getVerticalFieldOfView(),
               camera: { center: plan.getCenter(), zoom: plan.getZoom(), pitch: plan.getPitch(), bearing: plan.getBearing() } };

  document.body.classList.add("conduite");
  plan.resize();
  montrerDecor(true);
  plan.setMaxPitch(85);
  elargirChamp();
  plan.getSource("trajet").setData({ type: "Feature", properties: { couleur: ligne.couleur },
                                     geometry: { type: "LineString", coordinates: conduite.points } });
  plan.getSource("quais").setData(collection(c.p.d.map(d => {
    const [lat, lon] = pointSurTrace(trace, d);
    return pointGeo(lat, lon, { couleur: ligne.couleur });
  })));

  const element = document.createElement("div");
  element.className = "panneau-arret";
  conduite.pancarte = new maplibregl.Marker({ element, anchor: "bottom", offset: [0, -14] }).setLngLat(plan.getCenter()).addTo(plan);
  conduite.element = element;

  $("tableau").hidden = false;
  $("tableau-ligne").innerHTML = `${badge(ligne)} <b>→ ${esc(c.p.dir)}</b>`;
  $("accelere").textContent = `Trajet entier ×${ACCELERE}`;
  history.pushState({ conduite: true }, "");   // le bouton « retour » du téléphone fait descendre
  garderEcranAllume();
  conduite.image = requestAnimationFrame(rouler);
}

function descendre() {
  if (!conduite) return;
  cancelAnimationFrame(conduite.image);
  conduite.pancarte.remove();
  const { camera, champ, debut } = conduite;
  conduite = null;
  // Durée par tranche : assez pour savoir si le mode retient, sans suivre la personne.
  const minutes = (performance.now() - debut) / 60000;
  mesurer("conduite-fin", { duree: minutes < 1 ? "moins de 1 min" : minutes < 5 ? "1 à 5 min" : minutes < 15 ? "5 à 15 min" : "plus de 15 min" });
  verrouEcran?.release().catch(() => {});
  $("tableau").hidden = true;
  document.body.classList.remove("conduite");
  plan.resize();
  montrerDecor(false);
  plan.setVerticalFieldOfView(champ);
  plan.jumpTo({ ...camera, elevation: 0 });
  plan.setMaxPitch(70);
  animer();
}

// Bascule entre le direct et le trajet complet rejoué depuis le départ.
function changerVitesse() {
  const direct = conduite.vitesse !== 1;
  mesurer("conduite-vitesse", { mode: direct ? "direct" : "accelere" });
  conduite.vitesse = direct ? 1 : ACCELERE;
  conduite.horloge = direct ? Date.now() / 1000 : horaires(conduite.c).dep[0];
  conduite.s = conduite.cap = null;
  $("accelere").textContent = direct ? `Trajet entier ×${ACCELERE}` : "Revenir au direct";
}

function rouler(maintenant) {
  const k = conduite, { c, trace, ligne } = k;
  const dt = Math.min(.25, (maintenant - k.avant) / 1000);
  k.avant = maintenant;
  k.horloge = k.vitesse === 1 ? Date.now() / 1000 : k.horloge + dt * k.vitesse;

  const h = horaires(c), n = c.p.a.length;
  const t = Math.min(Math.max(k.horloge, h.arr[0]), h.arr[n - 1]);
  const a = avancement(c, h, t);

  // Un nouveau retard annoncé déplace le véhicule : on rejoint sa place en douceur, sans jamais reculer.
  if (k.s === null || Math.abs(a.s - k.s) > 200) k.s = a.s;
  else if (a.s > k.s) k.s += (a.s - k.s) * (1 - Math.exp(-dt * k.vitesse / .5));

  const capVoulu = capSurTrace(trace, k.s);
  const ecart = k.cap === null ? 0 : Math.atan2(Math.sin(capVoulu - k.cap), Math.cos(capVoulu - k.cap));
  k.cap = k.cap === null ? capVoulu : k.cap + ecart * (1 - Math.exp(-dt * Math.sqrt(k.vitesse) / .6));

  const ici = pointLisse(trace, k.s);
  const vise = decale(ici, Math.cos(k.cap) * VISEE, Math.sin(k.cap) * VISEE);
  plan.jumpTo({ ...plan.calculateCameraOptionsFromTo(new maplibregl.LngLat(...ici), HAUTEUR_YEUX, new maplibregl.LngLat(...vise), 0), elevation: 0 });

  // Arbres : retracés tous les 40 m, dégagés du trajet entre 60 m derrière et 320 m devant (un point tous les 5 m).
  if (k.arbresS === null || Math.abs(k.s - k.arbresS) > 40) {
    k.arbresS = k.s;
    const devant = k.points.slice(Math.max(0, Math.floor((k.s - 60) / 5)), Math.ceil((k.s + 320) / 5) + 1);
    COUCHES.arbres.groupe.suivre({ lat: ici[1], lng: ici[0] }, p => ecartALaLigne(p, devant));
  }
  if (maintenant - k.voisinsA > 150) {
    k.voisinsA = maintenant;
    plan.getSource("voisins").setData(collection(voisins(t, ici)));
  }
  if (maintenant - k.texteA > 250) {
    k.texteA = maintenant;
    ecrireTableau(h, a, k.horloge > h.arr[n - 1]);
  }
  k.image = requestAnimationFrame(rouler);
}

// Les autres véhicules des lignes affichées, à moins de 500 m.
function voisins(t, [lon, lat]) {
  const blocs = [];
  for (const { c, h, ligne } of vehiculesEnCours(t, visibles).liste) {
    if (c.cle === conduite.c.cle) continue;
    const a = avancement(c, h, t), trace = D.traces[c.p.t];
    if (!a || trace.droit) continue;
    const m = metres([lat, lon], pointSurTrace(trace, a.s));
    if (m > 6 && m < 500) blocs.push(bloc(trace, a.s, ligne));   // à moins de 6 m, la caméra serait dedans
  }
  return blocs;
}

function ecrireTableau(h, a, arrive) {
  const { c, s, trace } = conduite, j = a.suivant;
  const nom = D.arrets[c.p.a[j]][2], reste = Math.max(0, Math.round((c.p.d[j] - s) / 10) * 10);
  const retard = h.direct ? texteRetard(h.retard[j]) : "horaire théorique";
  $("tableau-arret").innerHTML = arrive ? `Terminus : ${esc(nom)}`
    : `${reste < 20 ? "Arrêt" : "Prochain arrêt"} : <b>${esc(nom)}</b>${reste < 20 ? "" : ` · ${reste} m`}`;
  $("tableau-etat").innerHTML = conduite.vitesse === 1
    ? `${hhmm(h.arr[j])}, ${retard} · position estimée`
    : `Trajet rejoué ×${ACCELERE} · ${hhmm(conduite.horloge)}`;
  const [lat, lon] = pointSurTrace(trace, c.p.d[j]);
  conduite.pancarte.setLngLat([lon, lat]);
  conduite.element.textContent = nom;
  conduite.element.hidden = reste < 25;
}

document.addEventListener("click", e => {
  const bouton = e.target.closest("[data-conduire]");
  if (bouton) prendrePlace(bouton.dataset.conduire);
});
$("descendre").onclick = () => history.state?.conduite ? history.back() : descendre();
$("accelere").onclick = changerVitesse;
addEventListener("popstate", descendre);
addEventListener("resize", () => { if (conduite) elargirChamp(); });   // rotation du téléphone
document.addEventListener("visibilitychange", () => { if (conduite && !document.hidden) garderEcranAllume(); });
