//! Le profil de la personne, dans `profil.json` : son nom, sa photo et le fond de son accueil.
//! Il est commun à tous les espaces et ne quitte jamais l'ordinateur.

use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::espaces::Couleur;
use crate::fichiers;

const FICHIER: &str = "profil.json";
const NOM_MAX: usize = 30;
/// L'interface réduit la photo à 256 pixels : une vingtaine de Ko.
const PHOTO_MAX: usize = 300_000;

// Une valeur inconnue (version plus récente) redevient celle d'origine.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Fond {
    Etang,
    Mer,
    Neige,
    Foret,
    Aurore,
    Recif,
    #[default]
    #[serde(other)]
    Collines,
}

/// Quand passer au fond suivant.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Rythme {
    Jour,
    Jamais,
    /// À chaque nouvel onglet.
    #[default]
    #[serde(other)]
    Onglet,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Profil {
    /// La bienvenue est passée, avec ou sans nom.
    pub fait: bool,
    pub nom: String,
    pub couleur: Option<Couleur>,
    /// `data:`, ou vide.
    pub photo: String,
    pub fond: Fond,
    pub rythme: Rythme,
    /// Le jour où le fond a changé pour la dernière fois, compté depuis 1970.
    pub jour: u32,
    pub immobile: bool,
}

/// Ce que l'interface veut changer ; le reste ne bouge pas.
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(default)]
pub struct Changement {
    fait: Option<bool>,
    nom: Option<String>,
    couleur: Option<Couleur>,
    photo: Option<String>,
    fond: Option<Fond>,
    rythme: Option<Rythme>,
    jour: Option<u32>,
    immobile: Option<bool>,
}

impl Profil {
    /// Un fichier abîmé est mis de côté, et la bienvenue revient.
    pub fn lire(dossier: &Path) -> Self {
        let fichier = dossier.join(FICHIER);
        let Ok(octets) = fichiers::lire(&fichier) else {
            return Self::default();
        };
        serde_json::from_slice(&octets).unwrap_or_else(|_| {
            if let Err(e) = fs::rename(&fichier, dossier.join("profil-abime.json")) {
                eprintln!("profil : {e}");
            }
            Self::default()
        })
    }

    /// Relit d'abord le fichier : une autre fenêtre a pu le changer.
    pub fn changer(&mut self, dossier: &Path, c: Changement) -> io::Result<()> {
        if dossier.join(FICHIER).exists() {
            *self = Self::lire(dossier);
        }
        if let Some(nom) = c.nom {
            self.nom = nom.trim().chars().take(NOM_MAX).collect();
        }
        if let Some(photo) = c.photo
            && (photo.is_empty() || photo.starts_with("data:image/") && photo.len() <= PHOTO_MAX)
        {
            self.photo = photo;
        }
        self.couleur = c.couleur.or(self.couleur);
        self.fait = c.fait.unwrap_or(self.fait);
        self.fond = c.fond.unwrap_or(self.fond);
        self.rythme = c.rythme.unwrap_or(self.rythme);
        self.jour = c.jour.unwrap_or(self.jour);
        self.immobile = c.immobile.unwrap_or(self.immobile);
        fichiers::ecrire(dossier, FICHIER, self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn le_profil_se_garde_et_rien_ne_se_perd() {
        let d = std::env::temp_dir().join(format!("hivora-profil-{}", std::process::id()));
        let c = |json: &str| serde_json::from_str::<Changement>(json).unwrap();
        let mut p = Profil::lire(&d);
        assert!(!p.fait);
        p.changer(&d, c(r#"{"fait":true,"nom":"  Zoé ","couleur":"bleu"}"#))
            .unwrap();
        let mut autre = Profil::lire(&d);
        autre.changer(&d, c(r#"{"fond":"etang"}"#)).unwrap();
        p.changer(&d, c(r#"{"photo":"data:image/webp;base64,AA"}"#))
            .unwrap();
        assert_eq!(
            (p.nom.as_str(), p.fond, p.couleur),
            ("Zoé", Fond::Etang, Some(Couleur::Bleu)),
            "l'autre fenêtre n'est pas effacée"
        );
        for refusee in [
            "https://a.fr/x.png".into(),
            format!("data:image/{}", "A".repeat(PHOTO_MAX)),
        ] {
            let photo = Changement {
                photo: Some(refusee),
                ..Changement::default()
            };
            p.changer(&d, photo).unwrap();
            assert_eq!(p.photo, "data:image/webp;base64,AA");
        }
        assert_eq!(Profil::lire(&d), p);

        let futur = r#"{"fait":true,"nom":"Zoé","fond":"soie","rythme":"heure"}"#;
        fs::write(d.join(FICHIER), futur).unwrap();
        let lu = Profil::lire(&d);
        assert_eq!((lu.nom.as_str(), lu.fond), ("Zoé", Fond::Collines));
        fs::write(d.join(FICHIER), "{coupé").unwrap();
        assert!(!Profil::lire(&d).fait);
        let garde = fs::read_to_string(d.join("profil-abime.json")).unwrap();
        assert_eq!(garde, "{coupé");
        fs::remove_dir_all(d).unwrap();
    }
}
