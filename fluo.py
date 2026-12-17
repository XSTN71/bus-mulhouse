"""Cars Fluo du Haut-Rhin qui desservent Mulhouse et son agglomération (GTFS de la Région Grand Est).

On garde les trajets qui ont au moins un arrêt à Mulhouse ou dans l'une des 39 communes de m2A (contours dans
sources/m2a_communes.json) : les lignes 854 à 865 et leurs voisines, plus les circuits 8xxx, surtout scolaires.
Un trajet qui reste hors de l'agglomération, un car Thann - Cernay par exemple, n'est pas gardé.

Le GTFS Fluo est découpé en un petit GTFS, converti ensuite par gtfs.preparer comme celui de Soléa :
la page traite les cars comme les bus, avec les mêmes tracés et les mêmes calculs de position.
"""

import csv
import io
import json
import re
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path

import gtfs
from gtfs import _lignes_csv


CONTOURS = Path(__file__).resolve().parent / "sources" / "m2a_communes.json"


def _charger_contours():
    """[(lat mini, lat maxi, lon mini, lon maxi, [(lat, lon), ...])] pour chaque commune de l'agglomération."""
    contours = []
    for points in json.loads(CONTOURS.read_text(encoding="utf-8"))["communes"].values():
        lats, lons = [p[0] for p in points], [p[1] for p in points]
        contours.append((min(lats), max(lats), min(lons), max(lons), points))
    return contours


M2A = _charger_contours()


def dans_m2a(lat, lon):
    """Vrai si le point est dans une commune de Mulhouse Alsace Agglomération (tir de rayon, boîte englobante d'abord)."""
    for lat0, lat1, lon0, lon1, points in M2A:
        if not (lat0 <= lat <= lat1 and lon0 <= lon <= lon1):
            continue
        dedans = False
        for (la, lo), (lb, ob) in zip(points, points[1:] + points[:1]):
            if (lo > lon) != (ob > lon) and lat < (lb - la) * (lon - lo) / (ob - lo) + la:
                dedans = not dedans
        if dedans:
            return True
    return False


def _sans_accents(texte):
    return unicodedata.normalize("NFD", texte).encode("ascii", "ignore").decode().upper()


def a_mulhouse(nom):
    """Les arrêts de Mulhouse s'appellent « MULHOUSE - Bel Air » ; la gare routière, « Gare de Mulhouse »."""
    n = _sans_accents(nom).strip()
    return re.match(r"MULHOUSE\b", n) is not None or n == "GARE DE MULHOUSE"


def _nom_arret(nom):
    """« MULHOUSE - Bel Air » devient « BEL AIR », le nom de l'arrêt Soléa voisin : la page réunit leurs départs."""
    if not re.match(r"\s*MULHOUSE\s*-", nom, re.I):
        return nom.strip()
    return re.sub(r"\s+SOLEA$", "", _sans_accents(re.sub(r"^\s*MULHOUSE\s*-\s*", "", nom, flags=re.I)).strip())


def _nom_solea(arrets_solea):
    """Rend une fonction (lat, lon, nom Fluo) -> nom de l'arrêt Soléa à 60 m ou moins, sinon le nom Fluo nettoyé.

    « WITTENHEIM - Place Thiers » et « PLACE DE THIERS » sont le même arrêt : sous un même nom, la page réunit
    leurs départs et ne dessine qu'un repère."""
    case = defaultdict(list)
    for lat, lon, nom in arrets_solea:
        case[(int(lat * 200), int(lon * 200))].append((lat, lon, nom))   # cases d'environ 550 m sur 370 m

    def nom(lat, lon, nom_fluo):
        meilleur = (60.0, None)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for la, lo, n in case.get((int(lat * 200) + dx, int(lon * 200) + dy), ()):
                    ecart = ((lat - la) * gtfs.M_LAT) ** 2 + ((lon - lo) * gtfs.M_LON) ** 2
                    if ecart ** 0.5 <= meilleur[0]:
                        meilleur = (ecart ** 0.5, n)
        return meilleur[1] or _nom_arret(nom_fluo)
    return nom


def _ville(nom):
    """La ville d'un arrêt : « SIERENTZ - Gare » donne SIERENTZ, tout arrêt de Mulhouse donne MULHOUSE."""
    return "MULHOUSE" if a_mulhouse(nom) else _sans_accents(nom.split(" - ")[0].strip())


def _simplifier(points, tolerance=3.0):
    """Douglas-Peucker sur [(lat, lon)] : garde les points qui écartent le tracé de plus de `tolerance` mètres."""
    xy = [(lon * gtfs.M_LON, lat * gtfs.M_LAT) for lat, lon in points]
    garde = [False] * len(xy)
    garde[0] = garde[-1] = True
    pile = [(0, len(xy) - 1)]
    while pile:
        a, b = pile.pop()
        ax, ay = xy[a]
        dx, dy = xy[b][0] - ax, xy[b][1] - ay
        long2 = dx * dx + dy * dy
        pire, rang = 0.0, None
        for i in range(a + 1, b):
            px, py = xy[i][0] - ax, xy[i][1] - ay
            u = 0.0 if long2 == 0 else max(0.0, min(1.0, (px * dx + py * dy) / long2))
            ecart = ((px - u * dx) ** 2 + (py - u * dy) ** 2) ** 0.5
            if ecart > pire:
                pire, rang = ecart, i
        if rang is not None and pire > tolerance:
            garde[rang] = True
            pile += [(a, rang), (rang, b)]
    return [p for p, g in zip(points, garde) if g]


