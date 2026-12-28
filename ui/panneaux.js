"use strict";
// ---- Les panneaux : étoile, espace, clic droit. Ils passent au-dessus du site : l'interface les dessine
// dans une petite fenêtre à part (`panneau.html`), que Rust place et montre.
const TRACES = {
  coche: "M5 12.500l4.500 4.500L19 7.500", dossier: IMAGE_DOSSIER, plus: "M12 5v14M5 12h14", etoile: "M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1.100 5.900-5.300-2.900-5.300 2.900 1.100-5.900L3.500 9.700l5.900-.8z",
  corbeille: "M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12", retour: "M15 6l-6 6 6 6", suite: "M9 6l6 6-6 6", eclair: "M13 3L5 13.500h6L11 21l8-10.500h-6z", reglage: "M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M9 14v4", crayon: "M5 19l1-4L16 5l3 3L9 18z", liste: "M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01",
  cadenas: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3", alerte: "M12 4l9 16H3zM12 10v4.500M12 17.300v.2", diplome: "M5 4h14v12H5zM8 8h8M8 11.500h5M14 16v5l2-1.500 2 1.500v-5",
  lettre: "M4 6h16v12H4zM4 7l8 6 8-6",
  epingle: "M9 4h6M10 4v6l-3 4h10l-3-4V4M12 14v6",
  duo: "M4 6h16v12H4zM12 6v12", loupe: "M17.500 11a6.500 6.500 0 1 1-13 0 6.500 6.500 0 0 1 13 0zM16 16l4 4", lune: "M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z", groupe: "M4 9h16v9H4zM4 9l1.500-3h5L12 9", croix: "M6.500 6.500l11 11M17.500 6.500l-11 11",
};
function trace(nom, classe = "") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  for (const [n, v] of Object.entries({ class: `i ${classe}`, viewBox: "0 0 24 24", "aria-hidden": "true" })) s.setAttribute(n, v);
  p.setAttribute("d", TRACES[nom]);
  s.append(p);
  return s;
}

// ---- La fenêtre. Une seule, préparée peu après le démarrage pour s'ouvrir sans attendre.
const COTES = 40, DESSUS = 8, DESSOUS = 50; // la place de l'ombre
let flottante = null, prete = null;
const preparer = () => prete ??= new Promise((fini) => {
  flottante = open("/panneau", "panneau");
  const voir = () => {
    if (flottante?.location.pathname !== "/panneau" || flottante.document.readyState !== "complete") return setTimeout(voir, 20);
    flottante.document.documentElement.lang = LANGUE;
    flottante.addEventListener("blur", () => { if (!ouvert?.sansClavier) fermerPanneau(); }); // les suggestions suivent leur champ
    flottante.addEventListener("mousedown", (e) => { if (!e.target.closest(".panneau")) fermerPanneau(); });
    flottante.addEventListener("contextmenu", (e) => { if (!e.target.closest("input")) e.preventDefault(); });
    flottante.addEventListener("keydown", auClavier);
    fini();
  };
  voir();
});
setTimeout(preparer, 1500);

