//! Protection contre l'empreinte (`empreinte.js`), au choix dans les réglages.

use serde_json::json;

const SCRIPT: &str = include_str!("empreinte.js");

/// Tiré au hasard à chaque démarrage, jamais écrit.
pub struct Empreinte {
    secret: String,
}

/// Seize chiffres imprévisibles.
pub fn hasard() -> String {
    let mut octets = [0; 8];
    crate::plateforme::hasard(&mut octets);
    format!("{:016x}", u64::from_le_bytes(octets))
}

impl Empreinte {
    pub fn nouvelle() -> Self {
        Self {
            secret: format!("{}{}", hasard(), hasard()),
        }
    }

    /// Un site a une autre empreinte dans un autre espace. `libres` : les sites où le bouclier est coupé.
    pub fn script(&self, espace: &str, libres: &[String]) -> String {
        let libres = json!(libres).to_string();
        // Le nom de l'espace vient de nous (`espace-3`), les sites sont échappés par `json!`.
        SCRIPT
            .replacen("%SECRET%", &format!("{}{espace}/", self.secret), 1)
            .replacen("[/*LIBRES*/]", &libres, 1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn le_script_porte_son_secret_et_les_sites_libres() {
        let e = Empreinte::nouvelle();
        let s = e.script("travail", &["a.fr".into(), "\"];alert(1)//".into()]);
        assert!(s.contains(&format!(r#"SECRET = "{}travail/""#, e.secret)));
        assert!(s.contains(r#"LIBRES = ["a.fr","\"];alert(1)//"];"#));
        assert_ne!(e.secret, Empreinte::nouvelle().secret);
    }
}
