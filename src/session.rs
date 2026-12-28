//! Les onglets et les groupes de tous les espaces, dans `session.json`, pour les retrouver au démarrage.

use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::espaces::Couleur;
use crate::fichiers;

const FICHIER: &str = "session.json";
pub const VERROU: &str = "session.verrou";
const VERSION: u32 = 1;
/// Une coupure de courant perd au plus ça.
const DELAI: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Contenu {
    pub version: u32,
    pub onglets: Vec<OngletGarde>,
    pub groupes: Vec<GroupeGarde>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct OngletGarde {
    pub espace: String,
    /// Celui que son espace affichait.
    pub actif: bool,
    pub groupe: Option<u32>,
    pub titre: String,
    pub adresse: String,
    pub icone: String,
    /// À côté de l'onglet suivant, avec cette part de la largeur.
    pub duo: Option<f64>,
    /// Figé d'un côté : à gauche ou non, et la part de la page de gauche.
    pub fixe: Option<(bool, f64)>,
    /// Dernière fois qu'on l'a regardé, en secondes depuis 1970.
    pub vu: u64,
    /// Sur la ligne de repos.
    pub repos: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GroupeGarde {
    pub id: u32,
    pub espace: String,
    pub nom: String,
    pub couleur: Couleur,
    pub plie: bool,
}

/// Celle d'une fenêtre privée est vide et sans verrou : rien à retrouver, rien à garder.
#[derive(Default)]
pub struct Session {
    dossier: PathBuf,
    /// Une seule fenêtre tient la session ; une autre, ouverte en même temps, n'y touche pas.
    verrou: Option<File>,
    ecrit: Contenu,
    prevue: Option<Instant>,
}

impl Session {
    pub fn ouvrir(dossier: PathBuf) -> (Self, Contenu) {
        let (verrou, contenu) = prendre(&dossier).map_or_else(
            |e| {
                eprintln!("session : {e}");
                (None, Contenu::default())
            },
            |(verrou, contenu)| (Some(verrou), contenu),
        );
        let session = Self {
            dossier,
            verrou,
            ecrit: contenu.clone(),
            prevue: None,
        };
        (session, contenu)
    }

    /// Quelque chose a pu changer. Rien à faire si une écriture est déjà prévue.
    pub fn prevoir(&mut self) {
        if self.verrou.is_some() {
            self.prevue.get_or_insert_with(|| Instant::now() + DELAI);
        }
    }

    /// Vrai pour une seule fenêtre à la fois.
    pub fn tenue(&self) -> bool {
        self.verrou.is_some()
    }

    pub fn prevue(&self) -> Option<Instant> {
        self.prevue
    }

    pub fn ecrire(&mut self, mut contenu: Contenu) -> io::Result<()> {
        self.prevue = None;
        contenu.version = VERSION;
        if self.verrou.is_none() || contenu == self.ecrit {
            return Ok(());
        }
        fichiers::ecrire(&self.dossier, FICHIER, &contenu)?;
        self.ecrit = contenu;
        Ok(())
    }

    /// Dernière écriture : la prochaine fenêtre peut reprendre la session.
    pub fn finir(&mut self, contenu: Contenu) -> io::Result<()> {
        let resultat = self.ecrire(contenu);
        self.verrou = None;
        resultat
    }
}

/// Un fichier abîmé est mis de côté ; celui d'une version plus récente n'est pas touché.
fn prendre(dossier: &Path) -> io::Result<(File, Contenu)> {
    fs::create_dir_all(dossier)?;
    let verrou = File::create(dossier.join(VERROU))?;
    verrou.try_lock()?;
    let fichier = dossier.join(FICHIER);
    let octets = match fichiers::lire(&fichier) {
        Ok(o) => o,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok((verrou, Contenu::default())),
        Err(e) => return Err(e),
    };
    let version = serde_json::from_slice::<serde_json::Value>(&octets)
        .ok()
        .and_then(|v| v["version"].as_u64());
    if version.is_some_and(|v| v > VERSION.into()) {
        return Err(io::Error::other("fichier d'une version plus récente"));
    }
    let contenu = match serde_json::from_slice(&octets) {
        Ok(c) => c,
        Err(_) => {
            fs::rename(&fichier, dossier.join("session-abimee.json"))?;
            Contenu::default()
        }
    };
    Ok((verrou, contenu))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn une_seule_fenetre_tient_la_session_et_rien_n_est_ecrase() {
        let d = std::env::temp_dir().join(format!("hivora-session-{}", std::process::id()));
        let page = |adresse: &str| Contenu {
            version: VERSION,
            onglets: vec![OngletGarde {
                adresse: adresse.into(),
                ..OngletGarde::default()
            }],
            groupes: vec![],
        };
        let (mut une, vide) = Session::ouvrir(d.clone());
        assert_eq!(vide, Contenu::default());
        une.ecrire(page("https://a.fr/")).unwrap();

        let (mut autre, rien) = Session::ouvrir(d.clone());
        assert_eq!(rien, Contenu::default(), "pas deux fois les mêmes onglets");
        autre.prevoir();
        assert!(autre.prevue().is_none());
        autre.finir(page("https://autre.fr/")).unwrap();

        une.finir(page("https://b.fr/")).unwrap();
        let (mut suite, lu) = Session::ouvrir(d.clone());
        assert_eq!(lu, page("https://b.fr/"));
        suite.finir(lu).unwrap();

        fs::write(d.join(FICHIER), "{coupé").unwrap();
        let (mut s, lu) = Session::ouvrir(d.clone());
        assert_eq!(lu, Contenu::default());
        s.finir(page("https://c.fr/")).unwrap();
        let garde = fs::read_to_string(d.join("session-abimee.json")).unwrap();
        assert_eq!(garde, "{coupé");

        let futur = r#"{"version":2,"autre":true}"#;
        fs::write(d.join(FICHIER), futur).unwrap();
        let (mut s, _) = Session::ouvrir(d.clone());
        s.finir(page("https://d.fr/")).unwrap();
        assert_eq!(fs::read_to_string(d.join(FICHIER)).unwrap(), futur);
        fs::remove_dir_all(d).unwrap();
    }
}
