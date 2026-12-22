"""Trains SNCF autour de Mulhouse : horaires (GTFS SNCF) et tracés (Train Nomade), sans dépendance externe.

Sortie au même format que gtfs.preparer, pour que la page traite les trains comme les bus et les trams.
Les deux sources sont sous licence ODbL : le résultat (trains.json) l'est aussi, à part des horaires Soléa.

Un train qui s'arrête à Mulhouse est gardé sur tout son trajet, de son origine à son terminus. Les autres
trains de la zone ne le sont que sur la partie qui la touche : les gares de la zone, plus la gare d'avant et
celle d'après, pour qu'on les voie arriver et partir.

Drapeau des gares (4e champ) : 1 dans la zone, 3 en bout de ligne hors zone (dessinée et nommée),
2 traversée hors zone (non dessinée).
"""

import re
import zipfile
from collections import defaultdict
from datetime import date, timedelta

from gtfs import _cumul, _lignes_csv, _secondes, simplifier

# Réseau Soléa et ses abords : sud, nord, ouest, est.
ZONE = (47.66, 47.89, 7.07, 7.57)

# Catégorie lue dans l'identifiant d'arrêt SNCF (« StopPoint:OCETrain TER-87182063 ») : nom court, nom long, couleur.
CATEGORIES = {
    "Train TER": ("TER", "TER Grand Est", "#47515E"),
    "TGV INOUI": ("TGV", "TGV INOUI", "#6D2E8E"),
    "OUIGO": ("OUIGO", "OUIGO", "#C4006A"),
    "Lyria": ("Lyria", "TGV Lyria", "#9B1B30"),
    "ICE": ("ICE", "ICE (Deutsche Bahn)", "#2F3640"),
    "INTERCITES": ("IC", "Intercités", "#1F4E79"),
}
AUTRE = ("Train", "Autre train", "#5B6B7A")


def dans_zone(lat, lon):
    return ZONE[0] <= lat <= ZONE[1] and ZONE[2] <= lon <= ZONE[3]


def _uic(stop_id):
    return stop_id.rsplit("-", 1)[-1]


def _categorie(stop_id):
    return stop_id.split(":", 1)[-1][3:].rsplit("-", 1)[0]   # « OCETrain TER-871… » → « Train TER »


def _jours(debut, fin):
    j = date(int(debut[:4]), int(debut[4:6]), int(debut[6:]))
    f = date(int(fin[:4]), int(fin[4:6]), int(fin[6:]))
    while j <= f:
        yield j
        j += timedelta(days=1)


def _service(dates):
    """Une liste de dates SNCF → le format Soléa : jours de semaine, période, ajouts et retraits.

    Le motif de semaine est celui qui demande le moins d'exceptions : quelques octets au lieu de 150 dates.
    """
    dates = sorted(dates)
    presentes = set(dates)
    debut, fin = dates[0], dates[-1]
    oui, non = [0] * 7, [0] * 7
    for j in _jours(debut, fin):
        (oui if j.strftime("%Y%m%d") in presentes else non)[j.weekday()] += 1
    motif = "".join("1" if oui[k] > non[k] else "0" for k in range(7))
    plus, moins = [], []
    for j in _jours(debut, fin):
        cle, prevu = j.strftime("%Y%m%d"), motif[j.weekday()] == "1"
        if prevu and cle not in presentes:
            moins.append(cle)
        elif not prevu and cle in presentes:
            plus.append(cle)
    return {"j": motif, "d": debut, "f": fin, "plus": plus, "moins": moins}


