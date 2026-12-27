//! Les favoris des autres navigateurs du PC. Leurs fichiers sont seulement lus, et seulement sur demande.
//! ponytail: la famille de Chromium (JSON) ; Firefox garde les siens dans une base SQLite, à ajouter s'il est demandé.

use std::fs;
use std::path::Path;

use serde_json::Value;
use url::Url;

use crate::adresse::est_web;

#[derive(Debug, PartialEq)]
pub struct Importe {
    pub adresse: String,
    pub titre: String,
    /// Le chemin de son dossier : « Cuisine › Desserts ». Vide : aucun.
    pub dossier: String,
    /// Il était directement sur la barre de favoris.
    pub en_vue: bool,
}

pub struct Source {
    pub id: String,
    pub nom: String,
    pub favoris: Vec<Importe>,
}

/// Un par profil qui a des favoris. `navigateurs` : leur nom et leur dossier de données.
pub fn chercher(navigateurs: &[(&str, impl AsRef<Path>)]) -> Vec<Source> {
    let mut sources = Vec::new();
    for (nom, dossier) in navigateurs {
        let dossier = dossier.as_ref();
        let etat = json(&dossier.join("Local State"));
        let mut profils: Vec<_> = fs::read_dir(dossier)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| e.path().is_dir())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        profils.sort();
        let debut = sources.len();
        for profil in profils {
            let mut favoris = Vec::new();
            // Le second : ceux d'un compte connecté, dans les versions récentes.
            for fichier in ["Bookmarks", "AccountBookmarks"] {
                favoris.extend(lire(&json(&dossier.join(&profil).join(fichier))));
            }
            if !favoris.is_empty() {
                let surnom = etat["profile"]["info_cache"][&profil]["name"].as_str();
                sources.push(Source {
                    id: format!("{nom}/{profil}"),
                    nom: format!("{nom} ({})", surnom.unwrap_or(&profil)),
                    favoris,
                });
            }
        }
        // Un seul profil : son nom n'apprend rien.
        if let [seul] = &mut sources[debut..] {
            seul.nom = nom.to_string();
        }
    }
    sources
}

fn json(chemin: &Path) -> Value {
    let texte = fs::read(chemin).unwrap_or_default();
    serde_json::from_slice(&texte).unwrap_or_default()
}

fn lire(fichier: &Value) -> Vec<Importe> {
    let mut favoris = Vec::new();
    for racine in ["bookmark_bar", "other", "synced"] {
        let barre = racine == "bookmark_bar";
        parcourir(&fichier["roots"][racine], "", barre, &mut favoris);
    }
    favoris
}

fn parcourir(noeud: &Value, chemin: &str, en_vue: bool, favoris: &mut Vec<Importe>) {
    for enfant in noeud["children"].as_array().into_iter().flatten() {
        let nom = enfant["name"].as_str().unwrap_or_default().trim();
        if enfant["type"] == "folder" {
            let chemin = match (chemin, nom) {
                (c, "") => c.to_string(),
                ("", n) => n.to_string(),
                (c, n) => format!("{c} › {n}"),
            };
            parcourir(enfant, &chemin, en_vue, favoris);
        } else if let Some(adresse) = enfant["url"].as_str().filter(|a| est_web(a)) {
            // Écrite comme les nôtres, pour reconnaître les doublons.
            let adresse = Url::parse(adresse).map_or(adresse.into(), String::from);
            favoris.push(Importe {
                titre: if nom.is_empty() { &adresse } else { nom }.to_string(),
                adresse,
                dossier: chemin.into(),
                en_vue: en_vue && chemin.is_empty(),
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lit_les_dossiers_et_laisse_ce_qui_n_est_pas_du_web() {
        let d = std::env::temp_dir().join(format!("hivora-import-{}", std::process::id()));
        for p in ["Default", "Profile 1", "Vide"] {
            fs::create_dir_all(d.join(p)).unwrap();
        }
        let marques = r#"{"roots":{"bookmark_bar":{"children":[
            {"type":"url","name":"A","url":"https://a.fr"},
            {"type":"url","name":"x","url":"javascript:alert(1)"},
            {"type":"folder","name":"Cuisine","children":[{"type":"url","name":"","url":"https://b.fr/"},
              {"type":"folder","name":"Desserts","children":[{"type":"url","name":"C","url":"https://c.fr/"}]}]}]},
            "other":{"children":[{"type":"url","name":"D","url":"https://d.fr/"}]}}}"#;
        fs::write(d.join("Default/Bookmarks"), marques).unwrap();
        fs::write(d.join("Profile 1/Bookmarks"), "{coupé").unwrap();
        let sources = chercher(&[("Brave", &d), ("Absent", &d.join("rien"))]);
        assert_eq!(sources.len(), 1);
        assert_eq!(sources[0].nom, "Brave");
        let vus: Vec<_> = sources[0]
            .favoris
            .iter()
            .map(|f| (&*f.adresse, &*f.titre, &*f.dossier, f.en_vue))
            .collect();
        assert_eq!(
            vus,
            [
                ("https://a.fr/", "A", "", true),
                ("https://b.fr/", "https://b.fr/", "Cuisine", false),
                ("https://c.fr/", "C", "Cuisine › Desserts", false),
                ("https://d.fr/", "D", "", false),
            ]
        );
        fs::write(d.join("Profile 1/Bookmarks"), marques).unwrap();
        fs::write(
            d.join("Local State"),
            r#"{"profile":{"info_cache":{"Default":{"name":"Maison"}}}}"#,
        )
        .unwrap();
        let noms: Vec<_> = chercher(&[("Brave", &d)])
            .into_iter()
            .map(|s| s.nom)
            .collect();
        assert_eq!(noms, ["Brave (Maison)", "Brave (Profile 1)"]);
        fs::remove_dir_all(d).unwrap();
    }
}
