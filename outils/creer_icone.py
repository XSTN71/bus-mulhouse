"""Génère les icônes de l'application web (carré arrondi bicolore).

La variable d'environnement CHARTE_DIR donne le dossier qui contient icones.py.
"""

import os
import sys
from pathlib import Path

if "CHARTE_DIR" not in os.environ:
    raise SystemExit("Définissez CHARTE_DIR : le dossier qui contient icones.py.")
sys.path.insert(0, os.environ["CHARTE_DIR"])

from PIL import Image

import icones

DOSSIER = Path(__file__).resolve().parent.parent / "web" / "icones"


def main():
    DOSSIER.mkdir(parents=True, exist_ok=True)
    grande = icones.dessiner("BUS")
    for taille in (192, 512):
        grande.resize((taille, taille), Image.LANCZOS).save(DOSSIER / f"icone-{taille}.png")
    # « maskable » : Android rogne les bords. Fond plein (agrandi puis recadré), sigle réduit.
    fond = icones.dessiner("BUS", largeur_texte=520).resize((1280, 1280), Image.LANCZOS)
    pleine = fond.crop((128, 128, 1152, 1152))
    pleine.resize((512, 512), Image.LANCZOS).save(DOSSIER / "icone-maskable-512.png")


if __name__ == "__main__":
    main()
