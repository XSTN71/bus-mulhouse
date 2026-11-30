"""Fabrique web/data/donnees.json à partir du GTFS Soléa.

Usage : python construire.py [--force]
Le dossier web/ est ensuite autonome : il suffit de le publier tel quel.
"""

import argparse
import json
import os
import time
import urllib.request
import zipfile
from pathlib import Path

import gtfs

RACINE = Path(__file__).resolve().parent
ZIP = RACINE / "data" / "solea.gtfs.zip"
SORTIE = RACINE / "web" / "data" / "donnees.json"
URL_GTFS = "https://eu.ftp.opendatasoft.com/mulhouse/TRANSPORT_GTFS/SOLEA.GTFS_current.zip"


def telecharger(url, delai):
    requete = urllib.request.Request(url, headers={"User-Agent": "carte-solea-locale"})
    with urllib.request.urlopen(requete, timeout=delai) as reponse:
        return reponse.read()


def ecrire(chemin, contenu):
    chemin.parent.mkdir(parents=True, exist_ok=True)
    tmp = chemin.with_suffix(chemin.suffix + ".tmp")
    tmp.write_bytes(contenu)
    os.replace(tmp, chemin)


def mettre_a_jour_gtfs(force=False):
    """Retélécharge les horaires s'ils ont plus de 24 h. Garde l'ancien en cas d'échec."""
    if not force and ZIP.exists() and time.time() - ZIP.stat().st_mtime < 86400:
        return
    try:
        print("Téléchargement des horaires (environ 4 Mo)...")
        contenu = telecharger(URL_GTFS, 60)
        essai = ZIP.with_suffix(".essai")
        ecrire(essai, contenu)
        with zipfile.ZipFile(essai) as z:
            z.getinfo("stop_times.txt")
        os.replace(essai, ZIP)
    except Exception as err:
        if not ZIP.exists():
            raise SystemExit(f"Impossible de récupérer les horaires : {err}")
        print(f"Mise à jour impossible ({err}). J'utilise les horaires déjà présents.")


def construire(force=False):
    """Régénère donnees.json si les horaires ou le convertisseur ont changé."""
    if not ZIP.exists():
        mettre_a_jour_gtfs()
    sources = max(ZIP.stat().st_mtime, (RACINE / "gtfs.py").stat().st_mtime)
    if force or not SORTIE.exists() or SORTIE.stat().st_mtime < sources:
        print("Préparation des données...")
        donnees = gtfs.preparer(ZIP)
        # La Licence Ouverte demande d'afficher la date des données.
        donnees["recupere"] = time.strftime("%Y%m%d", time.localtime(ZIP.stat().st_mtime))
        with zipfile.ZipFile(ZIP) as z:
            donnees["publie"] = "%04d%02d%02d" % max(f.date_time for f in z.infolist())[:3]
        print("Contrôle :", donnees["controle"])
        ecrire(SORTIE, json.dumps(donnees, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def main():
    args = argparse.ArgumentParser(description="Fabrique les données de la carte")
    args.add_argument("--force", action="store_true", help="retélécharger et reconstruire")
    opt = args.parse_args()
    mettre_a_jour_gtfs(opt.force)
    construire(opt.force)
    print(f"Données prêtes : {SORTIE}")


if __name__ == "__main__":
    main()
