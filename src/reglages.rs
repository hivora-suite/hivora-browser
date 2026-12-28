//! Réglages gardés d'une session à l'autre, dans `reglages.json`.

use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::adresse::Moteur;
use crate::fichiers;

const FICHIER: &str = "reglages.json";

// Une valeur inconnue (version plus récente) redevient celle d'origine, sans perdre les autres réglages.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    Clair,
    Sombre,
    /// Comme le système.
    #[default]
    #[serde(other)]
    Auto,
}

/// La teinte du thème sombre ; ses couleurs sont dans `ui/style.css`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Sombre {
    Nuit,
    #[default]
    #[serde(other)]
    Graphite,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Reglages {
    /// Onglets dans une colonne à gauche plutôt qu'en haut.
    pub cote: bool,
    /// La barre de gauche, avec l'espace et ses favoris. Sinon, un bouton à côté de l'adresse.
    pub rail: bool,
    pub theme: Theme,
    pub sombre: Sombre,
    /// Démarrer sur l'accueil plutôt qu'avec les onglets de la dernière fois.
    pub accueil: bool,
    pub moteur: Moteur,
    /// Ne chercher une nouvelle version d'Hivora qu'à la demande.
    pub manuel: bool,
    /// Protection contre l'empreinte. Désactivée d'origine : elle peut gêner des sites.
    pub empreinte: bool,
    /// Sites où le bloqueur est désactivé, et cette protection avec lui.
    pub sans_blocage: Vec<String>,
}

impl Reglages {
    /// Un fichier absent ou illisible donne les réglages d'origine.
    pub fn lire(dossier: &Path) -> Self {
        fichiers::lire(&dossier.join(FICHIER))
            .ok()
            .and_then(|t| serde_json::from_slice(&t).ok())
            .unwrap_or_default()
    }

    /// Relit d'abord le fichier : une autre fenêtre a pu le changer.
    pub fn changer(&mut self, dossier: &Path, action: impl FnOnce(&mut Self)) -> io::Result<()> {
        *self = Self::lire(dossier);
        action(self);
        fichiers::ecrire(dossier, FICHIER, self)
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn les_reglages_se_relisent_et_un_fichier_abime_ne_bloque_rien() {
        let dossier = std::env::temp_dir().join(format!("hivora-reglages-{}", std::process::id()));
        assert_eq!(Reglages::lire(&dossier), Reglages::default());
        let mut autre = Reglages::default();
        let ajout = |r: &mut Reglages| r.sans_blocage.push("a.fr".into());
        autre.changer(&dossier, ajout).unwrap();
        let mut r = Reglages::default();
        r.changer(&dossier, |r| r.cote = true).unwrap();
        assert_eq!(
            r.sans_blocage,
            ["a.fr"],
            "l'autre fenêtre n'est pas effacée"
        );
        assert_eq!(Reglages::lire(&dossier), r);
        fs::write(
            dossier.join(FICHIER),
            r#"{"cote":true,"sans_blocage":["a.fr"],"plus_tard":3}"#,
        )
        .unwrap();
        assert_eq!(Reglages::lire(&dossier), r, "un réglage inconnu est ignoré");
        let futur =
            r#"{"cote":true,"sans_blocage":["a.fr"],"theme":"sepia","sombre":"noir","moteur":"x"}"#;
        fs::write(dossier.join(FICHIER), futur).unwrap();
        assert_eq!(
            Reglages::lire(&dossier),
            r,
            "une valeur inconnue ne perd rien"
        );
        fs::write(dossier.join(FICHIER), "{coupé").unwrap();
        assert_eq!(Reglages::lire(&dossier), Reglages::default());
        fs::remove_dir_all(dossier).unwrap();
    }
}
