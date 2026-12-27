//! Les favoris, dans `favoris.json`.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::adresse::{comme_adresse, est_web};
use crate::fichiers;

const FICHIER: &str = "favoris.json";
/// À augmenter à chaque changement de format, avec sa migration et son test.
const VERSION: u32 = 1;
const TITRE_MAX: usize = 200;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Favori {
    pub adresse: String,
    pub titre: String,
    /// Image `data:`, vide si le site n'en a pas.
    #[serde(default)]
    pub icone: String,
    /// Dans les raccourcis de l'espace.
    #[serde(default = "oui")]
    pub montre: bool,
}

fn oui() -> bool {
    true
}

#[derive(Serialize, Deserialize)]
struct Contenu {
    version: u32,
    favoris: Vec<Favori>,
}

pub struct Favoris {
    dossier: PathBuf,
    liste: Vec<Favori>,
}

impl Favoris {
    pub fn lire(dossier: &Path) -> Self {
        let liste = charger(dossier).unwrap_or_else(|e| {
            eprintln!("favoris : {e}");
            Vec::new()
        });
        Self {
            dossier: dossier.into(),
            liste,
        }
    }

    pub fn liste(&self) -> &[Favori] {
        &self.liste
    }

    /// Ajoute la page, ou la retire si elle y est déjà.
    pub fn basculer(&mut self, favori: Favori) -> io::Result<()> {
        if self.liste.iter().any(|f| f.adresse == favori.adresse) {
            return self.retirer(&favori.adresse);
        }
        self.changer(|liste| {
            if est_web(&favori.adresse) && !liste.iter().any(|f| f.adresse == favori.adresse) {
                liste.push(favori);
            }
        })
    }

    pub fn retirer(&mut self, adresse: &str) -> io::Result<()> {
        self.changer(|liste| liste.retain(|f| f.adresse != adresse))
    }

    /// Une adresse tapée. Rien ne change si elle y est déjà ou si ce n'est pas celle d'un site.
    pub fn ajouter(&mut self, texte: &str) -> io::Result<()> {
        let Some(adresse) = comme_adresse(texte.trim()) else {
            return Ok(());
        };
        if self.liste.iter().any(|f| f.adresse == adresse) {
            return self.montrer(&adresse, true);
        }
        let hote = url::Url::parse(&adresse)
            .ok()
            .and_then(|u| u.host_str().map(String::from))
            .unwrap_or_default();
        self.basculer(Favori {
            adresse,
            titre: hote.trim_start_matches("www.").into(),
            icone: String::new(),
            montre: true,
        })
    }

    pub fn montrer(&mut self, adresse: &str, montre: bool) -> io::Result<()> {
        self.changer(|liste| {
            if let Some(f) = liste.iter_mut().find(|f| f.adresse == adresse) {
                f.montre = montre;
            }
        })
    }

    /// Un nom vide laisse l'ancien.
    pub fn renommer(&mut self, adresse: &str, titre: &str) -> io::Result<()> {
        let titre: String = titre.trim().chars().take(TITRE_MAX).collect();
        if titre.is_empty() {
            return Ok(());
        }
        self.changer(|liste| {
            if let Some(f) = liste.iter_mut().find(|f| f.adresse == adresse) {
                f.titre = titre;
            }
        })
    }

    /// Le site a changé d'icône. Rend vrai s'il fallait la mettre à jour.
    pub fn rafraichir_icone(&mut self, adresse: &str, icone: &str) -> io::Result<bool> {
        let perimee = |f: &Favori| f.adresse == adresse && f.icone != icone;
        if icone.is_empty() || !self.liste.iter().any(perimee) {
            return Ok(false);
        }
        self.changer(|liste| {
            if let Some(f) = liste.iter_mut().find(|f| perimee(f)) {
                f.icone = icone.into();
            }
        })?;
        Ok(true)
    }

    /// Relit d'abord le fichier : une autre fenêtre a pu le changer. Rien ne change si l'écriture échoue.
    fn changer(&mut self, action: impl FnOnce(&mut Vec<Favori>)) -> io::Result<()> {
        let mut favoris = charger(&self.dossier)?;
        action(&mut favoris);
        let contenu = Contenu {
            version: VERSION,
            favoris,
        };
        fichiers::ecrire(&self.dossier, FICHIER, &contenu)?;
        self.liste = contenu.favoris;
        Ok(())
    }
}

