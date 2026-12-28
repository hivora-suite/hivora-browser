//! Les onglets de tous les espaces, sans rien savoir des vues web.

use std::collections::HashMap;

use serde::Serialize;

use crate::adresse;
use crate::droits::{Droit, origine};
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
    /// L'onglet d'où il a été ouvert derrière.
    #[serde(skip)]
    pub venu_de: Option<Id>,
    /// Dernière adresse mise dans l'historique.
    #[serde(skip)]
    pub notee: String,
    /// Pubs et traqueurs bloqués sur la page.
    pub bloques: u32,
    /// Ce que le site a demandé et qui lui a été refusé.
    pub demandes: Vec<Droit>,
    /// Figé ou fermé pour rendre sa mémoire.
    pub veille: bool,
    /// Dernière fois qu'on l'a regardé, en secondes depuis 1970.
    pub vu: u64,
    /// Sur la ligne de repos. Il garde sa place dans la liste et dans son groupe.
    pub repos: bool,
    /// Joue du son, même coupé.
    pub son: bool,
    /// Son coupé par la personne. Reste d'une page à l'autre.
    pub muet: bool,
    /// Vidéos et sons arrêtés depuis l'onglet, prêts à reprendre.
    pub pause: bool,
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
        if origine(&self.adresse) != origine(&adresse) {
            self.demandes.clear();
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

/// Deux onglets montrés côte à côte. Ils se suivent toujours, dans le même groupe.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Paire {
    pub gauche: Id,
    pub droite: Id,
    /// La part de la largeur prise par celui de gauche.
    pub part: f64,
}

impl Paire {
    pub fn a(&self, id: Id) -> bool {
        self.gauche == id || self.droite == id
    }

    pub fn autre(&self, id: Id) -> Id {
        if self.gauche == id {
            self.droite
        } else {
            self.gauche
        }
    }
}

/// Un onglet qui garde son côté : celui qu'on regarde s'affiche de l'autre.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Fixe {
    pub id: Id,
    pub gauche: bool,
    #[serde(skip)]
    part: f64,
    /// Le dernier regardé de l'autre côté. Il a pu être fermé depuis.
    #[serde(skip)]
    autre: Option<Id>,
}

/// Aucun des deux côtés ne devient inutilisable.
const PART_MIN: f64 = 0.25;

const NOM_DE_GROUPE_MAX: usize = 40;

/// Un onglet fermé, de quoi le rouvrir à sa place. Jamais écrit sur le disque.
#[derive(Debug)]
struct Ferme {
    onglet: Onglet,
    groupe: Option<Groupe>,
    /// Son rang dans son espace.
    rang: usize,
}

const FERMES_MAX: usize = 50;

#[derive(Debug, Default)]
pub struct Onglets {
    liste: Vec<Onglet>,
    /// De tous les espaces ; un groupe sans onglet disparaît.
    groupes: Vec<Groupe>,
    /// De tous les espaces.
    paires: Vec<Paire>,
    /// Un par espace au plus.
    fixes: HashMap<String, Fixe>,
    dernier_groupe: u32,
    /// L'espace affiché. Sauf précision, tout ce qui suit ne concerne que lui.
    espace: String,
    actifs: HashMap<String, Id>,
    dernier_id: Id,
    /// Fermés ensemble, rouverts ensemble ; les derniers à la fin.
    fermes: Vec<Vec<Ferme>>,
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
            duo: self
                .paires
                .iter()
                .find(|p| p.gauche == o.id)
                .map(|p| p.part),
            fixe: self
                .fixes
                .get(&o.espace)
                .filter(|f| f.id == o.id)
                .map(|f| (f.gauche, f.part)),
            vu: o.vu,
            repos: o.repos,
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
        let mut a_cote: Option<(Id, String, f64)> = None;
        let mut groupe_de_gauche = None;
        for g in contenu.onglets {
            let gauche = a_cote.take();
            let accueil = g.adresse.is_empty();
            if !espace_existe(&g.espace) || !(accueil || adresse::est_web(&g.adresse)) {
                continue;
            }
            let du_meme_espace = |x: &&Groupe| Some(x.id) == g.groupe && x.espace == g.espace;
            let groupe = self.groupes.iter().find(du_meme_espace).map(|x| x.id);
            let id = self.inserer(self.liste.len(), g.espace.clone(), groupe);
            match (gauche, g.duo) {
                (Some((gauche, espace, part)), _) if espace == g.espace => {
                    if let Some(o) = self.trouver(id) {
                        o.groupe = groupe_de_gauche;
                    }
                    self.paires.push(Paire {
                        gauche,
                        droite: id,
                        part: part.clamp(PART_MIN, 1.0 - PART_MIN),
                    });
                }
                (_, Some(part)) => a_cote = Some((id, g.espace.clone(), part)),
                _ => {}
            }
            groupe_de_gauche = groupe;
            if let Some((gauche, part)) = g.fixe {
                let fixe = Fixe {
                    id,
                    gauche,
                    part: part.clamp(PART_MIN, 1.0 - PART_MIN),
                    autre: None,
                };
                self.fixes.insert(g.espace.clone(), fixe);
            }
            if g.actif {
                actifs.insert(g.espace, id);
            }
            if let Some(o) = self.trouver(id) {
                o.titre = g.titre;
                (o.vu, o.repos) = (g.vu, g.repos);
                // Déjà dans l'historique : la recharger n'est pas une visite.
                o.notee = g.adresse.split('#').next().unwrap_or_default().into();
                o.adresse = g.adresse;
                o.veille = !accueil;
                if g.icone.starts_with("data:image/") {
                    o.icone = g.icone;
                }
            }
        }
        for (espace, id) in actifs {
            self.montrer(espace, id);
        }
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

