# Bus Mulhouse

Les bus et trams de l'agglomération mulhousienne sur une carte, avec leur position estimée en direct.

**➜ [Ouvrir la carte](https://ixxs71.github.io/bus-mulhouse/)**

Application **non officielle**, sans lien avec Soléa ni avec Mulhouse Alsace Agglomération.

<p>
  <img src="docs/carte.png" width="300" alt="Carte des lignes, des arrêts et des véhicules au centre de Mulhouse">
  <img src="docs/arret.png" width="300" alt="Prochains départs à l'arrêt Gare Centrale, avec le bouton « Y aller »">
</p>

## Ce que fait la carte

- Lignes, arrêts et véhicules, avec le choix des lignes affichées.
- Prochains départs d'un arrêt, avec les retards quand ils sont annoncés.
- « Autour de moi » : les 5 stations les plus proches et leurs 3 prochains départs.
- Services autour du réseau : VéloCité (vélos disponibles), parkings et P+Tram, autopartage, recharge électrique, arceaux à vélo.
- « Y aller » : ouvre le point dans l'application GPS (Android) ou dans Google Maps (ailleurs).
- Installable sur téléphone ; elle démarre sans réseau sur les horaires déjà chargés.

## Lire la carte

| Repère | Signification |
|---|---|
| Contour plein | Position calculée avec les retards annoncés |
| Contour pointillé | Horaire théorique seul |
| Carré | Tram |
| Arrondi | Bus |

**Ce ne sont pas des positions GPS.** La carte place chaque véhicule le long de son tracé d'après l'horaire, corrigé du retard annoncé. Le flux temps réel ne couvre pas toutes les lignes : les autres restent sur l'horaire théorique.

## Installer sur Android

1. Ouvrir [la carte](https://ixxs71.github.io/bus-mulhouse/) dans Chrome.
2. Menu **⋮**, puis **Installer l'application** ou **Ajouter à l'écran d'accueil**.

## Limites

- L'appareil doit être réglé sur le fuseau horaire de Mulhouse (Europe/Paris).
- Hors ligne : pas de temps réel ni de VéloCité, et le fond de carte peut manquer.
- Les horaires sont reconstruits chaque nuit. La date de récupération et la période de validité figurent en bas du menu.

## Vie privée

La position sert uniquement à « Autour de moi » et le code ne l'envoie nulle part. Le fond de carte chargé autour de vous indique toutefois à OpenStreetMap la zone consultée. Aucun compte, aucune mesure d'audience dans le code.

La page interroge directement des services tiers, qui voient donc l'adresse IP du visiteur : GitHub Pages, cdnjs, OpenStreetMap, transport.data.gouv.fr, data.mulhouse-alsace.fr et nextbike. « Y aller » transmet les coordonnées du point choisi à l'application GPS ou à Google Maps.

## Fonctionnement

Le site est entièrement statique, sans serveur applicatif.

1. [`construire.py`](construire.py) télécharge le GTFS et fabrique `web/data/donnees.json` : tracés, arrêts, courses et calendrier.
2. Le navigateur calcule les positions et lit en direct le flux GTFS-RT (toutes les 30 s) et VéloCité (toutes les 60 s).
3. [Un workflow GitHub Actions](.github/workflows/pages.yml) reconstruit les données chaque nuit et publie le dossier `web/`.

| Fichier | Rôle |
|---|---|
| `gtfs.py` | Conversion du GTFS, projection des arrêts sur les tracés |
| `web/app.js` | Carte, horaires, positions, interface |
| `web/flux.js` | Lecture du GTFS-RT, de VéloCité et de l'open data |
| `web/sw.js` | Cache pour le démarrage hors ligne |

## Lancer en local

Python 3 sans dépendance externe (testé avec Python 3.14).

```
python serveur.py
```

La carte s'ouvre sur `http://localhost:8765/`. Sous Windows, `lancer.cmd` fait la même chose.

`outils/creer_icone.py` a servi à dessiner les icônes. Il dépend de Pillow et d'un module absent de ce dépôt ; il est inutile pour faire tourner la carte.

## Données

| Source | Contenu | Licence |
|---|---|---|
| [m2A / Soléa, GTFS](https://www.data.gouv.fr/datasets/offre-de-transport-solea-et-tram-train-en-format-gtfs-1) | Horaires, lignes, arrêts | Licence Ouverte 2.0 |
| Soléa, GTFS-RT via transport.data.gouv.fr | Retards | voir la source |
| [Ville de Mulhouse et m2A](https://data.mulhouse-alsace.fr/) | Parkings, autopartage, recharge, arceaux | Licence Ouverte 2.0 |
| nextbike, GBFS | VéloCité | CC0 1.0 |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Fond de carte | © contributeurs OpenStreetMap, ODbL |

Affichage de la carte : [Leaflet](https://leafletjs.com/) 1.9.4.
