//! Les espaces, dans `espaces.json` : chacun a ses connexions, ses onglets, ses favoris et son historique.
//! Réglages, bloqueur et téléchargements sont communs.

use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::fichiers;
use crate::session::VERROU;

const FICHIER: &str = "espaces.json";
/// Un dossier par espace, à son `id`.
const PROFILS: &str = "Profiles";
/// Avant `Profiles` : Personnel avait ses fichiers à la racine, les autres un dossier ici.
const AVANT: &str = "espaces";
const FICHIERS_AVANT: [&str; 4] = [
    "favoris.json",
    "historique.jsonl",
    "droits.json",
    "comptes.json",
];
const VERSION: u32 = 1;
const NOM_MAX: usize = 40;
/// L'espace d'origine : il garde le profil du moteur d'avant les espaces. Il ne se supprime pas.
pub const PERSONNEL: &str = "personnel";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Espace {
    /// Aussi le nom du profil du moteur et du dossier.
    pub id: String,
    /// Vide : l'interface donne le nom d'origine, dans sa langue.
    pub nom: String,
    /// Toujours remplie après lecture.
    #[serde(default)]
    pub couleur: Option<Couleur>,
}

/// Les couleurs de rubrique du Hub ; leurs valeurs sont dans `ui/style.css`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Couleur {
    Miel,
    Bleu,
    Violet,
    Rouge,
    Vert,
}

impl Couleur {
    /// La première qui ne sert pas encore, ou la première tout court.
    pub fn libre(ordre: [Couleur; 5], prises: &[Couleur]) -> Couleur {
        let libre = ordre.into_iter().find(|c| !prises.contains(c));
        libre.unwrap_or(ordre[0])
    }
}

#[derive(Serialize, Deserialize)]
struct Contenu {
    version: u32,
    actif: String,
    espaces: Vec<Espace>,
}

pub struct Espaces {
    racine: PathBuf,
    liste: Vec<Espace>,
    actif: String,
}

impl Espaces {
    pub fn lire(racine: PathBuf) -> Self {
        if !fichiers::prive()
            && let Err(e) = migrer(&racine)
        {
            eprintln!("profils : {e}"); // les anciens dossiers servent encore
        }
        let (liste, actif) = charger(&racine).unwrap_or_else(|e| {
            eprintln!("espaces : {e}");
            (retrouver(&racine), PERSONNEL.into())
        });
        Self {
            racine,
            liste,
            actif,
        }
    }

    pub fn liste(&self) -> &[Espace] {
        &self.liste
    }

    pub fn actif(&self) -> &str {
        &self.actif
    }

    pub fn existe(&self, id: &str) -> bool {
        self.liste.iter().any(|e| e.id == id)
    }

    /// Où vont ses favoris et son historique.
    pub fn dossier(&self, id: &str) -> PathBuf {
        let profils = self.racine.join(PROFILS);
        if profils.is_dir() {
            profils.join(id)
        } else if id == PERSONNEL {
            self.racine.clone()
        } else {
            self.racine.join(AVANT).join(id)
        }
    }

    pub fn activer(&mut self, id: &str) -> io::Result<()> {
        self.actif = id.into();
        self.changer(|_| {})
    }

    /// Rend le nouvel espace, ou rien si le nom est vide. `numero` ne doit servir qu'une fois.
    pub fn creer(&mut self, nom: &str, numero: u64) -> io::Result<Option<String>> {
        let Some(nom) = nettoyer(nom) else {
            return Ok(None);
        };
        let id = format!("espace-{numero}");
        let espace = espace(&id, &nom);
        self.changer(|liste| {
            liste.push(espace);
            colorer(liste);
        })?;
        // Après : sans fichier, un dossier compte déjà pour un espace.
        fs::create_dir_all(self.dossier(&id))?;
        Ok(Some(id))
    }

    pub fn renommer(&mut self, id: &str, nom: &str) -> io::Result<()> {
        let Some(nom) = nettoyer(nom) else {
            return Ok(());
        };
        self.modifier(id, |e| e.nom = nom)
    }

    pub fn colorer(&mut self, id: &str, couleur: Couleur) -> io::Result<()> {
        self.modifier(id, |e| e.couleur = Some(couleur))
    }

    fn modifier(&mut self, id: &str, action: impl FnOnce(&mut Espace)) -> io::Result<()> {
        self.changer(|liste| {
            if let Some(e) = liste.iter_mut().find(|e| e.id == id) {
                action(e);
            }
        })
    }

