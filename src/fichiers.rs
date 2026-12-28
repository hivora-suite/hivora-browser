//! Écriture sûre des petits fichiers de données. En navigation privée, rien ne touche le disque.
//!
//! Sur le disque, ils sont chiffrés par Windows avec la session de la personne (`plateforme::chiffrer`) :
//! une suite de morceaux, chacun fait de `MARQUE`, sa longueur et son contenu chiffré.

use std::collections::HashMap;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::plateforme;

type Memoire = Mutex<HashMap<PathBuf, Vec<u8>>>;

const MARQUE: &[u8] = b"\0HIVORA1";
/// Au-delà, un fichier complété ligne à ligne est récrit d'un bloc : chaque morceau coûte à déchiffrer.
const MORCEAUX: usize = 100;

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
    let octets = fs::read(chemin)?;
    let Some((contenu, morceaux)) = dechiffrer(&octets) else {
        // Une autre session de Windows l'a écrit : de côté, jamais effacé.
        let quand = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_millis());
        eprintln!("{} : illisible, mis de côté", chemin.display());
        fs::rename(chemin, chemin.with_extension(format!("illisible-{quand}")))?;
        return Err(io::ErrorKind::NotFound.into());
    };
    if morceaux > MORCEAUX && prive.is_none() {
        remplacer(chemin, &contenu)?;
    }
    Ok(contenu)
}

/// Les listes du bloqueur sont publiques, et lues à chaque démarrage. Les essais lisent parfois les fichiers.
fn en_clair(chemin: &Path) -> bool {
    chemin.parent().is_some_and(|d| d.ends_with("filtres"))
        || cfg!(debug_assertions) && std::env::var_os("HIVORA_CLAIR").is_some()
}

fn chiffrer(chemin: &Path, octets: &[u8]) -> io::Result<Vec<u8>> {
    if en_clair(chemin) {
        return Ok(octets.into());
    }
    let secret = plateforme::chiffrer(octets)?;
    let longueur = u32::try_from(secret.len()).map_err(io::Error::other)?;
    Ok([MARQUE, &longueur.to_le_bytes(), &secret].concat())
}

/// Le contenu et son nombre de morceaux. Un morceau abîmé est ignoré ; rien si aucun ne se lit.
fn dechiffrer(octets: &[u8]) -> Option<(Vec<u8>, usize)> {
    let marque = |o: &[u8]| o.windows(MARQUE.len()).position(|m| m == MARQUE);
    // Ce qui précède la première marque date d'avant le chiffrement.
    let (clair, mut reste) = octets.split_at(marque(octets).unwrap_or(octets.len()));
    let (mut contenu, mut morceaux) = (clair.to_vec(), 0);
    while let Some(debut) = marque(reste) {
        reste = &reste[debut + MARQUE.len()..];
        let Some((longueur, suite)) = reste.split_first_chunk::<4>() else {
            break;
        };
        let secret = suite.get(..u32::from_le_bytes(*longueur) as usize);
        if let Some(clair) = secret.and_then(|s| plateforme::dechiffrer(s).ok()) {
            contenu.extend(clair);
            morceaux += 1;
            reste = &suite[secret.map_or(0, <[u8]>::len)..];
        }
    }
    (morceaux > 0 || !clair.is_empty() || octets.is_empty()).then_some((contenu, morceaux))
}

/// Ajoute à la fin, sans récrire le reste.
pub fn ajouter(dossier: &Path, nom: &str, octets: &[u8]) -> io::Result<()> {
    fs::create_dir_all(dossier)?;
    let chemin = dossier.join(nom);
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&chemin)?
        .write_all(&chiffrer(&chemin, octets)?)
}

/// Chiffre les fichiers d'une version qui les gardait en clair.
pub fn proteger(dossier: &Path) -> io::Result<()> {
    for entree in fs::read_dir(dossier)?.flatten() {
        let chemin = entree.path();
        let a_nous = chemin
            .extension()
            .is_some_and(|e| e == "json" || e == "jsonl");
        if a_nous && entree.file_type()?.is_file() && !en_clair(&chemin) {
            let octets = fs::read(&chemin)?;
            if !octets.starts_with(MARQUE)
                && let Some((contenu, _)) = dechiffrer(&octets)
            {
                remplacer(&chemin, &contenu)?;
            }
        }
    }
    Ok(())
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
    remplacer(&chemin, octets)
}

fn remplacer(chemin: &Path, octets: &[u8]) -> io::Result<()> {
    let mut provisoire = chemin.as_os_str().to_owned();
    provisoire.push(".nouveau");
    fs::write(&provisoire, chiffrer(chemin, octets)?)?;
    fs::rename(provisoire, chemin)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sur_le_disque_tout_est_chiffre_et_rien_ne_se_perd() {
        let d = std::env::temp_dir().join(format!("hivora-coffre-{}", std::process::id()));
        let (f, brut) = (d.join("a.jsonl"), || fs::read(d.join("a.jsonl")).unwrap());
        fs::create_dir_all(&d).unwrap();
        // D'avant : en clair, lu quand même, puis chiffré.
        fs::write(&f, "secret 0\n").unwrap();
        assert_eq!(lire_dans(None, &f).unwrap(), b"secret 0\n");
        for n in 1..=MORCEAUX {
            ajouter(&d, "a.jsonl", format!("secret {n}\n").as_bytes()).unwrap();
            if n == 2 {
                proteger(&d).unwrap();
            }
        }
        ajouter(&d, "a.jsonl", b"").unwrap();
        ajouter(&d, "a.jsonl", b"").unwrap();
        assert!(!brut().windows(6).any(|m| m == b"secret"));
        let tout: String = (0..=MORCEAUX).map(|n| format!("secret {n}\n")).collect();
        let avant = brut().len();
        assert_eq!(lire_dans(None, &f).unwrap(), tout.as_bytes());
        assert!(brut().len() < avant / 5, "récrit d'un bloc");
        // Une écriture coupée ne perd qu'elle.
        let coupe = chiffrer(&f, b"perdu").unwrap();
        fs::write(&f, [&brut(), &coupe[..coupe.len() / 2]].concat()).unwrap();
        ajouter(&d, "a.jsonl", b"fin").unwrap();
        assert_eq!(
            lire_dans(None, &f).unwrap(),
            format!("{tout}fin").as_bytes()
        );
        // Illisible en entier : mis de côté, comme absent.
        fs::write(&f, &coupe[..coupe.len() / 2]).unwrap();
        let e = lire_dans(None, &f).unwrap_err();
        assert_eq!(e.kind(), io::ErrorKind::NotFound);
        let garde = fs::read_dir(&d).unwrap().flatten().next().unwrap();
        assert!(
            garde
                .file_name()
                .to_string_lossy()
                .starts_with("a.illisible-")
        );
        fs::remove_dir_all(d).unwrap();
    }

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
        assert_eq!(lire_dans(None, &d.join("reglages.json")).unwrap(), b"avant");
        assert_eq!(lire_dans(None, &d.join("droits.json")).unwrap(), b"avant");
        assert!(!d.join("nouveau.json").exists());
        assert_eq!(lire_dans(None, &d.join("favoris.json")).unwrap(), b"apres");
        fs::remove_dir_all(d).unwrap();
    }
}
