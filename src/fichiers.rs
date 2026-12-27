//! Écriture sûre des petits fichiers de données. En navigation privée, rien ne touche le disque.

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

type Memoire = Mutex<HashMap<PathBuf, Vec<u8>>>;

static PRIVE: OnceLock<Memoire> = OnceLock::new();

/// Cette fenêtre est privée, jusqu'à sa fermeture.
pub fn passer_en_prive() {
    _ = PRIVE.set(Memoire::default());
}

pub fn prive() -> bool {
    PRIVE.get().is_some()
}

/// Ce qui se garde quand même : un favori ajouté exprès, un historique effacé exprès, les listes du bloqueur.
fn se_garde(chemin: &Path) -> bool {
    let nom = |n: &str| chemin.file_name().is_some_and(|f| f == n);
    nom("favoris.json")
        || nom("historique.jsonl")
        || chemin.parent().is_some_and(|d| d.ends_with("filtres"))
}

pub fn lire(chemin: &Path) -> io::Result<Vec<u8>> {
    lire_dans(PRIVE.get(), chemin)
}

fn lire_dans(prive: Option<&Memoire>, chemin: &Path) -> io::Result<Vec<u8>> {
    if let Some(memoire) = prive {
        if let Some(octets) = memoire.lock().expect("un seul fil écrit").get(chemin) {
            return Ok(octets.clone());
        }
        // Un site autorisé ailleurs ne l'est pas ici.
        if chemin.file_name().is_some_and(|f| f == "droits.json") {
            return Err(io::ErrorKind::NotFound.into());
        }
    }
    fs::read(chemin)
}

pub fn ecrire(dossier: &Path, nom: &str, valeur: &impl serde::Serialize) -> io::Result<()> {
    ecrire_octets(dossier, nom, &serde_json::to_vec_pretty(valeur)?)
}

/// Écrit à côté puis remplace : une coupure ne laisse jamais un fichier à moitié écrit.
pub fn ecrire_octets(dossier: &Path, nom: &str, octets: &[u8]) -> io::Result<()> {
    ecrire_dans(PRIVE.get(), dossier, nom, octets)
}

fn ecrire_dans(
    prive: Option<&Memoire>,
    dossier: &Path,
    nom: &str,
    octets: &[u8],
) -> io::Result<()> {
    let chemin = dossier.join(nom);
    if let Some(memoire) = prive.filter(|_| !se_garde(&chemin)) {
        let mut memoire = memoire.lock().expect("un seul fil écrit");
        memoire.insert(chemin, octets.into());
        return Ok(());
    }
    fs::create_dir_all(dossier)?;
    let provisoire = dossier.join(format!("{nom}.nouveau"));
    fs::write(&provisoire, octets)?;
    fs::rename(provisoire, chemin)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn en_prive_tout_reste_en_memoire_sauf_les_favoris() {
        let d = std::env::temp_dir().join(format!("hivora-prive-{}", std::process::id()));
        for nom in ["reglages.json", "droits.json"] {
            ecrire_dans(None, &d, nom, b"avant").unwrap();
        }
        let memoire = Memoire::default();
        let lu = |nom: &str| lire_dans(Some(&memoire), &d.join(nom));
        assert_eq!(lu("reglages.json").unwrap(), b"avant");
        assert!(lu("droits.json").is_err(), "aucun droit au départ");
        for nom in [
            "reglages.json",
            "droits.json",
            "nouveau.json",
            "favoris.json",
        ] {
            ecrire_dans(Some(&memoire), &d, nom, b"apres").unwrap();
            assert_eq!(lu(nom).unwrap(), b"apres", "{nom}");
        }
        assert_eq!(fs::read(d.join("reglages.json")).unwrap(), b"avant");
        assert_eq!(fs::read(d.join("droits.json")).unwrap(), b"avant");
        assert!(!d.join("nouveau.json").exists());
        assert_eq!(fs::read(d.join("favoris.json")).unwrap(), b"apres");
        fs::remove_dir_all(d).unwrap();
    }
}
