"use strict";
// ---- La météo de l'accueil. Les noms viennent du service : toujours en texte, jamais en HTML.
const NUAGE = "M14 36h21a8 8 0 0 0 1-15.900 12 12 0 0 0-23.200-2A9.200 9.200 0 0 0 14 36z", HAUT_NUAGE = "translate(0 -6)";
const nuageDe = (classe, reste = "") => [classe, `<path d="${NUAGE}" fill="#f4f8ff" ${reste}/>`];
const goutte = (n, x) => [`goutte d${n}`, `<path d="M${x} 35l-2 6" stroke="#9fdcff" stroke-width="2.800"/>`];
const flocon = (n, x) => [`flocon d${n}`, `<circle cx="${x}" cy="37" r="2.200" fill="#fff"/>`];
const SOLEIL = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffc83d"/>`;
const LUNE = (t) => `<path d="M31 27.500A12 12 0 0 1 20.500 12a12.500 12.500 0 1 0 13.800 15.200 12 12 0 0 1-3.300.3z" fill="#ffe7a3" transform="${t}"/>`;
// Des constantes : une partie par image, pour que chacune bouge sans tout redessiner.
const DESSINS = {
  clair: [["rayons", `<path d="M24 4v5M24 39v5M4 24h5M39 24h5M9.900 9.900l3.500 3.500M34.600 34.600l3.500 3.500M9.900 38.100l3.500-3.500M34.600 13.400l3.500-3.500" stroke="#ffd469" stroke-width="3"/>`], ["astre", SOLEIL(24, 24, 10)]],
  nuit: [["astre", LUNE("translate(0 2)")], ["etoile", `<circle cx="37" cy="12" r="1.500" fill="#fff"/><circle cx="30" cy="19" r="1" fill="#fff"/>`], ["etoile d2", `<circle cx="40" cy="22" r="1.200" fill="#fff"/>`]],
  eclaircies: [["astre", SOLEIL(32, 15, 8.5)], nuageDe("nuage", `transform="translate(-2 3) scale(0.95)"`)],
  eclairciesNuit: [["astre", LUNE("translate(14 -3) scale(0.75)")], nuageDe("nuage", `transform="translate(-2 3) scale(0.95)"`)],
  nuages: [nuageDe("fond", `opacity="0.5" transform="translate(15 1) scale(0.7)"`), nuageDe("nuage", `transform="translate(-2 3) scale(0.95)"`)],
  brouillard: [nuageDe("nuage", `opacity="0.75" transform="translate(0 -7)"`), ["brume", `<path d="M9 35h24M16 41h23" stroke="#fff" stroke-width="2.800"/>`]],
  pluie: [goutte(0, 16), goutte(1, 25), goutte(2, 34), nuageDe("nuage", `transform="${HAUT_NUAGE}"`)],
  neige: [flocon(0, 15), flocon(1, 24), flocon(2, 33), nuageDe("nuage", `transform="${HAUT_NUAGE}"`)],
  orage: [goutte(1, 14), goutte(2, 37), ["eclair", `<path d="M27 25l-7 10h5l-3 9 9-12h-5.500l3.500-7z" fill="#ffd23d"/>`], nuageDe("nuage", `transform="${HAUT_NUAGE}"`)],
};
function dessinDe(temps, jour, anime) {
  const e = element("span", `dessin${anime ? " anime" : ""}`), nom = jour ? temps : { clair: "nuit", eclaircies: "eclairciesNuit" }[temps] ?? temps;
  e.setAttribute("aria-hidden", "true");
  e.innerHTML = DESSINS[nom].map(([classe, dedans]) => `<svg class="${classe}" viewBox="0 0 48 48">${dedans}</svg>`).join("");
  return e;
}
const nomDuTemps = ({ temps, jour }) => T.temps[temps === "clair" && !jour ? "nuit" : temps];
const degres = (n) => `${Math.round(n) || 0}°`; // jamais « -0° »
function peindre(e, p) {
  e.classList.add("ciel");
  e.dataset.ciel = !p ? "nuages" : p.temps === "clair" && !p.jour ? "nuit" : p.temps;
  e.dataset.jour = p?.jour ?? true;
}

let meteo = { villes: [], previsions: [], echec: false, complet: false }, ouverte = null; // un numéro de ville, ou « ajout »
const previsionDe = (id) => meteo.previsions.find((p) => p.ville === id);
// À l'heure de la ville : le début d'une prévision gardée est peut-être passé.
const iciEtMaintenant = (p) => new Date(Date.now() + p.decalage * 1000).toISOString();
const aVenir = (p) => p.heures.filter((h) => h.quand.slice(0, 13) >= iciEtMaintenant(p).slice(0, 13));
const joursDe = (p) => p.jours.filter((j) => j.quand >= iciEtMaintenant(p).slice(0, 10));