let ouvert = null, dernierFerme = {};
function fermerPanneau() {
  if (!ouvert) return;
  dernierFerme = { bouton: ouvert.bouton, quand: performance.now() };
  const { e, bouton } = ouvert;
  ouvert = null;
  flottante.document.activeElement?.blur(); // garde un nom qu'on vient de taper
  e.remove();
  bouton?.setAttribute("aria-expanded", "false");
  envoyer("cacherPanneau");
}
addEventListener("mousedown", (e) => { if (!ouvert?.bouton?.contains(e.target)) fermerPanneau(); }, true);
function auClavier(e) {
  if (!ouvert) return;
  if (e.key === "Escape") return fermerPanneau();
  if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
  e.preventDefault();
  const b = [...ouvert.e.querySelectorAll("button, input")], n = b.indexOf(flottante.document.activeElement), pas = e.key === "ArrowDown" ? 1 : -1;
  b.at(n < 0 && pas < 0 ? -1 : (n + pas) % b.length)?.focus();
}
/** `ou` : sous un bouton, ou là où est la souris. `remplir` reçoit de quoi mettre le contenu ; ce qu'il rend le redessine quand les favoris changent. */
async function panneau(ou, classe, nom, remplir) {
  const { bouton } = ou;
  // Le clic qui ferme un panneau arrive aussi à son bouton : il ne doit pas le rouvrir.
  const encore = bouton && (ouvert?.bouton === bouton || (dernierFerme.bouton === bouton && performance.now() - dernierFerme.quand < 250));
  fermerPanneau();
  if (encore) return;
  await preparer();
  fermerPanneau();
  const d = flottante.document, e = element("div", `panneau ${classe}`);
  d.documentElement.dataset.sombre = document.documentElement.dataset.sombre ?? "";
  d.body.dataset.c = document.body.dataset.c ?? "miel";
  e.setAttribute("role", "dialog");
  e.setAttribute("aria-label", nom);
  e.tabIndex = -1;
  if (ou.largeur) e.style.width = `${ou.largeur}px`;
  d.body.replaceChildren(e);
  bouton?.setAttribute("aria-expanded", "true");
  ouvert = { e, bouton, sansClavier: ou.sansClavier };
  let place = "";
  const poser = () => {
    e.style.maxHeight = "none";
    const [l, h] = [e.offsetWidth, e.offsetHeight], reste = innerHeight - ou.y - 10;
    // Pas la place en dessous : au-dessus du bouton, ou plus haut que la souris.
    const dessus = h > reste && reste < 300, max = dessus ? (ou.haut ?? innerHeight) - 17 : reste;
    e.style.maxHeight = `${max}px`;
    const haut = Math.min(h, max), y = dessus ? Math.max(10, bouton ? ou.haut - 7 - haut : innerHeight - 10 - haut) : ou.y;
    const x = Math.max(10, Math.min(ou.x - (ou.centre ? l / 2 : 0), innerWidth - l - 10));
    [e.style.left, e.style.top] = [`${COTES}px`, `${DESSUS}px`];
    e.style.setProperty("--ou", `${ou.x - x}px`);
    const neuve = { x: x - COTES, y: y - DESSUS, largeur: l + 2 * COTES, hauteur: haut + DESSUS + DESSOUS, sansClavier: !!ou.sansClavier };
    if (place !== (place = JSON.stringify(neuve))) envoyer("montrerPanneau", neuve);
  };
  ouvert.redessiner = remplir((...enfants) => {
    const rang = [...e.querySelectorAll("button, input")].indexOf(d.activeElement);
    e.replaceChildren(...enfants.flat().filter(Boolean));
    poser();
    if (!ou.sansClavier) (rang < 0 ? e : e.querySelectorAll("button, input")[rang] ?? e).focus({ preventScroll: true });
  });
}
const sousLui = (b, centre) => { const r = b.getBoundingClientRect(); return { x: centre ? r.left + r.width / 2 : r.left, y: r.bottom + 7, haut: r.top, bouton: b, centre }; };

// ---- Leurs pièces.
function rang(image, texte, agir, { ici, danger, fin, couleur } = {}) {
  const b = element("button", `rang${ici ? " ici" : ""}${danger ? " danger" : ""}`);
  b.append(...(image ? [trace(image)] : []), element("span", "", texte), ...(fin ? [fin] : ici ? [trace("coche", "coche")] : []));
  if (couleur) { b.prepend(element("i", "teinte")); b.dataset.c = couleur; }
  if (ici) b.setAttribute("aria-current", "true");
  b.onclick = agir;
  return b;
}
const faire = (action, reste) => () => { fermerPanneau(); envoyer(action, reste); };
const filet = () => element("div", "trait");
function pied(...boutons) { const p = element("div", "pied"); p.append(...boutons); return p; }
function vignette(...f) { const v = element("span", `vignette${f.length > 1 ? " pile" : ""}`); v.append(...f.slice(0, 4).map(pastille)); return v; }
function teteRetour(texte, action) {
  const t = element("div", "tete"), b = element("button", "");
  b.append(trace("retour"));
  b.setAttribute("aria-label", T.retour);
  b.onclick = action;
  t.append(b, texte);
  return t;
}

