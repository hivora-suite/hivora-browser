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
let dernier, accueilMontre;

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
  const duo = choixDuo(ids);
  ids = dernier.onglets.map((o) => o.id).filter((id) => { const p = paireDe(id); return ids.includes(id) || p && (ids.includes(p.gauche) || ids.includes(p.droite)); });
  const de = (id) => dernier.onglets.find((o) => o.id === id)?.groupe;
  const choix = [{ texte: T.nouveauGroupe(ids.length), commande: { action: "grouper", ids, groupe: null } }, ...duo];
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

// ---- Vue scindée : deux onglets côte à côte. Les sites passent devant ; le reste se dessine ici.
const paireDe = (id) => dernier.paires.find((p) => p.gauche === id || p.droite === id);
const onglet = (id) => dernier.onglets.find((o) => o.id === id);
const lignesPaire = (id) => [{ texte: T.echanger, commande: { action: "echanger", id } }, { texte: T.separer, commande: { action: "separer", id } }];
// Pour un onglet : avec la page affichée. Pour deux : l'un à côté de l'autre. Sans commande, la ligne est grisée.
function choixDuo(ids) {
  if (ids.length > 2) return [{ texte: T.scinderDeuxAuPlus }];
  const [a, b] = ids, { actif, scindable } = dernier;
  if (paireDe(a) && (!b || paireDe(a) === paireDe(b))) return lignesPaire(a);
  const [texte, id, avec] = b ? [T.scinderCesDeux, a, b] : a === actif ? [T.scinder, a, null] : [T.scinderAvec, actif, a];
  return [{ texte, ...(scindable && { commande: { action: "accoler", id, avec } }) }];
}
$("scinder").onclick = () => {
  const id = dernier.actif, p = paireDe(id);
  if (!p) envoyer("accoler", { id, avec: null });
  else if (!onglet(p.gauche).adresse || !onglet(p.droite).adresse) envoyer("separer", { id }); // rien n'a été choisi
  else menuSous($("scinder"), choixOnglets([id]));
};
const [paneGauche, paneDroite] = document.querySelectorAll(".pane");
function afficherDuo({ duo, actif, attentes, scindable, volet }) {
  const p = paireDe(actif);
  $("scinder").setAttribute("aria-pressed", !!p);
  $("scinder").disabled = !p && !scindable;
  $("duo").hidden = !duo;
  document.body.classList.toggle("deux", !!duo);
  if (!duo) return vider(paneGauche), vider(paneDroite);
  if (!tire) partager(duo.part);
  for (const [pane, id] of [[paneGauche, duo.gauche], [paneDroite, duo.droite]]) {
    pane.classList.toggle("ici", id === actif);
    remplir(pane, onglet(id), duo, attentes.includes(id));
  }
}
function vider(pane) {
  if (pane.dataset.cle) { pane.replaceChildren(); pane.dataset.cle = ""; pane.style.backgroundColor = ""; }
}
function remplir(pane, o, duo, attend) {
  const genre = o.erreur ? `panne ${o.erreur.code} ${o.erreur.adresse}` : o.adresse ? "site" : "choix", cle = `${o.id} ${genre}`;
  if (pane.dataset.cle !== cle) {
    vider(pane);
    pane.dataset.cle = cle;
    if (o.erreur) pane.append(panne(o));
    else if (!o.adresse) pane.append(queMettre(o.id));
    else pane.append(element("div", "voile"));
    if (genre === "choix" && o.id === dernier.actif && !volet) pane.querySelector("input").focus();
  }
  if (genre === "site") {
    pane.firstChild.hidden = !attend;
    if (!attend) pane.style.backgroundColor = "";
  }
  if (genre === "choix") {
    pane.querySelector("h2").textContent = [duo.gauche, duo.droite].some((id) => onglet(id).adresse) ? T.queMettre : T.queMettreIci;
    listerOuverts(pane, duo);
  }
}
function panne(o) {
  const e = element("div", "panne"), [titre, texte] = T[o.erreur.code], b = element("button", "principal b", T.reessayer);
  b.onclick = () => { envoyer("activer", { id: o.id }); envoyer("recharger"); };
  e.setAttribute("role", "alert");
  e.append(element("h2", "", titre), element("p", "", texte), element("p", "mono", o.erreur.adresse), b);
  return e;
}
function queMettre(id) {
  const e = element("div", "choix"), forme = element("form", ""), champ = element("input", "champ");
  champ.placeholder = T.saisir;
  champ.spellcheck = false;
  champ.autocomplete = "off";
  champ.setAttribute("aria-label", T.queMettre);
  champ.onkeydown = (e) => { if (e.key === "Escape") envoyer("separer", { id }); };
  forme.onsubmit = (e) => {
    e.preventDefault();
    if (!champ.value.trim()) return;
    envoyer("activer", { id });
    envoyer("naviguer", { texte: champ.value });
  };
  forme.append(champ);
  e.append(element("h2", "", T.queMettre), forme, element("h3", "", T.ongletsOuverts), element("ul", ""));
  return e;
}
function listerOuverts(pane, { gauche, droite }) {
  const ouverts = dernier.onglets.filter((o) => o.adresse && o.id !== gauche && o.id !== droite), liste = pane.querySelector("ul");
  const cle = JSON.stringify(ouverts.map((o) => [o.id, o.titre, image(o)]));
  if (liste.dataset.cle === cle) return; // ne pas perdre le clic en cours
  liste.dataset.cle = cle;
  pane.querySelector("h3").hidden = !ouverts.length;
  const vide = Number(pane.dataset.cle.split(" ")[0]), reste = vide === gauche ? droite : gauche;
  liste.replaceChildren(...ouverts.map((o) => {
    const li = element("li", ""), b = element("button", "b"), fav = element("span", "fav");
    fav.setAttribute("aria-hidden", "true");
    dessinerIcone(fav, o);
    b.append(fav, element("span", "", o.titre || o.adresse));
    b.onclick = () => envoyer("accoler", { id: reste, avec: o.id });
    li.append(b);
    return li;
  }));
}
for (const pane of [paneGauche, paneDroite]) pane.onmousedown = () => {
  const id = Number(pane.dataset.cle.split(" ")[0]);
  if (id !== dernier.actif) envoyer("activer", { id });
};
// La séparation : les sites suivent, une fois par image au plus.
let tire = false, prevu = 0;
function partager(part) {
  paneGauche.style.flexGrow = part;
  paneDroite.style.flexGrow = 1 - part;
  $("sep").setAttribute("aria-valuenow", Math.round(part * 100));
}
function changerPart(part) {
  part = Math.min(0.75, Math.max(0.25, Math.abs(part - 0.5) < 0.02 ? 0.5 : part));
  partager(part);
  cancelAnimationFrame(prevu);
  prevu = requestAnimationFrame(() => envoyer("partager", { part }));
}
$("sep").onpointerdown = (e) => { if (e.button === 0) { tire = true; $("sep").setPointerCapture(e.pointerId); } };
$("sep").onpointermove = (e) => {
  if (!tire) return;
  const g = paneGauche.getBoundingClientRect().left, d = paneDroite.getBoundingClientRect().right, s = $("sep").offsetWidth;
  changerPart((e.clientX - g - s / 2) / (d - g - s));
};
$("sep").onlostpointercapture = () => { tire = false; };
$("sep").ondblclick = () => changerPart(0.5);
$("sep").onkeydown = (e) => {
  const part = { ArrowLeft: dernier.duo.part - 0.05, ArrowRight: dernier.duo.part + 0.05, Enter: 0.5 }[e.key];
  if (part) changerPart(part);
};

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
    const p = paireDe(o.id), aide = [texte, p && T.coteACote, o.veille && T.enVeille].filter(Boolean).join("\n");
    dessinerIcone(titre.firstChild, o);
    if (titre.title !== aide) {
      titre.title = aide;
      titre.lastChild.textContent = texte;
      fermer.setAttribute("aria-label", `${T.fermer} : ${texte}`);
    }
    li.classList.toggle("charge", o.charge);
    li.classList.toggle("veille", o.veille);
    li.classList.toggle("pg", p?.gauche === o.id);
    li.classList.toggle("pd", p?.droite === o.id);
    if (g) li.dataset.c = g.couleur; else delete li.dataset.c;
    li.hidden = !!g?.plie && o.id !== actif && !(p && (p.gauche === actif || p.droite === actif)); // ce qui est affiché reste visible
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
  document.body.classList.toggle("sans-rail", !etat.reglages.rail);
  afficherReglages(etat.reglages);
  const accueil = o.adresse === "" && !etat.duo;
  document.body.classList.toggle("cote", cote);
  document.body.classList.toggle("site", !!o.adresse && !o.erreur);
  document.body.classList.toggle("agrandie", etat.agrandie);
  nommer("agrandir", etat.agrandie ? "restaurer" : "agrandir");
  $("nom").textContent = o.titre || o.adresse || T.accueil;
  $("logo-barre").hidden = o.adresse !== "";
  afficherEtoile();
  afficherBlocage(etat, o);
  afficherEspaces(etat);
  afficherVolet(etat, o);
  afficherDuo(etat);
  $("adresse").placeholder = o.adresse === "" ? T.accueil : T.saisir;
  afficherOnglets(onglets, actif);
  afficherAdresse(o.id, o.erreur?.adresse ?? o.adresse);
  $("precedent").disabled = !o.retour;
  $("suivant").disabled = !o.avance;
  $("recharger").disabled = !o.adresse;
  // En quittant l'accueil, son fond reste jusqu'à ce que le site ait quelque chose à montrer.
  const reste = !accueil && !etat.duo && etat.attend && o.id === accueilMontre && !$("accueil").hidden;
  const arrivee = accueil && ($("accueil").hidden || o.id !== accueilMontre || $("accueil").classList.contains("part"));
  accueilMontre = o.id;
  $("accueil").hidden = !accueil && !reste;
  $("accueil").classList.toggle("part", reste);
  $("voile").hidden = !etat.attend || !!etat.duo;
  if (!etat.attend) $("voile").style.backgroundColor = "";
  if (arrivee) {
    arriver(o.id, onglets.map((o) => o.id));
    viserAdresse(); // au démarrage, la demande arrive avant l'accueil
  }
  $("erreur").hidden = !o.erreur || !!etat.duo;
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
let sortie = 0;
function afficherVolet({ volet: nom, enCours, prevenue }, o) {
  $("telechargements").classList.toggle("actif", enCours > 0);
  $("m-imprimer").disabled = !o.adresse || !!o.erreur;
  $("avis").hidden = !prevenue || !enCours;
  if (nom === volet) return;
  const ouvert = !!volet, v = $("volet");
  volet = nom;
  fermerBulle();
  document.body.classList.toggle("avec-volet", !!nom);
  for (const b of document.querySelectorAll("[data-volet]")) b.setAttribute("aria-pressed", b.dataset.volet === nom);
  clearTimeout(sortie);
  v.inert = !nom;
  v.classList.toggle("sort", !nom);
  // Un site découvre et recouvre le volet en glissant : lui ne bouge pas.
  if (!nom || !ouvert) v.classList.toggle("dessous", (dernier.duo ? [dernier.duo.gauche, dernier.duo.droite] : [o.id]).every((id) => onglet(id).adresse && !onglet(id).erreur));
  if (!nom) {
    sortie = setTimeout(() => {
      v.hidden = true;
      for (const s of v.querySelectorAll("section")) s.hidden = true;
    }, calme.matches ? 0 : 260);
    return;
  }
  v.hidden = false;
  for (const s of v.querySelectorAll("section")) s.hidden = s.dataset.nom !== nom;
  $("volet-titre").textContent = nom === "menu" ? T.menu : T[`${nom}Court`];
  if (nom === "espaces") dessinerEspaces(aSupprimer = null);
  if (nom === "profil") dessinerVignettes();
  if (nom === "apropos") $("version").textContent = T.version(dernier.version, /Edg\/(\d+)/.exec(navigator.userAgent)?.[1]);
  if (nom !== "favoris") aRenommer = null;
  if (nom === "historique") {
    $("chercher").value = "";
    confirmation(false);
    chercherVisites();
  }
  ({ menu: $("m-nouveau"), historique: $("chercher"), telechargements: $("volet-fermer"), espaces: $("volet-fermer"), favoris: $("volet-fermer"), reglages: $("volet-fermer"), apropos: $("volet-fermer"), profil: $("volet-fermer") })[nom].focus();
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
  $("espace").children[1].textContent = nom;
  $("espace").setAttribute("aria-label", `${nom}. ${T.espaceEtFavoris}`);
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

// ---- Favoris.
let favoris = [];

function afficherEtoile() {
  const o = dernier?.onglets.find((o) => o.id === dernier.actif);
  const mis = favoris.some((f) => f.adresse === o?.adresse);
  $("etoile").hidden = !o?.adresse || !!o.erreur;
  $("etoile").setAttribute("aria-pressed", mis);
  nommer("etoile", mis ? "oterFavori" : "ajouterFavori");
}

let dossiers = [], aRenommer = null; // l'adresse d'un favori, ou le numéro d'un dossier
const plies = new Set();
const nomDossier = (d) => d.nom || T.nouveauDossier;
const contenuDe = (id) => favoris.filter((f) => (f.dossier ?? null) === id);
const court = (texte) => texte.length > 50 ? `${texte.slice(0, 49)}…` : texte;
function afficherFavoris(contenu) {
  ({ favoris, dossiers } = contenu);
  afficherEtoile();
  dessinerFavoris();
  dessinerRaccourcis();
}

// Ce qui se passe quand on choisit un favori : revenir à son onglet s'il est ouvert, sans perdre la page affichée.
function commandeFavori(f) {
  const deja = dernier.onglets.find((o) => o.adresse.startsWith(f.adresse));
  if (deja) return { action: "activer", id: deja.id };
  const accueil = !dernier.onglets.find((o) => o.id === dernier.actif).adresse;
  return accueil ? { action: "naviguer", texte: f.adresse } : { action: "ouvrirACote", adresse: f.adresse };
}
const executer = ({ action, ...reste }) => envoyer(action, reste);

// ---- Les menus : le bouton de l'espace, un dossier, un favori.
const ligneFavori = (f) => ({ texte: court(f.titre), commande: commandeFavori(f) });
function choixDossier(d) {
  const dedans = contenuDe(d.id);
  return dedans.length ? dedans.map(ligneFavori) : [{ texte: T.dossierVide }];
}
function choixEspace() {
  const rapides = contenuDe(null).filter((f) => f.montre);
  return [
    { texte: T.espacesCourt }, ...espaces.map((e) => ({ texte: nomDe(e), coche: e.id === espace, commande: { action: "changerEspace", id: e.id } })), TRAIT,
    { texte: T.favorisCourt }, ...dossiers.map((d) => ({ texte: nomDossier(d), sous: choixDossier(d) })), ...rapides.slice(0, 25).map(ligneFavori),
    { texte: T.tousFavoris, commande: { action: "volet", nom: "favoris" } }, TRAIT,
    { texte: T.gererEspaces, commande: { action: "volet", nom: "espaces" } },
  ];
}
function choixFavori(f) {
  const vers = (id, texte) => ({ texte, coche: (f.dossier ?? null) === id, commande: { action: "rangerFavori", adresse: f.adresse, dossier: id } });
  return [
    { texte: T.renommer, commande: { action: "nommerFavori", adresse: f.adresse } },
    { texte: T.deplacerVers, sous: [vers(null, T.sansDossier), ...dossiers.map((d) => vers(d.id, nomDossier(d))), TRAIT, { texte: T.nouveauDossier, commande: { action: "creerDossier", adresse: f.adresse } }] },
    // Dans un dossier, il est déjà dans le menu avec lui.
    ...(f.dossier ? [] : [{ texte: T.accesRapide, coche: f.montre, commande: { action: "montrerFavori", adresse: f.adresse, montre: !f.montre } }]),
    TRAIT, { texte: T.retirer, commande: { action: "retirerFavori", adresse: f.adresse } },
  ];
}
function choixDuDossier(d) {
  return [{ texte: T.renommer, commande: { action: "nommerDossier", id: d.id } }, { texte: T.supprimerDossier, commande: { action: "supprimerDossier", id: d.id } }];
}
function menuSous(bouton, choix) {
  const r = bouton.getBoundingClientRect();
  envoyer("menu", { x: r.left, y: r.bottom + 4, choix });
}
$("espace").onclick = () => menuSous($("espace"), choixEspace());

// ---- Le volet des favoris : les dossiers, puis le reste.
function nommerFavori(adresse) { renommer(adresse); }
function nommerDossier(id) { renommer(id); }
function renommer(quoi) {
  aRenommer = quoi;
  dessinerFavoris();
  const champ = $("liste-favoris").querySelector("input.nom");
  champ?.focus();
  champ?.select();
}
function champNom(valeur, aide, action) {
  const champ = element("input", "nom");
  [champ.value, champ.maxLength] = [valeur, 200];
  champ.setAttribute("aria-label", aide);
  let fini = false;
  const finir = (garder) => {
    if (fini) return;
    fini = true;
    aRenommer = null;
    if (garder && champ.value.trim() && champ.value !== valeur) action(champ.value);
    dessinerFavoris();
  };
  champ.onkeydown = (e) => {
    if (e.key === "Enter") finir(true);
    if (e.key === "Escape") { e.stopPropagation(); finir(false); } // le volet reste ouvert
  };
  champ.onblur = () => finir(true);
  return champ;
}
function autres(nom, choix) {
  const b = element("button", "autres-choix b", "⋯");
  b.title = T.autresChoix(nom);
  b.setAttribute("aria-label", b.title);
  b.onclick = () => menuSous(b, choix());
  return b;
}
function ligneDeFavori(f) {
  const li = element("li", `element favori${f.dossier ? " range" : ""}`);
  li.dataset.cle = f.adresse;
  if (aRenommer === f.adresse) {
    li.append(pastille(f), champNom(f.titre, T.nomFavori, (titre) => envoyer("renommerFavori", { adresse: f.adresse, titre })));
    return li;
  }
  const page = element("button", "page b");
  page.title = f.adresse;
  page.append(pastille(f), element("b", "", f.titre), element("small", "", hote(f)));
  auClic(page, f.adresse);
  li.append(page, autres(f.titre, () => choixFavori(f)));
  li.oncontextmenu = (e) => ouvrirMenu(e, choixFavori(f));
  li.draggable = true;
  li.ondragstart = (e) => { glisse = f; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", f.titre); li.classList.add("glisse"); };
  li.ondragend = () => { glisse = null; li.classList.remove("glisse"); viser(null); };
  return li;
}
const IMAGE_DOSSIER = "M4 7.5A1.5 1.5 0 0 1 5.5 6H10l2 2h6.5A1.5 1.5 0 0 1 20 9.5v7a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5z";
function imageDossier() {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  s.setAttribute("class", "i");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  p.setAttribute("d", IMAGE_DOSSIER);
  s.append(p);
  return s;
}
function lignesDeDossier(d) {
  const li = element("li", "element dossier"), dedans = contenuDe(d.id);
  li.dataset.cle = d.id;
  li.dataset.dossier = d.id;
  if (aRenommer === d.id) li.append(imageDossier(), champNom(nomDossier(d), T.nomDossier, (nom) => envoyer("renommerDossier", { id: d.id, nom })));
  else {
    const tete = element("button", "page b");
    tete.append(imageDossier(), element("b", "", nomDossier(d)), element("small", "", dedans.length));
    tete.setAttribute("aria-expanded", !plies.has(d.id));
    tete.onclick = () => { if (!plies.delete(d.id)) plies.add(d.id); dessinerFavoris(); };
    li.append(tete, autres(nomDossier(d), () => choixDuDossier(d)));
    li.oncontextmenu = (e) => ouvrirMenu(e, choixDuDossier(d));
  }
  return [li, ...(plies.has(d.id) ? [] : dedans.map(ligneDeFavori))];
}
function dessinerFavoris() {
  const zone = $("liste-favoris"), actif = document.activeElement, avant = zone.contains(actif) && actif.closest("li")?.dataset.cle, classe = actif?.classList[0];
  zone.replaceChildren(...dossiers.flatMap(lignesDeDossier), ...contenuDe(null).map(ligneDeFavori));
  if (!favoris.length && !dossiers.length) zone.append(element("li", "rien", T.aucunFavori));
  // Garder le clavier où il est : la liste est redessinée après chaque changement.
  if (avant) ([...zone.children].find((l) => l.dataset.cle === avant)?.querySelector(`.${classe}`) ?? $("volet-fermer")).focus();
}
// Glisser un favori sur un dossier l'y range ; ailleurs dans la liste, il en sort.
let glisse = null;
function viser(cible) {
  for (const l of $("liste-favoris").querySelectorAll(".visee")) l.classList.remove("visee");
  cible?.classList.add("visee");
}
const dossierSous = (e) => {
  const li = e.target.closest?.("li");
  return li?.dataset.dossier ? Number(li.dataset.dossier) : favoris.find((f) => f.adresse === li?.dataset.cle)?.dossier ?? null;
};
$("liste-favoris").ondragover = (e) => {
  if (!glisse) return;
  viser($("liste-favoris").querySelector(`[data-dossier="${dossierSous(e)}"]`));
};
$("liste-favoris").ondrop = (e) => {
  const vers = dossierSous(e);
  if (glisse && vers !== (glisse.dossier ?? null)) envoyer("rangerFavori", { adresse: glisse.adresse, dossier: vers });
};
$("nouveau-dossier").onclick = () => envoyer("creerDossier", { adresse: null });
$("ajouter-site").onsubmit = (e) => {
  e.preventDefault();
  const champ = e.target.elements[0];
  if (champ.value.trim()) envoyer("ajouterFavori", { texte: champ.value });
  champ.value = "";
};

// ---- La barre de gauche, si elle est affichée : les dossiers et les favoris en accès rapide.
function dessinerRaccourcis() {
  const carre = (nom, dessin, action, classe = "") => {
    const li = element("li", ""), b = element("button", `carre b${classe}`);
    b.title = nom;
    b.setAttribute("aria-label", nom);
    b.append(dessin);
    b.onclick = () => action(b);
    li.append(b);
    return li;
  };
  $("racc").replaceChildren(
    ...dossiers.map((d) => carre(nomDossier(d), imageDossier(), (b) => menuSous(b, choixDossier(d)), " rangement")),
    ...contenuDe(null).filter((f) => f.montre).map((f) => carre(f.titre, pastille(f), () => executer(commandeFavori(f)))),
    carre(T.tousFavoris, "+", () => envoyer("volet", { nom: "favoris" }), " plus"));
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

$("etoile").onclick = () => envoyer("basculerFavori");

function nommer(id, texte) {
  $(id).title = T[texte];
  $(id).setAttribute("aria-label", T[texte]);
}

// Sur l'accueil, le grand champ ; ailleurs, la barre.
function viserAdresse() {
  if (!profil?.fait) return $("b-nom").focus();
  const actif = dernier?.onglets.find((o) => o.id === dernier.actif);
  const champ = actif?.adresse !== "" ? $("adresse") : document.querySelector(".pane.ici .choix input") ?? $("recherche").elements[0];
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
// ---- À propos.
for (const [cle, nom, licence, adresse] of [
  ["adblock", "Brave adblock-rust", "MPL 2.0", "https://github.com/brave/adblock-rust"],
  ["listes", "EasyList, EasyPrivacy, Liste FR", "GPL / CC BY-SA", "https://easylist.to/"],
  ["webview2", "Microsoft Edge WebView2", "Microsoft", "https://developer.microsoft.com/microsoft-edge/webview2/"],
  ["tauri", "tao, wry", "MIT / Apache 2.0", "https://tauri.app/"],
  ["meteo", "Open-Meteo, GeoNames", "CC BY 4.0", "https://open-meteo.com/"],
  ["outfit", "Outfit", "OFL 1.1", "https://github.com/Outfitio/Outfit-Fonts"],
  ["mono", "JetBrains Mono", "OFL 1.1", "https://github.com/JetBrains/JetBrainsMono"],
]) {
  const li = element("li", "element"), page = element("button", "page b");
  page.title = adresse;
  page.append(element("b", "", nom), element("small", "", T.merci[cle]), element("small", "", licence));
  page.onclick = () => envoyer("ouvrirACote", { adresse });
  li.append(page);
  $("merci").append(li);
}
$("m-apropos").onclick = () => envoyer("volet", { nom: "apropos" });
$("licences").onclick = async () => {
  const texte = $("texte-licences"), ouvrir = texte.hidden;
  if (ouvrir && !texte.textContent) texte.textContent = await (await fetch("licences.txt")).text();
  texte.hidden = !ouvrir;
  $("licences").setAttribute("aria-expanded", ouvrir);
  if (ouvrir) $("licences").scrollIntoView({ block: "start", behavior: calme.matches ? "auto" : "smooth" });
};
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
  if (champ.value.trim()) {
    partir();
    envoyer("naviguer", { texte: champ.value });
  }
  champ.value = "";
};
// ---- De l'accueil au site : la recherche monte prendre la place de l'adresse.
let vol = null;
function partir() {
  $("accueil").classList.add("part");
  if (calme.matches) return;
  const depart = $("recherche"), de = depart.getBoundingClientRect(), vers = $("barre").getBoundingClientRect(), v = element("div", "vol");
  v.append(depart.querySelector("svg").cloneNode(true), element("span", "", depart.elements[0].value));
  const place = (r) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  document.body.append(v);
  document.body.classList.add("vole");
  const a = v.animate([
    { ...place(de), borderRadius: "30px", paddingLeft: "21px", fontSize: "17px", backgroundColor: "var(--carte)", borderColor: "var(--miel)" },
    { ...place(vers), borderRadius: "9px", paddingLeft: "9px", fontSize: "14px", backgroundColor: "var(--champ)", borderColor: "var(--trait)" },
  ], { duration: 420, easing: "cubic-bezier(0.3, 0, 0.1, 1)", fill: "forwards" });
  vol = a;
  a.onfinish = () => {
    if (vol === a) { vol = null; document.body.classList.remove("vole"); }
    v.animate({ opacity: 0 }, { duration: 140, fill: "forwards" }).onfinish = () => v.remove();
  };
}
// Appelée par le navigateur quand le site a dessiné : le fond glisse vers sa couleur, puis il passe devant.
function decouvrir(id, couleur) {
  const montrer = () => envoyer("montrerSite", { id });
  const { duo } = dernier ?? {}, zone = !duo ? $("voile") : duo.gauche === id ? paneGauche : paneDroite;
  if (calme.matches || !duo && dernier?.actif !== id) return montrer();
  zone.style.backgroundColor = couleur;
  setTimeout(montrer, Math.max(200, vol ? 420 - vol.currentTime : 0));
}
$("adresse").onfocus = () => $("adresse").select();
$("adresse").onkeydown = (e) => {
  if (e.key === "Escape") { $("adresse").value = montre.adresse; $("adresse").select(); }
};
// Un fichier lâché ici ne doit pas remplacer l'interface.
for (const nom of ["dragover", "drop"]) addEventListener(nom, (e) => e.preventDefault());
