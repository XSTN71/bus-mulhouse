# Mulhouse Roule

Les bus, trams, trains et cars Fluo de l'agglomération mulhousienne sur une carte, avec leur position estimée en direct. Et sur la même carte, de quoi finir le trajet : **vélos en libre-service, parkings, autopartage, recharge électrique, fontaines d'eau potable, arceaux à vélo et arbres des rues**.

**➜ [Ouvrir la carte](https://mulhouseroule.fr/carte/)** · [Présentation](https://mulhouseroule.fr/)

Application **non officielle**, sans lien avec Soléa, Mulhouse Alsace Agglomération ni la Ville de Mulhouse.

## Les services autour du réseau

Chaque service s'affiche d'une case à cocher dans le menu, et le choix est mémorisé sur l'appareil.

| Service | Ce que montre sa fiche | Couverture |
|---|---|---|
| **VéloCité** (en direct) | Vélos disponibles, places libres, station fermée | Stations VéloCité |
| **Parkings et P+Tram** | Capacité, gratuité, accès, site du parking | Ville de Mulhouse |
| **Autopartage** | Emplacement, places réservées | Ville de Mulhouse |
| **Recharge électrique** | Adresse, points de charge, puissance | Bornes Izivia de m2A |
| **Fontaines d'eau potable** | Type (fontaine, bouche à boire, robinet, kiosque, fontaine estivale) et lieu | Ville de Mulhouse |
| **Arceaux à vélo** (à partir du zoom 15) | Nombre et type | Ville de Mulhouse |
| **Arbres** (à partir du zoom 16) | Pas de fiche : un cercle à la largeur de la couronne, un volume en 3D | Arbres d'alignement de la Ville de Mulhouse |

Chaque fiche a son bouton **Y aller**. Sur la carte, le repère VéloCité affiche le nombre de vélos : vert, orange à 2 ou moins, rouge à zéro.

Seul VéloCité est en temps réel. Si le service ne répond plus depuis 3 minutes, les stations restent affichées avec « ? » à la place du nombre. Pour les parkings, il s'agit de la capacité, **pas des places libres**. Pour les fontaines, le fichier de la Ville ne dit pas si un point est en service, ni à quelle saison.

<p>
  <img src="docs/services.png" width="300" alt="Menu avec les cinq services cochés, et leurs repères sur la carte">
</p>

## Les bus et les trams

Toucher un véhicule, puis « Suivre » : la carte le garde au centre et le menu liste ses arrêts suivants, avec l'heure et le temps qu'il reste pour y arriver. Déplacer la carte ou ouvrir une autre fiche lâche le véhicule ; « Recentrer » le reprend. Les heures sont celles de l'horaire, corrigées du retard annoncé quand il est connu : ce n'est pas une position GPS. Pour un train, la liste s'arrête à la gare qui suit l'agglomération.

Le champ de recherche en tête du menu trouve un arrêt par son nom, sans tenir compte des accents ni des majuscules, et un véhicule en circulation par sa ligne (« 2 », « tram 1 », « C5 »), son numéro de train ou sa direction. Choisir un résultat zoome dessus et ouvre sa fiche. Seuls les véhicules des lignes affichées sont proposés.

<p>
  <img src="docs/carte.png" width="300" alt="Carte des lignes, des arrêts et des véhicules au centre de Mulhouse">
  <img src="docs/arret.png" width="300" alt="Prochains départs à l'arrêt Gare Centrale, avec le bouton « Y aller »">
</p>

## Les trains

Les trains SNCF qui passent dans l'agglomération roulent sur la carte : TER, TGV INOUI, OUIGO, Lyria et ICE. Un train qui s'arrête à Mulhouse est suivi sur tout son trajet, jusqu'à Paris, Marseille, Zurich ou Francfort ; les autres, de la gare qui précède la zone à celle qui la suit. Chacun porte le retard annoncé par la SNCF.

Les gares de bout de ligne sont marquées et nommées à tout zoom. Les gares de la zone affichent leurs prochains départs et arrivées, avec la vraie origine et le vrai terminus du train ; les gares lointaines ne listent que les trains de la région de Mulhouse.

Hors de la zone, les tracés sont simplifiés à 30 m. Faute de tracé connu entre Müllheim et Fribourg, le trajet Mulhouse - Fribourg est dessiné en pointillé.

Les tram-trains restent ceux de Soléa. Les cars TER ne sont pas montrés. Le GTFS de la SNCF ne donne pas les numéros de voie.

<p>
  <img src="docs/gare.png" width="300" alt="Départs et arrivées des trains en gare de Mulhouse, avec le numéro et le retard">
</p>

## Les cars Fluo

Les cars Fluo du Haut-Rhin qui s'arrêtent à Mulhouse ou dans une commune de m2A roulent sur la carte, avec les mêmes fiches que les bus. Un trajet est gardé dès qu'un de ses arrêts est dans l'agglomération : 532 trajets, dont 275 sur les lignes régulières (841, 843, 854 à 865, 897) et 257 sur 60 circuits à quatre chiffres (8xxx), surtout scolaires. Un trajet qui reste hors de l'agglomération, comme un car Thann - Cernay, n'y figure pas. Chaque car est placé d'après l'horaire de la Région Grand Est, corrigé du retard qu'elle annonce.

Le menu les range en deux groupes : « Cars Fluo », affiché par défaut, et « Cars Fluo scolaires », masqué par défaut comme les scolaires de Soléa. L'appartenance à l'agglomération se décide sur la position des arrêts, d'après les contours des 39 communes de m2A (`sources/m2a_communes.json`, API Géo de l'IGN).

