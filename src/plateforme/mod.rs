//! Tout ce qui est propre à un système. Un nouveau système fournit les mêmes noms que `windows.rs`.

#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use self::windows::*;

#[cfg(not(windows))]
compile_error!("Hivora Browser n'existe que pour Windows pour l'instant (voir docs/ROADMAP.md)");

use crate::commandes::Raccourci;
use crate::veille::Figee;

/// Ce que le moteur signale à propos d'un onglet.
#[derive(Debug, Clone)]
pub enum Signal {
    Debut,
    Fin(Fin),
    Adresse {
        adresse: String,
        retour: bool,
        avance: bool,
    },
    PleinEcran(bool),
    /// L'icône du site, en PNG refait par le moteur. Vide : pas d'icône.
    Icone(Vec<u8>),
    /// Le compte de blocages de la page a changé.
    Blocage,
    /// La page est figée.
    Figee(Figee),
    Plantage,
    /// La personne a cliqué dans la page, ou le clavier vient de lui être donné.
    Clavier,
    /// La page a dessiné son premier contenu ; voici la couleur de son fond.
    Peinte(String),
    /// Le site demande un mot de passe avant toute page.
    Question,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Fin {
    /// Une page est affichée, même si c'est une « 404 » du site ou un avertissement du moteur.
    Affichee,
    /// Arrêtée, ou devenue un téléchargement : la page d'avant reste.
    Annulee,
    /// Clé du texte à montrer.
    Erreur(&'static str),
}

pub type SurRaccourci = Box<dyn Fn(Raccourci)>;
