//! Ce que la barre d'adresse propose pendant la frappe : favoris, onglets ouverts et historique de l'espace.
//! Tout se passe ici ; rien de ce qui est tapé ne quitte l'ordinateur.

use std::collections::HashMap;

use serde::Serialize;

use crate::favoris::Favori;
use crate::historique::Visite;
use crate::onglets::Id;

const MONTREES: usize = 6;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Suggestion {
    pub titre: String,
    pub adresse: String,
    pub favori: bool,
    /// Déjà ouverte dans cet onglet : y aller plutôt que l'ouvrir encore.
    pub onglet: Option<Id>,
}

pub struct Ouvert<'a> {
    pub id: Id,
    pub titre: &'a str,
    pub adresse: &'a str,
}

/// Sans majuscules, accents, ni ce que personne ne tape au début d'une adresse.
fn simple(texte: &str) -> String {
    let sans_accent = |c: char| match c {
        'à' | 'â' | 'ä' | 'á' | 'ã' => 'a',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'î' | 'ï' | 'í' => 'i',
        'ô' | 'ö' | 'ó' | 'õ' => 'o',
        'ù' | 'û' | 'ü' | 'ú' => 'u',
        'ç' => 'c',
        'ñ' => 'n',
        c => c,
    };
    texte.to_lowercase().chars().map(sans_accent).collect()
}

fn sans_debut(adresse: &str) -> &str {
    let a = adresse
        .strip_prefix("https://")
        .or_else(|| adresse.strip_prefix("http://"))
        .unwrap_or(adresse);
    a.strip_prefix("www.").unwrap_or(a)
}

struct Page<'a> {
    titre: &'a str,
    adresse: &'a str,
    favori: bool,
    onglet: Option<Id>,
    /// Le poids des visites, plus fort pour les récentes.
    visites: f64,
}

