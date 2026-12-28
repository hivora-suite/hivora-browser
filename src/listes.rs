//! Listes de filtres : téléchargées au premier lancement, puis vérifiées une fois par jour.
//! Avec la météo, si une ville est choisie (`meteo.rs`), et Bitwarden, s'il est installé (`extensions.rs`),
//! ce sont les seules connexions que le navigateur fait de lui-même. Rien sur la personne n'est envoyé.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use adblock::lists::ParseOptions;
use adblock::{Engine, FilterSet};
use serde::{Deserialize, Serialize};

use crate::fichiers;
use crate::plateforme;

const LISTES: [(&str, &str); 3] = [
    ("easylist.txt", "https://easylist.to/easylist/easylist.txt"),
    (
        "easyprivacy.txt",
        "https://easylist.to/easylist/easyprivacy.txt",
    ),
    (
        "liste_fr.txt",
        "https://easylist-downloads.adblockplus.org/liste_fr.txt",
    ),
];
const MOTEUR: &str = "moteur.dat";
const ETAT: &str = "etat.json";
const HEURE: u64 = 3600;

#[derive(Default, Serialize, Deserialize)]
struct Etat {
    /// Dernière vérification complète, en secondes.
    verifie: u64,
    /// Version de chaque liste, donnée par son serveur.
    etags: BTreeMap<String, String>,
}

fn dossier() -> PathBuf {
    plateforme::dossier_donnees().join("filtres")
}

/// Le moteur préparé la fois d'avant.
pub fn deja_pret() -> Option<Vec<u8>> {
    fs::read(dossier().join(MOTEUR)).ok()
}

/// En arrière-plan pendant toute la session. `envoyer` reçoit chaque nouveau moteur.
pub fn suivre(mut a_preparer: bool, envoyer: impl Fn(Vec<u8>) + Send + 'static) {
    thread::spawn(move || {
        let dossier = dossier();
        loop {
            if a_preparer {
                a_preparer = preparer_et_envoyer(&dossier, &envoyer);
            }
            let mut attente = HEURE;
            if maintenant().saturating_sub(lire_etat(&dossier).verifie) >= 24 * HEURE {
                let (changees, erreur) = actualiser(&dossier, plateforme::telecharger);
                if changees {
                    a_preparer = preparer_et_envoyer(&dossier, &envoyer);
                }
                if let Some(e) = erreur {
                    eprintln!("listes : {e}");
                    // Sans aucune protection, réessayer plus vite.
                    attente = if a_preparer { 300 } else { HEURE };
                }
            }
            thread::sleep(Duration::from_secs(attente));
        }
    });
}

/// Rend vrai s'il reste à faire.
fn preparer_et_envoyer(dossier: &Path, envoyer: &impl Fn(Vec<u8>)) -> bool {
    match preparer(dossier) {
        Some(moteur) => {
            envoyer(moteur);
            false
        }
        None => true,
    }
}

fn preparer(dossier: &Path) -> Option<Vec<u8>> {
    let textes: Vec<String> = LISTES
        .iter()
        .filter_map(|(nom, _)| fs::read_to_string(dossier.join(nom)).ok())
        .collect();
    if textes.is_empty() {
        return None;
    }
    let mut regles = FilterSet::new(false);
    for texte in textes {
        regles.add_filter_list(texte, ParseOptions::default());
    }
    let moteur = Engine::new_with_filter_set(regles).serialize();
    if let Err(e) = fichiers::ecrire_octets(dossier, MOTEUR, &moteur) {
        eprintln!("listes : {e}"); // il sera refait au prochain lancement
    }
    Some(moteur)
}

pub enum Reponse {
    Pareille,
    Nouvelle { texte: Vec<u8>, etag: String },
}

