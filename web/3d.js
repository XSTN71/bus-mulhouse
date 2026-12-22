"use strict";
// Vue 3D : MapLibre, immeubles de l'IGN (Plan IGN, hauteurs de la BD TOPO).
// Le calcul est dans horaires.js, le panneau dans panneau.js, comme pour la carte 2D.

// Hors ligne, la bibliothèque 3D (non mise en cache) peut manquer.
if (!window.maplibregl) {
  panne("La vue 3D a besoin du réseau.");
  throw new Error("MapLibre absent");
}

const TUILES_IGN = "https://data.geopf.fr/tms/1.0.0/PLAN.IGN/{z}/{x}/{y}.pbf";
const CENTRE = [7.3390, 47.7470];   // MapLibre attend [longitude, latitude]
const INCLINAISON = 58;
// Altitudes : tuiles Mapterhorn. Le zoom 12 (13 m par pixel) suffit pour des collines et limite le téléchargement.
const ALTITUDES = {
  type: "raster-dem", tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"], encoding: "terrarium", tileSize: 512, maxzoom: 12,
  attribution: '<a href="https://mapterhorn.com/attribution">Relief : Mapterhorn</a>'
};
const GROSSISSEMENT = 2;   // à l'échelle réelle, les collines de Mulhouse se voient à peine
const vehicules = new Map(), services = new Map();
const tailleFiche = () => `${Math.min(420, window.innerWidth - 40)}px`;
const versGeo = ([lat, lon]) => [lon, lat];
const variable = nom => getComputedStyle(document.documentElement).getPropertyValue(nom).trim();
const collection = features => ({ type: "FeatureCollection", features });
const pointGeo = (lat, lon, properties) => ({ type: "Feature", properties, geometry: { type: "Point", coordinates: [lon, lat] } });

const depart = vueGardee();   // vue laissée par la 2D (sans inclinaison), ou par cette page avant un rechargement
const plan = new maplibregl.Map({
  container: "plan3d",
  center: depart ? [depart.lon, depart.lat] : CENTRE, zoom: depart ? depart.zoom - 1 : 16,
  pitch: depart?.pitch ?? INCLINAISON, bearing: depart?.bearing ?? -20, maxPitch: 70,
  attributionControl: { compact: true },
  style: {
    version: 8,
    sources: {
      sol: {
        type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      },
      // maxzoom 15 : au-delà, MapLibre agrandit les tuiles déjà reçues (environ 110 Ko chacune).
      ign: { type: "vector", tiles: [TUILES_IGN], minzoom: 14, maxzoom: 15, attribution: "© IGN – Plan IGN" }
    },
    layers: [
      { id: "fond", type: "background", paint: { "background-color": "#E9EDF1" } },
      { id: "sol", type: "raster", source: "sol", paint: { "raster-opacity": .65 } }
    ]
  }
});
plan.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
// Le style suffit pour ajouter nos couches. Ne pas attendre « load » : il ne se produit qu'une fois,
// et seulement quand toutes les tuiles sont arrivées (une tuile sans réponse bloquait la page).
// L'écoute est posée ici, avant tout « await », pour ne pas rater l'évènement.
const stylePret = new Promise(fin => plan.once("style.load", fin));

// « Retour » ferme la fiche ouverte.
function suivreFiche(bulle) {
  bulle.on("open", () => bulle.once("close", guetterFermeture(() => bulle.remove())));
  return bulle;
}
const ouvrirFiche = (lonlat, html) => {
  lacherCentre();   // une fiche d'arrêt ou de service : la personne regarde ailleurs que le véhicule suivi
  return suivreFiche(new maplibregl.Popup({ maxWidth: tailleFiche(), offset: 8 })).setLngLat(lonlat).setHTML(html).addTo(plan);
};

