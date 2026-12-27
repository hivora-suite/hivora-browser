// Essai du vrai navigateur sur des pages locales. Demande Node 22 ou plus, sans autre dépendance.
//   cargo build && node essais/navigation.mjs <hivora-browser.exe> [dossier des captures] [navigation|veille|espaces|groupes|session|reglages|profil|scindee|meteo]
// Les suites sont indépendantes et peuvent tourner en même temps.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const [exe, captures, suite = "navigation"] = process.argv.slice(2);
// La version finale ignore HIVORA_DONNEES : elle ouvrirait les vraies données de la personne.
assert.ok(exe?.split(/[\\/]/).includes("debug"), "essais sur la version debug seulement");
const INTERFACE = "http://hivora.localhost/";
const RAIL = 0; // la barre de gauche est masquée d'origine
const HAUT = 88, BANDE = 41, COLONNE = 232, VOLET = 340; // src/fenetre.rs
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function attendre(quoi, test, ms = 8000) {
  const fin = Date.now() + ms;
  let vu;
  while (Date.now() < fin) {
    try { vu = await test(); if (vu) return vu; } catch (e) { vu = e.message; }
    await pause(60);
  }
  throw new Error(`attendu : ${quoi} (dernier résultat : ${vu})`);
}

const battements = {}, chargements = {}; // les pages de l'essai de veille signalent qu'elles vivent
const passees = []; // les pubs qui atteignent le serveur
const serveur = http.createServer((q, r) => {
  if (q.url.startsWith("/pub-essai/")) { passees.push(q.url.slice(11)); return r.writeHead(200, { "Content-Type": "text/html" }).end("PUB"); }
  if (q.url === "/journal") return r.writeHead(200, { "Content-Type": "text/html", "Content-Security-Policy": "style-src 'none'" }).end(`<title>Journal</title><p id="texte">texte</p>
    <div id="pub-fixe">pub</div><div class="pub-generale">pub</div><img src="/pub-essai/image"><script src="/pub-essai/script"></script>
    <iframe id="cadre" src="/pub-essai/cadre"></iframe><iframe src="http://localhost:${port}/cadre-pub"></iframe><script>fetch("/pub-essai/fetch").catch(() => {})</script>`);
  if (q.url === "/cadre-pub") return r.writeHead(200, { "Content-Type": "text/html" }).end(`<img src="/pub-essai/dans-un-cadre">`);
  if (q.url.startsWith("/connecter/")) return r.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Set-Cookie": `compte=${q.url.slice(11)}; Path=/; Max-Age=9999` }).end("<title>connecté</title>");
  if (q.url === "/qui") return r.writeHead(200, { "Content-Type": "text/html" }).end(`<title>${/compte=(\w+)/.exec(q.headers.cookie)?.[1] ?? "personne"}</title><a id="b" href="/b" target="_blank">b</a>`);
  if (q.url.startsWith("/bat/")) { battements[q.url.slice(5)] = Date.now(); return r.end(); }
  if (q.url.startsWith("/veille/")) {
    const nom = q.url.slice(8);
    (chargements[nom] ??= 0), chargements[nom]++;
    return r.writeHead(200, { "Content-Type": "text/html" }).end(`<title>${nom}</title><textarea id="t"></textarea><div style="height:5000px"></div><a id="g" href="/gros">g</a><script>setInterval(() => fetch("/bat/${nom}"), 100)</script>`);
  }
  if (q.url === "/gros") { // 3 Mo en 3 secondes
    r.writeHead(200, { "Content-Disposition": "attachment; filename=gros.bin", "Content-Length": 3e6 });
    let n = 0;
    const envoi = setInterval(() => { r.write(Buffer.alloc(1e5)); if (++n === 30) { clearInterval(envoi); r.end(); } }, 100);
    return q.on("close", () => clearInterval(envoi));
  }
  if (q.url === "/lent") return setTimeout(() => r.writeHead(200, { "Content-Type": "text/html" }).end(`<title>Lent</title><body style="background:rgb(10, 90, 60)">lent`), 900);
  if (q.url === "/vide") return r.writeHead(200, { "Content-Type": "text/html" }).end("<title>Vide</title>");
  if (q.url === "/fichier") return r.writeHead(200, { "Content-Disposition": "attachment; filename=essai.txt" }).end("essai");
  r.writeHead(["/404", "/favicon.ico"].includes(q.url) ? 404 : 200, { "Content-Type": "text/html; charset=utf-8" });
  const icone = q.url === "/icone" ? `<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'><rect width='8' height='8' fill='red'/></svg>">` : "";
  r.end(`<title>Page ${q.url}</title>${icone}<h1>${q.url}</h1><a id="b" href="/b">b</a><a id="n" href="/n" target="_blank">n</a><a id="f" href="/fichier">f</a><a id="g" href="/gros">g</a>`);
});
const ecouter = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const port = await ecouter(serveur);
const reserve = http.createServer();
const debogage = await ecouter(reserve);
await new Promise((r) => reserve.close(r));
const site = `http://127.0.0.1:${port}`;

const donnees = fs.mkdtempSync(path.join(os.tmpdir(), "hivora-essai-"));
// Des listes à nous, déjà « vérifiées » : l'essai ne télécharge rien.
fs.mkdirSync(path.join(donnees, "filtres"));
fs.writeFileSync(path.join(donnees, "filtres", "easylist.txt"), "/pub-essai/\n##.pub-generale\n###pub-fixe\n");
fs.writeFileSync(path.join(donnees, "filtres", "etat.json"), JSON.stringify({ verifie: Math.floor(Date.now() / 1000), etags: {} }));
// La bienvenue a sa propre suite ; les autres partent d'un profil déjà fait.
if (suite !== "profil") fs.writeFileSync(path.join(donnees, "profil.json"), JSON.stringify({ fait: true, nom: "Camille" }));
let programme, sortie;
function lancer() {
  sortie = undefined;
  programme = spawn(exe, [], {
  stdio: "inherit",
  env: { ...process.env, HIVORA_DONNEES: donnees, HIVORA_METEO: donnees, ...(suite === "veille" && { HIVORA_VEILLE: "1500,4000" }), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `${suite === "veille" ? "" : "--mute-audio "}--remote-debugging-port=${debogage}` },
});
  programme.on("exit", (code) => { sortie = code; });
}
lancer();
const secours = setTimeout(() => { console.error("trop long"); programme.kill(); process.exit(1); }, 100000);

