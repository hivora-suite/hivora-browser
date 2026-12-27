# Direction artistique

Validée sur `docs/maquettes/index.html`, puis `docs/maquettes/espaces.html` (espaces, raccourcis, groupes) et `docs/maquettes/themes.html` (thème sombre, réglages), simplifiée ensuite à la demande de l'utilisateur. Le navigateur fait foi.

## Règles

- **Le chat, pas l'abeille** : logo de `hivora-hub/app/icon.svg`. Ni alvéole, ni hexagone. Pas de chat qui marche : essayé, puis retiré à la demande de l'utilisateur.
- Thème clair : jetons du Hub. Thème sombre : **propre au navigateur** (choix de l'utilisateur), Graphite d'origine ou Nuit bleue : une seule teinte partout, traits discrets. Le thème suit le système, sauf choix contraire.
- **Peu de boutons** : le navigateur est pour tout le monde. Une action = un seul endroit visible ; le reste va dans le menu ou le clic droit. Retirer et supprimer n'apparaissent qu'au survol ou au clavier.
- **L'espace se voit** : sa couleur (cinq, `--nav-*` du Hub) remplit le bloc en haut à gauche et teinte ce qui entoure le site (à peine en sombre).
- Miel réservé à l'onglet actif, au focus et à l'action principale.
- **Des filets partout** : onglets, navigation et page ont chacun leur fond et un trait entre eux. Éviter les grands vides.
- Outfit pour l'interface, JetBrains Mono pour les adresses techniques (erreurs).
- **Chaque clic se voit** : classe `b` = le bouton s'enfonce, rebondit et lance une onde miel ; son icône fait son propre geste. Tout nouveau bouton la porte, sauf ceux de la fenêtre.
- « Réduire les animations » coupe tout.
- Texte AA (4,5:1) ; tout se fait au clavier ; focus toujours visible.

## Dispositions, au choix (dans les réglages)

À gauche dans les deux cas, une barre de 60 px : l'espace où l'on est, ses raccourcis, puis les autres espaces.

- **En haut** (d'origine) : onglets sur la ligne des boutons de la fenêtre, puis navigation, avec les trois mêmes boutons à droite.
- **Sur le côté** : colonne de 232 px avec navigation, adresse, onglets, et en bas historique, téléchargements et menu.

Les tailles sont à la fois dans `ui/style.css` et `src/fenetre.rs`.

- Adresse : le domaine ressort, le reste est atténué. « Non sécurisé » est écrit en toutes lettres en `http`.
- Onglet : icône du site, ou première lettre de son nom.
- Groupe : une étiquette centrée sur la même ligne que le nom des onglets, repliée ou non (un essai le mesure), et un trait de sa couleur. Replié, il garde visible l'onglet affiché.

## Volets

Menu, réglages, historique et téléchargements s'ouvrent dans un volet de 340 px **à côté** du site (un site est toujours dessiné par-dessus l'interface). Échap ou le même bouton le ferme. Fenêtre trop étroite : le volet prend la place du site.

## Accueil

Nom de l'espace, salut et date, bouton clair ou sombre, recherche, puis les raccourcis et le bilan du jour. Aucune actualité ni publicité.

De la maquette, à ajouter **avec leur fonction, jamais avec de faux chiffres** : reprendre.
