"use strict";
// ---- Les comptes de cet espace : une ligne par service ajouté, la même pour tous.
// Google seul dit quels comptes sont connectés (demandé à l'ouverture du menu) : une ligne pour chacun.
const SERVICES = [
  { id: "google", nom: "Google", entrer: "https://accounts.google.com/AddSession?continue=https%3A%2F%2Fmail.google.com%2Fmail%2F", mails: "https://mail.google.com/mail/", fichiers: ["Drive", "https://drive.google.com/"], gerer: "https://myaccount.google.com/" },
  { id: "microsoft", nom: "Outlook", entrer: "https://outlook.live.com/mail/?prompt=select_account", mails: "https://outlook.live.com/mail/", fichiers: ["OneDrive", "https://onedrive.live.com/login/"], gerer: "https://account.microsoft.com/" },
  { id: "infomaniak", nom: "Infomaniak", entrer: "https://mail.infomaniak.com/", mails: "https://mail.infomaniak.com/", fichiers: ["kDrive", "https://ksuite.infomaniak.com/kdrive"], gerer: "https://manager.infomaniak.com/" },
  { id: "proton", nom: "Proton", entrer: "https://mail.proton.me/", mails: "https://mail.proton.me/", fichiers: ["Proton Drive", "https://drive.proton.me/"], gerer: "https://account.proton.me/" },
];
let ajoutes = null; // les services ajoutés dans cet espace ; null : on attend
let comptes = null; // ceux de Google. null : on attend ; sinon { liste }, ou { mot } s'il ne répond pas
let motComptes = ""; // ce qui vient de se passer
const redessinerComptes = () => { if (ouvert?.bouton === $("comptes")) ouvert.redessiner(); };
function afficherServices(liste) {
  ajoutes = liste;
  redessinerComptes();
}
/** La réponse de Google, comme Chrome la lit : 2 le nom, 3 l'adresse, 9 session valable, 14 déconnecté. */
function lireComptes(texte) {
  try {
    const [genre, liste] = JSON.parse(texte);
    if (genre !== "gaia.l.a.r" || !Array.isArray(liste)) throw 0;
    return { liste: liste.map((c) => ({ nom: String(c[2] || c[3]), adresse: String(c[3]), ouvert: c[9] !== 0 && c[14] !== 1 })) };
  } catch { return { mot: true }; }
}
function afficherComptes(texte) {
  comptes = lireComptes(texte);
  if (motComptes === T.retraitEnCours) motComptes = T.retraitFait;
  redessinerComptes();
}
function serviceRetire() {
  motComptes = T.retraitFait;
  redessinerComptes();
}
$("comptes").onclick = () => panneau(sousLui($("comptes")), "comptes", T.comptes, (mettre) => {
  let choisi = null, ajout = false; // le service dont le retrait attend un second clic ; le choix d'un service à ajouter
  const aller = (adresse) => () => { fermerPanneau(); envoyer("ouvrirACote", { adresse }); };
  const rond = (nom) => element("i", "", nom[0]);
  const outil = (image, nom, de, agir) => {
    const b = element("button", "crayon");
    b.append(trace(image));
    b.title = nom;
    b.setAttribute("aria-label", `${nom} : ${de}`);
    b.onclick = agir;
    return b;
  };
  const ligne = (s, compte) => {
    const l = element("div", "un-compte"), noms = element("span", "", s.nom), qui = compte?.adresse ?? s.nom;
    const chez = (adresse) => aller(compte ? `${adresse}?authuser=${encodeURIComponent(compte.adresse)}` : adresse);
    noms.append(element("small", "", !compte ? `${T.mails}, ${s.fichiers[0]}` : compte.ouvert ? compte.adresse : `${compte.adresse} · ${T.aReconnecter}`));
    if (compte) noms.title = `${compte.nom}\n${compte.adresse}`;
    l.append(rond(s.nom), noms, ...(compte && !compte.ouvert ? [outil("retour", T.seConnecter, qui, aller(s.entrer))]
      : [outil("lettre", T.mails, qui, chez(s.mails)), outil("dossier", s.fichiers[0], qui, chez(s.fichiers[1])), outil("reglage", T.gerer, qui, chez(s.gerer))]),
    outil("corbeille", T.retirerDici, qui, () => { choisi = s; motComptes = ""; dessiner(); }));
    return l;
  };
  const lignes = () => {
    const google = comptes?.liste ?? [], ids = ajoutes ?? [];
    // Un compte Google connecté depuis un site est là aussi.
    return [...(google.length && !ids.includes("google") ? ["google"] : []), ...ids].flatMap((id) => {
      const s = SERVICES.find((s) => s.id === id);
      return id === "google" && google.length ? google.map((c) => ligne(s, c)) : [ligne(s)];
    });
  };
  const dessinerAjout = () => mettre(teteRetour(T.ajouterCompte, () => { ajout = false; dessiner(); }), SERVICES.filter((s) => s.id === "google" || !ajoutes?.includes(s.id)).map((s) => {
    const b = rang(null, s.nom, () => { envoyer("ajouterCompte", { service: s.id }); aller(s.entrer)(); });
    b.prepend(rond(s.nom));
    b.classList.add("un-service");
    b.append(element("small", "", `${T.mails}, ${s.fichiers[0]}`));
    return b;
  }));
  const dessiner = () => {
    if (ajout) return dessinerAjout();
    const liste = lignes(), avis = element("p", "vide-ici", motComptes);
    avis.setAttribute("role", "status");
    mettre(element("h3", "", T.comptes), liste, !liste.length && !motComptes && ajoutes && element("p", "vide-ici", T.aucunCompte), motComptes && avis, filet(),
      ...(choisi ? [rang("corbeille", T.confirmerRetrait(choisi.nom), () => {
        const service = choisi.id;
        choisi = null;
        motComptes = T.retraitEnCours;
        if (service === "google") comptes = null;
        dessiner();
        envoyer("retirerComptes", { service });
      }, { danger: true }), element("p", "vide-ici", T.retraitNote(choisi.nom))] : [rang("plus", T.ajouterCompte, () => { ajout = true; motComptes = ""; dessiner(); })]));
  };
  ajoutes = comptes = null;
  motComptes = "";
  dessiner();
  envoyer("chercherComptes");
  return dessiner;
});
