"""Fabrique web/arbres.json : les arbres d'alignement de Mulhouse, avec leur taille mesurée.

Usage : python outils/creer_arbres.py [--force]

La Ville publie la position et l'essence, pas les dimensions. Elles sont mesurées sur le modèle
de hauteur LiDAR HD de l'IGN (sursol tous les 50 cm), bâtiments de la BD TOPO masqués.
Environ 500 Mo à lire la première fois ; les mesures sont gardées dans data/arbres/.
"""
import argparse
import array
import json
import math
import os
import time
import urllib.request
from collections import defaultdict
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
CACHE = RACINE / "data" / "arbres"
SORTIE = RACINE / "web" / "arbres.json"

JEU = "https://data.mulhouse-alsace.fr/api/explore/v2.1/catalog/datasets/68224_arbres_alignement"
WMS = ("https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&STYLES=&CRS=EPSG:4326"
       "&LAYERS=IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.WGS84G&FORMAT=image/x-bil;bits=32")
WFS = ("https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:batiment"
       "&OUTPUTFORMAT=application/json&SRSNAME=urn:ogc:def:crs:OGC:1.3:CRS84&COUNT=5000")

VOL = "2022-02-09"            # relevé LiDAR de Mulhouse : un arbre planté depuis n'y est pas
PAS = 0.5                     # m par pixel
CARRE = (0.0045, 0.0067)      # environ 500 m en latitude et longitude
MARGE = 12                    # m, pour mesurer les arbres au bord d'un carré
DEFAUT = (4, 2.0)             # hauteur et couronne d'un arbre non mesuré
ORIGINE = (47.7, 7.2)

# Formes dessinées en 3D, dans l'ordre attendu par web/3d.js.
BOULE, ETALE, CONIQUE, COLONNE, PLEUREUR, FLEURS = range(6)
GENRES = {
    ETALE: "PLATANUS AESCULUS QUERCUS FAGUS JUGLANS PAULOWNIA ZELKOVA STYPHNOLOBIUM SOPHORA GLEDITSIA "
           "CATALPA ALBIZIA ROBINIA AILANTHUS PTEROCARYA CASTANEA GYMNOCLADUS",
    CONIQUE: "PINUS PICEA CEDRUS ABIES LARIX METASEQUOIA TAXODIUM SEQUOIA PSEUDOTSUGA TSUGA LIQUIDAMBAR "
             "GINKGO ALNUS PYRUS CRYPTOMERIA",
    COLONNE: "CUPRESSUS CUPRESSOCYPARIS CALOCEDRUS CHAMAECYPARIS THUJA THUYA JUNIPERUS",
    FLEURS: "PRUNUS MALUS CRATAEGUS MAGNOLIA CERCIS AMELANCHIER KOELREUTERIA CORNUS SYRINGA CYDONIA MESPILUS",
}


def forme(essence):
    """Port de l'arbre : la variété l'emporte sur le genre."""
    nom = essence.upper()
    if any(m in nom for m in ("FASTIG", "FASTIAG", "COLUM", "PYRAMIDAL", "ITALICA")):
        return COLONNE
    if any(m in nom for m in ("PENDUL", "TRISTIS", "BABYLONICA")):
        return PLEUREUR
    if "GLOBOSUM" in nom or "UMBRACULIF" in nom:
        return BOULE
    genre = nom.split()[0].strip(".") if nom.split() else ""
    return next((f for f, liste in GENRES.items() if genre in liste.split()), BOULE)


def telecharger(url):
    requete = urllib.request.Request(url, headers={"User-Agent": "carte-solea-locale"})
    for essai in range(4):
        try:
            with urllib.request.urlopen(requete, timeout=120) as reponse:
                return reponse.read()
        except OSError:
            if essai == 3:
                raise
            time.sleep(5 * (essai + 1))


