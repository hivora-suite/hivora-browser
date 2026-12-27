//! L'historique, dans `historique.jsonl` : une visite par ligne, ajoutée à la fin.

use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::adresse::est_web;
use crate::fichiers;

const FICHIER: &str = "historique.jsonl";
const JOURS_GARDES: u64 = 90;
const VISITES_GARDEES: usize = 20_000;
const MONTREES: usize = 300;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Visite {
    /// En secondes depuis 1970.
    pub quand: u64,
    pub adresse: String,
    pub titre: String,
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
        fs::create_dir_all(&self.dossier)?;
        let mut ligne = serde_json::to_vec(visite)?;
        ligne.push(b'\n');
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.dossier.join(FICHIER))?
            .write_all(&ligne)
    }

    /// Les pages qui contiennent tous les mots, la dernière vue d'abord, chacune une seule fois.
    pub fn chercher(&self, texte: &str) -> io::Result<Vec<Visite>> {
        let texte = texte.to_lowercase();
        let mots: Vec<&str> = texte.split_whitespace().collect();
        let mut vues = HashSet::new();
        Ok(self
            .lire()?
            .into_iter()
            .rev()
            .filter(|v| {
                let page = format!("{} {}", v.titre, v.adresse).to_lowercase();
                mots.iter().all(|m| page.contains(m)) && vues.insert(v.adresse.clone())
            })
            .take(MONTREES)
            .collect())
    }

    /// Toutes les visites de cette page.
    pub fn retirer(&self, adresse: &str) -> io::Result<()> {
        let toutes = self.lire()?;
        let gardees: Vec<_> = toutes.iter().filter(|v| v.adresse != adresse).collect();
        self.remplacer(&gardees)
    }

    pub fn effacer(&self) -> io::Result<()> {
        match fs::remove_file(self.dossier.join(FICHIER)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }

    /// Une ligne abîmée est ignorée, les autres restent.
    pub fn lire(&self) -> io::Result<Vec<Visite>> {
        let texte = match fs::read(self.dossier.join(FICHIER)) {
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
            let trouvees = h.chercher(t).unwrap();
            trouvees.into_iter().map(|v| v.adresse).collect()
        };
        assert_eq!(
            vus(""),
            ["https://a.fr/", "https://b.fr/", "https://vieux.fr/"]
        );
        assert_eq!(vus("POMMES tarte"), ["https://a.fr/"]);

        // Une ligne coupée ne fait perdre qu'elle.
        let chemin = d.join(FICHIER);
        let mut texte = fs::read(&chemin).unwrap();
        texte.extend(b"{\"quand\":1,\n");
        fs::write(&chemin, texte).unwrap();
        Historique::ouvrir(d.clone(), 100 * JOUR).unwrap();
        assert_eq!(vus(""), ["https://a.fr/", "https://b.fr/"], "90 jours");

        h.retirer("https://a.fr/").unwrap();
        assert_eq!(vus(""), ["https://b.fr/"]);
        h.effacer().unwrap();
        h.effacer().unwrap();
        assert!(vus("").is_empty());
        fs::remove_dir_all(d).unwrap();
    }
}