    /// Comme `ouvrir_depuis`, sans quitter l'onglet regardé, et après ceux déjà ouverts ainsi.
    pub fn ouvrir_derriere(&mut self, origine: Id, maintenant: u64) -> Id {
        let Some(i) = self.place(origine) else {
            return self.ouvrir(false);
        };
        let (espace, groupe) = (self.liste[i].espace.clone(), self.liste[i].groupe);
        let deja = self.liste[i + 1..]
            .iter()
            .take_while(|o| o.venu_de == Some(origine) && o.groupe == groupe)
            .count();
        let id = self.poser(i + 1 + deja, espace, groupe);
        if let Some(o) = self.trouver(id) {
            (o.venu_de, o.vu) = (Some(origine), maintenant); // pas au repos avant d'avoir été vu
        }
        id
    }

    fn inserer(&mut self, place: usize, espace: String, groupe: Option<u32>) -> Id {
        let id = self.poser(place, espace.clone(), groupe);
        self.montrer(espace, id);
        id
    }

    /// L'onglet actif de cet espace.
    fn montrer(&mut self, espace: String, id: Id) {
        if let Some(f) = self.fixes.get_mut(&espace).filter(|f| f.id != id) {
            f.autre = Some(id);
        }
        self.actifs.insert(espace, id);
    }

    fn poser(&mut self, place: usize, espace: String, groupe: Option<u32>) -> Id {
        // Jamais entre deux onglets côte à côte.
        let entre = |p: &Paire| {
            place > 0
                && self.liste[place - 1].id == p.gauche
                && self.liste.get(place).is_some_and(|o| o.id == p.droite)
        };
        let place = place + usize::from(self.paires.iter().any(entre));
        self.dernier_id += 1;
        let id = self.dernier_id;
        let onglet = Onglet {
            id,
            espace,
            groupe,
            ..Onglet::default()
        };
        self.liste.insert(place, onglet);
        id
    }

    /// Dans n'importe quel espace. Si c'était l'actif, celui d'à côté le remplace, sinon son voisin de droite, ou celui de gauche.
    pub fn fermer(&mut self, id: Id) {
        let Some(i) = self.place(id) else { return };
        let espace = self.liste[i].espace.clone();
        let autre = self.paire_de(id).map(|p| p.autre(id));
        // Celui qui était figé laisse la place à celui d'à côté.
        let autre = autre.or_else(|| self.a_cote_du_fixe(&espace).filter(|_| self.est_fixe(id)));
        self.separer(id);
        self.fixes.retain(|_, f| f.id != id);
        let fixe = self.fixes.get(&espace).map(|f| f.id);
        let onglet = self.liste.remove(i);
        if !onglet.adresse.is_empty() {
            let rang = self.liste[..i].iter().filter(|o| o.espace == espace);
            self.fermes.push(vec![Ferme {
                rang: rang.count(),
                groupe: self
                    .groupes
                    .iter()
                    .find(|g| Some(g.id) == onglet.groupe)
                    .cloned(),
                onglet,
            }]);
        }
        if self.actifs.get(&espace) == Some(&id) {
            let ici = |o: &&Onglet| o.espace == espace;
            // Un onglet au repos y reste, sauf s'il n'y a plus que lui.
            let leve = |o: &&Onglet| ici(o) && !o.repos && Some(o.id) != fixe;
            let (avant, apres) = self.liste.split_at(i);
            let voisin = apres.iter().find(leve);
            let voisin = voisin.or_else(|| avant.iter().rfind(leve));
            let voisin = voisin.or_else(|| self.liste.iter().find(|o| Some(o.id) == fixe));
            let voisin = voisin.or_else(|| apres.iter().find(ici));
            let voisin = voisin.or_else(|| avant.iter().rfind(ici));
            match autre.or(voisin.map(|o| o.id)) {
                Some(v) => self.montrer(espace, v),
                None => _ = self.actifs.remove(&espace),
            };
        }
        self.oublier_groupes_vides();
    }

    pub fn nombre_de_fermes(&self) -> usize {
        self.fermes.len()
    }

    /// Fermés d'un seul geste depuis ce nombre : ils se rouvriront ensemble.
    pub fn reunir_les_fermes(&mut self, depuis: usize) {
        let lot: Vec<_> = self.fermes.drain(depuis..).flatten().collect();
        if !lot.is_empty() {
            self.fermes.push(lot);
        }
        let trop = self.fermes.len().saturating_sub(FERMES_MAX);
        self.fermes.drain(..trop);
    }

    fn dernier_lot(&self) -> Option<usize> {
        let ici = |lot: &Vec<Ferme>| lot.iter().any(|f| f.onglet.espace == self.espace);
        self.fermes.iter().rposition(ici)
    }

    /// Combien reviendraient dans l'espace affiché.
    pub fn a_rouvrir(&self) -> usize {
        self.dernier_lot().map_or(0, |i| self.fermes[i].len())
    }

    /// Rouvre les derniers fermés de l'espace affiché, à leur place et dans leur groupe. Un seul est
    /// aussi activé ; plusieurs attendent qu'on y aille pour se charger.
    pub fn rouvrir(&mut self, maintenant: u64) {
        let Some(lot) = self.dernier_lot().map(|i| self.fermes.remove(i)) else {
            return;
        };
        let (actif, seul) = (self.id_actif(), lot.len() == 1);
        // À l'envers : chacun retrouve le rang qu'il avait en partant.
        for f in lot.into_iter().rev() {
            let espace = f.onglet.espace.clone();
            let ici = self.liste.iter().enumerate();
            let ici: Vec<_> = ici.filter(|(_, o)| o.espace == espace).collect();
            let groupe_de =
                |rang: Option<usize>| rang.and_then(|r| ici.get(r)).and_then(|(_, o)| o.groupe);
            let mut place = ici.get(f.rang).map_or(self.liste.len(), |(i, _)| *i);
            let (gauche, droite) = (groupe_de(f.rang.checked_sub(1)), groupe_de(Some(f.rang)));
            // Un groupe ne se coupe pas, et le sien a pu changer de place.
            let groupe = f.onglet.groupe;
            if groupe != gauche && groupe != droite {
                let suite = groupe.or(gauche.filter(|_| gauche == droite));
                place = self.apres_le_groupe(suite).unwrap_or(place);
            } else if groupe.is_none() && gauche == droite {
                place = self.apres_le_groupe(gauche).unwrap_or(place);
            }
            if let Some(g) = f.groupe
                && !self.groupes.iter().any(|x| x.id == g.id)
            {
                self.groupes.push(Groupe { plie: false, ..g });
            }
            let id = self.inserer(place, espace, groupe);
            if let Some(o) = self.trouver(id) {
                *o = Onglet {
                    id,
                    veille: true,
                    vu: maintenant,
                    repos: false,
                    charge: false,
                    retour: false,
                    avance: false,
                    erreur: None,
                    bloques: 0,
                    ..f.onglet
                };
            }
        }
        if !seul {
            self.activer(actif);
        }
    }

