# Direction artistique

Validée sur `docs/maquettes/index.html` (maquette cliquable). Le navigateur la suit ; ce qui manque encore est listé en bas.

## Règles

- **Le chat, pas l'abeille** : logo de `hivora-hub/app/icon.svg`. Ni alvéole, ni hexagone. Pas de chat qui marche : essayé, puis retiré à la demande de l'utilisateur.
- Thème clair : jetons du Hub. Thème sombre : **propre au navigateur**, plus froid que celui du Hub (choix de l'utilisateur). Le thème suit le système.
- Miel réservé à l'onglet actif, au focus et à l'action principale.
- **Des filets partout** : onglets, navigation et page ont chacun leur fond et un trait entre eux. Éviter les grands vides.
- Outfit pour l'interface, JetBrains Mono pour les adresses techniques (erreurs).
- **Chaque clic se voit** : classe `b` = le bouton s'enfonce, rebondit et lance une onde miel ; son icône fait son propre geste. Tout nouveau bouton la porte, sauf ceux de la fenêtre.
- « Réduire les animations » coupe tout.
- Texte AA (4,5:1) ; tout se fait au clavier ; focus toujours visible.

## Dispositions, au choix

- **En haut** (d'origine) : onglets sur la ligne des boutons de la fenêtre, puis navigation, avec les trois mêmes boutons à droite.
- **Sur le côté** : colonne de 256 px avec navigation, adresse, onglets, et en bas historique, téléchargements et menu.

Les tailles sont à la fois dans `ui/style.css` et `src/fenetre.rs`.

- Adresse : le domaine ressort, le reste est atténué. « Non sécurisé » est écrit en toutes lettres en `http`.
- Onglet : icône du site, ou première lettre de son nom.

## Volets

Menu, historique et téléchargements s'ouvrent dans un volet de 340 px **à côté** du site (un site est toujours dessiné par-dessus l'interface). Échap ou le même bouton le ferme. Fenêtre trop étroite : le volet prend la place du site.

## Accueil

Logo, salut, date, recherche, puis les favoris et le bilan du jour. Aucune actualité ni publicité.

De la maquette, à ajouter **avec leur fonction, jamais avec de faux chiffres** : reprendre, espaces.