function demanderMeteo() {
  if (meteo.villes.length && !$("accueil").hidden) envoyer("actualiserMeteo");
}
function afficherMeteo(m) {
  const premiere = !meteo.villes.length;
  meteo = m;
  const ici = document.activeElement?.closest("#meteo button")?.dataset.ville;
  $("meteo").replaceChildren(...m.villes.map(carte), ...(m.complet ? [] : [boutonAjout()]));
  if (ici) $("meteo").querySelector(`[data-ville="${ici}"]`)?.focus();
  if (typeof ouverte === "number") {
    if (m.villes.some((v) => v.id === ouverte)) ouvrirBulle(ouverte, false); else fermerBulle();
  }
  if (premiere) demanderMeteo(); // au démarrage, les villes arrivent après l'accueil
}
function carte(v) {
  const p = previsionDe(v.id), b = element("button", "ville b"), [j] = p ? joursDe(p) : [];
  b.dataset.ville = v.id;
  b.setAttribute("aria-expanded", ouverte === v.id);
  peindre(b, p);
  b.append(element("b", "", v.nom));
  if (p) {
    const etat = nomDuTemps(p);
    b.append(dessinDe(p.temps, p.jour, true), element("strong", "", degres(p.temperature)), element("small", "", j ? `${etat} · ${degres(j.min)} / ${degres(j.max)}` : etat));
    b.setAttribute("aria-label", `${v.nom}, ${T.degres(Math.round(p.temperature))}, ${etat}`);
  } else {
    b.classList.add("muette");
    b.append(element("strong", "", "–"), element("small", "", meteo.echec ? T.meteoMuette : T.meteoAttend));
  }
  b.title = `${v.nom}${v.region && `\n${v.region}`}`;
  b.onclick = () => ouverte === v.id ? fermerBulle() : ouvrirBulle(v.id);
  return b;
}
function boutonAjout() {
  const seul = !meteo.villes.length, b = element("button", `b${seul ? " seul" : ""}`);
  b.id = "plus-ville";
  b.dataset.ville = "ajout";
  b.append($("nouveau").firstElementChild.cloneNode(true), ...(seul ? [T.ajouterMeteo] : []));
  b.setAttribute("aria-label", seul ? T.ajouterMeteo : T.ajouterVille);
  b.title = seul ? "" : T.ajouterVille;
  b.setAttribute("aria-expanded", ouverte === "ajout");
  b.onclick = () => ouverte === "ajout" ? fermerBulle() : ouvrirBulle("ajout");
  return b;
}

// ---- La bulle.
const bulle = () => document.querySelector(".bulle");
function fermerBulle(rendre = false) {
  if (ouverte === null) return;
  const bouton = $("meteo").querySelector(`[data-ville="${ouverte}"]`);
  ouverte = null;
  bulle()?.remove();
  bouton?.setAttribute("aria-expanded", false);
  if (rendre) bouton?.focus();
}
function ouvrirBulle(quoi, neuve = true) {
  const avant = !neuve && bulle(), clavier = avant && avant.contains(document.activeElement);
  if (neuve) fermerBulle(); else avant?.remove();
  ouverte = quoi;
  $("meteo").querySelector(`[data-ville="${quoi}"]`)?.setAttribute("aria-expanded", true);
  const e = quoi === "ajout" ? bulleAjout() : bulleDetail(meteo.villes.find((v) => v.id === quoi));
  e.setAttribute("role", "dialog");
  if (!neuve) e.style.animation = "none";
  $("accueil").append(e);
  placerBulle(e);
  e.tabIndex = -1; // le clavier entre dans la bulle, sans choisir un bouton à la place de la personne
  if (neuve || clavier) (e.querySelector("input") ?? e).focus();
}
// Sous sa carte, sans sortir de ce qu'on voit de l'accueil.
function placerBulle(e = bulle()) {
  const bouton = $("meteo").querySelector(`[data-ville="${ouverte}"]`);
  if (!e || !bouton) return;
  const a = $("accueil").getBoundingClientRect(), b = bouton.getBoundingClientRect(), [l, h] = [e.offsetWidth, e.offsetHeight];
  const gauche = 12 + (volet && cote ? 340 : 0), droite = a.width - 12 - (volet && !cote ? 340 : 0), milieu = b.left - a.left + b.width / 2;
  const x = Math.max(gauche, Math.min(milieu - l / 2, droite - l));
  e.style.left = `${x}px`;
  e.style.top = `${Math.max(12, Math.min(b.bottom - a.top + 10, a.height - h - 12))}px`;
  e.style.setProperty("--ou", `${milieu - x}px`);
}
addEventListener("resize", () => placerBulle());
addEventListener("mousedown", (e) => { if (!e.target.closest?.(".bulle, #meteo button")) fermerBulle(); });
addEventListener("keydown", (e) => { if (e.key === "Escape") fermerBulle(true); });