Un arrêt Fluo à 60 m ou moins d'un arrêt Soléa en prend le nom : la page ne dessine qu'un repère et réunit les départs des bus et des cars. « Gare Centrale » ou « Place de Thiers » listent les deux.

Le flux des retards pèse environ 680 Ko, pour tout le département : la page le lit toutes les 2 minutes, et seulement si des cars sont affichés.

## La ville en 3D

**➜ [Ouvrir la vue 3D](https://mulhouseroule.fr/carte/3d.html)**, ou « Voir la carte en 3D » dans le menu.

Les immeubles apparaissent à leur hauteur, semi-transparents : les lignes restent visibles à travers. Un curseur règle l'opacité, « Vue à plat » revient en vue de dessus. On y retrouve les véhicules, les arrêts, les services, « Autour de moi » et les mêmes préférences que sur la carte 2D. Passer de la carte à la 3D, ou l'inverse, garde le lieu, le zoom et le véhicule suivi ; la 3D retrouve aussi son inclinaison et son orientation.

<p>
  <img src="docs/vue3d.png" width="300" alt="Centre de Mulhouse en 3D, immeubles semi-transparents, lignes et véhicules">
</p>

Le bouton « Relief » soulève le terrain et le teinte selon l'altitude. Les hauteurs y sont doublées : le centre est plat, les collines se voient en dézoomant vers le sud. Les tuiles d'altitude se téléchargent seulement quand le relief est activé.

La Tour de l'Europe et la tour hertzienne du Belvédère sont ajoutées à part ([`web/tours.json`](web/tours.json)) : l'IGN donne 4 m à la première et ne place qu'un point pour la seconde. La tour hertzienne est esquissée en treillis par [`outils/creer_pylone.py`](outils/creer_pylone.py), d'après des photos et la vue aérienne de l'IGN : les cotes sont à quelques mètres près et les barres inclinées sont faites de marches. Elle reste opaque quel que soit le curseur.

### Arbres

La Ville publie la position et l'essence de ses arbres d'alignement, pas leurs dimensions. [`outils/creer_arbres.py`](outils/creer_arbres.py) mesure la hauteur et la couronne de chacun sur le LiDAR HD de l'IGN (vol de février 2022, en hiver) et écrit `web/arbres.json`. Ces mesures sont automatiques et approximatives. Un arbre planté depuis le vol, ou sans végétation mesurée, reçoit une petite taille par défaut. En 3D, six formes sont attribuées selon l'essence : boule, étalé, conique, colonne, pleureur et petit arbre à fleurs. Les arbres privés et la plupart des arbres des parcs n'y figurent pas.

La 3D demande du réseau et davantage de ressources que la carte 2D. Les hauteurs viennent de l'IGN, car OpenStreetMap en renseigne très peu à Mulhouse.

### Place du conducteur

En 3D, toucher un bus, un tram ou un train, puis « Place du conducteur » : la caméra suit son trajet à hauteur de conducteur. « Trajet entier ×8 » rejoue la course depuis son départ. « Descendre », ou le bouton retour du téléphone, revient à la carte.

Ce n'est pas une caméra embarquée : la position reste estimée d'après l'horaire. Le décor est dessiné avec les données de l'IGN, sans feux et sans façades. Les arbres s'affichent si leur case était cochée avant de monter. Au-dessus du trajet, leur feuillage est relevé à 4,5 m ou resserré, et un tronc tombant sur le tracé est retiré. Le trajet peut s'écarter de quelques mètres de la rue ou des rails dessinés. Le bouton n'apparaît pas pour les rares parcours dont le tracé réel manque.

## Ce que fait la carte

- Lignes, arrêts et véhicules, avec le choix des lignes affichées.
- Prochains départs d'un arrêt, avec les retards et les courses annulées quand ils sont annoncés. Une gare montre aussi les arrivées.
- « Autour de moi » : les 5 stations les plus proches et leurs 3 prochains départs.
- « Y aller » : ouvre le point dans l'application GPS (Android) ou dans Google Maps (ailleurs).
- En portrait comme en paysage, le menu du téléphone se replie. Le bouton « retour » d'Android ferme d'abord le menu ou la fiche ouverte.
- Installable sur téléphone ; elle démarre sans réseau sur les horaires déjà chargés.

## Lire la carte

| Repère | Signification |
|---|---|
| Contour plein | Position calculée avec les retards annoncés |
| Contour pointillé | Horaire théorique seul |
| Carré | Tram |
| Arrondi | Bus |
| Rectangle cerclé de blanc | Train |
| Rond à bord épais | Gare |

**Ce ne sont pas des positions GPS.** La carte place chaque véhicule le long de son tracé d'après l'horaire, corrigé du retard annoncé. Le flux temps réel ne couvre pas toutes les lignes : les autres restent sur l'horaire théorique.

## Installer sur Android

1. Ouvrir [la carte](https://mulhouseroule.fr/carte/) dans Chrome.
2. Menu **⋮**, puis **Installer l'application** ou **Ajouter à l'écran d'accueil**.

## Limites

- Les heures affichées sont celles de Mulhouse, même sur un appareil réglé sur un autre fuseau.
- Hors ligne : pas de temps réel, de VéloCité ni de vue 3D, et le fond de carte peut manquer.
- Les horaires sont reconstruits chaque nuit. Leur période de validité, leur date de publication et leur date de récupération figurent en bas du menu. La fiche d'un parking, d'une station d'autopartage, d'une fontaine, d'une borne ou d'un arceau porte la date de ses données.

## Vie privée

La position sert uniquement à « Autour de moi » et le code ne l'envoie nulle part. Le fond de carte chargé autour de vous indique toutefois à OpenStreetMap la zone consultée. Aucun compte, aucun cookie.

Mesure d'audience : Umami Cloud (région UE), sans cookie, sur toutes les pages du domaine `mulhouseroule.fr` seulement (attribut `data-domains` : rien n'est envoyé en local ni depuis une copie du site). Le signal « Do Not Track » est respecté, et un bouton de la page [mentions légales](https://mulhouseroule.fr/mentions-legales.html#mesure-audience) arrête la mesure sur le navigateur (clé `umami.disabled` du stockage local).

La carte compte aussi quelques actions (événements Umami) par la fonction `mesurer()` de `panneau.js` : menu, lignes, services, fiches, suivi d'un véhicule, recherche (type du résultat choisi, jamais le texte tapé), « Y aller », « Autour de moi », vue 3D, mode conducteur, installation, lien « Soutenir le projet », panne au démarrage. La vitrine compte ses boutons par l'attribut `data-umami-event`. Règle : jamais de position, de nom d'arrêt ni de trajet dans un événement. Tout nouvel événement s'ajoute à la liste de la page mentions légales.

La page interroge directement des services tiers, qui voient donc l'adresse IP du visiteur : Umami Cloud, GitHub Pages, cdnjs, OpenStreetMap, transport.data.gouv.fr (retards Soléa, SNCF et Fluo), data.mulhouse-alsace.fr et nextbike ; la vue 3D ajoute jsDelivr et la Géoplateforme de l'IGN, et le relief ajoute Mapterhorn. « Y aller » transmet les coordonnées du point choisi à l'application GPS ou à Google Maps.

Détail sur le site : [mentions légales et vie privée](https://mulhouseroule.fr/mentions-legales.html). Pour signaler une faille : [SECURITY.md](SECURITY.md).

## Fonctionnement

Le site est entièrement statique, sans serveur applicatif.

Les bibliothèques chargées d'un CDN sont vérifiées par leur empreinte (`integrity`). Une politique de sécurité en tête de `index.html` et `3d.html` liste les origines autorisées : un nouveau service ou une nouvelle version doit y figurer. Exception : le script d'Umami (`cloud.umami.is/script.js`) n'a pas de version figée, donc pas d'empreinte ; la politique n'autorise que ce fichier et l'envoi vers `gateway.umami.is/api/send`, sur la carte comme sur la vitrine.

1. [`construire.py`](construire.py) télécharge le GTFS Soléa et fabrique `web/data/donnees.json` : tracés, arrêts, courses et calendrier. Il télécharge aussi le GTFS SNCF et fabrique `web/data/trains.json`, au même format, sous licence ODbL. Il télécharge enfin le GTFS Fluo du Haut-Rhin et fabrique `web/data/fluo.json`, limité aux cars qui s'arrêtent à Mulhouse ou dans l'agglomération. Sans les trains ni les cars, la carte est publiée quand même.
2. Le navigateur calcule les positions et lit en direct le flux GTFS-RT de Soléa (toutes les 30 s), celui de la SNCF (toutes les 90 s, seulement si des trains sont affichés), celui de Fluo (toutes les 2 min, seulement si des cars sont affichés) et VéloCité (toutes les 60 s).
3. [Un workflow GitHub Actions](.github/workflows/pages.yml) reconstruit les données chaque nuit. [`outils/assembler_site.py`](outils/assembler_site.py) place la vitrine (`site/`) à la racine et la carte (`web/`) sous `carte/`, puis le workflow publie l'ensemble.

| Fichier | Rôle |
|---|---|
| `gtfs.py` | Conversion du GTFS, projection des arrêts sur les tracés |
| `trains.py` | Trains SNCF : trajet entier s'ils s'arrêtent à Mulhouse, sinon coupés à la gare d'avant et à celle d'après la zone |
| `fluo.py` | Cars Fluo du Haut-Rhin qui s'arrêtent dans l'agglomération, tracés simplifiés à 3 m, arrêts nommés comme ceux de Soléa |
| `sources/m2a_communes.json` | Contours des 39 communes de m2A, extraits par `outils/creer_m2a.py` |
| `sources/voies_ferrees.json` | Tracés des voies entre deux gares, extraits par `outils/creer_voies_ferrees.py` |
| `web/horaires.js` | Calendrier, retards, positions, prochains départs |
| `web/panneau.js` | Menu : lignes, services, « Autour de moi » |
| `web/app.js` | Carte 2D (Leaflet) |
| `web/3d.js` | Vue 3D (MapLibre) |
| `web/conducteur.js` | Vue 3D : « Place du conducteur » |
| `web/flux.js` | Lecture du GTFS-RT, de VéloCité et de l'open data |
| `web/sw.js` | Cache pour le démarrage hors ligne |

## Lancer en local

Python 3 sans dépendance externe (testé avec Python 3.14).

```
python serveur.py
```

La carte s'ouvre sur `http://localhost:8765/`. Sous Windows, `lancer.cmd` fait la même chose.

`serveur.py` sert la carte seule. Pour voir aussi la vitrine : `python outils/assembler_site.py`, puis `python -m http.server -d _site`.

[`outils/creer_m2a.py`](outils/creer_m2a.py) télécharge les contours des communes de m2A (API Géo) : à relancer seulement si le périmètre de l'agglomération change.

[`outils/creer_voies_ferrees.py`](outils/creer_voies_ferrees.py) extrait les tracés de Train Nomade autour de Mulhouse. La construction de nuit n'en dépend pas : il suffit de le relancer de temps en temps. Un tronçon sans tracé est dessiné en pointillé, et `construire.py` le signale.

[`outils/creer_identite.py`](outils/creer_identite.py) dessine la roue du logo et les icônes (Pillow). La roue est celle des armes de Mulhouse, redessinée d'après une gravure de 1849 (domaine public), sans l'écu.

## Données

| Source | Contenu | Licence |
|---|---|---|
| [m2A / Soléa, GTFS](https://www.data.gouv.fr/datasets/offre-de-transport-solea-et-tram-train-en-format-gtfs-1) | Horaires, lignes, arrêts | Licence Ouverte 2.0 |
| [Soléa, GTFS-RT](https://www.data.gouv.fr/datasets/fr-200052264-t0014-0000-1) via transport.data.gouv.fr | Retards | Licence Ouverte 2.0 |
| [Ville de Mulhouse et m2A](https://data.mulhouse-alsace.fr/) | Parkings, autopartage, recharge, fontaines, arceaux | Licence Ouverte 2.0 |
| [Région Grand Est, réseau Fluo du Haut-Rhin](https://transport.data.gouv.fr/datasets/63b4c3d374694a83b49dde9d) (GTFS et GTFS-RT) via transport.data.gouv.fr | Cars de l'agglomération : horaires, tracés, retards | Licence Ouverte 2.0 |
| [IGN, API Géo](https://geo.api.gouv.fr/) | Contours des communes de m2A (pour choisir les cars Fluo) | Licence Ouverte 2.0 |
| nextbike, GBFS | VéloCité | CC0 1.0 |
| [Ville de Mulhouse, arbres d'alignement](https://data.mulhouse-alsace.fr/explore/dataset/68224_arbres_alignement/) | Position et essence des arbres | Licence Ouverte 2.0 |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Fond de carte ; la Tour de l'Europe en 3D | © contributeurs OpenStreetMap, ODbL |
| [IGN, Plan IGN](https://www.data.gouv.fr/datasets/plan-ign) | Immeubles et hauteurs (3D) ; sol et rails de la place du conducteur | Licence Ouverte 2.0 |
| [IGN, BD ORTHO](https://www.data.gouv.fr/datasets/bd-ortho-r) | Forme au sol de la tour hertzienne (3D) | Licence Ouverte 2.0 |
| [IGN, LiDAR HD](https://cartes.gouv.fr/rechercher-une-donnee/dataset/IGNF_NUAGES-DE-POINTS-LIDAR-HD) | Hauteur et couronne des arbres | Licence Ouverte 2.0 |
| [Mapterhorn](https://mapterhorn.com/attribution) | Altitudes (relief de la 3D) | licences ouvertes des sources, listées par le projet |
| [SNCF, horaires](https://www.data.gouv.fr/datasets/horaires-sncf) (GTFS et GTFS-RT) | Trains, gares, retards | ODbL 1.0 |
| [Train Nomade, tracés ferroviaires](https://www.data.gouv.fr/datasets/traces-ferroviaires-entre-deux-arrets-en-france-geometrie-longueur-vitesse-ponts-tunnels) | Voies entre deux gares, d'après OpenStreetMap | ODbL 1.0 |

`web/data/trains.json` et `sources/voies_ferrees.json` dérivent de ces deux sources : ils sont diffusés sous la même licence ODbL 1.0. Le reste des données de la carte suit les licences de ses sources.

Affichage : [Leaflet](https://leafletjs.com/) 1.9.4 en 2D, [MapLibre GL JS](https://maplibre.org/) 5.24.1 en 3D.

## Soutenir le projet

La carte est gratuite, sans compte ni publicité. Vous pouvez soutenir son développement avec [GitHub Sponsors](https://github.com/sponsors/XSTN71).
