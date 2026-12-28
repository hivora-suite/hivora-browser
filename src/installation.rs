//! Le programme est son propre installateur : nommé « …setup… », il se copie chez la personne et s'inscrit dans
//! Windows. Installé, `--desinstaller` défait tout. Sans droits d'administrateur : rien hors de sa session.
//! `--silencieux` (ou `/S`) : sans fenêtre, avec les choix d'origine ; les données ne sont jamais effacées.

use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Deserialize;
use serde_json::json;
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::WindowBuilder;
use wry::http::Request;
use wry::{WebContext, WebViewBuilder};

use crate::fenetre::servir;
use crate::plateforme::{self, Registre};
use crate::session::VERROU;

const NOM: &str = "Hivora Browser";
const PROGRAMME: &str = "hivora-browser.exe";
const ANCIEN: &str = ".ancien";
const VERSION: &str = env!("CARGO_PKG_VERSION");
const PAGE: &str = "http://hivora.localhost/installateur";

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Mode {
    Installer,
    Desinstaller,
}

/// Ce que la page de l'installateur peut demander.
#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
enum Commande {
    Pret,
    Deplacer,
    Fermer,
    Installer { bureau: bool, pdf: bool },
    Desinstaller { donnees: bool },
    Ouvrir,
}

pub fn demande() -> Option<Mode> {
    let nom = std::env::current_exe().ok()?;
    mode(
        &nom.file_stem()?.to_string_lossy(),
        std::env::args().skip(1),
    )
}

fn mode(nom: &str, mut args: impl Iterator<Item = String>) -> Option<Mode> {
    let setup = nom.to_lowercase().contains("setup");
    match args.find(|a| a == "--desinstaller" || a == "--installer") {
        Some(a) if a == "--desinstaller" => Some(Mode::Desinstaller),
        Some(_) => Some(Mode::Installer),
        None => setup.then_some(Mode::Installer),
    }
}

/// Où tout se pose. Les essais ont leurs propres places, registre compris.
struct Lieux {
    programmes: PathBuf,
    menu: PathBuf,
    bureau: PathBuf,
    donnees: PathBuf,
    /// Sous `HKEY_CURRENT_USER`, avec sa barre à la fin.
    registre: String,
}

impl Lieux {
    fn trouver() -> io::Result<Self> {
        let donnees = plateforme::dossier_donnees();
        if cfg!(debug_assertions)
            && let Some(d) = std::env::var_os("HIVORA_INSTALLATION").map(PathBuf::from)
        {
            return Ok(Self {
                programmes: d.join("Programs"),
                menu: d.join("menu"),
                bureau: d.join("bureau"),
                donnees,
                registre: r"Software\Hivora Essai\".into(),
            });
        }
        let [programmes, menu, bureau] = plateforme::dossiers_d_installation()?;
        Ok(Self {
            programmes,
            menu,
            bureau,
            donnees,
            registre: r"Software\".into(),
        })
    }

    fn dossier(&self) -> PathBuf {
        self.programmes.join(NOM)
    }

    fn programme(&self) -> PathBuf {
        self.dossier().join(PROGRAMME)
    }

    fn raccourcis(&self) -> [PathBuf; 2] {
        [&self.menu, &self.bureau].map(|d| d.join(format!("{NOM}.lnk")))
    }

    fn cle(&self, suite: &str) -> Registre {
        Registre(format!("{}{suite}", self.registre))
    }

    fn cle_programme(&self) -> Registre {
        self.cle(&format!(
            r"Microsoft\Windows\CurrentVersion\Uninstall\{NOM}"
        ))
    }