    /// Avec l'historique d'un espace, ou l'espace lui-même. `reste` : les adresses à garder.
    pub fn oublier_les_fermes(&mut self, espace: &str, reste: impl Fn(&str) -> bool) {
        for lot in &mut self.fermes {
            lot.retain(|f| f.onglet.espace != espace || reste(&f.onglet.adresse));
        }
        self.fermes.retain(|lot| !lot.is_empty());
    }

    /// Dans n'importe quel espace.
    pub fn paire_de(&self, id: Id) -> Option<Paire> {
        self.paires.iter().find(|p| p.a(id)).copied()
    }

    pub fn est_fixe(&self, id: Id) -> bool {
        self.fixes.values().any(|f| f.id == id)
    }

    /// Celui de l'espace affiché.
    pub fn fixe(&self) -> Option<Fixe> {
        self.fixes.get(&self.espace).copied()
    }

    /// De l'autre côté du figé : le dernier regardé, sinon un voisin levé.
    fn a_cote_du_fixe(&self, espace: &str) -> Option<Id> {
        let f = self.fixes.get(espace)?;
        let liste = self.de_l_espace(espace);
        let i = liste.iter().position(|o| o.id == f.id)?;
        let garde = f.autre.filter(|a| liste.iter().any(|o| o.id == *a));
        let leve = |o: &&&Onglet| !o.repos && o.id != f.id;
        let voisin = || liste[i..].iter().find(leve);
        let voisin = || voisin().or_else(|| liste[..i].iter().rfind(leve));
        garde.or_else(|| voisin().map(|o| o.id))
    }

    /// Les deux que cet espace montre ensemble : le figé et celui qu'on regarde, ou la paire de l'actif.
    fn ensemble(&self, espace: &str) -> Option<Paire> {
        let Some(f) = self.fixes.get(espace) else {
            return self.paire_de(*self.actifs.get(espace)?);
        };
        let autre = self.a_cote_du_fixe(espace)?;
        let (gauche, droite) = if f.gauche {
            (f.id, autre)
        } else {
            (autre, f.id)
        };
        Some(Paire {
            gauche,
            droite,
            part: f.part,
        })
    }

    pub fn affichee(&self) -> Option<Paire> {
        self.ensemble(&self.espace)
    }

    /// Garde cet onglet d'un côté. On continue de l'autre, avec un onglet neuf s'il n'y en a pas.
    pub fn figer(&mut self, id: Id, gauche: bool) {
        if !self.liste().iter().any(|o| o.id == id) {
            return;
        }
        let avant = self.affichee();
        let actif = self.id_actif();
        let autre = avant.filter(|p| p.a(id)).map(|p| p.autre(id));
        self.separer(id);
        let fixe = Fixe {
            id,
            gauche,
            part: avant.map_or(0.5, |p| p.part),
            autre: autre.or(Some(actif)).filter(|a| *a != id),
        };
        self.fixes.insert(self.espace.clone(), fixe);
        match self.a_cote_du_fixe(&self.espace) {
            Some(autre) => self.activer(autre),
            None => _ = self.ouvrir(false),
        }
    }

    /// Celui qu'on regardait reste seul à l'écran.
    pub fn liberer(&mut self) {
        self.fixes.remove(&self.espace);
    }

    /// Celles de l'espace affiché.
    pub fn paires(&self) -> Vec<Paire> {
        let liste = self.liste();
        let ici = |p: &&Paire| liste.iter().any(|o| o.id == p.gauche);
        self.paires.iter().filter(ici).copied().collect()
    }

    /// Met `avec`, ou un onglet neuf, à côté de `id` et l'active. Celui qui y était laisse sa place.
    pub fn accoler(&mut self, id: Id, avec: Option<Id>) {
        let ici = |x: Id| self.liste().iter().any(|o| o.id == x);
        if !ici(id) || avec.is_some_and(|a| a == id || !ici(a)) {
            return;
        }
        let avant = self.paire_de(id);
        self.separer(id);
        let autre = avec.unwrap_or_else(|| self.ouvrir_depuis(id));
        self.separer(autre);
        let Some(i) = self.place(autre) else { return };
        let mut onglet = self.liste.remove(i);
        let Some(i) = self.place(id) else { return };
        onglet.groupe = self.liste[i].groupe;
        let a_gauche = avant.is_some_and(|p| p.droite == id);
        self.liste.insert(i + usize::from(!a_gauche), onglet);
        let (gauche, droite) = if a_gauche { (autre, id) } else { (id, autre) };
        self.paires.push(Paire {
            gauche,
            droite,
            part: avant.map_or(0.5, |p| p.part),
        });
        self.oublier_groupes_vides();
        self.activer(autre);
    }

    pub fn separer(&mut self, id: Id) {
        self.paires.retain(|p| !p.a(id));
    }