const pages = async () => (await (await fetch(`http://127.0.0.1:${debogage}/json`)).json()).filter((p) => p.type === "page");
const liens = new Map();
async function cdp(page, methode, params = {}) {
  let l = liens.get(page.id);
  if (!l) {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, non) => { ws.onopen = ok; ws.onerror = non; });
    l = { ws, n: 0, attente: new Map() };
    ws.onmessage = (m) => { const d = JSON.parse(m.data); l.attente.get(d.id)?.(d); l.attente.delete(d.id); };
    liens.set(page.id, l);
  }
  const id = ++l.n;
  const rep = new Promise((r) => l.attente.set(id, r));
  l.ws.send(JSON.stringify({ id, method: methode, params }));
  const d = await Promise.race([rep, pause(5000).then(() => ({ error: { message: `${methode} sans réponse` } }))]);
  if (d.error) throw new Error(d.error.message);
  return d.result;
}
async function js(page, expression) {
  const r = await cdp(page, "Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
let ui;
const etat = () => js(ui, `({
  onglets: [...document.querySelectorAll("#onglets li[data-id]")].map((l) => l.querySelector(".titre b").textContent),
  actif: document.querySelector("#onglets [aria-current] b")?.textContent,
  adresse: document.getElementById("adresse").value, site: document.body.classList.contains("site"),
  accueil: !document.getElementById("accueil").hidden,
  erreur: document.getElementById("erreur").hidden ? "" : document.getElementById("erreur-titre").textContent,
  retour: !document.getElementById("precedent").disabled, danger: !document.getElementById("danger").hidden,
})`);
const taper = (texte) => js(ui, `adresse.focus(); adresse.value = ${JSON.stringify(texte)}; barre.requestSubmit()`);
const clic = (id) => js(ui, `document.getElementById("${id}").click()`);
const disposer = async () => {
  const cote = () => js(ui, `document.body.classList.contains("cote")`), avant = await cote();
  await regler("cote", !avant);
  await attendre("l'autre disposition", async () => (await cote()) !== avant);
};
const regler = (regle, valeur) => js(ui, `document.querySelector('[data-regle="${regle}"][data-valeur="${valeur}"]').click()`);
const vue = (fin) => attendre(`une vue sur ${fin}`, async () => (await pages()).find((p) => p.url === site + fin));
const taille = (page) => js(page, "[innerWidth, innerHeight]");
const place = (page, x, y) => attendre(`le site à ${x}, ${y}`, async () => {
  const [[l, h], [tl, th]] = [await taille(page), await taille(ui)];
  if (Math.abs(tl - x - l) <= 1 && Math.abs(th - y - h) <= 1) return true;
  throw new Error(JSON.stringify({ site: [l, h], fenetre: [tl, th] }));
});
const quand = (quoi, test) => attendre(quoi, async () => { const e = await etat(); return test(e) ? e : (() => { throw new Error(JSON.stringify(e)); })(); });
async function capture(nom) {
  if (!captures) return;
  fs.mkdirSync(captures, { recursive: true });
  for (const theme of ["light", "dark"]) {
    await cdp(ui, "Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
    await pause(400);
    const { data } = await cdp(ui, "Page.captureScreenshot");
    fs.writeFileSync(path.join(captures, `${nom}-${theme}.png`), Buffer.from(data, "base64"));
  }
  await cdp(ui, "Emulation.setEmulatedMedia", { features: [] }); // le vrai thème revient
}

const demarrage = {
  async "démarre sur l'accueil"() {
    await demarrer();
    if (suite === "profil") return;
    await quand("l'accueil", (e) => e.accueil && e.onglets.length === 1 && !e.site);
    assert.ok(await js(ui, `document.activeElement === document.getElementById("recherche").elements[0]`), "le clavier est dans le grand champ");
    await capture("accueil");
  },
};
const navigation = {
  async "ouvre une page, son titre et son adresse"() {
    await taper(`${site}/a`);
    await vue("/a");
    const e = await quand("la page", (e) => e.actif === "Page /a" && e.site);
    assert.equal(e.adresse, `${site}/a`);
    assert.ok(e.danger, "http est signalé");
  },
  async "suit un lien, revient, avance"() {
    await js(await vue("/a"), `document.getElementById("b").click()`);
    await quand("/b", (e) => e.actif === "Page /b" && e.retour);
    await clic("precedent");
    await quand("/a", (e) => e.actif === "Page /a" && !e.retour);
    await clic("suivant");
    await quand("/b", (e) => e.actif === "Page /b");
  },
  async "target=_blank ouvre un onglet voisin"() {
    await js(await vue("/b"), `document.getElementById("n").click()`);
    const e = await quand("deux onglets", (e) => e.onglets.length === 2 && e.actif === "Page /n");
    assert.deepEqual(e.onglets, ["Page /b", "Page /n"]);
  },
  async "change et ferme les onglets"() {
    await clic("nouveau");
    await quand("trois onglets", (e) => e.onglets.length === 3 && e.accueil && e.adresse === "");
    await capture("onglets");
    await js(ui, `document.querySelector("#onglets li .titre").click()`);
    await quand("/b", (e) => e.actif === "Page /b" && e.site);
    assert.equal(await js(ui, "document.hasFocus()"), false, "le clavier va au site");
    await capture("site");
    for (let i = 0; i < 2; i++) {
      await js(ui, `document.querySelector("#onglets li:last-child .fermer").click()`);
      await quand("un onglet de moins", (e) => e.onglets.length === 2 - i);
    }
    await attendre("la vue fermée", async () => !(await pages()).some((p) => p.url === `${site}/n`));
  },
  async "la recherche monte vers l'adresse, et le site n'arrive qu'une fois dessiné"() {
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    await js(ui, `recherche.elements[0].value = "${site}/lent"; recherche.requestSubmit()`);
    assert.equal(await js(ui, `document.querySelectorAll(".vol").length`), 1);
    await pause(200);
    await capture("envol");
    await attendre("l'arrivée", () => js(ui, `!document.querySelector(".vol") && !document.body.classList.contains("vole")`));
    assert.deepEqual(await js(ui, `[dernier.attend, accueil.hidden, accueil.classList.contains("part")]`), [true, false, true], "le fond reste pendant l'attente");
    const page = await vue("/lent");
    await attendre("le site", () => js(ui, `!dernier.attend && accueil.hidden && voile.hidden`));
    assert.equal(await js(page, `performance.getEntriesByName("first-contentful-paint").length`), 1, "jamais montré vide");
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    assert.equal(await js(ui, `getComputedStyle(recherche).visibility`), "visible", "l'accueil suivant est entier");
    await taper(`${site}/vide`);
    await attendre("une page vide se montre aussi", () => js(ui, `dernier.onglets.find((o) => o.id === dernier.actif).titre === "Vide" && !dernier.attend`));
    for (let n = 2; n >= 1; n--) { await js(ui, `document.querySelector("#onglets li:last-child .fermer").click()`); await quand("un de moins", (e) => e.onglets.length === n); }
  },
  async "les onglets passent sur le côté, et le choix est gardé"() {
    const page = await vue("/b");
    await place(page, RAIL, HAUT);
    await disposer();
    await place(page, COLONNE, BANDE);
    const lu = () => JSON.parse(fs.readFileSync(path.join(donnees, "reglages.json"), "utf8")).cote;
    assert.equal(lu(), true);
    await capture("cote-site");
    await disposer();
    await place(page, RAIL, HAUT);
    assert.equal(lu(), false);
  },
  async "la barre de gauche s'affiche si on la demande, à la place du bouton"() {
    const page = await vue("/b");
    const vus = () => js(ui, `[".z-rail", "#espace"].map((s) => document.querySelector(s).offsetWidth > 0).join()`);
    assert.equal(await vus(), "false,true");
    await regler("rail", "true");
    await place(page, 60, HAUT);
    assert.equal(await vus(), "true,false");
    await disposer();
    await place(page, 60 + COLONNE, BANDE);
    await capture("barre-cote");
    await disposer();
    await regler("rail", "false");
    await place(page, 0, HAUT);
    assert.equal(await vus(), "false,true");
  },
  async "la fenêtre s'agrandit et revient"() {
    const page = await vue("/b");
    const avant = await taille(ui);
    await clic("agrandir");
    await attendre("agrandie", () => js(ui, `document.body.classList.contains("agrandie") && innerWidth >= screen.availWidth - 1 && innerHeight <= screen.availHeight`));
    await place(page, RAIL, HAUT);
    await clic("agrandir");
    await attendre("la taille d'avant", async () => String(await taille(ui)) === String(avant));
    await place(page, RAIL, HAUT);
  },
  async "l'icône du site remplace sa lettre"() {
    const src = () => js(ui, `document.querySelector("#onglets [aria-current] .fav img")?.src.slice(0, 22) ?? ""`);
    assert.equal(await src(), "");
    await taper(`${site}/icone`);
    await attendre("l'icône", async () => (await src()) === "data:image/png;base64,");
    await taper(`http://localhost:${port}/b`); // autre site, sans icône
    await quand("/b", (e) => e.actif === "Page /b");
    await attendre("la lettre", async () => (await src()) === "");
    await taper(`${site}/icone`);
    await attendre("l'icône revenue", async () => (await src()) === "data:image/png;base64,");
    await taper(`${site}/b`);
    await quand("/b", (e) => e.actif === "Page /b" && e.adresse === `${site}/b`);
  },
  async "l'étoile ajoute un favori, l'accueil l'ouvre, le renomme et le retire"() {
    const lu = () => JSON.parse(fs.readFileSync(path.join(donnees, "favoris.json"), "utf8")).favoris;
    const etoile = () => js(ui, `document.getElementById("etoile").getAttribute("aria-pressed")`);
    const noms = () => js(ui, `[...document.querySelectorAll("#racc .carre:not(.plus)")].map((b) => b.title)`);
    for (const p of ["/b", "/icone"]) {
      await taper(site + p);
      await quand(p, (e) => e.actif === `Page ${p}` && !e.charge);
      if (p === "/icone") await attendre("son icône", () => js(ui, `!!document.querySelector("#onglets .fav img")`));
      assert.equal(await etoile(), "false");
      await clic("etoile");
      await attendre("l'étoile pleine", async () => (await etoile()) === "true");
    }
    assert.deepEqual(lu().map((f) => [f.adresse, f.icone.slice(0, 15)]), [[`${site}/b`, ""], [`${site}/icone`, "data:image/png;"]]);
    await disposer();
    await attendre("les raccourcis de la colonne", () => js(ui, `document.querySelectorAll("#racc .carre:not(.plus)").length === 2`));
    await capture("cote-favoris");
    await disposer();
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    assert.deepEqual(await noms(), ["Page /b", "Page /icone"]);
    await capture("favoris");
    await js(ui, `document.querySelector("#racc .carre").click()`);
    await quand("le favori ouvert ici", (e) => e.actif === "Page /b" && e.onglets.length === 2);
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    await js(ui, `document.querySelector("#liste-favoris .page").dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true }))`);
    await quand("le favori à côté", (e) => e.onglets.length === 4 && e.actif === "Page /b");
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    // Dans le volet : accès rapide, nom, ajout et retrait, par le menu de chaque favori.
    await js(ui, `document.querySelector("#racc .plus").click()`);
    await attendre("le volet", () => js(ui, `document.querySelectorAll("#liste-favoris .favori").length === 2 && document.getElementById("volet-titre").textContent === T.favorisCourt`));
    const menuFavori = (n) => js(ui, `choixFavori(favoris[${n}])`);
    const choisirPour = async (n, texte) => { const m = await menuFavori(n); await choisir(m, m.findIndex((c) => c.texte === texte)); };
    const T = await js(ui, `({ accesRapide: T.accesRapide, renommer: T.renommer, retirer: T.retirer })`);
    await choisirPour(0, T.accesRapide);
    await attendre("un seul en accès rapide", async () => (await noms()).join() === "Page /icone" && lu().length === 2 && lu()[0].montre === false);
    await choisirPour(0, T.accesRapide);
    await attendre("les deux", async () => (await noms()).length === 2);
    const saisir = (texte) => js(ui, `(() => { const n = document.activeElement; n.value = ${JSON.stringify(texte)}; n.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); })()`);
    const saisie = () => attendre("le nom à saisir", () => js(ui, `document.activeElement.matches("#liste-favoris input.nom")`));
    await choisirPour(0, T.renommer);
    await saisie();
    await saisir("<b>Mon nom</b>");
    await attendre("le nom gardé", async () => lu()[0].titre === "<b>Mon nom</b>");

    // Les dossiers.
    const contenu = () => JSON.parse(fs.readFileSync(path.join(donnees, "favoris.json"), "utf8"));
    await clic("nouveau-dossier");
    await saisie();
    await saisir("<i>Cuisine");
    await attendre("le dossier nommé", async () => contenu().dossiers[0]?.nom === "<i>Cuisine");
    const glisser = (de, vers) => js(ui, `(() => {
      const li = (cle) => [...document.querySelectorAll("#liste-favoris li")].find((l) => l.dataset.cle === cle), dataTransfer = new DataTransfer();
      const lancer = (ou, genre) => ou.dispatchEvent(new DragEvent(genre, { bubbles: true, cancelable: true, dataTransfer }));
      const source = li(${JSON.stringify(de)}), cible = li(${JSON.stringify(vers)});
      lancer(source, "dragstart");
      const accepte = !lancer(cible, "dragover");
      lancer(cible, "drop"); lancer(source, "dragend");
      return accepte;
    })()`);
    assert.equal(await glisser(`${site}/b`, "1"), true, "le dossier accepte le dépôt");
    await attendre("rangé", async () => lu()[0].dossier === 1 && (await js(ui, `document.querySelectorAll("#liste-favoris .range").length`)) === 1);
    await capture("favoris-dossiers");
    const menu = await js(ui, `choixEspace()`);
    const dossier = menu.find((c) => c.texte === "<i>Cuisine");
    assert.deepEqual(dossier.sous.map((c) => c.texte), ["<b>Mon nom</b>"], "le menu montre le dossier et son contenu");
    assert.ok(menu.some((c) => c.texte === "Page /icone") && !menu.some((c) => c.texte === "<b>Mon nom</b>"));
    await js(ui, `document.querySelector("#liste-favoris .dossier .page").click()`);
    assert.equal(await js(ui, `document.querySelectorAll("#liste-favoris .range").length`), 0, "replié");
    await js(ui, `document.querySelector("#liste-favoris .dossier .page").click()`);
    await glisser(`${site}/b`, `${site}/icone`);
    await attendre("sorti", () => lu()[0].dossier === null);
    await choisir([{ commande: { action: "rangerFavori", adresse: `${site}/b`, dossier: 1 } }], 0);
    await attendre("rangé encore", () => lu()[0].dossier === 1);
    const duDossier = await js(ui, `choixDuDossier(dossiers[0])`);
    await choisir(duDossier, 1);
    await attendre("le dossier supprimé, pas ses favoris", () => contenu().dossiers.length === 0 && lu().length === 2 && lu()[0].dossier === null);

    await choisirPour(1, T.retirer);
    await attendre("le retrait", async () => lu().length === 1);
    await js(ui, `document.querySelector("#ajouter-site input").value = "localhost:${port}/n"; document.getElementById("ajouter-site").requestSubmit()`);
    await attendre("le site ajouté", async () => lu()[1]?.adresse === `http://localhost:${port}/n`);
    await choisirPour(1, T.retirer);
    await attendre("son retrait", async () => lu().length === 1);
    await clic("volet-fermer");
    assert.deepEqual(await noms(), ["<b>Mon nom</b>"]);
    // On retrouve un seul onglet, sur /b, et l'étoile y retire le favori.
    for (let n = 4; n >= 1; n--) {
      await js(ui, `document.querySelector("#onglets li:last-child .fermer").click()`);
      await quand("un onglet de moins", (e) => e.onglets.length === n);
    }
    await taper(`${site}/b`);
    await quand("/b", (e) => e.actif === "Page /b");
    assert.equal(await etoile(), "true");
    await clic("etoile");
    await attendre("l'étoile vide", async () => (await etoile()) === "false" && lu().length === 0);
  },
  async "les pubs sont bloquées, cachées et comptées, sauf si on le coupe sur le site"() {
    const bouclier = () => js(ui, `document.getElementById("bouclier").innerText.trim()`);
    const vus = async () => js(await vue("/journal"), `["#texte", "#pub-fixe", ".pub-generale"].map((s) => document.querySelector(s).offsetHeight > 0)`);
    await taper(`${site}/journal`);
    await quand("le journal", (e) => e.actif === "Journal" && !e.charge);
    await attendre("5 blocages", async () => (await bouclier()) === "5");
    assert.deepEqual(passees, []);
    await attendre("les emplacements cachés", async () => String(await vus()) === "true,false,false");
    await capture("bouclier");
    await clic("bouclier");
    await attendre("tout revient", async () => new Set(passees).size === 5 && String(await vus()) === "true,true,true");
    assert.match(await bouclier(), /Désactivé|Off/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(donnees, "reglages.json"), "utf8")).sans_blocage, ["127.0.0.1"]);
    passees.length = 0;
    await clic("bouclier");
    await attendre("de nouveau 5", async () => (await bouclier()) === "5");
    assert.deepEqual(passees, []);
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    assert.equal(await js(ui, `document.getElementById("bloques").textContent`), "10");
    await capture("bilan");
    await js(ui, `document.querySelector("#onglets li:last-child .fermer").click()`);
    await quand("un onglet", (e) => e.onglets.length === 1);
    await taper(`${site}/b`);
    await quand("/b", (e) => e.actif === "Page /b");
  },
  async "un site ne commande pas le navigateur"() {
    const page = await vue("/b");
    assert.equal(await js(page, "typeof window.ipc"), "undefined");
    await js(page, `for (const m of ['{"action":"nouveau"}', '{"action":"fermer","id":1}']) { window.chrome?.webview?.postMessage(m); window.chrome?.webview?.postMessage(JSON.parse(m)); }`);
    assert.equal(await js(page, `fetch("${INTERFACE}app.js").then(() => "lue", () => "refusée")`), "refusée");
    await js(page, `for (const u of ["file:///C:/Windows/win.ini", "edge://settings", "javascript:1"]) { try { window.open(u) } catch {} }`);
    await js(page, `try { location.href = "file:///C:/Windows/win.ini" } catch {}`);
    await pause(600);
    const e = await etat();
    assert.deepEqual([e.onglets, e.adresse], [["Page /b"], `${site}/b`]);
    // Aller sur l'adresse de l'interface ne donne pas l'interface.
    await js(page, `setTimeout(() => location.href = "${INTERFACE}")`);
    await quand("une erreur", (e) => e.erreur || e.actif !== "Page /b");
    const intrus = (await pages()).filter((p) => p.url === INTERFACE && p.id !== ui.id);
    for (const p of intrus) assert.equal(await js(p, `!!document.getElementById("barre")`), false);
  },
  async "une vidéo peut passer en plein écran"() {
    await taper(`${site}/b`);
    await quand("/b", (e) => e.actif === "Page /b" && !e.erreur && e.site);
    const page = await vue("/b");
    await js(page, "document.documentElement.requestFullscreen()");
    await attendre("tout l'écran", () => js(page, "innerHeight >= screen.height - 1"));
    await js(page, "document.exitFullscreen()");
    await attendre("la fenêtre normale", () => js(page, `innerHeight < screen.height - ${HAUT}`));
  },
  async "une fenêtre de connexion garde le lien avec sa page"() {
    const page = await vue("/b");
    await js(page, `void (window.petite = window.open("/connexion", "c", "width=420,height=320"))`);
    const petite = await vue("/connexion");
    assert.equal(await js(petite, "!!window.opener"), true);
    assert.equal(await js(petite, "typeof window.ipc"), "undefined");
    assert.equal((await etat()).onglets.length, 1);
    await js(page, "petite.close()");
    await attendre("sa fermeture", async () => !(await pages()).some((p) => p.url === `${site}/connexion`));
  },
  async "un titre piégé reste du texte"() {
    await taper(`${site}/a`);
    await quand("/a", (e) => e.actif === "Page /a");
    await js(await vue("/a"), `document.title = '<img src=x onerror="document.title=1">"); alert(1); ("\\u2028'`);
    await quand("le titre tel quel", (e) => e.actif.startsWith("<img src=x"));
    assert.equal(await js(ui, `document.querySelectorAll('img[src="x"]').length`), 0);
  },
  async "un téléchargement et une 404 ne sont pas des pannes"() {
    const page = await vue("/a");
    await js(page, `document.getElementById("f").click()`);
    await pause(800);
    let e = await etat();
    assert.deepEqual([e.erreur, e.site], ["", true]);
    await taper(`${site}/404`);
    e = await quand("la page 404 du site", (e) => e.actif === "Page /404");
    assert.equal(e.erreur, "");
  },
  async "les pannes montrent notre page, puis réessaient"() {
    const coupe = http.createServer((q, r) => r.setHeader("Content-Type", "text/html").end("<title>Revenu</title>"));
    const p = await ecouter(coupe);
    await new Promise((r) => coupe.close(r));
    await taper(`http://127.0.0.1:${p}/`);
    await quand("connexion refusée", (e) => /impossible|connect/i.test(e.erreur) && !e.site);
    await capture("erreur");
    await new Promise((r) => coupe.listen(p, "127.0.0.1", r));
    await clic("reessayer");
    await quand("la page revenue", (e) => e.actif === "Revenu" && !e.erreur);
    coupe.closeAllConnections();
    coupe.close();
    await taper("http://n-existe-pas.invalid/");
    await quand("nom introuvable", (e) => /introuvable|not found/i.test(e.erreur));
  },
  async "les volets s'ouvrent à côté du site"() {
    await taper(`${site}/b`);
    await quand("/b", (e) => e.actif === "Page /b" && !e.charge);
    const page = await vue("/b");
    const large = async (l) => attendre(`un site large de ${l}`, async () => Math.abs((await taille(page))[0] - l) <= 1);
    const [l] = await taille(ui);
    // Le site glisse, mais sa page n'est refaite qu'une fois : sinon les pages lourdes saccadent.
    await js(page, `window.refaites = 0; addEventListener("resize", () => refaites++)`);
    await clic("menu");
    await large(l - RAIL - VOLET);
    await clic("menu");
    await large(l - RAIL);
    await attendre("le volet rangé", () => js(ui, `document.getElementById("volet").hidden`));
    assert.equal(await js(page, "refaites"), 2, "une fois à l'ouverture, une fois à la fermeture");
    // Rouvert avant d'être rangé, il reste ouvert.
    for (let n = 0; n < 3; n++) { await clic("menu"); await pause(90); }
    await large(l - RAIL - VOLET);
    await pause(400);
    assert.equal(await js(ui, `document.getElementById("volet").hidden || document.getElementById("volet").inert`), false);
    assert.equal(await js(ui, `document.activeElement.id`), "m-nouveau");
    await capture("volet-menu");
    await clic("menu");
    await large(l - RAIL);
    await clic("menu");
    await large(l - RAIL - VOLET);
    await js(ui, `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await large(l - RAIL);
    await disposer();
    await clic("menu");
    await large(l - COLONNE - VOLET);
    await capture("volet-cote");
    await disposer();
    await large(l - RAIL - VOLET);
    await clic("volet-fermer");
    await large(l - RAIL);
  },
  async "l'historique se cherche, s'ouvre et s'efface"() {
    const noms = () => js(ui, `[...document.querySelectorAll("#visites b")].map((b) => b.textContent)`);
    await clic("historique");
    await attendre("les pages", async () => (await noms())[0] === "Page /b");
    const tous = await noms();
    const adresses = await js(ui, `[...document.querySelectorAll("#visites .page")].map((p) => p.title.split("\\n").at(-1))`);
    assert.equal(new Set(adresses).size, adresses.length, "chaque page une fois");
    assert.ok(tous.includes("Journal") && tous.some((n) => n.startsWith("<img src=x")) === false);
    await capture("volet-historique");
    await js(ui, `chercher.value = "PAGE icone"; chercher.oninput()`);
    await attendre("une seule page", async () => String(await noms()) === "Page /icone");
    await js(ui, `document.querySelector("#visites .page").click()`);
    await quand("la page ouverte", (e) => e.actif === "Page /icone");
    // Une page qui change d'adresse sans se recharger compte aussi.
    await js(await vue("/icone"), `history.pushState(0, "", "/suite"); document.title = "La suite"`);
    await js(ui, `chercher.value = "suite"; chercher.oninput()`);
    await attendre("la suite", async () => { await js(ui, "chercherVisites()"); return String(await noms()) === "La suite"; });
    await js(ui, `document.querySelector("#visites .fermer").click()`);
    await attendre("son retrait", async () => (await noms()).length === 0);
    await js(ui, `chercher.value = ""; chercher.oninput()`);
    await attendre("les autres", async () => (await noms()).length > 3);
    await clic("effacer");
    await pause(200);
    assert.ok((await noms()).length > 3, "le premier clic demande confirmation");
    await clic("effacer");
    await attendre("plus rien", async () => (await noms()).length === 0);
    assert.equal(fs.existsSync(path.join(donnees, "historique.jsonl")), false);
    await clic("historique");
  },
  async "un téléchargement se suit et survit à son onglet"() {
    const lignes = () => js(ui, `[...document.querySelectorAll("#fichiers li")].map((l) => l.innerText.replace(/\\s+/g, " "))`);
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    await taper(`${site}/n`);
    await quand("/n", (e) => e.actif === "Page /n" && !e.charge);
    await js(await vue("/n"), `document.getElementById("g").click()`);
    await clic("telechargements");
    await attendre("sa progression", () => js(ui, `document.querySelector("#fichiers progress")?.value > 0`));
    await capture("volet-telechargements");
    await js(ui, `document.querySelector("#onglets [aria-current]").nextSibling.click()`);
    await quand("l'onglet fermé", (e) => !e.onglets.includes("Page /n"));
    await attendre("la fin", async () => !(await js(ui, `!!document.querySelector("#fichiers progress")`)) && /gros.*3 (Mo|MB)/.test((await lignes())[0]));
    assert.equal(fs.statSync(path.join(donnees, "gros.bin")).size, 3e6);
    await attendre("la vue cachée partie", async () => !(await pages()).some((p) => p.url === "about:blank"));
    await js(ui, `document.querySelector("#fichiers .fermer").click()`);
    await attendre("le retrait", async () => !/gros/.test(String(await lignes())));
    assert.ok(fs.existsSync(path.join(donnees, "gros.bin")), "le fichier reste");
    await clic("telechargements");
  },
  async "quitter pendant un téléchargement demande confirmation"() {
    await taper(`${site}/b`);
    await quand("/b", (e) => e.actif === "Page /b" && !e.charge);
    await js(await vue("/b"), `document.getElementById("g").click()`);
    await attendre("le début", () => js(ui, `document.getElementById("telechargements").classList.contains("actif")`));
    await clic("quitter");
    await attendre("l'avertissement", () => js(ui, `document.getElementById("avis").offsetHeight > 0`));
    await pause(300);
    assert.equal(sortie, undefined);
    await capture("volet-quitter");
    await js(ui, `document.querySelector("#fichiers .actions button").click()`);
    await attendre("l'annulation", () => js(ui, `/Annulé|Canceled/.test(document.getElementById("fichiers").innerText) && document.getElementById("avis").hidden`));
    await clic("volet-fermer");
  },
  async "fermer le dernier onglet quitte"() {
    await js(ui, `setTimeout(() => document.querySelector("#onglets .fermer").click())`);
    await attendre("la sortie", () => sortie !== undefined);
    assert.equal(sortie, 0);
  },
};

const veille = {
  async "les onglets oubliés se figent, sauf son et téléchargement"() {
    for (const nom of ["simple", "texte", "son", "telecharge"]) {
      if (nom !== "simple") await clic("nouveau");
      await taper(`${site}/veille/${nom}`);
      await quand(nom, (e) => e.actif === nom && !e.charge);
      const page = await vue(`/veille/${nom}`);
      if (nom === "simple") await js(page, "scrollTo(0, 1200)");
      if (nom === "texte") await js(page, `t.value = "brouillon"`);
      // 10 Hz, très faible : personne ne l'entend, mais c'est du son pour le moteur (`--mute-audio` le lui cacherait).
      if (nom === "son") await js(page, `(async () => { const c = new AudioContext(), g = c.createGain(), o = c.createOscillator(); g.gain.value = 0.001; o.frequency.value = 10; o.connect(g).connect(c.destination); o.start(); await c.resume(); })()`);
      if (nom === "telecharge") await js(page, "g.click()");
    }
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    const endormis = () => js(ui, `[...document.querySelectorAll("#onglets .veille b")].map((b) => b.textContent).join()`);
    await attendre("deux onglets endormis", async () => (await endormis()) === "simple,texte");
    await capture("veille");
    await pause(500);
    const age = (nom) => Date.now() - battements[nom];
    assert.ok(age("simple") > 400 && age("texte") > 400, "figés pour de vrai");
    assert.ok(age("son") < 1500, "le son continue");
  },
  async "fermé ensuite, sauf s'il contient un texte commencé"() {
    await attendre("la vue de « simple » fermée", async () => !(await pages()).some((p) => p.url.endsWith("/veille/simple")));
    await pause(700);
    for (const nom of ["texte", "son"]) assert.ok((await pages()).some((p) => p.url.endsWith(`/veille/${nom}`)), nom);
  },
  async "au retour, chacun reprend où il en était"() {
    const aller = (nom) => js(ui, `[...document.querySelectorAll("#onglets .titre")].find((t) => t.lastChild.textContent === "${nom}").click()`);
    await aller("texte");
    await quand("texte", (e) => e.actif === "texte" && e.site);
    await attendre("sa reprise", async () => Date.now() - battements.texte < 300);
    assert.equal(await js(await vue("/veille/texte"), "t.value"), "brouillon");
    await aller("simple");
    await quand("simple", (e) => e.actif === "simple" && !e.charge && e.site);
    const page = await vue("/veille/simple");
    await attendre("sa place dans la page", async () => (await js(page, "scrollY")) === 1200);
    assert.deepEqual([chargements.simple, chargements.texte], [2, 1]);
    assert.equal(await js(ui, `document.querySelector("#onglets [aria-current]").parentElement.classList.contains("veille")`), false);
    assert.equal(fs.readFileSync(path.join(donnees, "historique.jsonl"), "utf8").split("veille/simple").length - 1, 1, "une seule visite");
    // Quitter un onglet en ouvrant un lien compte aussi.
    await js(page, `Object.assign(document.createElement("a"), { href: "/b", target: "_blank" }).click()`);
    await quand("le lien", (e) => e.actif === "Page /b");
    await attendre("« simple » rendormi", () => js(ui, `[...document.querySelectorAll("#onglets .veille b")].some((b) => b.textContent === "simple")`));
  },
};

const espaces = {
  async "les onglets d'un même site partagent un processus"() {
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${debogage}/json/version`)).json();
    const compter = async () => (await cdp({ id: "moteur", webSocketDebuggerUrl }, "SystemInfo.getProcessInfo")).processInfo.filter((p) => p.type === "renderer").length;
    const ouvrir = async (n) => { await clic("nouveau"); await quand("l'accueil", (e) => e.accueil); await taper(`${site}/partage${n}`); await vue(`/partage${n}`); };
    await ouvrir(1);
    await pause(1500); // le moteur en prépare un d'avance
    const avant = await compter();
    for (const n of [2, 3, 4]) await ouvrir(n);
    await pause(1500);
    assert.ok(await compter() <= avant, `${await compter()} processus, ${avant} avec un seul onglet`);
    await js(ui, `document.querySelectorAll("#onglets li[data-id]").forEach((l) => l.textContent.includes("/partage") && l.querySelector(".fermer").click())`);
    await quand("les onglets fermés", (e) => e.onglets.length === 1);
  },
  async "chaque espace a ses connexions, ses onglets, ses favoris et son historique"() {
    const changer = (nom) => js(ui, `document.querySelector('#autres [data-espace="${nom}"]').click()`);
    const ouvrir = async (chemin, titre) => { await taper(site + chemin); await quand(titre, (e) => e.actif === titre && !e.charge); };
    const favoris = () => js(ui, `document.querySelectorAll("#racc .carre:not(.plus)").length`);
    const [perso, travail] = ["personnel", "travail"];
    const decor = () => js(ui, `[document.body.dataset.c, document.querySelector("#ici small").textContent, getComputedStyle(document.querySelector(".z-onglets")).backgroundColor].join("|")`);
    const avant = await decor();
    await ouvrir("/connecter/alice", "connecté");
    await ouvrir("/qui", "alice");
    await clic("etoile");
    await attendre("le favori", async () => (await favoris()) === 1);
    await capture("espace-haut");

    await changer(travail);
    await quand("un espace neuf", (e) => e.accueil && e.onglets.length === 1);
    assert.equal(await favoris(), 0);
    const [ici, la] = [avant.split("|"), (await decor()).split("|")];
    assert.ok(ici.every((v, i) => v !== la[i]), `${ici} / ${la} : couleur, nom et teinte changent`);
    await capture("espace-travail");
    await ouvrir("/qui", "personne");
    await ouvrir("/connecter/bob", "connecté");
    await ouvrir("/qui", "bob");
    await js(await vue("/qui"), "1");

    await changer(perso);
    await quand("retour", (e) => e.actif === "alice" && e.onglets.length === 1 && e.site);
    assert.equal(await favoris(), 1);
    await clic("recharger");
    await pause(400);
    assert.equal((await etat()).actif, "alice");
    const lignes = (d) => fs.readFileSync(path.join(donnees, d, "historique.jsonl"), "utf8");
    assert.ok(lignes("").includes("alice") && !lignes("").includes("bob"));
    assert.ok(lignes("espaces/travail").includes("bob") && !lignes("espaces/travail").includes("alice"));
  },
  async "fermer le dernier onglet d'un espace garde les autres espaces"() {
    await js(ui, `document.querySelector("#onglets .fermer").click()`);
    await quand("l'accueil", (e) => e.accueil && e.onglets.length === 1);
    assert.equal(sortie, undefined);
  },
  async "un raccourci déjà ouvert ramène à son onglet, sinon il s'ouvre à côté"() {
    const raccourci = () => js(ui, `document.querySelector("#racc .carre").click()`);
    await raccourci();
    await quand("ouvert sur l'accueil", (e) => e.actif === "alice" && e.onglets.length === 1);
    await clic("nouveau");
    await quand("deux onglets", (e) => e.onglets.length === 2 && e.accueil);
    await raccourci();
    await quand("le premier onglet", (e) => e.onglets.length === 2 && e.actif === "alice");
  },
  async "un espace se crée, se nomme, se colore et se supprime avec ses données"() {
    const lu = () => JSON.parse(fs.readFileSync(path.join(donnees, "espaces.json"), "utf8")).espaces;
    const ligne = (n, quoi) => js(ui, `document.querySelectorAll("#liste-espaces li")[${n}].querySelector(${JSON.stringify(quoi)}).click()`);
    const menu = await js(ui, `choixEspace()`);
    assert.equal(menu.filter((c) => c.commande?.action === "changerEspace").length, 2);
    await choisir(menu, menu.length - 1);
    await attendre("le volet des espaces", () => js(ui, `document.getElementById("volet-titre").textContent === T.espacesCourt || document.querySelector("[data-nom=espaces]").offsetWidth > 0`));
    await clic("nouvel-espace");
    await attendre("son nom à saisir", () => js(ui, `document.body.dataset.c === "violet" && document.activeElement === document.querySelector("#nom-espace input")`));
    await js(ui, `document.activeElement.value = "<b>Club"; document.getElementById("nom-espace").requestSubmit(); document.querySelector("#nom-espace input").dispatchEvent(new Event("change"))`);
    await attendre("le nom", async () => lu()[2]?.nom === "<b>Club" && (await js(ui, `document.querySelector("#ici small").textContent`)) === "<b>Club");
    await js(ui, `document.querySelector("#couleurs [data-c=vert]").click()`);
    await attendre("la couleur", async () => lu()[2].couleur === "vert" && (await js(ui, `document.body.dataset.c`)) === "vert");
    await taper(`${site}/connecter/carl`);
    await quand("connecté", (e) => e.actif === "connecté");
    await disposer();
    await capture("espace-cote");
    await disposer();
    const { id } = lu()[2];
    const profil = path.join(donnees, "EBWebView", `WV2Profile_${id}`);
    assert.ok(fs.existsSync(profil) && fs.existsSync(path.join(donnees, "espaces", id)));
    await ligne(2, ".fermer");
    await capture("espace-supprimer");
    assert.equal(lu().length, 3, "la croix demande confirmation");
    assert.ok((await js(ui, `document.querySelector("#liste-espaces .question").textContent`)).includes("<b>Club"));
    await ligne(2, ".actions button");
    await attendre("deux espaces", async () => lu().length === 2);
    await quand("l'espace d'origine", (e) => e.onglets.length === 2);
    assert.equal(fs.existsSync(path.join(donnees, "espaces", id)), false);
    await clic("volet-fermer");
    await js(ui, `setTimeout(() => document.getElementById("quitter").click())`);
    await attendre("la sortie", () => sortie !== undefined);
    await attendre("le profil effacé du disque", () => !fs.existsSync(profil) || fs.readdirSync(profil).length === 0);
  },
};

