"use strict";
// ---- Les extensions : leurs boutons dans la barre, et leur page dans le volet.
let extensions = { liste: [], proposee: null, mot: null, enAttente: [] }, extensionAttend = null, extensionASupprimer = null;
const STORE = "https://chromewebstore.google.com/";
function afficherExtensions(e) {
  extensions = e;
  extensionAttend = null;
  dessinerExtensions();
}
function imageExtension(e) {
  const i = document.createElement("img");
  i.src = e.icone || "logo.svg";
  i.alt = "";
  return i;
}
function demanderExtension(source) {
  extensionAttend = source;
  extensions.mot = null;
  envoyer("proposerExtension", { source });
  dessinerExtensions();
  $("mot-extension").scrollIntoView({ block: "nearest" });
}
// Ce qu'elle pourra faire, en mots simples. Le reste est technique : ses noms suffisent.
function pouvoirs({ sites, droits }) {
  const partout = sites.some((s) => /^(<all_urls>|\*:\/\/\*\/|https?:\/\/\*\/)/.test(s));
  const connus = droits.filter((d) => T.pouvoirs[d]), autres = droits.filter((d) => !T.pouvoirs[d]);
  return { graves: partout ? [T.toutesPages] : sites.length ? [T.cesPages(sites.map((s) => s.replace(/^[^/]*:\/\//, "").replace(/\/\*?$/, "")).join(", "))] : [], connus: connus.map((d) => T.pouvoirs[d]), autres };
}
// Sur la page d'une extension du store, qui ne sait pas installer ici : notre bouton, dans la barre d'adresse.
const idDuStore = (adresse) => adresse.startsWith(`${STORE}detail/`) ? /^[^?#]*\/([a-p]{32})(?:[/?#]|$)/.exec(adresse)?.[1] : null;
function afficherStore(adresse) {
  const id = prive ? null : idDuStore(adresse);
  $("ajouter-store").hidden = !id || extensions.liste.some((e) => e.source === id);
}
function ouvrirExtension(e, bouton) {
  const r = bouton.getBoundingClientRect();
  envoyer("ouvrirExtension", { id: e.id, droite: r.right, haut: r.top, bas: r.bottom });
}
// La pièce de puzzle : ouvrir une extension, l'épingler à la barre ou l'en retirer.
$("b-extensions").onclick = () => panneau(sousLui($("b-extensions")), "", T.extensionsCourt, (mettre) => {
  const dessiner = () => mettre(element("h3", "", T.extensionsCourt), extensions.liste.filter((e) => e.actif).map((e) => {
    const l = element("div", "une-extension"), nom = rang(null, e.nom, () => { fermerPanneau(); ouvrirExtension(e, document.querySelector(`[data-extension="${e.id}"]`) ?? $("b-extensions")); }), epingle = element("button", "crayon");
    nom.prepend(imageExtension(e));
    nom.title = e.page ? e.nom : T.sansFenetre;
    nom.disabled = epingle.disabled = !e.page;
    epingle.append(trace("epingle"));
    epingle.title = e.epinglee ? T.desepingler : T.epingler;
    epingle.setAttribute("aria-label", `${epingle.title} : ${e.nom}`);
    epingle.setAttribute("aria-pressed", e.epinglee);
    epingle.onclick = () => envoyer("epinglerExtension", { id: e.id, oui: !e.epinglee });
    l.append(nom, epingle);
    return l;
  }), !extensions.liste.some((e) => e.actif) && element("p", "vide-ici", T.aucuneExtension), filet(),
    pied(rang("plus", T.ajouterDuStore, () => { fermerPanneau(); envoyer("ouvrirACote", { adresse: STORE }); }), rang("reglage", T.gerer, faire("volet", { nom: "extensions" }))));
  dessiner();
  return dessiner;
});
function dessinerExtensions() {
  const { liste, proposee, mot } = extensions, vues = prive ? [] : liste.filter((e) => e.actif && e.page && e.epinglee);
  $("boutons-extensions").replaceChildren(...vues.map((e) => {
    const b = element("button", "ic b");
    b.title = e.nom;
    b.setAttribute("aria-label", e.nom);
    b.setAttribute("aria-haspopup", "dialog");
    b.dataset.extension = e.id;
    b.append(imageExtension(e));
    b.onclick = () => ouvrirExtension(e, b);
    return b;
  }));

  if (ouvert?.bouton === $("b-extensions")) ouvert.redessiner();

  const bouton = (texte, action, classe = "") => { const b = element("button", `b ${classe}`, texte); b.onclick = action; b.disabled = !!extensionAttend; return b; };
  $("liste-extensions").replaceChildren(...liste.map((e) => {
    const li = element("li"), qui = element("div"), inter = element("button", "bascule"), sur = extensionASupprimer === e.id, actions = element("div", "actions");
    qui.append(element("b", "", e.nom), element("small", "", T.versionExtension(e.version) + (extensions.enAttente.includes(e.id) ? ` · ${T.auProchainDemarrage}` : "")));
    inter.setAttribute("role", "switch");
    inter.setAttribute("aria-checked", e.actif);
    inter.setAttribute("aria-label", e.nom);
    inter.append(element("i", "inter"));
    inter.onclick = () => envoyer("activerExtension", { id: e.id, oui: !e.actif });
    const oter = bouton(sur ? T.confirmerExtension : T.supprimer, () => {
      extensionASupprimer = sur ? null : e.id;
      if (sur) return envoyer("supprimerExtension", { id: e.id });
      dessinerExtensions();
      document.querySelector("#liste-extensions .danger")?.focus();
    }, sur ? "danger" : "");
    if (sur) oter.onblur = () => { if (extensionASupprimer === e.id) { extensionASupprimer = null; dessinerExtensions(); } };
    actions.append(...(/^[a-p]{32}$/.test(e.source) ? [bouton(T.mettreAJour, () => demanderExtension(e.source))] : []), oter);
    li.append(imageExtension(e), qui, inter, actions);
    return li;
  }));
  // Une mise à jour qui demande plus de droits attend une réponse.
  for (const id of ["menu", "m-extensions"]) $(id).classList.toggle("signale", !!proposee && volet !== "extensions");
  afficherStore(montre.adresse);
  $("ajouter-extension").disabled = $("ajouter-store").disabled = !!extensionAttend;
  const texte = extensionAttend === "dossier" ? T.choisirDossier : extensionAttend ? T.telechargeExtension(liste.find((e) => e.source === extensionAttend)?.nom ?? T.lExtension) : T.motsExtension[mot] ?? "";
  $("mot-extension").textContent = texte;
  $("mot-extension").hidden = !texte;

  const carte = $("extension-proposee"), neuve = proposee && carte.dataset.id !== proposee.id + proposee.version;
  carte.hidden = !proposee;
  carte.dataset.id = proposee ? proposee.id + proposee.version : "";
  if (!proposee) return carte.replaceChildren();
  if (!neuve) return;
  // Une mise à jour ne montre que ce qu'elle demande de plus.
  const avant = liste.find((e) => e.id === proposee.id), plus = (nom) => proposee[nom].filter((d) => !avant?.[nom].includes(d));
  const { graves, connus, autres } = pouvoirs({ sites: plus("sites"), droits: plus("droits") }), rien = !graves.length && !connus.length && !autres.length, tete = element("div", "tete-extension"), nom = element("div"), peut = element("ul"), fin = element("div", "choix-extension");
  nom.append(element("b", "", proposee.nom), element("small", "", T.versionExtension(proposee.version)));
  tete.append(imageExtension(proposee), nom);
  peut.append(...graves.map((t) => element("li", "grave", t)), ...connus.map((t) => element("li", "", t)), ...(autres.length ? [element("li", "autres", T.autresPouvoirs(autres.join(", ")))] : []));
  const oui = element("button", "principal b", avant ? T.mettreAJour : T.installer), non = element("button", "b", T.annuler);
  oui.onclick = () => { oui.disabled = non.disabled = true; envoyer("accepterExtension"); };
  non.onclick = () => envoyer("refuserExtension");
  fin.append(non, oui);
  carte.append(tete, element("h4", "", !avant ? T.ellePourra : rien ? T.memesDroits : T.ellePourraAussi), peut, element("p", "", T.confianceExtension), fin);
  if (volet !== "extensions") return; // elle arrive toute seule : ne pas prendre le clavier
  carte.scrollIntoView({ block: "nearest" });
  oui.focus();
}
$("ajouter-extension").onclick = () => demanderExtension("dossier");
$("ouvrir-store").onclick = () => envoyer("ouvrirACote", { adresse: STORE });
function ajouterDuStore() {
  const id = prive ? null : idDuStore(montre.adresse);
  if (!id || extensionAttend) return;
  if (volet !== "extensions") envoyer("volet", { nom: "extensions" });
  if (!extensions.liste.some((e) => e.source === id)) demanderExtension(id); // déjà là : le volet la montre
}
$("ajouter-store").onclick = ajouterDuStore;
$("m-extensions").onclick = () => envoyer("volet", { nom: "extensions" });
dessinerExtensions();
