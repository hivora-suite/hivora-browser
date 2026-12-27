"use strict";
// ---- Pendant la frappe, sous l'adresse et sous la recherche de l'accueil : favoris, onglets ouverts, historique.
// La liste passe au-dessus du site, dans la fenêtre des panneaux, mais le clavier reste dans le champ.
// La première ligne est ce que fait Entrée : ce qui est tapé. Le reste se choisit aux flèches ou au clic.
let attendu = null, propose = null; // ce qu'on a demandé ; la liste ouverte : { e, champ, tape, lignes, n, mettre }
const listeOuverte = (champ) => propose && ouvert?.e === propose.e && propose.champ === champ;
function fermerListe() {
  attendu = null;
  if (propose && ouvert?.e === propose.e) fermerPanneau();
  propose = null;
}
function icoSuggestion(s) {
  const h = hote(s), o = dernier.onglets.find((o) => o.id === s.onglet) ?? dernier.onglets.find((o) => hote(o) === h && image(o));
  const f = favoris.find((f) => hote(f) === h && f.icone);
  const fav = element("span", "fav");
  dessinerIcone(fav, s, (o && image(o)) || f?.icone || "");
  return fav;
}
function dessinerListe() {
  const { lignes, n, mettre } = propose;
  mettre(...lignes.map((s, i) => {
    const b = element("button", `rang${i === n ? " ici" : ""}`);
    b.tabIndex = -1;
    if (s.tape) b.append(trace(s.adresse ? "suite" : "loupe"), element("span", "", s.adresse ? T.allerA(s.tape) : T.chercherSur(s.tape)));
    else {
      const textes = element("span", "");
      textes.append(element("b", "", s.titre || s.adresse), element("small", "", s.adresse.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")));
      b.append(icoSuggestion(s), textes);
      if (s.onglet) b.append(element("em", "", T.dejaOuvert)); else if (s.favori) b.append(trace("etoile", "marque"));
    }
    // Dès l'appui : le clic donne le clavier à cette fenêtre, et le champ fermerait la liste avant.
    b.onpointerdown = (e) => { if (e.button) return; e.preventDefault(); viserLigne(i); propose.champ.form.requestSubmit(); };
    return b;
  }));
}
function viserLigne(n) {
  const { champ, lignes } = propose;
  propose.n = (n + lignes.length) % lignes.length;
  champ.value = propose.n ? lignes[propose.n].adresse : propose.tape;
  dessinerListe();
}
// La réponse de Rust.
function suggestions({ texte, adresse, liste }) {
  if (!attendu || attendu.value !== texte || document.activeElement !== attendu) return;
  const champ = attendu, suite = { champ, tape: texte, lignes: [{ tape: texte.trim(), adresse }, ...liste], n: 0 };
  if (listeOuverte(champ)) { Object.assign(propose, suite); return dessinerListe(); }
  const r = champ.form.getBoundingClientRect();
  panneau({ x: r.left, y: r.bottom + 5, haut: r.top, largeur: r.width, sansClavier: true }, "suggestions", T.suggestions, (mettre) => {
    if (attendu !== champ) return fermerPanneau();
    propose = { ...suite, e: ouvert.e, mettre };
    dessinerListe();
  });
}
for (const champ of [$("adresse"), $("recherche").elements[0]]) {
  const forme = champ.form;
  champ.addEventListener("input", () => {
    if (!champ.value.trim()) return fermerListe();
    attendu = champ;
    envoyer("suggerer", { texte: champ.value });
  });
  forme.addEventListener("keydown", (e) => {
    if (!listeOuverte(champ) || e.isComposing) return;
    if (e.key === "Escape") { champ.value = propose.tape; fermerListe(); }
    else if (e.key === "ArrowDown") viserLigne(propose.n + 1);
    else if (e.key === "ArrowUp") viserLigne(propose.n - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  forme.addEventListener("submit", (e) => {
    const s = listeOuverte(champ) && propose.lignes[propose.n];
    fermerListe();
    if (!s?.onglet) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    champ.value = champ === $("adresse") ? montre.adresse : "";
    envoyer("activer", { id: s.onglet });
  }, true);
  // Un clic dans la liste arrive juste après.
  champ.addEventListener("blur", () => setTimeout(() => { if ((attendu === champ || listeOuverte(champ)) && (document.activeElement !== champ || !document.hasFocus())) fermerListe(); }, 200));
}
