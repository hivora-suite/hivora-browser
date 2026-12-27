//! Les extensions, copiées dans `extensions/` et décrites dans `extensions.json`. Jamais en navigation privée.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::prelude::{BASE64_STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::fichiers;
use crate::listes::Reponse;
use crate::plateforme;

const FICHIER: &str = "extensions.json";
const DOSSIER: &str = "extensions";
const BITWARDEN: &str = "https://api.github.com/repos/bitwarden/clients/releases?per_page=30";

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Source {
    Bitwarden,
    Dossier,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Extension {
    /// Celui du moteur, tiré de la clé du manifeste.
    pub id: String,
    pub source: Source,
    pub nom: String,
    pub version: String,
    /// En `data:`, ou vide.
    pub icone: String,
    /// Ce que son bouton ouvre, ou vide.
    pub page: String,
    pub droits: Vec<String>,
    /// Les sites où elle peut agir.
    pub sites: Vec<String>,
    /// Dans `extensions/`. Une mise à jour en prend un neuf : le moteur retire une extension dont les fichiers changent.
    dossier: String,
    pub actif: bool,
    /// Le dossier installé dans chaque espace.
    poses: BTreeMap<String, String>,
}

#[derive(Default, Serialize, Deserialize)]
struct Contenu {
    extensions: Vec<Extension>,
    /// Supprimées, mais peut-être encore dans un espace pas ouvert depuis. Le moteur a aussi les
    /// siennes : on ne retire que celles qu'on connaît.
    retirees: Vec<String>,
    /// Dernière recherche d'une nouvelle version, en secondes.
    #[serde(default)]
    verifie: u64,
}

pub struct Extensions {
    racine: PathBuf,
    contenu: Contenu,
}

/// Ce que le moteur doit faire d'une extension dans un espace.
pub struct Pose {
    pub id: String,
    pub quoi: Voulu,
}

pub enum Voulu {
    /// `refaire` : la version installée n'est plus la bonne.
    Active {
        chemin: PathBuf,
        refaire: bool,
    },
    Coupee,
    Retiree,
}

/// Comment finit une préparation.
#[derive(Debug, Clone)]
pub enum Suite {
    Prete(Box<Extension>),
    AJour,
    Annulee,
    /// Clé du texte à montrer.
    Echec(&'static str),
}

impl Extensions {
    pub fn lire(racine: PathBuf) -> Self {
        let mut contenu = Contenu::default();
        if !fichiers::prive() {
            match fs::read(racine.join(FICHIER)) {
                Ok(texte) => match serde_json::from_slice(&texte) {
                    Ok(lu) => {
                        contenu = lu;
                        menage(&racine.join(DOSSIER), &contenu);
                    }
                    Err(e) => eprintln!("extensions : {e}"),
                },
                Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                Err(e) => eprintln!("extensions : {e}"),
            }
        }
        Self { racine, contenu }
    }

    pub fn liste(&self) -> &[Extension] {
        &self.contenu.extensions
    }

    pub fn trouver(&self, id: &str) -> Option<&Extension> {
        self.liste().iter().find(|e| e.id == id)
    }

    /// Remplace la même extension, d'une autre version.
    pub fn installer(&mut self, mut neuve: Extension) -> io::Result<()> {
        let c = &mut self.contenu;
        c.retirees.retain(|r| *r != neuve.id);
        neuve.actif = true;
        match c.extensions.iter_mut().find(|e| e.id == neuve.id) {
            Some(e) => {
                neuve.poses = std::mem::take(&mut e.poses);
                *e = neuve;
            }
            None => c.extensions.push(neuve),
        }
        self.ecrire()
    }

    pub fn activer(&mut self, id: &str, oui: bool) -> io::Result<()> {
        if let Some(e) = self.contenu.extensions.iter_mut().find(|e| e.id == id) {
            e.actif = oui;
        }
        self.ecrire()
    }

    /// Ses fichiers partent au prochain lancement : le moteur les tient encore.
    pub fn supprimer(&mut self, id: &str) -> io::Result<()> {
        let c = &mut self.contenu;
        let avant = c.extensions.len();
        c.extensions.retain(|e| e.id != id);
        if c.extensions.len() < avant {
            c.retirees.push(id.into());
        }
        self.ecrire()
    }

    pub fn poses(&self, espace: &str) -> Vec<Pose> {
        let connues = self.liste().iter().map(|e| Pose {
            id: e.id.clone(),
            quoi: if e.actif {
                Voulu::Active {
                    chemin: self.racine.join(DOSSIER).join(&e.dossier),
                    refaire: e.poses.get(espace) != Some(&e.dossier),
                }
            } else {
                Voulu::Coupee
            },
        });
        let retirees = self.contenu.retirees.iter().map(|id| Pose {
            id: id.clone(),
            quoi: Voulu::Retiree,
        });
        connues.chain(retirees).collect()
    }

    /// Les extensions actives viennent d'être installées dans cet espace.
    pub fn noter_poses(&mut self, espace: &str) -> io::Result<()> {
        let mut change = false;
        for e in self.contenu.extensions.iter_mut().filter(|e| e.actif) {
            let dossier = e.dossier.clone();
            change |= e.poses.insert(espace.into(), dossier.clone()) != Some(dossier);
        }
        if change { self.ecrire() } else { Ok(()) }
    }

    /// La version à remplacer, si la dernière recherche a plus d'un jour.
    pub fn a_verifier(&self, maintenant: u64) -> Option<&str> {
        let date = maintenant.saturating_sub(self.contenu.verifie) >= 24 * 3600;
        let bitwarden = |e: &&Extension| e.source == Source::Bitwarden && e.actif;
        let e = self.liste().iter().find(bitwarden)?;
        date.then_some(&e.version)
    }

    pub fn noter_verification(&mut self, maintenant: u64) -> io::Result<()> {
        self.contenu.verifie = maintenant;
        self.ecrire()
    }

    /// La même extension est installée et avait déjà tous ces droits.
    pub fn sans_nouveau_droit(&self, neuve: &Extension) -> bool {
        self.trouver(&neuve.id).is_some_and(|e| {
            neuve.droits.iter().all(|d| e.droits.contains(d))
                && neuve.sites.iter().all(|s| e.sites.contains(s))
        })
    }

    /// Celles dont la nouvelle version attend le prochain démarrage dans cet espace.
    pub fn en_attente(&self, espace: &str) -> Vec<&str> {
        let attend =
            |e: &&Extension| e.actif && e.poses.get(espace).is_some_and(|d| *d != e.dossier);
        self.liste()
            .iter()
            .filter(attend)
            .map(|e| e.id.as_str())
            .collect()
    }

    /// Une proposition refusée.
    pub fn oublier(&self, e: &Extension) -> io::Result<()> {
        fs::remove_dir_all(self.racine.join(DOSSIER).join(&e.dossier))
    }

    fn ecrire(&self) -> io::Result<()> {
        fichiers::ecrire(&self.racine, FICHIER, &self.contenu)
    }
}

/// Les versions qu'aucun espace n'utilise plus, et les préparations interrompues.
fn menage(dossier: &Path, contenu: &Contenu) {
    for entree in fs::read_dir(dossier).into_iter().flatten().flatten() {
        let nom = entree.file_name().to_string_lossy().into_owned();
        let utile = |e: &Extension| e.dossier == nom || e.poses.values().any(|d| *d == nom);
        if contenu.extensions.iter().any(utile) {
            continue;
        }
        let chemin = entree.path();
        let efface = if chemin.is_dir() {
            fs::remove_dir_all(&chemin)
        } else {
            fs::remove_file(&chemin)
        };
        if let Err(e) = efface {
            eprintln!("extensions : {nom} : {e}");
        }
    }
}

/// Copie l'extension chez nous et lit ce qu'elle demande, sans l'installer. Lent : hors du fil de la fenêtre.
/// `nom` : son dossier, encore inutilisé. `version` : celle déjà installée, ou vide.
pub fn preparer(
    source: Source,
    racine: &Path,
    nom: &str,
    version: &str,
    choisir: impl Fn() -> Option<PathBuf>,
) -> Suite {
    let chez_nous = racine.join(DOSSIER);
    let dossier = chez_nous.join(nom);
    let resultat = match source {
        Source::Bitwarden => match bitwarden(&dossier, version) {
            Ok(true) => lire_manifeste(&dossier, source, b"hivora:bitwarden").map_err(illisible),
            Ok(false) => return Suite::AJour,
            Err(echec) => Err(echec),
        },
        Source::Dossier => {
            let Some(choisi) = choisir() else {
                return Suite::Annulee;
            };
            // Le même dossier, plus tard : une mise à jour.
            let cle = format!("hivora:{}", choisi.display());
            if choisi.join("manifest.json").is_file() {
                copier(&choisi, &dossier)
                    .and_then(|()| lire_manifeste(&dossier, source, cle.as_bytes()))
                    .map_err(illisible)
            } else {
                Err("sansManifeste")
            }
        }
    };
    match resultat {
        Ok(e) => Suite::Prete(Box::new(e)),
        Err(echec) => {
            _ = fs::remove_dir_all(dossier);
            Suite::Echec(echec)
        }
    }
}

fn illisible(e: io::Error) -> &'static str {
    eprintln!("extensions : {e}");
    "illisible"
}

/// La dernière version officielle. Faux : c'est déjà celle-là.
fn bitwarden(dossier: &Path, version: &str) -> Result<bool, &'static str> {
    let recevoir = |url: &str| match demander(url) {
        Ok(Reponse::Nouvelle { texte, .. }) => Ok(texte),
        Ok(Reponse::Pareille) => Err("reseau"),
        Err(e) => {
            eprintln!("extensions : {e}");
            Err("reseau")
        }
    };
    let (neuve, url, empreinte) = derniere(&recevoir(BITWARDEN)?).ok_or("reseau")?;
    if neuve == version {
        return Ok(false);
    }
    let archive = recevoir(&url)?;
    if hexa(&plateforme::sha256(&archive)) != empreinte {
        return Err("empreinteFausse");
    }
    let provisoire = dossier.with_extension("zip");
    let extraire = || {
        fs::create_dir_all(dossier)?;
        fs::write(&provisoire, &archive)?;
        plateforme::extraire(&provisoire, dossier)
    };
    let extraite = extraire();
    _ = fs::remove_file(&provisoire);
    extraite.map(|()| true).map_err(illisible)
}

