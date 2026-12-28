//! Ce que l'interface peut demander. Les sites n'ont aucun canal vers ici.

use serde::{Deserialize, Serialize};

use crate::adresse::Moteur;
use crate::comptes::Service;
use crate::droits::Droit;
use crate::espaces::Couleur;
use crate::meteo::Ville;
use crate::onglets::Id;
use crate::profil::Changement;
use crate::reglages::{Sombre, Theme};

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Commande {
    /// L'interface est chargée et attend l'état.
    Pret,
    Nouveau,
    Fermer {
        id: Id,
    },
    Activer {
        id: Id,
    },
    Naviguer {
        texte: String,
    },
    Precedent,
    Suivant,
    Recharger,
    /// Ajoute la page affichée aux favoris, ou l'en retire.
    BasculerFavori,
    RetirerFavori {
        adresse: String,
    },
    RenommerFavori {
        adresse: String,
        titre: String,
    },
    /// Une adresse tapée dans le volet des favoris.
    AjouterFavori {
        texte: String,
    },
    /// En accès rapide, ou seulement dans le volet des favoris.
    MontrerFavori {
        adresse: String,
        montre: bool,
    },
    /// L'interface a fini sa transition : le site attendu passe devant.
    MontrerSite {
        id: Id,
    },
    /// Ouvre le champ de son nom, après un choix dans un menu.
    NommerFavori {
        adresse: String,
    },
    /// Avec ce favori dedans, s'il y en a un.
    CreerDossier {
        adresse: Option<String>,
        /// Sans nom, le volet s'ouvre pour le demander.
        nom: Option<String>,
    },
    NommerDossier {
        id: u32,
    },
    RenommerDossier {
        id: u32,
        nom: String,
    },
    /// Ses favoris en sortent.
    SupprimerDossier {
        id: u32,
    },
    /// Sans dossier : hors de tout dossier.
    RangerFavori {
        adresse: String,
        dossier: Option<u32>,
    },
    /// Juste avant ou après un autre favori, dans son dossier.
    PlacerFavori {
        adresse: String,
        repere: String,
        apres: bool,
    },
    /// Quels autres navigateurs ont des favoris à reprendre.
    ChercherImports,
    Importer {
        source: String,
    },
    /// Juste avant cet onglet, ou au bout ; dans ce groupe, si la place le permet.
    DeplacerOnglets {
        ids: Vec<Id>,
        avant: Option<Id>,
        groupe: Option<u32>,
    },
    /// Sur la ligne de repos, ou de retour dans la rangée sans l'ouvrir.
    Reposer {
        ids: Vec<Id>,
        repos: bool,
    },
    /// Sans groupe : un nouveau.
    Grouper {
        ids: Vec<Id>,
        groupe: Option<u32>,
    },
    Degrouper {
        ids: Vec<Id>,
    },
    /// Montre `avec` à côté de `id` ; sans lui, un onglet neuf demande quoi y mettre.
    Accoler {
        id: Id,
        avec: Option<Id>,
    },
    /// Deux onglets prennent la place l'un de l'autre.
    Permuter {
        a: Id,
        b: Id,
    },
    /// Garder cet onglet d'un côté ; les autres s'affichent en face.
    Figer {
        id: Id,
        gauche: bool,
    },
    Liberer,
    /// Libérer la mémoire de tout un groupe sans attendre, ou recharger ses pages.
    EndormirGroupe {
        id: u32,
        oui: bool,
    },
    /// Les deux côtés changent de place.
    Echanger {
        id: Id,
    },
    Separer {
        id: Id,
    },
    /// La part de la page de gauche.
    Partager {
        part: f64,
    },
    PlierGroupe {
        id: u32,
    },
    /// Ouvre le champ de son nom.
    NommerGroupe {
        id: u32,
    },
    RenommerGroupe {
        id: u32,
        nom: String,
    },
    ColorerGroupe {
        id: u32,
        couleur: Couleur,
    },
    /// Les derniers fermés.
    Rouvrir,
    /// Couper le son de cet onglet, ou le remettre.
    CouperSon {
        id: Id,
    },
    /// Arrêter ses vidéos et ses sons, ou les reprendre.
    MettreEnPause {
        id: Id,
    },
    FermerOnglets {
        ids: Vec<Id>,
    },
    FermerGroupe {
        id: u32,
    },
    /// La petite fenêtre des panneaux, que l'interface a déjà remplie.
    MontrerPanneau {
        x: f64,
        y: f64,
        largeur: f64,
        hauteur: f64,
        /// Le clavier reste dans l'interface.
        #[serde(rename = "sansClavier")]
        sans_clavier: bool,
    },
    CacherPanneau,
    /// Pendant la frappe d'une adresse.
    Suggerer {
        texte: String,
    },
    OuvrirACote {
        adresse: String,
        /// Sans quitter l'onglet regardé.
        #[serde(default)]
        derriere: bool,
    },
    /// Ouvre un volet à côté du site ; le demander une seconde fois le ferme.
    Volet {
        nom: Volet,
    },
    FermerVolet,
    ChercherHistorique {
        texte: String,
        /// Les périodes à montrer, par leur début, de la plus récente à la plus ancienne.
        debuts: Vec<u64>,
        max: usize,
    },
    RetirerVisite {
        adresse: String,
    },
    /// En secondes depuis 1970. Sans fin : jusqu'à maintenant.
    CompterHistorique {
        de: u64,
        a: Option<u64>,
    },
    EffacerHistorique {
        de: u64,
        a: Option<u64>,
    },
    /// Montrer dans Windows les fichiers de l'espace affiché.
    OuvrirProfil,
    /// Une nouvelle version d'Hivora ?
    ChercherMaj,
    /// Choisir un PDF du PC.
    ChoisirPdf,
    OuvrirFichier {
        id: u64,
    },
    MontrerFichier {
        id: u64,
    },
    AnnulerTelechargement {
        id: u64,
    },
    /// Retire de la liste, pas du disque. Sans numéro : tous.
    OublierTelechargement {
        id: Option<u64>,
    },
    Imprimer,
    ChangerEspace {
        id: String,
    },
    CreerEspace {
        nom: String,
    },
    RenommerEspace {
        id: String,
        nom: String,
    },
    ColorerEspace {
        id: String,
        couleur: Couleur,
    },
    SupprimerEspace {
        id: String,
    },
    /// Coupe ou remet le bloqueur sur le site affiché.
    BasculerBlocage,
    FenetrePrivee,
    /// Prépare l'extension et montre ce qu'elle demande, sans l'installer. `source` : celle d'`Extension`.
    ProposerExtension {
        source: String,
    },
    AccepterExtension,
    RefuserExtension,
    ActiverExtension {
        id: String,
        oui: bool,
    },
    EpinglerExtension {
        id: String,
        oui: bool,
    },
    SupprimerExtension {
        id: String,
    },
    /// Sa petite fenêtre, contre le bouton dont voici le bord droit, le haut et le bas.
    OuvrirExtension {
        id: String,
        droite: f64,
        haut: f64,
        bas: f64,
    },
    /// Les comptes Google de l'espace affiché.
    ChercherComptes,
    AjouterCompte {
        service: Service,
    },
    /// Déconnecte l'espace de ce service et efface ce qu'il en garde.
    RetirerComptes {
        service: Service,
    },
    /// La connexion, le certificat et les cookies du site affiché.
    Examiner,
    VoirCertificat,
    /// Efface les cookies et données du site affiché.
    OublierSite,
    /// Pareil pour tous les sites de l'espace affiché.
    EffacerDonnees,
    /// Donne ou retire un droit à un site, dans l'espace affiché.
    Autoriser {
        site: String,
        droit: Droit,
        oui: bool,
    },
    Profil(Changement),
    ChercherVille {
        texte: String,
        francais: bool,
    },
    AjouterVille(Ville),
    RetirerVille {
        id: u64,
    },
    /// L'accueil est affiché : demander la météo si elle date.
    ActualiserMeteo,
    /// Change les réglages donnés, et eux seuls.
    Regler {
        cote: Option<bool>,
        rail: Option<bool>,
        theme: Option<Theme>,
        sombre: Option<Sombre>,
        accueil: Option<bool>,
        manuel: Option<bool>,
        moteur: Option<Moteur>,
        empreinte: Option<bool>,
    },
    // La fenêtre n'a pas de barre de titre : l'interface en tient lieu.
    Deplacer,
    EtirerEnHaut,
    Reduire,
    Agrandir,
    Quitter,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Volet {
    Menu,
    Historique,
    Telechargements,
    Espaces,
    Extensions,
    Favoris,
    Reglages,
    Profil,
    Apropos,
}

/// `source` : la page qui envoie le message, d'après le moteur.
impl Commande {
    pub fn touche_aux_espaces(&self) -> bool {
        matches!(
            self,
            Self::ChangerEspace { .. }
                | Self::CreerEspace { .. }
                | Self::RenommerEspace { .. }
                | Self::ColorerEspace { .. }
                | Self::SupprimerEspace { .. }
        )
    }
}

pub fn accepter(source: &str, corps: &str) -> Option<Commande> {
    if source != crate::plateforme::INTERFACE {
        return None;
    }
    serde_json::from_str(corps).ok()
}

/// Raccourcis valables partout, même quand un site a le focus.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Raccourci {
    Nouveau,
    FenetrePrivee,
    Fermer,
    Rouvrir,
    OngletSuivant,
    OngletPrecedent,
    /// L'onglet change de place.
    Decaler {
        en_avant: bool,
    },
    Adresse,
    Recharger,
    Precedent,
    Suivant,
    Favori,
    Volet(Volet),
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plateforme::INTERFACE;

    #[test]
    fn seule_l_interface_commande() {
        let corps = r#"{"action":"fermer","id":2}"#;
        assert_eq!(accepter(INTERFACE, corps), Some(Commande::Fermer { id: 2 }));
        for source in [
            "",
            "https://exemple.fr/",
            "http://hivora.localhost.exemple.fr/",
            "about:blank",
        ] {
            assert_eq!(accepter(source, corps), None, "{source}");
        }
        assert_eq!(accepter(INTERFACE, r#"{"action":"inconnue"}"#), None);
        assert_eq!(accepter(INTERFACE, "pas du JSON"), None);
    }
}
