#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod adresse;
mod bilan;
mod blocage;
mod commandes;
mod droits;
mod empreinte;
mod espaces;
mod extensions;
mod favoris;
mod fenetre;
mod fichiers;
mod historique;
mod import;
mod listes;
mod meteo;
mod onglets;
mod plateforme;
mod profil;
mod reglages;
mod session;
mod suggestions;
mod telechargements;
mod veille;

use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};

use commandes::{Commande, Raccourci};
use fenetre::Navigateur;
use meteo::{Prevision, Ville};
use onglets::Id;
use plateforme::Signal;
use telechargements::Suivi;

#[derive(Debug)]
pub enum Evenement {
    Commande(Commande),
    Raccourci(Raccourci),
    Moteur(Id, Signal),
    Titre(Id, String),
    /// L'onglet, le numéro du téléchargement, où il en est.
    Telechargement(Id, u64, Suivi),
    /// Un lien de cet onglet en demande un nouveau.
    Lien(Id, String),
    /// L'écran vient d'être redessiné, pendant un glissement.
    Image,
    /// Les villes trouvées pour ce texte ; rien si le service n'a pas répondu.
    Villes(String, Option<Vec<Ville>>),
    Meteo(Option<Vec<Prevision>>),
    /// L'historique du moteur est effacé, ou (vrai) les cookies et données des sites de l'espace.
    Efface(bool),
    /// L'extension demandée est prête à être proposée, ou non. Vrai : personne ne l'a demandée.
    Extension(extensions::Suite, bool),
    /// Le moment de chercher une nouvelle version de Bitwarden, si la dernière fois date.
    VerifierExtensions,
    /// La fenêtre de l'extension veut se fermer, ou (vrai) a perdu le clavier.
    FermerExtension(bool),
    /// Les listes du bloqueur sont prêtes ou ont changé.
    Filtres(Vec<u8>),
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    if std::env::args().any(|a| a == "--prive") {
        fichiers::passer_en_prive();
    }
    let boucle = EventLoopBuilder::<Evenement>::with_user_event().build();
    let mut navigateur = Navigateur::nouveau(&boucle)?;

    boucle.run(move |evenement, _, suite| {
        match evenement {
            Event::UserEvent(e) => navigateur.traiter(e),
            Event::WindowEvent {
                window_id,
                event: WindowEvent::Focused(false),
                ..
            } if navigateur.est_l_extension(window_id) => {
                navigateur.traiter(Evenement::FermerExtension(true));
            }
            // Celle des panneaux n'a que son contenu ; l'interface la ferme.
            Event::WindowEvent { window_id, .. } if !navigateur.est_la_fenetre(window_id) => {}
            Event::WindowEvent { event, .. } => match event {
                WindowEvent::CloseRequested => navigateur.demander_a_quitter(),
                WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                    navigateur.actualiser()
                }
                WindowEvent::Moved(_) => navigateur.deplacee(),
                WindowEvent::Focused(true) => navigateur.reprendre_clavier(),
                _ => {}
            },
            Event::LoopDestroyed => navigateur.enregistrer(),
            _ => {}
        }
        *suite = if navigateur.est_fini() {
            ControlFlow::Exit
        } else {
            navigateur
                .ronde()
                .map_or(ControlFlow::Wait, ControlFlow::WaitUntil)
        };
    });
}
