//! Tout ce qui est propre à un système. Un nouveau système fournit les mêmes noms que `windows.rs`.

#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use self::windows::*;

#[cfg(not(windows))]
compile_error!("Hivora Browser n'existe que pour Windows pour l'instant (voir docs/ROADMAP.md)");

use base64::prelude::{BASE64_STANDARD, Engine as _};
use serde::Serialize;
use serde_json::Value;

use crate::commandes::Raccourci;
use crate::droits::Droit;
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
    /// La page joue du son, ou n'en joue plus.
    Son(bool),
    /// Ses vidéos et ses sons sont arrêtés, ou repris, à notre demande.
    Pause(bool),
    /// L'icône du site, en PNG refait par le moteur. Vide : pas d'icône.
    Icone(Vec<u8>),
    /// Le compte de blocages de la page a changé.
    Blocage,
    /// Le site a demandé un droit qu'il n'a pas.
    Refus(Droit),
    /// La connexion et le certificat de la page, puis son nombre de cookies.
    Connexion(Box<Connexion>),
    Cookies(u32),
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

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Connexion {
    /// Chiffrée et vérifiée, sans rien à redire.
    pub sure: bool,
    /// Vide : pas de certificat.
    pub nom: String,
    pub emetteur: String,
    /// En secondes depuis 1970.
    pub du: f64,
    pub au: f64,
    pub protocole: String,
    /// Le code du moteur (`net::ERR_CERT_DATE_INVALID`), ou rien.
    pub erreur: String,
    /// Le certificat lui-même, pour la fenêtre du système.
    #[serde(skip)]
    pub certificat: Vec<u8>,
}

impl Connexion {
    /// D'après `Security.visibleSecurityStateChanged`.
    pub fn lire(json: &str) -> Self {
        let v: Value = serde_json::from_str(json).unwrap_or_default();
        let etat = &v["visibleSecurityState"];
        let c = &etat["certificateSecurityState"];
        let texte = |nom: &str| c[nom].as_str().unwrap_or_default().to_string();
        let date = |nom: &str| c[nom].as_f64().unwrap_or_default();
        let brut = c["certificate"][0].as_str().unwrap_or_default();
        Self {
            sure: etat["securityState"] == "secure",
            nom: texte("subjectName"),
            emetteur: texte("issuer"),
            du: date("validFrom"),
            au: date("validTo"),
            protocole: texte("protocol"),
            erreur: texte("certificateNetworkError"),
            certificat: BASE64_STANDARD.decode(brut).unwrap_or_default(),
        }
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn une_connexion_n_est_sure_que_si_le_moteur_le_dit() {
        let c = Connexion::lire(
            r#"{"visibleSecurityState":{"securityState":"secure","certificateSecurityState":{"protocol":"TLS 1.3","subjectName":"a.fr","issuer":"R3","validFrom":1,"validTo":2.5,"certificate":["AQI="]}}}"#,
        );
        assert!(c.sure && c.nom == "a.fr" && c.au == 2.5 && c.certificat == [1, 2]);
        for douteux in [
            "",
            "{}",
            r#"{"visibleSecurityState":{"securityState":"insecure"}}"#,
        ] {
            assert_eq!(Connexion::lire(douteux), Connexion::default(), "{douteux}");
        }
    }
}
