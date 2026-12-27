"use strict";
// ---- L'accueil : le profil, la bienvenue du premier lancement et le fond.
let profil = null, essai = null; // `essai` : le nom en train d'être tapé
const calme = matchMedia("(prefers-reduced-motion: reduce)"), nuit = matchMedia("(prefers-color-scheme: dark)");
const changerProfil = (c) => envoyer("profil", c);
const aujourdhui = () => { const d = new Date(); return Math.floor((d - d.getTimezoneOffset() * 60000) / 864e5); };

function afficherProfil(p) {
  const debut = !profil, avant = profil;
  profil = p;
  if (debut) {
    if (p.fait) changerFond(p.rythme === "onglet" || (p.rythme === "jour" && p.jour !== aujourdhui()));
    else accueillir();
  } else if (p.fait && !avant.fait) finirBienvenue();
  if (document.activeElement !== $("p-nom")) $("p-nom").value = p.nom;
  for (const b of document.querySelectorAll("[data-profil]")) b.setAttribute("aria-pressed", String(p[b.dataset.profil]) === b.dataset.valeur);
  for (const b of document.querySelectorAll(".teintes button")) b.setAttribute("aria-pressed", b.dataset.c === (p.couleur ?? "miel"));
  for (const b of document.querySelectorAll(".oter-photo")) b.hidden = !p.photo;
  $("animation").hidden = calme.matches;
  saluer();
  if (debut || !p.fait) reglerFond(p.fond);
  else if (p.fond !== Fond.scene) fondre(p.fond);
  else reglerFond();
}

function saluer() {
  if (!profil) return;
  const d = new Date(), heure = d.getHours() + d.getMinutes() / 60, nom = (essai ?? profil.nom).trim();
  const bonjour = heure > 4 && heure < 18 ? T.bonjour : T.bonsoir;
  const texte = () => [bonjour, ...(nom ? [", ", element("b", "", nom)] : [])];
  $("salut").replaceChildren(...(prive ? [T.navigationPrivee] : texte()));
  $("b-titre").replaceChildren(...(nom ? texte() : [T.bienvenue]));
  $("date").textContent = d.toLocaleDateString(LANGUE, { weekday: "long", day: "numeric", month: "long" });
  for (const a of document.querySelectorAll(".avatar")) {
    a.dataset.c = profil.couleur ?? "miel";
    a.style.backgroundImage = profil.photo ? `url("${profil.photo}")` : "";
    a.classList.toggle("vide", !profil.photo && !nom);
    a.firstElementChild.textContent = profil.photo ? "" : [...nom][0]?.toUpperCase() ?? "";
  }
  Fond.regler({ heure });
}
setInterval(() => { saluer(); demanderMeteo(); }, 60000);

// ---- Le fond.
let ailleurs = false; // la personne est dans un autre programme, ou la fenêtre est réduite : rien ne bouge
for (const quand of ["focus", "blur"]) addEventListener(quand, () => { ailleurs = quand === "blur"; if (profil) reglerFond(); });
function reglerFond(scene) {
  Fond.regler({ ...(scene && { scene }), sombre: nuit.matches, anime: !ailleurs && !profil?.immobile && !calme.matches });
  $("accueil").classList.toggle("fige", ailleurs || !!profil?.immobile);
  $("autre-fond").lastElementChild.textContent = T.fonds[Fond.scene];
  for (const b of document.querySelectorAll("[data-fond]")) b.setAttribute("aria-pressed", b.dataset.fond === Fond.scene);
  if (volet === "profil") dessinerVignettes();
}
let fonte = 0;
function fondre(scene) {
  clearTimeout(fonte);
  $("fond").classList.add("change");
  fonte = setTimeout(() => { reglerFond(scene); $("fond").classList.remove("change"); }, calme.matches ? 0 : 350);
}
function changerFond(oui = true) {
  const noms = Fond.noms;
  if (oui) changerProfil({ fond: noms[(noms.indexOf(profil.fond) + 1) % noms.length], jour: aujourdhui() });
}
let vignettes = "";
function dessinerVignettes() {
  const cle = String(nuit.matches);
  if (cle === vignettes) return;
  if (document.querySelectorAll("[data-fond]").values().every((b) => Fond.vignette(b.dataset.fond, b.firstChild))) vignettes = cle;
}
for (const m of [calme, nuit]) m.addEventListener("change", () => profil && reglerFond());
$("autre-fond").onclick = () => changerFond();
for (const nom of Fond.noms) {
  const b = element("button", "b"), v = document.createElement("canvas");
  [v.width, v.height] = [292, 152];
  b.dataset.fond = nom;
  b.append(v, T.fonds[nom]);
  // Choisi exprès : il reste, sauf si la personne remet un rythme.
  b.onclick = () => changerProfil({ fond: nom, jour: aujourdhui(), rythme: "jamais" });
  $("fonds").append(b);
}

