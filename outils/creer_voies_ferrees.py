"""Extrait les tracés ferroviaires utiles à la carte : sources/voies_ferrees.json.

Source : Train Nomade, « Tracés ferroviaires entre deux arrêts en France » (ODbL), recalculé chaque mois
d'après OpenStreetMap. Sont gardés :
- les tronçons dont une gare est dans la zone de trains.py ;
- pour chaque paire de gares desservie sans arrêt intermédiaire que Train Nomade ne trace pas
  (Paris–Mulhouse par exemple), l'enchaînement de tronçons le plus court entre les deux.
Les voies bougent rarement : relancer ce script de temps en temps suffit, la construction de nuit
n'en dépend pas. Un tronçon toujours absent est tracé en ligne droite, et construire.py le signale.

Usage : python outils/creer_voies_ferrees.py [traces-ferroviaires.geojson]
Il lit les horaires SNCF de data/sncf.gtfs.zip (les télécharge s'ils manquent).
"""

import heapq
import json
import math
import os
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE))
import construire  # noqa: E402
import trains  # noqa: E402

URL = "https://api.trainnomade.fr/donnees/v1/traces-ferroviaires.geojson"
SORTIE = RACINE / "sources" / "voies_ferrees.json"
DETOUR_MAX = 1.6   # un chemin plus long que 1,6 fois le vol d'oiseau n'est pas le bon


def longueur(pts):
    return sum(math.dist((a[0] * 111195, a[1] * 74700), (b[0] * 111195, b[1] * 74700)) for a, b in zip(pts, pts[1:]))


def chemin(graphe, voies, depart, arrivee, vol_oiseau):
    """Plus court enchaînement de tronçons de depart à arrivee, en points [lat, lon], ou None."""
    distances, avant, file = {depart: 0.0}, {}, [(0.0, depart)]
    while file:
        d, n = heapq.heappop(file)
        if n == arrivee:
            break
        if d > distances.get(n, math.inf) or d > DETOUR_MAX * vol_oiseau:
            continue
        for voisin, cle, sens, l in graphe[n]:
            if d + l < distances.get(voisin, math.inf):
                distances[voisin] = d + l
                avant[voisin] = (n, cle, sens)
                heapq.heappush(file, (d + l, voisin))
    if arrivee not in avant:
        return None
    morceaux, n = [], arrivee
    while n != depart:
        n, cle, sens = avant[n]
        morceaux.append(voies[cle] if sens else voies[cle][::-1])
    pts = []
    for m in reversed(morceaux):
        pts.extend(m if not pts else m[1:])
    return pts


def main():
    if len(sys.argv) > 1:
        brut = Path(sys.argv[1]).read_bytes()
    else:
        requete = urllib.request.Request(URL, headers={"User-Agent": "carte-solea-locale"})
        with urllib.request.urlopen(requete, timeout=120) as reponse:
            brut = reponse.read()

    toutes, graphe, gares, calcul = {}, defaultdict(list), {}, set()
    for f in json.loads(brut)["features"]:
        p, co = f["properties"], f["geometry"]["coordinates"]
        if f["geometry"]["type"] != "LineString" or len(co) < 2:
            continue
        a, b = str(p["code_uic_a"]), str(p["code_uic_b"])
        cle = f"{a}-{b}"
        toutes[cle] = [[round(lat, 5), round(lon, 5)] for lon, lat, *_ in co]
        l = longueur(toutes[cle])
        graphe[a].append((b, cle, True, l))
        graphe[b].append((a, cle, False, l))
        gares[a], gares[b] = toutes[cle][0], toutes[cle][-1]
        calcul.add(p.get("date_calcul", ""))

    voies = {cle: pts for cle, pts in toutes.items() if trains.dans_zone(*pts[0]) or trains.dans_zone(*pts[-1])}

    construire.mettre_a_jour_sncf()
    manquants = trains.preparer(construire.ZIP_SNCF, voies)["controle"]["troncons_sans_trace"]
    composes = 0
    for cle in manquants:
        a, b = cle.split("-")
        if f"{b}-{a}" in voies or a not in gares or b not in gares:
            continue
        pts = chemin(graphe, toutes, a, b, longueur([gares[a], gares[b]]))
        if pts:
            voies[cle] = pts
            composes += 1
        else:
            print(f"Pas de chemin pour {cle}")

    contenu = {
        "source": "Train Nomade, Tracés ferroviaires entre deux arrêts en France, data.gouv.fr",
        "licence": "ODbL 1.0, d'après les contributeurs OpenStreetMap",
        "calcul": max(calcul) if calcul else "",
        "voies": dict(sorted(voies.items())),
    }
    SORTIE.parent.mkdir(exist_ok=True)
    tmp = SORTIE.with_suffix(".tmp")
    tmp.write_text(json.dumps(contenu, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, SORTIE)
    print(f"{len(voies)} tronçons dont {composes} composés, calculés le {contenu['calcul']} : {SORTIE}")


if __name__ == "__main__":
    main()