    /// Efface ses favoris et son historique. Le profil du moteur est effacé à part.
    pub fn supprimer(&mut self, id: &str) -> io::Result<()> {
        if id == PERSONNEL || !self.existe(id) {
            return Ok(());
        }
        self.changer(|liste| liste.retain(|e| e.id != id))?;
        match fs::remove_dir_all(self.dossier(id)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }

    /// Relit d'abord le fichier : une autre fenêtre a pu le changer.
    fn changer(&mut self, action: impl FnOnce(&mut Vec<Espace>)) -> io::Result<()> {
        let (mut espaces, _) = charger(&self.racine)?;
        action(&mut espaces);
        let contenu = Contenu {
            version: VERSION,
            actif: self.actif.clone(),
            espaces,
        };
        fichiers::ecrire(&self.racine, FICHIER, &contenu)?;
        self.liste = contenu.espaces;
        Ok(())
    }
}

/// Range les fichiers d'avant dans `Profiles`. Tout est copié, le dossier prend son nom d'un coup, et seulement
/// alors les anciens partent : une coupure ou une erreur ne perd rien.
fn migrer(racine: &Path) -> io::Result<()> {
    let profils = racine.join(PROFILS);
    if profils.is_dir() {
        return Ok(());
    }
    fs::create_dir_all(racine)?;
    // Une autre fenêtre, peut-être d'une version d'avant, écrit encore aux anciennes places.
    let verrou = File::create(racine.join(VERROU))?;
    verrou.try_lock()?;
    let neuf = racine.join("Profiles.nouveau");
    if neuf.exists() {
        fs::remove_dir_all(&neuf)?; // une copie coupée
    }
    let (avant, personnel) = (racine.join(AVANT), neuf.join(PERSONNEL));
    fs::create_dir_all(&personnel)?;
    if avant.is_dir() {
        copier(&avant, &neuf)?;
    }
    let anciens = FICHIERS_AVANT.map(|n| (racine.join(n), personnel.join(n)));
    for (de, vers) in anciens.iter().filter(|(de, _)| de.is_file()) {
        copier(de, vers)?;
    }
    fs::rename(&neuf, &profils)?;
    for (de, _) in anciens.iter().filter(|(de, _)| de.is_file()) {
        fs::remove_file(de)?;
    }
    if avant.is_dir() {
        fs::remove_dir_all(avant)?;
    }
    Ok(())
}

fn copier(de: &Path, vers: &Path) -> io::Result<()> {
    if de.is_dir() {
        fs::create_dir_all(vers)?;
        for e in fs::read_dir(de)? {
            let e = e?;
            copier(&e.path(), &vers.join(e.file_name()))?;
        }
        return Ok(());
    }
    fs::copy(de, vers)?;
    File::options().write(true).open(vers)?.sync_all() // sur le disque avant de retirer l'original
}

fn nettoyer(nom: &str) -> Option<String> {
    let nom: String = nom.trim().chars().take(NOM_MAX).collect();
    (!nom.is_empty()).then_some(nom)
}

/// Un `id` devient un nom de dossier : rien d'autre que ce que nous écrivons.
fn id_valide(id: &str) -> bool {
    (1..=40).contains(&id.len())
        && id
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

fn espace(id: &str, nom: &str) -> Espace {
    Espace {
        id: id.into(),
        nom: nom.into(),
        couleur: None,
    }
}

/// Donne une couleur à ceux qui n'en ont pas, différente des autres si possible.
fn colorer(liste: &mut [Espace]) {
    use Couleur::*;
    for i in 0..liste.len() {
        if liste[i].couleur.is_none() {
            let prises: Vec<_> = liste.iter().filter_map(|e| e.couleur).collect();
            liste[i].couleur = Some(Couleur::libre([Miel, Bleu, Violet, Vert, Rouge], &prises));
        }
    }
}

/// Sans fichier lisible : les deux espaces d'origine, et ceux qui ont un dossier.
fn retrouver(racine: &Path) -> Vec<Espace> {
    let mut liste = vec![espace(PERSONNEL, ""), espace("travail", "")];
    let dossiers = [PROFILS, AVANT].map(|d| fs::read_dir(racine.join(d)));
    for dossier in dossiers.into_iter().flatten().flatten() {
        let Ok(dossier) = dossier else { continue };
        let id = dossier.file_name().to_string_lossy().into_owned();
        if id_valide(&id) && liste.iter().all(|e| e.id != id) {
            liste.push(espace(&id, &id));
        }
    }
    colorer(&mut liste);
    liste
}

/// Un fichier abîmé est mis de côté ; celui d'une version plus récente n'est pas touché.
fn charger(racine: &Path) -> io::Result<(Vec<Espace>, String)> {
    let fichier = racine.join(FICHIER);
    let octets = match fichiers::lire(&fichier) {
        Ok(o) => o,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return Ok((retrouver(racine), PERSONNEL.into()));
        }
        Err(e) => return Err(e),
    };
    let version = serde_json::from_slice::<serde_json::Value>(&octets)
        .ok()
        .and_then(|v| v["version"].as_u64());
    if version.is_some_and(|v| v > VERSION.into()) {
        return Err(io::Error::other("fichier d'une version plus récente"));
    }
    let Ok(contenu) = serde_json::from_slice::<Contenu>(&octets) else {
        let quand = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_millis());
        fs::rename(&fichier, racine.join(format!("espaces-abime-{quand}.json")))?;
        return Ok((retrouver(racine), PERSONNEL.into()));
    };
    let mut liste = contenu.espaces;
    liste.retain(|e| id_valide(&e.id));
    if !liste.iter().any(|e| e.id == PERSONNEL) {
        liste.insert(0, espace(PERSONNEL, ""));
    }
    colorer(&mut liste);
    let actif = if liste.iter().any(|e| e.id == contenu.actif) {
        contenu.actif
    } else {
        PERSONNEL.into()
    };
    Ok((liste, actif))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn les_fichiers_d_avant_vont_dans_profiles() {
        let d = std::env::temp_dir().join(format!("hivora-profils-{}", std::process::id()));
        let travail = d.join("espaces").join("travail");
        fs::create_dir_all(&travail).unwrap();
        fs::write(d.join("favoris.json"), "a").unwrap();
        fs::write(d.join("reglages.json"), "commun").unwrap();
        fs::write(travail.join("historique.jsonl"), "b").unwrap();
        // Une copie coupée la fois d'avant.
        fs::create_dir_all(d.join("Profiles.nouveau/personnel/favoris.json")).unwrap();

        // Une fenêtre d'avant est ouverte : rien ne bouge, tout se lit.
        let verrou = File::create(d.join(VERROU)).unwrap();
        verrou.try_lock().unwrap();
        let e = Espaces::lire(d.clone());
        assert_eq!(
            (e.dossier(PERSONNEL), e.dossier("travail")),
            (d.clone(), travail.clone())
        );
        assert!(d.join("favoris.json").is_file());
        drop(verrou);

        for _ in 0..2 {
            let e = Espaces::lire(d.clone());
            let lu = |id: &str, n: &str| fs::read_to_string(e.dossier(id).join(n)).unwrap();
            assert_eq!(lu(PERSONNEL, "favoris.json"), "a");
            assert_eq!(lu("travail", "historique.jsonl"), "b");
            assert!(e.dossier("travail").starts_with(d.join("Profiles")));
        }
        assert!(!travail.exists() && !d.join("favoris.json").exists());
        assert!(!d.join("Profiles.nouveau").exists() && d.join("reglages.json").is_file());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn creer_renommer_supprimer_et_retrouver() {
        let d = std::env::temp_dir().join(format!("hivora-espaces-{}", std::process::id()));
        let ids = |e: &Espaces| -> Vec<String> { e.liste().iter().map(|e| e.id.clone()).collect() };
        let mut e = Espaces::lire(d.clone());
        assert_eq!(
            (ids(&e), e.actif()),
            (vec!["personnel".into(), "travail".into()], PERSONNEL)
        );
        assert_eq!(e.dossier(PERSONNEL), d.join("Profiles").join(PERSONNEL));
        assert_eq!(e.creer("  ", 1).unwrap(), None);
        let club = e.creer(" Club ", 2).unwrap().unwrap();
        e.activer(&club).unwrap();
        e.renommer(&club, "Club photo").unwrap();
        e.renommer(&club, "").unwrap();
        let relus = Espaces::lire(d.clone());
        assert_eq!(
            (relus.actif(), relus.liste()[2].nom.as_str()),
            ("espace-2", "Club photo")
        );

        // Sa couleur est gardée.
        let couleurs = |e: &Espaces| {
            e.liste()
                .iter()
                .map(|e| e.couleur.unwrap())
                .collect::<Vec<_>>()
        };
        assert_eq!(
            couleurs(&relus),
            [Couleur::Miel, Couleur::Bleu, Couleur::Violet]
        );
        e.colorer(&club, Couleur::Vert).unwrap();
        let relus = Espaces::lire(d.clone());
        assert_eq!(relus.liste()[2].couleur, Some(Couleur::Vert));

        // Fichier abîmé : l'espace et ses données restent accessibles.
        fs::write(e.dossier(&club).join("favoris.json"), "{}").unwrap();
        fs::write(d.join(FICHIER), "{coupé").unwrap();
        assert!(Espaces::lire(d.clone()).existe(&club));
        let garde = fs::read_dir(&d).unwrap().flatten().find(|f| {
            f.file_name()
                .to_string_lossy()
                .starts_with("espaces-abime-")
        });
        assert_eq!(fs::read_to_string(garde.unwrap().path()).unwrap(), "{coupé");

        e.activer(PERSONNEL).unwrap();
        e.supprimer(&club).unwrap();
        assert!(!e.dossier(&club).exists());
        e.supprimer(PERSONNEL).unwrap();
        e.supprimer("../ailleurs").unwrap();
        assert_eq!(ids(&Espaces::lire(d.clone())), ["personnel", "travail"]);

        // Version plus récente : on lit ce qu'on peut, sans rien écrire.
        let futur = r#"{"version":2,"autre":true}"#;
        fs::write(d.join(FICHIER), futur).unwrap();
        assert!(Espaces::lire(d.clone()).creer("X", 3).is_err());
        assert_eq!(fs::read_to_string(d.join(FICHIER)).unwrap(), futur);

        // Un fichier trafiqué ne fait pas sortir du dossier.
        let piege = r#"{"version":1,"actif":"..","espaces":[{"id":"..","nom":"x"}]}"#;
        fs::write(d.join(FICHIER), piege).unwrap();
        let e = Espaces::lire(d.clone());
        assert_eq!((ids(&e), e.actif()), (vec!["personnel".into()], PERSONNEL));
        fs::remove_dir_all(d).unwrap();
    }
}
