LARVITECH V0.6.0 - version GitHub Pages (légère)

PUBLIER SUR GITHUB PAGES
1. Créez un dépôt GitHub (par exemple "larvitech").
2. Envoyez dans ce dépôt, à la racine, TOUT le contenu de ce dossier :
   index.html, app.js, app.css, manifest.webmanifest, sw.js et le dossier assets/
   (en gardant assets/images/ et assets/icons/ tels quels).
3. Dans le dépôt : Settings > Pages > Source "Deploy from a branch",
   branche "main", dossier "/ (root)", puis Save.
4. Ouvrez https://VOTRE-NOM.github.io/larvitech/ avec Chrome sur Android.
   Après la première ouverture, l'application fonctionne sans Internet.
   Pour l'installer : menu de Chrome > "Installer l'application".

METTRE A JOUR
Remplacez les fichiers du dépôt par ceux de la nouvelle version. Le service worker
(sw.js) change de nom de cache à chaque modification : les anciens fichiers sont
supprimés, aucune donnée de l'utilisateur n'est touchée. Dans l'application, le bouton
de mise à jour est dans Paramètres.

DONNEES
Elles restent sur l'appareil (IndexedDB), liées à l'adresse du site. Si l'adresse change
(autre dépôt, autre nom d'utilisateur), faites d'abord Paramètres > Sauvegarder les
données, puis Restaurer depuis un fichier sur la nouvelle adresse.