/// Les essais ne vont jamais sur Internet : ils lisent un dossier à la place.
fn demander(url: &str) -> io::Result<Reponse> {
    if cfg!(debug_assertions)
        && let Some(dossier) = std::env::var_os("HIVORA_BITWARDEN")
    {
        let nom = url.rsplit('/').next().unwrap_or_default();
        let nom = if url == BITWARDEN {
            "releases.json"
        } else {
            nom
        };
        return Ok(Reponse::Nouvelle {
            texte: fs::read(Path::new(&dossier).join(nom))?,
            etag: String::new(),
        });
    }
    plateforme::telecharger(url, "")
}

/// Prévient peu après le démarrage, puis toutes les heures : le PC peut rester allumé.
pub fn suivre(prevenir: impl Fn() + Send + 'static) {
    let essai = cfg!(debug_assertions) && std::env::var_os("HIVORA_BITWARDEN").is_some();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(if essai { 1 } else { 30 }));
        loop {
            prevenir();
            std::thread::sleep(Duration::from_secs(3600));
        }
    });
}

/// Version, adresse et empreinte SHA-256 de l'archive pour Edge, dont Hivora a le moteur.
fn derniere(publications: &[u8]) -> Option<(String, String, String)> {
    let publications: Value = serde_json::from_slice(publications).ok()?;
    publications.as_array()?.iter().find_map(|p| {
        let version = p["tag_name"].as_str()?.strip_prefix("browser-v")?;
        if p["draft"] == true || p["prerelease"] == true {
            return None;
        }
        let nom = format!("bit-dist-edge-{version}.zip");
        let archive = p["assets"].as_array()?.iter().find(|a| a["name"] == nom)?;
        let empreinte = archive["digest"].as_str()?.strip_prefix("sha256:")?;
        let url = archive["browser_download_url"].as_str()?;
        url.starts_with("https://github.com/bitwarden/clients/")
            .then(|| (version.into(), url.into(), empreinte.to_lowercase()))
    })
}

