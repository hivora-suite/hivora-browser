# Architecture

État : les étapes 1 à 10 sont faites.

## Principe

Une fenêtre contient plusieurs vues web séparées :
- **la barre** : notre interface (onglets, adresse), en HTML, CSS et JS simples, sans framework ni étape de build ;
- **une vue par onglet** : le site, sans aucun accès à nos commandes.

L'interface occupe toute la fenêtre et le site est posé par-dessus. L'accueil et les erreurs sont dessinés par l'interface : aucune page à nous n'est chargée dans un onglet.

La fenêtre n'a pas de barre de titre : l'interface la remplace (déplacer, agrandir, fermer). Sous Windows, le reste du cadre est conservé (`plateforme/windows.rs`, `retirer_titre`).

Rust garde tout l'état. La barre envoie des actions et affiche l'état reçu.

## Fichiers prévus

| Où | Rôle | Étape |
|---|---|---|
| `src/main.rs` | Démarrage, boucle d'événements | 1 |
| `src/fenetre.rs` | Fenêtre, position des vues, création et fermeture des onglets | 1 |
| `src/installation.rs`, `ui/installateur.*` | Le programme est son propre installateur : nommé « …Setup… » il s'installe, met à jour, et `--desinstaller` le retire ; `/S` sans fenêtre | 18 |
| `src/maj.rs` | Nouvelle version d'Hivora : la dernière release GitHub ; garde sa réponse dans `maj.json` | 18 |
| `src/onglets.rs` | Liste des onglets et onglet actif ; logique pure, testée | 1 |
| `src/adresse.rs` | Texte saisi → adresse ou recherche ; logique pure, testée | 1 |
| `src/commandes.rs` | Actions acceptées de la barre | 1 |
| `src/plateforme/` | Tout ce qui est propre à un système : `windows.rs`, plus tard `mac.rs` | 1 |
| `src/reglages.rs` | Réglages, dans `reglages.json` (thème, place des onglets, démarrage, moteur de recherche, sites sans blocage) | 1 |
| `build.rs`, `assets/hivora.ico` | Icône du programme, tirée de `ui/logo.svg` | 1 |
| `ui/` | Barre, page d'accueil, page d'erreur, textes fr/en | 1 |
| `src/favoris.rs` | Favoris, dans `favoris.json` | 2 |
| `src/historique.rs` | Historique, dans `historique.jsonl` : 90 jours, 20 000 visites au plus | 2 |
| `src/telechargements.rs` | Téléchargements en cours et passés, dans `telechargements.json` | 2 |
| `src/fichiers.rs` | Écriture sûre des petits fichiers | 2 |
| `src/blocage.rs` | Bloqueur : décide, et donne ce qu'il faut cacher | 3 |
| `src/listes.rs` | Listes de filtres : téléchargement et préparation, en arrière-plan | 3 |
| `src/bilan.rs` | Nombre de blocages du jour | 3 |
| `src/espaces.rs` | Espaces séparés, dans `espaces.json` | 4 |
| `src/session.rs` | Onglets et groupes retrouvés au démarrage, dans `session.json` | 8 |
| `src/profil.rs` | Nom, couleur, photo et fond de l'accueil, dans `profil.json` | 10 |
| `ui/accueil.js`, `ui/fonds.js` | Accueil, bienvenue et profil ; les fonds animés | 10 |
| `ui/panneaux.js`, `ui/panneau.html` | Panneaux de l'étoile, de l'espace et du clic droit, dans leur fenêtre | 2 |
| `src/meteo.rs`, `ui/meteo.js` | Météo de l'accueil : villes et prévisions dans `meteo.json` ; cartes et bulle | 12 |
| `src/veille.rs` | Mise en veille des onglets : quand figer, quand fermer | 5 |

## Règles