def preparer(chemin_zip, voies):
    """voies : {"uicA-uicB": [[lat, lon], ...]}, tracé de A vers B (outils/creer_voies_ferrees.py)."""
    with zipfile.ZipFile(chemin_zip) as z:
        points = {r["stop_id"]: r for r in _lignes_csv(z, "stops.txt")}
        routes = {r["route_id"]: r for r in _lignes_csv(z, "routes.txt")}
        # Trains seulement : les tram-trains sont déjà dans le GTFS Soléa, les cars ne roulent pas sur les voies.
        trips = {r["trip_id"]: r for r in _lignes_csv(z, "trips.txt") if routes[r["route_id"]]["route_type"] == "2"}
        dates = defaultdict(list)
        for r in _lignes_csv(z, "calendar_dates.txt"):
            if r["exception_type"] == "1":
                dates[r["service_id"]].append(r["date"])
        horaires = defaultdict(list)
        for r in _lignes_csv(z, "stop_times.txt"):
            if r["trip_id"] in trips:
                horaires[r["trip_id"]].append(
                    (int(r["stop_sequence"]), r["stop_id"], _secondes(r["arrival_time"]), _secondes(r["departure_time"]))
                )

    def gare(stop_id):
        p = points[stop_id]
        parent = points.get(p.get("parent_station") or "", p)
        # « Paris Gare de Lyon Hall 1 - 2 » : le hall n'aide pas le voyageur à Mulhouse.
        return float(p["stop_lat"]), float(p["stop_lon"]), re.sub(r"\s+Hall\s+\d.*$", "", parent["stop_name"].strip())

    index = lambda table: (lambda cle: table.setdefault(cle, len(table)))
    i_arret, i_ligne, i_service, i_trace, i_parcours, i_profil = ({} for _ in range(6))
    arrets, lignes, services, traces, parcours, profils, courses = [], [], [], [], [], [], []
    troncons_droits = set()

    for trip_id, h in horaires.items():
        h.sort()
        zone = [k for k, x in enumerate(h) if dans_zone(*gare(x[1])[:2])]
        if not zone or not dates.get(trips[trip_id]["service_id"]):
            continue
        # Cars et navettes de remplacement, parfois rangés avec les trains : ils roulent sur la route.
        if any(_categorie(x[1]).startswith(("Car", "Navette")) for x in h):
            continue
        entier = any(gare(x[1])[2] == "Mulhouse" for x in h)
        debut, fin = (0, len(h) - 1) if entier else (max(0, zone[0] - 1), min(len(h) - 1, zone[-1] + 1))
        garde = h[debut:fin + 1]
        if len(garde) < 2:
            continue

        nom, long, couleur = CATEGORIES.get(_categorie(garde[0][1]), AUTRE)
        li = index(i_ligne)(nom)
        if li == len(lignes):
            lignes.append({"nom": nom, "long": long, "couleur": couleur, "texte": "#FFFFFF", "groupe": "train"})

        ids = []
        for _, sid, *_ in garde:
            lat, lon, nom_gare = gare(sid)
            cle = _uic(sid)
            ai = index(i_arret)(cle)
            if ai == len(arrets):
                ici = dans_zone(lat, lon)
                # Les gares de la zone se distinguent des arrêts de bus ; les autres ne sont pas dessinées.
                arrets.append([round(lat, 6), round(lon, 6), f"Gare de {nom_gare}" if ici else nom_gare, 1 if ici else 2])
            ids.append(ai)

        for k in (0, len(h) - 1):                       # bout de ligne du train, s'il est gardé
            if debut <= k <= fin and arrets[ids[k - debut]][3] == 2:
                arrets[ids[k - debut]][3] = 3

        uics = tuple(_uic(x[1]) for x in garde)
        ti = index(i_trace)(uics)
        if ti == len(traces):
            pts, bornes, droit = [], [0], False   # bornes : rang du point de chaque gare dans pts
            for a, b in zip(uics, uics[1:]):
                morceau = voies.get(f"{a}-{b}") or (voies.get(f"{b}-{a}") or [])[::-1]
                if len(morceau) < 2:
                    morceau, droit = [arrets[i_arret[a]][:2], arrets[i_arret[b]][:2]], True
                    troncons_droits.add((a, b))
                if not any(dans_zone(*arrets[i_arret[u]][:2]) for u in (a, b)):
                    morceau = simplifier(morceau, 30.0)       # loin de Mulhouse : 30 m d'écart suffisent
                pts.extend(morceau if not pts else morceau[1:])
                bornes.append(len(pts) - 1)
            cum = _cumul(pts)
            traces.append({"pts": [[round(la, 5), round(lo, 5)] for la, lo in pts],
                           "cum": [round(c) for c in cum], "droit": droit, "d": [round(cum[k]) for k in bornes]})

        complet = [gare(x[1])[2] for x in (h[0], h[-1])]
        cle_parcours = (li, ti, tuple(x[1] for x in garde), complet[0], complet[1])
        pi = index(i_parcours)(cle_parcours)
        if pi == len(parcours):
            parcours.append({
                "l": li, "t": ti, "a": ids, "q": [x[0] for x in garde], "d": traces[ti]["d"],
                "sid": [x[1] for x in garde], "dir": complet[1], "o": complet[0],
            })

        depart = garde[0][2]
        profil = tuple(v for x in garde for v in (x[2] - depart, x[3] - depart))
        fi = index(i_profil)(profil)
        if fi == len(profils):
            profils.append(profil)

        service_id = trips[trip_id]["service_id"]
        si = index(i_service)(service_id)
        if si == len(services):
            services.append(_service(dates[service_id]))

        courses.append([trip_id, pi, fi, depart, si, trips[trip_id].get("trip_headsign", "").strip()])

    for tr in traces:
        del tr["d"]
    debuts = [s["d"] for s in services]
    fins = [s["f"] for s in services]
    return {
        "arrets": arrets, "lignes": lignes, "services": services, "traces": traces,
        "parcours": parcours, "profils": profils, "courses": courses, "zone": list(ZONE),
        "validite": [min(debuts), max(fins)] if services else ["0", "0"],
        "controle": {
            "courses": len(courses), "parcours": len(parcours), "gares_zone": sum(a[3] == 1 for a in arrets),
            "traces_droits": sum(tr["droit"] for tr in traces), "troncons_sans_trace": sorted(f"{a}-{b}" for a, b in troncons_droits),
        },
    }
