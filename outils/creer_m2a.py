"""Contours des 39 communes de Mulhouse Alsace Agglomération, pour savoir si un arrêt Fluo est dans l'agglomération.

Source : API Géo (geo.api.gouv.fr), découpage administratif de l'IGN (Licence Ouverte 2.0), EPCI 200066009.
Écrit sources/m2a_communes.json : le contour extérieur de chaque commune, simplifié à 10 m. La construction
de nuit n'en dépend pas : à relancer seulement si le périmètre de l'agglomération change.

    python outils/creer_m2a.py
"""

import json
import sys
import urllib.request
from datetime import date
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE))
import fluo  # noqa: E402

URL = "https://geo.api.gouv.fr/epcis/200066009/communes?format=geojson&geometry=contour&fields=nom,code"
SORTIE = RACINE / "sources" / "m2a_communes.json"


def main():
    requete = urllib.request.Request(URL, headers={"User-Agent": "mulhouse-roule"})
    with urllib.request.urlopen(requete, timeout=60) as r:
        collection = json.load(r)
    communes = {}
    for f in collection["features"]:
        contour = f["geometry"]["coordinates"][0]          # anneau extérieur, [lon, lat]
        points = fluo._simplifier([(lat, lon) for lon, lat in contour], 10.0)
        communes[f["properties"]["nom"]] = [[round(lat, 5), round(lon, 5)] for lat, lon in points]
    sortie = {"source": "API Géo, IGN, Licence Ouverte 2.0", "epci": "200066009",
              "date": date.today().isoformat(), "communes": dict(sorted(communes.items()))}
    SORTIE.write_text(json.dumps(sortie, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(communes)} communes, {sum(len(c) for c in communes.values())} points, {SORTIE.stat().st_size} octets")


if __name__ == "__main__":
    main()