1. **Un site ne peut jamais lancer une commande.** Seule la barre a un canal vers Rust, et son adresse est vérifiée à chaque message. Les vues des sites n'ont pas de canal.
2. **Un site ne peut pas ouvrir nos pages internes**, ni une adresse `file:` ou `javascript:` par la barre.
3. **SmartScreen reste actif** (protection contre le phishing). `wry` le coupe par défaut : il faut le remettre. Réglage pour le désactiver plus tard.
4. **Aucune télémétrie.** Toute connexion faite par le navigateur lui-même est listée dans ce fichier. Aujourd'hui : la météo (`api.open-meteo.com` et `geocoding-api.open-meteo.com`), seulement si une ville est cherchée ou choisie : une demande pour toutes les villes, quand l'accueil est affiché, une par demi-heure au plus (deux minutes après un échec) ; le service reçoit les villes et l'adresse IP, sans compte ni cookie. Et les listes de filtres (`easylist.to` et `easylist-downloads.adblockplus.org`), au premier lancement puis une fois par jour. Leurs serveurs voient l'adresse IP, jamais les sites visités. S'y ajoutent la recherche d'une nouvelle version d'Hivora (`maj.rs` : `api.github.com`, toutes les six heures, une par minute au plus à la demande, désactivable ; rien n'est téléchargé), les extensions (Chrome Web Store, plus bas) et les comptes Google, demandés à `accounts.google.com` quand on ouvre leur menu.
5. **Autorisations** (`droits.rs`, `brancher_droits`) : caméra, micro, position, notifications, presse-papiers… tout est refusé d'office, sans question. Un droit se donne par site exact (protocole, nom, port) et par espace, dans `droits.json` ; le moteur ne retient rien. Un cadre d'un autre site dépend de la page qui le contient. Retirer un droit recharge les pages du site. Pas couvert : le partage d'écran, où le moteur demande quoi montrer.
6. Le code hors de `plateforme/` compile sans appel propre à Windows.

## Comment chaque fonction marchera

| Fonction | Windows (WebView2) | Mac (WebKit) |
|---|---|---|
| Bloqueur de pub | Fait : chaque requête passe par `brancher_blocage` et le moteur `adblock` de Brave (MPL-2.0) ; emplacements cachés par une feuille de style ajoutée à la page | Listes converties en règles WebKit : travail à part, `wry` ne le fait pas |
| Espaces séparés | Un profil par espace (`with_profile_name`) | Un stockage par espace (`with_data_store_identifier`, macOS 14 ou plus) |
| Veille | Suspension (`TrySuspend`), puis fermeture et rechargement au retour | Fermeture et rechargement au retour |

Panneaux (étoile, espace, clic droit) : un site est toujours dessiné par-dessus l'interface, ils ont donc leur propre petite fenêtre, sans cadre et transparente autour. L'interface l'ouvre avec `window.open` (`/panneau`) peu après le démarrage : même origine et même processus, elle la remplit directement (`ui/panneaux.js`). Rust ne fait que la placer, la montrer et la cacher. Elle se ferme quand elle perd le clavier.

Processus : un par site et non par onglet (`--process-per-site`) ; deux sites différents restent séparés, et chaque espace a les siens. Avec huit onglets sur quatre sites : 10 processus au lieu de 14, 673 Mo au lieu de 886. En contrepartie, une page qui plante ou qui rame touche les autres onglets du même site.