    pub fn echanger(&mut self, id: Id) {
        if self.est_fixe(id) {
            for f in self.fixes.values_mut().filter(|f| f.id == id) {
                (f.gauche, f.part) = (!f.gauche, 1.0 - f.part);
            }
            return;
        }
        let Some(p) = self.paires.iter_mut().find(|p| p.a(id)) else {
            return;
        };
        let gauche = p.gauche;
        *p = Paire {
            gauche: p.droite,
            droite: gauche,
            part: 1.0 - p.part,
        };
        if let Some(i) = self.place(gauche) {
            self.liste.swap(i, i + 1);
        }
    }

    /// Deux onglets de l'espace affiché prennent la place l'un de l'autre : rang, groupe et côté de la vue scindée.
    /// Une paire affichée le reste.
    pub fn permuter(&mut self, a: Id, b: Id) {
        if self.paire_de(a).is_some_and(|p| p.a(b)) {
            return self.echanger(a);
        }
        let ici = |x: Id| self.liste().iter().any(|o| o.id == x);
        if a == b || !ici(a) || !ici(b) {
            return;
        }
        let (Some(i), Some(j)) = (self.place(a), self.place(b)) else {
            return;
        };
        let actif = self.id_actif();
        let entrant = [(a, b), (b, a)]
            .into_iter()
            .find(|(sort, _)| *sort == actif && self.paire_de(*sort).is_some())
            .map(|(_, entre)| entre);
        self.liste.swap(i, j);
        let (gi, gj) = (self.liste[i].groupe, self.liste[j].groupe);
        (self.liste[i].groupe, self.liste[j].groupe) = (gj, gi);
        let autre = |x: Id| match x {
            x if x == a => b,
            x if x == b => a,
            x => x,
        };
        for p in &mut self.paires {
            (p.gauche, p.droite) = (autre(p.gauche), autre(p.droite));
        }
        if let Some(id) = entrant {
            self.activer(id);
        }
    }

    /// La largeur de la vue scindée affichée.
    pub fn partager(&mut self, part: f64) {
        let id = self.id_actif();
        if let Some(f) = self.fixes.get_mut(&self.espace) {
            f.part = part.clamp(PART_MIN, 1.0 - PART_MIN);
            return;
        }
        if let Some(p) = self.paires.iter_mut().find(|p| p.a(id)) {
            p.part = part.clamp(PART_MIN, 1.0 - PART_MIN);
        }
    }

