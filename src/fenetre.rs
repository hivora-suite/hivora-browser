//! La fenêtre : l'interface, et une vue web par onglet ouvert sur un site.

use std::borrow::Cow;
use std::cell::{OnceCell, RefCell};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::process;
use std::rc::Rc;
use std::time::{Duration, Instant};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde_json::json;
use tao::dpi::LogicalSize as TailleFenetre;
use tao::event_loop::{EventLoop, EventLoopProxy};
use tao::window::{Fullscreen, ResizeDirection, Window, WindowBuilder, WindowId};
use wry::dpi::{LogicalPosition, LogicalSize};
use wry::http::{Request, Response};
use wry::{
    NewWindowFeatures, NewWindowResponse, Rect, WebContext, WebView, WebViewBuilder,
    WebViewExtWindows,
};

use crate::Evenement;
use crate::adresse;
use crate::bilan::Bilan;
use crate::blocage::{self, Bloqueur, Page};
use crate::commandes::{self, Commande, Raccourci, Volet};
use crate::comptes::{self, Service};
use crate::droits::{Droits, origine};
use crate::empreinte::Empreinte;
use crate::espaces::{Espaces, PERSONNEL};
use crate::extensions::{self, Extension, Extensions, Suite};
use crate::favoris::{Favori, Favoris};
use crate::fichiers;
use crate::historique::{Historique, Visite};
use crate::import;
use crate::listes;
use crate::maj::{self, Maj};
use crate::meteo::{self, Meteo};
use crate::onglets::{Erreur, Id, Onglet, Onglets, Paire};
use crate::pdf::{self, Pdfs};
use crate::plateforme::{self, Fin, INTERFACE, PANNEAU, Signal};
use crate::profil::Profil;
use crate::reglages::Reglages;
use crate::session::Session;
use crate::suggestions::{Ouvert, proposer};
use crate::telechargements::{Suivi, Telechargements};
use crate::veille::{Delais, Geste, Veille};

/// Place prise par l'interface autour du site. Les mêmes valeurs sont dans `ui/style.css`.
const HAUT: f64 = 88.0;
const BANDE: f64 = 41.0;
/// La ligne de repos, quand elle sert.
const REPOS: f64 = 33.0;
/// La barre de gauche, si la personne la demande.
const RAIL: f64 = 60.0;
const COLONNE: f64 = 232.0;
const VOLET: f64 = 340.0;
/// Ce qu'une extension ouvre va dans un onglet, ses propres pages comprises (réglages, coffre). Jamais dans une
/// fenêtre du moteur : il plante si la vue qui l'a demandée se ferme aussitôt, ce que fait la petite fenêtre.
fn fenetre_d_extension(url: String, canal: &EventLoopProxy<Evenement>) -> NewWindowResponse {
    _ = canal.send_event(Evenement::LienExtension(url));
    NewWindowResponse::Deny
}

const GOOGLE: &str = "https://accounts.google.com/";
/// La demande que fait Chrome lui-même. Non documentée : l'interface accepte une réponse illisible.
const DEMANDER_LES_COMPTES: &str = r#"fetch("/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard", { method: "POST", body: " " }).then((r) => r.ok ? r.text() : "").catch(() => "").then((t) => window.ipc.postMessage(t))"#;
/// Prévient Google, pour que la session ne vaille plus nulle part. Sans réponse, on efface quand même.
const QUITTER_GOOGLE: &str = r#"fetch("/Logout", { mode: "no-cors", signal: AbortSignal.timeout(5000) }).catch(() => {}).then(() => window.ipc.postMessage(""))"#;

const STORE: &str = "https://chromewebstore.google.com/";
/// Ce que `store.js` demande d'ouvrir pour prévenir. Rien ne s'ouvre, et d'un autre site rien ne se passe.
const SIGNAL_STORE: &str = "https://chromewebstore.google.com/hivora-ajouter";

/// Ce que `liens.js` demande d'ouvrir, suivi de l'adresse. Un site qui l'imite n'ouvre rien de plus qu'avec un lien.
const SIGNAL_DERRIERE: &str = "https://hivora.invalid/derriere?u=";

/// La fenêtre d'une extension.
const EXTENSION: (f64, f64) = (400.0, 600.0);
/// Moins large que ça, le site laisse toute la place au volet.
const SITE_MIN: f64 = 240.0;
/// Deux sites côte à côte : le tour, où se voit celui qui est actif, et la séparation entre eux.
const TOUR: f64 = 5.0;
const SEPARATION: f64 = 12.0;
const TITRE_MAX: usize = 200;

/// Un site encore vide reste derrière l'interface, mais pas plus longtemps que ça.
const ATTENTE: Duration = Duration::from_secs(5);
/// Une page chargée sans rien à voir, ou une interface qui ne répond pas.
const ATTENTE_COURTE: Duration = Duration::from_millis(700);

/// Un volet qui s'ouvre ou se ferme. Même durée dans `ui/style.css` et `ui/app.js`.
const GLISSEMENT: Duration = Duration::from_millis(260);

/// x, y, largeur, hauteur.
type Place = [f64; 4];

#[derive(Clone, Copy)]
struct Glissement {
    de: Place,
    vers: Place,
    debut: Instant,
}

impl Glissement {
    /// Où en est le cadre ; `None` à l'arrivée.
    fn place(&self, maintenant: Instant) -> Option<Place> {
        let k = (maintenant - self.debut).as_secs_f64() / GLISSEMENT.as_secs_f64();
        let avance = 1.0 - (1.0 - k.min(1.0)).powi(3);
        (k < 1.0)
            .then(|| std::array::from_fn(|i| self.de[i] + (self.vers[i] - self.de[i]) * avance))
    }
}

type Resultat<T> = Result<T, Box<dyn std::error::Error>>;

/// Étoile, espace, clic droit : au-dessus du site. L'interface en ouvre la page et la dessine.
struct Panneau {
    vue: OnceCell<WebView>,
    fenetre: Window,
}

impl Panneau {
    fn ouvrir(&self, url: &str, ouvrante: &NewWindowFeatures) -> NewWindowResponse {
        if url != PANNEAU || self.vue.get().is_some() {
            return NewWindowResponse::Deny;
        }
        let vue = plateforme::vue_liee(ouvrante)
            .with_custom_protocol("hivora".into(), |_, demande| servir(&demande))
            .with_navigation_handler(|url| url == PANNEAU)
            .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
            .with_transparent(true)
            .with_visible(false)
            .with_focused(false)
            .with_devtools(cfg!(debug_assertions))
            .build(&self.fenetre);
        match vue.and_then(|v| {
            plateforme::brancher_raccourcis(&v, Box::new(|_| ()))?;
            Ok(v)
        }) {
            Ok(vue) => NewWindowResponse::Create {
                webview: self.vue.get_or_init(|| vue).webview(),
            },
            Err(e) => {
                eprintln!("panneau : {e}");
                NewWindowResponse::Deny
            }
        }
    }
}

pub struct Navigateur {
    // Les vues avant la fenêtre : elles doivent disparaître les premières.
    vues: HashMap<Id, WebView>,
    interface: WebView,
    panneau: Rc<Panneau>,
    contexte: WebContext,
    fenetre: Window,
    onglets: Onglets,
    canal: EventLoopProxy<Evenement>,
    reglages: Reglages,
    /// Tant que la bienvenue n'est pas passée, elle occupe la fenêtre : aucun site ne se montre.
    profil: Profil,
    meteo: Meteo,
    favoris: Favoris,
    /// Ceux de l'espace affiché.
    droits: Droits,
    empreinte: Empreinte,
    /// Celui du dernier site examiné.
    certificat: Vec<u8>,
    /// Une vue sans page, le temps d'effacer les données d'un espace qui n'en a pas d'autre.
    menage: Option<WebView>,
    /// Une vue vide et cachée par espace où une extension est active. Sans elle, le moteur arrête le profil
    /// avec sa dernière page alors que l'extension y travaille, et plus aucune page ne s'y charge.
    gardiennes: HashMap<String, WebView>,
    /// Cachée, le temps de demander à Google les comptes connectés.
    comptes: Option<WebView>,
    /// Cette page doit d'abord déconnecter l'espace.
    quitte_google: bool,
    extensions: Extensions,
    /// Prête, mais pas encore acceptée.
    proposee: Option<Extension>,
    /// Les mises à jour qui poseront leur question ensuite.
    a_proposer: Vec<Extension>,
    /// Les espaces dont les extensions sont comme il faut.
    accordes: HashSet<String>,
    /// La petite fenêtre des extensions, et celle qui l'occupe.
    fenetre_extension: Window,
    ouverte: Option<(String, WebView)>,
    /// Le clic qui la ferme arrive aussi à son bouton.
    fermee: Option<(String, Instant)>,
    /// Le script posé dans chaque vue, et de quoi l'enlever.
    scripts: HashMap<Id, (String, String)>,
    /// Les cadres de chaque vue, pour sa pause.
    cadres: HashMap<Id, Rc<plateforme::Cadres>>,
    bloqueur: Rc<Bloqueur>,
    pages: HashMap<Id, Rc<Page>>,
    /// Les sites qui n'ont encore rien dessiné, et quand les montrer quand même.
    attentes: HashMap<Id, Instant>,
    bilan: Bilan,
    espaces: Espaces,
    session: Session,
    telechargements: Telechargements,
    operations: Rc<plateforme::Operations>,
    /// Onglets fermés dont un téléchargement continue : fermer la vue le couperait.
    en_sursis: HashMap<Id, WebView>,
    /// Les onglets ouverts qu'on ne regarde pas.
    veilles: HashMap<Id, Veille>,
    delais: Delais,
    prochaine_ronde: Instant,
    /// Ce qui était à l'écran au dernier contrôle.
    regardes: Vec<Id>,
    /// Où remettre une page fermée par la veille, une fois rechargée.
    a_defiler: HashMap<Id, f64>,
    volet: Option<Volet>,
    /// Où sont les sites affichés, et si un volet est ouvert à côté.
    posees: RefCell<HashMap<Id, (bool, Place)>>,
    glissements: RefCell<HashMap<Id, Glissement>>,
    /// La personne a vu qu'un téléchargement est en cours et veut quitter quand même.
    prevenue: bool,
    maj: Maj,
    pdfs: Pdfs,
    plein_ecran: bool,
    quitter: bool,
}

impl Navigateur {
    pub fn nouveau(boucle: &EventLoop<Evenement>) -> Resultat<Self> {
        let fenetre = plateforme::habiller(WindowBuilder::new())
            .with_title("Hivora Browser")
            .with_inner_size(TailleFenetre::new(1280.0, 820.0))
            .with_min_inner_size(TailleFenetre::new(560.0, 360.0))
            .build(boucle)?;
        plateforme::retirer_titre(&fenetre)?;
        let canal = boucle.create_proxy();
        let mut contexte = WebContext::new(Some(plateforme::dossier_donnees()));

        let panneau = Rc::new(Panneau {
            vue: OnceCell::new(),
            fenetre: plateforme::fenetre_flottante(boucle, &fenetre)?,
        });

        let fenetre_extension = plateforme::fenetre_extension(boucle, &fenetre)?;

        let (vers, flottant) = (canal.clone(), panneau.clone());
        let interface = plateforme::regler(WebViewBuilder::new_with_web_context(&mut contexte));
        let interface = plateforme::dans_son_profil(interface)
            .with_custom_protocol("hivora".into(), |_, demande| servir(&demande))
            .with_ipc_handler(move |message: Request<String>| {
                if let Some(c) = commandes::accepter(&message.uri().to_string(), message.body()) {
                    let _ = vers.send_event(Evenement::Commande(c));
                }
            })
            .with_navigation_handler(|url| url == INTERFACE)
            .with_new_window_req_handler(move |url, o| flottant.ouvrir(&url, &o))
            .with_devtools(cfg!(debug_assertions))
            .with_url(INTERFACE)
            .build_as_child(&fenetre)?;
        let vers = canal.clone();
        plateforme::brancher_raccourcis(
            &interface,
            Box::new(move |r| _ = vers.send_event(Evenement::Raccourci(r))),
        )?;

        let reglages = Reglages::lire(&plateforme::dossier_donnees());
        plateforme::mettre_theme_fenetre(&fenetre, reglages.theme);
        signaler_echec(plateforme::mettre_theme(&interface, reglages.theme));
        let bloqueur = Rc::new(Bloqueur::default());
        bloqueur.exclure(reglages.sans_blocage.clone());
        let pret = listes::deja_pret().is_some_and(|m| bloqueur.charger(&m));
        let vers = canal.clone();
        if !fichiers::prive() {
            let vers = canal.clone();
            extensions::suivre(move || _ = vers.send_event(Evenement::Verifier));
        }
        listes::suivre(!pret, move |m| _ = vers.send_event(Evenement::Filtres(m)));

        let espaces = Espaces::lire(plateforme::dossier_donnees());
        for e in espaces.liste() {
            if let Err(e) = Historique::ouvrir(espaces.dossier(&e.id), maintenant()) {
                eprintln!("historique : {e}");
            }
        }
        let mut onglets = Onglets::dans(espaces.actif());
        let (session, contenu) = if fichiers::prive() {
            Default::default()
        } else {
            Session::ouvrir(plateforme::dossier_donnees())
        };
        if session.tenue() {
            let racine = plateforme::dossier_donnees();
            let dossiers = espaces.liste().iter().map(|e| espaces.dossier(&e.id));
            for d in dossiers.chain([racine]).filter(|d| d.is_dir()) {
                signaler_echec(fichiers::proteger(&d));
            }
        }
        if !reglages.accueil {
            onglets.reprendre(contenu, |e| espaces.existe(e));
            onglets.reveiller(maintenant());
        }
        if onglets.liste().is_empty() {
            onglets.ouvrir(true);
        }
        let navigateur = Self {
            vues: HashMap::new(),
            interface,
            panneau,
            contexte,
            fenetre,
            onglets,
            canal,
            reglages,
            profil: Profil::lire(&plateforme::dossier_donnees()),
            meteo: Meteo::lire(plateforme::dossier_donnees()),
            favoris: Favoris::lire(&espaces.dossier(espaces.actif())),
            droits: Droits::lire(&espaces.dossier(espaces.actif())),
            empreinte: Empreinte::nouvelle(),
            certificat: Vec::new(),
            menage: None,
            gardiennes: HashMap::new(),
            comptes: None,
            quitte_google: false,
            extensions: Extensions::lire(plateforme::dossier_donnees()),
            proposee: None,
            a_proposer: Vec::new(),
            accordes: HashSet::new(),
            fenetre_extension,
            ouverte: None,
            fermee: None,
            scripts: HashMap::new(),
            cadres: HashMap::new(),
            bloqueur,
            pages: HashMap::new(),
            attentes: HashMap::new(),
            bilan: Bilan::lire(plateforme::dossier_donnees()),
            espaces,
            session,
            telechargements: Telechargements::nouveau(plateforme::dossier_donnees()),
            operations: Rc::new(plateforme::Operations::depuis(millisecondes())),
            en_sursis: HashMap::new(),
            veilles: HashMap::new(),
            delais: plateforme::delais_de_veille(),
            prochaine_ronde: Instant::now(),
            regardes: Vec::new(),
            a_defiler: HashMap::new(),
            volet: None,
            posees: RefCell::default(),
            glissements: RefCell::default(),
            prevenue: false,
            maj: Maj::lire(plateforme::dossier_donnees()),
            pdfs: Pdfs::nouveau(plateforme::dossier_donnees()),
            plein_ecran: false,
            quitter: false,
        };
        navigateur.placer();
        Ok(navigateur)
    }

