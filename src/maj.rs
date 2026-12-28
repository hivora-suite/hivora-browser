//! Cherche une nouvelle version d'Hivora dans ses releases GitHub. Ne télécharge et n'installe rien.

use std::io;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::fichiers;
use crate::listes::Reponse;
use crate::plateforme;

const FICHIER: &str = "maj.json";
/// La dernière publiée : ni les brouillons, ni les versions d'essai.
const DERNIERE: &str = "https://api.github.com/repos/hivora-suite/hivora-browser/releases/latest";
const MINUTE: u64 = 60;
const HEURE: u64 = 60 * MINUTE;

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Contenu {
    /// La dernière réponse reçue, en secondes.
    verifie: u64,
    /// La version qu'elle annonçait, « 1.2.3 ».
    version: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Etape {
    Repos,
    Cherche,
    Echec,
}

pub struct Maj {
    racine: PathBuf,
    contenu: Contenu,
    etape: Etape,
}

/// Ce que l'interface en montre.
#[derive(Serialize)]
pub struct Vue<'a> {
    verifie: u64,
    /// Seulement si elle est plus récente que celle-ci.
    version: Option<&'a str>,
    etape: Etape,
}

impl Maj {
    pub fn lire(racine: PathBuf) -> Self {
        let contenu = fichiers::lire(&racine.join(FICHIER))
            .ok()
            .and_then(|t| serde_json::from_slice(&t).ok())
            .unwrap_or_default();
        Self {
            racine,
            contenu,
            etape: Etape::Repos,
        }
    }

    /// Vrai s'il faut demander à GitHub : toutes les six heures, et une fois par minute au plus si la personne le demande.
    pub fn commencer(&mut self, demandee: bool, maintenant: u64) -> bool {
        let delai = if demandee { MINUTE } else { 6 * HEURE };
        // `abs_diff` : une horloge remise à l'heure ne bloque pas la recherche.
        if self.etape == Etape::Cherche || maintenant.abs_diff(self.contenu.verifie) < delai {
            return false;
        }
        self.etape = Etape::Cherche;
        true
    }

    /// Un échec garde ce qu'on savait.
    pub fn finir(&mut self, version: Option<String>, maintenant: u64) -> io::Result<()> {
        let Some(version) = version else {
            self.etape = Etape::Echec;
            return Ok(());
        };
        self.etape = Etape::Repos;
        self.contenu = Contenu {
            verifie: maintenant,
            version,
        };
        fichiers::ecrire(&self.racine, FICHIER, &self.contenu)
    }

    pub fn montrer(&self) -> Vue<'_> {
        let v = self.contenu.version.as_str();
        Vue {
            verifie: self.contenu.verifie,
            version: (numeros(v) > numeros(env!("CARGO_PKG_VERSION"))).then_some(v),
            etape: self.etape,
        }
    }
}

/// « 1.2.3 », et rien d'autre : ce texte finit dans une adresse.
fn numeros(version: &str) -> Option<[u32; 3]> {
    let lus: Option<Vec<u32>> = version
        .split('.')
        .map(|n| {
            n.parse()
                .ok()
                .filter(|_| n.bytes().all(|c| c.is_ascii_digit()))
        })
        .collect();
    lus?.try_into().ok()
}

/// Demande la dernière version à GitHub. Bloque : à lancer hors du fil de la fenêtre.
pub fn chercher() -> io::Result<String> {
    // Les essais ne vont jamais sur Internet.
    if cfg!(debug_assertions)
        && let Some(fichier) = std::env::var_os("HIVORA_MAJ")
    {
        return lire_release(&std::fs::read(fichier)?);
    }
    match plateforme::telecharger(DERNIERE, "")? {
        Reponse::Nouvelle { texte, .. } => lire_release(&texte),
        Reponse::Pareille => Err(io::Error::other("réponse vide")),
    }
}

fn lire_release(octets: &[u8]) -> io::Result<String> {
    #[derive(Deserialize)]
    struct Release {
        tag_name: String,
    }
    let r: Release = serde_json::from_slice(octets)?;
    r.tag_name
        .strip_prefix('v')
        .filter(|v| numeros(v).is_some())
        .map(Into::into)
        .ok_or_else(|| io::Error::other("version illisible"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seule_une_version_plus_recente_est_proposee() {
        assert!(numeros("0.10.0") > numeros("0.9.9"));
        for faux in ["", "1.2", "1.2.3.4", "1.2.+3", "1.2.3-rc.1", "1.2.3/../x"] {
            assert_eq!(numeros(faux), None, "{faux}");
        }
        assert_eq!(lire_release(br#"{"tag_name":"v1.2.3"}"#).unwrap(), "1.2.3");
        assert!(lire_release(br#"{"tag_name":"v1.2.3\"><x"}"#).is_err());
        assert!(lire_release(b"<html>").is_err());
    }

    #[test]
    #[ignore = "va sur Internet"]
    fn github_repond() {
        assert!(numeros(&chercher().unwrap()) >= Some([0, 1, 0]));
    }

    #[test]
    fn une_demande_par_minute_au_plus() {
        let d = std::env::temp_dir().join(format!("hivora-maj-{}", std::process::id()));
        let mut m = Maj::lire(d.clone());
        let t = 1_800_000_000;
        assert!(m.commencer(false, t));
        assert!(!m.commencer(true, t), "déjà en cours");
        m.finir(None, t).unwrap();
        assert!(m.commencer(true, t), "un échec se réessaie");
        m.finir(Some("999.0.0".into()), t).unwrap();
        assert!(!m.commencer(true, t + MINUTE - 1));
        assert!(!m.commencer(false, t + HEURE));
        assert!(m.commencer(true, t + MINUTE));
        m.finir(None, t).unwrap();
        assert_eq!(m.montrer().version, Some("999.0.0"));

        let mut m = Maj::lire(d.clone());
        assert_eq!(m.montrer().version, Some("999.0.0"), "gardée");
        assert!(!m.commencer(false, t + 6 * HEURE - 1));
        assert!(m.commencer(false, t + 6 * HEURE));
        m.finir(Some(env!("CARGO_PKG_VERSION").into()), t).unwrap();
        assert_eq!(m.montrer().version, None);
        std::fs::remove_dir_all(d).unwrap();
    }
}