/// Rend s'il y a du nouveau, et la dernière erreur. Une liste en échec garde sa version d'avant.
fn actualiser(
    dossier: &Path,
    telecharger: impl Fn(&str, &str) -> io::Result<Reponse>,
) -> (bool, Option<io::Error>) {
    let mut etat = lire_etat(dossier);
    let (mut changees, mut erreur) = (false, None);
    for (nom, url) in LISTES {
        let connue = if dossier.join(nom).exists() {
            etat.etags.get(nom).cloned().unwrap_or_default()
        } else {
            String::new()
        };
        let recue = telecharger(url, &connue).and_then(|r| match r {
            Reponse::Pareille => Ok(()),
            Reponse::Nouvelle { texte, etag } => {
                if !est_une_liste(&texte) {
                    return Err(io::Error::other(format!("{nom} : contenu inattendu")));
                }
                etat.etags.insert(nom.into(), etag);
                // Certains serveurs renvoient tout même sans changement.
                if fs::read(dossier.join(nom)).is_ok_and(|avant| avant == texte) {
                    return Ok(());
                }
                fichiers::ecrire_octets(dossier, nom, &texte)?;
                changees = true;
                Ok(())
            }
        });
        if let Err(e) = recue {
            erreur = Some(e);
        }
    }
    if erreur.is_none() {
        etat.verifie = maintenant();
    }
    if let Err(e) = fichiers::ecrire(dossier, ETAT, &etat) {
        erreur = Some(e);
    }
    (changees, erreur)
}

/// Une page d'erreur ou un fichier vide ne doit pas remplacer une bonne liste.
fn est_une_liste(texte: &[u8]) -> bool {
    std::str::from_utf8(texte).is_ok_and(|t| {
        t.trim_start_matches('\u{feff}').starts_with("[Adblock") && t.lines().count() > 1000
    })
}

fn lire_etat(dossier: &Path) -> Etat {
    fs::read(dossier.join(ETAT))
        .ok()
        .and_then(|t| serde_json::from_slice(&t).ok())
        .unwrap_or_default()
}

fn maintenant() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn liste(regle: &str) -> Vec<u8> {
        format!("[Adblock Plus 2.0]\n{}{regle}\n", "! rien\n".repeat(1000)).into_bytes()
    }

    #[test]
    fn une_mauvaise_reponse_garde_la_bonne_liste() {
        let racine = std::env::temp_dir().join(format!("hivora-listes-{}", std::process::id()));
        let d = racine.join("filtres");
        assert!(preparer(&d).is_none());
        let bonne = |_: &str, etag: &str| {
            assert_eq!(etag, "");
            Ok(Reponse::Nouvelle {
                texte: liste("||regie.example^"),
                etag: "v1".into(),
            })
        };
        assert!(matches!(actualiser(&d, bonne), (true, None)));
        let verifie = lire_etat(&d).verifie;
        assert!(verifie > 0);
        let b = crate::blocage::Bloqueur::default();
        assert!(b.charger(&preparer(&d).unwrap()));
        assert!(b.bloque(
            "https://a.fr/",
            "https://a.fr/",
            "https://regie.example/x",
            "image"
        ));

        let pareille = |_: &str, etag: &str| {
            assert_eq!(etag, "v1");
            Ok(Reponse::Pareille)
        };
        assert!(matches!(actualiser(&d, pareille), (false, None)));
        let page = |_: &str, _: &str| {
            Ok(Reponse::Nouvelle {
                texte: b"<html>Connectez-vous au Wi-Fi".to_vec(),
                etag: "v2".into(),
            })
        };
        assert!(matches!(actualiser(&d, page), (false, Some(_))));
        assert_eq!(
            fs::read(d.join(LISTES[0].0)).unwrap(),
            liste("||regie.example^")
        );
        assert_eq!(lire_etat(&d).etags[LISTES[0].0], "v1");
        fs::remove_dir_all(d).unwrap();
    }

    /// Par Internet : `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn les_vraies_listes_se_telechargent() {
        for (nom, url) in LISTES {
            let Reponse::Nouvelle { texte, etag } = plateforme::telecharger(url, "").unwrap()
            else {
                panic!("{nom}");
            };
            assert!(est_une_liste(&texte), "{nom}");
            println!("{nom} : {} octets, {etag}", texte.len());
            assert!(!etag.is_empty(), "{nom}");
            let encore = plateforme::telecharger(url, &etag).unwrap();
            let pareille = match encore {
                Reponse::Pareille => true,
                Reponse::Nouvelle { texte: t, .. } => t == texte,
            };
            assert!(pareille, "{nom}");
        }
        assert!(plateforme::telecharger("https://easylist.to/n-existe-pas", "").is_err());
        assert!(
            plateforme::telecharger("http://easylist.to/", "").is_err(),
            "https seulement"
        );
    }
}