    pub fn est_la_fenetre(&self, id: WindowId) -> bool {
        id == self.fenetre.id()
    }

    pub fn est_l_extension(&self, id: WindowId) -> bool {
        id == self.fenetre_extension.id()
    }

    /// Le dernier onglet est fermé, ou la croix a été cliquée.
    pub fn est_fini(&self) -> bool {
        self.quitter || self.onglets.est_vide()
    }

    /// Quitter coupe les téléchargements : la première demande les montre, la seconde quitte.
    pub fn demander_a_quitter(&mut self) {
        let modifies = self.pdfs.modifies();
        if let Some(id) = modifies.into_iter().find(|id| self.pdfs.a_prevenir(*id)) {
            return self.prevenir_du_pdf(id);
        }
        if self.telechargements.nombre_en_cours() == 0 || self.prevenue {
            self.quitter = true;
            return;
        }
        self.prevenue = true;
        self.ouvrir_volet(Some(Volet::Telechargements));
        self.actualiser();
    }

    fn ouvrir_volet(&mut self, volet: Option<Volet>) {
        self.volet = volet;
        self.placer();
        match volet {
            None => {
                self.prevenue = false;
                self.donner_clavier();
            }
            Some(v) => {
                noter(Some(self.interface.focus()));
                if v == Volet::Telechargements {
                    self.montrer_telechargements();
                }
            }
        }
    }

    fn montrer_telechargements(&self) {
        if self.volet != Some(Volet::Telechargements) {
            return;
        }
        let liste: Vec<_> = self
            .telechargements
            .liste()
            .into_iter()
            .map(|t| {
                json!({
                    "id": t.id,
                    "nom": t.chemin.file_name().map(|n| n.to_string_lossy()),
                    "site": blocage::site(&t.adresse),
                    "etat": t.etat,
                    "recus": t.recus,
                    "total": t.total,
                    "present": t.chemin.exists(),
                })
            })
            .collect();
        noter(Some(self.interface.evaluate_script(&format!(
            "afficherTelechargements({})",
            json!(liste)
        ))));
    }

    /// Celui de l'espace affiché.
    fn historique(&self) -> Historique {
        Historique::dans(self.espaces.dossier(self.espaces.actif()))
    }

    /// Les onglets de l'espace quitté restent ouverts, et s'endorment comme les autres.
    fn changer_d_espace(&mut self, id: &str) {
        if !self.espaces.existe(id) || self.espaces.actif() == id {
            return;
        }
        signaler_echec(self.espaces.activer(id));
        self.onglets.changer_d_espace(id);
        if self.onglets.liste().is_empty() {
            self.onglets.ouvrir(true);
        }
        self.favoris = Favoris::lire(&self.espaces.dossier(id));
        self.droits = Droits::lire(&self.espaces.dossier(id));
        self.montrer_favoris();
        self.changer_d_onglet();
        self.montrer_extensions(None);
        self.montrer_icones();
    }

    /// L'interface ne garde que les icônes des onglets qu'elle montre.
    fn montrer_icones(&self) {
        self.actualiser(); // elle doit connaître ces onglets
        for o in self.onglets.liste() {
            if !o.icone.is_empty() {
                self.montrer_icone(o.id, &o.icone);
            }
        }
    }

    fn montrer_icone(&self, id: Id, image: &str) {
        noter(Some(self.interface.evaluate_script(&format!(
            "iconeDuSite({id}, {})",
            json!(image)
        ))));
    }

    /// Avec ses onglets, ses connexions, ses favoris et son historique.
    fn supprimer_espace(&mut self, id: &str) {
        if id == PERSONNEL || !self.espaces.existe(id) {
            return;
        }
        if self.espaces.actif() == id {
            self.changer_d_espace(PERSONNEL);
        }
        let onglets: Vec<Id> = self.onglets.de_l_espace(id).iter().map(|o| o.id).collect();
        let mut vues: Vec<WebView> = Vec::new();
        for onglet in onglets {
            self.onglets.fermer(onglet);
            vues.extend(self.vues.remove(&onglet));
            self.pages.remove(&onglet);
            self.veilles.remove(&onglet);
            self.a_defiler.remove(&onglet);
        }
        vues.extend(self.gardiennes.remove(id));
        self.onglets.oublier_les_fermes(id, |_| false);
        // Seule une vue du profil peut l'effacer.
        if vues.is_empty() {
            let vue = plateforme::regler(WebViewBuilder::new_with_web_context(&mut self.contexte));
            match plateforme::dans_le_profil(vue, id)
                .with_visible(false)
                .with_focused(false)
                .build_as_child(&self.fenetre)
            {
                Ok(vue) => vues.push(vue),
                Err(e) => eprintln!("espaces : {e}"),
            }
        }
        if let Some(vue) = vues.first() {
            signaler_echec(plateforme::supprimer_profil(vue));
        }
        signaler_echec(self.espaces.supprimer(id));
    }

    /// Une page compte une fois chargée, ou quand elle change d'adresse et de titre sans se recharger.
    /// Ses modifications ne sont pas enregistrées : l'éditeur le dit, et la fermeture attend un second clic.
    fn prevenir_du_pdf(&mut self, id: Id) {
        if let Some(o) = self.onglets.trouver(id).map(|o| o.espace.clone())
            && o != self.espaces.actif()
        {
            self.commander(Commande::ChangerEspace { id: o });
        }
        self.onglets.activer(id);
        self.changer_d_onglet();
        self.actualiser();
        noter(
            self.vues
                .get(&id)
                .map(|v| v.evaluate_script("hivoraPrevenir()")),
        );
    }

    /// Un PDF du PC, dans un onglet neuf. Le reste est ignoré.
    pub fn ouvrir_pdf(&mut self, chemin: &Path) {
        let pdf = chemin
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
        let entier = std::path::absolute(chemin)
            .ok()
            .filter(|c| pdf && c.is_file());
        if let Some(url) = entier.and_then(|c| url::Url::from_file_path(c).ok()) {
            let id = self.onglets.ouvrir(false);
            self.aller(id, url.into());
            self.changer_d_onglet();
            self.actualiser();
        }
    }

    /// L'afficheur du moteur ne sait pas modifier : l'éditeur prend sa place, dans le même onglet.
    fn chercher_un_pdf(&mut self, id: Id) {
        let Some(vue) = self.vues.get(&id) else {
            return;
        };
        let url = vue.url().unwrap_or_default();
        let vers = self.canal.clone();
        let fichier = url::Url::parse(&url).ok().filter(|u| u.scheme() == "file");
        if let Some(chemin) = fichier.and_then(|u| u.to_file_path().ok()) {
            let petit = std::fs::metadata(&chemin).is_ok_and(|m| m.len() <= pdf::TAILLE_MAX as u64);
            if let Some(octets) = petit.then(|| std::fs::read(chemin).ok()).flatten()
                && octets.windows(5).take(1024).any(|o| o == b"%PDF-")
            {
                _ = vers.send_event(Evenement::Pdf(id, url, octets));
            }
        } else if adresse::est_web(&url) && self.pdfs.origine(&url).is_none() {
            signaler_echec(plateforme::lire_pdf(vue, move |octets| {
                _ = vers.send_event(Evenement::Pdf(id, url.clone(), octets))
            }));
        }
    }

    fn noter_visite(&mut self, id: Id) {
        let Some(o) = self.onglets.trouver(id) else {
            return;
        };
        let page = o.adresse.split('#').next().unwrap_or_default();
        if o.charge || o.erreur.is_some() || page.is_empty() || o.notee == page {
            return;
        }
        o.notee = page.into();
        let historique = Historique::dans(self.espaces.dossier(&o.espace));
        signaler_echec(historique.ajouter(&Visite {
            quand: maintenant(),
            adresse: page.into(),
            titre: if o.titre.is_empty() { page } else { &o.titre }.into(),
        }));
        if self.volet == Some(Volet::Historique) {
            noter(Some(self.interface.evaluate_script("chercherVisites()")));
        }
    }

    /// Endort les onglets oubliés et garde la session. Rend le moment du prochain contrôle, s'il en faut un.
    pub fn ronde(&mut self) -> Option<Instant> {
        let maintenant = Instant::now();
        if maintenant >= self.prochaine_ronde {
            self.prochaine_ronde = maintenant + self.delais.ronde;
            let gestes: Vec<_> = self
                .veilles
                .iter()
                .filter(|(id, _)| !self.telechargements.occupe(**id))
                .map(|(id, v)| (*id, v.geste(maintenant, &self.delais)))
                .collect();
            for (id, geste) in gestes {
                match geste {
                    Geste::Rien => {}
                    Geste::Alleger => {
                        if let (Some(vue), Some(v)) =
                            (self.vues.get(&id), self.veilles.get_mut(&id))
                        {
                            v.allegee = true;
                            signaler_echec(plateforme::alleger(vue, true));
                        }
                    }
                    Geste::Figer => {
                        if let Some(vue) = self.vues.get(&id) {
                            let vers = self.canal.clone();
                            signaler_echec(plateforme::figer(vue, move |s| {
                                _ = vers.send_event(Evenement::Moteur(id, s))
                            }));
                        }
                    }
                    Geste::Fermer { defilement } => {
                        self.vues.remove(&id);
                        self.pdfs.oublier(id); // relu au retour
                        self.pages.remove(&id);
                        self.veilles.remove(&id);
                        self.a_defiler.insert(id, defilement);
                    }
                }
            }
        }
        let avant = self.attentes.len();
        self.attentes.retain(|_, fin| maintenant < *fin);
        if self.attentes.len() < avant {
            self.actualiser();
        }
        if self.session.prevue().is_some_and(|p| maintenant >= p) {
            signaler_echec(self.session.ecrire(self.onglets.garder()));
        }
        let veille = (!self.veilles.is_empty()).then_some(self.prochaine_ronde);
        veille
            .into_iter()
            .chain(self.session.prevue())
            .chain(self.attentes.values().copied())
            .min()
    }

    /// L'onglet actif, et celui d'à côté.
    fn regardes(&self) -> Vec<Id> {
        let actif = self.id_actif();
        let autre = self.onglets.affichee().map(|p| p.autre(actif));
        [actif].into_iter().chain(autre).collect()
    }

