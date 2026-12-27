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
  titre.onclick = (e) => {
    if (e.shiftKey) return choisirJusqua(id);
    if (e.ctrlKey) return choisirAussi(id);
    choisis.clear();
    envoyer("activer", { id });
    marquerChoisis();
  };
  li.oncontextmenu = (e) => {
    const ids = choisis.has(id) ? visibles().filter((i) => choisis.has(i)) : [id];
    if (ids.length === 1) { choisis.clear(); marquerChoisis(); }
    ouvrirMenu(e, choixOnglets(ids));
  };
  const fermer = document.createElement("button");
  fermer.className = "fermer b";
  fermer.textContent = "×";
  fermer.onclick = () => envoyer("fermer", { id });
  li.onauxclick = (e) => { if (e.button === 1) envoyer("fermer", { id }); };
  li.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
  li.append(titre, fermer);
  return li;
}

// ---- Plusieurs onglets à la fois : Maj+clic pour une suite, Ctrl+clic un par un.
const choisis = new Set();
let ancre = 0, rangement = "";
const visibles = () => [...document.querySelectorAll("#onglets li[data-id]:not([hidden])")].map((li) => Number(li.dataset.id));
function choisirJusqua(id) {
  const ids = visibles();
  const depuis = choisis.size && ids.includes(ancre) ? ancre : dernier.actif;
  const [a, b] = [ids.indexOf(depuis), ids.indexOf(id)].sort((x, y) => x - y);
  choisis.clear();
  for (const i of ids.slice(a, b + 1)) choisis.add(i);
  ancre = depuis;
  marquerChoisis();
}
function choisirAussi(id) {
  if (!choisis.size) choisis.add(dernier.actif);
  if (!choisis.delete(id)) choisis.add(id);
  ancre = id;
  marquerChoisis();
}
function marquerChoisis() {
  for (const li of document.querySelectorAll("#onglets li[data-id]")) {
    const choisi = choisis.has(Number(li.dataset.id));
    li.classList.toggle("choisi", choisi);
    if (choisi) li.firstChild.setAttribute("aria-pressed", "true"); else li.firstChild.removeAttribute("aria-pressed");
  }
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && choisis.size) { choisis.clear(); marquerChoisis(); }
});

// ---- Groupes. Le menu est celui du système : lui seul passe par-dessus un site.
let aNommer = 0;
const nomGroupe = (g) => g.nom || T.groupe;
const TRAIT = {};
function ouvrirMenu(e, choix) {
  e.preventDefault();
  envoyer("menu", { x: e.clientX, y: e.clientY, choix });
}
function choixOnglets(ids) {
  const de = (id) => dernier.onglets.find((o) => o.id === id)?.groupe;
  const choix = [{ texte: T.nouveauGroupe(ids.length), commande: { action: "grouper", ids, groupe: null } }];
  for (const g of dernier.groupes) {
    if (!ids.every((id) => de(id) === g.id)) choix.push({ texte: T.versGroupe(nomGroupe(g)), commande: { action: "grouper", ids, groupe: g.id } });
  }
  if (ids.some(de)) choix.push(TRAIT, { texte: T.sortirGroupe, commande: { action: "degrouper", ids } });
  return choix;
}
function choixGroupe(g) {
  const ids = dernier.onglets.filter((o) => o.groupe === g.id).map((o) => o.id);
  return [
    { texte: T.renommer, commande: { action: "nommerGroupe", id: g.id } }, TRAIT,
    ...COULEURS.map((c) => ({ texte: T.couleurs[c], coche: g.couleur === c, commande: { action: "colorerGroupe", id: g.id, couleur: c } })), TRAIT,
    { texte: T.dissocier, commande: { action: "degrouper", ids } }, { texte: T.fermerGroupe, commande: { action: "fermerGroupe", id: g.id } },
  ];
}
// Appelée par le navigateur, une fois le clavier rendu à l'interface.
function nommerGroupe(id) {
  aNommer = id;
  afficherOnglets(dernier.onglets, dernier.actif);
  const champ = document.querySelector(`#onglets li[data-groupe="${id}"] input`);
  champ?.focus();
  champ?.select();
}
function creerEtiquette(id) {
  const li = element("li", "tete-groupe");
  li.dataset.groupe = id;
  const b = element("button", "etiquette b");
  b.onclick = () => envoyer("plierGroupe", { id });
  li.oncontextmenu = (e) => ouvrirMenu(e, choixGroupe(dernier.groupes.find((g) => g.id === id)));
  li.append(b);
  return li;
}
function dessinerEtiquette(li, g, n) {
  li.dataset.c = g.couleur;
  const [b, champ] = li.children;
  b.textContent = nomGroupe(g) + (g.plie ? ` · ${n}` : "");
  b.title = T.plier;
  b.setAttribute("aria-expanded", !g.plie);
  b.hidden = aNommer === g.id;
  if (!b.hidden) return champ?.remove();
  if (champ) return;
  const nom = element("input", "champ");
  nom.value = g.nom;
  nom.placeholder = T.nomGroupe;
  nom.maxLength = 40;
  nom.setAttribute("aria-label", T.nomGroupe);
  const finir = (garder) => {
    if (aNommer !== g.id) return;
    aNommer = 0;
    if (garder && nom.value.trim()) envoyer("renommerGroupe", { id: g.id, nom: nom.value });
    afficherOnglets(dernier.onglets, dernier.actif);
  };
  nom.onkeydown = (e) => { if (e.key === "Enter" || e.key === "Escape") finir(e.key === "Enter"); };
  nom.onblur = () => finir(true);
  li.append(nom);
}

