//! Ce que chaque site a le droit d'utiliser (caméra, micro, position…), dans `droits.json` de son espace.
//! Tout est refusé tant que la personne n'a rien autorisé.

use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use url::Url;

use crate::adresse::est_web;
use crate::fichiers;

const FICHIER: &str = "droits.json";

/// Leurs noms sont dans `ui/textes.js`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Droit {
    Camera,
    Micro,
    Position,
    Notifications,
    PressePapiers,
    Fichiers,
    Telechargements,
    Capteurs,
    Polices,
    Midi,
    Fenetres,
    /// Une demande que cette version ne connaît pas.
    Autre,
}

type Sites = BTreeMap<String, BTreeSet<Droit>>;

#[derive(Debug)]
pub struct Droits {
    dossier: PathBuf,
    sites: Sites,
}

impl Droits {
    /// Un fichier absent ou illisible refuse tout.
    pub fn lire(dossier: &Path) -> Self {
        let sites = fichiers::lire(&dossier.join(FICHIER))
            .ok()
            .and_then(|t| serde_json::from_slice(&t).ok())
            .unwrap_or_default();
        Self {
            dossier: dossier.into(),
            sites,
        }
    }

    pub fn sites(&self) -> &Sites {
        &self.sites
    }

    pub fn permet(&self, adresse: &str, droit: Droit) -> bool {
        origine(adresse)
            .and_then(|o| self.sites.get(&o))
            .is_some_and(|d| d.contains(&droit))
    }

    /// Relit d'abord le fichier : une autre fenêtre a pu le changer.
    pub fn changer(&mut self, adresse: &str, droit: Droit, oui: bool) -> io::Result<()> {
        let Some(origine) = origine(adresse) else {
            return Ok(());
        };
        *self = Self::lire(&self.dossier);
        let droits = self.sites.entry(origine).or_default();
        if oui {
            droits.insert(droit);
        } else {
            droits.remove(&droit);
        }
        self.sites.retain(|_, d| !d.is_empty());
        fichiers::ecrire(&self.dossier, FICHIER, &self.sites)
    }
}

/// Le site exact : `http` et `https`, ou deux sous-domaines, ne partagent rien.
pub fn origine(adresse: &str) -> Option<String> {
    let url = Url::parse(adresse).ok().filter(|_| est_web(adresse))?;
    Some(url.origin().ascii_serialization())
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn tout_est_refuse_sauf_ce_qui_est_autorise_a_ce_site_exact() {
        let dossier = std::env::temp_dir().join(format!("hivora-droits-{}", std::process::id()));
        let mut d = Droits::lire(&dossier);
        assert!(!d.permet("https://a.fr/", Droit::Micro));
        d.changer("https://a.fr/salle?x=1", Droit::Micro, true)
            .unwrap();
        d.changer("about:blank", Droit::Micro, true).unwrap();
        let mut d = Droits::lire(&dossier);
        assert!(d.permet("https://a.fr/autre", Droit::Micro));
        assert!(!d.permet("https://a.fr/", Droit::Camera));
        for autre in [
            "http://a.fr/",
            "https://b.a.fr/",
            "https://a.fr:8443/",
            "https://a.fr.pirate.fr/",
            "about:blank",
            "",
        ] {
            assert!(!d.permet(autre, Droit::Micro), "{autre}");
        }
        d.changer("https://a.fr", Droit::Micro, false).unwrap();
        assert!(Droits::lire(&dossier).sites().is_empty());
        fs::write(dossier.join(FICHIER), r#"{"https://a.fr":["micro""#).unwrap();
        assert!(!Droits::lire(&dossier).permet("https://a.fr", Droit::Micro));
        fs::remove_dir_all(dossier).unwrap();
    }
}