/// Un fichier abîmé est mis de côté, jamais effacé. Celui d'une version plus récente n'est pas touché.
fn charger(dossier: &Path) -> io::Result<Vec<Favori>> {
    let chemin = dossier.join(FICHIER);
    let texte = match fs::read(&chemin) {
        Ok(t) => t,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e),
    };
    let valeur = serde_json::from_slice::<serde_json::Value>(&texte).unwrap_or_default();
    if valeur["version"].as_u64() > Some(VERSION.into()) {
        return Err(io::Error::other("fichier d'une version plus récente"));
    }
    match serde_json::from_value::<Contenu>(valeur) {
        Ok(contenu) => Ok(contenu.favoris),
        Err(e) => {
            let quand = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_or(0, |d| d.as_millis());
            eprintln!("favoris illisibles, mis de côté : {e}");
            fs::rename(chemin, dossier.join(format!("favoris-abime-{quand}.json")))?;
            Ok(Vec::new())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Dossier(PathBuf);
    impl Dossier {
        fn nouveau(nom: &str) -> Self {
            let d = std::env::temp_dir().join(format!("hivora-{nom}-{}", std::process::id()));
            fs::create_dir_all(&d).unwrap();
            Self(d)
        }
    }
    impl Drop for Dossier {
        fn drop(&mut self) {
            _ = fs::remove_dir_all(&self.0);
        }
    }

    fn favori(adresse: &str) -> Favori {
        Favori {
            adresse: adresse.into(),
            titre: "Titre".into(),
            icone: String::new(),
            montre: true,
        }
    }

    #[test]
    fn ajouter_renommer_retirer_et_relire() {
        let d = Dossier::nouveau("favoris");
        let mut f = Favoris::lire(&d.0);
        f.basculer(favori("https://a.fr/")).unwrap();
        f.basculer(favori("https://b.fr/")).unwrap();
        f.renommer("https://a.fr/", "  Mon site ").unwrap();
        f.renommer("https://b.fr/", "   ").unwrap();
        assert!(f.rafraichir_icone("https://a.fr/", "data:x").unwrap());
        assert!(!f.rafraichir_icone("https://a.fr/", "data:x").unwrap());
        assert!(!f.rafraichir_icone("https://a.fr/", "").unwrap());
        let relus = Favoris::lire(&d.0);
        assert_eq!(relus.liste(), f.liste());
        assert_eq!(relus.liste()[0].titre, "Mon site");
        assert_eq!(relus.liste()[0].icone, "data:x");
        assert_eq!(relus.liste()[1].titre, "Titre");
        f.basculer(favori("https://a.fr/")).unwrap();
        assert_eq!(Favoris::lire(&d.0).liste(), [favori("https://b.fr/")]);
    }

    #[test]
    fn seul_le_web_devient_un_favori() {
        let d = Dossier::nouveau("favoris-web");
        let mut f = Favoris::lire(&d.0);
        f.basculer(favori("javascript:alert(1)")).unwrap();
        assert!(f.liste().is_empty());
    }

    #[test]
    fn deux_fenetres_ne_s_effacent_pas() {
        let d = Dossier::nouveau("favoris-deux");
        let (mut une, mut deux) = (Favoris::lire(&d.0), Favoris::lire(&d.0));
        une.basculer(favori("https://a.fr/")).unwrap();
        deux.basculer(favori("https://b.fr/")).unwrap();
        assert_eq!(Favoris::lire(&d.0).liste().len(), 2);
    }

    #[test]
    fn un_fichier_illisible_n_est_jamais_perdu() {
        let d = Dossier::nouveau("favoris-abime");
        fs::write(d.0.join(FICHIER), "{coupé").unwrap();
        let mut f = Favoris::lire(&d.0);
        f.basculer(favori("https://a.fr/")).unwrap();
        let garde = fs::read_dir(&d.0)
            .unwrap()
            .flatten()
            .find(|e| e.file_name().to_string_lossy().starts_with("favoris-abime"));
        assert_eq!(fs::read_to_string(garde.unwrap().path()).unwrap(), "{coupé");

        let futur = r#"{"version":2,"autre":[]}"#;
        fs::write(d.0.join(FICHIER), futur).unwrap();
        let mut f = Favoris::lire(&d.0);
        assert!(f.basculer(favori("https://b.fr/")).is_err());
        assert!(f.liste().is_empty(), "l'étoile ne ment pas");
        assert_eq!(fs::read_to_string(d.0.join(FICHIER)).unwrap(), futur);
    }

    #[test]
    fn ajouter_une_adresse_et_choisir_ce_qui_se_voit() {
        let d = Dossier::nouveau("raccourcis");
        // Un fichier d'avant les raccourcis : tout se voit.
        let ancien = r#"{"version":1,"favoris":[{"adresse":"https://a.fr/","titre":"A"}]}"#;
        fs::write(d.0.join(FICHIER), ancien).unwrap();
        let mut f = Favoris::lire(&d.0);
        assert!(f.liste()[0].montre);
        f.ajouter(" www.exemple.fr ").unwrap();
        f.ajouter("des mots").unwrap();
        f.montrer("https://a.fr/", false).unwrap();
        f.montrer("https://www.exemple.fr/", false).unwrap();
        f.ajouter("www.exemple.fr").unwrap();
        let vu: Vec<_> = Favoris::lire(&d.0)
            .liste()
            .iter()
            .map(|f| (f.titre.clone(), f.montre))
            .collect();
        assert_eq!(vu, [("A".into(), false), ("exemple.fr".into(), true)]);
    }
}
