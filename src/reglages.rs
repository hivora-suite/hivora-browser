//! Réglages gardés d'une session à l'autre, dans `reglages.json`.

use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::fichiers;

const FICHIER: &str = "reglages.json";

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Reglages {
    /// Onglets dans une colonne à gauche plutôt qu'en haut.
    pub cote: bool,
    /// Sites où le bloqueur est désactivé.
    pub sans_blocage: Vec<String>,
}

impl Reglages {
    /// Un fichier absent ou illisible donne les réglages d'origine.
    pub fn lire(dossier: &Path) -> Self {
        fs::read(dossier.join(FICHIER))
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
        fs::write(dossier.join(FICHIER), "{coupé").unwrap();
        assert_eq!(Reglages::lire(&dossier), Reglages::default());
        fs::remove_dir_all(dossier).unwrap();
    }
}
