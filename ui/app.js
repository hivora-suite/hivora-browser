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
  li.onanimationend = (e) => { if (e.target === li) { li.style.animation = "none"; mesurerRangee(); } }; // changer de place n'est pas arriver
  const cote = element("button", "media cote-fixe b");
  cote.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.500" width="16" height="13" rx="2.500"/><path d="M12 5.500v13"/><rect class="plein" x="4" y="5.500" width="8" height="13" rx="2"/></svg>`;
  cote.title = T.liberer;
  cote.setAttribute("aria-label", T.liberer);
  cote.onclick = () => envoyer("liberer");
  const pause = element("button", "media pause b"), son = element("button", "media son b");
  pause.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path class="arreter" d="M9 6v12M15 6v12"/><path class="lire" d="M8.500 5.500v13l10-6.500z"/></svg>`;
  son.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.500v5h3.500l4.500 4v-13l-4.500 4z"/><path class="ondes" d="M15.500 9a4.500 4.500 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/><path class="croix" d="M16 9.500l5 5m0-5l-5 5"/></svg>`;
  pause.onclick = () => envoyer("mettreEnPause", { id });
  son.onclick = () => envoyer("couperSon", { id });
  li.append(titre, cote, pause, son, fermer);
  deplacable(li, () => ({ ids: avecPaires(choisis.has(id) ? [...choisis] : [id]) }));
  return li;
}