// --- Lignes, arrêts, immeubles --------------------------------------------------
function reseauVisible() {
  const traces = new Map(), arrets = new Set();
  for (const p of D.parcours) {
    if (!visibles.has(p.l)) continue;
    traces.set(p.t, p.l);
    p.a.forEach(a => arrets.add(a));
  }
  return {
    lignes: collection([...traces].map(([t, l]) => ({
      type: "Feature",
      properties: { couleur: D.lignes[l].couleur, rang: { train: 0, tram: 2 }[D.lignes[l].groupe] ?? 1 },
      geometry: { type: "LineString", coordinates: D.traces[t].pts.map(versGeo) }
    }))),
    // Pas dessinés : les gares hors zone (leurs départs ne sont pas tous connus) et les doublons d'un arrêt Soléa.
    arrets: collection([...arrets].filter(a => D.arrets[a][3] !== 2 && !terminus(a))
      .map(a => pointGeo(D.arrets[a][0], D.arrets[a][1], { a, gare: gare(a) ? 1 : 0 })))
  };
}

// Gares de bout de ligne : des repères HTML, visibles à tout zoom.
let reperesTerminus = new Map();
function dessinerTerminus() {
  for (const repere of reperesTerminus.values()) repere.remove();
  reperesTerminus = new Map(terminusAffiches().map(a => {
    const [lat, lon, nom] = D.arrets[a], el = document.createElement("div");
    el.className = "borne-gare";
    el.title = nom;
    el.innerHTML = `<span></span><b>${esc(nom)}</b>`;
    el.addEventListener("click", e => {
      e.stopPropagation();
      mesurer("fiche-arret", { type: "gare" });
      ouvrirFiche([lon, lat], ficheArret(a));
    });
    return [a, new maplibregl.Marker({ element: el, anchor: "left", offset: [-8, 0] }).setLngLat([lon, lat]).addTo(plan)];
  }));
  nommerTerminus();
}

// Les noms qui se chevaucheraient sont tus ; la pastille reste, et sa fiche donne le nom.
function nommerTerminus() {
  const lisibles = nomsLisibles([...reperesTerminus.keys()], ([lat, lon]) => plan.project([lon, lat]));
  for (const [a, repere] of reperesTerminus) repere.getElement().classList.toggle("sans-nom", !lisibles.has(a));
}

function ajouterCouches() {
  for (const nom of ["lignes", "arrets", "precision"]) plan.addSource(nom, { type: "geojson", data: collection([]) });

  // Ordre des couches : tout ce qui est au sol d'abord, les immeubles translucides par-dessus.
  plan.addLayer({ id: "precision", type: "fill", source: "precision", paint: { "fill-color": variable("--primaire"), "fill-opacity": .15 } });
  plan.addLayer({
    id: "lignes", type: "line", source: "lignes",
    layout: { "line-join": "round", "line-cap": "round", "line-sort-key": ["get", "rang"] },
    paint: { "line-color": ["get", "couleur"], "line-width": ["match", ["get", "rang"], 2, 5, 0, 4, 3], "line-opacity": .9 }
  });
  plan.addLayer({
    id: "arrets", type: "circle", source: "arrets", minzoom: 14,
    paint: { "circle-radius": ["+", TACTILE ? 6 : 5, ["*", 2, ["get", "gare"]]], "circle-color": "#FFFFFF",
             "circle-stroke-color": "#1B2733", "circle-stroke-width": ["+", 1.5, ["*", 1.5, ["get", "gare"]]],
             "circle-pitch-alignment": "map" }
  });
  plan.addLayer({
    id: "immeubles", type: "fill-extrusion", source: "ign", "source-layer": "bati_surf", minzoom: 14,
    paint: {
      "fill-extrusion-height": ["coalesce", ["get", "hauteur"], 3],   // quelques bâtiments sans hauteur
      "fill-extrusion-color": ["match", ["get", "symbo"], "EGLISE_SURF", "#C25A1E", "BATI_PUBLIC", "#1F5A8C", "#8795A5"],
      "fill-extrusion-opacity": $("opacite").value / 100
    }
  });
  // L'IGN donne 4 m à la Tour de l'Europe et ne connaît la tour hertzienne que comme un point :
  // les deux sont décrites à part (tours.json). Sans « minzoom », elles servent de repères de loin.
  // « tolerance: 0 » : les barres du pylône sont trop fines pour être simplifiées.
  plan.addSource("tours", { type: "geojson", data: "tours.json", tolerance: 0 });
  plan.addLayer({
    id: "tours", type: "fill-extrusion", source: "tours", filter: ["!", ["has", "couleur"]],
    paint: {
      "fill-extrusion-base": ["get", "base"],
      "fill-extrusion-height": ["get", "hauteur"],
      "fill-extrusion-color": "#5F6B7A",
      "fill-extrusion-opacity": $("opacite").value / 100
    }
  });
  // La tour hertzienne (outils/creer_pylone.py) reste opaque : en transparence, son treillis s'efface.
  // Dézoomé, un simple fût la remplace.
  const couches = { pylone: { minzoom: 13, filter: ["all", ["has", "couleur"], ["!", ["has", "loin"]]] },
                    "pylone-loin": { maxzoom: 13, filter: ["has", "loin"] } };
  for (const [id, choix] of Object.entries(couches)) {
    plan.addLayer({
      id, type: "fill-extrusion", source: "tours", ...choix,
      paint: {
        "fill-extrusion-base": ["get", "base"],
        "fill-extrusion-height": ["get", "hauteur"],
        "fill-extrusion-color": ["get", "couleur"]
      }
    });
  }
}

