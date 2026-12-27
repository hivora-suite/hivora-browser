//! Ce que l'interface peut demander. Les sites n'ont aucun canal vers ici.

use serde::{Deserialize, Serialize};

use crate::onglets::Id;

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
    OuvrirACote {
        adresse: String,
    },
    /// Ouvre un volet à côté du site ; le demander une seconde fois le ferme.
    Volet {
        nom: Volet,
    },
    FermerVolet,
    ChercherHistorique {
        texte: String,
    },
    RetirerVisite {
        adresse: String,
    },
    EffacerHistorique,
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
    /// Coupe ou remet le bloqueur sur le site affiché.
    BasculerBlocage,
    /// Onglets sur le côté, ou en haut.
    Disposer {
        cote: bool,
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
}

/// `source` : la page qui envoie le message, d'après le moteur.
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
    Fermer,
    OngletSuivant,
    OngletPrecedent,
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
