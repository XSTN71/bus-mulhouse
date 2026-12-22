"""Conversion du GTFS Soléa, sans dépendance externe."""

import csv
import io
import math
import zipfile
from collections import defaultdict

M_LAT = 111195.0
M_LON = 74700.0  # mètres par degré de longitude vers 47,75° N


def _lignes_csv(z, nom):
    if nom not in z.namelist():
        return []
    return csv.DictReader(io.TextIOWrapper(z.open(nom), "utf-8-sig"))


def _secondes(h):
    hh, mm, ss = h.split(":")
    return int(hh) * 3600 + int(mm) * 60 + int(ss)


def _xy(lat, lon):
    return lon * M_LON, lat * M_LAT


def _luminance(couleur):
    v = [int(couleur[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    v = [u / 12.92 if u <= 0.03928 else ((u + 0.055) / 1.055) ** 2.4 for u in v]
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]


def _contraste(a, b):
    clair, sombre = sorted((_luminance(a), _luminance(b)), reverse=True)
    return (clair + 0.05) / (sombre + 0.05)


def _texte_lisible(fond, texte):
    """Garde le texte de l'exploitant s'il se lit sur la couleur de ligne, sinon noir ou blanc."""
    try:
        if _contraste(fond, texte) >= 4.5:
            return texte
        return max(("000000", "FFFFFF"), key=lambda c: _contraste(fond, c))
    except ValueError:  # couleur mal écrite dans le GTFS
        return texte


def _cumul(pts):
    cum = [0.0]
    for a, b in zip(pts, pts[1:]):
        cum.append(cum[-1] + math.dist(_xy(*a), _xy(*b)))
    return cum


def _candidats(p, xy, cum):
    """Projections possibles d'un arrêt sur un tracé : [(écart_m, position_m)]."""
    px, py = p
    proj = []
    for i in range(len(xy) - 1):
        ax, ay = xy[i]
        dx, dy = xy[i + 1][0] - ax, xy[i + 1][1] - ay
        l2 = dx * dx + dy * dy
        t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
        ecart = math.hypot(px - ax - t * dx, py - ay - t * dy)
        proj.append((ecart, cum[i] + t * (cum[i + 1] - cum[i])))
    if not proj:
        return [(0.0, 0.0)]
    mini = min(e for e, _ in proj)
    garde = []
    for i, (e, s) in enumerate(proj):
        avant = proj[i - 1][0] if i else math.inf
        apres = proj[i + 1][0] if i + 1 < len(proj) else math.inf
        if e <= avant and e <= apres and e <= mini + 80:
            garde.append((e, s))
    return garde


def _projeter(arrets_xy, indices_m, xy, cum):
    """Place les arrêts dans l'ordre le long du tracé (programmation dynamique).

    Un tracé en boucle passe deux fois au même endroit : la distance GTFS sert
    d'indice pour choisir le bon passage.
    """
    etats = None  # [(coût, position, chemin)]
    for p, indice in zip(arrets_xy, indices_m):
        suivants = []
        for ecart, s in _candidats(p, xy, cum):
            cout = ecart + (0.05 * abs(s - indice) if indice is not None else 0)
            if etats is None:
                suivants.append((cout, s, (s,)))
                continue
            possibles = [e for e in etats if e[1] <= s + 1]
            if possibles:
                c, _, chemin = min(possibles, key=lambda e: e[0])
                suivants.append((c + cout, max(s, chemin[-1]), chemin + (max(s, chemin[-1]),)))
        if not suivants:  # aucune projection en aval : on reste sur place
            c, s, chemin = min(etats, key=lambda e: e[0])
            suivants = [(c + 1000, s, chemin + (s,))]
        etats = suivants
    return list(min(etats, key=lambda e: e[0])[2])


def simplifier(points, tolerance=3.0):
    """Douglas-Peucker sur [(lat, lon)] : garde les points qui écartent le tracé de plus de `tolerance` mètres."""
    xy = [(lon * M_LON, lat * M_LAT) for lat, lon in points]
    garde = [False] * len(xy)
    garde[0] = garde[-1] = True
    pile = [(0, len(xy) - 1)]
    while pile:
        a, b = pile.pop()
        ax, ay = xy[a]
        dx, dy = xy[b][0] - ax, xy[b][1] - ay
        long2 = dx * dx + dy * dy
        pire, rang = 0.0, None
        for i in range(a + 1, b):
            px, py = xy[i][0] - ax, xy[i][1] - ay
            u = 0.0 if long2 == 0 else max(0.0, min(1.0, (px * dx + py * dy) / long2))
            ecart = ((px - u * dx) ** 2 + (py - u * dy) ** 2) ** 0.5
            if ecart > pire:
                pire, rang = ecart, i
        if rang is not None and pire > tolerance:
            garde[rang] = True
            pile += [(a, rang), (rang, b)]
    return [p for p, g in zip(points, garde) if g]


def _groupe(nom, type_route):
    if type_route == "0":
        return "tram"
    if nom.isdigit() and 200 <= int(nom) < 300:
        return "scolaire"
    if nom.isdigit() and 50 <= int(nom) < 60:
        return "periurbain"
    return "bus"


def preparer(chemin_zip):
    """Convertit le GTFS en une structure compacte pour la page web."""
    with zipfile.ZipFile(chemin_zip) as z:
        arrets_src = {r["stop_id"]: r for r in _lignes_csv(z, "stops.txt")}
        routes_src = {r["route_id"]: r for r in _lignes_csv(z, "routes.txt")}
        trips = {r["trip_id"]: r for r in _lignes_csv(z, "trips.txt")}

        formes = defaultdict(list)
        for r in _lignes_csv(z, "shapes.txt"):
            formes[r["shape_id"]].append(
                (int(r["shape_pt_sequence"]), float(r["shape_pt_lat"]), float(r["shape_pt_lon"]))
            )

        horaires = defaultdict(list)
        for r in _lignes_csv(z, "stop_times.txt"):
            km = r.get("shape_dist_traveled")
            horaires[r["trip_id"]].append(
                (
                    int(r["stop_sequence"]),
                    r["stop_id"],
                    _secondes(r["arrival_time"]),
                    _secondes(r["departure_time"]),
                    float(km) * 1000 if km else None,
                )
            )

        services_src = {}
        for r in _lignes_csv(z, "calendar.txt"):
            jours = "".join(
                r[j] for j in ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
            )
            services_src[r["service_id"]] = {
                "j": jours, "d": r["start_date"], "f": r["end_date"], "plus": [], "moins": []
            }
        for r in _lignes_csv(z, "calendar_dates.txt"):
            s = services_src.setdefault(
                r["service_id"], {"j": "0000000", "d": "0", "f": "0", "plus": [], "moins": []}
            )
            s["plus" if r["exception_type"] == "1" else "moins"].append(r["date"])

    index = lambda table: (lambda cle: table.setdefault(cle, len(table)))
    i_arret, i_ligne, i_service, i_trace, i_parcours, i_profil = ({} for _ in range(6))
    arrets, lignes, services, traces, parcours, profils, courses = [], [], [], [], [], [], []
    ecarts = []

    for trip_id, h in horaires.items():
        t = trips[trip_id]
        r = routes_src[t["route_id"]]
        h.sort()

        nom = r["route_short_name"]
        li = index(i_ligne)(nom)
        if li == len(lignes):
            couleur = r.get("route_color") or "5B6B7A"
            texte = r.get("route_text_color") or "FFFFFF"
            if couleur.upper() == "FFFFFF":  # invisible sur le fond de carte
                couleur, texte = "5B6B7A", "FFFFFF"
            lignes.append({
                "nom": nom, "long": r["route_long_name"].strip(), "couleur": "#" + couleur,
                "texte": "#" + _texte_lisible(couleur, texte), "groupe": _groupe(nom, r["route_type"]),
            })

        ids_arrets = []
        for _, sid, *_ in h:
            ai = index(i_arret)(sid)
            if ai == len(arrets):
                a = arrets_src[sid]
                arrets.append([round(float(a["stop_lat"]), 6), round(float(a["stop_lon"]), 6), a["stop_name"]])
            ids_arrets.append(ai)

        shape_id = t.get("shape_id") if len(formes.get(t.get("shape_id"), [])) > 1 else None
        cle_trace = shape_id or ("droit", tuple(ids_arrets))
        ti = index(i_trace)(cle_trace)
        if ti == len(traces):
            if shape_id:
                pts = [(la, lo) for _, la, lo in sorted(formes[shape_id])]
            else:
                pts = [(arrets[a][0], arrets[a][1]) for a in ids_arrets]
            traces.append({
                "pts": [[round(la, 5), round(lo, 5)] for la, lo in pts],
                "cum": _cumul(pts),
                "droit": shape_id is None,
            })

        sequences = tuple(x[0] for x in h)
        cle_parcours = (li, ti, tuple(ids_arrets), sequences, t.get("trip_headsign", ""))
        pi = index(i_parcours)(cle_parcours)
        if pi == len(parcours):
            tr = traces[ti]
            xy = [_xy(*p) for p in tr["pts"]]
            arrets_xy = [_xy(arrets[a][0], arrets[a][1]) for a in ids_arrets]
            pos = _projeter(arrets_xy, [x[4] for x in h], xy, tr["cum"])
            for p, s in zip(arrets_xy, pos):
                k = max(0, min(len(xy) - 2, next((i for i, c in enumerate(tr["cum"]) if c >= s), len(xy) - 1) - 1))
                a, b = xy[k], xy[k + 1] if len(xy) > 1 else xy[k]
                long2 = math.dist(a, b)
                u = 0 if long2 == 0 else (s - tr["cum"][k]) / long2
                ecarts.append(math.dist(p, (a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1]))))
            parcours.append({
                "l": li, "t": ti, "a": ids_arrets, "q": list(sequences),
                "d": [round(s) for s in pos], "dir": t.get("trip_headsign", ""),
            })

        depart = h[0][2]
        profil = tuple(v for x in h for v in (x[2] - depart, x[3] - depart))
        fi = index(i_profil)(profil)
        if fi == len(profils):
            profils.append(profil)

        si = index(i_service)(t["service_id"])
        if si == len(services):
            services.append(services_src[t["service_id"]])

        courses.append([trip_id, pi, fi, depart, si])

    for tr in traces:
        tr["cum"] = [round(c) for c in tr["cum"]]

    ecarts.sort()
    controle = {
        "courses": len(courses),
        "parcours": len(parcours),
        "traces_droits": sum(tr["droit"] for tr in traces),
        "ecart_median_m": round(ecarts[len(ecarts) // 2], 1),
        "ecart_p99_m": round(ecarts[int(len(ecarts) * 0.99)], 1),
        "ecarts_sup_100m": sum(e > 100 for e in ecarts),
        "arrets_projetes": len(ecarts),
    }
    dates = [s["d"] for s in services if s["d"] != "0"], [s["f"] for s in services if s["f"] != "0"]
    return {
        "arrets": arrets, "lignes": lignes, "services": services, "traces": traces,
        "parcours": parcours, "profils": profils, "courses": courses,
        "validite": [min(dates[0]), max(dates[1])], "controle": controle,
    }

