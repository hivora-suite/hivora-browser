# Hivora Browser : feuille de route

Navigateur grand public, léger, au style Hivora.

## Reprendre ici (noté le 2026-12-27)

Étapes 1 à 10 faites et testées. Ensuite, dans l'ordre proposé (à confirmer avec l'utilisateur) :

1. Le reste de « Avant de publier » : signer l'installateur ; décider pour le Chrome Web Store (ci-dessous).

À demander d'abord : reste-t-il des boutons en trop, et la mémoire avec 3 onglets convient-elle ?
Jamais vérifié : vrais comptes (Gmail) dans deux espaces, Netflix, impression, Mac.

## Décisions

| Date | Décision | Raison |
|---|---|---|
| 2026-12-27 | De zéro, en Rust, avec `wry` et `tao` | Code petit et maîtrisé ; la même base sert à Windows et à Mac |
| 2026-12-27 | Moteur du système : WebView2 sous Windows, WebKit sous Mac | Le système publie les correctifs de sécurité ; CEF nous en laisserait la charge |
| 2026-12-27 | Windows d'abord, Mac ensuite | Un seul moteur à fiabiliser au début |
| 2026-12-27 | Ne pas promettre la 4K sur les services protégés | Chaque service décide des navigateurs qu'il accepte |
| 2026-12-27 | Design refait d'après une maquette validée ; fenêtre sans barre de titre ; onglets en haut ou sur le côté | L'utilisateur trouvait le premier trop vide et peu moderne |
| 2026-12-27 | Moteur de blocage de Brave plutôt qu'une extension intégrée | Mesuré : +0,35 ms par requête (extension : +0,15), mais listes complètes, compteur et exceptions sans convertisseur à entretenir ; +3 Mo, environ 8 Mo de mémoire |
| 2026-12-27 | Thème sombre Graphite d'origine, Nuit bleue au choix (maquette `themes.html`) | L'ancien mêlait un cadre marron et une page gris-bleu |
| 2026-12-27 | Accueil sans liste de raccourcis ; fonds dessinés par le code (maquette `accueil.html`) | Les raccourcis sont déjà dans la barre de gauche ; aucune image à télécharger |
| 2026-12-27 | DuckDuckGo d'origine, avec Search Assist demandé à chaque recherche (`assist=true`, non documenté) ; Brave Search au choix | Essayé dans Hivora : seul moteur respectueux de la vie privée qui affiche le résumé à chaque fois, sans compte |
| 2026-12-27 | Barre de gauche masquée d'origine, remplacée par un bouton avec le nom de l'espace (maquette `barre.html`) | L'utilisateur la trouvait perturbante : espace, favoris et autres espaces s'y ressemblaient |
| 2026-12-27 | Vue scindée : deux vrais onglets collés, deux pages au plus (maquette `scindee.html`) | Aucun état à part : un onglet vide dans une paire demande quoi mettre à côté |
| 2026-12-27 | Météo : Open-Meteo, sans clé ni compte | Données CC BY 4.0, citées ; gratuit pour un usage non commercial : à revoir si Hivora devient payant ou affiche de la publicité |
| 2026-12-28 | Extensions du Chrome Web Store, sans liste à nous ; Bitwarden aussi, au lieu de GitHub | Une liste choisie faisait « cheap » ; une seule source à entretenir. Conditions lues le 2026-12-28 (version du 27 janvier 2025) : § 1.2, produits « for use in connection with Google Chrome » ; § 3.3, aucun accès autrement que par l'interface de Google, ni automatisé, sans accord. Notre bouton d'ajout, le téléchargement direct et la recherche quotidienne de versions n'y sont pas autorisés. Décision à prendre |
| 2026-12-28 | Comptes Google visibles depuis un bouton, demandés à Google au clic | Demande de l'utilisateur ; aucune API publique ne les donne. Jamais vérifié avec un vrai compte |
| 2026-12-28 | Logo : une planète à anneau au lieu du chat, sur le même miel | Demande de l'utilisateur ; `logo.svg` et `assets/hivora.ico` vont ensemble |
| 2026-12-28 | Éditeur de PDF : PDF.js entier dans le programme (+7 Mo), signatures chiffrées par Hivora | Demande de l'utilisateur. Il ajoute par-dessus la page (texte, dessin, image, surligneur, signature, formulaires) et déplace les pages ; il ne réécrit pas le texte d'origine |
| 2026-12-27 | Un processus par site et non par onglet | Moins de lignes dans le gestionnaire des tâches et moins de mémoire |

## Prévoir Mac dès maintenant

- Le code propre à un système reste dans un module à part (`plateforme/windows.rs`, plus tard `plateforme/mac.rs`).
- Avant de valider une fonction, vérifier que WebKit a un équivalent, et noter ici les écarts.
- Pas de raccourci clavier ni de chemin écrit en dur pour Windows.
- À étudier sur Mac : bloqueur de pub (règles WebKit, pas de filtrage requête par requête), espaces séparés, mise en veille, signature et notarisation Apple.

## Version 1 (Windows)

