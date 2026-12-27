//! Ce que l'on tape dans la barre : une adresse ou une recherche.

use serde::{Deserialize, Serialize};
use url::{Host, Url};

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Moteur {
    Google,
    Bing,
    Qwant,
    Ecosia,
    Brave,
    #[default]
    #[serde(other)]
    DuckDuckGo,
}

impl Moteur {
    /// La page qui reçoit la recherche, dans `q`.
    fn page(self) -> &'static str {
        match self {
            Self::Brave => "https://search.brave.com/search",
            Self::DuckDuckGo => "https://duckduckgo.com/",
            Self::Google => "https://www.google.com/search",
            Self::Bing => "https://www.bing.com/search",
            Self::Qwant => "https://www.qwant.com/",
            Self::Ecosia => "https://www.ecosia.org/search",
        }
    }
}

/// L'adresse à ouvrir, toujours en `http` ou `https`. `None` si le texte est vide.
/// Un « ? » au début force la recherche.
pub fn resoudre(texte: &str, moteur: Moteur) -> Option<String> {
    let texte = texte.trim();
    if let Some(force) = texte.strip_prefix('?') {
        let force = force.trim();
        return (!force.is_empty()).then(|| recherche(force, moteur));
    }
    if texte.is_empty() {
        return None;
    }
    Some(comme_adresse(texte).unwrap_or_else(|| recherche(texte, moteur)))
}

/// Les seules adresses qu'un onglet peut ouvrir de lui-même.
pub fn est_web(adresse: &str) -> bool {
    Url::parse(adresse).is_ok_and(|u| matches!(u.scheme(), "http" | "https"))
}

fn recherche(texte: &str, moteur: Moteur) -> String {
    let mut url = Url::parse(moteur.page()).expect("adresse fixe valide");
    url.query_pairs_mut().append_pair("q", texte);
    url.into()
}

/// Une recherche sur DuckDuckGo demande toujours son résumé par IA (« Search Assist »), qu'elle parte
/// d'Hivora ou de la page. `None` si rien n'est à changer : autre site, images, ou déjà demandé.
pub fn avec_resume(adresse: &str) -> Option<String> {
    let mut url = Url::parse(adresse).ok()?;
    let valeur = |nom: &str| url.query_pairs().find(|(n, _)| n == nom).map(|(_, v)| v);
    let recherche = matches!(url.host_str()?, "duckduckgo.com" | "www.duckduckgo.com")
        && url.path() == "/"
        && valeur("q").is_some_and(|q| !q.is_empty())
        && valeur("ia").is_none_or(|ia| ia == "web")
        && valeur("iax").is_none()
        && valeur("assist").is_none();
    if !recherche {
        return None;
    }
    url.query_pairs_mut().append_pair("assist", "true");
    Some(url.into())
}