    fn installer(&self, source: &Path, bureau: bool, pdf: bool) -> io::Result<()> {
        let (dossier, programme) = (self.dossier(), self.programme());
        fs::create_dir_all(&dossier)?;
        self.balayer();
        // Copié à côté puis renommé : une coupure laisse l'ancien. Un programme ouvert se renomme, il continue.
        let neuf = dossier.join("hivora-browser.nouveau");
        // Pas `fs::copy` : il garderait la marque « téléchargé », et SmartScreen reviendrait à chaque ouverture.
        fs::write(&neuf, fs::read(source)?)?;
        if programme.exists() {
            fs::rename(&programme, dossier.join(unique()))?;
        }
        fs::rename(&neuf, &programme)?;

        let [menu, sur_le_bureau] = self.raccourcis();
        plateforme::creer_raccourci(&menu, &programme)?;
        if bureau {
            plateforme::creer_raccourci(&sur_le_bureau, &programme)?;
        }
        let exe = programme.display();
        let cle = self.cle_programme();
        cle.ecrire("DisplayName", NOM)?;
        cle.ecrire("DisplayVersion", VERSION)?;
        cle.ecrire("Publisher", "Hivora")?;
        cle.ecrire("DisplayIcon", &format!("\"{exe}\",0"))?;
        cle.ecrire("InstallLocation", &dossier.display().to_string())?;
        cle.ecrire("UninstallString", &format!("\"{exe}\" --desinstaller"))?;
        cle.ecrire(
            "QuietUninstallString",
            &format!("\"{exe}\" --desinstaller --silencieux"),
        )?;
        cle.ecrire_nombre(
            "EstimatedSize",
            (fs::metadata(&programme)?.len() / 1024) as u32,
        )?;
        cle.ecrire_nombre("NoModify", 1)?;
        cle.ecrire_nombre("NoRepair", 1)?;
        if pdf {
            self.proposer_pour_les_pdf()?;
        } else {
            self.oublier_les_pdf()?;
        }
        plateforme::prevenir_l_explorateur();
        Ok(())
    }

    /// Dans « Ouvrir avec » ; le choix par défaut reste à la personne, Windows l'exige.
    fn proposer_pour_les_pdf(&self) -> io::Result<()> {
        let exe = self.programme();
        let exe = exe.display();
        let classe = |suite: &str| self.cle(&format!(r"Classes\Hivora.PDF{suite}"));
        classe("").ecrire("", "Document PDF")?;
        classe(r"\Application").ecrire("ApplicationName", NOM)?;
        classe(r"\DefaultIcon").ecrire("", &format!("\"{exe}\",0"))?;
        classe(r"\shell\open\command").ecrire("", &format!("\"{exe}\" \"%1\""))?;
        self.cle(r"Classes\.pdf\OpenWithProgids")
            .ecrire("Hivora.PDF", "")?;
        let capacites = self.cle(&format!(r"{NOM}\Capabilities"));
        capacites.ecrire("ApplicationName", NOM)?;
        capacites.ecrire("ApplicationDescription", "Navigateur, avec éditeur de PDF")?;
        self.cle(&format!(r"{NOM}\Capabilities\FileAssociations"))
            .ecrire(".pdf", "Hivora.PDF")?;
        self.cle("RegisteredApplications").ecrire(NOM, &capacites.0)
    }

    fn oublier_les_pdf(&self) -> io::Result<()> {
        self.cle(r"Classes\Hivora.PDF").supprimer()?;
        self.cle(NOM).supprimer()?;
        self.cle(r"Classes\.pdf\OpenWithProgids")
            .retirer("Hivora.PDF")?;
        self.cle("RegisteredApplications").retirer(NOM)
    }

    fn desinstaller(&self, donnees: bool) -> io::Result<()> {
        if donnees && self.donnees.is_dir() {
            // Ouvert, Hivora réécrirait ses fichiers à sa fermeture. Le verrou est rendu avant d'effacer.
            let libre = File::create(self.donnees.join(VERROU)).and_then(|v| Ok(v.try_lock()?));
            libre.map_err(|_| io::Error::new(io::ErrorKind::ResourceBusy, "ouvert"))?;
            effacer(&self.donnees)?;
        }
        for r in self.raccourcis().iter().filter(|r| r.exists()) {
            fs::remove_file(r)?;
        }
        self.oublier_les_pdf()?;
        let programme = self.programme();
        if programme.exists() && fs::remove_file(&programme).is_err() {
            // Un programme ouvert, comme celui-ci, ne s'efface pas mais se déplace.
            fs::rename(&programme, std::env::temp_dir().join(unique()))?;
        }
        self.balayer();
        // Seulement s'il est vide : on n'efface pas ce qu'on n'a pas mis. Encore ouvert, c'est sans gravité.
        _ = fs::remove_dir(self.dossier());
        // En dernier : si quelque chose a échoué, Windows propose encore de désinstaller.
        self.cle_programme().supprimer()?;
        plateforme::prevenir_l_explorateur();
        Ok(())
    }