fn hexa(octets: &[u8]) -> String {
    octets.iter().map(|o| format!("{o:02x}")).collect()
}

/// Sans suivre les liens.
fn copier(de: &Path, vers: &Path) -> io::Result<()> {
    fs::create_dir_all(vers)?;
    for entree in fs::read_dir(de)? {
        let entree = entree?;
        let (genre, cible) = (entree.file_type()?, vers.join(entree.file_name()));
        if genre.is_dir() {
            copier(&entree.path(), &cible)?;
        } else if genre.is_file() {
            fs::copy(entree.path(), cible)?;
        }
    }
    Ok(())
}

/// Sans clé dans son manifeste, l'identité d'une extension change avec son dossier, et ses données
/// (le coffre, la connexion) seraient perdues à chaque mise à jour : `cle` lui en donne une fixe.
fn lire_manifeste(dossier: &Path, source: Source, cle: &[u8]) -> io::Result<Extension> {
    let chemin = dossier.join("manifest.json");
    let texte = fs::read_to_string(&chemin)?;
    let mut m: Value = serde_json::from_str(texte.trim_start_matches('\u{feff}'))?;
    if !m.is_object() {
        return Err(io::Error::other("manifeste inattendu"));
    }
    if m["key"].as_str().is_none() {
        m["key"] = BASE64_STANDARD.encode(cle).into();
        fs::write(&chemin, serde_json::to_vec_pretty(&m)?)?;
    }
    let brute: String = m["key"]
        .as_str()
        .unwrap_or_default()
        .split_whitespace()
        .collect();
    let cle = BASE64_STANDARD.decode(brute).map_err(io::Error::other)?;
    // Le moteur écrit les 16 premiers octets de l'empreinte avec les lettres de « a » à « p ».
    let id = hexa(&plateforme::sha256(&cle)[..16])
        .chars()
        .filter_map(|c| c.to_digit(16))
        .map(|n| char::from(b'a' + n as u8))
        .collect();
    let textes = |nom: &str| -> Vec<String> {
        let liste = m[nom].as_array().into_iter().flatten();
        liste.filter_map(|v| v.as_str().map(Into::into)).collect()
    };
    // En version 2, les sites sont parmi les droits.
    let (mut sites, droits): (Vec<_>, Vec<_>) = textes("permissions")
        .into_iter()
        .partition(|d| d.contains("://") || d == "<all_urls>");
    sites.extend(textes("host_permissions"));
    for script in m["content_scripts"].as_array().into_iter().flatten() {
        let ou = script["matches"].as_array().into_iter().flatten();
        sites.extend(ou.filter_map(|v| v.as_str().map(String::from)));
    }
    sites.sort();
    sites.dedup();
    let action = if m["action"].is_object() {
        &m["action"]
    } else {
        &m["browser_action"]
    };
    let nom = nommer(dossier, &m).chars().take(60).collect();
    Ok(Extension {
        id,
        source,
        nom,
        version: m["version"].as_str().unwrap_or_default().into(),
        icone: icone(dossier, &m["icons"]).unwrap_or_default(),
        page: action["default_popup"]
            .as_str()
            .unwrap_or_default()
            .trim_start_matches('/')
            .into(),
        droits,
        sites,
        dossier: dossier
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into(),
        actif: true,
        poses: BTreeMap::new(),
    })
}