def _formes_simplifiees(z, voulus):
    """Les lignes de shapes.txt des tracés voulus, avec moins de points (3 m de tolérance)."""
    formes = defaultdict(list)
    for r in _lignes_csv(z, "shapes.txt"):
        if r["shape_id"] in voulus:
            formes[r["shape_id"]].append((int(r["shape_pt_sequence"]), float(r["shape_pt_lat"]), float(r["shape_pt_lon"])))
    for shape_id, pts in sorted(formes.items()):
        gardes = _simplifier([(la, lo) for _, la, lo in sorted(pts)])
        for k, (la, lo) in enumerate(gardes, 1):
            yield {"shape_id": shape_id, "shape_pt_sequence": k, "shape_pt_lat": la, "shape_pt_lon": lo}


def _ecrire(z, nom, champs, lignes):
    sortie = io.StringIO()
    ecrivain = csv.DictWriter(sortie, fieldnames=champs, lineterminator="\n", extrasaction="ignore")
    ecrivain.writeheader()
    ecrivain.writerows(lignes)
    z.writestr(nom, sortie.getvalue())


def _champs(z, nom):
    return csv.DictReader(io.TextIOWrapper(z.open(nom), "utf-8-sig")).fieldnames


def _dans_agglo(arret):
    return a_mulhouse(arret["stop_name"]) or dans_m2a(float(arret["stop_lat"]), float(arret["stop_lon"]))


def decouper(chemin_zip):
    """Rend (GTFS réduit en mémoire, nombre de trajets gardés). Le GTFS Fluo couvre tout le Haut-Rhin."""
    with zipfile.ZipFile(chemin_zip) as z:
        arrets = {r["stop_id"]: r for r in _lignes_csv(z, "stops.txt")}
        trips = {r["trip_id"]: r for r in _lignes_csv(z, "trips.txt")}
        par_course = defaultdict(list)
        for r in _lignes_csv(z, "stop_times.txt"):
            par_course[r["trip_id"]].append(r)

        dans = {s: _dans_agglo(a) for s, a in arrets.items()}
        gardes = set()
        for trip_id, lignes in par_course.items():
            lignes.sort(key=lambda r: int(r["stop_sequence"]))
            if trip_id in trips and any(dans[r["stop_id"]] for r in lignes):
                gardes.add(trip_id)

        routes = {trips[t]["route_id"] for t in gardes}
        services = {trips[t]["service_id"] for t in gardes}
        formes = {trips[t]["shape_id"] for t in gardes if trips[t].get("shape_id")}
        points = {r["stop_id"] for t in gardes for r in par_course[t]}

        sortie = io.BytesIO()
        with zipfile.ZipFile(sortie, "w", zipfile.ZIP_DEFLATED) as petit:
            horaires = []
            for t in sorted(gardes):
                for r in par_course[t]:
                    r = dict(r)
                    # Le GTFS Fluo compte la distance en mètres, gtfs.preparer l'attend en kilomètres.
                    if r.get("shape_dist_traveled"):
                        r["shape_dist_traveled"] = str(float(r["shape_dist_traveled"]) / 1000)
                    r["arrival_time"] = r["arrival_time"] or r["departure_time"]
                    r["departure_time"] = r["departure_time"] or r["arrival_time"]
                    horaires.append(r)
            _ecrire(petit, "stop_times.txt", _champs(z, "stop_times.txt"), horaires)
            _ecrire(petit, "trips.txt", _champs(z, "trips.txt"), (trips[t] for t in sorted(gardes)))
            _ecrire(petit, "stops.txt", _champs(z, "stops.txt"), (arrets[s] for s in sorted(points)))
            _ecrire(petit, "shapes.txt", ["shape_id", "shape_pt_sequence", "shape_pt_lat", "shape_pt_lon"],
                    _formes_simplifiees(z, formes))
            for nom, cle, voulus in (("routes.txt", "route_id", routes),
                                     ("calendar.txt", "service_id", services),
                                     ("calendar_dates.txt", "service_id", services)):
                _ecrire(petit, nom, _champs(z, nom), (r for r in _lignes_csv(z, nom) if r[cle] in voulus))
    sortie.seek(0)
    return sortie, len(gardes)


def preparer(chemin_zip, arrets_solea=()):
    """arrets_solea : [(lat, lon, nom)] des arrêts Soléa, dont les cars Fluo reprennent le nom."""
    petit, gardes = decouper(chemin_zip)
    with zipfile.ZipFile(petit) as z:
        types = {r["route_short_name"].strip(): r["route_type"] for r in _lignes_csv(z, "routes.txt")}
    petit.seek(0)
    donnees = gtfs.preparer(petit)
    for ligne in donnees["lignes"]:
        # Les lignes régulières (type 204) forment un groupe ; les circuits 8xxx (types 712 et 713, surtout scolaires),
        # un autre, masqué par défaut comme les scolaires de Soléa.
        ligne["groupe"] = "fluo" if types[ligne["nom"]] == "204" else "fluoscol"
    for parcours in donnees["parcours"]:
        # Le libellé du GTFS mêle des numéros de service (« SERV 16 », « SEWEN -SER 32 ») : on lit les arrêts.
        parcours["o"], parcours["dir"] = (_ville(donnees["arrets"][parcours["a"][i]][2]) for i in (0, -1))
    nom_solea = _nom_solea(arrets_solea)
    for arret in donnees["arrets"]:
        arret[2] = nom_solea(arret[0], arret[1], arret[2])
    donnees["controle"]["trajets_gardes"] = gardes
    donnees["controle"]["arrets"] = len(donnees["arrets"])
    return donnees
