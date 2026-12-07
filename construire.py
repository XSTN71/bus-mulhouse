"""Fabrique web/data/donnees.json (GTFS Soléa) et web/data/trains.json (GTFS SNCF).

Usage : python construire.py [--force]
Le dossier web/ est ensuite autonome : il suffit de le publier tel quel.
Les trains sont un supplément : sans eux, la carte marche quand même.
"""

import argparse
import json
import os
import time
import urllib.request
import zipfile
from pathlib import Path

import gtfs
import trains

RACINE = Path(__file__).resolve().parent
ZIP = RACINE / "data" / "solea.gtfs.zip"
SORTIE = RACINE / "web" / "data" / "donnees.json"
URL_GTFS = "https://eu.ftp.opendatasoft.com/mulhouse/TRANSPORT_GTFS/SOLEA.GTFS_current.zip"
ZIP_SNCF = RACINE / "data" / "sncf.gtfs.zip"
SORTIE_TRAINS = RACINE / "web" / "data" / "trains.json"
URL_SNCF = "https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip"
VOIES = RACINE / "sources" / "voies_ferrees.json"


def telecharger(url, delai):
    requete = urllib.request.Request(url, headers={"User-Agent": "carte-solea-locale"})
    with urllib.request.urlopen(requete, timeout=delai) as reponse:
        return reponse.read()


def ecrire(chemin, contenu):
    chemin.parent.mkdir(parents=True, exist_ok=True)
    tmp = chemin.with_suffix(chemin.suffix + ".tmp")
    tmp.write_bytes(contenu)
    os.replace(tmp, chemin)


def mettre_a_jour(zip_, url, quoi, force=False):
    """Retélécharge un GTFS s'il a plus de 24 h. Garde l'ancien en cas d'échec. Rend False s'il n'y en a aucun."""
    if not force and zip_.exists() and time.time() - zip_.stat().st_mtime < 86400:
        return True
    try:
        print(f"Téléchargement des {quoi}...")
        contenu = telecharger(url, 120)
        essai = zip_.with_suffix(".essai")
        ecrire(essai, contenu)
        with zipfile.ZipFile(essai) as z:
            z.getinfo("stop_times.txt")
        os.replace(essai, zip_)
    except Exception as err:
        if not zip_.exists():
            print(f"Impossible de récupérer les {quoi} : {err}")
            return False
        print(f"Mise à jour impossible ({err}). J'utilise les {quoi} déjà présents.")
    return True


def mettre_a_jour_gtfs(force=False):
    if not mettre_a_jour(ZIP, URL_GTFS, "horaires Soléa (environ 4 Mo)", force):
        raise SystemExit("Pas d'horaires Soléa : rien à construire.")


def mettre_a_jour_sncf(force=False):
    return mettre_a_jour(ZIP_SNCF, URL_SNCF, "horaires SNCF (environ 6 Mo)", force)


def date_zip(zip_):
    with zipfile.ZipFile(zip_) as z:
        return "%04d%02d%02d" % max(f.date_time for f in z.infolist())[:3]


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
        donnees["publie"] = date_zip(ZIP)
        print("Contrôle :", donnees["controle"])
        ecrire(SORTIE, json.dumps(donnees, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def construire_trains(force=False):
    """Régénère trains.json. En cas d'échec, la carte reste publiable sans trains."""
    if not ZIP_SNCF.exists():
        print("Pas d'horaires SNCF : la carte sera publiée sans trains.")
        return
    sources = max(ZIP_SNCF.stat().st_mtime, VOIES.stat().st_mtime, (RACINE / "trains.py").stat().st_mtime)
    if not force and SORTIE_TRAINS.exists() and SORTIE_TRAINS.stat().st_mtime >= sources:
        return
    try:
        print("Préparation des trains...")
        donnees = trains.preparer(ZIP_SNCF, json.loads(VOIES.read_text(encoding="utf-8"))["voies"])
    except Exception as err:
        print(f"Trains impossibles à préparer ({err}) : la carte sera publiée sans eux.")
        return
    # L'ODbL demande de citer les sources ; la date montre que les horaires suivent.
    donnees["recupere"] = time.strftime("%Y%m%d", time.localtime(ZIP_SNCF.stat().st_mtime))
    donnees["publie"] = date_zip(ZIP_SNCF)
    donnees["licence"] = "ODbL 1.0 : horaires SNCF Voyageurs, tracés Train Nomade d'après OpenStreetMap"
    print("Contrôle des trains :", donnees["controle"])
    ecrire(SORTIE_TRAINS, json.dumps(donnees, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def main():
    args = argparse.ArgumentParser(description="Fabrique les données de la carte")
    args.add_argument("--force", action="store_true", help="retélécharger et reconstruire")
    opt = args.parse_args()
    mettre_a_jour_gtfs(opt.force)
    construire(opt.force)
    mettre_a_jour_sncf(opt.force)
    construire_trains(opt.force)
    print(f"Données prêtes : {SORTIE}")


if __name__ == "__main__":
    main()