/// `None` si ce n'est pas l'adresse d'un site.
pub fn comme_adresse(texte: &str) -> Option<String> {
    if texte.contains(char::is_whitespace) {
        return None;
    }
    if est_web(texte) {
        return Url::parse(texte).ok().map(Into::into);
    }
    let url = Url::parse(&format!("https://{texte}")).ok()?;
    if !url.username().is_empty() || url.password().is_some() {
        return None; // une adresse mail
    }
    let local = match url.host()? {
        Host::Domain(nom) if nom == "localhost" || nom.ends_with(".localhost") => true,
        Host::Domain(nom) => {
            let (avant, fin) = nom.trim_end_matches('.').rsplit_once('.')?;
            let extension = fin.len() >= 2
                && (fin.starts_with("xn--") || fin.bytes().all(|b| b.is_ascii_alphabetic()));
            if avant.is_empty() || !extension {
                return None;
            }
            false
        }
        // « 3.14 » est aussi une adresse IP valide pour la norme : on veut les quatre nombres.
        Host::Ipv4(ip) if !texte.starts_with(&ip.to_string()) => return None,
        Host::Ipv4(_) | Host::Ipv6(_) => true,
    };
    // Les serveurs locaux ont rarement un certificat.
    if local {
        Url::parse(&format!("http://{texte}")).ok().map(Into::into)
    } else {
        Some(url.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chaque_moteur_recoit_la_recherche_et_jamais_une_adresse() {
        use Moteur::*;
        for m in [Brave, DuckDuckGo, Google, Bing, Qwant, Ecosia] {
            let url = resoudre("miel & abeilles", m).unwrap();
            assert_eq!(url, format!("{}?q=miel+%26+abeilles", m.page()));
            assert_eq!(resoudre("exemple.fr", m).unwrap(), "https://exemple.fr/");
        }
    }

    #[test]
    fn le_resume_est_demande_a_chaque_recherche() {
        assert_eq!(
            avec_resume("https://duckduckgo.com/?q=miel+%26+co&ia=web").unwrap(),
            "https://duckduckgo.com/?q=miel+%26+co&ia=web&assist=true"
        );
        for inchangee in [
            "https://duckduckgo.com/?q=miel&assist=true",
            "https://duckduckgo.com/?q=miel&iax=images&ia=images",
            "https://duckduckgo.com/",
            "https://duckduckgo.com/about?q=miel",
            "https://duckduckgo.com.exemple.fr/?q=miel",
            "https://www.google.com/search?q=miel",
            "about:blank",
        ] {
            assert_eq!(avec_resume(inchangee), None, "{inchangee}");
        }
    }

    fn r(texte: &str) -> String {
        resoudre(texte, Moteur::default()).unwrap()
    }

    #[test]
    fn les_adresses_s_ouvrent() {
        assert_eq!(r(" exemple.fr "), "https://exemple.fr/");
        assert_eq!(
            r("fr.wikipedia.org/wiki/Abeille?a=1#b"),
            "https://fr.wikipedia.org/wiki/Abeille?a=1#b"
        );
        assert_eq!(r("http://exemple.fr"), "http://exemple.fr/");
        assert_eq!(r("HTTPS://Exemple.fr"), "https://exemple.fr/");
        assert_eq!(r("exemple.fr:8443/a"), "https://exemple.fr:8443/a");
        assert_eq!(r("café.fr"), "https://xn--caf-dma.fr/");
    }

    #[test]
    fn les_serveurs_locaux_sont_en_http() {
        assert_eq!(r("localhost:3000"), "http://localhost:3000/");
        assert_eq!(r("192.168.1.1"), "http://192.168.1.1/");
        assert_eq!(r("[::1]:80/a"), "http://[::1]/a");
    }

    #[test]
    fn le_reste_est_une_recherche() {
        assert_eq!(
            r("miel & abeilles"),
            "https://duckduckgo.com/?q=miel+%26+abeilles"
        );
        assert_eq!(r("?exemple.fr"), "https://duckduckgo.com/?q=exemple.fr");
        for texte in [
            "miel",
            "3.14",
            "1.2.3",
            "moi@exemple.fr",
            "c++",
            "a.b",
            ".fr",
            "définition: miel",
        ] {
            assert!(
                r(texte).starts_with("https://duckduckgo.com/?q="),
                "{texte} -> {}",
                r(texte)
            );
        }
        assert_eq!(resoudre("  ", Moteur::Bing), None);
        assert_eq!(resoudre(" ? ", Moteur::Bing), None);
    }

    #[test]
    fn rien_d_autre_que_le_web_ne_s_ouvre() {
        for texte in [
            "javascript:alert(1)",
            "file:///C:/Windows",
            "data:text/html,a",
            "edge://settings",
            "hivora://localhost/",
            "about:blank",
        ] {
            assert!(!est_web(texte), "{texte}");
            assert!(
                r(texte).starts_with("https://duckduckgo.com/?q="),
                "{texte} -> {}",
                r(texte)
            );
        }
    }
}
