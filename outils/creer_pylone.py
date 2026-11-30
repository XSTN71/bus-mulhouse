"""Redessine la tour hertzienne du Belvédère dans web/tours.json.

Usage : python outils/creer_pylone.py

La carte 3D n'empile que des volumes verticaux : les barres inclinées sont faites de marches.
Cotes : hauteur totale publiée (194 m), pied du tripode mesuré sur l'orthophoto de l'IGN,
plateformes et largeurs relevées sur photos (à quelques mètres près).
"""
import json
import math
import os
from pathlib import Path

FICHIER = Path(__file__).resolve().parent.parent / "web" / "tours.json"
NOM = "Tour hertzienne du Belvédère"
LAT, LON = 47.729447, 7.348929                      # centre du tripode
PIEDS = [math.radians(a) for a in (31, 150, 270)]   # direction des trois pieds, depuis l'est
ACIER, SOMBRE, BLANC = "#C3CBD3", "#59626E", "#F4F6F8"

# (hauteur, côté du triangle) en mètres
PROFIL = [(0, 32), (14, 27), (39, 20.5), (78, 12), (97, 9), (121, 5.5)]
# niveaux des entretoises horizontales du tripode
NIVEAUX = [0, 12, 25, 39, 47, 55, 62.5, 70, 78, 87.5, 97, 105, 113, 121]
# (hauteur, côté) des plateformes
PLATEFORMES = [(39, 24), (55, 17), (70, 16), (78, 12.5), (121, 7), (158, 5), (174, 4.8)]

formes = []


def cote(h):
    for (h0, c0), (h1, c1) in zip(PROFIL, PROFIL[1:]):
        if h <= h1:
            return c0 + (c1 - c0) * (h - h0) / (h1 - h0)
    return PROFIL[-1][1]


def lonlat(x, y):
    return [round(LON + x / (111320 * math.cos(math.radians(LAT))), 7), round(LAT + y / 111130, 7)]


def sommets(c, angles=PIEDS):
    """Triangle équilatéral de côté c, en mètres autour du centre."""
    r = c / math.sqrt(3)
    return [(r * math.cos(a), r * math.sin(a)) for a in angles]


def carre(x, y, d):
    d /= 2
    return [(x - d, y - d), (x + d, y - d), (x + d, y + d), (x - d, y + d)]


def volume(anneaux, base, haut, couleur, **plus):
    coords = [[lonlat(*p) for p in a + a[:1]] for a in anneaux]
    formes.append({"type": "Feature",
                   "properties": {"nom": NOM, "base": round(base, 2), "hauteur": round(haut, 2), "couleur": couleur,
                                  **plus},
                   "geometry": {"type": "Polygon", "coordinates": coords}})


def treillis(profil, niveaux, membrure, diagonale, entretoise):
    """Trois membrures, un cadre à chaque niveau et des croix sur chaque face."""
    h = niveaux[0]
    while h < niveaux[-1] - 0.01:
        fin = min(h + 2.0, niveaux[-1])
        for x, y in sommets(profil((h + fin) / 2)):
            volume([carre(x, y, membrure(h))], h, fin, ACIER)
        h = fin
    for n in niveaux[1:]:
        c = profil(n)
        volume([sommets(c), sommets(max(c - entretoise * 3.5, 0.2))[::-1]], n - entretoise, n, ACIER)
    for bas, haut in zip(niveaux, niveaux[1:]):
        nb = max(int((haut - bas) / 0.8), 5)
        for i in range(3):
            j = (i + 1) % 3
            for a, b in ((i, j), (j, i)):
                pa, pb = sommets(profil(bas))[a], sommets(profil(haut))[b]
                dx, dy = pb[0] - pa[0], pb[1] - pa[1]
                long = math.hypot(dx, dy)
                nx, ny = -dy / long * diagonale / 2, dx / long * diagonale / 2
                for k in range(nb):
                    # Chaque marche couvre sa part de la diagonale : le trait paraît continu.
                    x0, y0 = pa[0] + dx * k / nb, pa[1] + dy * k / nb
                    x1, y1 = pa[0] + dx * (k + 1) / nb, pa[1] + dy * (k + 1) / nb
                    volume([[(x0 + nx, y0 + ny), (x1 + nx, y1 + ny), (x1 - nx, y1 - ny), (x0 - nx, y0 - ny)]],
                           bas + (haut - bas) * k / nb, bas + (haut - bas) * (k + 1) / nb, ACIER)


def dessiner():
    volume([carre(0, 0, 8)], 0, 194, "#5F6B7A", loin=True)   # vue de loin : le treillis y disparaîtrait
    treillis(cote, NIVEAUX, lambda h: 1.7 - 0.7 * h / 121, 0.7, 0.55)                       # tripode
    treillis(lambda h: 4.0, [121 + 4.625 * k for k in range(9)], lambda h: 0.7, 0.4, 0.35)   # mât, 121 à 158 m
    volume([carre(0, 0, 1.8)], 0, 121, SOMBRE)                                               # chemin de câbles
    for h, c in PLATEFORMES:
        volume([sommets(c)], h, h + 1.0, ACIER)
        volume([sommets(c), sommets(c - 1.2)[::-1]], h + 1.0, h + 2.2, ACIER)                # garde-corps
    for x, y in sommets(17, [math.radians(a) for a in (210, 232, 255)]):                     # paraboles
        volume([carre(x, y, 2.6)], 41.2, 44, BLANC)
    volume([carre(0, 0, 2.1)], 158, 174, ACIER)                                              # mât supérieur
    volume([carre(0, 0, 3.0)], 175, 177.5, BLANC)
    volume([carre(0, 0, 1.4)], 177.5, 194, BLANC)                                            # antenne


def main():
    dessiner()
    tours = json.loads(FICHIER.read_text(encoding="utf-8"))
    autres = [t for t in tours["features"] if t["properties"]["nom"] != NOM]
    lignes = ",\n".join(json.dumps(t, ensure_ascii=False, separators=(",", ":")) for t in autres + formes)
    tmp = FICHIER.with_suffix(".tmp")
    tmp.write_text('{"type":"FeatureCollection","features":[\n' + lignes + "\n]}\n", encoding="utf-8")
    os.replace(tmp, FICHIER)
    print(f"{len(formes)} volumes pour la tour hertzienne ; {len(autres)} autres conservés.")


if __name__ == "__main__":
    main()