    /// Les onglets regardés se réveillent ; les autres commencent à compter.
    fn tenir_les_veilles(&mut self) {
        let regardes = self.regardes();
        // Seulement en changeant d'onglet : rien ne bouge pendant qu'on lit.
        if regardes != self.regardes {
            let avant = std::mem::replace(&mut self.regardes, regardes.clone());
            self.onglets.quitter(&avant, maintenant());
            self.onglets.regarder(&regardes, maintenant());
            let delai = self.delais.reposer.as_secs();
            self.onglets.ranger(maintenant(), delai);
        }
        for id in &regardes {
            if self.veilles.get(id).is_some_and(|v| v.allegee)
                && let Some(vue) = self.vues.get(id)
            {
                signaler_echec(plateforme::alleger(vue, false));
            }
        }
        self.veilles
            .retain(|id, _| !regardes.contains(id) && self.vues.contains_key(id));
        for id in self.vues.keys().filter(|id| !regardes.contains(id)) {
            self.veilles
                .entry(*id)
                .or_insert_with(|| Veille::depuis(Instant::now()));
        }
        for id in regardes {
            let Some(o) = self.onglets.trouver(id) else {
                continue;
            };
            o.veille = false;
            if o.montre_le_site() && !self.vues.contains_key(&id) {
                // Une vue neuve ne connaît pas les pages d'avant.
                (o.retour, o.avance) = (false, false);
                let adresse = o.adresse.clone();
                self.aller(id, adresse);
            }
        }
    }

    /// Ferme la vue, sauf si elle télécharge encore : elle attend alors, cachée.
    fn lacher_vue(&mut self, id: Id) {
        self.cadres.remove(&id);
        if let Some(vue) = self.vues.remove(&id)
            && self.telechargements.occupe(id)
        {
            noter(Some(vue.set_visible(false)));
            noter(Some(vue.load_url("about:blank"))); // plus de son ni de travail inutile
            self.en_sursis.insert(id, vue);
        }
    }

    /// Avant de quitter.
    pub fn enregistrer(&mut self) {
        signaler_echec(self.bilan.enregistrer());
        signaler_echec(self.session.finir(self.onglets.garder()));
    }

    pub fn deplacee(&self) {
        for vue in self.vues.values().chain([&self.interface]) {
            signaler_echec(plateforme::fenetre_deplacee(vue));
        }
    }

    /// Au retour dans la fenêtre, Windows donne le clavier au cadre : le rendre au site ou à l'adresse.
    pub fn reprendre_clavier(&self) {
        if plateforme::clavier_perdu(&self.fenetre) {
            self.donner_clavier();
        }
    }

    pub fn traiter(&mut self, evenement: Evenement) {
        match evenement {
            Evenement::Image => return self.glisser(),
            Evenement::Extension(suite, seule) => return self.proposer(suite, seule),
            Evenement::Verifier => {
                // Deux fenêtres ouvertes ne cherchent pas deux fois.
                if self.session.tenue() {
                    self.preparer_extensions(self.extensions.a_verifier(maintenant()), true);
                    if !self.reglages.manuel {
                        self.chercher_maj(false);
                    }
                }
                return;
            }
            Evenement::Maj(version) => signaler_echec(self.maj.finir(version, maintenant())),
            Evenement::FermerExtension(clavier) => {
                // À l'ouverture, le clavier passe du cadre à la page : elle n'est pas quittée pour autant.
                if !clavier || !plateforme::est_active(&self.fenetre_extension) {
                    self.fermer_extension();
                }
                return;
            }
            Evenement::LargeurExtension(voulue) => {
                if self.ouverte.is_some() {
                    self.elargir_extension(voulue);
                }
                return;
            }
            Evenement::Efface(donnees) => {
                self.menage = None;
                if !donnees {
                    return;
                }
                for id in self.regardes() {
                    noter(self.vues.get(&id).map(WebView::reload));
                }
                return noter(Some(self.interface.evaluate_script("donneesEffacees()")));
            }
            Evenement::Villes(texte, villes) => {
                let script = format!("afficherVilles({}, {})", json!(texte), json!(villes));
                return noter(Some(self.interface.evaluate_script(&script)));
            }
            Evenement::Meteo(previsions) => {
                signaler_echec(self.meteo.recevoir(previsions));
                self.montrer_meteo();
                // Une ville ajoutée pendant la demande n'y était pas.
                return self.demander_la_meteo();
            }
            Evenement::Commande(c) => self.commander(c),
            // Un clic dans la page d'à côté : elle devient l'active, et a déjà le clavier.
            Evenement::Moteur(id, Signal::Clavier) => {
                if id == self.id_actif() || !self.regardes().contains(&id) {
                    return;
                }
                self.onglets.activer(id);
            }
            Evenement::Raccourci(_) if !self.profil.fait => return,
            Evenement::Raccourci(r) => match r {
                Raccourci::Nouveau => self.commander(Commande::Nouveau),
                Raccourci::FenetrePrivee => self.commander(Commande::FenetrePrivee),
                Raccourci::Rouvrir => self.commander(Commande::Rouvrir),
                Raccourci::Fermer => self.commander(Commande::Fermer {
                    id: self.id_actif(),
                }),
                Raccourci::Recharger => self.commander(Commande::Recharger),
                Raccourci::Precedent => self.commander(Commande::Precedent),
                Raccourci::Suivant => self.commander(Commande::Suivant),
                Raccourci::Favori => {
                    let clic = r#"$("etoile").hidden || $("etoile").click()"#;
                    return noter(Some(self.interface.evaluate_script(clic)));
                }
                Raccourci::Volet(nom) => self.commander(Commande::Volet { nom }),
                Raccourci::Adresse => return self.viser_adresse(),
                Raccourci::Decaler { en_avant } => self.onglets.decaler(en_avant),
                Raccourci::OngletSuivant | Raccourci::OngletPrecedent => {
                    self.onglets.tourner(r == Raccourci::OngletSuivant);
                    self.changer_d_onglet();
                }
            },
            Evenement::Moteur(id, signal) => self.signaler(id, signal),
            Evenement::Titre(id, titre) => {
                if let Some(o) = self.onglets.trouver(id) {
                    o.titre = titre.chars().take(TITRE_MAX).collect();
                }
                self.noter_visite(id);
            }
            Evenement::Telechargement(onglet, id, suivi) => {
                let fin = matches!(suivi, Suivi::Fin { .. });
                signaler_echec(self.telechargements.suivre(onglet, id, suivi, maintenant()));
                if fin && !self.telechargements.occupe(onglet) {
                    self.en_sursis.remove(&onglet);
                }
                self.montrer_telechargements();
            }
            Evenement::Filtres(moteur) => {
                if !self.bloqueur.charger(&moteur) {
                    eprintln!("échec : filtres refusés");
                }
            }
            Evenement::Pdf(id, url, octets) => {
                // L'onglet a pu partir ailleurs entre-temps.
                if let Some(vue) = self.vues.get(&id)
                    && vue.url().is_ok_and(|u| u == url)
                {
                    let editeur = self.pdfs.ouvrir(id, &url, octets);
                    // `replace` : « Précédent » ne retombe pas sur l'afficheur, qui ramènerait ici.
                    let script = format!("location.replace({})", json!(editeur));
                    noter(Some(vue.evaluate_script(&script)));
                }
                return;
            }
            Evenement::PdfChoisi(chemin) => self.ouvrir_pdf(&chemin),
            Evenement::ComptesPrets => {
                let script = match self.quitte_google {
                    true => QUITTER_GOOGLE,
                    false => DEMANDER_LES_COMPTES,
                };
                noter(self.comptes.as_ref().map(|v| v.evaluate_script(script)));
                return;
            }
            Evenement::Comptes(_) if self.quitte_google => {
                self.quitte_google = false;
                self.oublier_service(Service::Google);
                return;
            }
            Evenement::Oublie(service) => {
                for o in self.onglets.liste() {
                    if crate::blocage::site(&o.adresse).is_some_and(|h| service.possede(&h)) {
                        noter(self.vues.get(&o.id).map(WebView::reload));
                    }
                }
                if service == Service::Google {
                    self.chercher_les_comptes(); // Google confirme
                } else {
                    noter(Some(self.interface.evaluate_script("serviceRetire()")));
                }
                return;
            }
            Evenement::Comptes(reponse) => {
                self.comptes = None;
                let script = format!("afficherComptes({})", json!(reponse));
                noter(Some(self.interface.evaluate_script(&script)));
                return;
            }
            Evenement::AjouterDuStore(id) => {
                if id == self.id_actif() {
                    noter(Some(self.interface.evaluate_script("ajouterDuStore()")));
                }
                return;
            }
            Evenement::LienExtension(url) => {
                let la_sienne = |e: &Extension| {
                    let page = url.strip_prefix("chrome-extension://");
                    e.actif && page.is_some_and(|p| p.split('/').next() == Some(&e.id))
                };
                if !adresse::est_web(&url) && !self.extensions.liste().iter().any(la_sienne) {
                    return;
                }
                let id = self.onglets.ouvrir_depuis(self.id_actif());
                self.aller(id, url);
            }
            Evenement::Lien(origine, url, derriere) => {
                let id = if derriere {
                    self.onglets.ouvrir_derriere(origine, maintenant())
                } else {
                    self.onglets.ouvrir_depuis(origine)
                };
                self.aller(id, url);
            }
        }
        self.tenir_les_veilles();
        self.actualiser();
        self.session.prevoir();
    }