// Un nom qui se change sur place. `fini` : après Entrée.
function carteNom(image, valeur, dessous, aide, max, garder, fini) {
  const tete = element("div", "carte-page"), noms = element("div", ""), nom = element("input", "");
  nom.setAttribute("value", valeur);
  nom.maxLength = max;
  nom.setAttribute("aria-label", aide);
  nom.onchange = () => { if (nom.value.trim() && nom.value !== valeur) garder(nom.value); };
  nom.onkeydown = (e) => {
    if (e.key === "Escape") nom.value = valeur;
    if (e.key === "Enter") { nom.blur(); fini(); }
  };
  noms.append(nom, element("small", "", dessous));
  const crayon = element("button", "crayon");
  crayon.append(trace("crayon"));
  crayon.setAttribute("aria-label", T.renommer);
  crayon.title = T.renommer;
  crayon.onclick = () => { nom.focus(); nom.select(); };
  tete.append(image, noms, crayon);
  return tete;
}
// Un nom en train d'être tapé n'est pas effacé quand les favoris changent.
const enSaisie = () => { const a = flottante.document.activeElement; return a?.matches("input") && a.value !== a.defaultValue; };

// Un geste à la souris : `debut` quand elle part vraiment (faux : pas ce coup-ci), `bouger`, puis `finir`, vrai si elle est lâchée.
function gesteSouris(poignee, { debut, bouger, finir }) {
  poignee.ondragstart = (e) => e.preventDefault(); // celui du navigateur prendrait l'icône
  poignee.onpointerdown = (e) => {
    if (e.button || e.pointerType === "touch" || e.target.closest(".fermer, .media, input")) return; // au doigt, ce geste fait défiler
    const doc = poignee.ownerDocument, [x, y] = [e.clientX, e.clientY], ecoute = new AbortController();
    let parti = false;
    const arreter = (lache) => {
      if (ecoute.signal.aborted) return;
      ecoute.abort();
      if (!parti) return;
      // Lâcher n'est pas cliquer.
      const taire = (e) => { e.preventDefault(); e.stopPropagation(); };
      doc.addEventListener("click", taire, { capture: true, once: true });
      setTimeout(() => doc.removeEventListener("click", taire, true), 50);
      finir(lache);
    };
    const sur = (quoi, action) => doc.addEventListener(quoi, action, { signal: ecoute.signal, capture: true });
    sur("pointermove", (e) => {
      if (!parti) {
        if (Math.hypot(e.clientX - x, e.clientY - y) < 6) return;
        if (debut(x, y, () => arreter(false)) === false) return ecoute.abort();
        parti = true;
        if (poignee.isConnected) poignee.setPointerCapture(e.pointerId);
      }
      bouger(e.clientX, e.clientY);
    });
    sur("pointerup", () => arreter(true));
    sur("pointercancel", () => arreter(false));
    sur("keydown", (e) => { if (e.key === "Escape" && parti) { e.stopPropagation(); arreter(false); } });
  };
}
// Glisser un favori sur un dossier ou entre deux autres (`repere`, `apres`), ou un onglet au repos vers la rangée (`poser`). `cibleSous` dit où il irait : { e: ce qui s'allume, dossier }, ou rien.
function glissable(poignee, f, cibleSous, poser) {
  let fantome = null, cible = null;
  const viser = (c) => { cible?.e?.classList.remove(cible.marque ?? "visee"); cible = c; cible?.e?.classList.add(cible.marque ?? "visee"); };
  gesteSouris(poignee, {
    debut() {
      fantome = element("div", "fantome");
      if (poser) dessinerIcone(fantome.appendChild(element("span", "fav")), f()); else fantome.append(pastille(f));
      poignee.ownerDocument.body.append(fantome);
      poignee.classList.add("glisse");
    },
    bouger(x, y) {
      fantome.style.transform = `translate(${x - 22}px, ${y - 22}px)`;
      viser(cibleSous(poignee.ownerDocument.elementFromPoint(x, y), x, y));
    },
    finir(lache) {
      const vers = cible;
      viser(null);
      fantome.remove();
      poignee.classList.remove("glisse");
      if (poser) return lache && vers && poser();
      if (lache && vers?.repere) { if (vers.repere !== f.adresse) envoyer("placerFavori", { adresse: f.adresse, repere: vers.repere, apres: vers.apres }); return; }
      if (lache && vers && vers.dossier !== (f.dossier ?? null)) envoyer("rangerFavori", { adresse: f.adresse, dossier: vers.dossier });
    },
  });
}
const dossierDessous = (e, x) => {
  const c = e?.closest("[data-adresse]"), r = c?.getBoundingClientRect(), apres = c && x > r.left + r.width / 2;
  if (c) return { e: c, repere: c.dataset.adresse, apres, marque: apres ? "pose-apres" : "pose-avant" };
  const d = e?.closest("[data-dossier]"); return d && { e: d, dossier: d.dataset.dossier ? Number(d.dataset.dossier) : null };
};

