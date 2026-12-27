//! Les onglets de tous les espaces, sans rien savoir des vues web.

use std::collections::HashMap;

use serde::Serialize;

use crate::adresse;
use crate::espaces::Couleur;
use crate::session::{Contenu, GroupeGarde, OngletGarde};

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
    #[serde(skip)]
    pub espace: String,
    /// Les onglets d'un groupe se suivent toujours.
    pub groupe: Option<u32>,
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

    /// Sinon l'interface montre l'accueil ou l'erreur.
    pub fn montre_le_site(&self) -> bool {
        !self.adresse.is_empty() && self.erreur.is_none()
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Groupe {
    pub id: u32,
    #[serde(skip)]
    espace: String,
    /// Vide : l'interface donne un nom, dans sa langue.
    pub nom: String,
    pub couleur: Couleur,
    pub plie: bool,
}

const NOM_DE_GROUPE_MAX: usize = 40;

#[derive(Debug, Default)]
pub struct Onglets {
    liste: Vec<Onglet>,
    /// De tous les espaces ; un groupe sans onglet disparaît.
    groupes: Vec<Groupe>,
    dernier_groupe: u32,
    /// L'espace affiché. Sauf précision, tout ce qui suit ne concerne que lui.
    espace: String,
    actifs: HashMap<String, Id>,
    dernier_id: Id,
}

impl Onglets {
    pub fn dans(espace: &str) -> Self {
        Self {
            espace: espace.into(),
            ..Self::default()
        }
    }

    pub fn changer_d_espace(&mut self, espace: &str) {
        self.espace = espace.into();
    }

    /// De quoi tout retrouver au prochain démarrage.
    pub fn garder(&self) -> Contenu {
        let onglets = self.liste.iter().map(|o| OngletGarde {
            espace: o.espace.clone(),
            actif: self.actifs.get(&o.espace) == Some(&o.id),
            groupe: o.groupe,
            titre: o.titre.clone(),
            adresse: o.adresse.clone(),
            icone: o.icone.clone(),
        });
        let groupes = self.groupes.iter().map(|g| GroupeGarde {
            id: g.id,
            espace: g.espace.clone(),
            nom: g.nom.clone(),
            couleur: g.couleur,
            plie: g.plie,
        });
        Contenu {
            onglets: onglets.collect(),
            groupes: groupes.collect(),
            ..Contenu::default()
        }
    }

    /// Rouvre les onglets gardés, endormis : chacun se charge quand on y va.
    /// Le fichier a pu être modifié : pas d'espace inconnu, et seulement des adresses web.
    pub fn reprendre(&mut self, contenu: Contenu, espace_existe: impl Fn(&str) -> bool) {
        for g in contenu.groupes {
            self.dernier_groupe = self.dernier_groupe.max(g.id);
            self.groupes.push(Groupe {
                id: g.id,
                espace: g.espace,
                nom: g.nom,
                couleur: g.couleur,
                plie: g.plie,
            });
        }
        let mut actifs = HashMap::new();
        for g in contenu.onglets {
            let accueil = g.adresse.is_empty();
            if !espace_existe(&g.espace) || !(accueil || adresse::est_web(&g.adresse)) {
                continue;
            }
            let du_meme_espace = |x: &&Groupe| Some(x.id) == g.groupe && x.espace == g.espace;
            let groupe = self.groupes.iter().find(du_meme_espace).map(|x| x.id);
            let id = self.inserer(self.liste.len(), g.espace.clone(), groupe);
            if g.actif {
                actifs.insert(g.espace, id);
            }
            if let Some(o) = self.trouver(id) {
                o.titre = g.titre;
                // Déjà dans l'historique : la recharger n'est pas une visite.
                o.notee = g.adresse.split('#').next().unwrap_or_default().into();
                o.adresse = g.adresse;
                o.veille = !accueil;
                if g.icone.starts_with("data:image/") {
                    o.icone = g.icone;
                }
            }
        }
        self.actifs.extend(actifs);
        self.oublier_groupes_vides();
    }

    /// Ouvre un onglet juste après l'actif, ou au bout de la liste, et l'active.
    pub fn ouvrir(&mut self, au_bout: bool) -> Id {
        let place = match self.place(self.id_actif()) {
            // Pas au milieu d'un groupe : il n'en fait pas partie.
            Some(i) if !au_bout => self.apres_le_groupe(self.liste[i].groupe).unwrap_or(i + 1),
            _ => self.liste.len(),
        };
        self.inserer(place, self.espace.clone(), None)
    }

    /// Ouvre un onglet après `origine`, dans son espace et son groupe, même s'il n'est pas affiché.
    pub fn ouvrir_depuis(&mut self, origine: Id) -> Id {
        match self.place(origine) {
            Some(i) => {
                let origine = &self.liste[i];
                self.inserer(i + 1, origine.espace.clone(), origine.groupe)
            }
            None => self.ouvrir(false),
        }
    }

    fn inserer(&mut self, place: usize, espace: String, groupe: Option<u32>) -> Id {
        self.dernier_id += 1;
        let id = self.dernier_id;
        self.actifs.insert(espace.clone(), id);
        let onglet = Onglet {
            id,
            espace,
            groupe,
            ..Onglet::default()
        };
        self.liste.insert(place, onglet);
        id
    }

    /// Dans n'importe quel espace. Si c'était l'actif, son voisin de droite le remplace, ou celui de gauche.
    pub fn fermer(&mut self, id: Id) {
        let Some(i) = self.place(id) else { return };
        let espace = self.liste.remove(i).espace;
        if self.actifs.get(&espace) == Some(&id) {
            let ici = |o: &&Onglet| o.espace == espace;
            let voisin = self.liste[i..].iter().find(ici);
            let voisin = voisin.or_else(|| self.liste[..i].iter().rfind(ici));
            match voisin.map(|o| o.id) {
                Some(v) => self.actifs.insert(espace, v),
                None => self.actifs.remove(&espace),
            };
        }
        self.oublier_groupes_vides();
    }

    /// Ceux de l'espace affiché.
    pub fn groupes(&self) -> Vec<&Groupe> {
        let ici = |g: &&Groupe| g.espace == self.espace;
        self.groupes.iter().filter(ici).collect()
    }

    pub fn du_groupe(&self, groupe: u32) -> Vec<Id> {
        let dedans = self.liste.iter().filter(|o| o.groupe == Some(groupe));
        dedans.map(|o| o.id).collect()
    }

    /// Met des onglets de l'espace affiché dans ce groupe, ou dans un nouveau. Rend le groupe.
    pub fn grouper(&mut self, ids: &[Id], groupe: Option<u32>) -> Option<u32> {
        let espace = self.espace.clone();
        if groupe.is_some_and(|g| !self.groupes().iter().any(|x| x.id == g)) {
            return None;
        }
        let choisi = |o: &Onglet| o.espace == espace && ids.contains(&o.id);
        let premier = self.liste.iter().position(choisi)?;
        let avant = self.liste[premier].groupe;
        let (mut choisis, reste): (Vec<_>, Vec<_>) = std::mem::take(&mut self.liste)
            .into_iter()
            .partition(choisi);
        self.liste = reste;
        let place = match groupe {
            Some(_) => self.apres_le_groupe(groupe),
            // Sorti d'un autre groupe : derrière lui, pas au milieu.
            None => self.apres_le_groupe(avant),
        };
        let place = place.unwrap_or(premier).min(self.liste.len());
        let id = groupe.unwrap_or_else(|| {
            use Couleur::*;
            let prises: Vec<_> = self.groupes().iter().map(|g| g.couleur).collect();
            self.dernier_groupe += 1;
            self.groupes.push(Groupe {
                id: self.dernier_groupe,
                espace,
                nom: String::new(),
                couleur: Couleur::libre([Vert, Violet, Rouge, Bleu, Miel], &prises),
                plie: false,
            });
            self.dernier_groupe
        });
        choisis.iter_mut().for_each(|o| o.groupe = Some(id));
        self.liste.splice(place..place, choisis);
        self.oublier_groupes_vides();
        Some(id)
    }

    /// Les onglets sortent de leur groupe et se rangent derrière lui.
    pub fn degrouper(&mut self, ids: &[Id]) {
        for id in ids.iter().rev() {
            let Some(i) = self.place(*id) else { continue };
            let Some(groupe) = self.liste[i].groupe.take() else {
                continue;
            };
            let onglet = self.liste.remove(i);
            let place = self.apres_le_groupe(Some(groupe)).unwrap_or(i);
            self.liste.insert(place, onglet);
        }
        self.oublier_groupes_vides();
    }

    pub fn changer_groupe(&mut self, id: u32, action: impl FnOnce(&mut Groupe)) {
        if let Some(g) = self.groupes.iter_mut().find(|g| g.id == id) {
            action(g);
            g.nom = g.nom.trim().chars().take(NOM_DE_GROUPE_MAX).collect();
        }
    }

    fn apres_le_groupe(&self, groupe: Option<u32>) -> Option<usize> {
        let dernier = self.liste.iter().rposition(|o| o.groupe == groupe);
        groupe.and(dernier).map(|i| i + 1)
    }

    fn oublier_groupes_vides(&mut self) {
        let liste = &self.liste;
        self.groupes
            .retain(|g| liste.iter().any(|o| o.groupe == Some(g.id)));
    }

    pub fn activer(&mut self, id: Id) {
        if self.liste().iter().any(|o| o.id == id) {
            self.actifs.insert(self.espace.clone(), id);
        }
    }

    /// Onglet suivant ou précédent, en boucle.
    pub fn tourner(&mut self, en_avant: bool) {
        let ids: Vec<Id> = self.liste().iter().map(|o| o.id).collect();
        if let Some(i) = ids.iter().position(|id| *id == self.id_actif()) {
            let n = ids.len();
            self.activer(ids[(i + if en_avant { 1 } else { n - 1 }) % n]);
        }
    }

    pub fn actif(&self) -> Option<&Onglet> {
        self.liste.iter().find(|o| o.id == self.id_actif())
    }

    /// Dans n'importe quel espace.
    pub fn trouver(&mut self, id: Id) -> Option<&mut Onglet> {
        self.liste.iter_mut().find(|o| o.id == id)
    }

    pub fn liste(&self) -> Vec<&Onglet> {
        self.de_l_espace(&self.espace)
    }

    pub fn de_l_espace(&self, espace: &str) -> Vec<&Onglet> {
        self.liste.iter().filter(|o| o.espace == espace).collect()
    }

    /// Plus aucun onglet, dans aucun espace.
    pub fn est_vide(&self) -> bool {
        self.liste.is_empty()
    }

    /// Zéro s'il n'y en a pas.
    pub fn id_actif(&self) -> Id {
        self.actifs.get(&self.espace).copied().unwrap_or(0)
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

    #[test]
    fn chaque_espace_a_ses_onglets() {
        let mut o = trois();
        o.changer_d_espace("travail");
        assert!(o.liste().is_empty() && o.actif().is_none() && !o.est_vide());
        assert_eq!((o.ouvrir(true), o.ouvrir(true)), (4, 5));
        o.activer(1);
        assert_eq!(o.id_actif(), 5, "pas un onglet d'ailleurs");
        // Un lien parti d'une page cachée reste dans son espace.
        assert_eq!(o.ouvrir_depuis(1), 6);
        assert_eq!((ids(&o), o.id_actif()), (vec![4, 5], 5));
        o.fermer(5);
        assert_eq!(o.id_actif(), 4);
        o.tourner(true);
        assert_eq!(o.id_actif(), 4);
        o.fermer(4);
        assert!(o.actif().is_none());
        o.changer_d_espace("");
        assert_eq!((ids(&o), o.id_actif()), (vec![1, 6, 2, 3], 6));
    }

    #[test]
    fn tout_se_retrouve_au_demarrage_suivant() {
        let mut o = trois();
        for id in 1..=3 {
            o.trouver(id).unwrap().adresse = format!("https://a.fr/{id}#ici");
        }
        o.grouper(&[2, 3], None);
        o.changer_groupe(1, |g| (g.nom, g.plie) = ("Vacances".into(), true));
        o.activer(2);
        o.changer_d_espace("travail");
        o.ouvrir(true); // un accueil
        let garde = o.garder();

        let mut o = Onglets::dans("");
        o.reprendre(garde.clone(), |_| true);
        assert_eq!(o.garder(), garde);
        assert_eq!((ids(&o), o.id_actif()), (vec![1, 2, 3], 2));
        assert!(o.actif().unwrap().veille);
        assert_eq!(o.actif().unwrap().notee, "https://a.fr/2");
        assert_eq!(o.grouper(&[1], None), Some(2), "un numéro neuf");

        // Un fichier modifié n'ouvre ni fichier du PC, ni espace inconnu.
        let mut piege = garde;
        piege.onglets[1].adresse = "file:///C:/secret.txt".into();
        piege.onglets[2].adresse = "javascript:alert(1)".into();
        let mut o = Onglets::dans("");
        o.reprendre(piege, |e| e.is_empty());
        assert_eq!((ids(&o), o.id_actif()), (vec![1], 1));
        assert!(o.groupes().is_empty() && o.de_l_espace("travail").is_empty());
    }

    fn groupes(o: &Onglets) -> Vec<(Id, u32)> {
        let liste = o.liste();
        liste
            .iter()
            .map(|o| (o.id, o.groupe.unwrap_or(0)))
            .collect()
    }

    #[test]
    fn les_onglets_d_un_groupe_se_suivent_toujours() {
        let mut o = trois();
        (0..3).for_each(|_| _ = o.ouvrir(true));
        assert_eq!(o.grouper(&[5, 2, 99], None), Some(1));
        assert_eq!(
            groupes(&o),
            [(1, 0), (2, 1), (5, 1), (3, 0), (4, 0), (6, 0)]
        );
        o.grouper(&[1], Some(1));
        assert_eq!(groupes(&o)[..3], [(2, 1), (5, 1), (1, 1)]);
        // Un groupe pris au milieu d'un autre se met derrière.
        assert_eq!(o.grouper(&[5, 4], None), Some(2));
        assert_eq!(
            groupes(&o),
            [(2, 1), (1, 1), (5, 2), (4, 2), (3, 0), (6, 0)]
        );
        assert_ne!(o.groupes()[0].couleur, o.groupes()[1].couleur);
        // Un lien reste dans le groupe de sa page ; un raccourci s'ouvre derrière.
        assert_eq!(o.ouvrir_depuis(2), 7);
        o.activer(2);
        assert_eq!(o.ouvrir(false), 8);
        assert_eq!(groupes(&o)[..4], [(2, 1), (7, 1), (1, 1), (8, 0)]);
        o.degrouper(&[2, 7]);
        assert_eq!(groupes(&o)[..4], [(1, 1), (2, 0), (7, 0), (8, 0)]);
        // Reprendre tout un groupe, puis le vider.
        o.grouper(&[5, 4], Some(2));
        assert_eq!(o.du_groupe(2), [5, 4]);
        o.fermer(1);
        assert_eq!(o.groupes().iter().map(|g| g.id).collect::<Vec<_>>(), [2]);
        o.changer_d_espace("travail");
        o.ouvrir(true);
        assert_eq!(
            o.grouper(&[9], Some(2)),
            None,
            "un groupe reste dans son espace"
        );
        assert!(o.groupes().is_empty());
    }
}
