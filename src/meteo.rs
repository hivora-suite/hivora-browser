//! La météo de l'accueil : les villes choisies et leurs dernières prévisions, dans `meteo.json`.
//! Rien n'est demandé tant qu'aucune ville n'est cherchée ou choisie. Le service (Open-Meteo)
//! reçoit le nom cherché ou la position des villes ; nos demandes n'ont ni compte ni cookie.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use url::Url;

use crate::fichiers;
use crate::listes::Reponse;
use crate::plateforme;

const FICHIER: &str = "meteo.json";
const VILLES_MAX: usize = 6;
const NOM_MAX: usize = 80;
/// En secondes.
const FRAICHE: u64 = 30 * 60;
const APRES_ECHEC: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Ville {
    /// Son numéro chez GeoNames.
    pub id: u64,
    pub nom: String,
    /// Sa région et son pays.
    pub region: String,
    pub latitude: f64,
    pub longitude: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Temps {
    Clair,
    Eclaircies,
    Nuages,
    Brouillard,
    Pluie,
    Neige,
    Orage,
}

impl Temps {
    /// Les codes de l'Organisation météorologique mondiale.
    fn du_code(code: u8) -> Self {
        match code {
            0 | 1 => Self::Clair,
            2 => Self::Eclaircies,
            45 | 48 => Self::Brouillard,
            51..=67 | 80..=82 => Self::Pluie,
            71..=77 | 85 | 86 => Self::Neige,
            95..=99 => Self::Orage,
            _ => Self::Nuages,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Heure {
    /// À l'heure de la ville, comme les jours.
    pub quand: String,
    pub temperature: f64,
    pub temps: Temps,
    pub jour: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Jour {
    pub quand: String,
    pub min: f64,
    pub max: f64,
    pub temps: Temps,
    /// Risque de pluie, sur cent.
    pub pluie: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Prevision {
    pub ville: u64,
    /// Reçue à cette heure, en secondes depuis 1970.
    pub recue: u64,
    /// Entre l'heure de la ville et l'heure universelle, en secondes.
    pub decalage: i64,
    pub temperature: f64,
    pub temps: Temps,
    pub jour: bool,
    pub heures: Vec<Heure>,
    pub jours: Vec<Jour>,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(default)]
struct Contenu {
    villes: Vec<Ville>,
    previsions: Vec<Prevision>,
}

#[derive(Debug, Default)]
pub struct Meteo {
    dossier: PathBuf,
    contenu: Contenu,
    en_cours: bool,
    /// Le dernier essai n'a rien donné.
    echec: Option<Instant>,
}

impl Meteo {
    /// Un fichier abîmé est mis de côté.
    pub fn lire(dossier: PathBuf) -> Self {
        let fichier = dossier.join(FICHIER);
        let contenu = fichiers::lire(&fichier).map_or_else(
            |_| Contenu::default(),
            |octets| {
                serde_json::from_slice(&octets).unwrap_or_else(|_| {
                    if let Err(e) = fs::rename(&fichier, dossier.join("meteo-abimee.json")) {
                        eprintln!("météo : {e}");
                    }
                    Contenu::default()
                })
            },
        );
        Self {
            dossier,
            contenu,
            ..Self::default()
        }
    }

    pub fn montrer(&self) -> serde_json::Value {
        serde_json::json!({
            "villes": self.contenu.villes,
            "previsions": self.contenu.previsions,
            "echec": self.echec.is_some(),
            "complet": self.contenu.villes.len() >= VILLES_MAX,
        })
    }

    pub fn ajouter(&mut self, mut ville: Ville) -> io::Result<()> {
        let villes = &mut self.contenu.villes;
        let connue = villes.iter().any(|v| v.id == ville.id);
        let possible = (-90.0..=90.0).contains(&ville.latitude)
            && (-180.0..=180.0).contains(&ville.longitude)
            && !ville.nom.trim().is_empty();
        if connue || !possible || villes.len() >= VILLES_MAX {
            return Ok(());
        }
        for texte in [&mut ville.nom, &mut ville.region] {
            *texte = texte.trim().chars().take(NOM_MAX).collect();
        }
        villes.push(ville);
        self.echec = None;
        self.garder()
    }

    pub fn retirer(&mut self, id: u64) -> io::Result<()> {
        self.contenu.villes.retain(|v| v.id != id);
        self.contenu.previsions.retain(|p| p.ville != id);
        self.garder()
    }

    /// Les villes à demander, s'il est temps. L'appelant doit alors le faire, puis `recevoir`.
    pub fn a_demander(&mut self, maintenant: u64) -> Option<Vec<Ville>> {
        let fraiche = |v: &Ville| {
            let p = self.contenu.previsions.iter().find(|p| p.ville == v.id);
            // Une horloge remise à l'heure peut mettre une prévision dans le futur.
            p.is_some_and(|p| maintenant.abs_diff(p.recue) < FRAICHE)
        };
        let patienter = self.echec.is_some_and(|e| e.elapsed() < APRES_ECHEC);
        if self.en_cours || patienter || self.contenu.villes.iter().all(fraiche) {
            return None;
        }
        self.en_cours = true;
        Some(self.contenu.villes.clone())
    }

    /// Sans réponse, les anciennes prévisions restent.
    pub fn recevoir(&mut self, previsions: Option<Vec<Prevision>>) -> io::Result<()> {
        self.en_cours = false;
        let Some(mut previsions) = previsions else {
            self.echec = Some(Instant::now());
            return Ok(());
        };
        self.echec = None;
        // Une ville a pu être retirée ou ajoutée entre-temps.
        let villes = &self.contenu.villes;
        previsions.retain(|p| villes.iter().any(|v| v.id == p.ville));
        self.contenu
            .previsions
            .retain(|p| !previsions.iter().any(|n| n.ville == p.ville));
        self.contenu.previsions.extend(previsions);
        self.garder()
    }

    fn garder(&self) -> io::Result<()> {
        fichiers::ecrire(&self.dossier, FICHIER, &self.contenu)
    }
}

/// Bloquant : à appeler hors du fil de la fenêtre, comme `prevoir`.
pub fn chercher(nom: &str, en_francais: bool) -> io::Result<Vec<Ville>> {
    let langue = if en_francais { "fr" } else { "en" };
    let url = Url::parse_with_params(
        "https://geocoding-api.open-meteo.com/v1/search?count=6&format=json",
        [("name", nom.trim()), ("language", langue)],
    );
    lire_villes(&demander("villes.json", url)?)
}

pub fn prevoir(villes: &[Ville], maintenant: u64) -> io::Result<Vec<Prevision>> {
    let liste = |valeur: fn(&Ville) -> f64| {
        let valeurs: Vec<_> = villes.iter().map(|v| format!("{:.2}", valeur(v))).collect();
        valeurs.join(",")
    };
    let url = Url::parse_with_params(
        "https://api.open-meteo.com/v1/forecast?timezone=auto&forecast_days=5&forecast_hours=24",
        [
            ("latitude", liste(|v| v.latitude).as_str()),
            ("longitude", liste(|v| v.longitude).as_str()),
            ("current", "temperature_2m,weather_code,is_day"),
            ("hourly", "temperature_2m,weather_code,is_day"),
            (
                "daily",
                "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
            ),
        ],
    );
    lire_previsions(&demander("previsions.json", url)?, villes, maintenant)
}

/// `essai` : le fichier lu à la place dans les essais, qui ne vont jamais sur Internet.
fn demander(essai: &str, url: Result<Url, url::ParseError>) -> io::Result<Vec<u8>> {
    if cfg!(debug_assertions)
        && let Some(dossier) = std::env::var_os("HIVORA_METEO")
    {
        return fs::read(Path::new(&dossier).join(essai));
    }
    match plateforme::telecharger(url.map_err(io::Error::other)?.as_str(), "")? {
        Reponse::Nouvelle { texte, .. } => Ok(texte),
        Reponse::Pareille => Err(io::Error::other("réponse vide")),
    }
}

fn lire_villes(octets: &[u8]) -> io::Result<Vec<Ville>> {
    #[derive(Deserialize)]
    struct Lue {
        id: u64,
        name: String,
        latitude: f64,
        longitude: f64,
        admin1: Option<String>,
        country: Option<String>,
    }
    #[derive(Deserialize)]
    struct Lues {
        #[serde(default)]
        results: Vec<Lue>,
    }
    let lues: Lues = serde_json::from_slice(octets)?;
    let villes = lues.results.into_iter().map(|l| {
        let region = [l.admin1, l.country].into_iter().flatten();
        Ville {
            region: region
                .filter(|r| *r != l.name)
                .collect::<Vec<_>>()
                .join(", "),
            id: l.id,
            nom: l.name,
            latitude: l.latitude,
            longitude: l.longitude,
        }
    });
    Ok(villes.collect())
}

fn lire_previsions(octets: &[u8], villes: &[Ville], maintenant: u64) -> io::Result<Vec<Prevision>> {
    #[derive(Deserialize)]
    struct Actuel {
        temperature_2m: f64,
        weather_code: u8,
        is_day: u8,
    }
    #[derive(Deserialize)]
    struct Heures {
        time: Vec<String>,
        temperature_2m: Vec<Option<f64>>,
        weather_code: Vec<Option<u8>>,
        is_day: Vec<Option<u8>>,
    }
    #[derive(Deserialize)]
    struct Jours {
        time: Vec<String>,
        weather_code: Vec<Option<u8>>,
        temperature_2m_max: Vec<Option<f64>>,
        temperature_2m_min: Vec<Option<f64>>,
        precipitation_probability_max: Vec<Option<f64>>,
    }
    #[derive(Deserialize)]
    struct Lue {
        utc_offset_seconds: i64,
        current: Actuel,
        hourly: Heures,
        daily: Jours,
    }
    /// Une seule ville n'est pas dans une liste.
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Lues {
        Une(Box<Lue>),
        Plusieurs(Vec<Lue>),
    }
    fn a<T: Copy>(liste: &[Option<T>], i: usize) -> Option<T> {
        liste.get(i).copied().flatten()
    }
    let lues = match serde_json::from_slice(octets)? {
        Lues::Une(l) => vec![*l],
        Lues::Plusieurs(l) => l,
    };
    if lues.len() != villes.len() {
        return Err(io::Error::other("météo : réponse incomplète"));
    }
    let previsions = lues.into_iter().zip(villes).map(|(l, ville)| {
        let (h, j) = (&l.hourly, &l.daily);
        // Ce que le service ne sait pas est laissé de côté.
        let heures = h.time.iter().enumerate().filter_map(|(i, quand)| {
            Some(Heure {
                quand: quand.clone(),
                temperature: a(&h.temperature_2m, i)?,
                temps: Temps::du_code(a(&h.weather_code, i)?),
                jour: a(&h.is_day, i)? == 1,
            })
        });
        let jours = j.time.iter().enumerate().filter_map(|(i, quand)| {
            Some(Jour {
                quand: quand.clone(),
                min: a(&j.temperature_2m_min, i)?,
                max: a(&j.temperature_2m_max, i)?,
                temps: Temps::du_code(a(&j.weather_code, i)?),
                pluie: a(&j.precipitation_probability_max, i),
            })
        });
        Prevision {
            ville: ville.id,
            recue: maintenant,
            decalage: l.utc_offset_seconds,
            temperature: l.current.temperature_2m,
            temps: Temps::du_code(l.current.weather_code),
            jour: l.current.is_day == 1,
            heures: heures.collect(),
            jours: jours.collect(),
        }
    });
    Ok(previsions.collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ville(id: u64) -> Ville {
        Ville {
            id,
            nom: format!("Ville {id}"),
            region: String::new(),
            latitude: 48.85,
            longitude: 2.35,
        }
    }

    const LUE: &str = r#"{"utc_offset_seconds":3600,"current":{"temperature_2m":10.7,"weather_code":61,"is_day":0},
        "hourly":{"time":["2026-12-27T17:00","2026-12-27T18:00"],"temperature_2m":[10.8,null],"weather_code":[2,3],"is_day":[1,0]},
        "daily":{"time":["2026-12-27"],"weather_code":[73],"temperature_2m_max":[11.3],"temperature_2m_min":[-2.0],"precipitation_probability_max":[null]}}"#;

    #[test]
    fn les_reponses_du_service_se_lisent() {
        let lues = lire_villes(r#"{"results":[{"id":1,"name":"Paris","latitude":48.8,"longitude":2.3,"admin1":"Paris","country":"France","population":2},
            {"id":2,"name":"Monaco","latitude":43.7,"longitude":7.4}]}"#.as_bytes()).unwrap();
        assert_eq!(
            (lues[0].region.as_str(), lues[1].region.as_str()),
            ("France", "")
        );
        assert!(
            lire_villes(br#"{"generationtime_ms":0.06}"#)
                .unwrap()
                .is_empty()
        );

        let une = lire_previsions(LUE.as_bytes(), &[ville(7)], 100).unwrap();
        let p = &une[0];
        assert_eq!((p.ville, p.temps, p.jour), (7, Temps::Pluie, false));
        assert_eq!(p.heures.len(), 1, "une heure inconnue est laissée");
        assert_eq!((p.jours[0].temps, p.jours[0].pluie), (Temps::Neige, None));
        let deux = format!("[{LUE},{LUE}]");
        let lire = |n: u64| {
            let villes: Vec<_> = (1..=n).map(ville).collect();
            lire_previsions(deux.as_bytes(), &villes, 100)
        };
        assert_eq!(lire(2).unwrap()[1].ville, 2);
        assert!(lire(3).is_err() && lire_previsions(b"<html>", &[], 0).is_err());
    }

    #[test]
    fn la_meteo_se_garde_et_ne_se_demande_pas_trop() {
        let d = std::env::temp_dir().join(format!("hivora-meteo-{}", std::process::id()));
        let mut m = Meteo::lire(d.clone());
        assert!(m.a_demander(0).is_none(), "sans ville, aucune demande");
        for id in [1, 1, 2, 3, 4, 5, 6, 7] {
            m.ajouter(ville(id)).unwrap();
        }
        let ailleurs = Ville {
            latitude: f64::NAN,
            ..ville(9)
        };
        m.retirer(6).unwrap();
        m.ajouter(ailleurs).unwrap();
        assert_eq!(m.contenu.villes.len(), 5);
        let villes = m.a_demander(1000).unwrap();
        assert!(m.a_demander(1000).is_none(), "une seule à la fois");
        m.retirer(5).unwrap();
        let textes = [LUE; 5].join(",");
        let recues = lire_previsions(format!("[{textes}]").as_bytes(), &villes, 1000).unwrap();
        m.recevoir(Some(recues)).unwrap();
        assert_eq!(m.contenu.previsions.len(), 4, "pas la ville retirée");
        assert!(m.a_demander(1000 + FRAICHE - 1).is_none());

        let mut m = Meteo::lire(d.clone());
        assert_eq!((m.contenu.villes.len(), m.contenu.previsions.len()), (4, 4));
        assert!(m.a_demander(1000 + FRAICHE).is_some());
        m.recevoir(None).unwrap();
        assert_eq!(m.contenu.previsions.len(), 4, "l'ancienne reste");
        assert!(m.a_demander(1000 + FRAICHE).is_none(), "pas tout de suite");
        m.ajouter(ville(8)).unwrap();
        assert!(m.a_demander(1000 + FRAICHE).is_some());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    #[ignore = "va sur Internet"]
    fn le_vrai_service_repond() {
        let villes = chercher("Paris", true).unwrap();
        assert_eq!((villes[0].nom.as_str(), villes.len()), ("Paris", 6));
        for n in [1, 3] {
            let recues = prevoir(&villes[..n], 0).unwrap();
            assert_eq!(recues.len(), n);
            assert_eq!((recues[0].jours.len(), recues[0].heures.len()), (5, 24));
        }
    }
}