def ecrire(chemin, contenu):
    chemin.parent.mkdir(parents=True, exist_ok=True)
    tmp = chemin.with_suffix(chemin.suffix + ".tmp")
    tmp.write_bytes(contenu)
    os.replace(tmp, chemin)


def metres(lat):
    """Mètres par degré de latitude et de longitude."""
    return 111130, 111320 * math.cos(math.radians(lat))


def carre_de(lat, lon):
    return int(lat // CARRE[0]), int(lon // CARRE[1])


def masquer(z, largeur, hauteur, batiments, vers_pixel):
    """Met à zéro le sursol des bâtiments (élargis d'un pixel)."""
    for entite in batiments:
        g = entite["geometry"]
        for polygone in (g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]):
            anneaux = [[vers_pixel(p[1], p[0]) for p in anneau] for anneau in polygone]
            ys = [y for a in anneaux for _, y in a]
            for y in range(max(int(min(ys)), 0), min(int(max(ys)) + 1, hauteur)):
                croisements = sorted(
                    x0 + (y + 0.5 - y0) * (x1 - x0) / (y1 - y0)
                    for a in anneaux for (x0, y0), (x1, y1) in zip(a, a[1:])
                    if (y0 <= y + 0.5) != (y1 <= y + 0.5))
                for debut, fin in zip(croisements[::2], croisements[1::2]):
                    g0, d0 = max(int(debut) - 1, 0), min(int(fin) + 2, largeur)
                    if d0 <= g0:
                        continue
                    for ligne in range(max(y - 1, 0), min(y + 2, hauteur)):
                        z[ligne * largeur + g0:ligne * largeur + d0] = array.array("f", [0.0]) * (d0 - g0)


def mesurer_carre(carre, arbres, voisin):
    """Rend {identifiant: [hauteur, couronne]} pour les arbres d'un carré."""
    lat0, lon0 = carre[0] * CARRE[0], carre[1] * CARRE[1]
    m_lat, m_lon = metres(lat0)
    lat0 -= MARGE / m_lat
    lon0 -= MARGE / m_lon
    dlat, dlon = CARRE[0] + 2 * MARGE / m_lat, CARRE[1] + 2 * MARGE / m_lon
    largeur, hauteur = round(dlon * m_lon / PAS), round(dlat * m_lat / PAS)
    boite = f"{lat0},{lon0},{lat0 + dlat},{lon0 + dlon}"

    brut = telecharger(f"{WMS}&BBOX={boite}&WIDTH={largeur}&HEIGHT={hauteur}")
    if len(brut) != largeur * hauteur * 4:
        raise RuntimeError(f"réponse inattendue du service de hauteur : {brut[:200]!r}")
    z = array.array("f", brut)          # petit boutiste, comme la machine

    def vers_pixel(lat, lon):
        return (lon - lon0) / dlon * largeur, (1 - (lat - lat0) / dlat) * hauteur

    batiments, debut = [], 0
    while True:
        page = json.loads(telecharger(f"{WFS}&STARTINDEX={debut}&BBOX={boite},urn:ogc:def:crs:EPSG::4326"))["features"]
        batiments += page
        debut += len(page)
        if len(page) < 5000:
            break
    masquer(z, largeur, hauteur, batiments, vers_pixel)

    def sursol(px, py):
        return z[py * largeur + px] if 0 <= px < largeur and 0 <= py < hauteur else 0.0

    mesures = {}
    rayon_sommet = int(2 / PAS)
    for ident, lat, lon in arbres:
        x, y = vers_pixel(lat, lon)
        h = max(sursol(i, j)
                for j in range(int(y) - rayon_sommet, int(y) + rayon_sommet + 1)
                for i in range(int(x) - rayon_sommet, int(x) + rayon_sommet + 1)
                if math.hypot(i - x, j - y) * PAS <= 2.0)
        if h < 2.5:
            continue
        # La couronne s'arrête où le sursol chute, sans empiéter sur le voisin.
        limite = min(9.0, max(voisin[ident] * 0.65, 2.0))
        seuil = max(2.0, 0.35 * h)
        bords = []
        for k in range(24):
            angle = 2 * math.pi * k / 24
            d = PAS
            while d < limite:
                if sursol(int(x + math.cos(angle) * d / PAS), int(y + math.sin(angle) * d / PAS)) < seuil:
                    break
                d += PAS
            bords.append(d)
        bords.sort()
        mesures[ident] = [round(min(h, 40.0), 1), round(min(max(2 * bords[14], 1.5), 18.0), 1)]
    return mesures