function afficherOnglets(onglets, actif) {
  const liste = $("onglets");
  const range = JSON.stringify([actif, onglets.map((o) => [o.id, o.groupe])]);
  if (range !== rangement) choisis.clear(); // la sélection a servi, ou on est passé à autre chose
  rangement = range;
  const cle = (li) => li.dataset.id ?? `g${li.dataset.groupe}`;
  const avant = new Map([...liste.children].map((li) => [cle(li), li]));
  let place = 0;
  const poser = (li) => {
    avant.delete(cle(li));
    if (liste.children[place] !== li) liste.insertBefore(li, liste.children[place] ?? null);
    place++;
  };
  let ouvert = null;
  for (const o of onglets) {
    const g = o.groupe && dernier.groupes.find((g) => g.id === o.groupe);
    if (g && ouvert !== g.id) {
      const tete = avant.get(`g${g.id}`) ?? creerEtiquette(g.id);
      dessinerEtiquette(tete, g, onglets.filter((x) => x.groupe === g.id).length);
      poser(tete);
    }
    ouvert = o.groupe;
    const li = avant.get(String(o.id)) ?? creerOnglet(o.id);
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
    if (g) li.dataset.c = g.couleur; else delete li.dataset.c;
    li.hidden = !!g?.plie && o.id !== actif; // l'onglet affiché reste visible
    poser(li);
    if (o.id !== actif) titre.removeAttribute("aria-current");
    else if (!titre.hasAttribute("aria-current")) {
      titre.setAttribute("aria-current", "page");
      li.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }
  for (const [quoi, li] of avant) {
    li.remove();
    icones.delete(Number(quoi));
  }
  marquerChoisis();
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
  cote = etat.reglages.cote;
  afficherReglages(etat.reglages);
  const accueil = o.adresse === "";
  document.body.classList.toggle("cote", cote);
  document.body.classList.toggle("site", !accueil && !o.erreur);
  document.body.classList.toggle("agrandie", etat.agrandie);
  nommer("agrandir", etat.agrandie ? "restaurer" : "agrandir");
  $("nom").textContent = o.titre || o.adresse || T.accueil;
  $("logo-barre").hidden = !accueil;
  afficherEtoile();
  afficherBlocage(etat, o);
  afficherEspaces(etat);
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
  if (nom === "espaces") dessinerEspaces(aSupprimer = null);
  if (nom === "historique") {
    $("chercher").value = "";
    confirmation(false);
    chercherVisites();
  }
  ({ menu: $("m-nouveau"), historique: $("chercher"), telechargements: $("volet-fermer"), espaces: $("volet-fermer"), favoris: $("volet-fermer"), reglages: $("volet-fermer"), raccourcis: $("ajouter-site").elements[0] })[nom].focus();
}
for (const b of document.querySelectorAll("[data-volet]")) b.onclick = () => envoyer("volet", { nom: b.dataset.volet });
$("volet-fermer").onclick = () => envoyer("fermerVolet");
$("volet").onkeydown = (e) => { if (e.key === "Escape") envoyer("fermerVolet"); };
$("m-nouveau").onclick = () => { envoyer("fermerVolet"); envoyer("nouveau"); };
$("m-espaces").onclick = () => envoyer("volet", { nom: "espaces" });
$("m-favoris").onclick = () => envoyer("volet", { nom: "favoris" });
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

// ---- Espaces.
const COULEURS = ["miel", "bleu", "violet", "rouge", "vert"]; // src/espaces.rs
let espaces = [], espace = "", aSupprimer = null;
const nomDe = (e) => e.nom || T.nomsEspaces[e.id] || e.id;
const initiale = (e) => [...nomDe(e)][0].toUpperCase();
const espaceActif = () => espaces.find((e) => e.id === espace);
function afficherEspaces(etat) {
  if (etat.espace === espace && JSON.stringify(etat.espaces) === JSON.stringify(espaces)) return;
  const change = espace && etat.espace !== espace;
  ({ espaces, espace } = etat);
  dessinerEspaces();
  if (!change) return;
  document.body.classList.remove("passe");
  void document.body.offsetWidth; // relance l'animation
  document.body.classList.add("passe");
  if (volet === "historique") chercherVisites();
}
function lien(texte, action) {
  const b = element("button", "b", texte);
  b.type = "button";
  b.onclick = action;
  return b;
}
// Appelée par le navigateur quand un espace vient d'être créé.
function nommerEspace() {
  const champ = $("nom-espace").elements[0];
  champ.focus();
  champ.select();
}
function dessinerEspaces() {
  const ici = espaceActif(), nom = nomDe(ici);
  document.body.dataset.c = ici.couleur;
  for (const e of document.querySelectorAll(".embleme")) e.textContent = initiale(ici);
  $("ici").lastElementChild.textContent = nom;
  $("ici").title = `${nom}\n${T.espaces}`;
  $("ici").setAttribute("aria-label", `${nom}. ${T.espaces}`);
  $("titre-espace").textContent = T.titreEspace(nom);
  const autres = espaces.filter((e) => e.id !== espace).map((e) => {
    const b = element("button", "b", initiale(e));
    b.dataset.espace = e.id;
    b.dataset.c = e.couleur;
    b.title = T.allerEspace(nomDe(e));
    b.setAttribute("aria-label", b.title);
    b.onclick = () => envoyer("changerEspace", { id: e.id });
    return b;
  });
  $("autres").replaceChildren(...autres);
  $("autres").hidden = !autres.length;

  const champ = $("nom-espace").elements[0];
  if (champ.dataset.espace !== espace || document.activeElement !== champ) champ.value = nom;
  champ.dataset.espace = espace;
  const choisie = document.activeElement?.closest("#couleurs") && document.activeElement.dataset.c;
  $("couleurs").replaceChildren(...COULEURS.map((c) => {
    const b = element("button", "b");
    b.dataset.c = c;
    b.title = T.couleurs[c];
    b.setAttribute("aria-label", T.couleurs[c]);
    b.setAttribute("aria-pressed", c === ici.couleur);
    b.onclick = () => envoyer("colorerEspace", { id: espace, couleur: c });
    return b;
  }));
  if (choisie) $("couleurs").querySelector(`[data-c="${choisie}"]`).focus();
  $("liste-espaces").replaceChildren(...espaces.map((e) => {
    const li = element("li", "element");
    const demander = (id) => { aSupprimer = id; dessinerEspaces(); };
    if (aSupprimer === e.id) {
      const actions = element("div", "actions");
      actions.append(lien(T.supprimer, () => { aSupprimer = null; envoyer("supprimerEspace", { id: e.id }); }), lien(T.annuler, () => demander(null)));
      li.append(element("p", "question", T.supprimerEspace(nomDe(e))), actions);
      return li;
    }
    const page = element("button", "page b"), fav = element("span", "fav couleur", initiale(e));
    fav.dataset.c = e.couleur;
    page.append(fav, element("b", "", nomDe(e)), ...(e.id === espace ? [element("small", "", T.espaceActif)] : []));
    page.onclick = () => envoyer("changerEspace", { id: e.id });
    li.append(page);
    if (e.id !== "personnel") {
      const c = croix(nomDe(e), () => demander(e.id));
      c.title = T.supprimer;
      c.setAttribute("aria-label", `${T.supprimer} : ${nomDe(e)}`);
      li.append(c);
    }
    return li;
  }));
}
$("nouvel-espace").onclick = () => envoyer("creerEspace", { nom: T.nouvelEspace });
$("nom-espace").onsubmit = (e) => { e.preventDefault(); e.target.elements[0].blur(); };
$("nom-espace").elements[0].onchange = (e) => envoyer("renommerEspace", { id: e.target.dataset.espace, nom: e.target.value });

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

function afficherEtoile() {
  const o = dernier?.onglets.find((o) => o.id === dernier.actif);
  const mis = favoris.some((f) => f.adresse === o?.adresse);
  $("etoile").hidden = !o?.adresse || !!o.erreur;
  $("etoile").setAttribute("aria-pressed", mis);
  nommer("etoile", mis ? "oterFavori" : "ajouterFavori");
}

function afficherFavoris(liste) {
  favoris = liste;
  afficherEtoile();
  $("liste-favoris").replaceChildren(...(liste.length ? liste.map((f) => {
    const li = element("li", "element"), page = element("button", "page b");
    page.title = f.adresse;
    page.append(pastille(f), element("b", "", f.titre), element("small", "", hote(f)));
    auClic(page, f.adresse);
    li.append(page);
    return li;
  }) : [element("li", "rien", T.aucunFavori)]));
  dessinerRaccourcis();
}

// ---- Raccourcis de l'espace : ses favoris choisis. À gauche et sur l'accueil.
function ouvrirRaccourci(f) {
  // Déjà ouvert dans cet espace : y retourner, sans perdre la page affichée.
  const deja = dernier.onglets.find((o) => o.adresse.startsWith(f.adresse));
  if (deja) return envoyer("activer", { id: deja.id });
  const accueil = !dernier.onglets.find((o) => o.id === dernier.actif).adresse;
  envoyer(...(accueil ? ["naviguer", { texte: f.adresse }] : ["ouvrirACote", { adresse: f.adresse }]));
}
function dessinerRaccourcis() {
  const montres = favoris.filter((f) => f.montre);
  const carre = (nom, dessin, action, classe = "") => {
    const li = element("li", ""), b = element("button", `carre b${classe}`);
    b.title = nom;
    b.setAttribute("aria-label", nom);
    b.append(dessin);
    b.onclick = action;
    li.append(b);
    return li;
  };
  $("racc").replaceChildren(
    ...montres.map((f) => carre(f.titre, pastille(f), () => ouvrirRaccourci(f))),
    carre(T.choisirRaccourcis, "+", () => envoyer("volet", { nom: "raccourcis" }), " plus"));
  $("aucun").hidden = favoris.length > 0;
  $("favoris").replaceChildren(...montres.map(tuile));
  // Garder le clavier où il est : la liste est redessinée après chaque changement.
  const ligne = document.activeElement?.closest("#regle-sites li");
  const ou = ligne && [ligne.parentElement, [...ligne.parentElement.children].indexOf(ligne), document.activeElement.className.split(" ")[0]];
  $("regle-sites").previousElementSibling.hidden = favoris.length > 0;
  $("regle-sites").replaceChildren(...favoris.map(regleSite));
  if (ou) (ou[0].children[Math.min(ou[1], ou[0].children.length - 1)]?.querySelector(`.${ou[2]}`) ?? $("ajouter-site").elements[0]).focus();
}
function interrupteur(nom, oui, action) {
  const b = element("button", "inter");
  b.type = "button";
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", oui);
  b.setAttribute("aria-label", T.montrer(nom));
  b.title = T.montrer(nom);
  b.onclick = action;
  return b;
}
function regleSite(f) {
  const li = element("li", "element regle"), nom = element("input", "nom");
  nom.value = f.titre;
  nom.title = f.adresse;
  nom.maxLength = 200;
  nom.setAttribute("aria-label", T.nomFavori);
  nom.onkeydown = (e) => { if (e.key === "Enter") nom.blur(); };
  // Après le changement de champ, pour retrouver celui qui a reçu le clavier.
  nom.onchange = () => setTimeout(() => envoyer("renommerFavori", { adresse: f.adresse, titre: nom.value }));
  li.append(pastille(f), nom, croix(f.titre, () => envoyer("retirerFavori", { adresse: f.adresse })),
    interrupteur(f.titre, f.montre, () => envoyer("montrerFavori", { adresse: f.adresse, montre: !f.montre })));
  return li;
}
$("ajouter-site").onsubmit = (e) => {
  e.preventDefault();
  const champ = e.target.elements[0];
  if (champ.value.trim()) envoyer("ajouterFavori", { texte: champ.value });
  champ.value = "";
};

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

$("etoile").onclick = () => envoyer("basculerFavori");

function nommer(id, texte) {
  $(id).title = T[texte];
  $(id).setAttribute("aria-label", T[texte]);
}

function saluer() {
  const d = new Date();
  const date = d.toLocaleDateString(LANGUE, { weekday: "long", day: "numeric", month: "long" });
  $("date").textContent = `${d.getHours() > 4 && d.getHours() < 18 ? T.bonjour : T.bonsoir}, ${date}`;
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
// ---- Réglages. Le thème clair ou sombre est donné par le moteur (`prefers-color-scheme`), aux sites aussi.
function afficherReglages(r) {
  document.documentElement.dataset.sombre = r.sombre;
  for (const b of document.querySelectorAll("[data-regle]")) b.setAttribute("aria-pressed", String(r[b.dataset.regle]) === b.dataset.valeur);
  $("teintes").hidden = r.theme === "clair";
  $("moteur").value = r.moteur;
}
for (const b of document.querySelectorAll("[data-regle]")) {
  const { regle, valeur } = b.dataset;
  b.onclick = () => envoyer("regler", { [regle]: { true: true, false: false }[valeur] ?? valeur });
}
$("moteur").onchange = (e) => envoyer("regler", { moteur: e.target.value });
$("theme").onclick = () => envoyer("regler", { theme: matchMedia("(prefers-color-scheme: dark)").matches ? "clair" : "sombre" });
$("m-reglages").onclick = () => envoyer("volet", { nom: "reglages" });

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