Veille : mémoire réduite par le moteur après 30 secondes caché (la page continue de vivre), figé après 3 minutes sans visite (rien n'est perdu), fermé après 30 minutes et rechargé au même endroit au retour. Jamais figé s'il joue du son ou télécharge ; jamais fermé s'il contient un texte commencé (dans la page elle-même, pas dans ses cadres). Un groupe peut être endormi ou réveillé à la demande, avec les mêmes protections ; ce qui est affiché reste éveillé. Limites : un onglet figé ne reçoit plus rien (messages, notifications) ; un onglet fermé perd ses pages précédentes.

Son des onglets : le moteur dit quand une page joue du son ; l'onglet montre alors « pause » et « couper le son » (`brancher_son`, `pause.js`). La pause vise les vidéos et sons de la page et de ses cadres directs ; pas le son fabriqué par le code d'une page (jeux, synthétiseurs), qu'on peut seulement couper. Une vidéo muette n'a pas ces boutons.

## Bloqueur : ce qu'il ne fait pas

- Pubs dans les vidéos : celles de YouTube sont retirées par `youtube.js`, avant que le lecteur lise leur programme ; YouTube peut changer ses noms et le rendre inutile (à revoir alors). Pas les autres sites, dont Twitch, ni les passages sponsorisés dans la vidéo elle-même.
- Emplacements ajoutés par la page longtemps après son chargement ; règles avancées des listes (scripts, sélecteurs procéduraux).
- Fenêtres de connexion : jamais filtrées.

Licences des composants : `ui/licences.txt`, refait par `node essais/licences.mjs` quand une dépendance change (un test Rust le rappelle) ; les textes absents des paquets sont dans `assets/licences`.

Les listes ne sont pas distribuées avec le programme (licences GPL ou CC BY-SA) : elles viennent de leurs auteurs.

## Vérifier

- `cargo test -- --ignored` : le vrai téléchargement des listes et le vrai service météo.

- `cargo test` : logique et règles de sécurité.
- `outils/release.ps1 -Sortie <dossier>` fabrique l'installateur (tout compris, sans « Visual C++ Redistributable ») ; `node essais/installation.mjs <exe de débogage>` l'essaie dans un dossier et une clé de registre à part (`HIVORA_INSTALLATION`, débogage seulement)
- `cargo build`, puis `node essais/navigation.mjs <hivora-browser.exe> [captures]` : le vrai navigateur, sur des pages locales (Node 22 ou plus, environ 40 s). Ajouter `veille`, `espaces`, `groupes`, `session`, `reglages`, `profil`, `scindee`, `meteo`, `repos`, `suggestions`, `droits`, `empreinte`, `donnees`, `favoris`, `privee`, `extensions`, `connexion` ou `pdf` en dernier pour les autres suites ; les sept peuvent tourner ensemble. Aucune ne doit s'entendre : le son est coupé, sauf dans `veille`, qui joue 10 Hz très faible (muet, le moteur ne verrait plus le son).

## Données

- Windows : `%LOCALAPPDATA%\Hivora Browser`. Jamais dans le kDrive.
- `Profiles\<espace>` : favoris, historique, autorisations et comptes ajoutés de chaque espace (`personnel` pour celui d'origine), à ouvrir depuis les réglages. À la racine, ce qui est commun. `EBWebView` est au moteur : cookies et connexions y restent, dans son propre rangement. Les fichiers d'avant `Profiles` sont copiés au démarrage, puis retirés (`migrer`).
- Accès rapide : les favoris hors dossier dont `montre` est vrai. Supprimer un dossier en sort ses favoris, sans les retirer. Groupes (`src/onglets.rs`) : les onglets d'un groupe se suivent toujours dans la liste ; un groupe vide disparaît.
- Un site neuf reste visible mais derrière l'interface (`attentes`) : le moteur le dessine sans qu'on le voie vide. Au premier contenu dessiné (`Page.lifecycleEvent`), l'interface finit sa transition puis envoie `MontrerSite`. Au plus 5 s, et tout de suite si le site demande un mot de passe.
- Empreinte (`empreinte.rs`, `empreinte.js`), au choix dans les réglages : un script lancé avant chaque page et chaque cadre modifie très peu les images relues, le son fabriqué, la carte graphique, le processeur et la mémoire. Toujours pareil pour un site (dans un espace) jusqu'à la fermeture, différent ailleurs. Coupé avec le bouclier. Mesuré : environ 1 ms par page, rien quand elle est désactivée. Pas couverts : les « workers », les polices, la taille de l'écran ; un site qui cherche peut la repérer.
- Extensions (`extensions.rs`) : copiées dans `extensions/<date>/`, décrites dans `extensions.json`, posées par le moteur dans le profil de chaque espace à sa première page. Une clé ajoutée au manifeste fixe leur identité : sans elle, une mise à jour perdrait leurs données. Une mise à jour prend un dossier neuf, car le moteur retire une extension dont les fichiers changent ; l'ancien part quand plus aucun espace ne s'en sert.
  - L'interface a son propre profil (`interface`) : une extension agit sur toutes les pages du sien, et pourrait sinon commander le navigateur. Ne jamais y poser d'extension, ni utiliser cette vue pour les données d'un espace.
  - Leur fenêtre est une vue du profil de l'espace. Pour le moteur, chaque vue est une fenêtre à part : `extensions.js` leur donne la page affichée et ouvre leurs liens dans un onglet.
  - Elles viennent du Chrome Web Store (ou d'un dossier du PC). Le paquet n'est accepté que signé par la clé dont l'identifiant demandé est l'empreinte (`ouvrir_crx`), et garde cette identité. Une nouvelle version est cherchée une fois par jour pour les extensions actives : Google voit donc leurs identifiants. Sans nouveau droit, elle est posée au prochain démarrage ; sinon elle attend l'accord de la personne.
  - `extensions.js` passe aussi avant leur service de fond, dans notre copie (`hivora-fond.js`) : sans lui, il prend leur petite fenêtre pour la page affichée. Il rend aussi le vrai onglet créé (Dashlane attend la réponse du sien). Quand ce script change, `rafraichir` recopie au démarrage les extensions déjà là, comme pour une mise à jour.
  - Leur fenêtre prend la taille de leur page, 800 sur 600 au plus.
  - Vue gardienne (`gardiennes`) : vide, cachée, 1 pixel, une par espace qui a une extension active. Sans elle, le moteur arrête le profil avec sa dernière page alors que l'extension y travaille, et plus aucune page ne s'y charge.
  - Leurs pages (réglages, coffre) s'ouvrent dans un onglet, jamais dans une fenêtre du moteur : il plante si la vue qui l'a demandée se ferme. Un site ne peut pas en ouvrir une ; le moteur ne distingue pas un site du service de fond, dont la demande est donc ignorée quand un site la reçoit.
- Navigation privée : le programme relancé avec `--prive`, dans sa propre fenêtre. Ses vues sont dans le mode privé du moteur ; `fichiers.rs` garde en mémoire tout ce qui serait écrit, donc un nouveau fichier est protégé d'office, s'il passe par `lire` et `ecrire`. Exceptions voulues : favoris, effacement de l'historique, listes du bloqueur. Les espaces ne s'y changent pas. L'essai `privee` cherche des traces dans tous les fichiers du dossier de données.
- Favoris importés (`import.rs`) : Brave, Chrome, Edge, Vivaldi, Chromium et Opera, lus dans leurs fichiers seulement quand la personne le demande, jamais modifiés. Sous-dossiers mis à plat (« Cuisine › Desserts ») ; doublons laissés. Les essais ont leur propre dossier (`HIVORA_IMPORT`).
- Comptes Google (`chercher_les_comptes`, `ui/comptes.js`) : demandés à `accounts.google.com` seulement quand on ouvre le menu, par une page cachée dans le profil de l'espace, avec la requête de Chrome (non documentée). Rien n'est gardé, les cookies ne quittent pas le moteur. Les services ajoutés sont dans `comptes.json`, par espace ; hors Google, rien ne dit de façon sûre qui y est connecté.
- Retirer un service d'un espace (`comptes.rs`, `oublier_service`) : tous ses cookies et les données de ses sites connus. Pour Google, `/Logout` d'abord, puis la liste est redemandée ; tous ses comptes partent ensemble. Pour les autres, la session n'est pas fermée chez eux.
- PDF (`src/pdf.rs`, `assets/pdfjs`) : une page dont le type est `application/pdf` est relue par elle-même (`lire_pdf`, avec les cookies du site), puis l'onglet passe à PDF.js, servi par le protocole `hivora-pdf` sous un jeton au hasard. Sans jeton, ce protocole répond 404 ; aucun en-tête n'autorise un site à le lire. La barre garde l'adresse d'origine. Le PDF n'exécute aucun script. Un échec (plus de 100 Mo, PDF venu d'un formulaire, lien à usage unique) laisse l'afficheur du moteur.
- Signatures : cinq au plus (limite de PDF.js), dans `signatures.json`, chiffré, commun aux espaces. `src/pdf.js` remplace le `localStorage` où PDF.js les écrirait en clair.
- Enregistrer passe par un téléchargement : l'original n'est jamais remplacé. Des modifications non enregistrées retiennent une fois la fermeture de l'onglet ou d'Hivora, et la mise en veille.
- `hivora-browser.exe fichier.pdf` ouvre ce PDF (« Ouvrir avec ») ; `outils/ouvrir-avec.ps1` inscrit Hivora dans Windows pour les PDF (`-Retirer` le défait) ; le choix par défaut revient à la personne, dans les réglages de Windows. Mettre PDF.js à jour : voir `assets/pdfjs/LISEZMOI.md`.
- Fichiers de données (`fichiers.rs`) : chiffrés par Windows pour la personne connectée (DPAPI), sauf les listes du bloqueur, publiques. Ceux d'avant sont convertis au démarrage. Un fichier illisible (autre session, mot de passe de Windows réinitialisé de force) est mis de côté, jamais effacé. Protège d'un disque volé, d'une sauvegarde ou d'un autre compte ; pas d'un programme lancé dans la même session. Le moteur chiffre ses cookies de la même façon, mais pas son cache ni les données des sites : pour cela, BitLocker.
- La version finale retire les variables `WEBVIEW2_*` au démarrage : elles ouvriraient le moteur au débogage.
- La page des cookies de Google échoue si `play.google.com/log` est bloqué : seule exception du bloqueur (`pour_repondre`).
- Cadenas : `examiner` demande au moteur l'état de la connexion (`Security.visibleSecurityStateChanged`) et le nombre de cookies, seulement à l'ouverture du panneau. Le certificat complet s'ouvre dans la fenêtre de Windows, dans son propre fil.
- Données des sites : `oublier_site` pour le site affiché, `effacer_donnees` pour tout l'espace. Un espace sans page ouverte passe par une vue provisoire (`menage`).
- Droits d'un site : ce qui a été refusé est gardé sur l'onglet (`demandes`) jusqu'au changement de site.
- Suggestions (`suggestions.rs`, `ui/suggestions.js`) : classées sur place, rien n'est envoyé. La liste est dans la fenêtre des panneaux, montrée sans lui donner le clavier (`montrer_sans_clavier`) ; `essais/clavier.ps1` le vérifie auprès de Windows, car la page croit toujours l'avoir.
- Onglets fermés : gardés en mémoire seulement (50 gestes), par espace ; oubliés avec l'historique ou l'espace. Les pages précédentes et la vue scindée ne reviennent pas.
- Ligne de repos : `repos` et `vu` sur chaque onglet (`onglets.rs`), qui garde son rang dans la liste ; l'interface le dessine ailleurs et `zone` descend le site de 33 px. `tenir_les_veilles` range quand l'onglet affiché change. Jamais l'onglet affiché d'un espace, un groupe replié, ni la moitié d'une paire. Le temps où Hivora est fermé ne compte pas.
- Onglet figé d'un côté : un `Fixe` par espace dans `onglets.rs`, gardé au redémarrage. L'onglet actif s'affiche en face (`affichee`), Ctrl+Tab saute le figé, et il n'est mis ni en veille ni au repos. Tant qu'il existe, il passe avant les paires.
- Clic molette ou Ctrl+clic sur un lien : `liens.js` demande l'ouverture derrière (`ouvrir_derriere`) ; avec Maj, devant.
- Vue scindée : une `Paire` d'onglets voisins dans `onglets.rs`, qui en garde l'ordre et le groupe. `placer` pose les deux sites ; l'interface dessine derrière le tour, la séparation et ce qui n'est pas un site. Un clic dans la page d'à côté arrive par `Signal::Clavier`. Seul l'actif est montré en plein écran ou si la zone fait moins de 502 px.
- Volet à côté d'un site : le cadre du site glisse à chaque image de l'écran (`Glissement`), sa page garde sa plus grande largeur et n'est refaite qu'une fois. Coupé si Windows n'affiche pas les animations.
- Menus (clic droit, bouton de l'espace) : l'interface envoie les lignes et leur commande, `plateforme::menu` montre un menu du système (lui seul passe par-dessus un site), puis la commande choisie est exécutée.
- Thème : donné au moteur pour chaque vue (`mettre_theme`), qui le rend à l'interface et aux sites par `prefers-color-scheme`. Limite : si Windows est en clair et Hivora en sombre, le menu du clic droit reste clair.
- Profil : commun aux espaces, jamais envoyé. La photo est réduite à 256 pixels par l'interface. Tant que la bienvenue n'est pas passée (`fait`), aucun site ne se montre et les raccourcis clavier sont ignorés.
- Météo : les dessins bougent une dizaine de secondes, puis au survol et dans la bulle. En continu, six villes faisaient passer l'accueil de 8 à 20 % d'un cœur.
- Fonds : un seul canevas, 30 images par seconde au plus, arrêté quand l'accueil n'est pas affiché ou que la personne est dans un autre programme (11 % d'un cœur avant, 0 ensuite).
- Session : écrite 2 secondes après un changement, et en quittant. Une seule fenêtre la tient (`session.verrou`) ; une seconde, ouverte en même temps, part de l'accueil et ses onglets ne sont pas gardés. Au retour, seules les adresses web sont rouvertes.
- Espaces : Personnel garde le profil du moteur d'origine ; les autres en ont un à leur nom. Chacun a son dossier `Profiles\<id>`. Réglages, bloqueur et liste des téléchargements sont communs. Supprimer un espace efface son profil et son dossier, et coupe ses téléchargements en cours.
- `favoris.json` et `espaces.json` portent un numéro de version ; chaque changement de format a sa migration et son test. Un fichier abîmé est mis de côté, jamais effacé ; celui d'une version plus récente n'est pas touché.
- L'historique ajoute une ligne par visite, sans réécrire le fichier. SQLite seulement si ce volume devient lent.
- Effacer une période (`effacer_entre`, début compris, fin exclue) vide aussi celle du moteur, pas les cookies, et oublie les onglets fermés dont la page n'est plus dans l'historique. L'interface donne les débuts de période, à l'heure du PC.

## Téléchargements

Le moteur les fait et garde sa bulle, qui porte ses avertissements de sécurité ; nous les suivons. Fermer la vue d'un onglet couperait les siens : elle attend cachée (`en_sursis`).