const groupes = {
  async "les textes restent lisibles dans les cinq couleurs, en clair et en sombre"() {
    const faibles = [];
    for (const [theme, teinte] of [["light", "graphite"], ["dark", "graphite"], ["dark", "nuit"]]) {
      await cdp(ui, "Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
      await js(ui, `document.documentElement.dataset.sombre = "${teinte}"`);
      faibles.push(...await js(ui, `(() => {
        const t = document.createElement("canvas").getContext("2d", { willReadFrequently: true }), sonde = document.createElement("i"), avant = document.body.dataset.c;
        document.body.append(sonde);
        const lum = (v) => {
          sonde.style.color = "var(" + v + ")";
          t.fillStyle = getComputedStyle(sonde).color; t.fillRect(0, 0, 1, 1);
          const [r, g, b] = [...t.getImageData(0, 0, 1, 1).data].map((x) => (x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const faibles = [];
        for (const c of COULEURS) {
          document.body.dataset.c = c;
          for (const [a, b] of [["--texte", "--coque"], ["--doux", "--coque"], ["--doux", "--fond"], ["--doux", "--barre"], ["--doux", "--carte"], ["--doux", "--champ"], ["--sur", "--e"]]) {
            const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p), r = (x + 0.05) / (y + 0.05);
            if (r < 4.5) faibles.push([${JSON.stringify(`${theme} ${teinte}`)}, c, a, b, r.toFixed(2)].join(" "));
          }
        }
        document.body.dataset.c = avant; sonde.remove();
        return faibles;
      })()`));
    }
    assert.deepEqual(faibles, []);
  },
  async "Maj+clic choisit une suite d'onglets, Ctrl+clic un par un"() {
    for (const [i, p] of ["/a", "/b", "/c", "/d", "/e"].entries()) {
      if (i) await clic("nouveau");
      await taper(site + p);
      await quand(p, (e) => e.actif === `Page ${p}` && !e.charge);
    }
    await cliquer(1);
    await quand("/b", (e) => e.actif === "Page /b");
    await cliquer(3, { shiftKey: true });
    assert.deepEqual(await choisis(), [1, 2, 3]);
    await cliquer(2, { shiftKey: true });
    assert.deepEqual(await choisis(), [1, 2], "la suite part toujours du même onglet");
    await cliquer(4, { ctrlKey: true });
    await cliquer(2, { ctrlKey: true });
    assert.deepEqual(await choisis(), [1, 4]);
    assert.equal((await etat()).actif, "Page /b", "choisir ne change pas de page");
    await capture("selection");
    await js(ui, `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
    assert.deepEqual(await choisis(), []);
  },
  async "la sélection devient un groupe, à nommer tout de suite"() {
    await cliquer(3, { shiftKey: true });
    await choisir(await menuOnglets(), 0);
    await attendre("le champ du nom", () => js(ui, `document.activeElement.matches(".tete-groupe input")`));
    await js(ui, `document.activeElement.value = "Vacances"; document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))`);
    await attendre("son nom", async () => (await js(ui, `document.querySelector(".etiquette").textContent`)) === "Vacances");
    assert.deepEqual(await choisis(), [], "la sélection a servi");
    assert.deepEqual(await rangs(), [0, 1, 1, 1, 0]);
    await alignes();
    await capture("groupe");
  },
  async "un groupe replié garde l'onglet affiché, et tout reste aligné"() {
    const visibles = () => js(ui, `[...document.querySelectorAll("#onglets li[data-id]")].filter((l) => l.offsetWidth).length`);
    const avant = await alignes();
    await js(ui, `document.querySelector(".etiquette").click()`);
    await attendre("replié", async () => (await visibles()) === 3);
    await cliquer(0);
    await attendre("tout à fait replié", async () => (await visibles()) === 2);
    assert.equal(await js(ui, `document.querySelector(".etiquette").textContent`), "Vacances · 3");
    assert.equal(await alignes(), avant, "le nom ne bouge pas");
    await capture("groupe-replie");
    await disposer();
    await capture("groupe-replie-cote");
    await js(ui, `document.querySelector(".etiquette").click()`);
    await attendre("déplié", async () => (await visibles()) === 5);
    await capture("groupe-cote");
    await disposer();
  },
  async "un lien reste dans le groupe ; on en sort, on le colore, on le ferme"() {
    await cliquer(1);
    await quand("/b", (e) => e.actif === "Page /b");
    await js(await vue("/b"), `document.getElementById("n").click()`);
    await quand("/n", (e) => e.actif === "Page /n" && e.onglets.length === 6);
    assert.deepEqual(await rangs(), [0, 1, 1, 1, 1, 0]);
    const sortir = (await js(ui, `choixOnglets([dernier.actif])`)).filter((c) => c.commande);
    assert.deepEqual(sortir.map((c) => c.commande.action), ["grouper", "accoler", "degrouper"]);
    await choisir(sortir, 2);
    await attendre("sorti, derrière", async () => String(await rangs()) === "0,1,1,1,0,0");
    const menu = await js(ui, `choixGroupe(dernier.groupes[0])`);
    await choisir(menu, menu.findIndex((c) => c.commande?.couleur === "rouge"));
    await attendre("rouge", () => js(ui, `document.querySelector(".tete-groupe").dataset.c === "rouge"`));
    await choisir(menu, menu.length - 1);
    await quand("trois onglets", (e) => e.onglets.length === 3);
    assert.equal(await js(ui, `document.querySelectorAll(".tete-groupe").length`), 0);
    await attendre("leurs vues fermées", async () => !(await pages()).some((p) => /\/[bcd]$/.test(p.url)));
  },
};

const session = {
  async "onglets, groupes et espaces reviennent après avoir quitté"() {
    const changer = (nom) => js(ui, `document.querySelector('#autres [data-espace="${nom}"]').click()`);
    const icone = (n) => js(ui, `!!${LI}[${n}].querySelector(".fav img")`);
    for (const [i, p] of ["/veille/un", "/icone", "/veille/trois"].entries()) {
      if (i) await clic("nouveau");
      await taper(site + p);
      await quand(p, (e) => e.actif === (i === 1 ? "Page /icone" : p.slice(8)));
    }
    await attendre("l'icône", () => icone(1));
    await js(ui, `window.ipc.postMessage(JSON.stringify({ action: "grouper", ids: dernier.onglets.slice(0, 2).map((o) => o.id), groupe: null }))`);
    await attendre("le groupe", async () => String(await rangs()) === "1,1,0");
    await js(ui, `window.ipc.postMessage(JSON.stringify({ action: "renommerGroupe", id: 1, nom: "Vacances" }))`);
    await changer("travail");
    await quand("l'autre espace", (e) => e.accueil && e.onglets.length === 1);
    await taper(`${site}/a`);
    await quand("/a", (e) => e.actif === "Page /a");
    await changer("personnel");
    await quand("le retour", (e) => e.actif === "trois" && e.onglets.length === 3);
    await attendre("l'icône gardée d'un espace à l'autre", () => icone(1));

    await js(ui, `setTimeout(() => document.getElementById("quitter").click())`);
    await attendre("la sortie", () => sortie !== undefined);
    await attendre("le moteur arrêté", () => pages().then(() => false, () => true));
    const avant = { ...chargements };
    const visites = () => fs.readFileSync(path.join(donnees, "historique.jsonl"), "utf8").trim().split("\n").length;
    const nombre = visites();
    lancer();
    await demarrer();
    const e = await quand("les trois onglets", (e) => e.onglets.length === 3 && e.actif === "trois" && e.site);
    assert.deepEqual(e.onglets, ["un", "Page /icone", "trois"]);
    await attendre("l'onglet affiché rechargé", () => chargements.trois === avant.trois + 1);
    assert.deepEqual(await rangs(), [1, 1, 0]);
    assert.equal(await js(ui, `document.querySelector(".etiquette").textContent`), "Vacances");
    await attendre("son icône", () => icone(1));
    assert.equal(await js(ui, "document.hasFocus()"), false, "le clavier va au site rouvert");
    await capture("session");
    await js(ui, "viserAdresse()"); // puis le clavier au site
    await capture("session-adresse");
    await pause(500);
    assert.equal(chargements.un, avant.un, "les autres attendent qu'on y aille");
    assert.equal(visites(), nombre, "rouvrir n'est pas une visite");
    await cliquer(0);
    await attendre("chargé au clic", () => chargements.un === avant.un + 1);
    await changer("travail");
    await quand("son onglet", (e) => e.actif === "Page /a" && e.site);
    await vue("/a");
  },
  async "une coupure brutale ne perd pas les onglets"() {
    await taper(`${site}/b`);
    await quand("/b", (e) => e.actif === "Page /b");
    await attendre("gardé", () => fs.readFileSync(path.join(donnees, "session.json"), "utf8").includes(`${site}/b`));
    programme.kill();
    await attendre("la coupure", () => sortie !== undefined);
    await attendre("le moteur arrêté", () => pages().then(() => false, () => true));
    lancer();
    await demarrer();
    await quand("/b", (e) => e.actif === "Page /b" && e.site && e.onglets.length === 1);
  },
};
const reglages = {
  async "le bouton de l'accueil change le thème, pour les sites de tous les espaces aussi"() {
    const sombre = (page) => js(page, `matchMedia("(prefers-color-scheme: dark)").matches`);
    const fond = () => js(ui, `getComputedStyle(document.body).backgroundColor`);
    const changer = (nom) => js(ui, `document.querySelector('#autres [data-espace="${nom}"]').click()`);
    const lu = () => JSON.parse(fs.readFileSync(path.join(donnees, "reglages.json"), "utf8"));
    await regler("theme", "clair");
    await attendre("clair", async () => !(await sombre(ui)));
    assert.equal(await js(ui, `document.getElementById("teintes").hidden`), true);
    await taper(`${site}/a`);
    await quand("/a", (e) => e.actif === "Page /a");
    const page = await vue("/a");
    assert.equal(await sombre(page), false);
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    await clic("theme");
    await attendre("sombre partout", async () => (await sombre(ui)) && (await sombre(page)));
    assert.equal(lu().theme, "sombre");
    await changer("travail");
    await quand("l'autre espace", (e) => e.accueil && e.onglets.length === 1);
    await taper(`${site}/b`);
    await quand("/b", (e) => e.actif === "Page /b");
    const autre = await vue("/b");
    assert.equal(await sombre(autre), true, "un espace neuf aussi");
    await changer("personnel");
    await quand("le retour", (e) => e.onglets.length === 2);
    const graphite = await fond();
    await regler("sombre", "nuit");
    await attendre("la nuit bleue", async () => (await fond()) !== graphite && lu().sombre === "nuit");
    await clic("theme");
    await attendre("clair partout", async () => !(await sombre(ui)) && !(await sombre(page)) && !(await sombre(autre)));
    await clic("theme");
    await attendre("sombre", () => sombre(ui));
  },
  async "« À propos » montre la version, les remerciements et toutes les licences"() {
    await clic("menu");
    await clic("m-reglages");
    await clic("m-apropos");
    await attendre("le volet", () => js(ui, `document.getElementById("volet-titre").textContent === T.aproposCourt`));
    assert.match(await js(ui, `document.getElementById("version").textContent`), /^Version \d+\.\d+\.\d+ · .*\d+/);
    await pause(400);
    await capture("apropos");
    await clic("licences");
    const texte = await attendre("les licences", () => js(ui, `document.getElementById("texte-licences").textContent`));
    for (const t of ["Mozilla Public License Version 2.0", "SIL OPEN FONT LICENSE", "Apache License", "Bill Avery", "Microsoft Corporation"]) assert.ok(texte.includes(t), t);
    // Le texte passe sous l'en-tête du volet.
    await attendre("la page descendue", () => js(ui, `document.getElementById("licences").getBoundingClientRect().top < innerHeight / 2`));
    await pause(300);
    await capture("licences");
    await clic("volet-fermer");
  },
  async "les réglages se choisissent dans leur volet et sont gardés"() {
    await clic("menu");
    await clic("m-reglages");
    await attendre("le volet", () => js(ui, `document.getElementById("volet-titre").textContent === T.reglagesCourt && !document.getElementById("teintes").hidden`));
    await js(ui, `moteur.value = "qwant"; moteur.dispatchEvent(new Event("change"))`);
    await regler("accueil", "true");
    const lu = () => JSON.parse(fs.readFileSync(path.join(donnees, "reglages.json"), "utf8"));
    await attendre("gardés", () => lu().accueil && lu().moteur === "qwant");
    await capture("reglages");
    await js(ui, `setTimeout(() => document.getElementById("quitter").click())`);
    await attendre("la sortie", () => sortie !== undefined);
    await attendre("le moteur arrêté", () => pages().then(() => false, () => true));
    lancer();
    await demarrer();
    await quand("l'accueil seul", (e) => e.accueil && e.onglets.length === 1);
    assert.deepEqual(await js(ui, `[matchMedia("(prefers-color-scheme: dark)").matches, document.documentElement.dataset.sombre, moteur.value]`), [true, "nuit", "qwant"]);
  },
};
const profil = {
  async "la bienvenue occupe toute la fenêtre et demande le prénom"() {
    await attendre("la bienvenue", () => js(ui, `document.body.classList.contains("accueille") && document.activeElement === document.getElementById("b-nom")`));
    assert.deepEqual(await js(ui, `(() => { const r = document.getElementById("bienvenue").getBoundingClientRect(); return [r.x, r.y, r.width - innerWidth, r.height - innerHeight]; })()`), [0, 0, 0, 0]);
    const dessus = (id) => js(ui, `(() => { const r = document.getElementById("${id}").getBoundingClientRect(); return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("#${id}"); })()`);
    assert.deepEqual([await dessus("quitter"), await dessus("nouveau"), await dessus("espace")], [true, false, false], "seuls les boutons de la fenêtre restent");
    assert.equal(await js(ui, `document.querySelector(".z-rail").inert && document.querySelector(".z-onglets").inert`), true, "le clavier ne passe pas derrière");
    await capture("bienvenue");
    const taille = await js(ui, `[innerWidth, innerHeight]`);
    await cdp(ui, "Emulation.setDeviceMetricsOverride", { width: 560, height: 360, deviceScaleFactor: 1, mobile: false });
    assert.ok(await js(ui, `(() => { const b = document.getElementById("bienvenue"); b.scrollTop = 9999; const r = document.getElementById("b-tard").getBoundingClientRect(); return b.scrollWidth <= 560 && r.bottom <= 360 && r.top >= 0; })()`), "tout reste atteignable dans une petite fenêtre");
    await capture("bienvenue-petite");
    await cdp(ui, "Emulation.clearDeviceMetricsOverride");
    await attendre("la taille d'avant", async () => String(await js(ui, `[innerWidth, innerHeight]`)) === String(taille));
    await js(ui, `(() => { const c = document.getElementById("b-nom"); c.value = "<b>Zoé"; c.dispatchEvent(new Event("input")); })()`);
    assert.equal((await js(ui, `document.getElementById("b-titre").textContent`)).split(", ")[1], "<b>Zoé", "le nom s'affiche pendant qu'on le tape");
    await js(ui, `document.querySelector("#b-forme .teintes [data-c=violet]").click()`);
    await attendre("la couleur", () => js(ui, `document.querySelector("#b-forme .avatar").dataset.c === "violet"`));
    assert.equal(await js(ui, `document.getElementById("b-nom").value`), "<b>Zoé", "choisir une couleur garde le nom tapé");
    await capture("bienvenue-nom");
    await js(ui, `document.getElementById("b-forme").requestSubmit()`);
    await attendre("l'accueil", () => js(ui, `document.getElementById("bienvenue").hidden && !document.querySelector("[inert]") && document.activeElement === document.getElementById("recherche").elements[0]`));
    assert.match(await js(ui, `document.getElementById("salut").textContent`), /^\S+, <b>Zoé$/);
    assert.deepEqual([lireProfil().nom, lireProfil().couleur, lireProfil().fait], ["<b>Zoé", "violet", true]);
    assert.equal(await js(ui, `document.querySelectorAll("#accueil li").length`), 0, "pas de liste sur l'accueil");
    await capture("accueil");
  },
  async "le texte reste lisible sur chaque fond, à toute heure"() {
    const faibles = [];
    for (const theme of ["light", "dark"]) {
      await cdp(ui, "Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
      await pause(300);
      faibles.push(...await js(ui, `(() => {
        const toile = document.getElementById("fond"), c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true }), faibles = [], scene = Fond.scene;
        [c.width, c.height] = [160, 24];
        const lum = ([r, g, b]) => { [r, g, b] = [r, g, b].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        x.fillStyle = getComputedStyle(document.body).color; x.fillRect(0, 0, 1, 1);
        const texte = lum(x.getImageData(0, 0, 1, 1).data), o = toile.getBoundingClientRect(), k = toile.width / o.width;
        for (const nom of Fond.noms) for (let heure = 0; heure < 24; heure += ["etang", "aurore", "recif"].includes(nom) ? 24 : 1.5) {
          Fond.regler({ scene: nom, heure });
          for (const [id, min] of [["ou", 4.5], ["salut", 3]]) {
            const r = document.getElementById(id).getBoundingClientRect();
            x.drawImage(toile, (r.x - o.x) * k, (r.y - o.y) * k, r.width * k, r.height * k, 0, 0, 160, 24);
            const d = x.getImageData(0, 0, 160, 24).data, rapports = [];
            for (let i = 0; i < d.length; i += 4) { const [a, b] = [lum(d.subarray(i, i + 3)), texte].sort((p, q) => q - p); rapports.push((a + 0.05) / (b + 0.05)); }
            rapports.sort((a, b) => a - b);
            const pire = rapports[Math.floor(rapports.length * 0.02)];
            if (pire < min) faibles.push([${JSON.stringify(theme)}, nom, heure, id, pire.toFixed(2)].join(" "));
          }
        }
        reglerFond(scene); saluer();
        return faibles;
      })()`));
    }
    await cdp(ui, "Emulation.setEmulatedMedia", { features: [] });
    assert.deepEqual(faibles, []);
  },
  async "le volet change le nom, la photo et le fond"() {
    await clic("moi");
    await attendre("le volet", () => js(ui, `volet === "profil"`));
    await js(ui, `(() => { const c = document.getElementById("p-nom"); c.value = "Zoé"; c.dispatchEvent(new Event("input")); c.dispatchEvent(new Event("change")); })()`);
    await attendre("le nom", async () => lireProfil().nom === "Zoé" && /, Zoé$/.test(await js(ui, `document.getElementById("salut").textContent`)));
    await js(ui, `(async () => { const c = document.createElement("canvas"); c.width = 900; c.height = 500; const x = c.getContext("2d"); x.fillStyle = "teal"; x.fillRect(0, 0, 900, 500); await poserPhoto(await new Promise((r) => c.toBlob(r))); })()`);
    await attendre("la photo", async () => lireProfil().photo.startsWith("data:image/webp") && (await js(ui, `document.querySelector("#moi").style.backgroundImage`)).startsWith('url("data:image/webp'));
    await js(ui, `poserPhoto(new Blob(["pas une image"]))`);
    await capture("profil");
    await js(ui, `document.querySelector("#volet .oter-photo").click()`);
    await attendre("sans photo", async () => lireProfil().photo === "" && (await js(ui, `document.querySelector("#moi span").textContent`)) === "Z");
    const vide = await js(ui, `[...document.querySelectorAll("#fonds canvas")].filter((c) => new Set(c.getContext("2d").getImageData(0, 0, c.width, c.height).data).size < 8).length`);
    assert.equal(vide, 0, "les vignettes sont dessinées");
    await js(ui, `document.querySelector("[data-fond=etang]").click()`);
    await attendre("l'étang", async () => (await js(ui, "Fond.scene")) === "etang" && lireProfil().rythme === "jamais");
    await clic("volet-fermer");
  },
  async "le fond change au bon moment, et ne travaille que quand on le voit"() {
    const scene = () => js(ui, "Fond.scene");
    await clic("nouveau");
    await quand("un deuxième accueil", (e) => e.onglets.length === 2);
    await pause(500);
    assert.equal(await scene(), "etang", "choisi exprès : il reste");
    await js(ui, `document.querySelector('[data-profil="rythme"][data-valeur="onglet"]').click()`);
    await attendre("le rythme", () => lireProfil().rythme === "onglet");
    await clic("nouveau");
    await attendre("le fond suivant", async () => (await scene()) === "mer");
    await js(ui, `dispatchEvent(new Event("focus"))`); // une autre fenêtre a pu passer devant
    const images = async (ms) => { const n = await js(ui, "Fond.images"); await pause(ms); return (await js(ui, "Fond.images")) - n; };
    const vives = await images(1000);
    assert.ok(vives > 5 && vives <= 34, `${vives} images par seconde`);
    await js(ui, `document.querySelector('[data-profil="immobile"][data-valeur="true"]').click()`);
    await attendre("immobile", async () => (await images(300)) === 0);
    await js(ui, `document.querySelector('[data-profil="immobile"][data-valeur="false"]').click()`);
    await attendre("animé", async () => (await images(300)) > 0);
    await taper(`${site}/a`);
    await quand("/a", (e) => e.actif === "Page /a" && e.site);
    await attendre("la transition finie", () => js(ui, "accueil.hidden"));
    assert.equal(await images(600), 0, "rien derrière un site");
  },
  async "le profil est gardé, et la bienvenue passe devant un site rouvert"() {
    const relancer = async () => {
      await js(ui, `setTimeout(() => document.getElementById("quitter").click())`);
      await attendre("la sortie", () => sortie !== undefined);
      await attendre("le moteur arrêté", () => pages().then(() => false, () => true));
    };
    await relancer();
    lancer();
    await demarrer();
    await quand("le site rouvert", (e) => e.actif === "Page /a" && e.site);
    assert.equal(await js(ui, `document.getElementById("bienvenue").hidden && profil.nom`), "Zoé");
    await relancer();
    fs.rmSync(path.join(donnees, "profil.json"));
    lancer();
    await demarrer();
    await attendre("la bienvenue", () => js(ui, `document.body.classList.contains("accueille")`));
    const page = await vue("/a"), visible = () => js(page, `document.visibilityState`);
    await pause(400);
    assert.equal(await visible(), "hidden", "le site attend");
    await clic("b-tard");
    await attendre("le site", async () => (await visible()) === "visible");
    assert.equal(lireProfil().nom, "");
  },
  async "rien ne bouge sur l'accueil quand on est dans un autre programme"() {
    if (await js(ui, `document.getElementById("accueil").hidden`)) { await clic("nouveau"); await quand("l'accueil", (e) => e.accueil); }
    await js(ui, `dispatchEvent(new Event("focus"))`);
    await js(ui, `dispatchEvent(new Event("blur"))`);
    await attendre("les animations arrêtées", () => js(ui, `ailleurs && accueil.classList.contains("fige")`));
    await pause(100);
    const avant = await js(ui, "Fond.images");
    await pause(500);
    assert.equal(await js(ui, "Fond.images"), avant);
  },
};
const scindee = {
  async "le bouton coupe la page en deux et demande quoi mettre à côté"() {
    // Depuis l'accueil : deux côtés à choisir, celui de gauche d'abord.
    await clic("scinder");
    await attendre("deux choix", () => js(ui, `document.querySelectorAll(".choix").length === 2 && document.activeElement === document.querySelector(".pane .choix input") && document.activeElement.closest(".ici") !== null`));
    await capture("deux-choix");
    for (const [n, p] of ["/a", "/b"].entries()) {
      await js(ui, `(() => { const p = document.querySelectorAll(".pane")[${n}]; p.querySelector("input").value = "${site}${p}"; p.querySelector("form").requestSubmit(); })()`);
      await quand(p, (e) => e.actif === `Page ${p}`);
    }
    await moities("/a", "/b");
    await js(ui, `document.querySelector("#onglets [aria-current] + .fermer").click()`);
    await quand("/a seule", (e) => e.onglets.length === 1 && e.site);
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    await clic("scinder");
    await attendre("deux choix", () => js(ui, `document.querySelectorAll(".choix").length === 2`));
    await clic("scinder");
    await quand("renoncer rend l'accueil", (e) => e.accueil && e.onglets.length === 2);
    await js(ui, `document.querySelector("#onglets [aria-current] + .fermer").click()`);
    await quand("un onglet", (e) => e.onglets.length === 1);
    for (const p of ["/a", "/b", "/n"]) {
      if (p !== "/a") { await clic("nouveau"); await quand("l'accueil", (e) => e.accueil); }
      await taper(site + p);
      await quand(p, (e) => e.actif === `Page ${p}` && e.site);
    }
    await cliquer(0);
    await quand("/a", (e) => e.actif === "Page /a");
    // Le clic droit : l'onglet affiché, un autre, ou deux choisis ensemble.
    const droit = (ids) => js(ui, `choixOnglets(${ids}).slice(0, 2).map((c) => c.texte)`);
    assert.deepEqual(await droit("[visibles()[0]]"), await js(ui, "[T.nouveauGroupe(1), T.scinder]"));
    assert.deepEqual(await droit("[visibles()[1]]"), await js(ui, "[T.nouveauGroupe(1), T.scinderAvec]"));
    // Avec Maj, depuis l'onglet affiché : trois, c'est trop ; deux, c'est bon.
    await cliquer(1);
    await quand("/b", (e) => e.actif === "Page /b");
    await cliquer(0, { ctrlKey: true });
    await cliquer(2, { shiftKey: true });
    assert.deepEqual([await choisis(), (await menuOnglets())[1]], [[0, 1, 2], { texte: await js(ui, "T.scinderDeuxAuPlus") }]);
    await cliquer(1);
    await cliquer(2, { shiftKey: true });
    assert.deepEqual([await choisis(), (await menuOnglets())[1].texte], [[1, 2], await js(ui, "T.scinderCesDeux")]);
    await choisir(await menuOnglets(), 1);
    await quand("les deux choisis", (e) => e.actif === "Page /n");
    await moities("/b", "/n");
    await choisir(await js(ui, "choixOnglets([dernier.actif])"), 2);
    await attendre("séparés", () => js(ui, "!dernier.duo"));
    await cliquer(0);
    await quand("/a", (e) => e.actif === "Page /a");
    await clic("scinder");
    await attendre("le choix", () => js(ui, `document.activeElement.matches(".pane.ici .choix input")`));
    assert.deepEqual(await js(ui, `[...document.querySelectorAll(".choix li button > span:last-child")].map((e) => e.textContent)`), ["Page /b", "Page /n"]);
    await moities("/a");
    await capture("choix");
    // Renoncer ne laisse pas d'onglet vide.
    await clic("scinder");
    await quand("comme avant", (e) => e.onglets.length === 3 && e.actif === "Page /a");
    await place(await vue("/a"), RAIL, HAUT);
    await clic("scinder");
    await attendre("le choix", () => js(ui, `!!document.querySelector(".choix")`));
    await js(ui, `[...document.querySelectorAll(".choix li button")].at(-1).click()`);
    await quand("la paire", (e) => e.onglets.join() === "Page /a,Page /n,Page /b" && e.actif === "Page /n");
    await moities("/a", "/n");
    for (const p of ["/a", "/n"]) assert.equal(await js(await vue(p), "document.visibilityState"), "visible");
    await capture("paire");
  },
  async "l'adresse suit la page choisie, et une recherche s'ouvre de son côté"() {
    await cliquer(0);
    await quand("/a", (e) => e.actif === "Page /a" && e.adresse === `${site}/a`);
    assert.equal(await js(ui, `[...document.querySelectorAll(".pane")].map((p) => p.classList.contains("ici")).join()`), "true,false");
    await moities("/a", "/n");
    await taper(`${site}/icone`);
    await quand("à gauche", (e) => e.onglets.join() === "Page /icone,Page /n,Page /b");
    await moities("/icone", "/n");
    // Un lien vers un nouvel onglet ne se glisse pas entre les deux.
    await js(await vue("/icone"), `document.getElementById("n").click()`);
    await quand("derrière", (e) => e.onglets.join() === "Page /icone,Page /n,Page /n,Page /b" && e.actif === "Page /n");
    assert.equal(await js(ui, "duo.hidden"), true, "un autre onglet s'affiche seul");
    await js(ui, `document.querySelector("#onglets [aria-current] + .fermer").click()`);
    await cliquer(0);
    await quand("la paire revient", (e) => e.onglets.length === 3 && e.actif === "Page /icone");
    await moities("/icone", "/n");
  },
  async "la séparation, un volet, le côté et l'échange gardent les deux pages à leur place"() {
    const poignee = await js(ui, `(() => { const s = sep.getBoundingClientRect(), [g, d] = [...document.querySelectorAll(".pane")].map((p) => p.getBoundingClientRect()); return [s.left - g.right, d.left - s.right, getComputedStyle(sep, "::before").width, s.width]; })()`);
    assert.deepEqual(poignee, [0, 0, "4px", 12], "la poignée est au milieu");
    const touche = (key) => js(ui, `sep.dispatchEvent(new KeyboardEvent("keydown", { key: "${key}", bubbles: true }))`);
    const part = (p) => attendre(`la part ${p}`, () => js(ui, `Math.abs(dernier.duo.part - ${p}) < 0.001`));
    await touche("ArrowLeft");
    await part(0.45);
    await moities("/icone", "/n");
    await js(ui, `(() => {
      sep.setPointerCapture = () => {};
      const g = document.querySelector(".pane").getBoundingClientRect().left, libre = innerWidth - 22, y = 300;
      const lancer = (genre, x) => sep.dispatchEvent(new PointerEvent(genre, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y }));
      lancer("pointerdown", 0); lancer("pointermove", g + libre * 0.3 + 6); lancer("lostpointercapture", 0);
      delete sep.setPointerCapture;
    })()`);
    await part(0.3);
    await moities("/icone", "/n");
    for (const p of ["/icone", "/n"]) await js(await vue(p), `window.refaites = 0; addEventListener("resize", () => refaites++)`);
    await clic("menu");
    await moities("/icone", "/n");
    await capture("paire-volet");
    for (const p of ["/icone", "/n"]) assert.equal(await js(await vue(p), "refaites"), 1, "une seule fois par ouverture");
    await clic("menu");
    await moities("/icone", "/n");
    await disposer();
    await moities("/icone", "/n");
    await capture("paire-cote");
    await disposer();
    await choisir(await js(ui, `lignesPaire(dernier.actif)`), 0);
    await quand("échangés", (e) => e.onglets.join() === "Page /n,Page /icone,Page /b" && e.actif === "Page /icone");
    await part(0.7);
    await moities("/n", "/icone");
    await touche("Enter");
    await part(0.5);
  },
  async "une paire se groupe entière, et une page en panne le dit de son côté"() {
    const menu = await js(ui, `choixOnglets([dernier.actif])`);
    assert.equal(menu[0].texte, await js(ui, `T.nouveauGroupe(2)`));
    await choisir(menu, 0);
    await attendre("le groupe", async () => (await rangs()).join() === "1,1,0");
    await js(ui, `document.activeElement.blur()`);
    await choisir([{ commande: { action: "plierGroupe", id: 1 } }], 0);
    await attendre("replié, la paire reste visible", () => js(ui, `dernier.groupes[0].plie && ${LI}.every((l) => !l.hidden)`));
    await choisir([{ commande: { action: "plierGroupe", id: 1 } }], 0);
    await taper(`${site}/404`);
    await quand("la 404", (e) => e.onglets[1] === "Page /404");
    await taper("http://localhost:1/");
    await attendre("la panne", () => js(ui, `document.querySelectorAll(".pane.ici .panne button").length === 1 && erreur.hidden`));
    await moities("/n");
    await capture("paire-panne");
    await taper(`${site}/icone`);
    await moities("/n", "/icone");
  },
  async "les deux pages reviennent au démarrage, et en fermer une laisse l'autre seule"() {
    await js(ui, `setTimeout(() => document.getElementById("quitter").click())`);
    await attendre("la sortie", () => sortie !== undefined);
    await attendre("le moteur arrêté", () => pages().then(() => false, () => true));
    lancer();
    await demarrer();
    await quand("les onglets", (e) => e.onglets.join() === "Page /n,Page /icone,Page /b" && e.actif === "Page /icone");
    await moities("/n", "/icone");
    // Le plein écran d'une page cache l'autre.
    const page = await vue("/icone");
    await js(page, "document.documentElement.requestFullscreen()");
    await attendre("tout l'écran", () => js(page, "innerHeight >= screen.height - 1 && innerWidth >= screen.width - 1"));
    await js(page, "document.exitFullscreen()");
    await moities("/n", "/icone");
    await js(ui, `document.querySelector("#onglets [aria-current] + .fermer").click()`);
    await quand("l'autre", (e) => e.actif === "Page /n" && e.onglets.length === 2);
    await place(await vue("/n"), RAIL, HAUT);
    assert.equal(await js(ui, `document.querySelectorAll(".pg, .pd").length`), 0);
  },
};
// Chaque site a la taille de son côté, tel que l'interface le dessine.
const moities = async (...fins) => {
  const vues = await Promise.all(fins.map(vue));
  await attendre(`les moitiés ${fins}`, async () => {
    const cotes = await js(ui, `dernier.attentes.length === 0 && [...document.querySelectorAll(".pane")].map((p) => [p.clientWidth, p.clientHeight])`);
    const tailles = await Promise.all(vues.map(taille));
    if (cotes && tailles.every(([l, h], i) => Math.abs(l - cotes[i][0]) <= 1 && Math.abs(h - cotes[i][1]) <= 1)) return true;
    throw new Error(JSON.stringify({ cotes, tailles }));
  });
};
// Le service météo est joué par deux fichiers : l'essai ne va pas sur Internet.
const CIELS = [[1, 1, 17], [1, 0, 9], [2, 1, 14], [61, 1, 11], [73, 1, -3], [95, 0, 19]]; // code, jour, degrés
const repondre = (n, plus = 0) => {
  const heure = (h) => new Date(Date.now() + h * 36e5).toISOString();
  const suite = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  fs.writeFileSync(path.join(donnees, "previsions.json"), JSON.stringify(suite(n, (v) => {
    const [code, jour, t] = CIELS[v];
    return { utc_offset_seconds: 0, current: { temperature_2m: t + plus, weather_code: code, is_day: jour },
      hourly: { time: suite(24, (h) => heure(h).slice(0, 13) + ":00"), temperature_2m: suite(24, (h) => t + 3 * Math.sin(h / 2)), weather_code: suite(24, (h) => h < 3 ? code : [2, 3, 45, 61][h % 4]), is_day: suite(24, (h) => h < 5 ? jour : 1 - jour) },
      daily: { time: suite(5, (d) => heure(d * 24).slice(0, 10)), weather_code: [code, 2, 3, 80, 0], temperature_2m_max: suite(5, (d) => t + 4 - d), temperature_2m_min: suite(5, (d) => t - 4 - d % 3), precipitation_probability_max: [85, 5, 20, 100, null] } };
  })));
};
const lireMeteo = () => JSON.parse(fs.readFileSync(path.join(donnees, "meteo.json"), "utf8"));
const meteo = {
  async "une ville se cherche, s'ajoute et montre son temps"() {
    fs.writeFileSync(path.join(donnees, "villes.json"), JSON.stringify({ results: ["Paris", "<b>Nice", "Rennes", "Saint-Remy-en-Bouzemont-Saint-Genest-et-Isson", "Chamonix", "Lille"].map((name, i) => ({ id: 100 + i, name, latitude: 48, longitude: 2, admin1: "Région", country: "France" })) }));
    assert.equal(await js(ui, `document.querySelectorAll(".ville").length`), 0);
    assert.equal(fs.existsSync(path.join(donnees, "meteo.json")), false, "rien tant qu'on n'a rien demandé");
    await capture("vide");
    for (let n = 1; n <= 6; n++) {
      repondre(n);
      await clic("plus-ville");
      assert.ok(await js(ui, `document.activeElement.matches(".bulle input")`), "le clavier est dans le champ");
      await js(ui, `(() => { const c = document.querySelector(".bulle input"); c.value = "ville"; c.oninput(); })()`);
      await attendre("les villes qui restent", async () => (await js(ui, `document.querySelectorAll(".bulle li").length`)) === 7 - n);
      if (n === 2) await capture("ajout");
      await js(ui, `document.querySelector(".bulle input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
      await attendre("la carte", () => js(ui, `document.querySelectorAll(".ville:not(.muette)").length === ${n}`), 4000);
      if (n === 3) await capture("trois");
      // Une réponse fraîche n'est pas redemandée : la suivante doit l'être pour la ville neuve.
    }
    assert.deepEqual(await js(ui, `[...document.querySelectorAll(".ville strong")].map((e) => e.textContent)`), CIELS.map((c) => `${c[2]}°`));
    assert.equal(await js(ui, `document.querySelector(".ville:nth-child(2) > b").textContent`), "<b>Nice", "un nom reste du texte");
    assert.equal(await js(ui, `!!document.getElementById("plus-ville")`), false, "six au plus");
    const dessous = await js(ui, `document.getElementById("bilan").getBoundingClientRect().top - Math.max(...[...document.querySelectorAll(".ville")].map((e) => e.getBoundingClientRect().bottom))`);
    assert.ok(dessous >= 0, `les cartes ne couvrent pas le bas : ${dessous}`);
    await capture("six");
  },
  async "le texte blanc se lit sur chaque ciel"() {
    const faibles = await js(ui, `(() => {
      const c = document.createElement("canvas"), x = c.getContext("2d"), e = document.createElement("div"), faibles = [];
      c.width = c.height = 1; e.className = "ciel"; document.body.append(e);
      const lum = (couleur) => { x.fillStyle = couleur; x.fillRect(0, 0, 1, 1); const [r, g, b] = [...x.getImageData(0, 0, 1, 1).data].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      for (const ciel of Object.keys(T.temps)) for (const jour of [true, false]) for (const bout of ["--h", "--b"]) {
        e.dataset.ciel = ciel; e.dataset.jour = jour;
        const rapport = 1.05 / (lum(getComputedStyle(e).getPropertyValue(bout)) + 0.05);
        if (rapport < 4.5) faibles.push([ciel, jour, bout, rapport.toFixed(2)].join(" "));
      }
      e.remove();
      return faibles;
    })()`);
    assert.deepEqual(faibles, []);
  },
  async "une carte ouvre les heures et la semaine, dans la fenêtre"() {
    const dedans = () => js(ui, `(() => { const b = document.querySelector(".bulle").getBoundingClientRect(), a = accueil.getBoundingClientRect(); return b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom; })()`);
    for (const n of [0, 3, 4]) {
      await js(ui, `document.querySelectorAll(".ville")[${n}].click()`);
      assert.deepEqual(await js(ui, `[".heures > div", ".semaine > div"].map((s) => document.querySelectorAll(s).length)`), [8, 5]);
      assert.ok(await dedans(), `la carte ${n}`);
      await capture(`detail-${n}`);
      assert.deepEqual(await js(ui, `[...document.querySelectorAll(".bulle *")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === "visible" && e.clientWidth && !e.closest(".dessin, svg")).map((e) => e.className || e.tagName)`), [], "rien ne dépasse");
    }
    await js(ui, `dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
    assert.ok(await js(ui, `!document.querySelector(".bulle") && document.activeElement.matches(".ville:nth-child(5)")`), "Échap rend le clavier à la carte");
    await cdp(ui, "Emulation.setDeviceMetricsOverride", { width: 640, height: 560, deviceScaleFactor: 1, mobile: false });
    await js(ui, `document.querySelectorAll(".ville")[1].click()`);
    await pause(350);
    assert.ok(await dedans(), "dans une petite fenêtre");
    await capture("detail-petit");
    await cdp(ui, "Emulation.clearDeviceMetricsOverride");
    await clic("menu");
    await attendre("un volet ferme la bulle", () => js(ui, `!document.querySelector(".bulle")`));
    await pause(400);
    await capture("volet");
    await clic("menu");
    await attendre("le volet rangé", () => js(ui, `document.getElementById("volet").hidden`));
  },
  async "les villes se retirent et se gardent, et une panne laisse l'ancienne météo"() {
    for (let n = 6; n > 2; n--) {
      await js(ui, `document.querySelectorAll(".ville")[2].click()`);
      await js(ui, `document.querySelector(".bulle footer > button").click()`);
      await attendre("retirée", () => js(ui, `document.querySelectorAll(".ville").length === ${n - 1}`));
    }
    assert.deepEqual(lireMeteo().villes.map((v) => v.id), [100, 101]);
    await js(ui, `setTimeout(() => document.getElementById("quitter").click())`);
    await attendre("la sortie", () => sortie !== undefined);
    await attendre("le moteur arrêté", () => pages().then(() => false, () => true));
    // Une heure plus tard, sans réseau.
    const vieille = lireMeteo();
    for (const p of vieille.previsions) p.recue -= 3600;
    fs.writeFileSync(path.join(donnees, "meteo.json"), JSON.stringify(vieille));
    fs.rmSync(path.join(donnees, "previsions.json"));
    lancer();
    await demarrer();
    await attendre("l'échec connu", () => js(ui, `meteo.echec && document.querySelectorAll(".ville:not(.muette)").length === 2`));
    repondre(2, 5);
    assert.equal(await js(ui, `document.querySelector(".ville strong").textContent`), "17°");
    await clic("plus-ville");
    fs.rmSync(path.join(donnees, "villes.json"));
    await js(ui, `(() => { const c = document.querySelector(".bulle input"); c.value = "ville"; c.oninput(); })()`);
    await attendre("le service muet", () => js(ui, `document.querySelector(".bulle p").textContent === T.meteoMuette`));
    // Une ville retirée puis rien d'autre : la météo fraîche arrive à la demande suivante.
    await js(ui, `envoyer("ajouterVille", { id: 7, nom: "Oslo", region: "", latitude: 59.9, longitude: 10.7 })`);
    repondre(3, 5);
    await attendre("trois villes", () => js(ui, `document.querySelectorAll(".ville").length === 3`));
  },
};
const lireProfil = () => JSON.parse(fs.readFileSync(path.join(donnees, "profil.json"), "utf8"));
const demarrer = async () => { ui = await attendre("l'interface", async () => (await pages()).find((p) => p.url === INTERFACE), 20000); };
// Les outils de ces suites.
const LI = `[...document.querySelectorAll("#onglets li[data-id]")]`;
const cliquer = (n, touches = {}) => js(ui, `${LI}[${n}].firstChild.dispatchEvent(new MouseEvent("click", { bubbles: true, ...${JSON.stringify(touches)} }))`);
const choisis = () => js(ui, `${LI}.flatMap((l, i) => l.classList.contains("choisi") ? [i] : [])`);
const rangs = () => js(ui, `${LI}.map((l) => dernier.onglets.find((o) => o.id === +l.dataset.id).groupe ?? 0)`);
const menuOnglets = () => js(ui, `choixOnglets(visibles().filter((i) => window.choisis?.has(i) ?? choisis.has(i)))`);
// Le menu du système bloquerait l'essai : on envoie la commande de la ligne.
const choisir = (menu, n) => js(ui, `window.ipc.postMessage(${JSON.stringify(JSON.stringify(menu[n].commande))})`);
const alignes = async () => {
  // Une étiquette qui arrive glisse encore : attendre qu'elle soit posée.
  await js(ui, `Promise.all([...document.querySelectorAll("#onglets li")].flatMap((l) => l.getAnimations()).map((a) => a.finished)).then(() => true)`);
  const milieux = await js(ui, `[...document.querySelectorAll(".etiquette, #onglets li[data-id] .fav")].filter((e) => e.offsetWidth).map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; })`);
  assert.ok(Math.max(...milieux) - Math.min(...milieux) <= 0.6, `milieux : ${milieux}`);
  return milieux[0] && js(ui, `document.querySelector(".etiquette").getBoundingClientRect().top`);
};

let rates = 0;
for (const [nom, essai] of Object.entries({ ...demarrage, ...{ navigation, veille, espaces, groupes, session, reglages, profil, scindee, meteo }[suite] })) {
  try { await essai(); console.log("ok   ", nom); }
  catch (e) { rates++; console.log("RATÉ ", nom, "\n      ", e.message); if (!ui) break; }
}
clearTimeout(secours);
if (sortie === undefined) programme.kill();
for (const l of liens.values()) l.ws.close();
serveur.closeAllConnections();
serveur.close();
await pause(1500); // le moteur libère ses fichiers après la fenêtre
try { fs.rmSync(donnees, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { console.log("dossier d'essai à effacer :", donnees); }
process.exit(rates ? 1 : 0);
