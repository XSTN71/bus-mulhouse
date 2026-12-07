"""Assemble le site publié dans _site/ : la vitrine à la racine, la carte sous carte/.

    site/      -> _site/
    web/       -> _site/carte/
    docs/*.png -> _site/captures/

À lancer après construire.py (qui écrit web/data/). Sert au workflow de publication
et à l'essai en local : python -m http.server -d _site
"""

import shutil
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
SORTIE = RACINE / "_site"


def main():
    if SORTIE.exists():
        shutil.rmtree(SORTIE)
    shutil.copytree(RACINE / "site", SORTIE)
    shutil.copytree(RACINE / "web", SORTIE / "carte", ignore=shutil.ignore_patterns("*.tmp", "__pycache__"))
    captures = SORTIE / "captures"
    captures.mkdir()
    for image in (RACINE / "docs").glob("*.png"):
        shutil.copy2(image, captures / image.name)
    if not (SORTIE / "carte" / "data" / "donnees.json").exists():
        raise SystemExit("carte/data/donnees.json absent : lancer construire.py d'abord.")
    print("site assemblé dans", SORTIE)


if __name__ == "__main__":
    main()