let attenteVille = 0;
function bulleAjout() {
  const e = element("div", "bulle ajout"), champ = element("input", "champ"), liste = element("ul", ""), avis = element("p", "", T.noteMeteo);
  e.setAttribute("aria-label", T.ajouterVille);
  champ.placeholder = T.nomVille;
  champ.setAttribute("aria-label", T.nomVille);
  [champ.autocomplete, champ.spellcheck, champ.maxLength] = ["off", false, 60];
  avis.setAttribute("role", "status");
  champ.oninput = () => {
    clearTimeout(attenteVille);
    const texte = champ.value.trim();
    if (texte.length < 2) { liste.replaceChildren(); avis.textContent = T.noteMeteo; return placerBulle(); }
    attenteVille = setTimeout(() => envoyer("chercherVille", { texte, francais: LANGUE === "fr" }), 300);
  };
  champ.onkeydown = (e) => { if (e.key === "Enter") liste.querySelector("button")?.click(); };
  e.append(champ, liste, avis);
  return e;
}
// Appelée par le navigateur. `villes` : rien si le service n'a pas répondu.
function afficherVilles(texte, villes) {
  const e = bulle();
  if (ouverte !== "ajout" || e.querySelector("input").value.trim() !== texte) return; // une réponse en retard
  const neuves = (villes ?? []).filter((v) => !meteo.villes.some((x) => x.id === v.id));
  e.querySelector("ul").replaceChildren(...neuves.map((v) => {
    const li = element("li", ""), b = element("button", "b");
    b.append(element("b", "", v.nom), element("small", "", v.region));
    b.onclick = () => { fermerBulle(); envoyer("ajouterVille", v); };
    li.append(b);
    return li;
  }));
  e.querySelector("p").textContent = !villes ? T.meteoMuette : neuves.length ? T.noteMeteo : T.aucuneVille;
  placerBulle();
}

function bulleDetail(v) {
  const p = previsionDe(v.id), e = element("div", "bulle detail"), pied = element("footer", ""), retirer = lien(T.retirerVille, () => { fermerBulle(); envoyer("retirerVille", { id: v.id }); });
  e.setAttribute("aria-label", v.nom);
  peindre(e, p);
  const gauche = element("div", ""), tete = element("header", ""), noms = element("div", "");
  noms.append(element("b", "", v.nom), element("small", "", p ? nomDuTemps(p) : meteo.echec ? T.meteoMuette : T.meteoAttend), element("small", "", v.region));
  tete.append(...(p ? [dessinDe(p.temps, p.jour, true), element("strong", "", degres(p.temperature))] : []), noms);
  gauche.append(tete);
  e.append(gauche);
  if (p) {
    gauche.append(lesHeures(aVenir(p).slice(0, 8)));
    e.append(laSemaine(joursDe(p)));
  }
  const source = lien("Open-Meteo", () => envoyer("ouvrirACote", { adresse: "https://open-meteo.com/" })), date = element("span", "");
  date.append(p ? `${T.aJour(new Date(p.recue * 1000).toLocaleTimeString(LANGUE, { hour: "2-digit", minute: "2-digit" }))} · ` : "", source);
  pied.append(date, retirer);
  e.append(pied);
  return e;
}
function lesHeures(heures) {
  const zone = element("div", "heures"), t = heures.map((h) => h.temperature), min = Math.min(...t), ecart = Math.max(...t) - min || 1;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), trace = document.createElementNS("http://www.w3.org/2000/svg", "path");
  svg.setAttribute("class", "courbe");
  svg.setAttribute("viewBox", `0 0 ${heures.length * 10} 44`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  trace.setAttribute("vector-effect", "non-scaling-stroke");
  // Une courbe douce : les poignées de chaque point sont à l'horizontale.
  const points = t.map((n, i) => [i * 10 + 5, 36 - (n - min) / ecart * 28]);
  trace.setAttribute("d", points.map(([x, y], i) => i ? `C${x - 5} ${points[i - 1][1]} ${x - 5} ${y} ${x} ${y}` : `M${x} ${y}`).join(""));
  svg.append(trace);
  zone.append(svg, ...heures.map((h) => {
    const c = element("div", ""), haut = dessinDe(h.temps, h.jour);
    c.title = nomDuTemps(h);
    c.append(element("span", "", new Date(h.quand).toLocaleTimeString(LANGUE, { hour: "numeric" })), haut, element("b", "", degres(h.temperature)));
    c.children[1].style.marginBottom = "44px";
    return c;
  }));
  return zone;
}
function laSemaine(jours) {
  const zone = element("div", "semaine"), min = Math.min(...jours.map((j) => j.min)), ecart = Math.max(...jours.map((j) => j.max)) - min || 1;
  zone.append(...jours.map((j, i) => {
    const l = element("div", ""), eau = element("span", "eau", j.pluie >= 10 ? `${Math.round(j.pluie)} %` : ""), etendue = element("span", "etendue"), trait = element("i", "");
    eau.title = T.risquePluie;
    trait.style.left = `${(j.min - min) / ecart * 100}%`;
    trait.style.right = `${100 - (j.max - min) / ecart * 100}%`;
    etendue.append(trait);
    l.title = nomDuTemps({ temps: j.temps, jour: true });
    l.append(element("b", "", i ? new Date(`${j.quand}T12:00`).toLocaleDateString(LANGUE, { weekday: "short" }) : T.aujourdhuiCourt), dessinDe(j.temps, true), eau, element("span", "deg", degres(j.min)), etendue, element("span", "deg", degres(j.max)));
    return l;
  }));
  return zone;
}