/// `__MSG_cle__` renvoie à un fichier par langue.
fn nommer(dossier: &Path, m: &Value) -> String {
    let nom = m["name"].as_str().unwrap_or("?");
    let traduit = || {
        let cle = nom.strip_prefix("__MSG_")?.strip_suffix("__")?;
        let langue = m["default_locale"].as_str()?;
        let langue = langue
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
            .then_some(langue)?;
        let chemin = dossier.join("_locales").join(langue).join("messages.json");
        let textes: Value = serde_json::from_slice(&fs::read(chemin).ok()?).ok()?;
        let trouve = textes
            .as_object()?
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(cle))?;
        trouve.1["message"].as_str().map(String::from)
    };
    traduit().unwrap_or_else(|| nom.into())
}

/// La plus petite qui reste nette sur un écran agrandi.
fn icone(dossier: &Path, icones: &Value) -> Option<String> {
    let mut tailles: Vec<(u32, &str)> = (icones.as_object()?.iter())
        .filter_map(|(t, chemin)| Some((t.parse().ok()?, chemin.as_str()?)))
        .collect();
    tailles.sort();
    let (_, chemin) = tailles.iter().find(|(t, _)| *t >= 48).or(tailles.last())?;
    let racine = dossier.canonicalize().ok()?;
    let chemin = racine
        .join(chemin.trim_start_matches('/'))
        .canonicalize()
        .ok()?;
    let genre = match chemin.extension()?.to_str()? {
        "png" => "png",
        "svg" => "svg+xml",
        _ => return None,
    };
    let octets = chemin
        .starts_with(&racine)
        .then(|| fs::read(&chemin).ok())??;
    (octets.len() < 200_000).then(|| {
        format!(
            "data:image/{genre};base64,{}",
            BASE64_STANDARD.encode(octets)
        )
    })
}