// ---- La fiche d'un favori : sous l'étoile, et au clic droit dans le panneau de l'espace.
// `sinon` : ce qu'on sait de la page tant qu'elle n'est pas encore dans la liste.
function ficheFavori(mettre, adresse, { haut, sinon, fini }) {
  let cree = false;
  const dire = (action, reste) => envoyer(action, { adresse, ...reste });
  return function dessiner() {
    const f = favoris.find((f) => f.adresse === adresse) ?? sinon;
    if (!f) return fini();
    const rangs = element("div", "rangs"), vers = (id, image, texte) => rang(image, texte, () => dire("rangerFavori", { dossier: id }), { ici: (f.dossier ?? null) === id });
    rangs.append(vers(null, "etoile", T.sansDossier), ...dossiers.map((d) => vers(d.id, "dossier", nomDossier(d))));
    let nouveau = rang("plus", T.nouveauDossier, () => { cree = true; dessiner(); flottante.document.querySelector(".tape input").focus(); });
    if (cree) {
      const champ = element("input", "");
      nouveau = element("div", "rang tape");
      [champ.placeholder, champ.maxLength] = [T.nomDossier, 40];
      champ.setAttribute("aria-label", T.nomDossier);
      champ.onkeydown = (e) => {
        if (!["Enter", "Escape"].includes(e.key)) return;
        e.stopPropagation();
        cree = false;
        const nom = e.key === "Enter" && champ.value.trim();
        champ.blur();
        if (nom) dire("creerDossier", { nom }); else dessiner();
      };
      nouveau.append(trace("dossier"), champ);
    }
    const acces = rang("eclair", T.accesRapide, () => dire("montrerFavori", { montre: !f.montre }), { fin: element("i", "inter") });
    acces.setAttribute("role", "switch");
    acces.setAttribute("aria-checked", f.montre);
    acces.title = T.accesRapideNote;
    mettre(haut?.(), carteNom(vignette(f), f.titre, hote(f), T.nomFavori, 200, (titre) => dire("renommerFavori", { titre }), fini),
      element("h3", "", T.rangerDans), rangs, nouveau, filet(),
      ...(f.dossier ? [] : [acces, filet()]), // dans un dossier, il est déjà montré avec lui
      pied(rang("corbeille", T.retirer, () => { fini(); dire("retirerFavori"); }, { danger: true }), rang("liste", T.tousFavoris, faire("volet", { nom: "favoris" }))));
  };
}

// ---- L'étoile, aussi par Ctrl+D. Un premier clic ajoute la page ; la retirer se choisit dans le panneau.
$("etoile").onclick = () => {
  const o = dernier.onglets.find((o) => o.id === dernier.actif), neuf = !favoris.some((f) => f.adresse === o.adresse);
  if (neuf) envoyer("basculerFavori");
  panneau(sousLui($("etoile"), true), "", neuf ? T.favoriAjoute : T.modifierFavori, (mettre) => {
    const annonce = () => { const a = element("div", "annonce"); a.append(trace("etoile"), T.favoriAjoute); return a; };
    const sinon = { adresse: o.adresse, titre: o.titre || o.adresse, icone: o.icone ?? "", dossier: null, montre: true };
    const dessiner = ficheFavori(mettre, o.adresse, { haut: neuf ? annonce : null, sinon, fini: fermerPanneau });
    dessiner();
    return () => enSaisie() || dessiner();
  });
};

