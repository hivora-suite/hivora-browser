//! Écriture sûre des petits fichiers de données.

use std::fs;
use std::io;
use std::path::Path;

pub fn ecrire(dossier: &Path, nom: &str, valeur: &impl serde::Serialize) -> io::Result<()> {
    ecrire_octets(dossier, nom, &serde_json::to_vec_pretty(valeur)?)
}

/// Écrit à côté puis remplace : une coupure ne laisse jamais un fichier à moitié écrit.
pub fn ecrire_octets(dossier: &Path, nom: &str, octets: &[u8]) -> io::Result<()> {
    fs::create_dir_all(dossier)?;
    let provisoire = dossier.join(format!("{nom}.nouveau"));
    fs::write(&provisoire, octets)?;
    fs::rename(provisoire, dossier.join(nom))
}
