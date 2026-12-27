# Direction artistique

Validée sur `docs/maquettes/index.html`, puis `docs/maquettes/espaces.html` (espaces, raccourcis, groupes) et `docs/maquettes/themes.html` (thème sombre, réglages) et `docs/maquettes/accueil.html` (accueil, profil) et `docs/maquettes/barre.html` (bouton de l'espace), simplifiée ensuite à la demande de l'utilisateur. Le navigateur fait foi.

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

L'espace est un bouton avec sa couleur et son nom, à côté de l'adresse. Son menu montre les espaces, puis les favoris : les dossiers (en sous-menus) et ceux en accès rapide. En option, une barre de gauche de 60 px le remplace : l'espace, ses favoris, les autres espaces.

- **En haut** (d'origine) : onglets sur la ligne des boutons de la fenêtre, puis navigation, avec les trois mêmes boutons à droite.
- **Sur le côté** : colonne de 232 px avec navigation, adresse, onglets, et en bas historique, téléchargements et menu.

Les tailles sont à la fois dans `ui/style.css` et `src/fenetre.rs`.

- Adresse : le domaine ressort, le reste est atténué. « Non sécurisé » est écrit en toutes lettres en `http`.
- Onglet : icône du site, ou première lettre de son nom.
- Groupe : une étiquette centrée sur la même ligne que le nom des onglets, repliée ou non (un essai le mesure), et un trait de sa couleur. Replié, il garde visible l'onglet affiché.

## Volets

Menu, réglages, historique et téléchargements s'ouvrent dans un volet de 340 px **à côté** du site (un site est toujours dessiné par-dessus l'interface). Il glisse en 260 ms, à l'ouverture comme à la fermeture ; sur l'accueil, le fond ne bouge pas, seul le texte se décale. Échap ou le même bouton le ferme. Dans celui des favoris, un favori se range en le glissant sur un dossier, ou par son bouton « ⋯ » (aussi au clic droit). Fenêtre trop étroite : le volet prend la place du site.

## De l'accueil au site

La recherche monte prendre la place de l'adresse (420 ms) pendant que le texte s'efface ; le fond reste. Le site n'apparaît qu'une fois dessiné, après un glissement vers sa couleur de fond : jamais de page vide qui clignote. S'il tarde, un trait passe en haut. « Réduire les animations » coupe tout, sauf l'attente.

## Accueil

Un fond animé sur toute la page, et peu de choses dessus : espace et date, « Bonjour » avec le nom, recherche. En haut à droite, le thème et le profil ; en bas, les blocages du jour et le fond suivant. Pas de liste de favoris (ils sont dans le menu de l'espace), aucune actualité ni publicité.

- Sept paysages : Collines, Mer, Neige et Forêt (le ciel suit l'heure), Étang, Aurore, Récif. Rien d'abstrait : Soie et Relief ont été retirés, l'utilisateur ne les aimait pas. Le texte garde un contraste AA sur chacun, à toute heure et dans les deux thèmes : un essai le mesure.
- Ce qui est posé sur le fond a sa propre surface (`--carte`), sauf le bonjour et la date.
- Bienvenue du premier lancement : toute la fenêtre, une seule question, « Plus tard » toujours possible. Le bonjour s'écrit pendant qu'on tape son nom.

## Météo

Maquette : `docs/maquettes/meteo.html`. Une carte par ville sous la recherche, six au plus, à la couleur de son ciel (soleil, nuit, éclaircies, nuages, brouillard, pluie, neige, orage), en texte blanc de contraste AA. Un clic ouvre une bulle : huit heures, cinq jours, heure de mise à jour, source, « Retirer cette ville ». Sans ville : un seul petit bouton. Animations figées avec le réglage du profil ou celui du système. Une ancienne prévision reste affichée en cas de panne.

## Vue scindée

- Les deux pages ont un contour de 2 px, miel pour l'active ; la poignée reste ainsi au milieu. Leurs onglets se touchent, séparés par un trait miel ; 4 px entre les autres onglets, 8 px autour d'une paire.
- Séparation : souris, flèches du clavier, double-clic ou Entrée pour moitié-moitié ; jamais moins d'un quart.