    fn commander(&mut self, commande: Commande) {
        // Les espaces ont des dossiers sur le disque : une fenêtre privée n'y touche pas.
        if fichiers::prive() && commande.touche_aux_espaces() {
            return;
        }
        let actif = self.id_actif();
        let vue = self.vues.get(&actif);
        match commande {
            Commande::Pret => {
                self.montrer_meteo();
                self.montrer_profil();
                self.montrer_favoris();
                self.montrer_extensions(None);
                self.montrer_icones();
                self.tenir_les_veilles(); // rouvre le site de la dernière fois
                self.donner_clavier();
            }
            Commande::Nouveau => {
                self.onglets.ouvrir(true);
                self.changer_d_onglet();
            }
            Commande::Fermer { id } if self.pdfs.a_prevenir(id) => self.prevenir_du_pdf(id),
            Commande::Fermer { id } => {
                self.pdfs.oublier(id);
                self.onglets.fermer(id);
                self.lacher_vue(id);
                // Le dernier onglet quitte, mais pas en coupant un téléchargement sans le dire.
                // Il ne ferme pas non plus les onglets des autres espaces.
                let dernier = self.onglets.est_vide();
                if self.onglets.liste().is_empty()
                    && (!dernier || self.telechargements.nombre_en_cours() > 0)
                {
                    self.onglets.ouvrir(true);
                    if dernier {
                        self.demander_a_quitter();
                    }
                }
                self.pages.remove(&id);
                self.veilles.remove(&id);
                self.a_defiler.remove(&id);
                if id == actif {
                    self.changer_d_onglet();
                }
            }
            Commande::Activer { id } => {
                self.onglets.activer(id);
                self.changer_d_onglet();
            }
            Commande::Naviguer { texte } => {
                if let Some(url) = adresse::resoudre(&texte, self.reglages.moteur) {
                    self.aller(actif, url);
                }
            }
            Commande::Precedent => noter(vue.map(WebView::go_back)),
            Commande::Suivant => noter(vue.map(WebView::go_forward)),
            Commande::CouperSon { id } => {
                if let Some(o) = self.onglets.trouver(id) {
                    o.muet = !o.muet;
                    if let Some(vue) = self.vues.get(&id) {
                        signaler_echec(plateforme::couper_son(vue, o.muet));
                    }
                }
            }
            Commande::MettreEnPause { id } => {
                if let (Some(o), Some(vue), Some(cadres)) = (
                    self.onglets.trouver(id),
                    self.vues.get(&id),
                    self.cadres.get(&id),
                ) {
                    let vers = self.canal.clone();
                    signaler_echec(plateforme::mettre_en_pause(
                        vue,
                        cadres,
                        !o.pause,
                        move |s| _ = vers.send_event(Evenement::Moteur(id, s)),
                    ));
                }
            }
            Commande::Recharger => match self.onglets.actif().and_then(|o| o.erreur.clone()) {
                Some(erreur) => self.aller(actif, erreur.adresse),
                None => noter(vue.map(WebView::reload)),
            },
            Commande::BasculerFavori => {
                let Some(o) = self.onglets.actif().filter(|o| o.montre_le_site()) else {
                    return;
                };
                let titre = if o.titre.is_empty() {
                    &o.adresse
                } else {
                    &o.titre
                };
                signaler_echec(self.favoris.basculer(Favori {
                    adresse: o.adresse.clone(),
                    titre: titre.clone(),
                    icone: o.icone.clone(),
                    montre: true,
                    dossier: None,
                }));
                self.montrer_favoris();
            }
            Commande::RetirerFavori { adresse } => {
                signaler_echec(self.favoris.retirer(&adresse));
                self.montrer_favoris();
            }
            Commande::RenommerFavori { adresse, titre } => {
                signaler_echec(self.favoris.renommer(&adresse, &titre));
                self.montrer_favoris();
            }
            Commande::OuvrirACote { adresse, derriere } => {
                if adresse::est_web(&adresse) {
                    let id = if derriere {
                        self.onglets.ouvrir_derriere(actif, maintenant())
                    } else {
                        self.onglets.ouvrir(false)
                    };
                    self.aller(id, adresse);
                }
            }
            Commande::Volet { nom } => {
                self.ouvrir_volet(Some(nom).filter(|v| self.volet != Some(*v)))
            }
            Commande::FermerVolet => self.ouvrir_volet(None),
            Commande::ChercherHistorique { texte, debuts, max } => {
                match self.historique().chercher(&texte, &debuts, max) {
                    Ok(liste) => noter(Some(
                        self.interface
                            .evaluate_script(&format!("afficherHistorique({})", json!(liste))),
                    )),
                    Err(e) => eprintln!("historique : {e}"),
                }
            }
            Commande::RetirerVisite { adresse } => {
                signaler_echec(self.historique().retirer(&adresse));
                noter(Some(self.interface.evaluate_script("chercherVisites()")));
            }
            Commande::Suggerer { texte } => {
                let visites = self.historique().lire().unwrap_or_default();
                let liste = self.onglets.liste().into_iter();
                let ouverts: Vec<_> = liste
                    .filter(|o| o.id != actif && !o.adresse.is_empty())
                    .map(|o| Ouvert {
                        id: o.id,
                        titre: &o.titre,
                        adresse: &o.adresse,
                    })
                    .collect();
                let favoris = self.favoris.liste();
                let liste = proposer(&texte, &visites, favoris, &ouverts, maintenant());
                let reponse = json!({
                    "adresse": adresse::comme_adresse(texte.trim()).is_some(),
                    "texte": texte,
                    "liste": liste,
                });
                noter(Some(
                    self.interface
                        .evaluate_script(&format!("suggestions({reponse})")),
                ));
            }
            Commande::CompterHistorique { de, a } => {
                let nombre = self.historique().compter(&(de..a.unwrap_or(u64::MAX)));
                let script = format!("afficherCompte({})", nombre.unwrap_or_default());
                noter(Some(self.interface.evaluate_script(&script)));
            }
            Commande::EffacerHistorique { de, a } => {
                match self
                    .historique()
                    .effacer_entre(&(de..a.unwrap_or(u64::MAX)))
                {
                    // Un onglet fermé dont la page n'est plus dans l'historique la trahirait.
                    Ok(reste) => self
                        .onglets
                        .oublier_les_fermes(self.espaces.actif(), |adresse| {
                            reste.contains(adresse.split('#').next().unwrap_or_default())
                        }),
                    Err(e) => eprintln!("historique : {e}"),
                }
                // Le moteur garde le sien par profil : il faut une vue de cet espace.
                let vers = self.canal.clone();
                if let Some(vue) = self.vue_de_l_espace() {
                    signaler_echec(plateforme::effacer_historique(
                        vue,
                        de,
                        a.unwrap_or_else(|| maintenant() + 1),
                        move || _ = vers.send_event(Evenement::Efface(false)),
                    ));
                }
                noter(Some(self.interface.evaluate_script("chercherVisites()")));
            }
            Commande::ChercherMaj => self.chercher_maj(true),
            Commande::OuvrirProfil => {
                let dossier = self.espaces.dossier(self.espaces.actif());
                // Un espace où rien n'a encore été gardé n'a pas de dossier.
                let ouvert = std::fs::create_dir_all(&dossier)
                    .and_then(|()| plateforme::ouvrir_fichier(&dossier));
                signaler_echec(ouvert);
            }
            Commande::ChoisirPdf => {
                let (fenetre, vers) = (plateforme::numero(&self.fenetre), self.canal.clone());
                std::thread::spawn(move || {
                    if let Some(chemin) = plateforme::choisir_pdf(fenetre) {
                        _ = vers.send_event(Evenement::PdfChoisi(chemin));
                    }
                });
            }
            Commande::OuvrirFichier { id } => {
                if let Some(t) = self.telechargements.trouver(id) {
                    let pdf = t.chemin.extension();
                    if pdf.is_some_and(|e| e.eq_ignore_ascii_case("pdf")) {
                        return self.ouvrir_pdf(&t.chemin);
                    }
                    signaler_echec(plateforme::ouvrir_fichier(&t.chemin));
                }
            }
            Commande::MontrerFichier { id } => {
                if let Some(t) = self.telechargements.trouver(id) {
                    signaler_echec(plateforme::montrer_fichier(&t.chemin));
                }
            }
            Commande::AnnulerTelechargement { id } => signaler_echec(self.operations.annuler(id)),
            Commande::OublierTelechargement { id } => {
                signaler_echec(self.telechargements.oublier(id));
                self.montrer_telechargements();
            }
            Commande::ChangerEspace { id } => self.changer_d_espace(&id),
            Commande::CreerEspace { nom } => match self.espaces.creer(&nom, millisecondes()) {
                Ok(Some(id)) => {
                    self.changer_d_espace(&id);
                    self.ouvrir_volet(Some(Volet::Espaces));
                    self.actualiser(); // le volet doit montrer le nouvel espace
                    noter(Some(self.interface.evaluate_script("nommerEspace()")));
                }
                Ok(None) => {}
                Err(e) => eprintln!("espaces : {e}"),
            },
            Commande::RenommerEspace { id, nom } => {
                signaler_echec(self.espaces.renommer(&id, &nom))
            }
            Commande::ColorerEspace { id, couleur } => {
                signaler_echec(self.espaces.colorer(&id, couleur))
            }
            Commande::AjouterFavori { texte } => {
                signaler_echec(self.favoris.ajouter(&texte));
                self.montrer_favoris();
            }
            Commande::MontrerFavori { adresse, montre } => {
                signaler_echec(self.favoris.montrer(&adresse, montre));
                self.montrer_favoris();
            }
            Commande::MontrerSite { id } => {
                self.attentes.remove(&id);
            }
            Commande::NommerFavori { adresse } => self.nommer("Favori", json!(adresse)),
            Commande::NommerDossier { id } => self.nommer("Dossier", json!(id)),
            Commande::CreerDossier { adresse, nom } => {
                match self.favoris.creer_dossier(adresse.as_deref()) {
                    Ok(id) => {
                        if let Some(nom) = &nom {
                            signaler_echec(self.favoris.renommer_dossier(id, nom));
                        }
                        self.montrer_favoris();
                        if nom.is_none() {
                            self.nommer("Dossier", json!(id));
                        }
                    }
                    Err(e) => eprintln!("favoris : {e}"),
                }
            }
            Commande::RenommerDossier { id, nom } => {
                signaler_echec(self.favoris.renommer_dossier(id, &nom));
                self.montrer_favoris();
            }
            Commande::SupprimerDossier { id } => {
                signaler_echec(self.favoris.supprimer_dossier(id));
                self.montrer_favoris();
            }
            Commande::PlacerFavori {
                adresse,
                repere,
                apres,
            } => {
                signaler_echec(self.favoris.placer(&adresse, &repere, apres));
                self.montrer_favoris();
            }
            Commande::ChercherImports => {
                let sources: Vec<_> = import::chercher(&plateforme::navigateurs())
                    .iter()
                    .map(|s| json!({ "id": s.id, "nom": s.nom, "nouveaux": self.favoris.nouveaux(&s.favoris) }))
                    .collect();
                let script = format!("afficherImports({})", json!(sources));
                noter(Some(self.interface.evaluate_script(&script)));
            }
            Commande::Importer { source } => {
                let sources = import::chercher(&plateforme::navigateurs());
                if let Some(s) = sources.into_iter().find(|s| s.id == source) {
                    match self.favoris.importer(s.favoris) {
                        Ok(n) => {
                            self.montrer_favoris();
                            let script = format!("importFini({n})");
                            noter(Some(self.interface.evaluate_script(&script)));
                        }
                        Err(e) => eprintln!("favoris : {e}"),
                    }
                }
            }
            Commande::RangerFavori { adresse, dossier } => {
                signaler_echec(self.favoris.ranger(&adresse, dossier));
                self.montrer_favoris();
            }
            Commande::DeplacerOnglets { ids, avant, groupe } => {
                self.onglets.deplacer(&ids, avant, groupe);
            }
            Commande::Grouper { ids, groupe } => {
                let id = self.onglets.grouper(&ids, groupe);
                if let (Some(id), None) = (id, groupe) {
                    self.actualiser(); // son étiquette doit exister
                    self.commander(Commande::NommerGroupe { id });
                }
            }
            Commande::Figer { id, gauche } => {
                self.onglets.figer(id, gauche);
                self.changer_d_onglet();
            }
            Commande::EndormirGroupe { id, oui: true } => {
                let ids = self.onglets.du_groupe(id);
                // Ce qui est affiché reste éveillé : on va d'abord voir ailleurs, si c'est possible.
                self.onglets.ceder_la_main(&ids);
                if self.id_actif() != actif {
                    self.changer_d_onglet();
                }
                self.tenir_les_veilles();
                for id in ids {
                    if let Some(v) = self.veilles.get_mut(&id) {
                        v.pressee = true;
                    }
                }
                self.prochaine_ronde = Instant::now();
            }
            Commande::EndormirGroupe { id, oui: false } => {
                for id in self.onglets.du_groupe(id) {
                    self.veilles.remove(&id); // leur temps repart de zéro
                    let Some(o) = self.onglets.trouver(id) else {
                        continue;
                    };
                    if !std::mem::take(&mut o.veille) {
                        continue;
                    }
                    let adresse = o.adresse.clone();
                    match self.vues.get(&id) {
                        Some(vue) => signaler_echec(plateforme::degeler(vue)),
                        None => {
                            (o.retour, o.avance) = (false, false);
                            self.aller(id, adresse);
                        }
                    }
                }
            }
            Commande::Liberer => {
                let avant = self.regardes();
                self.onglets.liberer();
                self.changer_d_onglet();
                self.fermer_les_vides(avant);
            }
            // Un côté est figé : l'autre montre l'onglet choisi, à la place du vide.
            Commande::Accoler {
                avec: Some(avec), ..
            } if self.onglets.fixe().is_some() => {
                let avant = self.regardes();
                self.onglets.activer(avec);
                self.changer_d_onglet();
                self.fermer_les_vides(avant);
            }
            Commande::Accoler { id, avec } => {
                let a_cote = |x| self.onglets.paire_de(x).map(|p| p.autre(x));
                let avant = [a_cote(id), avec.and_then(a_cote)];
                self.onglets.accoler(id, avec);
                // Depuis l'accueil, les deux côtés sont à choisir : celui de gauche d'abord.
                if avec.is_none()
                    && self
                        .onglets
                        .trouver(id)
                        .is_some_and(|o| o.adresse.is_empty())
                {
                    self.onglets.activer(id);
                }
                self.fermer_les_vides(avant.into_iter().flatten().collect());
                self.changer_d_onglet();
            }
            Commande::Permuter { a, b } => {
                self.onglets.permuter(a, b);
                self.changer_d_onglet();
            }
            Commande::Echanger { id } => self.onglets.echanger(id),
            Commande::Separer { id } => {
                // Rien n'a été choisi à côté : l'onglet vide se ferme, et l'autre reprend sa place.
                let vide = self.regardes().into_iter().find(|x| {
                    let o = self.onglets.trouver(*x);
                    o.is_some_and(|o| o.adresse.is_empty())
                });
                match vide.filter(|_| self.onglets.affichee().is_some_and(|p| p.a(id))) {
                    Some(id) => self.commander(Commande::Fermer { id }),
                    None => self.onglets.separer(id),
                }
            }
            Commande::Partager { part } => self.onglets.partager(part),
            Commande::Degrouper { ids } => self.onglets.degrouper(&ids),
            Commande::NommerGroupe { id } => self.nommer("Groupe", json!(id)),
            Commande::PlierGroupe { id } => {
                self.onglets.changer_groupe(id, |g| g.plie = !g.plie);
                // Replié, il a tous ses onglets ; déplié, ils ne partent pas aussitôt.
                self.onglets
                    .lever(&self.onglets.du_groupe(id), maintenant());
            }
            Commande::Reposer { ids, repos: true } => {
                self.onglets.reposer(&ids);
                if self.id_actif() != actif {
                    self.changer_d_onglet();
                }
            }
            Commande::Reposer { ids, repos: false } => self.onglets.lever(&ids, maintenant()),
            Commande::RenommerGroupe { id, nom } => {
                self.onglets.changer_groupe(id, |g| g.nom = nom)
            }
            Commande::ColorerGroupe { id, couleur } => {
                self.onglets.changer_groupe(id, |g| g.couleur = couleur)
            }
            Commande::FermerGroupe { id } => {
                let ids = self.onglets.du_groupe(id);
                self.commander(Commande::FermerOnglets { ids });
            }
            Commande::FermerOnglets { ids } => {
                // D'abord aller sur un onglet qui reste : sinon chaque voisin se chargerait avant d'être fermé.
                self.onglets.ceder_la_main(&ids);
                if self.id_actif() != actif {
                    self.changer_d_onglet();
                }
                let avant = self.onglets.nombre_de_fermes();
                for id in ids {
                    self.commander(Commande::Fermer { id });
                }
                self.onglets.reunir_les_fermes(avant);
            }
            Commande::Rouvrir => {
                self.onglets.rouvrir(maintenant());
                self.montrer_icones();
                if self.id_actif() != actif {
                    self.changer_d_onglet();
                }
            }
            Commande::MontrerPanneau {
                x,
                y,
                largeur,
                hauteur,
                sans_clavier,
            } => {
                let Some(vue) = self.panneau.vue.get() else {
                    return;
                };
                let f = &self.panneau.fenetre;
                let echelle = self.fenetre.scale_factor();
                let Ok(coin) = self.fenetre.inner_position() else {
                    return;
                };
                let en_pixels = |v: f64| (v * echelle).round() as i32;
                f.set_outer_position(tao::dpi::PhysicalPosition::new(
                    coin.x + en_pixels(x),
                    coin.y + en_pixels(y),
                ));
                f.set_inner_size(tao::dpi::PhysicalSize::new(
                    en_pixels(largeur),
                    en_pixels(hauteur),
                ));
                if !f.is_visible() {
                    noter(Some(vue.set_visible(true)));
                    if sans_clavier {
                        plateforme::montrer_sans_clavier(f);
                    } else {
                        f.set_visible(true); // Windows lui donne aussi le clavier
                    }
                }
            }
            Commande::CacherPanneau => {
                self.panneau.fenetre.set_visible(false);
                plateforme::cacher_fenetre(&self.panneau.fenetre);
                if let Some(vue) = self.panneau.vue.get() {
                    noter(Some(vue.set_visible(false)));
                }
            }
            Commande::SupprimerEspace { id } => self.supprimer_espace(&id),
            Commande::Imprimer => noter(vue.map(WebView::print)),
            Commande::BasculerBlocage => {
                let Some(o) = self.onglets.actif().filter(|o| o.montre_le_site()) else {
                    return;
                };
                let Some(site) = blocage::site(&o.adresse) else {
                    return;
                };
                let actif = self.bloqueur.actif_sur(&o.adresse);
                let dossier = plateforme::dossier_donnees();
                signaler_echec(self.reglages.changer(&dossier, |r| {
                    // Aussi le site parent, s'il a été exclu depuis une autre de ses pages.
                    r.sans_blocage
                        .retain(|e| site != *e && !site.ends_with(&format!(".{e}")));
                    if actif {
                        r.sans_blocage.push(site);
                    }
                }));
                self.bloqueur.exclure(self.reglages.sans_blocage.clone());
                self.tenir_les_scripts();
                let vue = self.vues.get(&self.id_actif());
                noter(vue.map(WebView::reload));
            }
            Commande::FenetrePrivee => {
                let hivora = std::env::current_exe();
                let ouverte = hivora.and_then(|h| process::Command::new(h).arg("--prive").spawn());
                signaler_echec(ouverte.map(drop));
            }
            // Un retrait en cours finit par donner la liste lui aussi.
            Commande::ChercherComptes => {
                self.montrer_les_services();
                if !self.quitte_google {
                    self.chercher_les_comptes();
                }
            }
            Commande::AjouterCompte { service } => self.changer_les_services(service, true),
            Commande::RetirerComptes {
                service: Service::Google,
            } => {
                self.changer_les_services(Service::Google, false);
                self.quitte_google = true;
                self.chercher_les_comptes();
            }
            Commande::RetirerComptes { service } => {
                self.changer_les_services(service, false);
                self.oublier_service(service);
            }
            Commande::Examiner => {
                let id = self.id_actif();
                self.certificat.clear();
                if let Some(vue) = self.vues.get(&id) {
                    let vers = self.canal.clone();
                    signaler_echec(plateforme::examiner(vue, move |s| {
                        _ = vers.send_event(Evenement::Moteur(id, s))
                    }));
                }
            }
            Commande::VoirCertificat => {
                if !self.certificat.is_empty() {
                    plateforme::voir_certificat(&self.fenetre, self.certificat.clone());
                }
            }
            Commande::OublierSite => {
                let site = self.onglets.actif().and_then(|o| origine(&o.adresse));
                if let (Some(vue), Some(site)) = (self.vues.get(&self.id_actif()), site) {
                    signaler_echec(plateforme::oublier_site(vue, &site));
                }
            }
            Commande::EffacerDonnees => {
                let vers = self.canal.clone();
                if let Some(vue) = self.vue_de_l_espace() {
                    signaler_echec(plateforme::effacer_donnees(vue, move || {
                        _ = vers.send_event(Evenement::Efface(true))
                    }));
                }
            }
            // Pas d'extension dans une fenêtre privée : elle verrait tout.
            Commande::ProposerExtension { .. }
            | Commande::AccepterExtension
            | Commande::RefuserExtension
            | Commande::ActiverExtension { .. }
            | Commande::EpinglerExtension { .. }
            | Commande::SupprimerExtension { .. }
            | Commande::OuvrirExtension { .. }
                if fichiers::prive() => {}
            Commande::ProposerExtension { source } => {
                self.refuser_extension();
                let deja = self.extensions.liste().iter().find(|e| e.source == source);
                let version = deja.map(|e| e.version.clone()).unwrap_or_default();
                self.preparer_extensions(vec![(source, version)], false);
            }
            Commande::AccepterExtension => {
                if let Some(e) = self.proposee.take() {
                    let id = e.id.clone();
                    signaler_echec(self.extensions.installer(e));
                    let echec = self.accorder_extensions().err().map(|e| {
                        eprintln!("extensions : {e}");
                        signaler_echec(self.extensions.activer(&id, false));
                        "refusee"
                    });
                    self.proposer_la_suivante();
                    self.montrer_extensions(echec);
                }
            }
            Commande::RefuserExtension => {
                self.refuser_extension();
                self.proposer_la_suivante();
                self.montrer_extensions(None);
            }
            Commande::ActiverExtension { id, oui } => {
                signaler_echec(self.extensions.activer(&id, oui));
                let echec = self.accorder_extensions().err().map(|e| {
                    eprintln!("extensions : {e}");
                    "refusee"
                });
                self.montrer_extensions(echec);
            }
            Commande::EpinglerExtension { id, oui } => {
                signaler_echec(self.extensions.epingler(&id, oui));
                self.montrer_extensions(None);
            }
            Commande::SupprimerExtension { id } => {
                signaler_echec(self.extensions.supprimer(&id));
                signaler_echec(self.accorder_extensions());
                self.montrer_extensions(None);
            }
            Commande::OuvrirExtension {
                id,
                droite,
                haut,
                bas,
            } => {
                if let Err(e) = self.ouvrir_extension(&id, droite, haut, bas) {
                    eprintln!("extensions : {e}");
                    self.fermer_extension();
                }
            }
            Commande::Autoriser { site, droit, oui } => {
                signaler_echec(self.droits.changer(&site, droit, oui));
                if !oui {
                    // Une caméra déjà ouverte ne se coupe qu'en rechargeant ses pages.
                    let onglets = self.onglets.liste().into_iter();
                    for o in onglets.filter(|o| origine(&o.adresse) == origine(&site)) {
                        noter(self.vues.get(&o.id).map(WebView::reload));
                    }
                }
            }
            Commande::Profil(changement) => {
                let avant = self.profil.fait;
                let dossier = plateforme::dossier_donnees();
                signaler_echec(self.profil.changer(&dossier, changement));
                self.montrer_profil();
                if self.profil.fait && !avant {
                    self.changer_d_onglet(); // le site de la dernière fois, s'il y en a un
                }
            }
            Commande::ChercherVille { texte, francais } => {
                let canal = self.canal.clone();
                std::thread::spawn(move || {
                    let villes = meteo::chercher(&texte, francais);
                    _ = canal.send_event(Evenement::Villes(texte, connu(villes)));
                });
            }
            Commande::AjouterVille(ville) => {
                signaler_echec(self.meteo.ajouter(ville));
                self.montrer_meteo();
                self.demander_la_meteo();
            }
            Commande::RetirerVille { id } => {
                signaler_echec(self.meteo.retirer(id));
                self.montrer_meteo();
            }
            Commande::ActualiserMeteo => self.demander_la_meteo(),
            Commande::Regler {
                cote,
                rail,
                theme,
                sombre,
                accueil,
                manuel,
                moteur,
                empreinte,
            } => {
                let dossier = plateforme::dossier_donnees();
                signaler_echec(self.reglages.changer(&dossier, |r| {
                    r.cote = cote.unwrap_or(r.cote);
                    r.rail = rail.unwrap_or(r.rail);
                    r.theme = theme.unwrap_or(r.theme);
                    r.sombre = sombre.unwrap_or(r.sombre);
                    r.accueil = accueil.unwrap_or(r.accueil);
                    r.manuel = manuel.unwrap_or(r.manuel);
                    r.moteur = moteur.unwrap_or(r.moteur);
                    r.empreinte = empreinte.unwrap_or(r.empreinte);
                }));
                self.tenir_les_scripts();
                if let Some(theme) = theme {
                    plateforme::mettre_theme_fenetre(&self.fenetre, theme);
                    for vue in self.vues.values().chain([&self.interface]) {
                        signaler_echec(plateforme::mettre_theme(vue, theme));
                    }
                }
            }
            Commande::Deplacer => signaler_echec(self.fenetre.drag_window()),
            Commande::EtirerEnHaut => {
                signaler_echec(self.fenetre.drag_resize_window(ResizeDirection::North))
            }
            Commande::Reduire => self.fenetre.set_minimized(true),
            Commande::Agrandir => self.fenetre.set_maximized(!self.fenetre.is_maximized()),
            Commande::Quitter => self.demander_a_quitter(),
        }
    }