    /// Les programmes remplacés, sauf ceux qui tournent encore.
    fn balayer(&self) {
        for f in fs::read_dir(self.dossier()).into_iter().flatten().flatten() {
            let ancien = f.file_name().to_string_lossy().ends_with(ANCIEN);
            if ancien && fs::remove_file(f.path()).is_err() {
                _ = fs::rename(f.path(), std::env::temp_dir().join(unique()));
            }
        }
    }
}

fn unique() -> String {
    format!("hivora-browser-{}{ANCIEN}", crate::empreinte::hasard())
}

/// Le moteur lâche ses fichiers un peu après la fenêtre.
fn effacer(dossier: &Path) -> io::Result<()> {
    let mut essais = 0;
    loop {
        match fs::remove_dir_all(dossier) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(_) if essais < 10 => {
                essais += 1;
                std::thread::sleep(Duration::from_millis(300));
            }
            r => return r,
        }
    }
}

pub fn lancer(mode: Mode) -> Result<(), Box<dyn std::error::Error>> {
    let lieux = Lieux::trouver()?;
    let source = std::env::current_exe()?;
    let silencieux = std::env::args().any(|a| a == "--silencieux" || a == "/S");
    if silencieux {
        match mode {
            Mode::Installer => lieux.installer(&source, true, true)?,
            Mode::Desinstaller => lieux.desinstaller(false)?,
        }
        return Ok(());
    }

    let boucle = EventLoopBuilder::<Commande>::with_user_event().build();
    let fenetre = plateforme::habiller(WindowBuilder::new())
        .with_title(NOM)
        .with_inner_size(LogicalSize::new(760.0, 500.0))
        .with_resizable(false)
        .with_visible(false)
        .build(&boucle)?;
    plateforme::retirer_titre(&fenetre)?;
    if let Some(ecran) = fenetre.current_monitor() {
        let (e, f) = (ecran.size(), fenetre.outer_size());
        let milieu = |e: u32, f: u32| (e.saturating_sub(f) / 2) as i32;
        fenetre.set_outer_position(tao::dpi::PhysicalPosition::new(
            ecran.position().x + milieu(e.width, f.width),
            ecran.position().y + milieu(e.height, f.height),
        ));
    }
    let etat = json!({
        "mode": if mode == Mode::Installer { "installer" } else { "desinstaller" },
        "version": VERSION,
        "avant": lieux.cle_programme().lire("DisplayVersion"),
    });
    // Jamais dans le dossier des données : on peut avoir à l'effacer.
    let provisoire =
        std::env::temp_dir().join(format!("hivora-installateur-{}", std::process::id()));
    let mut contexte = WebContext::new(Some(provisoire.clone()));
    let canal = boucle.create_proxy();
    let vue = WebViewBuilder::new_with_web_context(&mut contexte)
        .with_custom_protocol("hivora".into(), |_, d| servir(&d))
        .with_initialization_script(format!("const ETAT = {etat}"))
        .with_ipc_handler(move |m: Request<String>| {
            if m.uri() == PAGE
                && let Ok(c) = serde_json::from_str(m.body())
            {
                _ = canal.send_event(c);
            }
        })
        .with_navigation_handler(|url| url == PAGE)
        .with_devtools(cfg!(debug_assertions))
        .with_url(PAGE)
        .build(&fenetre)?;
    let mut vue = Some((vue, contexte));

    boucle.run(move |evenement, _, suite| {
        *suite = ControlFlow::Wait;
        let repondre = |r: io::Result<()>| {
            let script = match r {
                Ok(()) => "fini()".into(),
                Err(e) if e.kind() == io::ErrorKind::ResourceBusy => "rate('ouvert')".into(),
                Err(e) => format!("rate('', {})", json!(e.to_string())),
            };
            if let Some((v, _)) = &vue {
                _ = v.evaluate_script(&script);
            }
        };
        match evenement {
            Event::UserEvent(c) => match c {
                Commande::Pret => fenetre.set_visible(true),
                Commande::Deplacer => _ = fenetre.drag_window(),
                Commande::Fermer => *suite = ControlFlow::Exit,
                Commande::Installer { bureau, pdf } => {
                    repondre(lieux.installer(&source, bureau, pdf))
                }
                Commande::Desinstaller { donnees } => repondre(lieux.desinstaller(donnees)),
                Commande::Ouvrir => {
                    _ = std::process::Command::new(lieux.programme()).spawn();
                    *suite = ControlFlow::Exit;
                }
            },
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *suite = ControlFlow::Exit,
            Event::LoopDestroyed => {
                fenetre.set_visible(false);
                drop(vue.take());
                _ = effacer(&provisoire);
            }
            _ => {}
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn le_nom_ou_l_option_choisit() {
        let m = |nom: &str, args: &[&str]| mode(nom, args.iter().map(|a| a.to_string()));
        assert_eq!(m("hivora-browser", &[]), None);
        assert_eq!(m("hivora-browser", &["C:/setup.pdf"]), None);
        assert_eq!(
            m("Hivora-Browser-0.1.0-Setup (1)", &[]),
            Some(Mode::Installer)
        );
        assert_eq!(
            m("hivora-browser", &["--desinstaller"]),
            Some(Mode::Desinstaller)
        );
    }

    #[test]
    fn installer_mettre_a_jour_et_tout_retirer() {
        let d = std::env::temp_dir().join(format!("hivora-installation-{}", std::process::id()));
        let registre = format!(r"Software\Hivora Test {}\", std::process::id());
        let l = Lieux {
            programmes: d.join("Programs"),
            menu: d.join("menu"),
            bureau: d.join("bureau"),
            donnees: d.join("donnees"),
            registre: registre.clone(),
        };
        for p in [&l.menu, &l.bureau, &l.donnees] {
            fs::create_dir_all(p).unwrap();
        }
        fs::write(l.donnees.join("favoris.json"), "a").unwrap();
        let source = d.join("setup.exe");
        let fichiers = || fs::read_dir(l.dossier()).unwrap().count();
        let pdf = || l.cle(r"Classes\Hivora.PDF\shell\open\command").lire("");

        for contenu in ["un", "deux"] {
            fs::write(&source, contenu).unwrap();
            fs::write(
                d.join("setup.exe:Zone.Identifier"),
                "[ZoneTransfer]\r\nZoneId=3",
            )
            .unwrap();
            l.installer(&source, true, true).unwrap();
            assert_eq!(fs::read_to_string(l.programme()).unwrap(), contenu);
        }
        assert!(
            fs::read(l.dossier().join(format!("{PROGRAMME}:Zone.Identifier"))).is_err(),
            "sans la marque « téléchargé »"
        );
        assert!(fichiers() <= 2, "le programme, et l'ancien au plus");
        assert!(l.raccourcis().iter().all(|r| r.is_file()));
        assert_eq!(l.cle_programme().lire("DisplayVersion").unwrap(), VERSION);
        assert_eq!(
            pdf().unwrap(),
            format!("\"{}\" \"%1\"", l.programme().display())
        );
        l.installer(&source, false, false).unwrap();
        assert!(pdf().is_none());
        assert!(l.cle("RegisteredApplications").lire(NOM).is_none());

        // Ouvert : on refuse d'effacer les données, et rien n'est retiré.
        let verrou = File::create(l.donnees.join(VERROU)).unwrap();
        verrou.try_lock().unwrap();
        assert!(l.desinstaller(true).is_err());
        assert!(l.programme().exists() && l.donnees.join("favoris.json").exists());
        drop(verrou);

        // Un fichier de la personne dans notre dossier reste.
        fs::write(l.dossier().join("a-moi.txt"), "").unwrap();
        l.desinstaller(false).unwrap();
        assert!(l.donnees.join("favoris.json").exists(), "données gardées");
        assert_eq!(fichiers(), 1);
        assert!(!l.raccourcis().iter().any(|r| r.exists()));
        assert!(l.cle_programme().lire("DisplayName").is_none());
        l.desinstaller(true).unwrap();
        assert!(!l.donnees.exists());

        Registre(registre.trim_end_matches('\\').into())
            .supprimer()
            .unwrap();
        fs::remove_dir_all(d).unwrap();
    }
}