1. [x] Fenêtre, onglets, barre d'adresse (détail ci-dessous)
2. [x] Favoris : étoile ou Ctrl+D, accueil, colonne, renommer, retirer, dossiers (un seul niveau). Ordre à la souris ou au clavier ; import depuis un navigateur de la famille de Chrome. Pas encore : ordre des dossiers, import depuis Firefox
3. [x] Bloqueur de pub et de traqueurs : EasyList, EasyPrivacy, Liste FR ; compteur, arrêt par site, bilan du jour
4. [x] Espaces séparés : connexions, onglets, favoris et historique propres à chacun ; couleur et raccourcis au choix ; ajouter, renommer, supprimer. Pas encore : déplacer un onglet d'un espace à l'autre, ordre des raccourcis à la souris
5. [x] Onglets en veille (6 vrais sites cachés : 873 Mo, 505 Mo allégés, 476 Mo figés, environ 200 Mo avec 5 fermés)
6. [x] Historique, téléchargements et menu, dans un volet
7. [x] Groupes d'onglets : Maj+clic ou Ctrl+clic pour en choisir plusieurs, clic droit pour grouper ; nom, couleur, repli. Onglets et groupes se déplacent à la souris ou au clavier. Ligne de repos pour les onglets oubliés
8. [x] Onglets et groupes retrouvés au démarrage, dans chaque espace ; un site se recharge quand on y va. Pas encore : place dans la page et pages précédentes
9. [x] Réglages dans un volet : thème, teinte du sombre, place des onglets, démarrage, moteur de recherche ; bouton du thème sur l'accueil
10. [x] Profil (nom, couleur, photo) demandé au premier lancement sur toute la fenêtre ; accueil avec bonjour, recherche et quatre fonds animés
11. [x] Vue scindée : deux onglets côte à côte, largeur au choix, gardée au démarrage. Pas encore : glisser un onglet sur le bord, plus de deux pages
12. [x] Météo sur l'accueil : jusqu'à six villes, heures et jours à venir
13. [x] Droits des sites : tout refusé d'office, choix par site et par espace
14. [x] Protection contre l'empreinte, désactivée d'origine. À décider après essai : l'activer pour tous
15. [x] Cadenas : connexion, certificat, cookies ; données effacées par site ou pour tout l'espace. Pas encore : liste des cookies un par un, effacement à la fermeture
16. [x] Navigation privée : fenêtre à part (Ctrl+Maj+N), rien sur le disque
17. [x] Extensions : Chrome Web Store, ou un dossier du PC. Le puzzle ouvre un menu pour les ouvrir et les épingler. Pas encore : menus du clic droit et panneaux latéraux des extensions
18. [ ] Avant de publier : signer l'installateur. Fait : nouvelle version signalée dans les réglages, installateur Hivora (installe, met à jour, retire ; données gardées sauf demande), release préparée par étiquette, page « À propos » avec toutes les licences. Licence d'Hivora Browser : AGPL-3.0

### Étape 1 en détail

Compris :
- ouvrir, fermer, changer d'onglet ; titre du site ; `target="_blank"` ouvre un onglet ;
- précédent, suivant, recharger ;
- barre d'adresse : adresse ou recherche (DuckDuckGo par défaut, avec son résumé par IA, modifiable dans les réglages) ;
- raccourcis : Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+L, Ctrl+R ou F5, Alt+← et Alt+→, y compris quand le site a le focus ;
- page d'accueil et page d'erreur Hivora, thèmes clair et sombre, français et anglais ;
- plein écran des vidéos ;
- téléchargements : ceux du moteur, sans interface à nous.

Ajouté avec le nouveau design : onglets sur la ligne de titre ou sur le côté, icônes des sites, animations.

Ajouté ensuite : suggestions pendant la frappe (favoris, onglets ouverts, historique).

Limites connues : un site qui n'existe qu'en `http` doit être tapé avec `http://` ; les erreurs de certificat et les avertissements SmartScreen gardent la page du moteur (voulu : ils ne doivent jamais être masqués).

Reste à essayer à la main : les raccourcis clavier quand un site a le focus ; déplacer, étirer et ancrer la fenêtre à la souris. Le menu d'ancrage de Windows 11 au survol d'« Agrandir » n'est pas géré.

Terminée quand :
- les tests de `onglets.rs` et `adresse.rs` passent ;
- un essai automatique ouvre, change et ferme des onglets sur des pages locales ;
- un site de test ne peut ni lancer une commande, ni ouvrir une page interne ;
- les deux thèmes sont contrôlés sur captures.

## Plus tard

- [ ] Version Mac
- [ ] Autres fonctions à choisir

## Essai du moteur (`essais/moteur`)

`cargo run` dans ce dossier affiche les formats 4K et les protections vidéo du moteur. Avec `-- --quitter`, il écrit le résultat et se ferme.

Windows, 2026-12-27, WebView2 159, RTX 5080, écran 2560x1440 :
- réponses identiques à celles d'Edge 159 ;
- 4K 60 images/s annoncée fluide et décodée par la carte graphique en H.264, HEVC, VP9 et AV1 ;
- PlayReady 3000 (protection matérielle) disponible ;
- HDCP 2.2 refusé par l'affichage de ce PC, dans Edge aussi.

Non testé : lecture réelle sur Netflix ou un autre service ; Mac.
