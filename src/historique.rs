//! L'historique, dans `historique.jsonl` : une visite par ligne, ajoutée à la fin.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::ops::Range;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::adresse::est_web;
use crate::fichiers;

const FICHIER: &str = "historique.jsonl";
const JOURS_GARDES: u64 = 90;
const VISITES_GARDEES: usize = 20_000;
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Visite {
    /// En secondes depuis 1970.
    pub quand: u64,
    pub adresse: String,
    pub titre: String,
}

/// Les pages d'une période, chacune une seule fois, la dernière vue d'abord.
#[derive(Debug, Default, Serialize)]
pub struct Periode {
    pub nombre: usize,
    /// Les premières seulement.
    pub visites: Vec<Visite>,
}

pub struct Historique {
    dossier: PathBuf,
}

impl Historique {
    pub fn dans(dossier: PathBuf) -> Self {
        Self { dossier }
    }

    /// Oublie au passage les visites trop vieilles.
    pub fn ouvrir(dossier: PathBuf, maintenant: u64) -> io::Result<Self> {
        let historique = Self::dans(dossier);
        let toutes = historique.lire()?;
        let limite = maintenant.saturating_sub(JOURS_GARDES * 24 * 3600);
        let en_trop = toutes.len().saturating_sub(VISITES_GARDEES);
        let gardees: Vec<_> = toutes
            .iter()
            .skip(en_trop)
            .filter(|v| v.quand >= limite)
            .collect();
        if gardees.len() < toutes.len() {
            historique.remplacer(&gardees)?;
        }
        Ok(historique)
    }

    pub fn ajouter(&self, visite: &Visite) -> io::Result<()> {
        if fichiers::prive() || !est_web(&visite.adresse) {
            return Ok(());
        }
        let mut ligne = serde_json::to_vec(visite)?;
        ligne.push(b'\n');
        fichiers::ajouter(&self.dossier, FICHIER, &ligne)
    }

    /// Les pages qui contiennent tous les mots, par période. `debuts` : du plus récent au plus ancien.
    pub fn chercher(&self, texte: &str, debuts: &[u64], max: usize) -> io::Result<Vec<Periode>> {
        let texte = texte.to_lowercase();
        let mots: Vec<&str> = texte.split_whitespace().collect();
        let mut vues = HashSet::new();
        let mut periodes: Vec<Periode> = debuts.iter().map(|_| Periode::default()).collect();
        for v in self.lire()?.into_iter().rev() {
            let Some(n) = debuts.iter().position(|d| v.quand >= *d) else {
                continue;
            };
            let page = format!("{} {}", v.titre, v.adresse).to_lowercase();
            if mots.iter().all(|m| page.contains(m)) && vues.insert((n, v.adresse.clone())) {
                periodes[n].nombre += 1;
                if periodes[n].visites.len() < max {
                    periodes[n].visites.push(v);
                }
            }
        }
        Ok(periodes)
    }

    /// Combien de pages différentes ont été vues entre ces moments.
    pub fn compter(&self, quand: &Range<u64>) -> io::Result<usize> {
        let toutes = self.lire()?;
        let dedans = toutes.iter().filter(|v| quand.contains(&v.quand));
        Ok(dedans.map(|v| &v.adresse).collect::<HashSet<_>>().len())
    }

    /// Oublie ce qui a été vu entre ces moments. Rend les adresses qui restent.
    pub fn effacer_entre(&self, quand: &Range<u64>) -> io::Result<HashSet<String>> {
        let toutes = self.lire()?;
        let gardees: Vec<_> = toutes
            .iter()
            .filter(|v| !quand.contains(&v.quand))
            .collect();
        if gardees.is_empty() {
            self.effacer()?;
        } else if gardees.len() < toutes.len() {
            self.remplacer(&gardees)?;
        }
        Ok(gardees.iter().map(|v| v.adresse.clone()).collect())
    }

    /// Toutes les visites de cette page.
    pub fn retirer(&self, adresse: &str) -> io::Result<()> {
        let toutes = self.lire()?;
        let gardees: Vec<_> = toutes.iter().filter(|v| v.adresse != adresse).collect();
        self.remplacer(&gardees)
    }

