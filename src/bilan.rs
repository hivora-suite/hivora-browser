//! Combien de pubs et de traqueurs bloqués aujourd'hui, dans `bilan.json`. Aucun nom de site.

use std::io;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::fichiers;

const FICHIER: &str = "bilan.json";

#[derive(Default, Serialize, Deserialize)]
struct Jour {
    jour: String,
    bloques: u64,
}

pub struct Bilan {
    dossier: PathBuf,
    ecrit: Jour,
    en_attente: u64,
}

impl Bilan {
    pub fn lire(dossier: PathBuf) -> Self {
        let ecrit = charger(&dossier);
        Self {
            dossier,
            ecrit,
            en_attente: 0,
        }
    }

    pub fn ajouter(&mut self, bloques: u32, aujourd_hui: &str) -> io::Result<()> {
        if self.ecrit.jour != aujourd_hui {
            self.enregistrer()?;
            self.ecrit = Jour {
                jour: aujourd_hui.into(),
                bloques: 0,
            };
        }
        self.en_attente += u64::from(bloques);
        Ok(())
    }

    pub fn bloques(&self, aujourd_hui: &str) -> u64 {
        if self.ecrit.jour == aujourd_hui {
            self.ecrit.bloques + self.en_attente
        } else {
            0
        }
    }

    /// S'ajoute à ce qu'une autre fenêtre a pu écrire.
    pub fn enregistrer(&mut self) -> io::Result<()> {
        if self.en_attente == 0 {
            return Ok(());
        }
        let avant = charger(&self.dossier);
        if avant.jour == self.ecrit.jour {
            self.ecrit.bloques = avant.bloques;
        }
        self.ecrit.bloques += std::mem::take(&mut self.en_attente);
        fichiers::ecrire(&self.dossier, FICHIER, &self.ecrit)
    }
}

fn charger(dossier: &std::path::Path) -> Jour {
    fichiers::lire(&dossier.join(FICHIER))
        .ok()
        .and_then(|t| serde_json::from_slice(&t).ok())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn compte_par_jour_et_entre_fenetres() {
        let d = std::env::temp_dir().join(format!("hivora-bilan-{}", std::process::id()));
        let (mut une, mut deux) = (Bilan::lire(d.clone()), Bilan::lire(d.clone()));
        une.ajouter(3, "lundi").unwrap();
        deux.ajouter(4, "lundi").unwrap();
        une.enregistrer().unwrap();
        deux.enregistrer().unwrap();
        assert_eq!(deux.bloques("lundi"), 7);
        assert_eq!(Bilan::lire(d.clone()).bloques("lundi"), 7);
        deux.ajouter(1, "mardi").unwrap();
        assert_eq!((deux.bloques("mardi"), deux.bloques("lundi")), (1, 0));
        fs::remove_dir_all(d).unwrap();
    }
}