    /// « Que mettre à côté ? » ne sert plus : l'onglet vide disparaît, mais jamais le dernier.
    fn fermer_les_vides(&mut self, ids: Vec<Id>) {
        for id in ids {
            let vide = self
                .onglets
                .trouver(id)
                .is_some_and(|o| o.adresse.is_empty());
            let affiche = self.onglets.affichee().is_some_and(|p| p.a(id));
            if vide
                && !affiche
                && self.onglets.paire_de(id).is_none()
                && self.onglets.liste().len() > 1
            {
                self.commander(Commande::Fermer { id });
            }
        }
    }

    fn signaler(&mut self, id: Id, signal: Signal) {
        let regarde = self.regardes().contains(&id);
        let Some(o) = self.onglets.trouver(id) else {
            return;
        };
        match signal {
            Signal::Debut => {
                (o.charge, o.son, o.pause) = (true, false, false);
                o.erreur = None;
            }
            Signal::Adresse {
                adresse,
                retour,
                avance,
            } => {
                (o.retour, o.avance) = (retour, avance);
                if adresse != "about:blank" {
                    o.situer(self.pdfs.origine(&adresse).unwrap_or(adresse));
                }
            }
            Signal::Connexion(c) => {
                if id == self.id_actif() {
                    let script = format!("afficherConnexion({})", json!(c));
                    noter(Some(self.interface.evaluate_script(&script)));
                    self.certificat = c.certificat;
                }
            }
            Signal::Cookies(nombre) => {
                if id == self.id_actif() {
                    let script = format!("afficherCookies({nombre})");
                    noter(Some(self.interface.evaluate_script(&script)));
                }
            }
            Signal::Refus(droit) => {
                if !o.demandes.contains(&droit) {
                    o.demandes.push(droit);
                }
            }
            // Trop tard si l'onglet est revenu entre-temps.
            Signal::Figee(page) => {
                if let Some(v) = self.veilles.get_mut(&id) {
                    v.figer(page);
                    // Figée, elle ne pourrait pas reprendre : on y retourne pour ça.
                    (o.veille, o.pause) = (true, false);
                }
            }
            Signal::Blocage => {
                if let Some(page) = self.pages.get(&id) {
                    page.signale.set(false);
                    o.bloques = page.bloques.get();
                    let nouveaux = page.a_compter.take();
                    let jour = plateforme::aujourd_hui();
                    signaler_echec(self.bilan.ajouter(nouveaux, &jour));
                }
            }
            Signal::Fin(fin) => {
                signaler_echec(self.bilan.enregistrer());
                o.charge = false;
                if fin != Fin::Affichee {
                    self.attentes.remove(&id);
                } else if let Some(quand) = self.attentes.get_mut(&id) {
                    *quand = (*quand).min(Instant::now() + ATTENTE_COURTE);
                }
                let au_store = o.adresse.starts_with(STORE) && !fichiers::prive();
                match fin {
                    Fin::Affichee => {
                        // Seulement ici : poser un script d'avance fait attendre l'ouverture de chaque onglet.
                        if au_store {
                            let script = include_str!("store.js").replace("SIGNAL", SIGNAL_STORE);
                            noter(self.vues.get(&id).map(|v| v.evaluate_script(&script)));
                        }
                        if let Some(y) = self.a_defiler.remove(&id) {
                            let script = format!("scrollTo(0, {y})");
                            noter(self.vues.get(&id).map(|v| v.evaluate_script(&script)));
                        }
                        self.noter_visite(id);
                        self.chercher_un_pdf(id);
                    }
                    Fin::Erreur(code) => {
                        o.erreur = Some(Erreur {
                            code,
                            adresse: o.adresse.clone(),
                        })
                    }
                    // Un onglet ouvert pour un téléchargement n'a rien à montrer.
                    Fin::Annulee => {
                        if self
                            .vues
                            .get(&id)
                            .and_then(|v| v.url().ok())
                            .is_some_and(|u| u == "about:blank")
                        {
                            *o = Onglet {
                                id,
                                espace: std::mem::take(&mut o.espace),
                                groupe: o.groupe,
                                ..Onglet::default()
                            };
                            self.lacher_vue(id);
                        }
                    }
                }
            }
            Signal::Icone(png) => {
                let image = if png.is_empty() {
                    String::new()
                } else {
                    format!("data:image/png;base64,{}", BASE64.encode(png))
                };
                o.icone = image.clone();
                let ici = o.espace == self.espaces.actif();
                // En privé, une icône rafraîchie dirait que ce favori a été ouvert.
                let icone = if ici && !fichiers::prive() {
                    image.as_str()
                } else {
                    ""
                };
                match self.favoris.rafraichir_icone(&o.adresse, icone) {
                    Ok(true) => self.montrer_favoris(),
                    Ok(false) => {}
                    Err(e) => eprintln!("favoris : {e}"),
                }
                self.montrer_icone(id, &image);
            }
            Signal::Plantage => {
                o.charge = false;
                o.erreur = Some(Erreur {
                    code: "plantage",
                    adresse: o.adresse.clone(),
                });
            }
            Signal::Clavier => {}
            Signal::Question => {
                self.attentes.remove(&id);
            }
            Signal::Peinte(couleur) => match self.attentes.get_mut(&id) {
                // L'interface glisse vers cette couleur, puis envoie `MontrerSite`.
                Some(quand) if regarde => {
                    *quand = Instant::now() + ATTENTE_COURTE;
                    let script = format!("decouvrir({id}, {})", json!(couleur));
                    noter(Some(self.interface.evaluate_script(&script)));
                }
                _ => {
                    self.attentes.remove(&id);
                }
            },
            Signal::Son(son) => {
                o.son = son;
                o.pause &= !son; // reprise depuis la page
            }
            Signal::Pause(oui) => o.pause = oui,
            Signal::PleinEcran(plein) => {
                if regarde && plein != self.plein_ecran {
                    self.onglets.activer(id);
                    self.plein_ecran = plein;
                    self.fenetre
                        .set_fullscreen(plein.then_some(Fullscreen::Borderless(None)));
                }
            }
        }
    }