// ---- Plusieurs onglets à la fois : Maj+clic pour une suite, Ctrl+clic un par un.
const choisis = new Set();
let ancre = 0, bout = 0, rangement = ""; // le premier et le dernier cliqués avec Maj
const visibles = () => [...document.querySelectorAll("#onglets li[data-id]:not([hidden])")].map((li) => Number(li.dataset.id));
function choisirJusqua(id) {
  const ids = visibles();
  const depuis = choisis.size && ids.includes(ancre) ? ancre : dernier.actif;
  const [a, b] = [ids.indexOf(depuis), ids.indexOf(id)].sort((x, y) => x - y);
  choisis.clear();
  for (const i of ids.slice(a, b + 1)) choisis.add(i);
  [ancre, bout] = [depuis, id];
  marquerChoisis();
}
function choisirAussi(id) {
  if (!choisis.size) choisis.add(dernier.actif);
  if (!choisis.delete(id)) choisis.add(id);
  [ancre, bout] = [id, 0];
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

// ---- Groupes. Les menus sont dans `panneaux.js`.
let aNommer = 0;
const nomGroupe = (g) => g.nom || T.groupe;
const TRAIT = {};
function lignesFermer(ids) {
  const autres = dernier.onglets.map((o) => o.id).filter((id) => !ids.includes(id));
  return [TRAIT, { texte: ids.length > 1 ? T.fermerCes(ids.length) : T.fermer, commande: { action: "fermerOnglets", ids } },
    ...(autres.length ? [{ texte: T.fermerAutres(autres.length), commande: { action: "fermerOnglets", ids: autres } }] : []),
    ...(dernier.aRouvrir ? [{ texte: T.rouvrir(dernier.aRouvrir), commande: { action: "rouvrir" } }] : [])];
}
/** Pour un seul onglet, s'il joue quelque chose. */
function lignesMedia(ids) {
  const o = ids.length === 1 && onglet(ids[0]);
  if (!o || !(o.son || o.pause || o.muet)) return [];
  return [...(o.son || o.pause ? [{ texte: o.pause ? T.reprendre : T.mettreEnPause, commande: { action: "mettreEnPause", id: o.id } }] : []),
    { texte: o.muet ? T.remettreSon : T.couperSon, commande: { action: "couperSon", id: o.id } }, TRAIT];
}
function choixOnglets(ids) {
  const media = lignesMedia(ids);
  const fermer = lignesFermer(ids); // ceux-là seulement, pas celui d'à côté dans la vue scindée
  const duo = choixDuo(ids), deux = ids.length === 2 ? ids : ids.includes(ancre) && ids.includes(bout) ? [ancre, bout] : [];
  // Avec Maj, ceux d'entre les deux sont pris aussi : ce sont le premier et le dernier cliqués qui s'échangent.
  if (deux.length && deux.some(paireDe) && paireDe(deux[0]) !== paireDe(deux[1])) {
    const nom = (id) => { const o = onglet(id), n = o.titre || o.adresse || T.accueil; return n.length > 18 ? `${n.slice(0, 17).trim()}…` : n; };
    if (ids.length > 2) duo.length = 0; // « deux au plus » n'aide pas ici
    duo.push({ texte: T.permuter(...deux.map(nom)), commande: { action: "permuter", a: deux[0], b: deux[1] } });
  }
  ids = dernier.onglets.map((o) => o.id).filter((id) => { const p = paireDe(id); return ids.includes(id) || p && (ids.includes(p.gauche) || ids.includes(p.droite)); });
  const de = (id) => dernier.onglets.find((o) => o.id === id)?.groupe;
  const choix = [...media, { texte: T.nouveauGroupe(ids.length), commande: { action: "grouper", ids, groupe: null } }, ...duo];
  for (const g of dernier.groupes) {
    if (!ids.every((id) => de(id) === g.id)) choix.push({ texte: T.versGroupe(nomGroupe(g)), commande: { action: "grouper", ids, groupe: g.id } });
  }
  if (dernier.onglets.some((o) => !o.repos && !ids.includes(o.id))) choix.push(TRAIT, { texte: T.mettreAuRepos, commande: { action: "reposer", ids, repos: true } });
  if (ids.some(de)) choix.push(TRAIT, { texte: T.sortirGroupe, commande: { action: "degrouper", ids } });
  choix.push(...fermer);
  return choix;
}
function choixGroupe(g) {
  const dedans = dernier.onglets.filter((o) => o.groupe === g.id), ids = dedans.map((o) => o.id);
  return [
    { texte: T.renommer, commande: { action: "nommerGroupe", id: g.id } },
    ...(dedans.some((o) => o.adresse && !o.veille) ? [{ texte: T.endormirGroupe, commande: { action: "endormirGroupe", id: g.id, oui: true } }] : []),
    ...(dedans.some((o) => o.veille) ? [{ texte: T.reveillerGroupe, commande: { action: "endormirGroupe", id: g.id, oui: false } }] : []), TRAIT,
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
  const [a, b] = ids, { actif, scindable, fixe } = dernier;
  if (fixe && b) return [];
  if (fixe?.id === a) return [{ texte: T.echanger, commande: { action: "echanger", id: a } }, { texte: T.liberer, commande: { action: "liberer" } }];
  const figer = b ? [] : [[T.figerGauche, true], [T.figerDroite, false]].map(([texte, gauche]) => ({ texte, ...(scindable && { commande: { action: "figer", id: a, gauche } }) }));
  if (fixe) return figer;
  if (paireDe(a) && (!b || paireDe(a) === paireDe(b))) return [...lignesPaire(a), ...figer];
  const [texte, id, avec] = b ? [T.scinderCesDeux, a, b] : a === actif ? [T.scinder, a, null] : [T.scinderAvec, actif, a];
  return [{ texte, ...(scindable && { commande: { action: "accoler", id, avec } }) }, ...figer];
}
const [paneGauche, paneDroite] = document.querySelectorAll(".pane");
function afficherDuo({ duo, actif, attentes, volet }) {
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
  li.onanimationend = (e) => { if (e.target === li) li.style.animation = "none"; };
  li.append(b);
  deplacable(li, () => ({ ids: dernier.onglets.filter((o) => o.groupe === id).map((o) => o.id), entier: id }));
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

// Le garde en vue pendant qu'il grandit.
function montrerOnglet(li) {
  li.scrollIntoView({ block: "nearest", inline: "nearest" });
  mesurerRangee();
  if (li.isConnected && li.getAnimations().some((a) => a.animationName?.startsWith("grandir"))) requestAnimationFrame(() => montrerOnglet(li));
}
function afficherOnglets(onglets, actif) {
  const liste = $("onglets");
  const range = JSON.stringify([actif, onglets.map((o) => [o.id, o.groupe, o.repos])]);
  if (range !== rangement) abandonner?.(); // un onglet s'est ouvert ou fermé pendant qu'on en déplaçait un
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
  // Ceux qui restent glissent pour combler la place d'un onglet parti.
  const leves = onglets.filter((o) => !o.repos), la = new Set(leves.map((o) => String(o.id)));
  if (!poses && [...liste.children].some((li) => li.dataset.id && !la.has(li.dataset.id))) poses = { ou: new Map([...liste.children].map((l) => [l, l.getBoundingClientRect()])), effacer() {} };
  let ouvert = null;
  for (const o of leves) {
    const g = o.groupe && dernier.groupes.find((g) => g.id === o.groupe);
    if (g && ouvert !== g.id) {
      const tete = avant.get(`g${g.id}`) ?? creerEtiquette(g.id);
      dessinerEtiquette(tete, g, onglets.filter((x) => x.groupe === g.id).length);
      poser(tete);
    }
    ouvert = o.groupe;
    const li = avant.get(String(o.id)) ?? creerOnglet(o.id);
    const [titre, cote, pause, son, fermer] = li.children;
    const texte = o.titre || o.adresse || T.accueil;
    const p = paireDe(o.id), aide = [texte, p && T.coteACote, o.veille && T.enVeille].filter(Boolean).join("\n");
    dessinerIcone(titre.firstChild, o);
    if (titre.title !== aide) {
      titre.title = aide;
      titre.lastChild.textContent = texte;
      fermer.setAttribute("aria-label", `${T.fermer} : ${texte}`);
    }
    const fixe = dernier.fixe?.id === o.id;
    cote.hidden = !fixe;
    cote.classList.toggle("droite", fixe && !dernier.fixe.gauche);
    pause.hidden = !o.son && !o.pause;
    son.hidden = !o.son && !o.pause && !o.muet;
    li.classList.toggle("en-pause", o.pause);
    li.classList.toggle("muet", o.muet);
    for (const [b, mot] of [[pause, o.pause ? T.reprendre : T.mettreEnPause], [son, o.muet ? T.remettreSon : T.couperSon]]) {
      if (b.title !== mot) { b.title = mot; b.setAttribute("aria-label", mot); }
    }
    li.classList.toggle("charge", o.charge);
    li.classList.toggle("veille", o.veille);
    li.classList.toggle("pg", p?.gauche === o.id);
    li.classList.toggle("pd", p?.droite === o.id);
    if (g) li.dataset.c = g.couleur; else delete li.dataset.c;
    li.hidden = !!g?.plie && o.id !== actif && !fixe && !(p && (p.gauche === actif || p.droite === actif)); // ce qui est affiché reste visible
    poser(li);
    if (o.id !== actif) titre.removeAttribute("aria-current");
    else if (!titre.hasAttribute("aria-current")) {
      titre.setAttribute("aria-current", "page");
      montrerOnglet(li);
    }
  }
  for (const [quoi, li] of avant) {
    li.remove();
    if (!onglet(Number(quoi))) icones.delete(Number(quoi));
  }
  marquerChoisis();
  reposer();
  mesurerRangee();
}

// ---- Trop d'onglets pour la largeur : des flèches, une réglette et la molette pour s'y déplacer.
const rangee = $("onglets"), zoneOnglets = rangee.parentElement, reglette = $("reglette");
function mesurerRangee() {
  // Sans les flèches, et sans compter un onglet qui glisse vers sa place : sinon elles iraient et viendraient sans fin.
  const lis = [...rangee.children].filter((li) => !li.hidden), fin = lis.at(-1);
  const large = fin ? fin.offsetLeft + fin.offsetWidth - lis[0].offsetLeft : 0;
  const deborde = !cote && large > zoneOnglets.clientWidth - $("nouveau").offsetWidth - 62; // marges 60, écart 3, arrondi
  zoneOnglets.classList.toggle("deborde", deborde);
  const { scrollWidth: tout, clientWidth: vu, scrollLeft: x } = rangee;
  if (!deborde) return;
  $("vers-gauche").disabled = x < 1;
  $("vers-droite").disabled = x > tout - vu - 1;
  [reglette.style.left, reglette.style.width] = [`${rangee.offsetLeft}px`, `${vu}px`];
  [reglette.firstChild.style.left, reglette.firstChild.style.width] = [`${x / tout * 100}%`, `${vu / tout * 100}%`];
}
rangee.onscroll = mesurerRangee;
new ResizeObserver(mesurerRangee).observe(zoneOnglets);
let vise = null; // où va le défilement en cours : deux clics rapides s'ajoutent
rangee.onscrollend = () => { vise = null; };
for (const [id, sens] of [["vers-gauche", -1], ["vers-droite", 1]]) $(id).onclick = () => {
  const ou = Math.max(0, Math.min((vise ?? rangee.scrollLeft) + sens * rangee.clientWidth * 0.7, rangee.scrollWidth - rangee.clientWidth));
  if (Math.abs(ou - rangee.scrollLeft) < 1) return;
  vise = ou;
  rangee.scrollTo({ left: ou, behavior: calme.matches ? "auto" : "smooth" });
};
for (const liste of [rangee, $("au-repos")]) liste.addEventListener("wheel", (e) => {
  if (cote || e.ctrlKey || liste.scrollWidth <= liste.clientWidth) return;
  e.preventDefault();
  liste.scrollLeft += (e.deltaY || e.deltaX) * (e.deltaMode ? 30 : 1);
}, { passive: false });
reglette.onpointerdown = (e) => {
  if (e.button) return;
  const r = reglette.getBoundingClientRect(), curseur = reglette.firstChild.getBoundingClientRect();
  const prise = e.clientX >= curseur.left && e.clientX <= curseur.right ? e.clientX - curseur.left : curseur.width / 2;
  const aller = (e) => { rangee.scrollLeft = (e.clientX - prise - r.left) / r.width * rangee.scrollWidth; };
  reglette.setPointerCapture(e.pointerId);
  reglette.onpointermove = aller;
  reglette.onlostpointercapture = () => { reglette.onpointermove = null; };
  aller(e);
};

// ---- La ligne de repos : les onglets pas regardés depuis une heure, en petit. Un clic les remonte et les ouvre.
const duree = (s) => s < 60 ? "" : s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h` : T.jours(Math.floor(s / 86400));
function creerAuRepos(id) {
  const li = element("li", ""), b = element("button", "");
  li.dataset.repos = id;
  b.append(element("span", "fav"), element("b", ""), element("small", ""));
  b.firstChild.setAttribute("aria-hidden", "true");
  b.onclick = () => envoyer("activer", { id });
  li.onauxclick = (e) => { if (e.button === 1) envoyer("fermer", { id }); };
  li.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
  li.oncontextmenu = (e) => ouvrirMenu(e, [...lignesMedia([id]), { texte: T.remonter, commande: { action: "reposer", ids: [id], repos: false } }, ...lignesFermer([id])]);
  glissable(li, () => onglet(id), (e) => e?.closest(".z-onglets") && { e: document.querySelector(".z-onglets") }, () => envoyer("reposer", { ids: [id], repos: false }));
  li.append(b);
  return li;
}
function afficherRepos(repos) {
  const liste = $("au-repos"), avant = new Map([...liste.children].map((li) => [Number(li.dataset.repos), li])), ici = Date.now() / 1000;
  $("repos").hidden = !repos.length;
  document.body.classList.toggle("avec-repos", repos.length > 0);
  const lis = repos.sort((a, b) => b.vu - a.vu).map((o) => {
    const li = avant.get(o.id) ?? creerAuRepos(o.id), [fav, nom, temps] = li.firstChild.children, texte = o.titre || o.adresse || T.accueil, d = duree(ici - o.vu);
    dessinerIcone(fav, o);
    nom.textContent = texte;
    temps.textContent = d;
    li.firstChild.title = [texte, d && T.pasVuDepuis(d)].filter(Boolean).join("\n");
    const g = dernier.groupes.find((g) => g.id === o.groupe);
    if (g) li.dataset.c = g.couleur; else delete li.dataset.c;
    return li;
  });
  if (lis.length !== liste.children.length || lis.some((li, i) => li !== liste.children[i])) liste.replaceChildren(...lis);
}

// ---- Déplacer des onglets, en haut ou dans la colonne : ils suivent la souris, les autres se poussent.
const avecPaires = (ids) => dernier.onglets.map((o) => o.id).filter((id) => { const p = paireDe(id); return ids.includes(id) || (p && ids.includes(p.gauche === id ? p.droite : p.gauche)); });
let abandonner = null, poses = null; // de quoi arrêter le geste ; où étaient les onglets en les lâchant
function deplacable(li, choisir) {
  let g = null;
  gesteSouris(li, {
    debut(x, y, arreter) {
      const { ids, entier } = choisir(), liste = $("onglets"), axe = cote ? ["top", "height", "scrollTop"] : ["left", "width", "scrollLeft"];
      const tous = [...liste.children].filter((l) => !l.hidden).map((l) => {
        const r = l.getBoundingClientRect(), id = Number(l.dataset.id) || null, groupe = l.dataset.groupe ? Number(l.dataset.groupe) : null;
        return { l, id, tete: groupe, debut: r[axe[0]] + liste[axe[2]], taille: r[axe[1]] + 4, pris: id ? ids.includes(id) : groupe === entier && !!entier };
      });
      const pris = tous.filter((t) => t.pris), autres = tous.filter((t) => !t.pris);
      if (!autres.some((t) => t.id)) return false; // rien à côté de quoi le mettre
      const saisi = tous.find((t) => t.l === li), avant = pris.slice(0, pris.indexOf(saisi)).reduce((n, t) => n + t.taille, 0);
      g = { ids, entier, liste, axe, pris, autres, x0: tous[0].debut, prise: (cote ? y : x) + liste[axe[2]] - saisi.debut + avant, large: pris.reduce((n, t) => n + t.taille, 0), couleur: li.dataset.c };
      // Où commencerait chaque autre onglet, sans ceux qu'on déplace.
      let ou = g.x0;
      for (const t of autres) { t.sans = ou; ou += t.taille; }
      g.bout = ou;
      liste.classList.add("range");
      for (const t of pris) t.l.classList.add("pris");
      abandonner = arreter;
    },
    bouger(x, y) {
      // Vers la ligne de repos, ou l'endroit où elle s'ouvrirait. Il en reste toujours un dans la rangée.
      const r = $("repos"), z = document.querySelector(".z-onglets").getBoundingClientRect();
      const bas = dernier.onglets.some((o) => o.repos) ? r.getBoundingClientRect().top : cote ? z.bottom - 34 : z.bottom;
      g.repose = !g.entier && y > bas + 4 && x < z.right && g.autres.some((t) => t.id);
      r.classList.toggle("visee", g.repose);
      r.dataset.depot = T.mettreAuRepos;
      const { autres, liste, axe } = g, bord = liste.getBoundingClientRect(), ici = cote ? y : x;
      if (ici < bord[axe[0]] + 24) liste[axe[2]] -= 14; else if (ici > bord[axe[0]] + bord[axe[1]] - 24) liste[axe[2]] += 14;
      const tete = Math.max(g.x0 - 6, Math.min(ici + liste[axe[2]] - g.prise, g.bout + 24));
      const debutDe = (k) => autres[k]?.sans ?? g.bout, groupe = (t) => t?.id ? onglet(t.id)?.groupe ?? null : null;
      const ouvert = (t) => t?.tete ? (dernier.groupes.find((x) => x.id === t.tete)?.plie ? null : t.tete) : groupe(t);
      let mieux = null;
      for (let k = 0; k <= autres.length; k++) {
        const [a, b] = [autres[k - 1], autres[k]], dedans = ouvert(a) && ouvert(a) === groupe(b);
        if ((g.entier && (dedans || (a?.tete && groupe(b) === a.tete))) || (a?.id && b?.id && paireDe(a.id)?.droite === b.id)) continue;
        const loin = Math.abs(tete - debutDe(k));
        // Au bout d'un groupe : dedans tant qu'on ne dépasse pas.
        if (!mieux || loin < mieux.loin) mieux = { k, loin, groupe: g.entier ?? (dedans ? ouvert(a) : tete < debutDe(k) + 8 ? ouvert(a) : null) };
      }
      g.vers = mieux;
      const bouge = (t, vers) => { t.l.style.transform = `translate${cote ? "Y" : "X"}(${vers - t.debut}px)`; };
      autres.forEach((t, i) => bouge(t, t.sans + (i >= mieux.k ? g.large : 0)));
      let ou = tete;
      const c = dernier.groupes.find((x) => x.id === mieux.groupe)?.couleur;
      for (const t of g.pris) {
        bouge(t, ou);
        ou += t.taille;
        if (t.id) { if (c) t.l.dataset.c = c; else delete t.l.dataset.c; }
      }
    },
    finir(lache) {
      const { liste, ids, vers, autres, pris, repose } = g;
      abandonner = null;
      $("repos").classList.remove("visee");
      // Rien ne bouge avant la réponse de Rust : `reposer` part de là.
      poses = { ou: new Map([...liste.children].map((l) => [l, l.getBoundingClientRect()])), effacer() {
        liste.classList.remove("range");
        for (const t of [...autres, ...pris]) { t.l.style.transform = ""; t.l.classList.remove("pris"); }
      } };
      if (!lache || !vers) return afficherOnglets(dernier.onglets, dernier.actif);
      if (repose) return envoyer("reposer", { ids, repos: true });
      // Une étiquette vaut pour le premier onglet de son groupe, même replié.
      const premier = (t) => t.id ?? dernier.onglets.find((o) => o.groupe === t.tete && !ids.includes(o.id))?.id;
      const avant = autres.slice(vers.k).map(premier).find(Boolean) ?? null;
      envoyer("deplacerOnglets", { ids, avant, groupe: vers.groupe });
    },
  });
}
// Chacun glisse de l'endroit où on l'a lâché jusqu'à sa vraie place.
function reposer() {
  if (!poses) return;
  const { ou, effacer } = poses;
  poses = null;
  effacer();
  for (const [l, r] of ou) {
    if (!l.isConnected || l.hidden || !r.width || calme.matches) continue;
    const n = l.getBoundingClientRect(), [dx, dy] = [r.left - n.left, r.top - n.top];
    if (dx || dy) l.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 200, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  }
}

function afficherAdresse(id, adresse) {
  const champ = $("adresse");
  // Ne pas effacer ce que la personne est en train de taper dans cet onglet.
  const enCours = document.activeElement === champ && champ.value !== montre.adresse && id === montre.id;
  if (!enCours) champ.value = adresse;
  montre = { id, adresse };
  $("danger").hidden = !adresse.startsWith("http:");
  afficherStore(adresse);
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
  if (etat.prive !== prive) {
    prive = etat.prive;
    document.body.classList.add("prive");
    $("note-privee").hidden = false;
    saluer();
    dessinerExtensions();
  }
  const { onglets, actif } = etat;
  const o = onglets.find((o) => o.id === actif);
  cote = etat.reglages.cote;
  document.body.classList.toggle("sans-rail", !etat.reglages.rail);
  afficherReglages(etat.reglages);
  afficherMaj(etat.maj, etat.version);
  const accueil = o.adresse === "" && !etat.duo;
  document.body.classList.toggle("cote", cote);
  document.body.classList.toggle("site", !!o.adresse && !o.erreur);
  document.body.classList.toggle("agrandie", etat.agrandie);
  nommer("agrandir", etat.agrandie ? "restaurer" : "agrandir");
  $("nom").textContent = o.titre || o.adresse || T.accueil;
  $("logo-barre").hidden = o.adresse !== "";
  afficherEtoile();
  afficherBlocage(etat, o);
  afficherDroits(etat, o);
  afficherCadenas(o);
  afficherEspaces(etat);
  afficherVolet(etat, o);
  afficherDuo(etat);
  $("adresse").placeholder = o.adresse === "" ? T.accueil : T.saisir;
  afficherOnglets(onglets, actif);
  afficherRepos(onglets.filter((o) => o.repos));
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
  $("chemin-profil").textContent = dernier.dossier;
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
  dessinerExtensions(); // le point du menu
  if (nom === "profil") dessinerVignettes();
  if (nom === "apropos") $("version").textContent = T.version(dernier.version, /Edg\/(\d+)/.exec(navigator.userAgent)?.[1]);
  if (nom !== "favoris") aRenommer = null;
  if (nom === "historique") {
    $("chercher").value = "";
    montrees = 100;
    effacement(false);
    chercherVisites();
  }
  ({ menu: $("m-nouveau"), historique: $("chercher"), telechargements: $("volet-fermer"), espaces: $("volet-fermer"), favoris: $("volet-fermer"), extensions: $("volet-fermer"), reglages: $("volet-fermer"), apropos: $("volet-fermer"), profil: $("volet-fermer") })[nom].focus();
}
for (const b of document.querySelectorAll("[data-volet]")) b.onclick = () => envoyer("volet", { nom: b.dataset.volet });
$("volet-fermer").onclick = () => envoyer("fermerVolet");
$("volet").onkeydown = (e) => { if (e.key === "Escape") envoyer("fermerVolet"); };
$("m-nouveau").onclick = () => { envoyer("fermerVolet"); envoyer("nouveau"); };
$("m-espaces").onclick = () => envoyer("volet", { nom: "espaces" });
$("m-pdf").onclick = () => { envoyer("fermerVolet"); envoyer("choisirPdf"); };
$("m-prive").onclick = () => { envoyer("fermerVolet"); envoyer("fenetrePrivee"); };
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
let prive = false; // une fenêtre privée, jusqu'à sa fermeture
const nomDe = (e) => prive ? T.prive : e.nom || T.nomsEspaces[e.id] || e.id;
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
  document.body.dataset.c = prive ? "violet" : ici.couleur;
  for (const e of document.querySelectorAll(".embleme")) e.textContent = initiale(ici);
  $("ici").lastElementChild.textContent = nom;
  $("ici").title = `${nom}\n${T.espaces}`;
  $("ici").setAttribute("aria-label", `${nom}. ${T.espaces}`);
  $("espace").children[1].textContent = nom;
  $("espace").setAttribute("aria-label", `${nom}. ${T.espaceEtFavoris}`);
  $("titre-espace").textContent = prive ? T.fenetrePrivee : T.titreEspace(nom);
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

// ---- Historique, par périodes comme dans Firefox.
const ouvertes = new Set(["aujourdhui", "hier"]); // ce que la personne a déplié
let montrees = 100, periodes = [];
const enSecondes = (date) => Math.floor(date / 1000);
/** De la plus récente à la plus ancienne ; chacune finit où commence la précédente. */
function lesPeriodes() {
  const n = new Date(), a = n.getFullYear(), m = n.getMonth(), j = n.getDate();
  const liste = [["aujourdhui", T.aujourdhui, new Date(a, m, j)], ["hier", T.hier, new Date(a, m, j - 1)], ["semaine", T.septJours, new Date(a, m, j - 7)]];
  for (let i = 0; i < 4; i++) { // 90 jours gardés
    const debut = new Date(a, m - i, 1), nom = debut.toLocaleDateString(LANGUE, { month: "long", year: "numeric" });
    if (debut < liste.at(-1)[2]) liste.push([`mois-${i}`, i ? nom[0].toUpperCase() + nom.slice(1) : T.ceMois, debut]);
  }
  liste.push(["avant", T.avant, new Date(0)]);
  return liste.map(([cle, nom, debut], i) => ({ cle, nom, de: enSecondes(debut), a: i ? enSecondes(liste[i - 1][2]) : null }));
}
function chercherVisites() {
  periodes = lesPeriodes();
  envoyer("chercherHistorique", { texte: $("chercher").value, debuts: periodes.map((p) => p.de), max: montrees });
  if (!$("effacement").hidden) compter();
}
$("chercher").oninput = () => { montrees = 100; $("visites").scrollTop = 0; chercherVisites(); };

function uneVisite(v, cle) {
  const date = new Date(v.quand * 1000), page = element("button", "page b"), ligne = element("div", "element");
  const heure = date.toLocaleTimeString(LANGUE, { hour: "2-digit", minute: "2-digit" });
  const quand = ["aujourdhui", "hier"].includes(cle) ? heure : `${date.toLocaleDateString(LANGUE, { weekday: "short", day: "numeric" })}, ${heure}`;
  page.title = `${v.titre}\n${v.adresse}`;
  page.append(pastille({ adresse: v.adresse, icone: "" }), element("b", "", v.titre), element("small", "", hote(v)), element("small", "", quand));
  auClic(page, v.adresse);
  ligne.append(page, croix(v.titre, () => { envoyer("retirerVisite", { adresse: v.adresse }); $("chercher").focus(); }));
  return ligne;
}
function afficherHistorique(trouvees) {
  if (trouvees.length !== periodes.length) return;
  const cherche = !!$("chercher").value.trim(), liste = [], haut = $("visites").scrollTop;
  const ici = document.activeElement?.closest("#visites .periode")?.dataset.cle;
  const pleines = periodes.map((p, i) => ({ ...p, ...trouvees[i] })).filter((p) => p.nombre);
  // Rien de récent : la première période s'ouvre quand même.
  const seule = !pleines.some((p) => ["aujourdhui", "hier"].includes(p.cle)) && pleines[0]?.cle;
  for (const p of pleines) {
    const deplie = cherche || ouvertes.has(p.cle) !== (p.cle === seule);
    const tete = element("h3", "periode"), nom = element("button", "b"), oter = element("button", "oter b");
    tete.dataset.cle = p.cle;
    nom.append(trace("suite"), element("span", "", p.nom), element("small", "", p.nombre.toLocaleString(LANGUE)));
    nom.setAttribute("aria-expanded", deplie);
    nom.disabled = cherche;
    nom.onclick = () => { ouvertes.has(p.cle) ? ouvertes.delete(p.cle) : ouvertes.add(p.cle); afficherHistorique(trouvees); };
    oter.append(trace("corbeille"));
    oter.title = T.effacerPeriode(p.nom);
    oter.setAttribute("aria-label", oter.title);
    oter.onclick = () => ouvrirEffacement(p);
    oter.hidden = cherche; // il effacerait plus que ce qu'on voit
    tete.append(nom, oter);
    liste.push(tete);
    if (!deplie) continue;
    liste.push(...p.visites.map((v) => uneVisite(v, p.cle)));
    if (p.nombre > p.visites.length) {
      const plus = element("button", "afficher-plus b", T.afficherPlus);
      plus.onclick = () => { montrees += 200; chercherVisites(); };
      liste.push(plus);
    }
  }
  $("visites").replaceChildren(...(liste.length ? liste : [element("p", "rien", T.aucuneVisite)]));
  $("visites").scrollTop = haut;
  if (ici) $("visites").querySelector(`[data-cle="${ici}"] button`)?.focus({ preventScroll: true });
  $("effacer").hidden = !pleines.length && !cherche;
}

// ---- Effacer une période : on choisit, on voit combien de pages, on confirme.
let choisie = "1";
const pourChamp = (secondes) => { const d = new Date(secondes * 1000); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
function aEffacer() {
  const maintenant = enSecondes(Date.now());
  if (choisie === "tout") return { de: 0, a: null };
  if (choisie === "jour") return { de: lesPeriodes()[0].de, a: null };
  if (choisie !== "precise") return { de: maintenant - choisie * 3600, a: null };
  const [de, a] = ["efface-de", "efface-a"].map((id) => enSecondes(new Date($(id).value)));
  return de >= 0 && a >= de ? { de, a: a + 60 } : null; // la dernière minute est comprise
}
function compter() {
  const p = aEffacer();
  p ? envoyer("compterHistorique", p) : afficherCompte(null);
}
function afficherCompte(nombre) {
  $("compte").textContent = nombre === null ? T.periodeFausse : T.pagesAEffacer(nombre);
  $("efface-oui").disabled = !nombre;
}
function choisirPeriode(cle) {
  choisie = cle;
  $("precise").hidden = cle !== "precise";
  for (const b of $("periodes").children) b.setAttribute("aria-pressed", b.dataset.cle === cle);
  compter();
}
$("periodes").append(...Object.entries(T.periodes).map(([cle, nom]) => {
  const b = element("button", "b", nom);
  b.type = "button";
  b.dataset.cle = cle;
  b.onclick = () => choisirPeriode(cle);
  return b;
}));
/** Sans période : la dernière heure est proposée. */
function ouvrirEffacement(p) {
  const maintenant = enSecondes(Date.now());
  $("efface-de").value = pourChamp(p ? p.de : maintenant - 3600);
  $("efface-a").value = pourChamp(p?.a ? p.a - 60 : maintenant);
  effacement(true);
  choisirPeriode(p ? "precise" : "1");
  (p ? $("efface-oui") : $("periodes").firstChild).focus();
}
function effacement(ouvert) {
  $("effacement").hidden = !ouvert;
  for (const e of [$("chercher").parentElement, $("visites"), $("effacer").parentElement]) e.hidden = ouvert;
}
$("effacer").onclick = () => ouvrirEffacement();
$("efface-de").oninput = $("efface-a").oninput = compter;
const quitterEffacement = () => { effacement(false); $("chercher").focus(); };
$("efface-non").onclick = quitterEffacement;
$("effacement").onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); quitterEffacement(); } };
$("effacement").onsubmit = (e) => {
  e.preventDefault();
  const p = aEffacer();
  if (!p) return;
  effacement(false);
  envoyer("effacerHistorique", p);
  $("chercher").focus();
};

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
  nommer("etoile", mis ? "modifierFavori" : "ajouterFavori");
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
  ouvert?.redessiner?.();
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

// ---- Ce que proposent les menus d'un dossier et d'un favori.
const ligneFavori = (f) => ({ texte: court(f.titre), commande: commandeFavori(f) });
function choixDossier(d) {
  const dedans = contenuDe(d.id);
  return dedans.length ? dedans.map(ligneFavori) : [{ texte: T.dossierVide }];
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
  glissable(li, f, dossierVise);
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
// Glisser un favori sur un dossier l'y range ; entre deux favoris, il prend cette place, et leur dossier.
function dossierVise(e, x, y) {
  if (!e?.closest("#liste-favoris")) return null;
  const li = e.closest("li") ?? [...$("liste-favoris").children].at(-1);
  if (li.dataset.dossier) return { e: li, dossier: Number(li.dataset.dossier) };
  const r = li.getBoundingClientRect(), apres = y > r.top + r.height / 2;
  return { e: li, repere: li.dataset.cle, apres, marque: apres ? "pose-apres" : "pose-avant" };
}
// Au clavier : Alt+↑ ou Alt+↓, sans sortir de son dossier.
$("liste-favoris").addEventListener("keydown", (e) => {
  const li = e.target.closest(".favori"), bas = e.key === "ArrowDown";
  if (!li || !e.altKey || !(bas || e.key === "ArrowUp") || e.target.matches("input")) return;
  e.preventDefault();
  const f = favoris.find((f) => f.adresse === li.dataset.cle), siens = contenuDe(f.dossier ?? null), autre = siens[siens.indexOf(f) + (bas ? 1 : -1)];
  if (autre) envoyer("placerFavori", { adresse: f.adresse, repere: autre.adresse, apres: bas });
});
// Reprendre les favoris d'un autre navigateur : Rust les cherche, puis la personne choisit.
$("importer").onclick = () => envoyer("chercherImports");
$("importer").onblur = () => { $("importer").textContent = T.importer; };
const afficherImports = (sources) => menuSous($("importer"), sources.length
  ? [{ texte: T.importerDepuis }, ...sources.map((s) => ({ texte: s.nouveaux ? `${s.nom} : ${T.nombreFavoris(s.nouveaux)}` : `${s.nom} : ${T.dejaImporte}`, ...(s.nouveaux && { commande: { action: "importer", source: s.id } }) }))]
  : [{ texte: T.rienAImporter }]);
function importFini(n) { $("importer").textContent = T.importes(n); $("importer").focus(); }
$("nouveau-dossier").onclick = () => envoyer("creerDossier", { adresse: null });
$("ajouter-site").onsubmit = (e) => {
  e.preventDefault();
  const champ = e.target.elements[0];
  if (champ.value.trim()) envoyer("ajouterFavori", { texte: champ.value });
  champ.value = "";
};

// ---- La barre de gauche, si elle est affichée : les dossiers et les favoris en accès rapide.
function dessinerRaccourcis() {
  const carre = (nom, dessin, action, classe = "", choix) => {
    const li = element("li", ""), b = element("button", `carre b${classe}`);
    b.title = nom;
    b.setAttribute("aria-label", nom);
    b.append(dessin);
    b.onclick = () => action(b);
    if (choix) b.oncontextmenu = (e) => ouvrirMenu(e, choix());
    li.append(b);
    return li;
  };
  $("racc").replaceChildren(
    ...dossiers.map((d) => carre(nomDossier(d), imageDossier(), (b) => menuSous(b, choixDossier(d)), " rangement", () => choixDuDossier(d))),
    ...contenuDe(null).filter((f) => f.montre).map((f) => carre(f.titre, pastille(f), () => executer(commandeFavori(f)), "", () => choixFavori(f))),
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
  bouton.onclick = (e) => envoyer(...(e.ctrlKey ? ["ouvrirACote", { adresse, derriere: true }] : ["naviguer", { texte: adresse }]));
  bouton.onauxclick = (e) => { if (e.button === 1) envoyer("ouvrirACote", { adresse, derriere: true }); };
  bouton.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
}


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

// Le contour du clavier ne se montre pas à la souris : pour le moteur, tenir Maj ou Ctrl en cliquant, c'est déjà le clavier.
document.addEventListener("pointerdown", () => document.body.classList.add("souris"), true);
document.addEventListener("keydown", (e) => { if (!["Shift", "Control", "Alt", "Meta"].includes(e.key)) document.body.classList.remove("souris"); }, true);
// La fenêtre se prend par les zones vides du haut, comme une barre de titre.
const prendLaFenetre = (e) => !!e.closest("[data-glisser]") && !e.closest("button, input, form, li, #reglette");
document.addEventListener("mousedown", (e) => {
  if (e.button !== 0 || !prendLaFenetre(e.target)) return;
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
function afficherMaj({ verifie, version, etape }, ici) {
  const quand = new Date(verifie * 1000).toLocaleString(LANGUE, { dateStyle: "short", timeStyle: "short" });
  const texte = etape === "cherche" ? T.majEnCours : etape === "echec" ? T.majEchec : version ? T.majDispoLong(version, ici) : verifie ? T.majAJour(ici, quand) : T.majJamais;
  if ($("maj-etat").textContent !== texte) $("maj-etat").textContent = texte;
  $("maj-resume").textContent = version ? T.majDispo(version) : T.version(ici);
  $("maj-chercher").disabled = etape === "cherche";
  $("maj-voir").hidden = !version;
  $("maj-voir").onclick = () => envoyer("ouvrirACote", { adresse: `https://github.com/hivora-suite/hivora-browser/releases/tag/v${version}` });
  // Un point mène jusqu'à elle.
  for (const e of [$("menu"), $("m-reglages"), $("maj-resume")]) e.classList.toggle("neuf", !!version);
  $("menu").setAttribute("aria-label", version ? `${T.menu}, ${T.majDispo(version)}` : T.menu);
}
$("maj-chercher").onclick = () => envoyer("chercherMaj");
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
  ["pdfjs", "PDF.js", "Apache 2.0", "https://mozilla.github.io/pdf.js/"],
  ["mono", "JetBrains Mono", "OFL 1.1", "https://github.com/JetBrains/JetBrainsMono"],
]) {
  const li = element("li", "element"), page = element("button", "page b");
  page.title = adresse;
  page.append(element("b", "", nom), element("small", "", T.merci[cle]), element("small", "", licence));
  page.onclick = () => envoyer("ouvrirACote", { adresse });
  li.append(page);
  $("merci").append(li);
}
$("ouvrir-profil").onclick = () => envoyer("ouvrirProfil");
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
