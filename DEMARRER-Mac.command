#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  Node.js n'est pas installé : installez la version LTS depuis https://nodejs.org/fr/download"
  echo "  puis double-cliquez à nouveau sur DEMARRER-Mac."
  read -r -p "  Appuyez sur Entrée pour fermer."
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "  Installation des composants (une seule fois, il faut Internet)…"
  npm install --omit=dev --no-audit --no-fund
fi
node server.js
