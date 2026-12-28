//! L'éditeur de PDF : PDF.js, servi par nous dans l'onglet même, sous une adresse au hasard.
//! Les vues des sites ont aussi ce protocole : sans le jeton d'un PDF ouvert, elles n'y trouvent rien.

use std::borrow::Cow;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use wry::http::{Method, Request, Response};

use crate::empreinte::hasard;
use crate::fichiers;
use crate::onglets::Id;

include!(concat!(env!("OUT_DIR"), "/pdfjs.rs"));

pub const PROTOCOLE: &str = "hivora-pdf";
const RACINE: &str = "http://hivora-pdf.localhost/";
const SIGNATURES: &str = "signatures.json";
const SIGNATURES_MAX: usize = 5_000_000;
/// Au-delà, l'afficheur du moteur reste.
pub const TAILLE_MAX: usize = 100_000_000;

struct Ouvert {
    onglet: Id,
    /// Son adresse d'origine, celle que la barre montre.
    adresse: String,
    octets: Vec<u8>,
    modifie: bool,
    prevenu: bool,
}

#[derive(Clone)]
pub struct Pdfs {
    ouverts: Arc<Mutex<HashMap<String, Ouvert>>>,
    dossier: PathBuf,
}

impl Pdfs {
    pub fn nouveau(dossier: PathBuf) -> Self {
        Self {
            ouverts: Arc::default(),
            dossier,
        }
    }

    /// Rend l'adresse de l'éditeur.
    pub fn ouvrir(&self, onglet: Id, adresse: &str, octets: Vec<u8>) -> String {
        let jeton = format!("{}{}", hasard(), hasard());
        let nom = nom_de(adresse);
        let url = format!("{RACINE}{jeton}/web/viewer.html?file=../{nom}");
        let ouvert = Ouvert {
            onglet,
            adresse: adresse.into(),
            octets,
            modifie: false,
            prevenu: false,
        };
        self.verrou().insert(jeton, ouvert);
        url
    }

    /// L'adresse d'origine, si `url` est celle d'un éditeur ouvert.
    pub fn origine(&self, url: &str) -> Option<String> {
        let jeton = url.strip_prefix(RACINE)?.split('/').next()?;
        self.verrou().get(jeton).map(|p| p.adresse.clone())
    }

    /// Vrai une fois par modification pas enregistrée : la fermeture suivante passe.
    pub fn a_prevenir(&self, onglet: Id) -> bool {
        let mut ouverts = self.verrou();
        let mut les_siens = ouverts.values_mut().filter(|p| p.onglet == onglet);
        les_siens
            .find(|p| p.modifie && !p.prevenu)
            .is_some_and(|p| {
                p.prevenu = true;
                true
            })
    }

    /// Les onglets qui ont des modifications.
    pub fn modifies(&self) -> Vec<Id> {
        let ouverts = self.verrou();
        ouverts
            .values()
            .filter(|p| p.modifie)
            .map(|p| p.onglet)
            .collect()
    }

    pub fn oublier(&self, onglet: Id) {
        self.verrou().retain(|_, p| p.onglet != onglet);
    }

    fn verrou(&self) -> std::sync::MutexGuard<'_, HashMap<String, Ouvert>> {
        self.ouverts.lock().expect("aucune panique sous ce verrou")
    }

    pub fn servir(&self, demande: &Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
        let chemin = demande.uri().path().trim_start_matches('/');
        let (jeton, chemin) = chemin.split_once('/').unwrap_or_default();
        let mut ouverts = self.verrou();
        let Some(pdf) = ouverts.get_mut(jeton) else {
            return reponse(404, "text/plain", Cow::Borrowed(b""));
        };
        if demande.method() == Method::POST {
            match chemin {
                "modifie" => {
                    pdf.modifie = demande.body() == b"1";
                    pdf.prevenu = false;
                }
                "signatures" if demande.body().len() <= SIGNATURES_MAX => {
                    // Une carte de signatures, rien d'autre.
                    let lu = serde_json::from_slice::<serde_json::Map<_, _>>(demande.body());
                    let ecrit = lu.map(|carte| fichiers::ecrire(&self.dossier, SIGNATURES, &carte));
                    if !matches!(ecrit, Ok(Ok(()))) {
                        eprintln!("signatures : pas enregistrées");
                        return reponse(500, "text/plain", Cow::Borrowed(b""));
                    }
                }
                _ => return reponse(404, "text/plain", Cow::Borrowed(b"")),
            }
            return reponse(200, "text/plain", Cow::Borrowed(b""));
        }
        if chemin.starts_with("nom/") {
            return reponse(200, "application/pdf", Cow::Owned(pdf.octets.clone()));
        }
        match chemin {
            "web/viewer.html" => {
                // Nos deux fichiers passent avant ceux de PDF.js.
                let page = String::from_utf8_lossy(fichier(chemin).unwrap_or_default()).replacen(
                    "<link rel=\"stylesheet\" href=\"viewer.css\" />",
                    "<link rel=\"stylesheet\" href=\"viewer.css\" /><link rel=\"stylesheet\" href=\"hivora.css\" /><script src=\"hivora.js\"></script>",
                    1,
                );
                reponse(
                    200,
                    "text/html; charset=utf-8",
                    Cow::Owned(page.into_bytes()),
                )
            }
            "web/hivora.css" => reponse(
                200,
                "text/css; charset=utf-8",
                Cow::Borrowed(include_bytes!("pdf.css")),
            ),
            "web/hivora.js" => {
                let script = script(self.signatures());
                reponse(
                    200,
                    "text/javascript; charset=utf-8",
                    Cow::Owned(script.into_bytes()),
                )
            }
            _ => match fichier(chemin) {
                Some(octets) => reponse(200, genre(chemin), Cow::Borrowed(octets)),
                None => reponse(404, "text/plain", Cow::Borrowed(b"")),
            },
        }
    }

    /// Le texte que PDF.js attend, ou rien.
    fn signatures(&self) -> Option<String> {
        let octets = fichiers::lire(&self.dossier.join(SIGNATURES)).ok()?;
        let carte: serde_json::Map<String, serde_json::Value> =
            serde_json::from_slice(&octets).ok()?;
        serde_json::to_string(&carte).ok()
    }
}