def distances_voisins(arbres):
    """Distance de chaque arbre au plus proche, plafonnée à 20 m."""
    grille = defaultdict(list)
    plan = {}
    for ident, lat, lon in arbres:
        m_lat, m_lon = metres(47.75)
        x, y = lon * m_lon, lat * m_lat
        plan[ident] = (x, y)
        grille[int(x // 20), int(y // 20)].append(ident)
    voisin = {}
    for ident, (x, y) in plan.items():
        i, j = int(x // 20), int(y // 20)
        voisin[ident] = min((math.hypot(x - plan[o][0], y - plan[o][1])
                             for a in (i - 1, i, i + 1) for b in (j - 1, j, j + 1)
                             for o in grille.get((a, b), ()) if o != ident), default=20.0)
    return voisin


def main():
    args = argparse.ArgumentParser(description="Mesure les arbres de Mulhouse")
    args.add_argument("--force", action="store_true", help="retélécharger et remesurer")
    force = args.parse_args().force

    source = CACHE / "ville.json"
    if force or not source.exists():
        ecrire(source, telecharger(f"{JEU}/exports/json"))
    fiches = [f for f in json.loads(source.read_bytes()) if f.get("geo_point_2d")]
    maj = json.loads(telecharger(JEU))["metas"]["default"]["data_processed"][:10]

    arbres = [(n, f["geo_point_2d"]["lat"], f["geo_point_2d"]["lon"]) for n, f in enumerate(fiches)]
    voisin = distances_voisins(arbres)
    carres = defaultdict(list)
    for a in arbres:
        carres[carre_de(a[1], a[2])].append(a)

    mesures = {}
    for n, (carre, membres) in enumerate(sorted(carres.items()), 1):
        garde = CACHE / f"carre_{carre[0]}_{carre[1]}.json"
        if force or not garde.exists() or garde.stat().st_mtime < source.stat().st_mtime:
            ecrire(garde, json.dumps(mesurer_carre(carre, membres, voisin)).encode())
        mesures.update({int(k): v for k, v in json.loads(garde.read_bytes()).items()})
        if n % 20 == 0 or n == len(carres):
            print(f"{n}/{len(carres)} carrés", flush=True)

    lignes, compte = [], {"mesurés": 0, "plantés depuis le vol": 0, "sans végétation": 0}
    for ident, lat, lon in arbres:
        recent = (fiches[ident].get("date_plant") or "") >= VOL
        if recent or ident not in mesures:
            compte["plantés depuis le vol" if recent else "sans végétation"] += 1
            h, d = DEFAUT
        else:
            compte["mesurés"] += 1
            h, d = mesures[ident]
        lignes.append((round((lat - ORIGINE[0]) * 1e6), round((lon - ORIGINE[1]) * 1e6),
                       round(h), round(d * 10), forme(fiches[ident].get("libelle_es") or "")))
    lignes.sort()

    # Cinq nombres par arbre, à plat : latitude, longitude (millionièmes de degré depuis l'origine),
    # hauteur (m), couronne (dm), forme.
    sortie = {"maj": maj, "releve": VOL, "origine": ORIGINE, "arbres": [v for ligne in lignes for v in ligne]}
    ecrire(SORTIE, json.dumps(sortie, separators=(",", ":")).encode())
    print(f"{len(lignes)} arbres :", compte)


if __name__ == "__main__":
    main()
