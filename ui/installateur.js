"use strict";
// ETAT vient de `src/installation.rs` : mode, version, et celle déjà installée.
const $ = (id) => document.getElementById(id), envoyer = (action, reste) => window.ipc.postMessage(JSON.stringify({ action, ...reste }));
const LANGUE = navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
const T = {
  fr: {
    installer: "Installer", phrase: "Le web sans pubs ni traqueurs, et vos données restent chez vous.", miseAJour: (de, a) => de === a ? `La version ${a} est déjà là. Vous pouvez la réinstaller, vos données restent.` : `Passer de la version ${de} à la ${a}. Vos données restent.`, mettreAJour: "Mettre à jour", reinstaller: "Réinstaller",
    bureau: "Raccourci sur le bureau", pdf: "Proposer Hivora pour les PDF", pdfNote: "Dans « Ouvrir avec », sans changer votre choix actuel",
    pied: (v) => `Version ${v} · Pour vous seulement, sans droits d'administrateur`, enCours: "Un instant…", pret: "C'est prêt", pretPhrase: "Hivora est dans votre menu Démarrer.", ouvrir: "Ouvrir Hivora",
    oter: "Désinstaller", oterPhrase: "Hivora et ses raccourcis seront retirés de ce PC.", donnees: "Effacer aussi mes données", donneesNote: "Favoris, historique, connexions, signatures : sans retour possible", oteTitre: "C'est retiré", otePhrase: "Merci d'avoir essayé Hivora.", oteGarde: "Vos données sont gardées, si vous revenez.", fermer: "Fermer",
    ouvert: "Hivora est encore ouvert. Fermez-le, puis réessayez.", rate: "Ça n'a pas marché : ",
  },
  en: {
    installer: "Install", phrase: "The web without ads or trackers, and your data stays with you.", miseAJour: (de, a) => de === a ? `Version ${a} is already here. You can reinstall it, your data stays.` : `Go from version ${de} to ${a}. Your data stays.`, mettreAJour: "Update", reinstaller: "Reinstall",
    bureau: "Desktop shortcut", pdf: "Offer Hivora for PDFs", pdfNote: "In “Open with”, without changing your current choice",
    pied: (v) => `Version ${v} · Just for you, no administrator rights`, enCours: "One moment…", pret: "All set", pretPhrase: "Hivora is in your Start menu.", ouvrir: "Open Hivora",
    oter: "Uninstall", oterPhrase: "Hivora and its shortcuts will be removed from this PC.", donnees: "Also delete my data", donneesNote: "Favorites, history, sign-ins, signatures: this cannot be undone", oteTitre: "Removed", otePhrase: "Thank you for trying Hivora.", oteGarde: "Your data is kept, in case you come back.", fermer: "Close",
    ouvert: "Hivora is still open. Close it, then try again.", rate: "That did not work: ",
  },
}[LANGUE];
document.documentElement.lang = LANGUE;
const oter = ETAT.mode === "desinstaller";
let etape = "choix", mot = oter ? T.oter : !ETAT.avant ? T.installer : ETAT.avant === ETAT.version ? T.reinstaller : T.mettreAJour;

function titre(texte, fort) { const b = document.createElement("b"); b.textContent = fort ?? ""; $("titre").replaceChildren(texte, b); }
function dire(texte, rate) { $("phrase").textContent = texte; $("phrase").classList.toggle("rate", !!rate); }
function caseA(nom, coche, texte, note) {
  const l = document.createElement("label"), c = document.createElement("input"), s = document.createElement("span");
  Object.assign(c, { type: "checkbox", name: nom, checked: coche });
  s.append(texte);
  if (note) { const p = document.createElement("small"); p.textContent = note; s.append(p); }
  l.append(c, s);
  $("choix").append(l);
}
document.body.classList.toggle("oter", oter);
titre("Hivora ", "Browser");
dire(oter ? T.oterPhrase : ETAT.avant ? T.miseAJour(ETAT.avant, ETAT.version) : T.phrase);
if (oter) caseA("donnees", false, T.donnees, T.donneesNote);
else { caseA("bureau", true, T.bureau); caseA("pdf", true, T.pdf, T.pdfNote); }
$("agir").textContent = mot;
$("pied").textContent = T.pied(ETAT.version);
$("fermer").setAttribute("aria-label", T.fermer);

const coche = (nom) => $("choix").elements[nom].checked;
$("agir").onclick = () => {
  if (etape === "fini") return envoyer(oter ? "fermer" : "ouvrir");
  $("agir").disabled = true;
  $("agir").textContent = T.enCours;
  // Le temps que le bouton change : la copie occupe la fenêtre.
  setTimeout(() => oter ? envoyer("desinstaller", { donnees: coche("donnees") }) : envoyer("installer", { bureau: coche("bureau"), pdf: coche("pdf") }), 60);
};
// Appelées par le navigateur.
function fini() {
  etape = "fini";
  $("choix").hidden = true;
  document.body.classList.remove("oter");
  titre("", oter ? T.oteTitre : T.pret);
  dire(oter ? (coche("donnees") ? T.otePhrase : T.oteGarde) : T.pretPhrase);
  $("agir").disabled = false;
  $("agir").textContent = oter ? T.fermer : T.ouvrir;
  $("agir").focus();
}
function rate(quoi, detail) {
  dire(quoi === "ouvert" ? T.ouvert : T.rate + detail, true);
  $("agir").disabled = false;
  $("agir").textContent = mot;
}
$("fermer").onclick = () => envoyer("fermer");
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("agir").disabled) envoyer("fermer"); });
addEventListener("mousedown", (e) => { if (!e.button && !e.target.closest("button, label, #phrase.rate")) envoyer("deplacer"); });
addEventListener("contextmenu", (e) => e.preventDefault());
const nuit = matchMedia("(prefers-color-scheme: dark)"), calme = matchMedia("(prefers-reduced-motion: reduce)");
const fond = () => Fond.regler({ scene: "aurore", sombre: nuit.matches, heure: 21, anime: !calme.matches });
nuit.onchange = calme.onchange = fond;
fond();
document.fonts.ready.then(() => envoyer("pret"));
