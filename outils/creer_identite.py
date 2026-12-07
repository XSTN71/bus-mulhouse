"""Dessine la roue de Mulhouse Roule : logo SVG et icônes PNG de l'application.

La roue reprend l'idée des armes de Mulhouse (une roue de moulin à huit palettes),
sans copier le blason : c'est un dessin propre au projet, qui n'est pas l'emblème de la ville.
Une seule géométrie sert au SVG et aux PNG.
"""

import math
from pathlib import Path

from PIL import Image, ImageDraw

RACINE = Path(__file__).resolve().parent.parent
ICONES = RACINE / "web" / "icones"
SITE = RACINE / "site"

ROUGE = "#B3202A"   # couleur de la roue ; contraste 6,4:1 sur blanc
BLANC = "#FFFFFF"

# Géométrie dans un carré de 100 unités, centre (50, 50).
JANTE_R, JANTE_E = 24.0, 6.0          # rayon moyen et épaisseur de la jante
MOYEU_R = 8.5
RAYON_E = 4.5                         # épaisseur d'un rayon
PALETTE_IN, PALETTE_OUT, PALETTE_L = 24.0, 43.0, 18.0
INCLINAISON = -35.0                   # aubes penchées : la roue paraît tourner
DECALAGE = 22.5                       # rayons entre les aubes


def _rect_radial(angle, r1, r2, largeur, inclinaison=0.0):
    """Rectangle qui part du cercle de rayon r1 à l'angle donné (degrés), long de r2 - r1.
    inclinaison : le rectangle pivote autour de son point d'attache, comme l'aube d'un moulin."""
    a = math.radians(angle)
    ox, oy = 50 + math.cos(a) * r1, 50 + math.sin(a) * r1
    d = a + math.radians(inclinaison)
    ux, uy = math.cos(d), math.sin(d)
    vx, vy = -uy * largeur / 2, ux * largeur / 2
    long = r2 - r1
    return [(ox - vx, oy - vy), (ox + ux * long - vx, oy + uy * long - vy),
            (ox + ux * long + vx, oy + uy * long + vy), (ox + vx, oy + vy)]


def formes():
    """Rayons et palettes en polygones ; la jante et le moyeu sont des cercles."""
    rayons = [_rect_radial(DECALAGE + k * 45, MOYEU_R - 1, JANTE_R, RAYON_E) for k in range(8)]
    palettes = [_rect_radial(k * 45, PALETTE_IN, PALETTE_OUT, PALETTE_L, INCLINAISON) for k in range(8)]
    return rayons, palettes


def svg(fond=None):
    rayons, palettes = formes()
    poly = lambda pts: '<polygon points="' + " ".join(f"{x:.2f},{y:.2f}" for x, y in pts) + '"/>'
    corps = [f'<rect width="100" height="100" rx="22" fill="{fond}"/>'] if fond else []
    corps.append(f'<g fill="{ROUGE}">')
    corps += [poly(p) for p in palettes + rayons]
    corps.append(f'<circle cx="50" cy="50" r="{MOYEU_R}"/></g>')
    corps.append(f'<circle cx="50" cy="50" r="{JANTE_R}" fill="none" stroke="{ROUGE}" stroke-width="{JANTE_E}"/>')
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="Roue de Mulhouse Roule">'
            + "".join(corps) + "</svg>\n")


def png(taille, echelle=1.0, arrondi=True):
    """Roue rouge sur fond blanc. echelle < 1 : marge de sécurité des icônes « maskable »."""
    sur = 4                                       # suréchantillonnage, puis réduction lissée
    n = taille * sur
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if arrondi:
        d.rounded_rectangle((0, 0, n - 1, n - 1), radius=int(n * 0.22), fill=BLANC)
    else:
        d.rectangle((0, 0, n, n), fill=BLANC)
    k = n / 100 * echelle
    p = lambda x, y: ((x - 50) * k + n / 2, (y - 50) * k + n / 2)
    rayons, palettes = formes()
    for forme in palettes + rayons:
        d.polygon([p(x, y) for x, y in forme], fill=ROUGE)
    cx, cy = p(50, 50)
    for r, remplir in ((JANTE_R + JANTE_E / 2, True), (JANTE_R - JANTE_E / 2, False)):
        d.ellipse((cx - r * k, cy - r * k, cx + r * k, cy + r * k), fill=ROUGE if remplir else BLANC)
    for forme in rayons:                          # les rayons recouvrent l'intérieur de la jante
        d.polygon([p(x, y) for x, y in forme], fill=ROUGE)
    d.ellipse((cx - MOYEU_R * k, cy - MOYEU_R * k, cx + MOYEU_R * k, cy + MOYEU_R * k), fill=ROUGE)
    return img.resize((taille, taille), Image.LANCZOS)


def ecrire(chemin, texte):
    """Écriture atomique."""
    tmp = chemin.with_suffix(chemin.suffix + ".tmp")
    tmp.write_text(texte, encoding="utf-8")
    tmp.replace(chemin)


def main():
    ICONES.mkdir(parents=True, exist_ok=True)
    SITE.mkdir(parents=True, exist_ok=True)
    ecrire(SITE / "roue.svg", svg())
    ecrire(ICONES / "roue.svg", svg(fond=BLANC))
    for taille in (192, 512):
        png(taille).save(ICONES / f"icone-{taille}.png")
    png(512, echelle=0.78, arrondi=False).save(ICONES / "icone-maskable-512.png")
    print("roue écrite :", SITE / "roue.svg", "et", ICONES)


if __name__ == "__main__":
    main()