// Appelée à chaque arrivée sur un accueil.
let vus = null;
function arriver(id, ids) {
  const neuf = vus && !vus.has(id);
  vus = new Set([...(vus ?? []), ...ids]);
  if (!profil?.fait) return;
  if (neuf && profil.rythme === "onglet" || profil.rythme === "jour" && profil.jour !== aujourdhui()) changerFond();
  saluer();
  entrer();
  demanderMeteo();
}
function entrer() {
  $("accueil").classList.remove("arrive");
  void $("accueil").offsetWidth; // relance l'animation
  $("accueil").classList.add("arrive");
}

// ---- La bienvenue occupe toute la fenêtre ; seuls les boutons de la fenêtre restent.
const derriere = () => [...document.body.children].filter((e) => e !== $("bienvenue") && !e.matches(".ctl, script, input"));
function accueillir() {
  $("bienvenue").hidden = false;
  document.body.classList.add("accueille");
  $("bienvenue").prepend($("fond"));
  for (const e of derriere()) e.inert = true;
  $("b-nom").focus();
}
function finirBienvenue() {
  essai = null;
  document.body.classList.remove("accueille");
  for (const e of derriere()) e.inert = false;
  const fin = () => {
    $("bienvenue").hidden = true;
    $("accueil").prepend($("fond"));
  };
  $("bienvenue").classList.add("part");
  setTimeout(fin, calme.matches ? 0 : 450);
  entrer();
}
$("b-nom").oninput = (e) => { essai = e.target.value; saluer(); };
$("b-forme").onsubmit = (e) => { e.preventDefault(); changerProfil({ nom: $("b-nom").value, fait: true }); };
$("b-tard").onclick = () => changerProfil({ fait: true });

// ---- Le volet du profil.
$("moi").onclick = () => envoyer("volet", { nom: "profil" });
$("p-nom").oninput = (e) => { essai = e.target.value; saluer(); };
$("p-nom").onchange = (e) => { essai = null; changerProfil({ nom: e.target.value }); };
$("p-nom").onkeydown = (e) => { if (e.key === "Enter") e.target.blur(); };
for (const zone of document.querySelectorAll(".teintes")) {
  zone.append(...COULEURS.map((c) => {
    const b = element("button", "b");
    b.type = "button";
    b.dataset.c = c;
    b.title = T.couleurs[c];
    b.setAttribute("aria-label", T.couleurs[c]);
    b.onclick = () => changerProfil({ couleur: c });
    return b;
  }));
}
for (const b of document.querySelectorAll("[data-profil]")) {
  const { profil: quoi, valeur } = b.dataset;
  b.onclick = () => changerProfil({ [quoi]: { true: true, false: false }[valeur] ?? valeur });
}

// ---- La photo : recadrée au centre et réduite ici, le fichier d'origine n'est pas gardé.
async function poserPhoto(fichier) {
  let image;
  try { image = await createImageBitmap(fichier); } catch { return; } // pas une image
  const c = document.createElement("canvas"), cote = Math.min(image.width, image.height);
  c.width = c.height = 256;
  c.getContext("2d").drawImage(image, (image.width - cote) / 2, (image.height - cote) / 2, cote, cote, 0, 0, 256, 256);
  changerProfil({ photo: c.toDataURL("image/webp", 0.85) });
}
for (const b of document.querySelectorAll(".choisir-photo")) b.onclick = () => $("fichier").click();
for (const b of document.querySelectorAll(".oter-photo")) b.onclick = () => changerProfil({ photo: "" });
$("fichier").onchange = (e) => { if (e.target.files[0]) poserPhoto(e.target.files[0]); e.target.value = ""; };

envoyer("pret");