    fn aller(&mut self, id: Id, url: String) {
        let url = adresse::avec_resume(&url).unwrap_or(url);
        let Some(o) = self.onglets.trouver(id) else {
            return;
        };
        o.situer(url.clone());
        let apres_erreur = o.erreur.take().is_some();
        o.charge = true;
        let ouverte = match self.vues.get(&id) {
            Some(vue) => {
                if apres_erreur {
                    signaler_echec(plateforme::guetter_le_dessin(vue));
                    self.attentes.insert(id, Instant::now() + ATTENTE);
                }
                vue.load_url(&url).map_err(Into::into)
            }
            None => self.ouvrir_vue(id, &url),
        };
        if let Err(e) = ouverte {
            eprintln!("onglet {id} : {e}");
            if let Some(o) = self.onglets.trouver(id) {
                o.charge = false;
                o.erreur = Some(Erreur {
                    code: "plantage",
                    adresse: url,
                });
            }
        }
        if id == self.id_actif() {
            if self.volet.is_some() && self.largeur_du_site() < SITE_MIN {
                self.volet = None; // il cacherait la page demandée
            }
            self.placer();
            self.donner_clavier();
        }
    }

    /// Une vue de l'espace affiché ; s'il n'en a pas d'ouverte, une provisoire, à lâcher ensuite.
    fn vue_de_l_espace(&mut self) -> Option<&WebView> {
        let ici = self.onglets.liste();
        let ouverte = ici
            .iter()
            .map(|o| o.id)
            .find(|id| self.vues.contains_key(id));
        if let Some(id) = ouverte {
            return self.vues.get(&id);
        }
        let vue = plateforme::regler(WebViewBuilder::new_with_web_context(&mut self.contexte));
        self.menage = plateforme::dans_le_profil(vue, self.espaces.actif())
            .with_visible(false)
            .with_focused(false)
            .build_as_child(&self.fenetre)
            .inspect_err(|e| eprintln!("espace : {e}"))
            .ok();
        self.menage.as_ref()
    }

    /// Après un changement : dans les espaces ouverts, tout de suite ; dans les autres, à leur prochaine page.
    fn accorder_extensions(&mut self) -> Resultat<()> {
        self.fermer_extension();
        self.accordes.clear();
        let actif = self.espaces.actif().to_string();
        let poses = self.extensions.poses(&actif);
        let Some(vue) = self.vue_de_l_espace() else {
            return Err("aucune vue".into());
        };
        let posees = plateforme::poser_extensions(vue, poses);
        self.garder(&actif);
        self.menage = None;
        posees?;
        self.accordes.insert(actif.clone());
        self.extensions.noter_poses(&actif)?;
        let autres: Vec<(Id, String)> = (self.vues.keys())
            .filter_map(|id| Some((*id, self.onglets.trouver(*id)?.espace.clone())))
            .collect();
        for (id, espace) in autres {
            if let Some(vue) = self.vues.remove(&id) {
                self.accorder_l_espace(&espace, &vue);
                self.vues.insert(id, vue);
            }
        }
        Ok(())
    }

    /// Une fois par espace, avant sa première page.
    fn accorder_l_espace(&mut self, espace: &str, vue: &WebView) {
        if fichiers::prive() || self.accordes.contains(espace) {
            return;
        }
        let poses = self.extensions.poses(espace);
        if !poses.is_empty() {
            match plateforme::poser_extensions(vue, poses) {
                Ok(()) => {
                    let attendait = !self.extensions.en_attente(espace).is_empty();
                    signaler_echec(self.extensions.noter_poses(espace));
                    if attendait {
                        self.montrer_extensions(None);
                    }
                }
                Err(e) => eprintln!("extensions : {e}"),
            }
        }
        self.garder(espace);
        self.accordes.insert(espace.into());
    }

    /// Une page vide de Google, dans le profil de l'espace : les cookies ne quittent pas le moteur.
    fn changer_les_services(&self, service: Service, present: bool) {
        let dossier = self.espaces.dossier(self.espaces.actif());
        signaler_echec(comptes::changer(&dossier, service, present));
        self.montrer_les_services();
    }

    fn montrer_les_services(&self) {
        let liste = comptes::ajoutes(&self.espaces.dossier(self.espaces.actif()));
        let script = format!("afficherServices({})", json!(liste));
        noter(Some(self.interface.evaluate_script(&script)));
    }

    fn oublier_service(&mut self, service: Service) {
        let vers = self.canal.clone();
        if let Some(vue) = self.vue_de_l_espace() {
            signaler_echec(plateforme::oublier_service(vue, service, move || {
                _ = vers.send_event(Evenement::Oublie(service))
            }));
        }
    }

    fn chercher_les_comptes(&mut self) {
        match self.page_de_google() {
            Ok(vue) => self.comptes = Some(vue),
            Err(e) => {
                self.quitte_google = false;
                eprintln!("comptes : {e}");
            }
        }
    }

    fn page_de_google(&mut self) -> Resultat<WebView> {
        let (prete, reponse) = (self.canal.clone(), self.canal.clone());
        let vue = plateforme::regler(WebViewBuilder::new_with_web_context(&mut self.contexte));
        let vue = plateforme::dans_le_profil(vue, self.espaces.actif())
            .with_visible(false)
            .with_focused(false)
            .with_url(format!("{GOOGLE}robots.txt"))
            .with_navigation_handler(|url| url.starts_with(GOOGLE))
            .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
            .with_on_page_load_handler(move |etat, _| {
                if matches!(etat, wry::PageLoadEvent::Finished) {
                    _ = prete.send_event(Evenement::ComptesPrets);
                }
            })
            .with_ipc_handler(move |m| {
                _ = reponse.send_event(Evenement::Comptes(m.body().clone()));
            })
            .build_as_child(&self.fenetre)?;
        Ok(vue)
    }

    fn garder(&mut self, espace: &str) {
        let active = self.extensions.liste().iter().any(|e| e.actif);
        if !active || self.gardiennes.contains_key(espace) {
            return;
        }
        let lien = self.canal.clone();
        let vue = plateforme::regler(WebViewBuilder::new_with_web_context(&mut self.contexte));
        match plateforme::dans_le_profil(vue, espace)
            // `extensions.js` la reconnaît à sa taille.
            .with_bounds(wry::Rect {
                position: tao::dpi::PhysicalPosition::new(0, 0).into(),
                size: tao::dpi::PhysicalSize::new(1, 1).into(),
            })
            .with_visible(false)
            .with_focused(false)
            .with_new_window_req_handler(move |url, _| fenetre_d_extension(url, &lien))
            .build_as_child(&self.fenetre)
        {
            Ok(vue) => _ = self.gardiennes.insert(espace.into(), vue),
            Err(e) => eprintln!("extensions : {e}"),
        }
    }

    /// `demandes` : des sources, et la version déjà installée ou rien. L'une après l'autre.
    fn preparer_extensions(&self, demandes: Vec<(String, String)>, seule: bool) {
        if demandes.is_empty() {
            return;
        }
        let fenetre = plateforme::numero(&self.fenetre);
        let vers = self.canal.clone();
        std::thread::spawn(move || {
            for (n, (source, version)) in demandes.iter().enumerate() {
                let suite = extensions::preparer(
                    source,
                    &plateforme::dossier_donnees(),
                    &format!("{}-{n}", millisecondes()),
                    version,
                    || plateforme::choisir_dossier(fenetre),
                );
                _ = vers.send_event(Evenement::Extension(suite, seule));
            }
        });
    }

    /// `seule` : une mise à jour que personne n'a demandée. Sans nouveau droit, elle attend le prochain
    /// démarrage : remplacer tout de suite un gestionnaire de mots de passe refermerait son coffre. Sinon, la personne choisit.
    fn proposer(&mut self, suite: Suite, seule: bool) {
        if seule {
            // Hors ligne, par exemple : on réessaie dans une heure. Sinon, pas avant demain.
            if !matches!(suite, Suite::Echec(_)) {
                signaler_echec(self.extensions.noter_verification(maintenant()));
            }
            match suite {
                Suite::Prete(e) => {
                    let mut attendent = self.proposee.iter().chain(&self.a_proposer);
                    let attend = attendent.any(|p| p.id == e.id);
                    let version = self.extensions.trouver(&e.id).map(|e| &e.version);
                    // Supprimée, déjà mise à jour ou déjà proposée entre-temps.
                    if version.is_none_or(|v| *v == e.version) || attend {
                        return signaler_echec(self.extensions.oublier(&e));
                    }
                    if self.extensions.sans_nouveau_droit(&e) {
                        signaler_echec(self.extensions.installer(*e));
                    } else {
                        self.a_proposer.push(*e);
                        self.proposer_la_suivante();
                    }
                    self.montrer_extensions(None);
                }
                Suite::AJour | Suite::Annulee | Suite::Echec(_) => {}
            }
            return;
        }
        let mot = match suite {
            Suite::Prete(e) => {
                self.refuser_extension();
                self.proposee = Some(*e);
                None
            }
            Suite::AJour => Some("aJour"),
            Suite::Annulee => None,
            Suite::Echec(cle) => Some(cle),
        };
        self.montrer_extensions(mot);
    }

    fn refuser_extension(&mut self) {
        if let Some(e) = self.proposee.take() {
            signaler_echec(self.extensions.oublier(&e));
        }
    }

    fn proposer_la_suivante(&mut self) {
        while self.proposee.is_none()
            && let Some(e) = self.a_proposer.pop()
        {
            if self.extensions.trouver(&e.id).is_some() {
                self.proposee = Some(e);
            } else {
                signaler_echec(self.extensions.oublier(&e)); // supprimée entre-temps
            }
        }
    }

    /// `mot` : clé d'un message à montrer.
    fn montrer_extensions(&self, mot: Option<&str>) {
        let etat = json!({
            "liste": self.extensions.liste(),
            "proposee": self.proposee,
            "enAttente": self.extensions.en_attente(self.espaces.actif()),
            "mot": mot,
        });
        let script = format!("afficherExtensions({etat})");
        noter(Some(self.interface.evaluate_script(&script)));
    }

    fn fermer_extension(&mut self) {
        if let Some((id, vue)) = self.ouverte.take() {
            self.fenetre_extension.set_visible(false);
            drop(vue);
            self.fermee = Some((id, Instant::now()));
        }
    }