/// Les pages qui contiennent tous les mots tapés, les plus probables d'abord.
pub fn proposer(
    tape: &str,
    visites: &[Visite],
    favoris: &[Favori],
    ouverts: &[Ouvert],
    maintenant: u64,
) -> Vec<Suggestion> {
    let tape = simple(tape.trim());
    let mots: Vec<&str> = tape.split_whitespace().map(sans_debut).collect();
    if mots.iter().all(|m| m.is_empty()) || tape.starts_with('?') {
        return Vec::new();
    }
    // La même page en http et en https, avec ou sans « / » final, ne compte qu'une fois.
    let cle = |adresse: &'_ str| sans_debut(adresse).trim_end_matches('/').to_string();
    let mut pages: HashMap<String, Page> = HashMap::new();
    for f in favoris {
        pages.entry(cle(&f.adresse)).or_insert(Page {
            titre: &f.titre,
            adresse: &f.adresse,
            favori: true,
            onglet: None,
            visites: 0.0,
        });
    }
    for o in ouverts {
        let page = pages.entry(cle(o.adresse)).or_insert(Page {
            titre: o.titre,
            adresse: o.adresse,
            favori: false,
            onglet: None,
            visites: 0.0,
        });
        page.onglet = Some(o.id);
    }
    // La plus récente d'abord : c'est son titre qui reste.
    for v in visites.iter().rev() {
        let page = pages.entry(cle(&v.adresse)).or_insert(Page {
            titre: &v.titre,
            adresse: &v.adresse,
            favori: false,
            onglet: None,
            visites: 0.0,
        });
        page.visites += match maintenant.saturating_sub(v.quand) / 86_400 {
            0 => 4.0,
            1..7 => 2.0,
            7..30 => 1.0,
            _ => 0.5,
        };
    }
    let mut trouvees: Vec<(f64, Page)> = pages
        .into_values()
        .filter_map(|p| {
            let (titre, adresse) = (simple(p.titre), simple(p.adresse));
            let adresse = sans_debut(&adresse);
            let hote = adresse.split('/').next().unwrap_or_default();
            let mut points = p.visites.ln_1p();
            for m in &mots {
                let debut_de_mot = |t: &str| {
                    let mut suite = t.split(|c: char| !c.is_alphanumeric());
                    suite.any(|x| x.starts_with(m))
                };
                points += if hote.starts_with(m) || adresse.starts_with(m) {
                    6.0
                } else if debut_de_mot(&titre) {
                    3.0
                } else if debut_de_mot(hote) {
                    2.0
                } else if titre.contains(m) || adresse.contains(m) {
                    0.0
                } else {
                    return None;
                };
            }
            points += if p.favori { 2.0 } else { 0.0 };
            points += if p.onglet.is_some() { 1.0 } else { 0.0 };
            // « wiki » mène d'abord au site, pas à l'une de ses pages.
            points += if adresse.trim_end_matches('/') == hote {
                1.0
            } else {
                0.0
            };
            Some((points, p))
        })
        .collect();
    trouvees.sort_by(|(a, p), (b, q)| b.total_cmp(a).then_with(|| p.adresse.cmp(q.adresse)));
    let liste = trouvees.into_iter().take(MONTREES);
    liste
        .map(|(_, p)| Suggestion {
            titre: p.titre.into(),
            adresse: p.adresse.into(),
            favori: p.favori,
            onglet: p.onglet,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const JOUR: u64 = 86_400;

    fn visite(jours: u64, adresse: &str, titre: &str) -> Visite {
        Visite {
            quand: 100 * JOUR - jours * JOUR,
            adresse: adresse.into(),
            titre: titre.into(),
        }
    }

    #[test]
    fn les_plus_probables_d_abord_et_chacune_une_fois() {
        let visites = [
            visite(40, "https://www.lemonde.fr/", "Le Monde"),
            visite(2, "https://meteo.fr/paris", "Météo à Paris"),
            visite(
                1,
                "https://fr.wikipedia.org/wiki/Monde",
                "Monde — Wikipédia",
            ),
            visite(0, "http://lemonde.fr", "Le Monde.fr"),
        ];
        let favori = Favori {
            adresse: "https://recettes.fr/gratin".into(),
            titre: "Gratin du monde entier".into(),
            icone: String::new(),
            montre: true,
            dossier: None,
        };
        let ouverts = [Ouvert {
            id: 7,
            titre: "Météo à Paris",
            adresse: "https://meteo.fr/paris",
        }];
        let chercher = |tape: &str| {
            let s = proposer(
                tape,
                &visites,
                std::slice::from_ref(&favori),
                &ouverts,
                100 * JOUR,
            );
            s.into_iter().map(|s| s.adresse).collect::<Vec<_>>()
        };
        assert_eq!(chercher("lem"), ["http://lemonde.fr"], "une seule fois");
        assert_eq!(chercher("https://www.lem"), ["http://lemonde.fr"]);
        assert_eq!(
            chercher("monde"),
            [
                "http://lemonde.fr",
                "https://recettes.fr/gratin",
                "https://fr.wikipedia.org/wiki/Monde"
            ]
        );
        // Tous les mots, sans accents ni majuscules, dans le titre ou l'adresse.
        assert_eq!(chercher("PARIS meteo"), ["https://meteo.fr/paris"]);
        assert!(chercher("paris lyon").is_empty());
        for rien in ["", "  ", "https://", "? monde"] {
            assert!(chercher(rien).is_empty(), "{rien:?}");
        }
        let s = proposer(
            "gratin",
            &visites,
            std::slice::from_ref(&favori),
            &ouverts,
            0,
        );
        assert!(s[0].favori && s[0].onglet.is_none());
        let s = proposer("mete", &visites, &[], &ouverts, 0);
        assert_eq!(s[0].onglet, Some(7));
    }

    /// `cargo test --release -- --ignored --nocapture vitesse`
    #[test]
    #[ignore = "mesure"]
    fn vitesse_avec_un_historique_plein() {
        let visites: Vec<_> = (0..20_000)
            .map(|i| {
                visite(
                    i % 90,
                    &format!("https://site{}.fr/page/{i}", i % 700),
                    "Une page",
                )
            })
            .collect();
        let debut = std::time::Instant::now();
        assert_eq!(proposer("site6 pa", &visites, &[], &[], 0).len(), MONTREES);
        eprintln!("{:?}", debut.elapsed());
    }
}