fn script(signatures: Option<String>) -> String {
    let langue = if crate::plateforme::en_francais() {
        "fr"
    } else {
        "en"
    };
    include_str!("pdf.js")
        .replacen("%LANGUE%", langue, 1)
        .replacen(
            "/*SIGNATURES*/null",
            &serde_json::json!(signatures).to_string(),
            1,
        )
}

/// Le nom du fichier à enregistrer, pris dans l'adresse ; PDF.js le lit dans la sienne.
fn nom_de(adresse: &str) -> String {
    let url = url::Url::parse(adresse).ok();
    let nom = url
        .as_ref()
        .and_then(|u| u.path_segments()?.next_back().map(String::from))
        .unwrap_or_default();
    let nom = nom.trim_end_matches(".pdf").trim_end_matches(".PDF");
    let nom = if nom.is_empty() { "document" } else { nom };
    // Déjà encodé par `Url` ; `&` et `+` couperaient le paramètre.
    let nom = nom
        .replace('%', "%25")
        .replace('&', "%2526")
        .replace('+', "%252B");
    format!("nom/{nom}.pdf")
}

fn genre(chemin: &str) -> &'static str {
    match chemin.rsplit('.').next().unwrap_or_default() {
        "mjs" | "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "gif" => "image/gif",
        "json" => "application/json",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}

fn reponse(etat: u16, genre: &str, corps: Cow<'static, [u8]>) -> Response<Cow<'static, [u8]>> {
    Response::builder()
        .status(etat)
        .header("Content-Type", genre)
        .header("Cache-Control", "no-store")
        .header("X-Content-Type-Options", "nosniff")
        .header("Referrer-Policy", "no-referrer")
        .header(
            "Content-Security-Policy",
            "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        .body(corps)
        .expect("réponse valide")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_pdf_ne_se_lit_qu_avec_son_jeton() {
        let d = std::env::temp_dir().join(format!("hivora-pdf-{}", std::process::id()));
        let pdfs = Pdfs::nouveau(d.clone());
        let url = pdfs.ouvrir(7, "https://a.fr/mon%20bail.pdf?x=1", b"%PDF-1".to_vec());
        assert!(url.ends_with("?file=../nom/mon%2520bail.pdf"), "{url}");
        let base = url.split("/web/").next().unwrap();
        let demander = |methode: &str, url: &str, corps: &str| {
            let d = Request::builder().method(methode).uri(url);
            pdfs.servir(&d.body(corps.into()).unwrap())
        };
        assert_eq!(
            demander("GET", &format!("{base}/nom/x.pdf"), "")
                .body()
                .as_ref(),
            b"%PDF-1"
        );
        for faux in [
            "nom/x.pdf".to_string(),
            "0123/nom/x.pdf".into(),
            format!("{}/../secret", &base[RACINE.len()..]),
        ] {
            assert_eq!(
                demander("GET", &format!("{RACINE}{faux}"), "").status(),
                404
            );
        }
        assert_eq!(
            pdfs.origine(&url).unwrap(),
            "https://a.fr/mon%20bail.pdf?x=1"
        );
        assert!(
            pdfs.origine(&format!("{RACINE}0123/web/viewer.html"))
                .is_none()
        );

        // Une fermeture est retenue une fois par modification.
        assert!(!pdfs.a_prevenir(7));
        demander("POST", &format!("{base}/modifie"), "1");
        assert_eq!(pdfs.modifies(), [7]);
        assert_eq!([pdfs.a_prevenir(7), pdfs.a_prevenir(7)], [true, false]);

        // Une signature gardée revient dans le script, sans pouvoir en sortir.
        let signatures = format!("{base}/signatures");
        assert_eq!(demander("POST", &signatures, "[1]").status(), 500);
        assert_eq!(
            demander(
                "POST",
                &signatures,
                r#"{"a":{"description":"\"</script>"}}"#
            )
            .status(),
            200
        );
        assert!(script(pdfs.signatures()).contains(r#"let signatures = "{\"a\":"#));
        pdfs.oublier(7);
        assert_eq!(
            demander("GET", &format!("{base}/nom/x.pdf"), "").status(),
            404
        );
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn le_nom_vient_de_l_adresse() {
        for (adresse, nom) in [
            ("https://a.fr/bail.pdf#page=2", "nom/bail.pdf"),
            ("https://a.fr/", "nom/document.pdf"),
            ("https://a.fr/facture?id=3", "nom/facture.pdf"),
            ("https://a.fr/a&b+c.PDF", "nom/a%2526b%252Bc.pdf"),
            ("file:///C:/Mes%20papiers/l'acte.pdf", "nom/l'acte.pdf"),
        ] {
            assert_eq!(nom_de(adresse), nom, "{adresse}");
        }
    }
}
