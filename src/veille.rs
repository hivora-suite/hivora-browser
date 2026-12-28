//! Les onglets oubliés rendent leur mémoire : allégés, puis figés, puis fermés et rouverts au retour.
//! Mesuré avec 6 vrais sites cachés : 873 Mo, 505 Mo allégés, 476 Mo figés, environ 200 Mo avec 5 fermés.

use std::time::{Duration, Instant};

pub struct Delais {
    /// Le moteur libère ce qu'il peut ; la page continue de vivre.
    pub alleger: Duration,
    /// Rien n'est perdu : la page reprend où elle en était.
    pub figer: Duration,
    /// La page sera rechargée au retour.
    pub fermer: Duration,
    /// L'onglet descend sur la ligne de repos.
    pub reposer: Duration,
    /// Entre deux contrôles.
    pub ronde: Duration,
}

impl Default for Delais {
    fn default() -> Self {
        Self {
            alleger: Duration::from_secs(30),
            figer: Duration::from_secs(3 * 60),
            fermer: Duration::from_secs(30 * 60),
            reposer: Duration::from_secs(60 * 60),
            ronde: Duration::from_secs(10),
        }
    }
}

/// Un onglet que la personne ne regarde pas.
pub struct Veille {
    depuis: Instant,
    pub allegee: bool,
    /// Demandée par la personne : sans attendre les délais.
    pub pressee: bool,
    figee: Option<Figee>,
}

/// La page au moment où elle a été figée.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Figee {
    /// Un texte commencé serait perdu : on ne la ferme pas.
    pub saisie: bool,
    pub defilement: f64,
}

#[derive(Debug, PartialEq)]
pub enum Geste {
    Rien,
    Alleger,
    Figer,
    Fermer { defilement: f64 },
}

impl Veille {
    pub fn depuis(depuis: Instant) -> Self {
        Self {
            depuis,
            allegee: false,
            pressee: false,
            figee: None,
        }
    }

    pub fn figer(&mut self, page: Figee) {
        self.figee = Some(page);
    }

    pub fn geste(&self, maintenant: Instant, delais: &Delais) -> Geste {
        let absence = if self.pressee {
            Duration::MAX
        } else {
            maintenant.saturating_duration_since(self.depuis)
        };
        match self.figee {
            None if absence >= delais.figer => Geste::Figer,
            None if absence >= delais.alleger && !self.allegee => Geste::Alleger,
            Some(f) if absence >= delais.fermer && !f.saisie => Geste::Fermer {
                defilement: f.defilement,
            },
            _ => Geste::Rien,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn figer_puis_fermer_sauf_texte_commence() {
        let (debut, delais) = (Instant::now(), Delais::default());
        let apres = |minutes: u64| debut + Duration::from_secs(minutes * 60);
        let mut v = Veille::depuis(debut);
        assert_eq!(v.geste(debut, &delais), Geste::Rien);
        assert_eq!(v.geste(apres(1), &delais), Geste::Alleger);
        v.allegee = true;
        assert_eq!(v.geste(apres(2), &delais), Geste::Rien);
        assert_eq!(v.geste(apres(3), &delais), Geste::Figer);
        assert_eq!(
            v.geste(apres(90), &delais),
            Geste::Figer,
            "jamais fermer sans figer"
        );
        let page = |saisie| Figee {
            saisie,
            defilement: 40.0,
        };
        v.figer(page(false));
        assert_eq!(v.geste(apres(29), &delais), Geste::Rien);
        assert_eq!(
            v.geste(apres(30), &delais),
            Geste::Fermer { defilement: 40.0 }
        );
        v.figer(page(true));
        assert_eq!(v.geste(apres(600), &delais), Geste::Rien);
    }
}
