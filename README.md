# Tapis Rouge

Soirées participatives (cérémonie, anniversaire, mariage, fête d’enfants, Noël…) : une régie pour préparer et animer, un écran de projection, l’application des téléphones des invités et un photobooth, avec des thèmes.

- **Plusieurs soirées** sur le même site, chacune à son adresse (`/anniversaire-julie`) avec son mot de passe, ses slides, ses médias, ses participants et son photobooth.
- **Accueil** `/` : la liste des soirées ; « Gérer les soirées » (mot de passe principal) pour les créer, les copier, les supprimer.
- **Pages d’une soirée** : `/<adresse>` (téléphones), `/<adresse>/regie`, `/<adresse>/ecran`, `/<adresse>/cabine` (photobooth), `/<adresse>/photos`.
- **Thèmes** : Cinéma, Anniversaire, Fête d’enfants, Mariage, Noël, Sobre, puis couleurs, polices, rideau, cadre, décor animé et cadres du photobooth réglables (régie → « Apparence »).

## Lancer

- Sur un ordinateur : double-clic sur `DEMARRER-Windows.bat` ou `DEMARRER-Mac.command` (Node.js 18 ou plus récent). L’accueil s’ouvre dans le navigateur ; le code principal à 4 chiffres est affiché dans la fenêtre.
- En ligne : `npm install --omit=dev` puis `node server.js --en-ligne`. Le port vient de la variable `PORT` (ou `--port=3000`). Voir `MISE-EN-LIGNE.html` (Infomaniak, Railway).

## Données

Tout est dans `data/` (jamais dans le dépôt) : `config.json`, puis `data/diaporamas/<adresse>/` (présentation, direct, thème, médias, photos). Une ancienne installation (une seule cérémonie) est reprise automatiquement comme première soirée.

Mode d’emploi complet : `/aide` dans l’application.