    fn ouvrir_extension(&mut self, id: &str, droite: f64, haut: f64, bas: f64) -> Resultat<()> {
        self.fermer_extension();
        let vient_de_fermer = |(f, quand): &(String, Instant)| {
            f == id && quand.elapsed() < Duration::from_millis(300)
        };
        if self.fermee.take().is_some_and(|f| vient_de_fermer(&f)) {
            return Ok(());
        }
        let Some(e) = self.extensions.trouver(id).filter(|e| e.actif) else {
            return Ok(());
        };
        let chez_elle = format!("chrome-extension://{}/", e.id);
        let adresse = format!("{chez_elle}{}", e.page);
        let espace = self.espaces.actif().to_string();
        let regardee = self.onglets.actif().filter(|o| o.montre_le_site());
        let script = extensions::script(regardee.map_or("", |o| &o.adresse));
        let (lien, mesure) = (self.canal.clone(), self.canal.clone());
        let vue = plateforme::regler(WebViewBuilder::new_with_web_context(&mut self.contexte));
        let vue = plateforme::dans_le_profil(vue, &espace)
            .with_focused(false)
            .with_devtools(cfg!(debug_assertions))
            .with_navigation_handler(move |url| url.starts_with(&chez_elle) || url == "about:blank")
            .with_ipc_handler(move |m| {
                if let Ok(largeur) = m.body().parse() {
                    _ = mesure.send_event(Evenement::LargeurExtension(largeur));
                }
            })
            .with_new_window_req_handler(move |url, _| {
                _ = lien.send_event(Evenement::FermerExtension(false));
                fenetre_d_extension(url, &lien)
            })
            .build(&self.fenetre_extension)?;
        self.accorder_l_espace(&espace, &vue);
        signaler_echec(plateforme::mettre_theme(&vue, self.reglages.theme));
        plateforme::poser_script(&vue, "", &script)?;
        vue.load_url(&adresse)?;

        // ponytail: la taille de Bitwarden pour toutes, élargie au besoin ; une plus petite garde du vide autour.
        let taille = self.taille();
        let largeur = EXTENSION.0.min(taille.width - 20.0);
        // Onglets sur le côté, le bouton est en bas de la fenêtre : elle s'ouvre alors au-dessus.
        let (dessus, dessous) = (haut - 17.0, taille.height - bas - 17.0);
        let hauteur = EXTENSION.1.min(dessus.max(dessous));
        let y = if dessous >= dessus {
            bas + 7.0
        } else {
            haut - 7.0 - hauteur
        };
        let coin = self.fenetre.inner_position()?;
        let [x, y, l, h] = self.en_pixels([(droite - largeur).max(10.0), y, largeur, hauteur]);
        let f = &self.fenetre_extension;
        f.set_outer_position(tao::dpi::PhysicalPosition::new(coin.x + x, coin.y + y));
        f.set_inner_size(tao::dpi::PhysicalSize::new(l, h));
        f.set_visible(true);
        noter(Some(vue.focus()));
        let vers = self.canal.clone();
        plateforme::brancher_fermeture(&vue, move |clavier| {
            _ = vers.send_event(Evenement::FermerExtension(clavier))
        })?;
        self.ouverte = Some((id.into(), vue));
        Ok(())
    }

    /// Son bord droit ne bouge pas, et elle reste dans la fenêtre. Chrome s'arrête aussi à 800.
    fn elargir_extension(&mut self, voulue: f64) {
        let max = 800.0_f64.min(self.taille().width - 20.0);
        let [_, _, voulue, _] = self.en_pixels([0.0, 0.0, voulue.clamp(0.0, max), 0.0]);
        let f = &self.fenetre_extension;
        let (Ok(place), Ok(coin)) = (f.outer_position(), self.fenetre.inner_position()) else {
            return;
        };
        let avant = f.inner_size();
        let plus = voulue - avant.width as i32;
        if plus > 0 {
            let x = (place.x - plus).max(coin.x + 10);
            f.set_outer_position(tao::dpi::PhysicalPosition::new(x, place.y));
            f.set_inner_size(tao::dpi::PhysicalSize::new(voulue as u32, avant.height));
        }
    }

    /// Une vue de site : aucun canal vers nos commandes ; le seul protocole à nous est celui des PDF (`pdf.rs`).
    fn ouvrir_vue(&mut self, id: Id, url: &str) -> Resultat<()> {
        let (titre, lien, moteur, touches) = (
            self.canal.clone(),
            self.canal.clone(),
            self.canal.clone(),
            self.canal.clone(),
        );
        let espace = self.onglets.trouver(id).map(|o| o.espace.clone());
        let pdfs = self.pdfs.clone();
        let vue = plateforme::regler(WebViewBuilder::new_with_web_context(&mut self.contexte));
        let vue = plateforme::dans_le_profil(vue, espace.as_deref().unwrap_or(PERSONNEL))
            .with_custom_protocol(pdf::PROTOCOLE.into(), move |_, d| pdfs.servir(&d))
            .with_visible(false)
            .with_focused(false)
            .with_devtools(true)
            .with_document_title_changed_handler(move |t| {
                _ = titre.send_event(Evenement::Titre(id, t))
            })
            .with_new_window_req_handler(move |url, details| {
                // Une fenêtre avec une taille est en général une connexion (« Se connecter avec… ») :
                // elle doit pouvoir répondre à sa page, ce qu'un onglet à part ne permet pas.
                if details.size.is_some() && (adresse::est_web(&url) || url == "about:blank") {
                    return NewWindowResponse::Allow;
                }
                if url.starts_with(SIGNAL_DERRIERE) {
                    let cible = url::Url::parse(&url).ok();
                    let cible = cible.and_then(|u| Some(u.query_pairs().next()?.1.into_owned()));
                    if let Some(cible) = cible.filter(|c| adresse::est_web(c)) {
                        _ = lien.send_event(Evenement::Lien(id, cible, true));
                    }
                } else if url == SIGNAL_STORE {
                    _ = lien.send_event(Evenement::AjouterDuStore(id));
                } else if adresse::est_web(&url) {
                    let _ = lien.send_event(Evenement::Lien(id, url, false));
                }
                NewWindowResponse::Deny
            })
            .build_as_child(&self.fenetre)?;
        let vers = self.canal.clone();
        plateforme::brancher_pages_d_extension(&vue, move |url| {
            _ = vers.send_event(Evenement::LienExtension(url))
        })?;
        plateforme::brancher_onglet(&vue, move |s| {
            _ = moteur.send_event(Evenement::Moteur(id, s))
        })?;
        let page = Rc::new(Page::default());
        let vers = self.canal.clone();
        plateforme::brancher_blocage(&vue, self.bloqueur.clone(), page.clone(), move || {
            _ = vers.send_event(Evenement::Moteur(id, Signal::Blocage))
        })?;
        self.pages.insert(id, page);
        let vers = self.canal.clone();
        let dossier = self.espaces.dossier(espace.as_deref().unwrap_or(PERSONNEL));
        plateforme::brancher_droits(&vue, dossier, move |d| {
            _ = vers.send_event(Evenement::Moteur(id, Signal::Refus(d)))
        })?;
        let vers = self.canal.clone();
        plateforme::brancher_telechargements(&vue, self.operations.clone(), move |n, suivi| {
            _ = vers.send_event(Evenement::Telechargement(id, n, suivi))
        })?;
        plateforme::brancher_raccourcis(
            &vue,
            Box::new(move |r| _ = touches.send_event(Evenement::Raccourci(r))),
        )?;
        signaler_echec(plateforme::mettre_theme(&vue, self.reglages.theme));
        let vers = self.canal.clone();
        plateforme::brancher_dessin(&vue, move |s| _ = vers.send_event(Evenement::Moteur(id, s)))?;
        plateforme::guetter_le_dessin(&vue)?;
        self.attentes.insert(id, Instant::now() + ATTENTE);
        self.scripts.remove(&id);
        self.tenir_le_script(id, &vue);
        let vers = self.canal.clone();
        let cadres =
            plateforme::brancher_son(&vue, move |s| _ = vers.send_event(Evenement::Moteur(id, s)))?;
        self.cadres.insert(id, cadres);
        if let Some(o) = self.onglets.trouver(id) {
            (o.son, o.pause) = (false, false);
            if o.muet {
                plateforme::couper_son(&vue, true)?;
            }
        }
        self.accorder_l_espace(espace.as_deref().unwrap_or(PERSONNEL), &vue);
        // Après les branchements, pour ne manquer aucun signal.
        vue.load_url(url)?;
        self.vues.insert(id, vue);
        Ok(())
    }

    /// Les vues regardées seulement : les autres peuvent être figées, et s'accordent quand on y revient.
    fn tenir_les_scripts(&mut self) {
        for id in self.regardes() {
            if let Some(vue) = self.vues.remove(&id) {
                self.tenir_le_script(id, &vue);
                self.vues.insert(id, vue);
            }
        }
    }

    /// Vaut dès la prochaine page de cet onglet.
    fn tenir_le_script(&mut self, id: Id, vue: &WebView) {
        let espace = self.onglets.trouver(id).map(|o| o.espace.clone());
        let libres = &self.reglages.sans_blocage;
        let mut voulu = include_str!("liens.js").replacen("%SIGNAL%", SIGNAL_DERRIERE, 1);
        voulu += &blocage::script_youtube(libres);
        if let Some(e) = espace.filter(|_| self.reglages.empreinte) {
            voulu += &self.empreinte.script(&e, libres);
        }
        let (pose, cle) = self.scripts.remove(&id).unwrap_or_default();
        if pose == voulu {
            self.scripts.insert(id, (pose, cle));
            return;
        }
        match plateforme::poser_script(vue, &cle, &voulu) {
            Ok(cle) => _ = self.scripts.insert(id, (voulu, cle)),
            Err(e) => eprintln!("scripts : {e}"),
        }
    }

    pub fn actualiser(&self) {
        self.placer();
        let Some(actif) = self.onglets.actif() else {
            return;
        };
        let titre = if actif.titre.is_empty() {
            &actif.adresse
        } else {
            &actif.titre
        };
        self.fenetre.set_title(&match titre.as_str() {
            "" => "Hivora Browser".to_string(),
            t if fichiers::prive() => format!("{t} — Hivora Browser (privé)"),
            t => format!("{t} — Hivora Browser"),
        });
        let prive = fichiers::prive();
        // En privé, on reste dans l'espace d'où l'on vient.
        let espaces = self.espaces.liste().iter();
        let espaces: Vec<_> = espaces
            .filter(|e| !prive || e.id == self.espaces.actif())
            .collect();
        // Du JSON est aussi du JavaScript valide : rien ne peut sortir de la valeur.
        let etat = json!({
            "onglets": self.onglets.liste(),
            "version": env!("CARGO_PKG_VERSION"),
            "actif": actif.id,
            "paires": self.onglets.paires(),
            "fixe": self.onglets.fixe(),
            // Celle qu'on voit : pas en plein écran, ni si la place manque.
            "duo": self.duo(),
            "scindable": self.assez_large(),
            "attentes": self.attentes.keys().collect::<Vec<_>>(),
            "attend": actif.montre_le_site() && self.attentes.contains_key(&actif.id),
            "reglages": self.reglages,
            "maj": self.maj.montrer(),
            "groupes": self.onglets.groupes(),
            "espaces": espaces,
            "prive": prive,
            "espace": self.espaces.actif(),
            "dossier": self.espaces.dossier(self.espaces.actif()),
            "aRouvrir": self.onglets.a_rouvrir(),
            "volet": self.volet,
            "enCours": self.telechargements.nombre_en_cours(),
            "prevenue": self.prevenue,
            // Rien tant que les listes ne sont pas arrivées.
            "blocage": self.bloqueur.pret().then(|| self.bloqueur.actif_sur(&actif.adresse)),
            "droits": self.droits.sites(),
            "bloquesAujourdhui": self.bilan.bloques(&plateforme::aujourd_hui()),
            "agrandie": self.fenetre.is_maximized(),
        });
        noter(Some(
            self.interface.evaluate_script(&format!("afficher({etat})")),
        ));
    }

    /// Le clavier passe au champ de ce nom.
    fn nommer(&self, genre: &str, quoi: serde_json::Value) {
        noter(Some(self.interface.focus()));
        let script = format!("nommer{genre}({quoi})");
        noter(Some(self.interface.evaluate_script(&script)));
    }

    fn montrer_meteo(&self) {
        let script = format!("afficherMeteo({})", self.meteo.montrer());
        noter(Some(self.interface.evaluate_script(&script)));
    }

    fn chercher_maj(&mut self, demandee: bool) {
        if self.maj.commencer(demandee, maintenant()) {
            let canal = self.canal.clone();
            std::thread::spawn(move || {
                _ = canal.send_event(Evenement::Maj(connu(maj::chercher())))
            });
        }
    }

    fn demander_la_meteo(&mut self) {
        let Some(villes) = self.meteo.a_demander(maintenant()) else {
            return;
        };
        let canal = self.canal.clone();
        std::thread::spawn(move || {
            let previsions = meteo::prevoir(&villes, maintenant());
            _ = canal.send_event(Evenement::Meteo(connu(previsions)));
        });
    }

    /// À part de l'état : il peut contenir une photo.
    fn montrer_profil(&self) {
        let script = format!("afficherProfil({})", json!(self.profil));
        noter(Some(self.interface.evaluate_script(&script)));
    }