// --- Relief : sol en volume, ombrage et teintes d'altitude, à la demande --------------
// Rien n'est téléchargé tant que le bouton n'a pas servi.
function creerRelief() {
  // Deux sources pour les mêmes tuiles : MapLibre rend mieux l'ombrage avec la sienne.
  plan.addSource("relief", ALTITUDES);
  plan.addSource("ombre", ALTITUDES);
  // Sous « precision », donc sous les lignes : leurs couleurs ne changent pas.
  plan.addLayer({
    id: "teintes", type: "color-relief", source: "ombre",
    paint: {
      "color-relief-opacity": .4,
      "color-relief-color": ["interpolate", ["linear"], ["elevation"],
        225, "#F1F4E4", 245, "#E4E7B4", 270, "#E3C477", 300, "#C98A45", 350, "#AD6F45", 600, "#8F5A3E"]
    }
  }, "precision");
  plan.addLayer({ id: "ombrage", type: "hillshade", source: "ombre", paint: { "hillshade-exaggeration": .45 } }, "precision");
}

let finAide;

function afficherRelief(oui) {
  if (oui && !plan.getSource("relief")) creerRelief();
  for (const id of ["teintes", "ombrage"]) {
    if (plan.getLayer(id)) plan.setLayoutProperty(id, "visibility", oui ? "visible" : "none");
  }
  plan.setTerrain(oui ? { source: "relief", exaggeration: GROSSISSEMENT } : null);
  $("relief").setAttribute("aria-pressed", oui);
  $("aide-relief").hidden = !oui;
  clearTimeout(finAide);
  if (oui) finAide = setTimeout(() => $("aide-relief").hidden = true, 8000);   // laisse la place à la carte
}

