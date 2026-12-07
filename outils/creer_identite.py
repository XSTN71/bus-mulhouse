"""Dessine la roue de Mulhouse Roule : logo SVG et icônes PNG de l'application.

La roue suit la description des armes de Mulhouse : une roue de moulin à quatre rayons
en croix, un moyeu carré percé, et huit aubes autour de la jante. Le dessin est refait ici,
d'après la gravure de F.-É. Simon (1849, domaine public) ; il ne copie aucun fichier existant.
Seule la roue est reprise, sans l'écu : ce n'est pas l'emblème officiel de la ville.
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
JANTE_EXT, JANTE_INT = 35.0, 26.5     # rayons extérieur et intérieur de la jante
RAYON_L = 9.0                         # largeur d'un rayon de la croix
MOYEU = 10.5                          # demi-côté du moyeu carré
TROU = 3.5                            # demi-côté de l'ouverture du moyeu
AUBE_IN, AUBE_OUT = 33.0, 44.5        # les aubes partent de la jante
AUBE_L_IN, AUBE_L_OUT = 10.0, 16.0     # largeur au pied et en bout : l'aube s'évase


def _aube(angle):
    """Trapèze d'une aube ; angle en degrés, 0 = en haut, sens horaire."""
    a = math.radians(angle)
    ux, uy = math.sin(a), -math.cos(a)       # vers l'extérieur
    vx, vy = -uy, ux                         # perpendiculaire
    pied = (50 + ux * AUBE_IN, 50 + uy * AUBE_IN)
    bout = (50 + ux * AUBE_OUT, 50 + uy * AUBE_OUT)
    return [(pied[0] - vx * AUBE_L_IN / 2, pied[1] - vy * AUBE_L_IN / 2),
            (bout[0] - vx * AUBE_L_OUT / 2, bout[1] - vy * AUBE_L_OUT / 2),
            (bout[0] + vx * AUBE_L_OUT / 2, bout[1] + vy * AUBE_L_OUT / 2),
            (pied[0] + vx * AUBE_L_IN / 2, pied[1] + vy * AUBE_L_IN / 2)]


def _carre(c):
    return [(50 - c, 50 - c), (50 + c, 50 - c), (50 + c, 50 + c), (50 - c, 50 + c)]


def formes():
    """Aubes, croix et moyeu en polygones pleins ; la jante est un anneau, le trou un carré."""
    aubes = [_aube(k * 45) for k in range(8)]
    r, h = JANTE_INT + 1, RAYON_L / 2         # les rayons mordent sur la jante
    croix = [[(50 - h, 50 - r), (50 + h, 50 - r), (50 + h, 50 + r), (50 - h, 50 + r)],
             [(50 - r, 50 - h), (50 + r, 50 - h), (50 + r, 50 + h), (50 - r, 50 + h)]]
    return aubes + croix + [_carre(MOYEU)]


def svg(fond=None):
    poly = lambda pts: '<polygon points="' + " ".join(f"{x:.2f},{y:.2f}" for x, y in pts) + '"/>'
    ouverture = " ".join(f"{x:.2f},{y:.2f}" for x, y in _carre(TROU))
    corps = [f'<rect width="100" height="100" rx="22" fill="{fond}"/>'] if fond else []
    # Le trou du moyeu est découpé (masque) : il laisse voir le fond, clair ou sombre.
    corps.append('<mask id="trou"><rect width="100" height="100" fill="#fff"/>'
                 f'<polygon points="{ouverture}" fill="#000"/></mask>')
    corps.append(f'<g fill="{ROUGE}" mask="url(#trou)">')
    corps += [poly(p) for p in formes()]
    epaisseur = JANTE_EXT - JANTE_INT
    corps.append(f'<circle cx="50" cy="50" r="{(JANTE_EXT + JANTE_INT) / 2}" fill="none" '
                 f'stroke="{ROUGE}" stroke-width="{epaisseur}"/></g>')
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
    cx, cy = p(50, 50)
    for r, couleur in ((JANTE_EXT, ROUGE), (JANTE_INT, BLANC)):
        d.ellipse((cx - r * k, cy - r * k, cx + r * k, cy + r * k), fill=couleur)
    for forme in formes():
        d.polygon([p(x, y) for x, y in forme], fill=ROUGE)
    d.polygon([p(x, y) for x, y in _carre(TROU)], fill=BLANC)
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