/// Dans la fenêtre d'une extension, « l'onglet affiché » serait elle-même : chaque vue a sa propre fenêtre
/// pour le moteur. Ce script lui donne la page que la personne regarde, et ouvre ses liens dans un onglet.
pub fn script(page: &str) -> String {
    include_str!("extensions.js").replace("'ICI'", &Value::from(page).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Ici(PathBuf);
    impl Ici {
        fn nouveau(nom: &str) -> Self {
            let d = std::env::temp_dir().join(format!("hivora-ext-{nom}-{}", std::process::id()));
            fs::create_dir_all(&d).unwrap();
            Self(d)
        }
    }
    impl Drop for Ici {
        fn drop(&mut self) {
            _ = fs::remove_dir_all(&self.0);
        }
    }

    const MANIFESTE: &str = r#"{"manifest_version":3,"name":"__MSG_Nom__","default_locale":"en","version":"1.2",
        "permissions":["tabs","https://a.fr/*"],"host_permissions":["https://*/*"],
        "content_scripts":[{"matches":["https://*/*"]}],"action":{"default_popup":"/p.html"},
        "icons":{"16":"../secret.png","48":"../secret.png"}}"#;

    fn depuis(d: &Path, nom: &str, choisi: &Path) -> Extension {
        match preparer(Source::Dossier, d, nom, "", || Some(choisi.into())) {
            Suite::Prete(e) => *e,
            autre => panic!("{autre:?}"),
        }
    }

    #[test]
    fn une_extension_garde_son_identite_d_une_version_a_l_autre() {
        let d = Ici::nouveau("identite");
        let choisi = d.0.join("choisi");
        fs::create_dir_all(choisi.join("_locales/en")).unwrap();
        fs::write(choisi.join("manifest.json"), MANIFESTE).unwrap();
        fs::write(
            choisi.join("_locales/en/messages.json"),
            r#"{"nom":{"message":"Essai"}}"#,
        )
        .unwrap();
        fs::write(d.0.join(DOSSIER).with_file_name("secret.png"), b"secret").unwrap();

        let un = depuis(&d.0, "1", &choisi);
        assert_eq!((un.nom.as_str(), un.page.as_str()), ("Essai", "p.html"));
        assert_eq!(un.droits, ["tabs"]);
        assert_eq!(un.sites, ["https://*/*", "https://a.fr/*"]);
        assert_eq!(un.icone, "", "rien hors de son dossier");
        assert!(un.id.len() == 32 && un.id.bytes().all(|c| (b'a'..=b'p').contains(&c)));
        assert_eq!(
            fs::read_to_string(choisi.join("manifest.json")).unwrap(),
            MANIFESTE,
            "l'original reste"
        );

        let mut e = Extensions::lire(d.0.clone());
        let refaire =
            |e: &Extensions| matches!(e.poses("a")[0].quoi, Voulu::Active { refaire: true, .. });
        e.installer(un.clone()).unwrap();
        assert!(refaire(&e));
        e.noter_poses("a").unwrap();
        assert!(!refaire(&e));
        let deux = depuis(&d.0, "2", &choisi);
        assert_eq!(deux.id, un.id);
        e.installer(deux).unwrap();
        assert!(e.liste().len() == 1 && refaire(&e));

        // L'ancienne version reste tant qu'un espace s'en sert.
        fs::create_dir(d.0.join(DOSSIER).join("reste")).unwrap();
        let mut e = Extensions::lire(d.0.clone());
        let la = |nom: &str| d.0.join(DOSSIER).join(nom).exists();
        assert!(la("1") && la("2") && !la("reste"));
        e.noter_poses("a").unwrap();
        let mut e = Extensions::lire(d.0.clone());
        assert!(!la("1") && la("2"));

        // Une mise à jour sans personne pour l'accepter.
        assert_eq!(e.a_verifier(u64::MAX), None, "Bitwarden seulement");
        e.contenu.extensions[0].source = Source::Bitwarden;
        e.noter_verification(1000).unwrap();
        assert_eq!(e.a_verifier(1000 + 86_399), None);
        assert_eq!(e.a_verifier(1000 + 86_400), Some("1.2"));
        let mut neuve = un.clone();
        assert!(e.sans_nouveau_droit(&neuve));
        neuve.droits.push("history".into());
        assert!(!e.sans_nouveau_droit(&neuve));
        neuve = un.clone();
        neuve.sites.push("https://b.fr/*".into());
        assert!(!e.sans_nouveau_droit(&neuve));
        assert!(e.en_attente("a").is_empty());

        e.supprimer(&un.id).unwrap();
        assert!(matches!(
            e.poses("a")[..],
            [Pose {
                quoi: Voulu::Retiree,
                ..
            }]
        ));
        fs::write(d.0.join(FICHIER), b"abime").unwrap();
        Extensions::lire(d.0.clone());
        assert!(la("2"), "liste illisible : on n'efface rien");
    }

    #[test]
    fn un_dossier_sans_manifeste_est_refuse() {
        let d = Ici::nouveau("refus");
        let suite = preparer(Source::Dossier, &d.0, "1", "", || Some(d.0.clone()));
        assert!(matches!(suite, Suite::Echec("sansManifeste")));
        assert!(!d.0.join(DOSSIER).exists());
    }

    #[test]
    fn la_derniere_version_de_bitwarden_vient_avec_son_empreinte() {
        let p = |tag: &str, plus: &str| {
            format!(
                r#"{{"tag_name":"{tag}","assets":[{{"name":"bit-dist-edge-2.zip","digest":"sha256:AB","browser_download_url":"https://github.com/bitwarden/clients/x.zip"}}]{plus}}}"#
            )
        };
        let lire = |liste: &[String]| derniere(format!("[{}]", liste.join(",")).as_bytes());
        let bonne = lire(&[
            p("desktop-v9", ""),
            p("browser-v3", ""),
            p("browser-v2", r#","prerelease":true"#),
            p("browser-v2", ""),
        ]);
        assert_eq!(
            bonne.unwrap(),
            (
                "2".into(),
                "https://github.com/bitwarden/clients/x.zip".into(),
                "ab".into()
            )
        );
        assert!(lire(&[p("browser-v2", "").replace("\"digest\"", "\"rien\"")]).is_none());
        assert!(
            lire(&[p("browser-v2", "").replace("github.com/bitwarden", "github.com/autre")])
                .is_none()
        );
        assert_eq!(hexa(&plateforme::sha256(b"abc"))[..16], *"ba7816bf8f01cfea");
    }
}
