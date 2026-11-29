"""Serveur local de la carte. Usage : python serveur.py [--sans-maj] [--port 8765]

Il ne fait que servir le dossier web/ ; la page lit elle-même les sources en direct.
"""

import argparse
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import construire


class Gestionnaire(SimpleHTTPRequestHandler):
    # Types fixés ici : le registre Windows en donne parfois de faux pour .js.
    extensions_map = {
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json",
        ".webmanifest": "application/manifest+json",
        ".png": "image/png",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404)

    def log_message(self, *args):
        pass


class Serveur(ThreadingHTTPServer):
    allow_reuse_address = False  # sous Windows, évite deux serveurs sur le même port


def main():
    args = argparse.ArgumentParser(description="Carte des bus et trams de Mulhouse")
    args.add_argument("--port", type=int, default=8765)
    args.add_argument("--sans-maj", action="store_true", help="ne pas retélécharger les horaires")
    args.add_argument("--sans-navigateur", action="store_true")
    opt = args.parse_args()

    if not opt.sans_maj:
        construire.mettre_a_jour_gtfs()
    construire.construire()

    adresse = f"http://localhost:{opt.port}/"
    gestionnaire = partial(Gestionnaire, directory=str(construire.RACINE / "web"))
    try:
        serveur = Serveur(("127.0.0.1", opt.port), gestionnaire)
    except OSError as err:
        raise SystemExit(f"Port {opt.port} indisponible ({err}). La carte tourne peut-être déjà : {adresse}")
    print(f"Carte : {adresse}   (Ctrl+C pour arrêter)")
    if not opt.sans_navigateur:
        webbrowser.open(adresse)
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
