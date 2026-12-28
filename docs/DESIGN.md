# Direction artistique

Validée sur `docs/maquettes/index.html`, puis `docs/maquettes/espaces.html` (espaces, raccourcis, groupes) et `docs/maquettes/themes.html` (thème sombre, réglages) et `docs/maquettes/accueil.html` (accueil, profil) et `docs/maquettes/barre.html` (bouton de l'espace), simplifiée ensuite à la demande de l'utilisateur. Le navigateur fait foi.

## Règles

- **La planète** : logo propre au navigateur (`ui/logo.svg`), sur le miel du Hub, qui garde son chat. Ni abeille, ni alvéole, ni hexagone. Après un changement, refaire `assets/hivora.ico` (16, 32, 48 et 256 px). Pas de chat qui marche : essayé, puis retiré à la demande de l'utilisateur.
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

L'espace est un bouton avec sa couleur et son nom, à côté de l'adresse. Son panneau montre les espaces, puis les favoris : les dossiers et ceux en accès rapide. En option, une barre de gauche de 60 px le remplace : l'espace, ses favoris, les autres espaces.

- **En haut** (d'origine) : onglets sur la ligne des boutons de la fenêtre, puis navigation, avec les trois mêmes boutons à droite.
- **Sur le côté** : colonne de 232 px avec navigation, adresse, onglets, et en bas historique, téléchargements et menu.

Les tailles sont à la fois dans `ui/style.css` et `src/fenetre.rs`.

- Adresse : le domaine ressort, le reste est atténué. « Non sécurisé » est écrit en toutes lettres en `http`.
- Onglet : icône du site, ou première lettre de son nom.
- Groupe : une étiquette centrée sur la même ligne que le nom des onglets, repliée ou non (un essai le mesure), et un trait de sa couleur. Replié, il garde visible l'onglet affiché.
- Tout le vide des barres prend la fenêtre, et il en reste toujours 44 px à droite des onglets (un essai le mesure).
- Clic droit sur un onglet, ou sur plusieurs choisis avec Maj ou Ctrl : les fermer, ou fermer tous les autres de l'espace, ceux au repos compris. Le nombre est écrit. Ctrl+Maj+T, ou la dernière ligne du clic droit, rouvre ce qui a été fermé : d'un coup si c'était d'un seul geste.
- Un favori glissé entre deux autres prend cette place : un trait miel la montre. Au clavier, Alt+↑ et Alt+↓ dans le volet.
- Menu en trois groupes : ouvrir (onglet, fenêtre privée), retrouver (favoris, historique, téléchargements), le reste (espaces, imprimer, réglages, quitter).
- Une extension montre ce qu'elle pourra faire avant d'être installée, le plus grave en rouge. Notre bouton (pièce de puzzle) ouvre un menu : ouvrir une extension, l'épingler ou non, en ajouter, les gérer. Une extension épinglée a son bouton dans la barre, à gauche des nôtres. « Ajouter » ouvre le Chrome Web Store ; sur la page d'une extension, « Ajouter à Hivora » est dans la barre d'adresse, et le bouton de Google sur la page fait pareil (`src/store.js`). Gérer celles qui sont installées : menu, Extensions.
- Une fenêtre privée a tout son cadre en violet et dit sur son accueil ce qui est oublié, et ce qui ne l'est pas.
- Bouton des comptes dans la barre : vide au départ ; « Ajouter un compte » demande le service (Google, Outlook, Infomaniak, Proton), ouvre sa connexion et crée sa ligne. Toutes les lignes sont pareilles : mails, fichiers, gérer, retirer (second clic demandé). Google a une ligne par compte connecté, avec son adresse. Pas dans une fenêtre privée.
- PDF : l'éditeur remplit l'onglet, avec nos couleurs sur la barre d'outils de PDF.js. « Ouvrir un PDF » est dans le menu ; un PDF téléchargé s'ouvre aussi dans l'éditeur. L'avis de fermeture propose « Enregistrer ».
- Cadenas au début de l'adresse, rouge si la connexion n'est pas chiffrée : connexion, certificat, cookies. Effacer des données demande toujours un second clic.
- Droits d'un site : bouton dans la barre d'adresse seulement si le site a demandé quelque chose ou a un droit ; fond miel s'il en a un. Aucune question ne s'ouvre toute seule. Les réglages listent les sites autorisés.
- Pendant la frappe d'une adresse ou d'une recherche : six propositions au plus (favoris, onglets ouverts, historique de l'espace). La première ligne est ce que fait Entrée : toujours ce qui est tapé. Flèches ou clic pour le reste, Échap ferme.
- Trop d'onglets pour la largeur : une flèche de chaque côté, une réglette fine au-dessus d'eux et la molette. Rien de tout ça si tout tient.
- Ligne de repos (maquette `lignes.html`) : un onglet pas regardé depuis 1 heure descend en petit sous la rangée, avec le temps écoulé ; en bas de la colonne si les onglets sont sur le côté. Seulement en changeant d'onglet, jamais pendant la lecture. Un clic le remonte et l'ouvre, à sa place et dans son groupe. À la main : glisser d'une ligne à l'autre, ou clic droit. Vide, la ligne disparaît.
- Déplacer : l'onglet suit la souris, cerné de miel, et les autres se poussent. Il prend la couleur du groupe où il entrerait. L'étiquette déplace tout le groupe ; plusieurs onglets choisis partent ensemble ; Échap annule. Au clavier : Ctrl+Maj+Page haut ou bas.

## Volets

Menu, réglages, historique et téléchargements s'ouvrent dans un volet de 340 px **à côté** du site (un site est toujours dessiné par-dessus l'interface). Il glisse en 260 ms, à l'ouverture comme à la fermeture ; sur l'accueil, le fond ne bouge pas, seul le texte se décale. Échap ou le même bouton le ferme. Dans celui des favoris, un favori se range en le glissant sur un dossier, ou par son bouton « ⋯ » (aussi au clic droit). Fenêtre trop étroite : le volet prend la place du site.

Historique, sur le modèle de Firefox : Aujourd'hui et Hier dépliés, puis 7 derniers jours, ce mois-ci et chaque mois, repliés avec leur nombre de pages. Une page y est une fois par période. La corbeille d'une période, ou « Effacer une période… » en bas, demande quoi effacer (1, 2 ou 4 heures, aujourd'hui, dates précises, tout) et dit combien de pages avant de confirmer. Pendant une recherche, tout est déplié et les corbeilles disparaissent.

Réglages : quatre catégories repliées (Apparence, Démarrage et recherche, Vie privée, Vos données), chacune avec une ligne qui dit ce qu'elle contient. Une seule ouverte à la fois, son titre reste en haut. Un nouveau réglage va dans l'une d'elles.

## De l'accueil au site

La recherche monte prendre la place de l'adresse (420 ms) pendant que le texte s'efface ; le fond reste. Le site n'apparaît qu'une fois dessiné, après un glissement vers sa couleur de fond : jamais de page vide qui clignote. S'il tarde, un trait passe en haut. « Réduire les animations » coupe tout, sauf l'attente.

## Panneaux

Maquette : `docs/maquettes/menus.html`. Jamais le menu gris de Windows. Étoile et espace : 330 px, coins de 18 px, ombre ; les espaces en boutons de leur couleur, les favoris et dossiers en grille d'icônes, un dossier s'ouvre sur place avec un retour. Un clic droit sur un favori ou un dossier ouvre sa fiche (nom, dossier, retirer) ; un favori se glisse sur un dossier, ou sur le retour pour en sortir. Clic droit et « ⋯ » : une liste de 268 px, une icône par choix. Échap, un clic ailleurs ou le même bouton ferme ; flèches pour s'y déplacer.

## Accueil

Un fond animé sur toute la page, et peu de choses dessus : espace et date, « Bonjour » avec le nom, recherche. En haut à droite, le thème et le profil ; en bas, les blocages du jour et le fond suivant. Pas de liste de favoris (ils sont dans le menu de l'espace), aucune actualité ni publicité.

L'étoile (ou Ctrl+D) ajoute la page tout de suite, puis ouvre son panneau : nom modifiable, dossiers, nouveau dossier, accès rapide, retirer. Sur une page déjà en favori, elle n'enlève rien d'elle-même.

- Sept paysages : Collines, Mer, Neige et Forêt (le ciel suit l'heure), Étang, Aurore, Récif. Rien d'abstrait : Soie et Relief ont été retirés, l'utilisateur ne les aimait pas. Le texte garde un contraste AA sur chacun, à toute heure et dans les deux thèmes : un essai le mesure.
- Ce qui est posé sur le fond a sa propre surface (`--carte`), sauf le bonjour et la date.
- Bienvenue du premier lancement : toute la fenêtre, une seule question, « Plus tard » toujours possible. Le bonjour s'écrit pendant qu'on tape son nom.

## Météo

Maquette : `docs/maquettes/meteo.html`. Une carte par ville sous la recherche, six au plus, à la couleur de son ciel (soleil, nuit, éclaircies, nuages, brouillard, pluie, neige, orage), en texte blanc de contraste AA. Un clic ouvre une bulle : huit heures, cinq jours, heure de mise à jour, source. Les villes se choisissent et se retirent dans le volet du profil (photo de l'accueil) ; sans ville, l'accueil ne montre rien. Animations figées avec le réglage du profil ou celui du système. Une ancienne prévision reste affichée en cas de panne.

## Vue scindée

- Pas de bouton dans la barre : clic droit sur un onglet.
- Les deux pages ont un contour de 2 px, miel pour l'active ; la poignée reste ainsi au milieu. Leurs onglets se touchent, séparés par un trait miel ; 4 px entre les autres onglets, 8 px autour d'une paire. Un onglet de dehors et un des deux, choisis ensemble, s'échangent au clic droit ; avec Maj, ce sont le premier et le dernier cliqués.
- « Figer à gauche / à droite » (clic droit) : cet onglet garde son côté, les autres s'affichent en face. Une icône miel dans l'onglet le montre ; un clic dessus arrête.
- Séparation : souris, flèches du clavier, double-clic ou Entrée pour moitié-moitié ; jamais moins d'un quart.
