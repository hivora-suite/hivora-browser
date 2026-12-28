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
/// Le service de fond qui passe avant celui de l'extension.
const NOTRE: &str = "hivora-fond.js";
const STORE: &str = "https://clients2.google.com/service/update2/crx";

/// La source d'une extension choisie sur le PC. Les autres viennent du Chrome Web Store.
const DU_PC: &str = "dossier";

/// L'identifiant d'une extension du store : 32 lettres de « a » à « p ».
fn du_store(source: &str) -> bool {
    source.len() == 32 && source.bytes().all(|c| (b'a'..=b'p').contains(&c))
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Extension {
    /// Celui du moteur, tiré de la clé du manifeste.
    pub id: String,
    /// `DU_PC` ou l'identifiant du store.
    pub source: String,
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
    /// Son bouton est dans la barre.
    #[serde(default)]
    epinglee: bool,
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
            match fichiers::lire(&racine.join(FICHIER)) {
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
        let mut lues = Self { racine, contenu };
        lues.rafraichir();
        lues
    }

    /// Notre script, recopié dans chaque extension, date de son installation. S'il a changé, l'extension
    /// prend un dossier neuf, comme pour une mise à jour : ses données restent.
    fn rafraichir(&mut self) {
        let chez_nous = self.racine.join(DOSSIER);
        let mut change = false;
        for e in &mut self.contenu.extensions {
            let neuf = format!("{}o", e.dossier);
            match rafraichir(&chez_nous.join(&e.dossier), &chez_nous.join(&neuf)) {
                Ok(true) => (e.dossier, change) = (neuf, true),
                Ok(false) => {}
                Err(erreur) => eprintln!("extensions : {} : {erreur}", e.nom),
            }
        }
        if change && let Err(e) = self.ecrire() {
            eprintln!("extensions : {e}");
        }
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
                neuve.epinglee = e.epinglee;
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

    pub fn epingler(&mut self, id: &str, oui: bool) -> io::Result<()> {
        if let Some(e) = self.contenu.extensions.iter_mut().find(|e| e.id == id) {
            e.epinglee = oui;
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

    /// Les sources et leurs versions à remplacer, si la dernière recherche a plus d'un jour.
    pub fn a_verifier(&self, maintenant: u64) -> Vec<(String, String)> {
        if maintenant.saturating_sub(self.contenu.verifie) < 24 * 3600 {
            return Vec::new();
        }
        self.liste()
            .iter()
            .filter(|e| du_store(&e.source) && e.actif)
            .map(|e| (e.source.clone(), e.version.clone()))
            .collect()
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
    source: &str,
    racine: &Path,
    nom: &str,
    version: &str,
    choisir: impl Fn() -> Option<PathBuf>,
) -> Suite {
    let chez_nous = racine.join(DOSSIER);
    let dossier = chez_nous.join(nom);
    let resultat = match source {
        _ if du_store(source) => match recevoir(source, &dossier, version) {
            Ok(Some(cle)) => lire_manifeste(&dossier, source, &cle, true).map_err(illisible),
            Ok(None) => return Suite::AJour,
            Err(echec) => Err(echec),
        },
        DU_PC => {
            let Some(choisi) = choisir() else {
                return Suite::Annulee;
            };
            // Le même dossier, plus tard : une mise à jour.
            let cle = format!("hivora:{}", choisi.display());
            if choisi.join("manifest.json").is_file() {
                copier(&choisi, &dossier)
                    .and_then(|()| lire_manifeste(&dossier, source, cle.as_bytes(), false))
                    .map_err(illisible)
            } else {
                Err("sansManifeste")
            }
        }
        _ => Err("reseau"),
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

/// Pose la dernière version officielle dans ce dossier et rend sa clé. Rien : c'est déjà celle-là.
fn recevoir(source: &str, dossier: &Path, version: &str) -> Result<Option<Vec<u8>>, &'static str> {
    let lire = |url: &str, nom: &str| match demander(url, nom) {
        Ok(Reponse::Nouvelle { texte, .. }) => Ok(texte),
        Ok(Reponse::Pareille) => Err("reseau"),
        Err(e) => {
            eprintln!("extensions : {e}");
            Err("reseau")
        }
    };
    let url = |reponse: &str| {
        let moteur = wry::webview_version().unwrap_or_default();
        format!(
            "{STORE}?response={reponse}&prodversion={moteur}&acceptformat=crx3&x=id%3D{source}%26uc"
        )
    };
    let fiche = lire(&url("updatecheck"), &format!("{source}.xml"))?;
    let fiche = String::from_utf8_lossy(&fiche);
    let neuve = version_du_store(&fiche).ok_or("absente")?;
    if neuve == version {
        return Ok(None);
    }
    let paquet = lire(&url("redirect"), &format!("{source}.crx"))?;
    let (cle, archive) = ouvrir_crx(&paquet, source).ok_or("empreinteFausse")?;
    let provisoire = dossier.with_extension("zip");
    let extraire = || {
        fs::create_dir_all(dossier)?;
        fs::write(&provisoire, archive)?;
        plateforme::extraire(&provisoire, dossier)?;
        // Les empreintes du store : le moteur refuse ce nom dans une extension posée par un dossier.
        match fs::remove_dir_all(dossier.join("_metadata")) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    };
    let extraite = extraire();
    _ = fs::remove_file(&provisoire);
    extraite.map(|()| Some(cle.to_vec())).map_err(illisible)
}

/// Les essais ne vont jamais sur Internet : ils lisent `nom` dans un dossier à la place.
fn demander(url: &str, nom: &str) -> io::Result<Reponse> {
    if cfg!(debug_assertions)
        && let Some(dossier) = std::env::var_os("HIVORA_STORE")
    {
        return Ok(Reponse::Nouvelle {
            texte: fs::read(Path::new(&dossier).join(nom))?,
            etag: String::new(),
        });
    }
    plateforme::telecharger(url, "")
}

/// `<updatecheck … status="ok" version="1.2"/>`. Rien si le store ne la donne pas à ce moteur.
fn version_du_store(fiche: &str) -> Option<&str> {
    let reponse = fiche.split("<updatecheck").nth(1)?.split('>').next()?;
    reponse.split(" version=\"").nth(1)?.split('"').next()
}

/// La clé et l'archive d'un paquet du store, s'il est bien signé par l'extension demandée.
/// Format : developer.chrome.com, `crx3.proto`. L'identifiant est l'empreinte de la clé.
fn ouvrir_crx<'a>(paquet: &'a [u8], id: &str) -> Option<(&'a [u8], &'a [u8])> {
    let taille = |de: usize| {
        let octets = paquet.get(de..de + 4)?.try_into().ok()?;
        usize::try_from(u32::from_le_bytes(octets)).ok()
    };
    if paquet.get(..4)? != b"Cr24" || taille(4)? != 3 {
        return None;
    }
    let (entete, archive) = paquet.get(12..)?.split_at_checked(taille(8)?)?;
    let entete = champs(entete)?;
    let signe = entete.iter().find(|(n, _)| *n == 10_000)?.1;
    let mut message = b"CRX3 SignedData\0".to_vec();
    message.extend(u32::try_from(signe.len()).ok()?.to_le_bytes());
    message.extend(signe);
    message.extend(archive);
    entete
        .iter()
        .filter(|(n, _)| *n == 2)
        .find_map(|(_, preuve)| {
            let preuve = champs(preuve)?;
            let lire = |n| preuve.iter().find(|(m, _)| *m == n).map(|(_, v)| *v);
            let (cle, signature) = (lire(1)?, lire(2)?);
            (identite(cle) == id && plateforme::signature_valide(cle, &message, signature))
                .then_some((cle, archive))
        })
}

/// Les champs d'un message « protobuf » qui ne contient que des suites d'octets.
fn champs(mut octets: &[u8]) -> Option<Vec<(u64, &[u8])>> {
    fn nombre(octets: &mut &[u8]) -> Option<u64> {
        let mut n = 0;
        for rang in 0..9 {
            let (o, reste) = octets.split_first()?;
            *octets = reste;
            n |= u64::from(o & 0x7f) << (7 * rang);
            if o & 0x80 == 0 {
                return Some(n);
            }
        }
        None
    }
    let mut lus = Vec::new();
    while !octets.is_empty() {
        let genre = nombre(&mut octets)?;
        let taille = usize::try_from(nombre(&mut octets)?).ok()?;
        let (valeur, reste) = octets.split_at_checked(taille)?;
        if genre & 7 != 2 {
            return None;
        }
        lus.push((genre >> 3, valeur));
        octets = reste;
    }
    Some(lus)
}

/// Le moteur écrit les 16 premiers octets de l'empreinte avec les lettres de « a » à « p ».
fn identite(cle: &[u8]) -> String {
    hexa(&plateforme::sha256(cle)[..16])
        .chars()
        .filter_map(|c| c.to_digit(16))
        .map(|n| char::from(b'a' + n as u8))
        .collect()
}

/// Prévient peu après le démarrage, puis toutes les heures : le PC peut rester allumé.
pub fn suivre(prevenir: impl Fn() + Send + 'static) {
    let essai = cfg!(debug_assertions) && std::env::var_os("HIVORA_STORE").is_some();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(if essai { 1 } else { 30 }));
        loop {
            prevenir();
            std::thread::sleep(Duration::from_secs(3600));
        }
    });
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
/// `imposer` : même si elle en a une, pour garder l'identité qu'elle a dans le store.
fn lire_manifeste(
    dossier: &Path,
    source: &str,
    cle: &[u8],
    imposer: bool,
) -> io::Result<Extension> {
    let chemin = dossier.join("manifest.json");
    let texte = fs::read_to_string(&chemin)?;
    let mut m: Value = serde_json::from_str(texte.trim_start_matches('\u{feff}'))?;
    if !m.is_object() {
        return Err(io::Error::other("manifeste inattendu"));
    }
    if imposer || m["key"].as_str().is_none() {
        m["key"] = BASE64_STANDARD.encode(cle).into();
    }
    doubler_le_fond(dossier, &mut m)?;
    fs::write(&chemin, serde_json::to_vec_pretty(&m)?)?;
    let brute: String = m["key"]
        .as_str()
        .unwrap_or_default()
        .split_whitespace()
        .collect();
    let cle = BASE64_STANDARD.decode(brute).map_err(io::Error::other)?;
    let id = identite(&cle);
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
        source: source.into(),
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
        epinglee: false,
        poses: BTreeMap::new(),
    })
}

/// Fait passer `extensions.js` avant son service de fond. À côté de lui : ses chemins relatifs restent justes.
fn doubler_le_fond(dossier: &Path, m: &mut Value) -> io::Result<()> {
    let fond = &mut m["background"];
    let Some(sien) = fond["service_worker"].as_str().map(String::from) else {
        return Ok(());
    };
    let (ou, nom) = sien.rsplit_once('/').unwrap_or(("", &sien));
    let module = fond["type"] == "module";
    let suite = Value::from(format!("./{nom}"));
    let suite = if module {
        // Les imports passent avant le reste d'un module : le nôtre a donc son propre fichier.
        format!("import \"./hivora-outils.js\";\nimport {suite};\n")
    } else {
        format!("{}\nimportScripts({suite});\n", script(""))
    };
    // Un chemin qui sort de l'extension n'est pas à nous : le moteur le refusera.
    let place = dossier.join(ou.trim_start_matches('/')).canonicalize()?;
    if nom == NOTRE || !place.starts_with(dossier.canonicalize()?) {
        return Ok(());
    }
    if module {
        fs::write(place.join("hivora-outils.js"), script(""))?;
    }
    fs::write(place.join(NOTRE), suite)?;
    let ou = if ou.is_empty() {
        String::new()
    } else {
        format!("{ou}/")
    };
    fond["service_worker"] = format!("{ou}{NOTRE}").into();
    Ok(())
}

/// Copie `de` dans `vers` avec notre script d'aujourd'hui. Faux s'il l'a déjà, ou n'en a pas besoin.
fn rafraichir(de: &Path, vers: &Path) -> io::Result<bool> {
    let m: Value = serde_json::from_slice(&fs::read(de.join("manifest.json"))?)?;
    let Some(fond) = m["background"]["service_worker"].as_str() else {
        return Ok(false);
    };
    let Some(ou) = fond.strip_suffix(NOTRE) else {
        return Ok(false);
    };
    let ou = ou.trim_start_matches('/');
    let outils = Path::new(ou).join("hivora-outils.js");
    let (fichier, neuf) = if de.join(&outils).is_file() {
        (outils, script(""))
    } else {
        let fichier = Path::new(ou).join(NOTRE);
        let ancien = fs::read_to_string(de.join(&fichier))?;
        let suite = ancien.rfind("\nimportScripts(").map(|i| &ancien[i..]);
        let suite = suite.ok_or_else(|| io::Error::other("script inattendu"))?;
        (fichier, script("") + suite)
    };
    if fs::read_to_string(de.join(&fichier))? == neuf {
        return Ok(false);
    }
    copier(de, vers)?;
    fs::write(vers.join(fichier), neuf)?;
    Ok(true)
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
/// Il passe aussi avant son service de fond, sans `page`.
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
        match preparer(DU_PC, d, nom, "", || Some(choisi.into())) {
            Suite::Prete(e) => *e,
            autre => panic!("{autre:?}"),
        }
    }

    #[test]
    fn une_extension_deja_la_recoit_le_script_du_jour() {
        let ici = Ici::nouveau("script");
        for (nom, type_, fichier) in [
            ("simple", "", NOTRE),
            ("module", r#","type":"module""#, "hivora-outils.js"),
        ] {
            let (de, vers) = (ici.0.join(nom), ici.0.join(format!("{nom}o")));
            fs::create_dir_all(de.join("fond")).unwrap();
            fs::write(de.join("fond/a.js"), "1").unwrap();
            let m = format!(r#"{{"background":{{"service_worker":"fond/a.js"{type_}}}}}"#);
            let mut m: Value = serde_json::from_str(&m).unwrap();
            doubler_le_fond(&de, &mut m).unwrap();
            fs::write(de.join("manifest.json"), m.to_string()).unwrap();
            assert!(!rafraichir(&de, &vers).unwrap(), "déjà à jour");
            let bon = fs::read_to_string(de.join("fond").join(fichier)).unwrap();
            fs::write(
                de.join("fond").join(fichier),
                bon.replace(&script(""), "ancien"),
            )
            .unwrap();
            assert!(rafraichir(&de, &vers).unwrap());
            assert_eq!(
                fs::read_to_string(vers.join("fond").join(fichier)).unwrap(),
                bon
            );
            assert!(vers.join("fond/a.js").is_file());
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
        assert!(e.a_verifier(u64::MAX).is_empty(), "le store seulement");
        e.contenu.extensions[0].source = "b".repeat(32);
        e.noter_verification(1000).unwrap();
        assert!(e.a_verifier(1000 + 86_399).is_empty());
        assert_eq!(
            e.a_verifier(1000 + 86_400),
            [("b".repeat(32), "1.2".into())]
        );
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
        let suite = preparer(DU_PC, &d.0, "1", "", || Some(d.0.clone()));
        assert!(matches!(suite, Suite::Echec("sansManifeste")));
        assert!(!d.0.join(DOSSIER).exists());
    }

    #[test]
    fn un_paquet_du_store_doit_etre_signe_par_la_bonne_extension() {
        assert!(du_store("pkehgijcmpdhfbdbbnkijodmdjhbjlgp"));
        assert!(!du_store("../../../../../../../../../../../x") && !du_store(DU_PC));
        let fiche = r#"<app appid="a" status="ok"><updatecheck codebase="u" status="ok" version="1.2"/></app>"#;
        assert_eq!(version_du_store(fiche), Some("1.2"));
        assert_eq!(
            version_du_store(r#"<updatecheck status="noupdate"/>"#),
            None
        );
        // Un vrai paquet signé passe par `essais/navigation.mjs` ; ici, ce qui est abîmé ne plante pas.
        let id = "a".repeat(32);
        for paquet in [
            &b""[..],
            b"Cr24",
            b"Cr24\x03\0\0\0\xff\xff\xff\xff",
            b"Cr24\x03\0\0\0\x02\0\0\0\x12\x7f",
            b"Cr24\x03\0\0\0\x03\0\0\0\xff\xff\xffzip",
        ] {
            assert!(ouvrir_crx(paquet, &id).is_none());
        }
        assert_eq!(hexa(&plateforme::sha256(b"abc"))[..16], *"ba7816bf8f01cfea");
        assert!(!plateforme::signature_valide(
            b"cle",
            b"message",
            b"signature"
        ));
        let suite = preparer("inconnue", Path::new("rien"), "1", "", || panic!("choix"));
        assert!(matches!(suite, Suite::Echec("reseau")));
    }
}