    fn effacer(&self) -> io::Result<()> {
        match fs::remove_file(self.dossier.join(FICHIER)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }

    /// Une ligne abîmée est ignorée, les autres restent.
    pub fn lire(&self) -> io::Result<Vec<Visite>> {
        let texte = match fichiers::lire(&self.dossier.join(FICHIER)) {
            Ok(t) => t,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(e),
        };
        Ok(texte
            .split(|o| *o == b'\n')
            .filter_map(|l| serde_json::from_slice(l).ok())
            .collect())
    }

    fn remplacer(&self, visites: &[&Visite]) -> io::Result<()> {
        let mut texte = Vec::new();
        for v in visites {
            serde_json::to_writer(&mut texte, v)?;
            texte.push(b'\n');
        }
        fichiers::ecrire_octets(&self.dossier, FICHIER, &texte)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noter_chercher_retirer_effacer() {
        let d = std::env::temp_dir().join(format!("hivora-historique-{}", std::process::id()));
        const JOUR: u64 = 24 * 3600;
        let h = Historique::ouvrir(d.clone(), 100 * JOUR).unwrap();
        let noter = |jour: u64, adresse: &str, titre: &str| {
            h.ajouter(&Visite {
                quand: jour * JOUR,
                adresse: adresse.into(),
                titre: titre.into(),
            })
            .unwrap();
        };
        noter(1, "https://vieux.fr/", "Vieux");
        noter(98, "https://a.fr/", "Tarte aux pommes");
        noter(99, "https://b.fr/", "Pommes\nde terre");
        noter(100, "https://a.fr/", "Tarte aux pommes");
        noter(100, "file:///C:/secret", "Non");
        let vus = |t: &str| -> Vec<String> {
            let trouvees = h.chercher(t, &[0], 99).unwrap().remove(0);
            trouvees.visites.into_iter().map(|v| v.adresse).collect()
        };
        assert_eq!(
            vus(""),
            ["https://a.fr/", "https://b.fr/", "https://vieux.fr/"]
        );
        assert_eq!(vus("POMMES tarte"), ["https://a.fr/"]);

        // Par période : une page revient dans chacune, et « max » ne change pas le compte.
        let par = h.chercher("", &[100 * JOUR, 98 * JOUR], 1).unwrap();
        let resume: Vec<_> = par.iter().map(|p| (p.nombre, p.visites[0].quand)).collect();
        assert_eq!(resume, [(1, 100 * JOUR), (2, 99 * JOUR)]);

        // Une ligne coupée ne fait perdre qu'elle.
        let chemin = d.join(FICHIER);
        let mut texte = fs::read(&chemin).unwrap();
        texte.extend(b"{\"quand\":1,\n");
        fs::write(&chemin, texte).unwrap();
        Historique::ouvrir(d.clone(), 100 * JOUR).unwrap();
        assert_eq!(vus(""), ["https://a.fr/", "https://b.fr/"], "90 jours");

        h.retirer("https://a.fr/").unwrap();
        assert_eq!(vus(""), ["https://b.fr/"]);
        noter(100, "https://c.fr/", "C");
        // Le début compte, pas la fin.
        let periode = 99 * JOUR..100 * JOUR;
        assert_eq!(h.compter(&periode).unwrap(), 1);
        assert_eq!(h.effacer_entre(&periode).unwrap().len(), 1);
        assert_eq!(vus(""), ["https://c.fr/"]);
        let vide = 5..5;
        assert_eq!(h.compter(&vide).unwrap(), 0);
        h.effacer_entre(&vide).unwrap();
        assert_eq!(vus(""), ["https://c.fr/"]);
        h.effacer_entre(&(0..u64::MAX)).unwrap();
        h.effacer_entre(&(0..u64::MAX)).unwrap();
        assert!(!d.join(FICHIER).exists());
        assert!(vus("").is_empty());
        fs::remove_dir_all(d).unwrap();
    }
}
