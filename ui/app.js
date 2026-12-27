"use strict";
const $ = (id) => document.getElementById(id);
const envoyer = (action, reste) => window.ipc.postMessage(JSON.stringify({ action, ...reste }));

document.documentElement.lang = LANGUE;
for (const e of document.querySelectorAll("[data-aide]")) {
  e.setAttribute("aria-label", T[e.dataset.aide]);
  if (e.tagName === "BUTTON") e.title = T[e.dataset.aide];
}
for (const e of document.querySelectorAll("[data-indice]")) e.placeholder = T[e.dataset.indice];
for (const e of document.querySelectorAll("[data-texte]")) e.textContent = T[e.dataset.texte];

let montre = { id: 0, adresse: "" };
let cote = false;
const icones = new Map();

// Tant que le site n'a pas donné d'icône : la première lettre de son nom.
function image(o) {
  if (!o.adresse) return "logo.svg";
  const i = icones.get(o.id);
  return i?.hote === hote(o) ? i.donnees : ""; // jamais l'icône du site d'avant
}
function hote(o) {
  try { return new URL(o.adresse).hostname; } catch { return ""; }
}
function lettre(o) {
  return hote(o).replace(/^www\./, "").slice(0, 1).toUpperCase();
}
function iconeDuSite(id, donnees) {
  const o = dernier?.onglets.find((o) => o.id === id);
  if (o && donnees) icones.set(id, { hote: hote(o), donnees }); else icones.delete(id);
  const li = document.querySelector(`#onglets li[data-id="${id}"]`);
  if (o && li) dessinerIcone(li.querySelector(".fav"), o);
}
function dessinerIcone(fav, o, src = image(o)) {
  if (fav.dataset.src === src && (src || fav.textContent === lettre(o))) return;
  fav.dataset.src = src;
  if (!src) return fav.replaceChildren(lettre(o));
  const img = new Image(18, 18);
  img.alt = "";
  img.src = src;
  fav.replaceChildren(img);
}
let dernier;

// Titres et adresses viennent des sites : toujours en texte, jamais en HTML.
function creerOnglet(id) {
  const li = document.createElement("li");
  li.dataset.id = id;
  const titre = document.createElement("button");
  titre.className = "titre";
  const fav = document.createElement("span");
  fav.className = "fav";
  fav.setAttribute("aria-hidden", "true");
  titre.append(fav, document.createElement("b"));
  titre.onclick = () => envoyer("activer", { id });
  const fermer = document.createElement("button");
  fermer.className = "fermer b";
  fermer.textContent = "×";
  fermer.onclick = () => envoyer("fermer", { id });
  li.onauxclick = (e) => { if (e.button === 1) envoyer("fermer", { id }); };
  li.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
  li.append(titre, fermer);
  return li;
}

