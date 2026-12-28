//! Les favoris et leurs dossiers, dans `favoris.json`.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::adresse::{comme_adresse, est_web};
use crate::fichiers;
use crate::import::Importe;

const FICHIER: &str = "favoris.json";
/// À augmenter à chaque changement de format, avec sa migration et son test.
/// 2 : les dossiers. Un fichier 1 se lit tel quel, tout y est hors dossier.
const VERSION: u32 = 2;
const TITRE_MAX: usize = 200;
const DOSSIER_MAX: usize = 40;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Favori {
    pub adresse: String,
    pub titre: String,
    /// Image `data:`, vide si le site n'en a pas.
    #[serde(default)]
    pub icone: String,
    /// En accès rapide : dans le menu de l'espace, ou dans la barre de gauche.
    #[serde(default = "oui")]
    pub montre: bool,
    #[serde(default)]
    pub dossier: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Dossier {
    pub id: u32,
    /// Vide : l'interface donne un nom, dans sa langue.
    pub nom: String,
}

fn oui() -> bool {
    true
}

#[derive(Default, Serialize, Deserialize)]
pub struct Contenu {
    version: u32,
    favoris: Vec<Favori>,
    #[serde(default)]
    dossiers: Vec<Dossier>,
}

pub struct Favoris {
    dossier: PathBuf,
    contenu: Contenu,
}

impl Favoris {
    pub fn lire(dossier: &Path) -> Self {
        let contenu = charger(dossier).unwrap_or_else(|e| {
            eprintln!("favoris : {e}");
            Contenu::default()
        });
        Self {
            dossier: dossier.into(),
            contenu,
        }
    }

    pub fn contenu(&self) -> &Contenu {
        &self.contenu
    }

    pub fn liste(&self) -> &[Favori] {
        &self.contenu.favoris
    }

    /// Ajoute la page, ou la retire si elle y est déjà.
    pub fn basculer(&mut self, favori: Favori) -> io::Result<()> {
        if self.liste().iter().any(|f| f.adresse == favori.adresse) {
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
        if self.liste().iter().any(|f| f.adresse == adresse) {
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
            dossier: None,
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
        if icone.is_empty() || !self.liste().iter().any(perimee) {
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
        self.changer_tout(|c| action(&mut c.favoris))
    }

    fn changer_tout(&mut self, action: impl FnOnce(&mut Contenu)) -> io::Result<()> {
        let mut contenu = charger(&self.dossier)?;
        action(&mut contenu);
        contenu.version = VERSION;
        fichiers::ecrire(&self.dossier, FICHIER, &contenu)?;
        self.contenu = contenu;
        Ok(())
    }

    /// Un nouveau dossier, avec ce favori dedans s'il y en a un. Rend son numéro.
    pub fn creer_dossier(&mut self, adresse: Option<&str>) -> io::Result<u32> {
        let mut id = 0;
        self.changer_tout(|c| {
            id = 1 + c.dossiers.iter().map(|d| d.id).max().unwrap_or(0);
            c.dossiers.push(Dossier {
                id,
                nom: String::new(),
            });
            for f in &mut c.favoris {
                if Some(f.adresse.as_str()) == adresse {
                    f.dossier = Some(id);
                }
            }
        })?;
        Ok(id)
    }

    pub fn renommer_dossier(&mut self, id: u32, nom: &str) -> io::Result<()> {
        let nom: String = nom.trim().chars().take(DOSSIER_MAX).collect();
        self.changer_tout(|c| {
            if let Some(d) = c
                .dossiers
                .iter_mut()
                .find(|d| d.id == id && !nom.is_empty())
            {
                d.nom = nom;
            }
        })
    }

    /// Ses favoris ne sont pas perdus : ils en sortent.
    pub fn supprimer_dossier(&mut self, id: u32) -> io::Result<()> {
        self.changer_tout(|c| {
            c.dossiers.retain(|d| d.id != id);
            for f in c.favoris.iter_mut().filter(|f| f.dossier == Some(id)) {
                f.dossier = None;
            }
        })
    }

    /// Sans dossier : hors de tout dossier.
    pub fn ranger(&mut self, adresse: &str, dossier: Option<u32>) -> io::Result<()> {
        self.changer_tout(|c| {
            if dossier.is_none_or(|id| c.dossiers.iter().any(|d| d.id == id))
                && let Some(f) = c.favoris.iter_mut().find(|f| f.adresse == adresse)
            {
                f.dossier = dossier;
            }
        })
    }

    /// Juste avant ou juste après cet autre favori, dans le même dossier que lui.
    pub fn placer(&mut self, adresse: &str, repere: &str, apres: bool) -> io::Result<()> {
        self.changer(|liste| {
            let ou = |l: &[Favori], a: &str| l.iter().position(|f| f.adresse == a);
            let (Some(de), Some(_), true) =
                (ou(liste, adresse), ou(liste, repere), adresse != repere)
            else {
                return;
            };
            let mut f = liste.remove(de);
            if let Some(vers) = ou(liste, repere) {
                f.dossier = liste[vers].dossier;
                liste.insert(vers + usize::from(apres), f);
            }
        })
    }

    /// Combien de ces favoris ne sont pas encore ici.
    pub fn nouveaux(&self, importes: &[Importe]) -> usize {
        let mut vus: HashSet<_> = self.liste().iter().map(|f| f.adresse.as_str()).collect();
        importes.iter().filter(|i| vus.insert(&i.adresse)).count()
    }

    /// Ajoute ceux qui manquent, sans toucher aux autres. Un dossier du même nom sert à nouveau. Rend leur nombre.
    pub fn importer(&mut self, importes: Vec<Importe>) -> io::Result<usize> {
        let mut ajoutes = 0;
        self.changer_tout(|c| {
            let mut vus: HashSet<_> = c.favoris.iter().map(|f| f.adresse.clone()).collect();
            for i in importes {
                if !vus.insert(i.adresse.clone()) {
                    continue;
                }
                // Trop long : la fin du chemin en dit plus que le début.
                let trop = i.dossier.chars().count().saturating_sub(DOSSIER_MAX);
                let nom: String = i.dossier.chars().skip(trop).collect();
                let dossier = (!nom.is_empty()).then(|| {
                    if let Some(d) = c.dossiers.iter().find(|d| d.nom == nom) {
                        return d.id;
                    }
                    let id = 1 + c.dossiers.iter().map(|d| d.id).max().unwrap_or(0);
                    c.dossiers.push(Dossier { id, nom });
                    id
                });
                c.favoris.push(Favori {
                    titre: i.titre.chars().take(TITRE_MAX).collect(),
                    adresse: i.adresse,
                    icone: String::new(), // elle arrive à la première visite
                    montre: i.en_vue,
                    dossier,
                });
                ajoutes += 1;
            }
        })?;
        Ok(ajoutes)
    }
}

/// Un fichier abîmé est mis de côté, jamais effacé. Celui d'une version plus récente n'est pas touché.
fn charger(dossier: &Path) -> io::Result<Contenu> {
    let chemin = dossier.join(FICHIER);
    let texte = match fichiers::lire(&chemin) {
        Ok(t) => t,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Contenu::default()),
        Err(e) => return Err(e),
    };
    let valeur = serde_json::from_slice::<serde_json::Value>(&texte).unwrap_or_default();
    if valeur["version"].as_u64() > Some(VERSION.into()) {
        return Err(io::Error::other("fichier d'une version plus récente"));
    }
    match serde_json::from_value::<Contenu>(valeur) {
        Ok(contenu) => Ok(contenu),
        Err(e) => {
            let quand = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_or(0, |d| d.as_millis());
            eprintln!("favoris illisibles, mis de côté : {e}");
            fs::rename(chemin, dossier.join(format!("favoris-abime-{quand}.json")))?;
            Ok(Contenu::default())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Temporaire(PathBuf);
    impl Temporaire {
        fn nouveau(nom: &str) -> Self {
            let d = std::env::temp_dir().join(format!("hivora-{nom}-{}", std::process::id()));
            fs::create_dir_all(&d).unwrap();
            Self(d)
        }
    }
    impl Drop for Temporaire {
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
            dossier: None,
        }
    }

    #[test]
    fn ajouter_renommer_retirer_et_relire() {
        let d = Temporaire::nouveau("favoris");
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
        let d = Temporaire::nouveau("favoris-web");
        let mut f = Favoris::lire(&d.0);
        f.basculer(favori("javascript:alert(1)")).unwrap();
        assert!(f.liste().is_empty());
    }

    #[test]
    fn deux_fenetres_ne_s_effacent_pas() {
        let d = Temporaire::nouveau("favoris-deux");
        let (mut une, mut deux) = (Favoris::lire(&d.0), Favoris::lire(&d.0));
        une.basculer(favori("https://a.fr/")).unwrap();
        deux.basculer(favori("https://b.fr/")).unwrap();
        assert_eq!(Favoris::lire(&d.0).liste().len(), 2);
    }

    #[test]
    fn un_fichier_illisible_n_est_jamais_perdu() {
        let d = Temporaire::nouveau("favoris-abime");
        fs::write(d.0.join(FICHIER), "{coupé").unwrap();
        let mut f = Favoris::lire(&d.0);
        f.basculer(favori("https://a.fr/")).unwrap();
        let garde = fs::read_dir(&d.0)
            .unwrap()
            .flatten()
            .find(|e| e.file_name().to_string_lossy().starts_with("favoris-abime"));
        assert_eq!(fs::read_to_string(garde.unwrap().path()).unwrap(), "{coupé");

        let futur = r#"{"version":3,"autre":[]}"#;
        fs::write(d.0.join(FICHIER), futur).unwrap();
        let mut f = Favoris::lire(&d.0);
        assert!(f.basculer(favori("https://b.fr/")).is_err());
        assert!(f.liste().is_empty(), "l'étoile ne ment pas");
        assert_eq!(fs::read_to_string(d.0.join(FICHIER)).unwrap(), futur);
    }

    #[test]
    fn les_dossiers_rangent_sans_rien_perdre() {
        let d = Temporaire::nouveau("favoris-dossiers");
        // Un fichier d'avant les dossiers.
        let ancien = r#"{"version":1,"favoris":[{"adresse":"https://a.fr/","titre":"A"},{"adresse":"https://b.fr/","titre":"B"}]}"#;
        fs::write(d.0.join(FICHIER), ancien).unwrap();
        let mut f = Favoris::lire(&d.0);
        let ou = |f: &Favoris| f.liste().iter().map(|f| f.dossier).collect::<Vec<_>>();
        assert_eq!(ou(&f), [None, None]);
        let un = f.creer_dossier(Some("https://a.fr/")).unwrap();
        let deux = f.creer_dossier(None).unwrap();
        f.renommer_dossier(un, "  Cuisine ").unwrap();
        f.renommer_dossier(un, " ").unwrap();
        f.ranger("https://b.fr/", Some(deux)).unwrap();
        f.ranger("https://b.fr/", Some(99)).unwrap();
        let mut relus = Favoris::lire(&d.0);
        assert_eq!(ou(&relus), [Some(un), Some(deux)]);
        assert_eq!(relus.contenu().dossiers[0].nom, "Cuisine");
        relus.supprimer_dossier(un).unwrap();
        relus.ranger("https://b.fr/", None).unwrap();
        assert_eq!(ou(&relus), [None, None], "aucun favori perdu");
        assert_eq!(relus.contenu().dossiers.len(), 1);
    }

    #[test]
    fn placer_change_l_ordre_et_le_dossier() {
        let d = Temporaire::nouveau("favoris-ordre");
        let mut f = Favoris::lire(&d.0);
        for a in ["https://a.fr/", "https://b.fr/", "https://c.fr/"] {
            f.basculer(favori(a)).unwrap();
        }
        let ordre = |d: &Path| -> String {
            let f = Favoris::lire(d);
            f.liste().iter().map(|f| &f.adresse[8..9]).collect()
        };
        f.placer("https://a.fr/", "https://c.fr/", true).unwrap();
        assert_eq!(ordre(&d.0), "bca");
        f.placer("https://a.fr/", "https://b.fr/", false).unwrap();
        assert_eq!(ordre(&d.0), "abc");
        f.placer("https://a.fr/", "https://a.fr/", true).unwrap();
        f.placer("https://a.fr/", "https://z.fr/", true).unwrap();
        f.placer("https://z.fr/", "https://a.fr/", true).unwrap();
        assert_eq!(ordre(&d.0), "abc");
        let id = f.creer_dossier(Some("https://c.fr/")).unwrap();
        f.placer("https://a.fr/", "https://c.fr/", false).unwrap();
        assert_eq!(ordre(&d.0), "bac");
        assert_eq!(f.liste()[1].dossier, Some(id));
    }

    #[test]
    fn importer_ajoute_ce_qui_manque_une_seule_fois() {
        let d = Temporaire::nouveau("favoris-import");
        let mut f = Favoris::lire(&d.0);
        f.basculer(favori("https://a.fr/")).unwrap();
        let recus = || {
            let un = |adresse: &str, dossier: &str, en_vue| Importe {
                adresse: adresse.into(),
                titre: "Autre".into(),
                dossier: dossier.into(),
                en_vue,
            };
            vec![
                un("https://a.fr/", "", true),
                un("https://b.fr/", "Cuisine", false),
                un("https://b.fr/", "", true),
                un("https://c.fr/", "Cuisine", false),
                un("https://d.fr/", "", false),
            ]
        };
        assert_eq!(f.nouveaux(&recus()), 3);
        assert_eq!(f.importer(recus()).unwrap(), 3);
        assert_eq!(f.nouveaux(&recus()), 0);
        assert_eq!(f.importer(recus()).unwrap(), 0);
        let relus = Favoris::lire(&d.0);
        assert_eq!(relus.liste()[0].titre, "Titre", "le sien ne change pas");
        let ou: Vec<_> = relus.liste().iter().map(|f| f.dossier).collect();
        assert_eq!(ou, [None, Some(1), Some(1), None]);
        assert_eq!(relus.contenu().dossiers.len(), 1);
    }

    #[test]
    fn ajouter_une_adresse_et_choisir_ce_qui_se_voit() {
        let d = Temporaire::nouveau("raccourcis");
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
