//! Bloqueur de pubs et de traqueurs : décide pour chaque requête, et donne ce qu'il faut cacher.

use std::cell::{Cell, RefCell};

use adblock::Engine;
use adblock::request::Request;
use url::Url;

/// Commun à tous les onglets.
#[derive(Default)]
pub struct Bloqueur {
    /// Absent tant que les listes ne sont pas arrivées : rien n'est bloqué.
    moteur: RefCell<Option<Engine>>,
    /// Sites où la personne l'a désactivé.
    exclus: RefCell<Vec<String>>,
}

/// La page d'un onglet, vue par le bloqueur.
#[derive(Default)]
pub struct Page {
    pub adresse: RefCell<String>,
    /// Blocages de la page affichée.
    pub bloques: Cell<u32>,
    /// Blocages pas encore ajoutés au bilan du jour.
    pub a_compter: Cell<u32>,
    /// Un signal est déjà parti : une rafale de blocages n'en envoie qu'un.
    pub signale: Cell<bool>,
}

impl Bloqueur {
    /// `octets` : moteur préparé par `listes.rs`. Faux s'il est abîmé ou d'une autre version.
    pub fn charger(&self, octets: &[u8]) -> bool {
        let mut moteur = Engine::new_with_list_text("");
        let lu = moteur.deserialize(octets).is_ok();
        if lu {
            *self.moteur.borrow_mut() = Some(moteur);
        }
        lu
    }

    pub fn pret(&self) -> bool {
        self.moteur.borrow().is_some()
    }

    pub fn exclure(&self, sites: Vec<String>) {
        *self.exclus.borrow_mut() = sites;
    }

    pub fn actif_sur(&self, page: &str) -> bool {
        let Some(site) = site(page) else { return false };
        !self
            .exclus
            .borrow()
            .iter()
            .any(|e| site == *e || site.ends_with(&format!(".{e}")))
    }

    /// `source` : le document qui demande `url`, la page elle-même ou un cadre.
    pub fn bloque(&self, page: &str, source: &str, url: &str, genre: &str) -> bool {
        if pour_repondre(page, url) {
            return false;
        }
        let moteur = self.moteur.borrow();
        let Some(moteur) = moteur.as_ref().filter(|_| self.actif_sur(page)) else {
            return false;
        };
        Request::new(url, source, genre, "GET")
            .is_ok_and(|r| moteur.check_network_request(&r).should_block())
    }

    /// Règles CSS de la page, connues avant qu'elle s'affiche.
    pub fn a_cacher(&self, page: &str) -> String {
        let moteur = self.moteur.borrow();
        match moteur.as_ref().filter(|_| self.actif_sur(page)) {
            Some(m) => css(m.url_cosmetic_resources(page).hide_selectors),
            None => String::new(),
        }
    }

    /// Règles générales qui visent les classes et identifiants présents dans la page.
    pub fn a_cacher_parmi(&self, page: &str, classes: &[String], ids: &[String]) -> String {
        let moteur = self.moteur.borrow();
        let Some(moteur) = moteur.as_ref().filter(|_| self.actif_sur(page)) else {
            return String::new();
        };
        let regles = moteur.url_cosmetic_resources(page);
        if regles.generichide {
            return String::new();
        }
        css(moteur.hidden_class_id_selectors(classes, ids, &regles.exceptions))
    }
}

/// Lancé avant chaque page (`youtube.js`). `libres` : les sites où le bouclier est coupé.
pub fn script_youtube(libres: &[String]) -> String {
    let libres = serde_json::json!(libres).to_string();
    include_str!("youtube.js").replacen("[/*LIBRES*/]", &libres, 1)
}

/// La page des cookies de Google refuse toute réponse, même « Tout refuser », si son journal est bloqué.
fn pour_repondre(page: &str, url: &str) -> bool {
    url.starts_with("https://play.google.com/log?")
        && site(page)
            .is_some_and(|s| s.starts_with("consent.google.") || s.starts_with("consent.youtube."))
}

/// Une règle par sélecteur : un sélecteur refusé n'annule pas les autres.
fn css(selecteurs: impl IntoIterator<Item = String>) -> String {
    selecteurs
        .into_iter()
        .filter(|s| !s.contains(['{', '}']))
        .map(|s| format!("{s}{{display:none!important}}\n"))
        .collect()
}

/// Le nom du site, sans « www. ».
pub fn site(adresse: &str) -> Option<String> {
    let url = Url::parse(adresse).ok()?;
    let hote = url.host_str()?;
    Some(hote.strip_prefix("www.").unwrap_or(hote).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bloqueur() -> Bloqueur {
        let regles = "||regie.example^\n@@||regie.example/utile.js\n/pub.$third-party\njournal.fr##.une-pub\n##.pub-partout\n##.pub-gentille\nautre.fr#@#.pub-gentille\n";
        let b = Bloqueur::default();
        assert!(!b.pret());
        assert!(b.charger(&Engine::new_with_list_text(regles).serialize()));
        b
    }
    const PAGE: &str = "https://www.journal.fr/article";

    #[test]
    fn bloque_les_pubs_et_pas_le_reste() {
        let b = bloqueur();
        let non = |url| !b.bloque(PAGE, PAGE, url, "script");
        assert!(b.bloque(PAGE, PAGE, "https://cdn.regie.example/a.js", "script"));
        assert!(
            non("https://regie.example/utile.js"),
            "exception de la liste"
        );
        assert!(non("https://static.journal.fr/pub.js"), "même site");
        assert!(b.bloque(PAGE, PAGE, "https://ailleurs.example/pub.js", "script"));
        assert!(non("pas une adresse"));
    }

    #[test]
    fn la_page_des_cookies_de_google_accepte_une_reponse() {
        let b = Bloqueur::default();
        let regles = "||play.google.com/log\n||regie.example^\n";
        assert!(b.charger(&Engine::new_with_list_text(regles).serialize()));
        let journal = "https://play.google.com/log?format=json";
        let google = "https://consent.google.com/c/o?continue=x";
        assert!(!b.bloque(google, google, journal, "fetch"));
        assert!(b.bloque(google, google, "https://regie.example/a.js", "script"));
        assert!(b.bloque(PAGE, PAGE, journal, "fetch"));
    }

    #[test]
    fn un_site_exclu_garde_tout() {
        let b = bloqueur();
        b.exclure(vec![site(PAGE).unwrap()]);
        for page in [PAGE, "https://journal.fr/", "https://m.journal.fr/"] {
            assert!(!b.bloque(page, page, "https://regie.example/a.js", "script"));
            assert_eq!(b.a_cacher(page), "");
        }
        assert!(b.actif_sur("https://faux-journal.fr/"), "un autre site");
    }

    #[test]
    fn cache_les_emplacements() {
        let b = bloqueur();
        assert!(
            b.a_cacher(PAGE)
                .contains(".une-pub{display:none!important}")
        );
        assert!(!b.a_cacher("https://autre.fr/").contains(".une-pub"));
        let classes = [
            "pub-partout".to_string(),
            "pub-gentille".into(),
            "texte".into(),
        ];
        let css = b.a_cacher_parmi("https://autre.fr/", &classes, &[]);
        assert_eq!(css, ".pub-partout{display:none!important}\n");
    }

    #[test]
    fn un_moteur_abime_est_refuse() {
        let b = Bloqueur::default();
        assert!(!b.charger(b"abime"));
        assert!(!b.pret());
    }

    #[test]
    fn une_liste_ne_peut_ajouter_que_du_masquage() {
        assert_eq!(css(["a{}b".to_string()]), "");
    }
}