// ---- L'espace : les autres espaces, les dossiers et les favoris en accès rapide.
// Clic droit : la fiche. Glisser un favori sur un dossier l'y range ; sur le retour d'un dossier ouvert, il en sort.
$("espace").onclick = () => panneau(sousLui($("espace")), "", T.espaceEtFavoris, (mettre) => {
  let dans = null, fiche = null; // le dossier ouvert ; ce qui remplace la grille
  const revenir = () => { fiche = null; dessiner(); };
  const uneCase = (v, texte, agir, regler) => {
    const b = element("button", "case");
    b.append(v, element("span", "", texte));
    b.title = texte;
    b.onclick = agir;
    b.oncontextmenu = (e) => { e.preventDefault(); fiche = regler; dessiner(); };
    return b;
  };
  const caseFavori = (f) => {
    const b = uneCase(vignette(f), f.titre, () => { fermerPanneau(); executer(commandeFavori(f)); }, ficheFavori(mettre, f.adresse, { haut: () => teteRetour(T.retour, revenir), fini: revenir }));
    b.onauxclick = (e) => { if (e.button === 1) { fermerPanneau(); envoyer("ouvrirACote", { adresse: f.adresse, derriere: true }); } };
    b.dataset.adresse = f.adresse;
    glissable(b, f, dossierDessous);
    return b;
  };
  const ficheDossier = (id) => () => {
    const d = dossiers.find((d) => d.id === id), image = element("span", "vignette pile seul");
    if (!d) return revenir();
    image.append(trace("dossier"));
    mettre(teteRetour(T.retour, revenir), carteNom(image, nomDossier(d), T.nombreFavoris(contenuDe(id).length), T.nomDossier, 40, (nom) => envoyer("renommerDossier", { id, nom }), revenir), filet(),
      rang("corbeille", T.supprimerDossier, () => { dans = null; revenir(); envoyer("supprimerDossier", { id }); }, { danger: true }));
  };
  const caseDossier = (d) => {
    const dedans = contenuDe(d.id), v = dedans.length > 1 ? vignette(...dedans) : element("span", "vignette pile seul");
    if (dedans.length < 2) v.append(trace("dossier"));
    const b = uneCase(v, nomDossier(d), () => { dans = d.id; dessiner(); }, ficheDossier(d.id));
    b.dataset.dossier = d.id;
    return b;
  };
  const cases = (liste, sinon) => { if (!liste.length) return element("p", "vide-ici", sinon); const c = element("div", "cases"); c.append(...liste); return c; };
  const dessiner = () => {
    if (fiche) return fiche();
    const d = dossiers.find((d) => d.id === dans);
    if (d) {
      const contenu = cases(contenuDe(d.id).map(caseFavori), T.dossierVideNote), tete = teteRetour(nomDossier(d), () => { dans = null; dessiner(); });
      tete.dataset.dossier = "";
      contenu.classList.add("glisse-g");
      return mettre(tete, contenu);
    }
    const zone = element("div", "les-espaces");
    zone.append(...espaces.map((e) => {
      const ici = e.id === espace, b = element("button", `un-espace${ici ? " ici" : ""}`);
      b.dataset.c = e.couleur;
      if (ici) b.setAttribute("aria-current", "true");
      b.append(element("i", ""), element("span", "", nomDe(e)), ...(ici ? [trace("coche", "coche")] : []));
      b.onclick = faire("changerEspace", { id: e.id });
      return b;
    }));
    mettre(...(prive ? [] : [element("h3", "", T.espacesCourt), zone]), element("h3", "", T.favorisCourt), cases([...dossiers.map(caseDossier), ...contenuDe(null).filter((f) => f.montre).map(caseFavori)], T.aucunFavori), filet(),
      pied(rang("liste", T.tousFavoris, faire("volet", { nom: "favoris" })), ...(prive ? [] : [rang("reglage", T.gererEspaces, faire("volet", { nom: "espaces" }))])));
  };
  dessiner();
  return () => enSaisie() || dessiner();
});

