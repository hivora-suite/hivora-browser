//! Les téléchargements : ceux en cours, et la liste des précédents dans `telechargements.json`.

use std::io;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::fichiers;
use crate::onglets::Id;

const FICHIER: &str = "telechargements.json";
const GARDES: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Etat {
    EnCours,
    Fini,
    Annule,
    Echec,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Telechargement {
    pub id: u64,
    /// L'onglet qui l'a lancé : sa vue doit vivre jusqu'à la fin.
    #[serde(skip)]
    pub onglet: Id,
    pub chemin: PathBuf,
    pub adresse: String,
    pub quand: u64,
    pub etat: Etat,
    pub recus: i64,
    /// Zéro ou moins : inconnu.
    pub total: i64,
}

/// Ce que le moteur signale.
#[derive(Debug, Clone)]
pub enum Suivi {
    Debut {
        chemin: PathBuf,
        adresse: String,
        total: i64,
    },
    Avance {
        recus: i64,
    },
    Fin {
        chemin: PathBuf,
        etat: Etat,
        recus: i64,
    },
}

pub struct Telechargements {
    dossier: PathBuf,
    en_cours: Vec<Telechargement>,
}

impl Telechargements {
    pub fn nouveau(dossier: PathBuf) -> Self {
        Self {
            dossier,
            en_cours: Vec::new(),
        }
    }

    pub fn suivre(&mut self, onglet: Id, id: u64, suivi: Suivi, maintenant: u64) -> io::Result<()> {
        match suivi {
            Suivi::Debut {
                chemin,
                adresse,
                total,
            } => self.en_cours.push(Telechargement {
                id,
                onglet,
                chemin,
                adresse,
                quand: maintenant,
                etat: Etat::EnCours,
                recus: 0,
                total,
            }),
            Suivi::Avance { recus } => {
                if let Some(t) = self.en_cours.iter_mut().find(|t| t.id == id) {
                    t.recus = recus;
                }
            }
            Suivi::Fin {
                chemin,
                etat,
                recus,
            } => {
                if let Some(i) = self.en_cours.iter().position(|t| t.id == id) {
                    let mut t = self.en_cours.remove(i);
                    (t.chemin, t.etat, t.recus) = (chemin, etat, recus);
                    let mut finis = self.finis();
                    finis.insert(0, t);
                    finis.truncate(GARDES);
                    return fichiers::ecrire(&self.dossier, FICHIER, &finis);
                }
            }
        }
        Ok(())
    }

    pub fn nombre_en_cours(&self) -> usize {
        self.en_cours.len()
    }

    pub fn occupe(&self, onglet: Id) -> bool {
        self.en_cours.iter().any(|t| t.onglet == onglet)
    }

    /// Le plus récent d'abord.
    pub fn liste(&self) -> Vec<Telechargement> {
        let mut tous: Vec<_> = self.en_cours.iter().rev().cloned().collect();
        tous.extend(self.finis());
        tous
    }

    pub fn trouver(&self, id: u64) -> Option<Telechargement> {
        self.liste().into_iter().find(|t| t.id == id)
    }

    /// Retire de la liste, jamais du disque. Sans `id` : tous ceux qui sont finis.
    pub fn oublier(&self, id: Option<u64>) -> io::Result<()> {
        let mut finis = self.finis();
        finis.retain(|t| id.is_some_and(|id| t.id != id));
        fichiers::ecrire(&self.dossier, FICHIER, &finis)
    }

    fn finis(&self) -> Vec<Telechargement> {
        fichiers::lire(&self.dossier.join(FICHIER))
            .ok()
            .and_then(|t| serde_json::from_slice(&t).ok())
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn suivre_du_debut_a_l_oubli() {
        let d = std::env::temp_dir().join(format!("hivora-telech-{}", std::process::id()));
        let mut t = Telechargements::nouveau(d.clone());
        let debut = || Suivi::Debut {
            chemin: "a.zip".into(),
            adresse: "https://a.fr/a.zip".into(),
            total: 10,
        };
        t.suivre(7, 1, debut(), 100).unwrap();
        t.suivre(8, 2, debut(), 101).unwrap();
        t.suivre(7, 1, Suivi::Avance { recus: 4 }, 102).unwrap();
        assert!(t.occupe(7));
        assert_eq!(t.trouver(1).unwrap().recus, 4);
        let fin = Suivi::Fin {
            chemin: "a (1).zip".into(),
            etat: Etat::Fini,
            recus: 10,
        };
        t.suivre(7, 1, fin, 103).unwrap();
        assert!(!t.occupe(7));
        assert_eq!(t.nombre_en_cours(), 1);
        let ids: Vec<u64> = t.liste().iter().map(|t| t.id).collect();
        assert_eq!(ids, [2, 1], "celui en cours d'abord");

        let relus = Telechargements::nouveau(d.clone());
        assert_eq!(relus.trouver(1).unwrap().chemin, PathBuf::from("a (1).zip"));
        t.oublier(None).unwrap();
        assert!(relus.liste().is_empty());
        assert_eq!(t.nombre_en_cours(), 1, "celui en cours reste");
        fs::remove_dir_all(d).unwrap();
    }
}