    /// À part de l'état : la liste contient des images et change rarement.
    fn montrer_favoris(&self) {
        noter(Some(self.interface.evaluate_script(&format!(
            "afficherFavoris({})",
            json!(self.favoris.contenu())
        ))));
    }

    fn rail(&self) -> f64 {
        if self.reglages.rail { RAIL } else { 0.0 }
    }

    fn taille(&self) -> TailleFenetre<f64> {
        self.fenetre
            .inner_size()
            .to_logical(self.fenetre.scale_factor())
    }

    /// Quand un volet est ouvert.
    fn largeur_du_site(&self) -> f64 {
        let colonne = if self.reglages.cote { COLONNE } else { 0.0 };
        self.taille().width - self.rail() - colonne - VOLET
    }

    fn volet_a_cote(&self) -> bool {
        self.volet.is_some() && !self.plein_ecran
    }

    /// Tout ce que l'interface laisse aux sites.
    fn zone(&self) -> Place {
        let taille = self.taille();
        let (x, y) = match (self.plein_ecran, self.reglages.cote) {
            (true, _) => (0.0, 0.0),
            (false, true) => (self.rail() + COLONNE, BANDE),
            (false, false) if self.onglets.se_repose() => (self.rail(), HAUT + REPOS),
            (false, false) => (self.rail(), HAUT),
        };
        // Le volet est contre la colonne, ou à droite si les onglets sont en haut.
        let (x, l) = match (self.volet_a_cote(), self.reglages.cote) {
            (true, true) => (x + VOLET, self.largeur_du_site()),
            (true, false) => (x, self.largeur_du_site()),
            _ => (x, taille.width - x),
        };
        [x, y, l.max(1.0), (taille.height - y).max(1.0)]
    }

    /// Pour deux sites.
    fn assez_large(&self) -> bool {
        self.zone()[2] >= 2.0 * (SITE_MIN + TOUR) + SEPARATION
    }

    /// Les deux onglets à montrer côte à côte. Sinon, l'actif est seul.
    fn duo(&self) -> Option<Paire> {
        let paire = self.onglets.affichee();
        paire.filter(|_| !self.plein_ecran && self.assez_large())
    }

    /// Place l'interface et montre par-dessus les sites regardés.
    fn placer(&self) {
        let Some(actif) = self.onglets.actif() else {
            return;
        };
        let taille = self.taille();
        if taille.width < 1.0 || taille.height < 1.0 {
            return; // réduite
        }
        noter(Some(self.interface.set_bounds(Rect {
            position: LogicalPosition::new(0.0, 0.0).into(),
            size: LogicalSize::new(taille.width, taille.height).into(),
        })));
        let volet = self.volet_a_cote();
        let places = match self.duo() {
            Some(p) => {
                let [gauche, droite] = partager(self.zone(), p.part);
                vec![(p.gauche, gauche), (p.droite, droite)]
            }
            None => vec![(actif.id, self.zone())],
        };
        let cachee = !self.profil.fait || volet && self.largeur_du_site() < SITE_MIN;
        let liste = self.onglets.liste();
        let montre = |id: Id| !cachee && liste.iter().any(|o| o.id == id && o.montre_le_site());
        let sites: Vec<_> = places
            .into_iter()
            .filter(|(id, _)| montre(*id))
            .filter_map(|(id, place)| Some((id, self.vues.get(&id)?, place)))
            .collect();
        let mut glisse = false;
        for (id, vue, place) in &sites {
            glisse |= self.poser(*id, vue, volet, *place);
            // Visible mais derrière : le moteur dessine la page sans qu'on la voie vide.
            let devant = !self.attentes.contains_key(id);
            signaler_echec(plateforme::mettre_devant(vue, devant));
            noter(Some(vue.set_visible(true)));
        }
        if glisse {
            let (canal, debut) = (self.canal.clone(), Instant::now());
            plateforme::a_chaque_image(move || {
                canal.send_event(Evenement::Image).is_ok()
                    && debut.elapsed() < GLISSEMENT + Duration::from_millis(50)
            });
        }
        let affiche = |id: &Id| sites.iter().any(|(i, ..)| i == id);
        self.posees.borrow_mut().retain(|id, _| affiche(id));
        self.glissements.borrow_mut().retain(|id, _| affiche(id));
        for (_, vue) in self.vues.iter().filter(|(id, _)| !affiche(id)) {
            noter(Some(vue.set_visible(false)));
        }
    }

    /// Pose un site. Quand un volet s'ouvre ou se ferme, il y glisse : vrai si le trajet commence.
    fn poser(&self, id: Id, vue: &WebView, volet: bool, place: Place) -> bool {
        let avant = self.posees.borrow_mut().insert(id, (volet, place));
        let mut glissements = self.glissements.borrow_mut();
        let en_cours = glissements.get(&id).copied();
        if let Some((v, p)) = avant {
            if p == place && en_cours.is_some() {
                return false;
            }
            if v != volet
                && (p[1], p[3]) == (place[1], place[3])
                && !self.attentes.contains_key(&id)
                && plateforme::animations()
            {
                let debut = Instant::now();
                let de = en_cours.map_or(p, |g| g.place(debut).unwrap_or(g.vers));
                let vers = place;
                glissements.insert(id, Glissement { de, vers, debut });
                // La page garde sa plus grande largeur pendant le trajet : elle n'est refaite qu'une fois.
                let [_, _, l, h] = self.en_pixels([0.0, 0.0, p[2].max(place[2]), place[3]]);
                signaler_echec(plateforme::etendre_page(vue, l, h));
                return true;
            }
        }
        glissements.remove(&id);
        let [x, y, l, h] = place;
        noter(Some(vue.set_bounds(Rect {
            position: LogicalPosition::new(x, y).into(),
            size: LogicalSize::new(l, h).into(),
        })));
        false
    }

    /// Une image des glissements en cours.
    fn glisser(&self) {
        let maintenant = Instant::now();
        let mut arrive = false;
        self.glissements.borrow_mut().retain(|id, g| {
            let place = g.place(maintenant);
            if let (Some(place), Some(vue)) = (place, self.vues.get(id)) {
                signaler_echec(plateforme::poser_cadre(vue, self.en_pixels(place)));
            }
            arrive |= place.is_none();
            place.is_some()
        });
        if arrive {
            self.placer();
        }
    }

    fn en_pixels(&self, place: Place) -> [i32; 4] {
        place.map(|v| (v * self.fenetre.scale_factor()).round() as i32)
    }

    /// L'onglet actif vient de changer : le clavier va au site, ou à l'adresse s'il n'y en a pas.
    fn changer_d_onglet(&mut self) {
        if std::mem::take(&mut self.plein_ecran) {
            self.fenetre.set_fullscreen(None);
        }
        self.tenir_les_veilles();
        self.placer();
        self.tenir_les_scripts();
        self.donner_clavier();
    }

    fn donner_clavier(&self) {
        match self
            .onglets
            .actif()
            .filter(|o| o.montre_le_site() && self.profil.fait)
            .and_then(|o| self.vues.get(&o.id))
        {
            Some(vue) => noter(Some(vue.focus())),
            None => self.viser_adresse(),
        }
    }

    fn viser_adresse(&self) {
        noter(Some(self.interface.focus()));
        noter(Some(self.interface.evaluate_script("viserAdresse()")));
    }

    fn id_actif(&self) -> Id {
        self.onglets.id_actif()
    }
}

/// La place de deux sites dans la zone. Le même calcul est fait par `#duo` dans `ui/style.css`.
fn partager([x, y, l, h]: Place, part: f64) -> [Place; 2] {
    let libre = l - 2.0 * TOUR - SEPARATION;
    let (haut, hauteur) = (y + TOUR, (h - 2.0 * TOUR).max(1.0));
    let gauche = libre * part;
    [
        [x + TOUR, haut, gauche, hauteur],
        [
            x + TOUR + gauche + SEPARATION,
            haut,
            libre - gauche,
            hauteur,
        ],
    ]
}

/// Le service météo a pu ne pas répondre : hors ligne, ce n'est pas une panne.
fn connu<T>(reponse: std::io::Result<T>) -> Option<T> {
    reponse.inspect_err(|e| eprintln!("météo : {e}")).ok()
}

/// En secondes depuis 1970.
fn maintenant() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn millisecondes() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// Une action refusée par le moteur ou le système ne doit pas fermer le navigateur.
fn signaler_echec<E: std::fmt::Display>(resultat: Result<(), E>) {
    if let Err(e) = resultat {
        eprintln!("échec : {e}");
    }
}

fn noter(resultat: Option<wry::Result<()>>) {
    signaler_echec(resultat.unwrap_or(Ok(())));
}

pub fn servir(demande: &Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    macro_rules! fichier {
        ($genre:literal, $chemin:literal) => {
            (
                200,
                $genre,
                include_bytes!(concat!("../ui/", $chemin)).as_slice(),
            )
        };
    }
    let (etat, genre, corps) = match demande.uri().path() {
        "/" => fichier!("text/html; charset=utf-8", "index.html"),
        "/panneau" => fichier!("text/html; charset=utf-8", "panneau.html"),
        "/extensions.js" => fichier!("text/javascript; charset=utf-8", "extensions.js"),
        "/comptes.js" => fichier!("text/javascript; charset=utf-8", "comptes.js"),
        "/suggestions.js" => {
            fichier!("text/javascript; charset=utf-8", "suggestions.js")
        }
        "/panneaux.js" => fichier!("text/javascript; charset=utf-8", "panneaux.js"),
        "/style.css" => fichier!("text/css; charset=utf-8", "style.css"),
        "/textes.js" => fichier!("text/javascript; charset=utf-8", "textes.js"),
        "/fonds.js" => fichier!("text/javascript; charset=utf-8", "fonds.js"),
        "/meteo.js" => fichier!("text/javascript; charset=utf-8", "meteo.js"),
        "/accueil.js" => fichier!("text/javascript; charset=utf-8", "accueil.js"),
        "/app.js" => fichier!("text/javascript; charset=utf-8", "app.js"),
        "/licences.txt" => fichier!("text/plain; charset=utf-8", "licences.txt"),
        "/installateur" => fichier!("text/html; charset=utf-8", "installateur.html"),
        "/installateur.js" => fichier!("text/javascript; charset=utf-8", "installateur.js"),
        "/installateur.css" => fichier!("text/css; charset=utf-8", "installateur.css"),
        "/logo.svg" => fichier!("image/svg+xml", "logo.svg"),
        "/outfit.woff2" => fichier!("font/woff2", "polices/outfit-latin-wght-normal.woff2"),
        "/mono.woff2" => fichier!(
            "font/woff2",
            "polices/jetbrains-mono-latin-wght-normal.woff2"
        ),
        _ => (404, "text/plain", b"".as_slice()),
    };
    Response::builder()
        .status(etat)
        .header("Content-Type", genre)
        .header(
            "Content-Security-Policy",
            "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
        )
        .body(Cow::Borrowed(corps))
        .expect("réponse fixe valide")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn les_licences_suivent_les_dependances() {
        let (verrou, manifeste) = (include_str!("../Cargo.lock"), include_str!("../Cargo.toml"));
        let verrou = verrou.replace('\r', "");
        let texte = include_str!("../ui/licences.txt");
        let cites: Vec<_> = texte
            .lines()
            .filter_map(|l| l.strip_prefix("- ")?.split_once(" ("))
            .filter_map(|(paquet, _)| paquet.split_once(' '))
            .collect();
        assert!(cites.len() > 50);
        for (nom, version) in &cites {
            let ligne = format!("name = \"{nom}\"\nversion = \"{version}\"\n");
            assert!(
                verrou.contains(&ligne),
                "{nom} {version} : relancer essais/licences.mjs"
            );
        }
        let directes = manifeste.split("[dependencies]").nth(1).unwrap();
        let directes = directes.split("[target").next().unwrap();
        for nom in directes.lines().filter_map(|l| l.split_once(" = ")) {
            assert!(
                cites.iter().any(|(n, _)| *n == nom.0),
                "{} : licence absente",
                nom.0
            );
        }
    }

    #[test]
    fn deux_sites_remplissent_la_zone() {
        let [g, d] = partager([0.0, 88.0, 1022.0, 700.0], 0.25);
        assert_eq!(g, [5.0, 93.0, 250.0, 690.0]);
        assert_eq!(d, [267.0, 93.0, 750.0, 690.0]);
    }

    #[test]
    fn un_glissement_part_avance_et_arrive() {
        let debut = Instant::now();
        let (de, vers) = ([0.0, 88.0, 1000.0, 700.0], [340.0, 88.0, 660.0, 700.0]);
        let g = Glissement { de, vers, debut };
        assert_eq!(g.place(debut), Some(de));
        let [x, y, l, h] = g.place(debut + GLISSEMENT / 2).unwrap();
        assert!(x > 170.0 && x < 340.0, "vite au début, doux à la fin : {x}");
        assert_eq!(
            (x + l, y, h),
            (1000.0, 88.0, 700.0),
            "le bord droit ne bouge pas"
        );
        assert_eq!(g.place(debut + GLISSEMENT), None);
    }
}