// --- Services : dessinés par la carte, au-dessus des immeubles ------------------------
// Une image par couple couleur / texte : des centaines de repères HTML ralentiraient un téléphone.
function imageRepere(classe, symbole) {
  const nom = `repere ${classe} ${symbole}`;
  if (plan.hasImage(nom)) return nom;
  const [service, etat] = classe.split(" ");
  const teinte = variable({ parkings: "--primaire", fontaines: "--primaire", autopartage: "--accent", recharge: "--alerte",
                            velocite: { vide: "--erreur", peu: "--alerte", perime: "--texte-discret" }[etat] ?? "--succes" }[service]);
  const toile = document.createElement("canvas");
  toile.width = 48;
  toile.height = 44;
  const g = toile.getContext("2d");
  g.scale(2, 2);
  g.fillStyle = variable("--surface");
  g.strokeStyle = teinte;
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(1.5, 1.5, 21, 19, service === "velocite" ? 9.5 : 4);
  g.fill();
  g.stroke();
  g.fillStyle = teinte;
  g.font = `700 11px ${variable("--police")}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(symbole, 12, 11.5);
  plan.addImage(nom, g.getImageData(0, 0, 48, 44), { pixelRatio: 2 });
  return nom;
}

// --- Arbres : une forme par port, en disques empilés -----------------------------
// Pour chaque forme (ordre de outils/creer_arbres.py) : [de, à, largeur], en parts de la hauteur et de la couronne.
const PORTS = [
  [[.3, .45, .7], [.45, .75, 1], [.75, .9, .8], [.9, 1, .45]],                           // boule
  [[.35, .5, .85], [.5, .8, 1], [.8, 1, .7]],                                            // étalé
  [[.15, .35, 1], [.35, .55, .78], [.55, .75, .55], [.75, .9, .35], [.9, 1, .15]],       // conique
  [[.15, .3, .7], [.3, .75, 1], [.75, .9, .7], [.9, 1, .35]],                            // colonne
  [[.2, .45, 1], [.45, .7, .95], [.7, .9, .75], [.9, 1, .4]],                            // pleureur
  [[.35, .55, .8], [.55, .8, 1], [.8, 1, .55]]                                           // petit à fleurs
];
const VERTS = ["#5E8F45", "#4F7F38", "#2F5D3C", "#47754A", "#8DAF58", "#85A95F"];
const ARBRES_MAXI = 1500, ARBRES_RAYON = 500;   // les plus proches du centre de la vue, en mètres
const ARBRES_AU_VOLANT = 250;                   // rayon autour du véhicule, place du conducteur
const COULOIR = 2, PASSAGE_LIBRE = 4.5;         // demi-largeur et hauteur laissées libres au véhicule (m)

// « ecart » : distance de l'arbre au trajet suivi, pour la place du conducteur.
function volumesArbre(p, ecart = Infinity) {
  if (ecart < 1.5) return [];   // tracé ou position imprécis : la caméra ne traverse pas un tronc
  const parLon = 111320 * Math.cos(p.lat * Math.PI / 180);
  const rond = (rayon, cotes) => {
    const bord = Array.from({ length: cotes + 1 }, (_, i) => {
      const a = 2 * Math.PI * (i % cotes) / cotes;
      return [p.lon + rayon * Math.cos(a) / parLon, p.lat + rayon * Math.sin(a) / 111130];
    });
    return { type: "Polygon", coordinates: [bord] };
  };
  const volume = (rayon, cotes, b, h, c) => ({ type: "Feature", properties: { b, h, c }, geometry: rond(rayon, cotes) });
  const port = PORTS[p.forme] ?? PORTS[0];
  const couronne = port[0][0] * p.h;
  let bas = couronne, rayon = p.d / 2;
  if (ecart - rayon < COULOIR) {   // la couronne surplombe le passage
    if (p.h >= PASSAGE_LIBRE + 1.5) bas = Math.max(bas, PASSAGE_LIBRE);   // relevée, comme un arbre élagué
    else rayon = Math.max(.3, ecart - COULOIR);                          // petit arbre : resserré
  }
  const etage = part => bas + (part * p.h - couronne) * (p.h - bas) / (p.h - couronne);
  return [volume(Math.min(.45, Math.max(.15, p.d / 24)), 4, 0, bas, "#6B5442"),
    ...port.map(([de, a, largeur]) => volume(rayon * largeur, 8, etage(de), etage(a), VERTS[p.forme] ?? VERTS[0]))];
}

function groupeArbres() {
  const id = "arbres";
  plan.addSource(id, { type: "geojson", data: collection([]), tolerance: 0 });
  // Dessinés avant les immeubles : on les voit à travers, comme les lignes.
  plan.addLayer({
    id, type: "fill-extrusion", source: id, layout: { visibility: "none" },
    paint: { "fill-extrusion-color": ["get", "c"], "fill-extrusion-base": ["get", "b"], "fill-extrusion-height": ["get", "h"] }
  }, "immeubles");
  let points = [], montres = false, route = null;   // route : où est le véhicule et son trajet, au volant
  const tracer = () => {
    if (!montres || (conduite && !route)) return;
    const { lat, lng } = conduite ? route.ici : plan.getCenter(), parLon = 111320 * Math.cos(lat * Math.PI / 180);
    const rayon = conduite ? ARBRES_AU_VOLANT : ARBRES_RAYON;
    const proches = [];
    for (const p of points) {
      const x = (p.lon - lng) * parLon, y = (p.lat - lat) * 111130, d2 = x * x + y * y;
      if (d2 < rayon * rayon) proches.push([d2, p]);
    }
    proches.sort((a, b) => a[0] - b[0]);
    plan.getSource(id).setData(collection(proches.slice(0, ARBRES_MAXI)
      .flatMap(([, p]) => volumesArbre(p, conduite ? route.ecart(p) : Infinity))));
  };
  // Au volant, la caméra bouge à chaque image : c'est conducteur.js qui demande de retracer.
  plan.on("moveend", () => { if (!conduite) tracer(); });
  return {
    afficher(oui) {
      if (oui === montres) return;
      montres = oui;
      plan.setLayoutProperty(id, "visibility", oui ? "visible" : "none");
      tracer();
    },
    suivre(ici, ecart) { route = { ici, ecart }; tracer(); },
    remplir(nouveaux) { points = nouveaux; tracer(); }
  };
}

function creerGroupe(nom) {
  if (nom === "arbres") return groupeArbres();
  const id = `service-${nom}`;
  plan.addSource(id, { type: "geojson", data: collection([]) });
  const couche = nom === "arceaux"
    ? { id, type: "circle", source: id, paint: { "circle-radius": 2.5, "circle-color": variable("--texte-discret"), "circle-opacity": .8 } }
    : { id, type: "symbol", source: id, layout: { "icon-image": ["get", "image"], "icon-allow-overlap": true, "icon-ignore-placement": true } };
  // Les arceaux, très nombreux, restent sous les autres repères.
  plan.addLayer(couche, nom === "arceaux" ? "service-velocite" : undefined);
  plan.setLayoutProperty(id, "visibility", "none");

  const groupe = {
    points: [], maj: 0,
    afficher: oui => plan.setLayoutProperty(id, "visibility", oui && !conduite ? "visible" : "none"),
    remplir(points, maj) {
      groupe.points = points;
      groupe.maj = nom === "velocite" ? maj : 0;
      plan.getSource(id).setData(collection(points.map((p, i) => {
        const a = nom === "arceaux" ? null : apparence(nom, p);
        return pointGeo(p.lat, p.lon, a ? { i, image: imageRepere(a.classe, a.symbole) } : { i });
      })));
    }
  };
  groupe.nom = nom;
  services.set(id, groupe);
  return groupe;
}

// Un toucher : le service s'il y en a un sous le doigt, sinon l'arrêt.
function toucher(e) {
  if (conduite || e.originalEvent.target !== plan.getCanvas()) return;   // repère de véhicule : il a sa propre fiche
  const marge = TACTILE ? 10 : 3, { x, y } = e.point;
  const trouve = plan.queryRenderedFeatures([[x - marge, y - marge], [x + marge, y + marge]], { layers: [...services.keys(), "arrets"] })[0];
  if (!trouve) {
    if (ETROIT.matches) ouvrirPanneau(false);
    return;
  }
  if (trouve.layer.id === "arrets") {
    const a = trouve.properties.a;
    mesurer("fiche-arret", { type: gare(a) ? "gare" : "arret" });
    ouvrirFiche(versGeo(D.arrets[a]), ficheArret(a));
  } else {
    const groupe = services.get(trouve.layer.id), p = groupe.points[trouve.properties.i];
    mesurer("fiche-service", { nom: groupe.nom });
    ouvrirFiche([p.lon, p.lat], fiche(p, groupe.maj));
  }
}

// --- Position -----------------------------------------------------------------
let repereMoi;

// Avec le relief, un déplacement sans animation laisse la caméra à l'altitude 0 : sous le terrain
// (Mulhouse est vers 480 m, hauteurs doublées), l'image reste fausse jusqu'au prochain zoom.
// On la recale sur le sol au centre. Sans tuile d'altitude reçue, on n'y touche pas.
function recalerAltitude() {
  if (!plan.getTerrain()) return;
  const sol = plan.queryTerrainElevation(plan.getCenter());
  if (sol != null) plan.jumpTo({ elevation: sol });
}

// Cercle de précision, en mètres, sous forme de polygone.
function cercle([lat, lon], rayon) {
  const bord = Array.from({ length: 49 }, (_, i) => {
    const angle = i * Math.PI / 24;
    return [lon + rayon * Math.cos(angle) / 74700, lat + rayon * Math.sin(angle) / 111195];
  });
  return collection([{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [bord] } }]);
}

// --- Ce que le panneau attend de la carte --------------------------------------------
const carte = {
  zoom: () => plan.getZoom() + 1,   // à zoom égal, MapLibre est d'un cran plus près que Leaflet

  vue() {
    // Au volant, la caméra est provisoire : on garde celle d'avant.
    const { center, zoom, pitch, bearing } = conduite?.camera ??
      { center: plan.getCenter(), zoom: plan.getZoom(), pitch: plan.getPitch(), bearing: plan.getBearing() };
    return { lat: center.lat, lon: center.lng, zoom: zoom + 1, pitch, bearing };
  },

  redessiner() {
    const r = reseauVisible();
    plan.getSource("lignes").setData(r.lignes);
    plan.getSource("arrets").setData(r.arrets);
    dessinerTerminus();
    animer();
  },

  creerGroupe,

  montrerPosition(ou, precision, couvert) {
    plan.getSource("precision").setData(cercle(ou, precision));
    if (!repereMoi) {
      const element = document.createElement("div");
      element.className = "moi";
      repereMoi = new maplibregl.Marker({ element }).setLngLat(versGeo(ou)).addTo(plan);
    }
    repereMoi.setLngLat(versGeo(ou));
    plan.easeTo({ center: versGeo(ou), zoom: 16, offset: [0, -couvert / 2], duration: 0 });
    recalerAltitude();
  },

  // Véhicule suivi : au centre de la partie visible. Pas pendant un geste ou une animation en cours.
  centrer(point, couvert, debut) {
    if (plan.isMoving()) return;
    plan.easeTo({ center: versGeo(point), zoom: debut ? Math.max(plan.getZoom(), 15.5) : plan.getZoom(),
                  offset: [0, -couvert / 2], duration: debut ? 600 : 0 });
    if (!debut) recalerAltitude();   // l'animation du début règle l'altitude elle-même
  },

  fermerFiches: () => document.querySelectorAll(".maplibregl-popup-close-button").forEach(b => b.click()),

  montrerVehicule(cle) {
    const v = vehicules.get(cle);
    if (!v) return;
    plan.easeTo({ center: v.marqueur.getLngLat(), zoom: Math.max(plan.getZoom(), 15.5) });
    if (!v.bulle.isOpen()) v.marqueur.togglePopup();
  },

  montrerStation(a) {
    const ou = versGeo(D.arrets[a]);
    plan.easeTo({ center: ou, zoom: 16.5 });
    ouvrirFiche(ou, ficheArret(a));
  }
};

// --- Véhicules ------------------------------------------------------------------
function animer() {
  if (document.hidden) return;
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
      const element = document.createElement("div");
      element.style.width = `${largeurVehicule(ligne)}px`;
      element.innerHTML = contenuVehicule(ligne);
      const bulle = suivreFiche(new maplibregl.Popup({ maxWidth: tailleFiche(), offset: 14 }));
      bulle.on("open", () => {
        mesurer("fiche-vehicule", { groupe: ligne.groupe });
        if (suivi?.cle !== c.cle) lacherCentre();
      });
      v = { element, bulle, marqueur: new maplibregl.Marker({ element }).setLngLat(versGeo(pos.point)).setPopup(bulle).addTo(plan) };
      vehicules.set(c.cle, v);
    }
    // classList, pour ne pas écraser les classes posées par MapLibre.
    classeVehicule(ligne, true).trim().split(" ").forEach(nom => v.element.classList.add(nom));
    v.element.classList.toggle("theorique", !h.direct);
    v.element.classList.toggle("suivi", suivi?.cle === c.cle);
    v.marqueur.setLngLat(versGeo(pos.point));
    // Récrire seulement si le texte change : sinon le bouton disparaît sous le doigt.
    const fiche = ficheVehicule(ligne, c, h, pos) + `<div class="actions-fiche">${boutonSuivre(c)}${boutonConduire(c)}</div>`;
    if (v.fiche !== fiche) v.bulle.setHTML(v.fiche = fiche);
  }
  if (!conduite) suivreVehicule(liste, t);

  for (const [cle, v] of vehicules) {
    if (!vus.has(cle)) { v.marqueur.remove(); vehicules.delete(cle); }
  }

  const resume = etatReseau(liste.length - liste.filter(x => x.c.p.train).length, direct, annulees, t, trains);
  $("compte").textContent = resume.compte;
  $("etat").textContent = resume.etat;
}

// --- Démarrage -----------------------------------------------------------------
async function demarrer() {
  D = await (await fetch("data/donnees.json")).json();
  await chargerSupplements();
  afficherValidite();
  chargerJour(new Date());

  await stylePret;
  ajouterCouches();
  construirePanneau();
  construireCouches();
  appliquerSelection();
  brancherPanneau();

  plan.on("zoomend", afficherCouches);
  plan.on("moveend", () => { if (!conduite) nommerTerminus(); });
  plan.on("click", toucher);
  plan.on("dragstart", lacherCentre);   // la personne déplace la carte : le véhicule suivi n'est plus centré
  plan.on("mouseenter", "arrets", () => plan.getCanvas().style.cursor = "pointer");
  plan.on("mouseleave", "arrets", () => plan.getCanvas().style.cursor = "");

  $("opacite").oninput = () => ["immeubles", "tours"].forEach(id => plan.setPaintProperty(id, "fill-extrusion-opacity", $("opacite").value / 100));
  const montrerAplat = aplat => {
    $("aplat").setAttribute("aria-pressed", aplat);
    $("aplat").textContent = aplat ? "Vue inclinée" : "Vue à plat";
  };
  montrerAplat(plan.getPitch() <= 5);   // vue reprise à plat
  $("aplat").onclick = () => {
    const aplat = plan.getPitch() > 5;
    mesurer("vue", { vue: aplat ? "a-plat" : "inclinee" });
    plan.easeTo({ pitch: aplat ? 0 : INCLINAISON, bearing: aplat ? 0 : -20 });
    montrerAplat(aplat);
  };
  $("relief").onclick = () => {
    const oui = $("relief").getAttribute("aria-pressed") !== "true";
    mesurer("relief", { etat: oui ? "affiche" : "masque" });
    garderPreference("relief", oui);
    afficherRelief(oui);
  };
  if (lirePreference("relief")) afficherRelief(true);

  const actualiser = async () => { await rafraichirRetards(); animer(); };
  actualiser();
  setInterval(animer, 1000);
  setInterval(actualiser, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) actualiser(); });
}

demarrer().catch(e => { console.error(e); panne("La vue 3D n'a pas pu démarrer. Vérifiez le réseau."); });
