"use strict";
// Maquette 3D : MapLibre, immeubles de l'IGN (Plan IGN, hauteurs de la BD TOPO), lignes, arrêts, véhicules.
// Le calcul des positions vient de horaires.js, comme pour la carte 2D.

const TUILES_IGN = "https://data.geopf.fr/tms/1.0.0/PLAN.IGN/{z}/{x}/{y}.pbf";
const CENTRE = [7.3390, 47.7470];   // MapLibre attend [longitude, latitude]
const INCLINAISON = 58;
const TACTILE = matchMedia("(pointer: coarse)").matches;
const visibles = new Set(), vehicules = new Map();
const tailleFiche = () => `${Math.min(420, window.innerWidth - 40)}px`;
const versGeo = ([lat, lon]) => [lon, lat];

const plan = new maplibregl.Map({
  container: "plan3d",
  center: CENTRE, zoom: 16, pitch: INCLINAISON, bearing: -20, maxPitch: 70,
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

function ajouterCouches() {
  const traces = new Map(), arrets = new Set();
  for (const p of D.parcours) {
    if (!visibles.has(p.l)) continue;
    traces.set(p.t, p.l);
    p.a.forEach(a => arrets.add(a));
  }
  const collection = features => ({ type: "geojson", data: { type: "FeatureCollection", features } });

  plan.addSource("lignes", collection([...traces].map(([t, l]) => ({
    type: "Feature",
    properties: { couleur: D.lignes[l].couleur, tram: D.lignes[l].groupe === "tram" ? 1 : 0 },
    geometry: { type: "LineString", coordinates: D.traces[t].pts.map(versGeo) }
  }))));
  plan.addSource("arrets", collection([...arrets].map(a => ({
    type: "Feature", properties: { a }, geometry: { type: "Point", coordinates: versGeo(D.arrets[a]) }
  }))));

  // Ordre des couches : tout ce qui est au sol d'abord, les immeubles translucides par-dessus.
  plan.addLayer({
    id: "lignes", type: "line", source: "lignes",
    layout: { "line-join": "round", "line-cap": "round", "line-sort-key": ["get", "tram"] },
    paint: { "line-color": ["get", "couleur"], "line-width": ["case", ["==", ["get", "tram"], 1], 5, 3], "line-opacity": .9 }
  });
  plan.addLayer({
    id: "arrets", type: "circle", source: "arrets", minzoom: 14,
    paint: { "circle-radius": TACTILE ? 6 : 5, "circle-color": "#FFFFFF", "circle-stroke-color": "#1B2733", "circle-stroke-width": 1.5,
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

  plan.on("click", "arrets", e => {
    const a = e.features[0].properties.a;
    new maplibregl.Popup({ maxWidth: tailleFiche() }).setLngLat(versGeo(D.arrets[a])).setHTML(ficheArret(a)).addTo(plan);
  });
  plan.on("mouseenter", "arrets", () => plan.getCanvas().style.cursor = "pointer");
  plan.on("mouseleave", "arrets", () => plan.getCanvas().style.cursor = "");
}

function animer() {
  if (document.hidden) return;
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
      const element = document.createElement("div");
      element.style.width = `${largeurVehicule(ligne)}px`;
      element.innerHTML = contenuVehicule(ligne);
      const fiche = new maplibregl.Popup({ maxWidth: tailleFiche(), offset: 14 });
      v = { element, fiche, marqueur: new maplibregl.Marker({ element }).setLngLat(versGeo(pos.point)).setPopup(fiche).addTo(plan) };
      vehicules.set(c.cle, v);
    }
    // classList, pour ne pas écraser les classes posées par MapLibre.
    classeVehicule(ligne, true).trim().split(" ").forEach(nom => v.element.classList.add(nom));
    v.element.classList.toggle("theorique", !h.direct);
    v.marqueur.setLngLat(versGeo(pos.point));
    v.fiche.setHTML(ficheVehicule(ligne, c, h, pos));
  }

  for (const [cle, v] of vehicules) {
    if (!vus.has(cle)) { v.marqueur.remove(); vehicules.delete(cle); }
  }

  const resume = etatReseau(vus.size, direct, annulees, t);
  $("compte").textContent = resume.compte;
  $("etat").textContent = resume.etat;
}

// Images par seconde pendant le dernier mouvement : pour juger sur pièce si le téléphone suit.
function mesurerFluidite() {
  let debut = 0, images = 0;
  plan.on("movestart", () => { debut = performance.now(); images = 0; });
  plan.on("render", () => { if (debut) images++; });
  plan.on("moveend", () => {
    const duree = (performance.now() - debut) / 1000;
    if (debut && duree > .4) $("mesure").textContent = `${Math.round(images / duree)} images/s`;
    debut = 0;
  });
}

async function demarrer() {
  D = await (await fetch("data/donnees.json")).json();
  // Mêmes lignes que sur la carte 2D.
  let gardees = null;
  try { gardees = JSON.parse(localStorage.getItem("lignes")); } catch { /* stockage indisponible */ }
  D.lignes.forEach((l, i) => { if (gardees ? gardees.includes(l.nom) : l.groupe !== "scolaire") visibles.add(i); });
  chargerJour(new Date());

  await new Promise(fin => plan.loaded() ? fin() : plan.once("load", fin));
  ajouterCouches();
  mesurerFluidite();

  $("opacite").oninput = () => plan.setPaintProperty("immeubles", "fill-extrusion-opacity", $("opacite").value / 100);
  $("aplat").onclick = () => {
    const aplat = plan.getPitch() > 5;
    plan.easeTo({ pitch: aplat ? 0 : INCLINAISON, bearing: aplat ? 0 : -20 });
    $("aplat").setAttribute("aria-pressed", aplat);
    $("aplat").textContent = aplat ? "Vue inclinée" : "Vue à plat";
  };

  const actualiser = async () => { await rafraichirRetards(); animer(); };
  animer();
  actualiser();
  setInterval(animer, 1000);
  setInterval(actualiser, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) actualiser(); });
}

demarrer().catch(e => { $("compte").textContent = "Erreur : " + e.message; });