// ---- Les listes : clic droit, « ⋯ », vue scindée. Une ligne a une commande, un sous-menu, un simple titre, ou rien : un trait.
const IMAGES = { nommerGroupe: "crayon", nommerFavori: "crayon", nommerDossier: "crayon", grouper: "groupe", degrouper: "croix", fermerGroupe: "croix", accoler: "duo", separer: "duo", echanger: "duo", permuter: "duo", reposer: "lune", fermerOnglets: "croix", rouvrir: "retour", retirerFavori: "corbeille", supprimerDossier: "corbeille", creerDossier: "plus", montrerFavori: "eclair", rangerFavori: "dossier" };
function panneauListe(ou, choix) {
  panneau(ou, "liste", T.menu, (mettre) => {
    const montrer = (liste, titre) => mettre(titre && teteRetour(titre, () => montrer(choix)), liste.map((c) =>
      c.sous ? rang("dossier", c.texte, () => montrer(c.sous, c.texte), { fin: trace("suite") })
        : c.commande ? rang(IMAGES[c.commande.action], c.texte, () => { fermerPanneau(); executer(c.commande); }, { ici: c.coche, danger: /^(retirer|supprimer)/.test(c.commande.action), couleur: c.commande.couleur })
          : c.texte ? element("h3", "", c.texte) : filet()));
    montrer(choix);
  });
}
const menuSous = (bouton, choix) => panneauListe(sousLui(bouton), choix);
function ouvrirMenu(e, choix) {
  e.preventDefault();
  panneauListe({ x: e.clientX, y: e.clientY }, choix);
}