function afficherOnglets(onglets, actif) {
  const liste = $("onglets");
  const avant = new Map([...liste.children].map((li) => [Number(li.dataset.id), li]));
  onglets.forEach((o, i) => {
    const li = avant.get(o.id) ?? creerOnglet(o.id);
    avant.delete(o.id);
    const [titre, fermer] = li.children;
    const texte = o.titre || o.adresse || T.accueil;
    const aide = o.veille ? `${texte}\n${T.enVeille}` : texte;
    dessinerIcone(titre.firstChild, o);
    if (titre.title !== aide) {
      titre.title = aide;
      titre.lastChild.textContent = texte;
      fermer.setAttribute("aria-label", `${T.fermer} : ${texte}`);
    }
    li.classList.toggle("charge", o.charge);
    li.classList.toggle("veille", o.veille);
    if (liste.children[i] !== li) liste.insertBefore(li, liste.children[i] ?? null);
    if (o.id !== actif) titre.removeAttribute("aria-current");
    else if (!titre.hasAttribute("aria-current")) {
      titre.setAttribute("aria-current", "page");
      li.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });
  for (const [id, li] of avant) {
    li.remove();
    icones.delete(id);
  }
}

function afficherAdresse(id, adresse) {
  const champ = $("adresse");
  // Ne pas effacer ce que la personne est en train de taper dans cet onglet.
  const enCours = document.activeElement === champ && champ.value !== montre.adresse && id === montre.id;
  if (!enCours) champ.value = adresse;
  montre = { id, adresse };
  $("danger").hidden = !adresse.startsWith("http:");
  const lisible = $("lisible");
  lisible.replaceChildren();
  let url;
  try { url = new URL(adresse); } catch { return; }
  const hote = document.createElement("b");
  hote.textContent = url.host;
  lisible.append(hote, url.pathname === "/" && !url.search && !url.hash ? "" : adresse.slice(adresse.indexOf(url.host) + url.host.length));
}

function afficher(etat) {
  dernier = etat;
  const { onglets, actif } = etat;
  const o = onglets.find((o) => o.id === actif);
  cote = etat.cote;
  const accueil = o.adresse === "";
  document.body.classList.toggle("cote", cote);
  document.body.classList.toggle("site", !accueil && !o.erreur);
  document.body.classList.toggle("agrandie", etat.agrandie);
  nommer("disposer", cote ? "versHaut" : "versCote");
  nommer("agrandir", etat.agrandie ? "restaurer" : "agrandir");
  $("nom").textContent = o.titre || o.adresse || T.accueil;
  $("logo-barre").hidden = !accueil;
  afficherEtoile();
  afficherBlocage(etat, o);
  afficherVolet(etat, o);
  $("adresse").placeholder = accueil ? T.accueil : T.saisir;
  afficherOnglets(onglets, actif);
  afficherAdresse(o.id, o.erreur?.adresse ?? o.adresse);
  $("precedent").disabled = !o.retour;
  $("suivant").disabled = !o.avance;
  $("recharger").disabled = !o.adresse;
  const arrivee = accueil && $("accueil").hidden;
  $("accueil").hidden = !accueil;
  if (arrivee) {
    saluer();
    viserAdresse(); // au démarrage, la demande arrive avant l'accueil
  }
  $("erreur").hidden = !o.erreur;
  if (o.erreur) {
    [$("erreur-titre").textContent, $("erreur-texte").textContent] = T[o.erreur.code];
    $("erreur-adresse").textContent = o.erreur.adresse;
  }
}

function afficherBlocage({ blocage, bloquesAujourdhui: n }, o) {
  $("bouclier").hidden = blocage === null || !o.adresse || !!o.erreur;
  $("bouclier").setAttribute("aria-pressed", !!blocage);
  $("bouclier").lastElementChild.textContent = !blocage ? T.sansBlocage : o.bloques > 999 ? "999+" : o.bloques;
  const aide = blocage ? T.couperBlocage(o.bloques) : T.remettreBlocage;
  $("bouclier").title = aide;
  $("bouclier").setAttribute("aria-label", aide);
  $("bilan").hidden = blocage === null;
  $("bloques").textContent = n.toLocaleString(LANGUE);
  $("bloques-texte").textContent = T.bloques(n);
}
$("bouclier").onclick = () => envoyer("basculerBlocage");

// ---- Volet : menu, historique, téléchargements.
let volet = null;
function afficherVolet({ volet: nom, enCours, prevenue }, o) {
  $("telechargements").classList.toggle("actif", enCours > 0);
  $("m-disposer").lastElementChild.textContent = cote ? T.versHaut : T.versCote;
  $("m-imprimer").disabled = !o.adresse || !!o.erreur;
  $("avis").hidden = !prevenue || !enCours;
  if (nom === volet) return;
  volet = nom;
  $("volet").hidden = !nom;
  document.body.classList.toggle("avec-volet", !!nom);
  for (const b of document.querySelectorAll("[data-volet]")) b.setAttribute("aria-pressed", b.dataset.volet === nom);
  for (const s of document.querySelectorAll("#volet section")) s.hidden = s.dataset.nom !== nom;
  if (!nom) return;
  $("volet-titre").textContent = nom === "menu" ? T.menu : T[`${nom}Court`];
  if (nom === "historique") {
    $("chercher").value = "";
    confirmation(false);
    chercherVisites();
  }
  ({ menu: $("m-nouveau"), historique: $("chercher"), telechargements: $("volet-fermer") })[nom].focus();
}
for (const b of document.querySelectorAll("[data-volet]")) b.onclick = () => envoyer("volet", { nom: b.dataset.volet });
$("volet-fermer").onclick = () => envoyer("fermerVolet");
$("volet").onkeydown = (e) => { if (e.key === "Escape") envoyer("fermerVolet"); };
$("m-nouveau").onclick = () => { envoyer("fermerVolet"); envoyer("nouveau"); };
$("m-historique").onclick = () => envoyer("volet", { nom: "historique" });
$("m-telechargements").onclick = () => envoyer("volet", { nom: "telechargements" });
$("m-imprimer").onclick = () => { envoyer("fermerVolet"); envoyer("imprimer"); };
$("m-quitter").onclick = () => envoyer("quitter");

function element(balise, classe, texte) {
  const e = document.createElement(balise);
  e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}
function croix(aide, action) {
  const b = element("button", "fermer b", "×");
  b.title = T.retirer;
  b.setAttribute("aria-label", `${T.retirer} : ${aide}`);
  b.onclick = action;
  return b;
}

function chercherVisites() {
  envoyer("chercherHistorique", { texte: $("chercher").value });
}
function confirmation(demandee) {
  $("effacer").classList.toggle("sur", demandee);
  $("effacer").textContent = demandee ? T.confirmer : T.effacer;
}
$("chercher").oninput = chercherVisites;
$("effacer").onblur = () => confirmation(false);
$("effacer").onclick = () => {
  if (!$("effacer").classList.contains("sur")) return confirmation(true);
  confirmation(false);
  envoyer("effacerHistorique");
  $("chercher").focus();
};

function jour(date) {
  const hier = new Date();
  hier.setDate(hier.getDate() - 1);
  if (date.toDateString() === new Date().toDateString()) return T.aujourdhui;
  if (date.toDateString() === hier.toDateString()) return T.hier;
  const texte = date.toLocaleDateString(LANGUE, { weekday: "long", day: "numeric", month: "long" });
  return texte[0].toUpperCase() + texte.slice(1);
}

function afficherHistorique(visites) {
  const liste = [];
  let avant;
  for (const v of visites) {
    const date = new Date(v.quand * 1000);
    if (jour(date) !== avant) liste.push(element("h3", "", avant = jour(date)));
    const page = element("button", "page b");
    page.title = `${v.titre}\n${v.adresse}`;
    page.append(pastille({ adresse: v.adresse, icone: "" }), element("b", "", v.titre), element("small", "", hote(v)),
      element("small", "", date.toLocaleTimeString(LANGUE, { hour: "2-digit", minute: "2-digit" })));
    auClic(page, v.adresse);
    const ligne = element("div", "element");
    ligne.append(page, croix(v.titre, () => { envoyer("retirerVisite", { adresse: v.adresse }); $("chercher").focus(); }));
    liste.push(ligne);
  }
  $("visites").replaceChildren(...(liste.length ? liste : [element("p", "rien", T.aucuneVisite)]));
  $("effacer").hidden = !visites.length && !$("chercher").value;
}

function taille(octets) {
  let n = Math.max(octets, 0), u = 0;
  while (n >= 1000 && u < 3) { n /= 1000; u++; }
  return `${n.toLocaleString(LANGUE, { maximumFractionDigits: n < 10 && u ? 1 : 0 })} ${T.unites[u]}`;
}

function afficherTelechargements(fichiers) {
  // Garder le clavier où il est pendant que la liste avance.
  const ici = document.activeElement?.closest("#fichiers [data-id]");
  const cle = ici && [ici.dataset.id, [...ici.querySelectorAll("button")].indexOf(document.activeElement)];
  $("fichiers").replaceChildren(...fichiers.map((f) => {
    const enCours = f.etat === "enCours", pret = f.etat === "fini" && f.present;
    const ligne = element("li", "element");
    ligne.dataset.id = f.id;
    const page = element("button", "page b");
    page.disabled = !pret;
    page.title = f.nom ?? "";
    page.onclick = () => envoyer("ouvrirFichier", { id: f.id });
    const connu = f.total > 0;
    const etat = enCours ? (connu ? `${taille(f.recus)} / ${taille(f.total)}` : taille(f.recus))
      : f.etat === "fini" ? (f.present ? taille(f.recus) : T.etats.absent) : T.etats[f.etat];
    page.append(pastille({ adresse: `https://${f.site ?? "?"}`, icone: "" }), element("b", "", f.nom ?? "?"), element("small", "", [etat, f.site].filter(Boolean).join(" · ")));
    if (enCours) {
      const p = document.createElement("progress");
      if (connu) { p.max = f.total; p.value = f.recus; }
      p.setAttribute("aria-label", f.nom ?? "");
      page.append(p);
    }
    const actions = element("div", "actions");
    if (enCours) {
      const b = element("button", "b", T.annuler);
      b.onclick = () => envoyer("annulerTelechargement", { id: f.id });
      actions.append(b);
    } else if (pret) {
      const b = element("button", "b", T.dossier);
      b.onclick = () => envoyer("montrerFichier", { id: f.id });
      actions.append(b);
    }
    ligne.append(page, actions);
    if (!enCours) ligne.append(croix(f.nom, () => envoyer("oublierTelechargement", { id: f.id })));
    return ligne;
  }));
  if (!fichiers.length) $("fichiers").append(element("li", "rien", T.aucunFichier));
  $("vider").hidden = !fichiers.some((f) => f.etat !== "enCours");
  if (cle) ($("fichiers").querySelector(`[data-id="${cle[0]}"]`)?.querySelectorAll("button")[cle[1]] ?? $("volet-fermer")).focus();
}
$("vider").onclick = () => envoyer("oublierTelechargement", { id: null });

let favoris = [];
let modifie = false;

function afficherEtoile() {
  const o = dernier?.onglets.find((o) => o.id === dernier.actif);
  const mis = favoris.some((f) => f.adresse === o?.adresse);
  $("etoile").hidden = !o?.adresse || !!o.erreur;
  $("etoile").setAttribute("aria-pressed", mis);
  nommer("etoile", mis ? "oterFavori" : "ajouterFavori");
}

function afficherFavoris(liste) {
  favoris = liste;
  modifie &&= liste.length > 0;
  afficherEtoile();
  $("aucun").hidden = liste.length > 0;
  $("modifier").hidden = liste.length === 0;
  $("modifier").textContent = modifie ? T.termine : T.modifier;
  // Garder le clavier où il est : la liste est redessinée après chaque changement.
  const ici = document.activeElement?.closest("#favoris li");
  const rang = ici ? [...$("favoris").children].indexOf(ici) : -1;
  const quoi = document.activeElement?.tagName;
  $("favoris").replaceChildren(...liste.map(modifie ? favoriAModifier : tuile));
  if (rang >= 0) ($("favoris").children[Math.min(rang, liste.length - 1)]?.querySelector(quoi) ?? $("adresse")).focus();
  $("epingles").replaceChildren(...liste.slice(0, 8).map(tuile));
}

function pastille(f) {
  const fav = document.createElement("span");
  fav.className = "fav";
  fav.setAttribute("aria-hidden", "true");
  dessinerIcone(fav, f, f.icone.startsWith("data:image/") ? f.icone : "");
  return fav;
}

// Clic : ici. Ctrl+clic ou clic molette : dans un nouvel onglet.
function auClic(bouton, adresse) {
  bouton.onclick = (e) => envoyer(...(e.ctrlKey ? ["ouvrirACote", { adresse }] : ["naviguer", { texte: adresse }]));
  bouton.onauxclick = (e) => { if (e.button === 1) envoyer("ouvrirACote", { adresse }); };
  bouton.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
}

function tuile(f) {
  const li = document.createElement("li");
  const bouton = document.createElement("button");
  bouton.className = "b tuile";
  bouton.title = `${f.titre}\n${f.adresse}`;
  bouton.setAttribute("aria-label", f.titre);
  const nom = document.createElement("b");
  nom.textContent = f.titre;
  bouton.append(pastille(f), nom);
  auClic(bouton, f.adresse);
  li.append(bouton);
  return li;
}

function favoriAModifier(f) {
  const li = document.createElement("li");
  li.className = "tuile";
  const nom = document.createElement("input");
  nom.value = f.titre;
  nom.maxLength = 200;
  nom.setAttribute("aria-label", T.nomFavori);
  nom.onkeydown = (e) => { if (e.key === "Enter") nom.blur(); };
  // Après le changement de champ, pour retrouver celui qui a reçu le clavier.
  nom.onchange = () => setTimeout(() => envoyer("renommerFavori", { adresse: f.adresse, titre: nom.value }));
  const oter = document.createElement("button");
  oter.className = "fermer b";
  oter.textContent = "×";
  oter.title = T.retirer;
  oter.setAttribute("aria-label", `${T.retirer} : ${f.titre}`);
  oter.onclick = () => envoyer("retirerFavori", { adresse: f.adresse });
  li.append(pastille(f), nom, oter);
  return li;
}
$("etoile").onclick = () => envoyer("basculerFavori");
$("modifier").onclick = () => { modifie = !modifie; afficherFavoris(favoris); };

function nommer(id, texte) {
  $(id).title = T[texte];
  $(id).setAttribute("aria-label", T[texte]);
}

function saluer() {
  const d = new Date();
  $("salut").textContent = d.getHours() > 4 && d.getHours() < 18 ? T.bonjour : T.bonsoir;
  const date = d.toLocaleDateString(LANGUE, { weekday: "long", day: "numeric", month: "long" });
  $("date").textContent = date[0].toUpperCase() + date.slice(1);
}

// Sur l'accueil, le grand champ ; ailleurs, la barre.
function viserAdresse() {
  const actif = dernier?.onglets.find((o) => o.id === dernier.actif);
  const champ = actif?.adresse === "" ? $("recherche").elements[0] : $("adresse");
  champ.focus();
  champ.select();
}

// La fenêtre se prend par les zones vides du haut, comme une barre de titre.
document.addEventListener("mousedown", (e) => {
  if (e.button !== 0 || !("glisser" in e.target.dataset)) return;
  e.preventDefault();
  envoyer(e.detail === 2 ? "agrandir" : "deplacer");
});
$("bord").onmousedown = (e) => { if (e.button === 0) envoyer("etirerEnHaut"); };
$("disposer").onclick = $("m-disposer").onclick = () => envoyer("disposer", { cote: !cote });

// L'animation du clic (style.css, « Clic »).
document.addEventListener("click", (e) => {
  const bouton = e.target.closest(".b");
  if (!bouton) return;
  bouton.classList.remove("joue");
  void bouton.offsetWidth; // relance l'animation si on reclique vite
  bouton.classList.add("joue");
  setTimeout(() => bouton.classList.remove("joue"), 650);
}, true);

for (const action of ["nouveau", "precedent", "suivant", "recharger", "reduire", "agrandir", "quitter"]) $(action).onclick = () => envoyer(action);
$("reessayer").onclick = () => envoyer("recharger");
$("barre").onsubmit = (e) => {
  e.preventDefault();
  const texte = $("adresse").value;
  if (!texte.trim()) return;
  $("adresse").blur();
  envoyer("naviguer", { texte });
};
$("recherche").onsubmit = (e) => {
  e.preventDefault();
  const champ = e.target.elements[0];
  if (champ.value.trim()) envoyer("naviguer", { texte: champ.value });
  champ.value = "";
};
$("adresse").onfocus = () => $("adresse").select();
$("adresse").onkeydown = (e) => {
  if (e.key === "Escape") { $("adresse").value = montre.adresse; $("adresse").select(); }
};
// Un fichier lâché ici ne doit pas remplacer l'interface.
for (const nom of ["dragover", "drop"]) addEventListener(nom, (e) => e.preventDefault());

envoyer("pret");
