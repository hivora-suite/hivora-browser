//! La liste des onglets, sans rien savoir des vues web.

use serde::Serialize;

pub type Id = u32;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Erreur {
    /// Clé du texte à montrer (`ui/textes.js`).
    pub code: &'static str,
    pub adresse: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Onglet {
    pub id: Id,
    pub titre: String,
    /// Vide : la page d'accueil.
    pub adresse: String,
    /// Icône du site (`data:`) ; l'interface la reçoit à part.
    #[serde(skip)]
    pub icone: String,
    /// Dernière adresse mise dans l'historique.
    #[serde(skip)]
    pub notee: String,
    /// Pubs et traqueurs bloqués sur la page.
    pub bloques: u32,
    /// Figé ou fermé pour rendre sa mémoire.
    pub veille: bool,
    pub charge: bool,
    pub retour: bool,
    pub avance: bool,
    pub erreur: Option<Erreur>,
}

impl Onglet {
    /// Sinon l'interface montre l'accueil ou l'erreur.
    /// Change d'adresse ; l'icône d'un autre site ne reste pas.
    pub fn situer(&mut self, adresse: String) {
        let hote = |a: &str| {
            url::Url::parse(a)
                .ok()
                .and_then(|u| u.host_str().map(String::from))
        };
        if hote(&self.adresse) != hote(&adresse) {
            self.icone.clear();
        }
        self.adresse = adresse;
    }

    pub fn montre_le_site(&self) -> bool {
        !self.adresse.is_empty() && self.erreur.is_none()
    }
}

#[derive(Debug, Default)]
pub struct Onglets {
    liste: Vec<Onglet>,
    actif: Id,
    dernier_id: Id,
}

impl Onglets {
    /// Ouvre un onglet juste après l'actif, ou au bout de la liste, et l'active.
    pub fn ouvrir(&mut self, au_bout: bool) -> Id {
        self.dernier_id += 1;
        let id = self.dernier_id;
        let place = match self.place(self.actif) {
            Some(i) if !au_bout => i + 1,
            _ => self.liste.len(),
        };
        self.liste.insert(
            place,
            Onglet {
                id,
                ..Onglet::default()
            },
        );
        self.actif = id;
        id
    }

    /// Si c'était l'actif, son voisin de droite le remplace, ou celui de gauche.
    pub fn fermer(&mut self, id: Id) {
        let Some(i) = self.place(id) else { return };
        self.liste.remove(i);
        if self.actif == id {
            self.actif = self.liste.get(i).or(self.liste.last()).map_or(0, |o| o.id);
        }
    }

    pub fn activer(&mut self, id: Id) {
        if self.place(id).is_some() {
            self.actif = id;
        }
    }

    /// Onglet suivant ou précédent, en boucle.
    pub fn tourner(&mut self, en_avant: bool) {
        let n = self.liste.len();
        if let Some(i) = self.place(self.actif) {
            self.actif = self.liste[(i + if en_avant { 1 } else { n - 1 }) % n].id;
        }
    }

    pub fn actif(&self) -> Option<&Onglet> {
        self.liste.iter().find(|o| o.id == self.actif)
    }

    pub fn trouver(&mut self, id: Id) -> Option<&mut Onglet> {
        self.liste.iter_mut().find(|o| o.id == id)
    }

    pub fn liste(&self) -> &[Onglet] {
        &self.liste
    }

    fn place(&self, id: Id) -> Option<usize> {
        self.liste.iter().position(|o| o.id == id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn trois() -> Onglets {
        let mut o = Onglets::default();
        (0..3).for_each(|_| _ = o.ouvrir(true));
        o
    }

    fn ids(o: &Onglets) -> Vec<Id> {
        o.liste().iter().map(|o| o.id).collect()
    }

    #[test]
    fn un_lien_s_ouvre_a_cote_de_sa_page() {
        let mut o = trois();
        o.activer(1);
        assert_eq!(o.ouvrir(false), 4);
        assert_eq!(ids(&o), [1, 4, 2, 3]);
        assert_eq!(o.ouvrir(true), 5);
        assert_eq!(ids(&o), [1, 4, 2, 3, 5]);
    }

    #[test]
    fn fermer_l_actif_passe_au_voisin() {
        let mut o = trois();
        o.activer(2);
        o.fermer(2);
        assert_eq!(o.actif().unwrap().id, 3);
        o.fermer(3);
        assert_eq!(o.actif().unwrap().id, 1);
        o.fermer(1);
        assert!(o.actif().is_none() && o.liste().is_empty());
        assert_eq!(o.ouvrir(false), 4, "un numéro ne sert qu'une fois");
    }

    #[test]
    fn fermer_un_autre_garde_l_actif() {
        let mut o = trois();
        o.fermer(1);
        o.fermer(99);
        assert_eq!((o.actif().unwrap().id, ids(&o)), (3, vec![2, 3]));
    }

    #[test]
    fn les_onglets_tournent_en_boucle() {
        let mut o = trois();
        o.tourner(true);
        assert_eq!(o.actif().unwrap().id, 1);
        o.tourner(false);
        assert_eq!(o.actif().unwrap().id, 3);
        o.activer(99);
        assert_eq!(o.actif().unwrap().id, 3);
        Onglets::default().tourner(true);
    }
}
