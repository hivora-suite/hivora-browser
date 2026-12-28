//! Les services du menu des comptes : ceux ajoutés dans chaque espace, et ce qui est à eux pour les retirer.

use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::fichiers;

const FICHIER: &str = "comptes.json";

/// Ceux de l'espace, dans l'ordre où ils ont été ajoutés.
pub fn ajoutes(dossier: &Path) -> Vec<Service> {
    fichiers::lire(&dossier.join(FICHIER))
        .ok()
        .and_then(|o| serde_json::from_slice(&o).ok())
        .unwrap_or_default()
}

pub fn changer(dossier: &Path, service: Service, present: bool) -> io::Result<()> {
    let mut liste = ajoutes(dossier);
    if liste.contains(&service) == present {
        return Ok(());
    }
    liste.retain(|s| *s != service);
    if present {
        liste.push(service);
    }
    fichiers::ecrire(dossier, FICHIER, &liste)
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Service {
    Google,
    Microsoft,
    Infomaniak,
    Proton,
}

impl Service {
    /// Vrai pour ses domaines et tout ce qui est dessous.
    pub fn possede(self, hote: &str) -> bool {
        let hote = hote.trim_start_matches('.');
        let domaines: &[&str] = match self {
            Self::Google => return de_google(hote),
            Self::Microsoft => &[
                "live.com",
                "microsoft.com",
                "microsoftonline.com",
                "office.com",
                "office365.com",
                "outlook.com",
                "onedrive.com",
                "sharepoint.com",
                "microsoft365.com",
                "cloud.microsoft",
            ],
            Self::Infomaniak => &["infomaniak.com"],
            Self::Proton => &["proton.me", "protonmail.com", "protonvpn.com"],
        };
        domaines.iter().any(|d| {
            hote.strip_suffix(d)
                .is_some_and(|reste| reste.is_empty() || reste.ends_with('.'))
        })
    }

    // ponytail: les services connus pour garder des mails ou des fichiers ; en ajouter un s'il en manque.
    pub fn origines(self) -> &'static [&'static str] {
        match self {
            Self::Google => &[
                "https://accounts.google.com",
                "https://calendar.google.com",
                "https://chat.google.com",
                "https://contacts.google.com",
                "https://docs.google.com",
                "https://drive.google.com",
                "https://keep.google.com",
                "https://mail.google.com",
                "https://meet.google.com",
                "https://myaccount.google.com",
                "https://photos.google.com",
                "https://www.youtube.com",
            ],
            Self::Microsoft => &[
                "https://account.microsoft.com",
                "https://login.live.com",
                "https://login.microsoftonline.com",
                "https://m365.cloud.microsoft",
                "https://onedrive.live.com",
                "https://outlook.cloud.microsoft",
                "https://outlook.live.com",
                "https://outlook.office.com",
                "https://outlook.office365.com",
                "https://www.office.com",
            ],
            Self::Infomaniak => &[
                "https://calendar.infomaniak.com",
                "https://contacts.infomaniak.com",
                "https://kdrive.infomaniak.com",
                "https://ksuite.infomaniak.com",
                "https://login.infomaniak.com",
                "https://mail.infomaniak.com",
                "https://manager.infomaniak.com",
            ],
            Self::Proton => &[
                "https://account.proton.me",
                "https://calendar.proton.me",
                "https://docs.proton.me",
                "https://drive.proton.me",
                "https://mail.proton.me",
                "https://pass.proton.me",
                "https://account.protonvpn.com",
            ],
        }
    }
}

/// Google et YouTube, dans tous les pays.
fn de_google(hote: &str) -> bool {
    let morceaux: Vec<&str> = hote.split('.').collect();
    match morceaux[..] {
        [
            ..,
            "google" | "youtube" | "gmail" | "googleusercontent",
            "com",
        ] => true,
        [.., "google", "co" | "com", pays] | [.., "google", pays] => pays.len() == 2,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn les_services_ajoutes_se_gardent_une_seule_fois() {
        let d = std::env::temp_dir().join(format!("hivora-comptes-{}", std::process::id()));
        for (s, present) in [
            (Service::Proton, true),
            (Service::Google, true),
            (Service::Proton, true),
            (Service::Microsoft, true),
            (Service::Google, false),
        ] {
            changer(&d, s, present).unwrap();
        }
        assert_eq!(ajoutes(&d), [Service::Proton, Service::Microsoft]);
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn chaque_service_ne_reconnait_que_les_siens() {
        use Service::*;
        for (service, oui) in [
            (Google, ".google.com"),
            (Google, "www.google.fr"),
            (Google, "google.co.uk"),
            (Google, ".google.com.br"),
            (Google, "www.youtube.com"),
            (Microsoft, ".live.com"),
            (Microsoft, "outlook.cloud.microsoft"),
            (Infomaniak, "ksuite.infomaniak.com"),
            (Proton, "proton.me"),
        ] {
            for s in [Google, Microsoft, Infomaniak, Proton] {
                assert_eq!(s.possede(oui), s == service, "{oui}");
            }
        }
        for non in [
            "",
            "com",
            "faux-google.com",
            "google.com.mechant.fr",
            "google.mechant.fr",
            "google.dev",
            "olive.com",
            "monproton.me",
            "live.com.fr",
        ] {
            for s in [Google, Microsoft, Infomaniak, Proton] {
                assert!(!s.possede(non), "{non}");
            }
        }
        for s in [Google, Microsoft, Infomaniak, Proton] {
            for o in s.origines() {
                assert!(s.possede(o.strip_prefix("https://").unwrap()), "{o}");
            }
        }
    }
}