    /// Avec ceux d'à côté, dans l'ordre de la liste : une paire ne se coupe pas entre deux groupes.
    fn avec_leur_paire(&self, ids: &[Id]) -> Vec<Id> {
        let pris = |id: Id| {
            ids.contains(&id)
                || self
                    .paire_de(id)
                    .is_some_and(|p| ids.contains(&p.autre(id)))
        };
        self.liste
            .iter()
            .map(|o| o.id)
            .filter(|id| pris(*id))
            .collect()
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
        let ids = self.avec_leur_paire(ids);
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

    /// Déplace des onglets juste avant `avant`, ou au bout, et dans ce groupe si la place le permet :
    /// un groupe et une paire ne se coupent pas. Un groupe entier se déplace avec son propre numéro.
    pub fn deplacer(&mut self, ids: &[Id], avant: Option<Id>, groupe: Option<u32>) {
        let espace = self.espace.clone();
        let ids = self.avec_leur_paire(ids);
        let choisi = |o: &Onglet| o.espace == espace && ids.contains(&o.id);
        let entier = groupe.filter(|g| {
            let dedans = self.du_groupe(*g);
            !dedans.is_empty()
                && ids.iter().all(|id| dedans.contains(id))
                && ids.len() == dedans.len()
        });
        let depuis = avant
            .and_then(|a| self.place(a))
            .unwrap_or(self.liste.len());
        let suivant = self.liste[depuis..]
            .iter()
            .find(|o| o.espace == espace && !ids.contains(&o.id))
            .map(|o| o.id);
        let (mut choisis, reste): (Vec<_>, Vec<_>) = std::mem::take(&mut self.liste)
            .into_iter()
            .partition(choisi);
        self.liste = reste;
        let mut place = suivant
            .and_then(|s| self.place(s))
            .unwrap_or(self.liste.len());
        let voisins = |o: &Self, place: usize| {
            let (avant, apres) = o.liste.split_at(place);
            let ici = |o: &&Onglet| o.espace == espace;
            (
                avant.iter().rfind(ici).map(|o| (o.id, o.groupe)),
                apres.iter().find(ici).map(|o| (o.id, o.groupe)),
            )
        };
        if let (Some((g, _)), Some((d, _))) = voisins(self, place)
            && self.paires.iter().any(|p| p.gauche == g && p.droite == d)
        {
            place = self.place(d).map_or(place, |i| i + 1);
        }
        let (gauche, droite) = voisins(self, place);
        let (gauche, droite) = (gauche.and_then(|v| v.1), droite.and_then(|v| v.1));
        let au_milieu = gauche.filter(|_| gauche == droite);
        let groupe = if entier.is_some() {
            place = self.apres_le_groupe(au_milieu).unwrap_or(place);
            entier
        } else {
            au_milieu.or(groupe.filter(|_| groupe == gauche || groupe == droite))
        };
        choisis.iter_mut().for_each(|o| o.groupe = groupe);
        self.liste.splice(place..place, choisis);
        self.oublier_groupes_vides();
    }

    /// Au clavier : l'onglet actif avance d'un cran. Au bord d'un groupe, il y entre ou en sort d'abord.
    /// Ceux au repos ne se voient pas dans la rangée : ils ne comptent pas pour un cran.
    pub fn decaler(&mut self, en_avant: bool) {
        let ids = self.avec_leur_paire(&[self.id_actif()]);
        let Some(groupe) = self.actif().map(|o| o.groupe) else {
            return;
        };
        let tous: Vec<_> = self.liste().iter().map(|o| (o.id, o.groupe)).collect();
        let leves = self.liste().into_iter().filter(|o| !o.repos);
        let liste: Vec<_> = leves.map(|o| (o.id, o.groupe)).collect();
        let Some(debut) = liste.iter().position(|(id, _)| ids.contains(id)) else {
            return;
        };
        let fin = debut + ids.len();
        let voisin = if en_avant {
            liste.get(fin)
        } else {
            debut.checked_sub(1).and_then(|i| liste.get(i))
        };
        let premier_du = |g: u32| {
            let dedans = tous.iter().find(|v| v.1 == Some(g) && !ids.contains(&v.0));
            dedans.map(|v| v.0)
        };
        // Devant un autre groupe, c'est devant tout ce groupe, même ce qui en est au repos.
        let devant = |i: usize| {
            let (id, g) = *liste.get(i)?;
            g.filter(|_| g != groupe).and_then(premier_du).or(Some(id))
        };
        let derriere = |id: Id| {
            let suite = tous.iter().skip_while(|x| x.0 != id).skip(1);
            suite.map(|x| x.0).find(|x| !ids.contains(x))
        };
        let seul = groupe.is_some_and(|g| self.du_groupe(g).len() == ids.len());
        let (avant, vers) = match voisin {
            // Seul dans son groupe, il part avec lui.
            Some((v, g)) if *g == groupe || seul => {
                let saut = match g.filter(|_| *g != groupe) {
                    Some(_) => liste.iter().filter(|v| v.1 == *g).count(),
                    None => self.avec_leur_paire(&[*v]).len(),
                };
                let avant = if en_avant {
                    derriere(liste[fin + saut - 1].0)
                } else {
                    devant(debut - saut)
                };
                (avant, groupe)
            }
            None if groupe.is_none() || seul => return,
            Some((v, g)) if groupe.is_none() => {
                (if en_avant { Some(*v) } else { derriere(*v) }, *g)
            }
            _ if en_avant => (devant(fin), None),
            _ => (groupe.and_then(premier_du), None),
        };
        self.deplacer(&ids, avant, vers);
    }

    /// Ceux-ci sont à l'écran.
    pub fn regarder(&mut self, ids: &[Id], maintenant: u64) {
        for o in self.liste.iter_mut().filter(|o| ids.contains(&o.id)) {
            (o.vu, o.repos) = (maintenant, false);
        }
    }

    /// On vient de les quitter. Mis au repos à la main, ils y restent.
    pub fn quitter(&mut self, ids: &[Id], maintenant: u64) {
        for o in self.liste.iter_mut().filter(|o| ids.contains(&o.id)) {
            o.vu = maintenant;
        }
    }

    /// Si l'actif en fait partie, un voisin de la rangée le remplace. Faux s'il n'y en a pas.
    pub fn ceder_la_main(&mut self, ids: &[Id]) -> bool {
        if !ids.contains(&self.id_actif()) {
            return true;
        }
        let liste = self.liste();
        let i = liste
            .iter()
            .position(|o| o.id == self.id_actif())
            .unwrap_or(0);
        let reste = |o: &&&Onglet| !o.repos && !ids.contains(&o.id);
        let voisin = liste[i..].iter().find(reste);
        let voisin = voisin.or_else(|| liste[..i].iter().rfind(reste));
        let Some(id) = voisin.map(|o| o.id) else {
            return false;
        };
        self.activer(id);
        true
    }

    /// Met des onglets au repos. Il en reste toujours un dans la rangée, et l'actif cède la main.
    pub fn reposer(&mut self, ids: &[Id]) {
        let ids = self.avec_leur_paire(ids);
        if !self.ceder_la_main(&ids) {
            return;
        }
        self.fixes.retain(|_, f| !ids.contains(&f.id));
        for o in self.liste.iter_mut().filter(|o| ids.contains(&o.id)) {
            o.repos = true;
        }
    }

    /// Remet dans la rangée, sans ouvrir.
    pub fn lever(&mut self, ids: &[Id], maintenant: u64) {
        let ids = self.avec_leur_paire(ids);
        self.regarder(&ids, maintenant);
    }

    /// Ceux qu'on n'a pas regardés depuis ce délai descendent, dans tous les espaces.
    /// Jamais ce que chaque espace affiche, ni un groupe replié : il est déjà rangé.
    pub fn ranger(&mut self, maintenant: u64, delai: u64) {
        let affiches: Vec<Id> = self.actifs.values().copied().collect();
        let mut affiches = self.avec_leur_paire(&affiches);
        for espace in self.fixes.keys() {
            affiches.extend(
                self.ensemble(espace)
                    .iter()
                    .flat_map(|p| [p.gauche, p.droite]),
            );
        }
        let plies: Vec<_> = self
            .groupes
            .iter()
            .filter(|g| g.plie)
            .map(|g| g.id)
            .collect();
        let vieux = |o: &Onglet| maintenant.saturating_sub(o.vu) >= delai;
        let descend = |o: &&Onglet| {
            // Une paire a été vue ensemble : elle descend ensemble.
            let autre = self.paire_de(o.id).map(|p| p.autre(o.id));
            let autre = autre.and_then(|a| self.liste.iter().find(|o| o.id == a));
            vieux(o)
                && autre.is_none_or(vieux)
                && !affiches.contains(&o.id)
                && !o.groupe.is_some_and(|g| plies.contains(&g))
        };
        let ids: Vec<Id> = self.liste.iter().filter(descend).map(|o| o.id).collect();
        for o in self.liste.iter_mut().filter(|o| ids.contains(&o.id)) {
            o.repos = true;
        }
    }

    /// L'espace affiché a une ligne de repos.
    pub fn se_repose(&self) -> bool {
        self.liste().iter().any(|o| o.repos)
    }

    /// Une session gardée : le temps où Hivora était fermé ne compte pas, sauf pour ceux déjà au repos.
    pub fn reveiller(&mut self, maintenant: u64) {
        for o in self.liste.iter_mut().filter(|o| !o.repos) {
            o.vu = maintenant;
        }
    }

    /// Les onglets sortent de leur groupe et se rangent derrière lui.
    pub fn degrouper(&mut self, ids: &[Id]) {
        for id in self.avec_leur_paire(ids).iter().rev() {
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
            self.montrer(self.espace.clone(), id);
        }
    }

    /// Onglet suivant ou précédent, en boucle. Le figé reste à sa place : on tourne de l'autre côté.
    pub fn tourner(&mut self, en_avant: bool) {
        let fixe = self.fixe().map(|f| f.id);
        let ici = self.a_cote_du_fixe(&self.espace);
        let ici = ici.unwrap_or(self.id_actif());
        let leves = self.liste().into_iter();
        let leves = leves.filter(|o| !o.repos && (Some(o.id) != fixe || o.id == ici));
        let ids: Vec<Id> = leves.map(|o| o.id).collect();
        if let Some(i) = ids.iter().position(|id| *id == ici) {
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
    fn un_onglet_fige_garde_son_cote() {
        let cotes = |o: &Onglets| o.affichee().map(|p| (p.gauche, p.droite));
        let mut o = trois();
        o.activer(1);
        o.figer(1, true);
        assert_eq!((o.id_actif(), cotes(&o)), (2, Some((1, 2))));
        o.activer(3);
        assert_eq!(cotes(&o), Some((1, 3)));
        // Cliquer dans le figé ne change pas ce qu'il y a à côté.
        o.activer(1);
        assert_eq!(cotes(&o), Some((1, 3)));
        o.tourner(true);
        assert_eq!((o.id_actif(), cotes(&o)), (2, Some((1, 2))));
        o.partager(0.7);
        o.echanger(1);
        assert_eq!(cotes(&o), Some((2, 1)));
        assert!((o.affichee().unwrap().part - 0.3).abs() < 1e-9);
        // Il n'est jamais mis au repos tout seul, et survit au redémarrage.
        o.ranger(1_000_000, 1);
        let repos = |o: &Onglets| {
            o.liste()
                .iter()
                .filter(|x| x.repos)
                .map(|x| x.id)
                .collect::<Vec<_>>()
        };
        assert_eq!(repos(&o), [3]);
        let mut neuf = Onglets::default();
        neuf.reprendre(o.garder(), |_| true);
        assert_eq!(cotes(&neuf), Some((2, 1)));
        o.fermer(2);
        assert_eq!((o.id_actif(), cotes(&o)), (1, None), "pas celui au repos");
        let quatre = o.ouvrir(true);
        assert_eq!(cotes(&o), Some((quatre, 1)));
        o.activer(1);
        o.fermer(1);
        assert_eq!((o.id_actif(), o.fixe(), cotes(&o)), (quatre, None, None));
        // Seul, il demande quoi mettre à côté.
        let mut o = Onglets::default();
        o.ouvrir(true);
        o.figer(1, false);
        assert_eq!((o.id_actif(), cotes(&o)), (2, Some((2, 1))));
        o.liberer();
        assert_eq!((o.id_actif(), cotes(&o)), (2, None));
    }

    #[test]
    fn ouvrir_derriere_garde_l_onglet_et_l_ordre_des_clics() {
        let mut o = Onglets::default();
        let (a, b) = (o.ouvrir(true), o.ouvrir(true));
        o.activer(a);
        let (c, d) = (o.ouvrir_derriere(a, 0), o.ouvrir_derriere(a, 0));
        assert_eq!(o.id_actif(), a);
        let ordre: Vec<_> = o.liste().iter().map(|o| o.id).collect();
        assert_eq!(ordre, [a, c, d, b]);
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
    fn deux_onglets_cote_a_cote_ne_se_quittent_pas() {
        let paire = |gauche, droite, part| Paire {
            gauche,
            droite,
            part,
        };
        let mut o = trois();
        o.ouvrir(true);
        o.accoler(1, Some(3));
        assert_eq!((ids(&o), o.id_actif()), (vec![1, 3, 2, 4], 3));
        assert_eq!(o.paires(), [paire(1, 3, 0.5)]);
        // Rien ne se glisse entre eux.
        o.activer(1);
        assert_eq!((o.ouvrir(false), o.ouvrir_depuis(1)), (5, 6));
        assert_eq!(ids(&o), [1, 3, 6, 5, 2, 4]);
        o.activer(1);
        o.partager(0.01);
        o.activer(6);
        o.echanger(1);
        assert_eq!(ids(&o)[..2], [3, 1]);
        assert_eq!(o.paires(), [paire(3, 1, 0.75)]);
        // Un groupe prend les deux, et les rend dans l'ordre.
        o.grouper(&[1, 4], None);
        assert_eq!(o.du_groupe(1), [3, 1, 4]);
        o.degrouper(&[1]);
        assert_eq!(groupes(&o)[..3], [(4, 1), (3, 0), (1, 0)]);
        // Remplacer celui de gauche le garde à gauche, et prend le groupe de l'autre.
        o.accoler(1, Some(4));
        assert_eq!(
            (ids(&o)[..3].to_vec(), o.paires()),
            (vec![3, 4, 1], vec![paire(4, 1, 0.75)])
        );
        assert!(o.groupes().is_empty());
        for (id, avec) in [(1, 1), (1, 99), (99, 1)] {
            o.accoler(id, Some(avec));
        }
        assert_eq!(o.paires(), [paire(4, 1, 0.75)], "rien d'impossible");

        // Retrouvée au démarrage, sauf si l'un des deux n'est pas rouvert.
        for id in ids(&o) {
            o.trouver(id).unwrap().adresse = format!("https://a.fr/{id}");
        }
        let mut garde = o.garder();
        let mut neuf = Onglets::dans("");
        neuf.reprendre(garde.clone(), |_| true);
        assert_eq!(
            (neuf.garder(), neuf.paires()),
            (garde.clone(), vec![paire(2, 3, 0.75)])
        );
        garde.onglets[2].adresse = "file:///C:/secret.txt".into();
        let mut neuf = Onglets::dans("");
        neuf.reprendre(garde, |_| true);
        assert!(neuf.paires().is_empty());

        // Fermer l'un montre l'autre, seul.
        o.activer(1);
        o.fermer(1);
        assert_eq!((o.id_actif(), o.paires().len()), (4, 0));
        o.accoler(4, None);
        assert_eq!((o.id_actif(), o.paires()), (7, vec![paire(4, 7, 0.5)]));
        o.changer_d_espace("travail");
        assert!(o.paires().is_empty() && o.paire_de(7).is_some());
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

    #[test]
    fn deux_onglets_prennent_la_place_l_un_de_l_autre() {
        let mut o = trois();
        _ = o.ouvrir(true);
        o.accoler(1, Some(2));
        o.grouper(&[1], None);
        o.partager(0.7);
        // L'actif, à droite de la paire, cède sa place : la paire reste affichée.
        o.permuter(2, 4);
        assert_eq!(groupes(&o), [(1, 1), (4, 1), (3, 0), (2, 0)]);
        let p = o.paires()[0];
        assert_eq!((p.gauche, p.droite, p.part), (1, 4, 0.7));
        assert_eq!(o.id_actif(), 4);
        // De dehors vers dedans, l'actif garde la main.
        o.activer(3);
        o.permuter(3, 1);
        assert_eq!(ids(&o), [3, 4, 1, 2]);
        assert_eq!((o.id_actif(), o.paires()[0].gauche), (3, 3));
        // Les deux d'une même paire, puis un onglet inconnu.
        o.permuter(3, 4);
        assert_eq!((o.paires()[0].gauche, o.paires()[0].droite), (4, 3));
        o.permuter(3, 99);
        assert_eq!(ids(&o), [4, 3, 1, 2]);
        // Entre deux paires.
        o.accoler(1, Some(2));
        o.permuter(4, 2);
        assert_eq!(ids(&o), [2, 3, 1, 4]);
        assert_eq!(o.paires().len(), 2);
        assert!(o.paire_de(2).is_some_and(|p| p.a(3)));
    }

    #[test]
    fn les_onglets_se_deplacent_sans_couper_groupe_ni_paire() {
        let mut o = trois();
        (0..3).for_each(|_| _ = o.ouvrir(true));
        o.deplacer(&[5], Some(2), None);
        assert_eq!(ids(&o), [1, 5, 2, 3, 4, 6]);
        o.deplacer(&[1, 3], None, None);
        assert_eq!(ids(&o), [5, 2, 4, 6, 1, 3]);
        o.deplacer(&[5, 2], Some(5), None);
        assert_eq!(ids(&o), [5, 2, 4, 6, 1, 3], "sur place, rien ne bouge");

        // Un groupe : 2 et 4. Au milieu on y entre, au bord c'est au choix.
        o.grouper(&[2, 4], None);
        o.deplacer(&[3], Some(4), None);
        assert_eq!(groupes(&o)[..4], [(5, 0), (2, 1), (3, 1), (4, 1)]);
        o.deplacer(&[1], Some(6), Some(1));
        o.deplacer(&[5], Some(6), None);
        assert_eq!(
            groupes(&o),
            [(2, 1), (3, 1), (4, 1), (1, 1), (5, 0), (6, 0)]
        );
        o.deplacer(&[6], Some(2), Some(9));
        assert_eq!(groupes(&o)[0], (6, 0), "groupe inconnu");
        o.deplacer(&[4], None, Some(1));
        assert_eq!(groupes(&o)[5], (4, 0), "loin de son groupe, il en sort");

        // Un groupe entier passe devant l'autre, jamais dedans.
        o.grouper(&[5, 4], None);
        assert_eq!(
            groupes(&o),
            [(6, 0), (2, 1), (3, 1), (1, 1), (5, 2), (4, 2)]
        );
        o.deplacer(&[5, 4], Some(3), Some(2));
        assert_eq!(ids(&o), [6, 2, 3, 1, 5, 4]);
        o.deplacer(&[5, 4], Some(2), Some(2));
        assert_eq!(
            groupes(&o),
            [(6, 0), (5, 2), (4, 2), (2, 1), (3, 1), (1, 1)]
        );

        // Une paire suit et ne se laisse pas couper.
        o.accoler(2, Some(3));
        o.deplacer(&[6], Some(3), None);
        assert_eq!(ids(&o), [5, 4, 2, 3, 6, 1]);
        o.deplacer(&[3], Some(5), None);
        assert_eq!(groupes(&o)[..3], [(2, 0), (3, 0), (5, 2)]);
        assert_eq!(o.paires().len(), 1);

        // Au clavier, d'un bout à l'autre et retour : chaque cran change quelque chose.
        o.separer(2);
        o.activer(2);
        let avant = groupes(&o);
        let mut crans = 0;
        loop {
            let etat = groupes(&o);
            o.decaler(true);
            if groupes(&o) == etat {
                break;
            }
            crans += 1;
        }
        assert_eq!((ids(&o).last(), crans), (Some(&2), 9));
        (0..crans).for_each(|_| o.decaler(false));
        assert_eq!(groupes(&o), avant);

        // Ailleurs, rien ne bouge.
        o.changer_d_espace("travail");
        let la = o.ouvrir(true);
        o.deplacer(&[2, la], Some(5), Some(2));
        o.changer_d_espace("");
        assert_eq!(groupes(&o), avant);
    }

    #[test]
    fn les_onglets_oublies_descendent_et_gardent_leur_place() {
        let au_repos = |o: &Onglets| -> Vec<Id> {
            let liste = o.liste.iter().filter(|x| x.repos);
            liste.map(|x| x.id).collect()
        };
        let mut o = trois();
        (0..3).for_each(|_| _ = o.ouvrir(true));
        o.regarder(&[1, 2, 3, 4, 5, 6], 100);
        o.accoler(2, Some(3));
        o.grouper(&[4, 5], None);
        o.activer(1);
        o.regarder(&[1, 3], 150);
        o.ranger(160, 60);
        assert_eq!(au_repos(&o), [4, 5, 6], "2 attend celui d'à côté");
        assert_eq!(ids(&o), [1, 2, 3, 4, 5, 6]);
        o.ranger(1000, 60);
        assert_eq!(au_repos(&o), [2, 3, 4, 5, 6], "jamais l'affiché");
        // Le clavier et la fermeture n'y vont pas, sauf s'il n'y a plus rien d'autre.
        o.tourner(true);
        assert_eq!(o.id_actif(), 1);
        o.lever(&[2, 6], 1000);
        assert_eq!(au_repos(&o), [4, 5]);
        o.activer(3);
        o.fermer(3);
        o.fermer(2);
        assert_eq!(o.id_actif(), 6);

        // À la main : l'actif cède la main, mais pas le dernier de la rangée.
        o.reposer(&[6]);
        assert_eq!((o.id_actif(), au_repos(&o)), (1, vec![4, 5, 6]));
        o.reposer(&[1]);
        assert!(!au_repos(&o).contains(&1));
        assert_eq!(o.garder().onglets.iter().filter(|g| g.repos).count(), 3);

        // Un groupe replié est déjà rangé.
        o.lever(&[4, 5, 6], 1000);
        o.changer_groupe(1, |g| g.plie = true);
        o.ranger(9000, 60);
        assert_eq!(au_repos(&o), [6]);
    }

    #[test]
    fn au_clavier_ceux_au_repos_ne_comptent_pas() {
        // 2-3-4 forment un groupe ; 7 traverse toute la rangée, puis revient par les mêmes crans.
        for repos in [
            vec![2],
            vec![4],
            vec![3],
            vec![1, 5],
            vec![2, 4, 1],
            vec![5, 6],
        ] {
            let mut o = trois();
            (0..4).for_each(|_| _ = o.ouvrir(true));
            o.grouper(&[2, 3, 4], None);
            o.activer(7);
            o.reposer(&repos);
            let vus = |o: &Onglets| -> Vec<(Id, u32)> {
                let liste = o.liste.iter().filter(|x| !x.repos);
                liste.map(|x| (x.id, x.groupe.unwrap_or(0))).collect()
            };
            let mut etats = vec![vus(&o)];
            loop {
                o.decaler(false);
                let etat = vus(&o);
                if etats.last() == Some(&etat) {
                    break;
                }
                etats.push(etat);
                assert!(etats.len() < 20, "{repos:?} tourne en rond");
            }
            assert_eq!(vus(&o)[0], (7, 0), "{repos:?} arrive au début");
            for etat in etats.iter().rev().skip(1) {
                o.decaler(true);
                assert_eq!(&vus(&o), etat, "{repos:?}");
            }
        }
    }

    #[test]
    fn les_onglets_fermes_reviennent_a_leur_place() {
        let mut o = trois();
        (0..3).for_each(|_| _ = o.ouvrir(true));
        for id in 1..=6 {
            o.trouver(id).unwrap().adresse = format!("https://{id}.fr/");
        }
        let adresses = |o: &Onglets| -> Vec<(u32, u32)> {
            let numero = |a: &str| a[8..9].parse().unwrap();
            let liste = o.liste().into_iter();
            liste
                .map(|x| (numero(&x.adresse), x.groupe.unwrap_or(0)))
                .collect()
        };
        o.grouper(&[2, 3], None);
        o.changer_groupe(1, |g| g.nom = "Voyage".into());
        o.activer(6);
        let avant = adresses(&o);

        // Un seul : il s'affiche.
        o.fermer(3);
        assert_eq!(o.a_rouvrir(), 1);
        o.rouvrir(50);
        assert_eq!(adresses(&o), avant);
        assert_eq!(o.actif().unwrap().adresse, "https://3.fr/");
        assert_eq!((o.a_rouvrir(), o.actif().unwrap().vu), (0, 50));

        // Tous sauf un, avec le groupe : tout revient d'un coup, sans quitter la page.
        o.activer(6);
        let autres: Vec<Id> = ids(&o).into_iter().filter(|id| *id != 6).collect();
        let deja = o.nombre_de_fermes();
        autres.iter().for_each(|id| o.fermer(*id));
        o.reunir_les_fermes(deja);
        assert!(o.groupes().is_empty());
        assert_eq!(o.a_rouvrir(), 5);
        o.rouvrir(60);
        assert_eq!((adresses(&o), o.id_actif()), (avant, 6));
        assert_eq!(o.groupes()[0].nom, "Voyage");
        assert_eq!(o.a_rouvrir(), 0);

        // Un onglet hors groupe ne revient pas au milieu d'un groupe.
        let un = ids(&o)[0];
        let suivants = [ids(&o)[1], ids(&o)[2]];
        o.fermer(un);
        o.deplacer(&suivants[..1], None, None);
        o.grouper(&[suivants[1], ids(&o)[1]], None);
        o.rouvrir(70);
        let g: Vec<_> = groupes(&o).iter().map(|x| x.1).collect();
        let mut suites = g.clone();
        suites.dedup();
        suites.retain(|x| *x != 0);
        let mut uniques = suites.clone();
        uniques.dedup();
        assert_eq!(suites, uniques, "{g:?}");

        // L'accueil ne se rouvre pas ; chaque espace a les siens, et ils s'oublient.
        let vide = o.ouvrir(true);
        o.fermer(vide);
        assert_eq!(o.a_rouvrir(), 0);
        o.fermer(6);
        o.changer_d_espace("travail");
        assert_eq!(o.a_rouvrir(), 0);
        o.changer_d_espace("");
        assert_eq!(o.a_rouvrir(), 1);
        o.oublier_les_fermes("", |_| false);
        assert_eq!(o.a_rouvrir(), 0);
        o.rouvrir(80);
    }
}