// ---- Ce qu'un site peut utiliser. Le bouton n'est là que si le site a demandé quelque chose, ou a déjà un droit.
const siteDe = (adresse) => { try { return new URL(adresse).origin; } catch { return ""; } };
const nomSite = (site) => site.replace(/^https:\/\//, "");
function afficherDroits({ droits }, o) {
  const b = $("droits"), site = siteDe(o.adresse), permis = droits[site] ?? [];
  b.hidden = !!o.erreur || !(permis.length || o.demandes.length);
  b.classList.toggle("accord", permis.length > 0);
  b.classList.toggle("refus", !permis.length);
  b.title = permis.length ? T.droitsDonnes(permis.map((d) => T.droits[d]).join(", ")) : T.droitsRefuses(o.demandes.map((d) => T.droits[d]).join(", "));
  b.setAttribute("aria-label", b.title);
  if (ouvert?.bouton === b) (b.hidden || ouvert.site !== site) ? fermerPanneau() : ouvert.redessiner();
  const cle = JSON.stringify(droits), zone = $("sites-autorises");
  if (zone.dataset.cle === cle) return;
  zone.dataset.cle = cle;
  zone.replaceChildren(...Object.entries(droits).map(([site, d]) => {
    const li = element("li"), qui = element("div"), non = element("button", "b", T.toutRefuser);
    qui.append(element("b", "", nomSite(site)), element("small", "", d.map((d) => T.droits[d]).join(", ")));
    non.setAttribute("aria-label", `${T.toutRefuser} : ${nomSite(site)}`);
    non.onclick = () => { for (const droit of d) envoyer("autoriser", { site, droit, oui: false }); };
    li.append(qui, non);
    return li;
  }));
}
$("droits").onclick = async () => {
  const actif = () => dernier.onglets.find((o) => o.id === dernier.actif), site = siteDe(actif().adresse);
  await panneau(sousLui($("droits"), true), "droits", T.droitsSite, (mettre) => {
    const vus = new Set(); // une ligne coupée reste là, pour pouvoir changer d'avis
    const dessiner = () => {
      const permis = dernier.droits[site] ?? [];
      for (const d of [...permis, ...actif().demandes]) vus.add(d);
      const tete = element("div", "titre-droits");
      tete.append(element("b", "", nomSite(site)), element("small", "", T.droitsSite));
      mettre(tete, ...[...vus].map((droit) => {
        const oui = permis.includes(droit), r = rang(null, T.droits[droit], () => envoyer("autoriser", { site, droit, oui: !oui }), { fin: element("i", "inter") });
        r.querySelector("span").after(element("small", "", oui ? T.autorise : T.refuse));
        r.setAttribute("role", "switch");
        r.setAttribute("aria-checked", oui);
        return r;
      }), element("p", "vide-ici", T.droitsAide));
    };
    dessiner();
    return dessiner;
  });
  if (ouvert?.bouton === $("droits")) ouvert.site = site;
};

// ---- Le cadenas : la connexion, le certificat et les cookies du site affiché. Rust répond en deux fois.
let connexion = null, cookies = null;
function afficherCadenas(o) {
  const b = $("cadenas"), chiffre = o.adresse.startsWith("https:");
  b.hidden = !o.adresse || !!o.erreur;
  b.classList.toggle("non", !chiffre);
  b.title = T.infosSite;
  b.setAttribute("aria-label", T.infosSite);
  if (ouvert?.bouton === b && ouvert.adresse !== o.adresse) fermerPanneau();
}
function afficherConnexion(c) { connexion = c; if (ouvert?.bouton === $("cadenas")) ouvert.redessiner(); }
function afficherCookies(n) { cookies = n; if (ouvert?.bouton === $("cadenas")) ouvert.redessiner(); }
$("cadenas").onclick = async () => {
  const { adresse } = dernier.onglets.find((o) => o.id === dernier.actif), date = (s) => new Date(s * 1000).toLocaleDateString(LANGUE, { day: "numeric", month: "long", year: "numeric" });
  let sur = false;
  connexion = cookies = null;
  envoyer("examiner");
  await panneau(sousLui($("cadenas")), "site", T.infosSite, (mettre) => {
    const dessiner = () => {
    const tete = element("div", "titre-droits"), c = connexion, chiffre = adresse.startsWith("https:");
    tete.append(element("b", "", nomSite(siteDe(adresse))));
    if (!c) return mettre(tete, element("p", "vide-ici", T.verification));
    const bon = chiffre && c.sure, etat = element("div", `connexion${bon ? "" : " non"}`), mots = element("div");
    const [titre, detail] = bon ? T.connexionSure : chiffre ? T.connexionDouteuse : T.connexionClaire;
    mots.append(element("b", "", titre), element("small", "", detail));
    etat.append(trace(bon ? "cadenas" : "alerte"), mots);
    const fiche = element("dl");
    const ligne = (nom, valeur, non) => valeur && fiche.append(element("dt", "", nom), element("dd", non ? "non" : "", valeur));
    if (c.nom || c.emetteur) {
      const fini = c.au * 1000 < Date.now();
      ligne(T.delivreA, c.nom);
      ligne(T.delivrePar, c.emetteur);
      ligne(T.valableDu, date(c.du));
      ligne(fini ? T.expireDepuis : T.valableAu, date(c.au), fini);
      ligne(T.protocole, c.protocole);
      ligne(T.probleme, c.erreur.replace(/^net::ERR_/, ""), true);
    }
    mettre(tete, etat, fiche.children.length && [fiche, rang("diplome", T.voirCertificat, faire("voirCertificat"))], filet(),
      rang("corbeille", sur ? T.confirmerSite : T.oublierSite, () => {
        if (!sur) { sur = true; return dessiner(); }
        fermerPanneau();
        envoyer("oublierSite");
      }, { danger: true, fin: sur || cookies === null ? undefined : element("small", "", T.nombreCookies(cookies)) }),
      element("p", "vide-ici", T.oublierNote));
    };
    dessiner(); // la réponse a pu arriver avant le panneau
    return dessiner;
  });
  if (ouvert?.bouton === $("cadenas")) ouvert.adresse = adresse;
};

// ---- Dans les réglages : les données de tous les sites de l'espace.
function confirmerDonnees(oui) { $("effacer-donnees").classList.toggle("sur", oui); $("effacer-donnees").textContent = oui ? T.confirmerDonnees : T.effacerDonnees; }
function donneesEffacees() { $("effacer-donnees").textContent = T.donneesEffacees; }
confirmerDonnees(false);
$("effacer-donnees").onblur = () => confirmerDonnees(false);
$("effacer-donnees").onclick = () => {
  if (!$("effacer-donnees").classList.contains("sur")) return confirmerDonnees(true);
  confirmerDonnees(false);
  envoyer("effacerDonnees");
};
