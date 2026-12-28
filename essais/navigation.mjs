// Essai du vrai navigateur sur des pages locales. Demande Node 22 ou plus, sans autre dépendance.
//   cargo build && node essais/navigation.mjs <hivora-browser.exe> [dossier des captures] [navigation|veille|espaces|groupes|session|reglages|profil|scindee|meteo|repos|suggestions|droits|empreinte|donnees|favoris|privee|extensions]
// Les suites sont indépendantes et peuvent tourner en même temps.
import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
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
const PDF = (() => {
  const texte = "BT /F1 24 Tf 60 700 Td (Bail de location) Tj ET";
  const objets = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>", `<</Length ${texte.length}>>stream\n${texte}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let corps = "%PDF-1.7\n";
  const places = objets.map((o, i) => { const place = corps.length; corps += `${i + 1} 0 obj${o}endobj\n`; return place; });
  return Buffer.from(`${corps}xref\n0 6\n0000000000 65535 f \n${places.map((x) => `${String(x).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${corps.length}\n%%EOF`, "latin1");
})();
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
  if (q.url === "/silence.wav") { // 60 s à 10 Hz, très faible : personne ne l'entend, mais c'est du son pour le moteur
    const n = 480000, b = Buffer.alloc(44 + n * 2);
    b.write("RIFF"); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(60 * Math.sin(i * 2 * Math.PI * 10 / 8000)), 44 + i * 2);
    return r.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": b.length }).end(b);
  }
  if (q.url === "/musique") return r.writeHead(200, { "Content-Type": "text/html" }).end(`<title>Musique</title><audio id="a" loop src="/silence.wav"></audio><audio id="arrete" src="/silence.wav"></audio><iframe allow="autoplay" src="http://localhost:${port}/musique-cadre"></iframe>`);
  if (q.url === "/musique-cadre") return r.writeHead(200, { "Content-Type": "text/html" }).end(`<audio id="a" loop src="/silence.wav"></audio><script>setInterval(() => parent.postMessage(a.paused, "*"), 50); onmessage = () => a.play()</script>`);
  if (q.url === "/lent") return setTimeout(() => r.writeHead(200, { "Content-Type": "text/html" }).end(`<title>Lent</title><body style="background:rgb(10, 90, 60)">lent`), 900);
  if (q.url === "/vide") return r.writeHead(200, { "Content-Type": "text/html" }).end("<title>Vide</title>");
  if (q.url === "/ferme.pdf") return r.writeHead(200, { "Content-Type": "application/pdf", "Content-Security-Policy": "default-src 'none'; sandbox" }).end(PDF);
  if (q.url.startsWith("/prive.pdf")) return /compte=/.test(q.headers.cookie) ? r.writeHead(200, { "Content-Type": "application/pdf", "Cache-Control": "no-store" }).end(PDF) : r.writeHead(403).end("non");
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
const perso = path.join(donnees, "Profiles", "personnel"); // les fichiers de l'espace d'origine
// Des listes à nous, déjà « vérifiées » : l'essai ne télécharge rien.
fs.mkdirSync(path.join(donnees, "filtres"));
fs.writeFileSync(path.join(donnees, "filtres", "easylist.txt"), "/pub-essai/\n##.pub-generale\n###pub-fixe\n");
fs.writeFileSync(path.join(donnees, "filtres", "etat.json"), JSON.stringify({ verifie: Math.floor(Date.now() / 1000), etags: {} }));
// La bienvenue a sa propre suite ; les autres partent d'un profil déjà fait.
if (suite !== "profil") fs.writeFileSync(path.join(donnees, "profil.json"), JSON.stringify({ fait: true, nom: "Camille" }));
// Un faux Google, chiffré, pour les comptes. Le certificat n'est jamais gardé ; `openssl` vient avec Git.
const google = { sorties: 0 };
if (suite === "connexion") {
  const [cle, cert] = ["cle.pem", "cert.pem"].map((n) => path.join(donnees, n));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", cle, "-out", cert, "-days", "30", "-subj", "/CN=essai.hivora"], { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  google.serveur = https.createServer({ key: fs.readFileSync(cle), cert: fs.readFileSync(cert) }, (q, r) => {
    const co = /SID=zoe/.test(q.headers.cookie), html = { "Content-Type": "text/html; charset=utf-8" };
    if (q.url.startsWith("/ListAccounts") && q.method === "POST") return r.end(JSON.stringify(["gaia.l.a.r", co ? [["gaia.l.a", 1, "Zoé", "zoe@exemple.fr", "", 1, 1, 0, null, 1]] : []]));
    if (q.url === "/Logout") { google.sorties += co; return r.end("ok"); }
    if (q.url === "/entrer") return r.writeHead(200, { ...html, "Set-Cookie": ["SID=zoe; Domain=google.com; Path=/; Max-Age=9999; Secure; HttpOnly", "ici=1; Path=/; Max-Age=9999"] }).end("<title>entrée</title>");
    r.writeHead(200, html).end(`<title>${co ? "Boîte de Zoé" : "Sans compte"}</title>`);
  });
  google.port = await ecouter(google.serveur);
}
let programme, sortie;
function lancer(...args) {
  sortie = undefined;
  programme = spawn(exe, args, {
  stdio: "inherit",
  env: { ...process.env, ...(!["connexion", "pdf"].includes(suite) && { HIVORA_CLAIR: "1" }), HIVORA_DONNEES: donnees, HIVORA_METEO: donnees, HIVORA_MAJ: path.join(donnees, "maj-github.json"), HIVORA_IMPORT: path.join(donnees, "autres"), HIVORA_EXTENSION: path.join(donnees, "a-choisir"), HIVORA_STORE: path.join(donnees, "store"), HIVORA_PDF: path.join(donnees, "Mon bail.pdf"), ...(suite === "veille" && { HIVORA_VEILLE: "1500,4000" }), ...(suite === "repos" && { HIVORA_REPOS: "3" }), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `${suite === "veille" ? "" : "--mute-audio "}${["donnees", "connexion"].includes(suite) ? "--ignore-certificate-errors " : ""}${google.port ? `--host-resolver-rules="${["google.com", "live.com", "infomaniak.com", "proton.me"].map((d) => `MAP *.${d}:443 127.0.0.1:${google.port}`).join(",")}" ` : ""}${suite === "droits" ? "--use-fake-device-for-media-stream " : ""}--remote-debugging-port=${debogage}` },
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
async function capturePanneau(nom) {
  if (!captures) return;
  const page = (await pages()).find((p) => p.url.endsWith("/panneau"));
  await pause(300);
  fs.writeFileSync(path.join(captures, `panneau-${nom}.png`), Buffer.from((await cdp(page, "Page.captureScreenshot")).data, "base64"));
}
async function capture(nom) {
  if (!captures) return pause(800); // le même temps qu'avec : la suite en dépend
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
    assert.deepEqual(await js(ui, `[...document.querySelectorAll("[data-texte], [data-aide], [data-indice]")].flatMap((e) => ["texte", "aide", "indice"].map((k) => e.dataset[k])).filter((k) => k && !T[k])`), [], "un texte manque");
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
    const lu = () => JSON.parse(fs.readFileSync(path.join(perso, "favoris.json"), "utf8")).favoris;
    const etoile = () => js(ui, `document.getElementById("etoile").getAttribute("aria-pressed")`);
    const noms = () => js(ui, `[...document.querySelectorAll("#racc .carre:not(.plus)")].map((b) => b.title)`);
    for (const p of ["/b", "/icone"]) {
      await taper(site + p);
      await quand(p, (e) => e.actif === `Page ${p}` && !e.charge);
      if (p === "/icone") await attendre("son icône", () => js(ui, `!!document.querySelector("#onglets .fav img")`));
      assert.equal(await etoile(), "false");
      await ouvrirPanneau("etoile");
      assert.equal(await dansPanneau(`p.querySelector(".annonce").innerText`), await js(ui, "T.favoriAjoute"));
      await js(ui, "fermerPanneau()");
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
    await quand("le favori derrière", (e) => e.onglets.length === 4 && e.accueil);
    // Dans le volet : accès rapide, nom, ajout et retrait, par le menu de chaque favori.
    await js(ui, `document.querySelector("#racc .plus").click()`);
    await attendre("le volet", () => js(ui, `document.querySelectorAll("#liste-favoris .favori").length === 2 && document.getElementById("volet-titre").textContent === T.favorisCourt`));
    const menuFavori = (n) => js(ui, `choixFavori(favoris[${n}])`);
    const choisirPour = async (n, texte) => { const m = await menuFavori(n); await choisir(m, m.findIndex((c) => c.texte === texte)); };
    const T = JSON.parse(await js(ui, "JSON.stringify(T)"));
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
    const contenu = () => JSON.parse(fs.readFileSync(path.join(perso, "favoris.json"), "utf8"));
    await clic("nouveau-dossier");
    await saisie();
    await saisir("<i>Cuisine");
    await attendre("le dossier nommé", async () => contenu().dossiers[0]?.nom === "<i>Cuisine");
    const ligneFavori = (cle) => `[...document.querySelectorAll("#liste-favoris li")].find((l) => l.dataset.cle === ${JSON.stringify(cle)})`;
    const glisser = (de, vers) => glisserDans(ui, ligneFavori(de), ligneFavori(vers));
    await glisser(`${site}/b`, "1");
    await attendre("rangé", async () => lu()[0].dossier === 1 && (await js(ui, `document.querySelectorAll("#liste-favoris .range").length`)) === 1);
    await capture("favoris-dossiers");
    await ouvrirPanneau("espace");
    assert.deepEqual(await dansPanneau(`[...p.querySelectorAll(".case")].map((c) => c.innerText.trim())`), ["<i>Cuisine", "Page /icone"], "le dossier, sans son contenu");
    await js(ui, "fermerPanneau()");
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
    // Déjà favori : le clic ne retire rien, il propose de le ranger.
    await ouvrirPanneau("etoile");
    assert.equal(await etoile(), "true");
    assert.equal((await lignesPanneau())[0], `*${T.sansDossier}`);
    // Son nom se change sur place, et un clic ailleurs le garde.
    await dansPanneau(`(() => { const n = p.querySelector("input"); n.focus(); n.select(); flottante.document.execCommand("insertText", false, "Ma page"); })()`);
    await js(ui, `document.getElementById("onglets").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))`);
    await panneauFerme();
    await attendre("le nom gardé", () => lu()[0].titre === "Ma page");
    await ouvrirPanneau("etoile");
    await appuyer(T.nouveauDossier);
    assert.ok(await js(ui, `flottante.document.activeElement.matches(".tape input")`));
    await dansPanneau(`(() => { const n = p.querySelector(".tape input"); n.value = "<u>Desserts"; n.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); })()`);
    await attendre("rangé dans le nouveau dossier", async () => contenu().dossiers[0]?.nom === "<u>Desserts" && lu()[0].dossier === 1 && (await lignesPanneau())[1] === "*<u>Desserts");
    await capturePanneau("etoile");
    assert.equal(await dansPanneau(`!!p.querySelector("[role=switch]")`), false, "déjà montré avec son dossier");
    await js(ui, `document.getElementById("etoile").click()`);
    await panneauFerme();
    // L'espace montre ce dossier, et le dossier la page.
    await ouvrirPanneau("espace");
    await capturePanneau("espace");
    await dansPanneau(`p.querySelector(".case").click()`);
    assert.deepEqual(await dansPanneau(`[p.querySelector(".tete").innerText.trim(), ...[...p.querySelectorAll(".case")].map((c) => c.title)]`), ["<u>Desserts", "Ma page"]);
    await dansPanneau(`p.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await panneauFerme();
    // Dans la grille : clic droit pour renommer, glisser pour ranger et pour sortir, clic droit pour retirer.
    const page = (await pages()).find((p) => p.url.endsWith("/panneau")), uneCase = (titre) => `[...document.querySelectorAll(".case")].find((c) => c.title === ${JSON.stringify(titre)})`;
    const droit = (titre) => js(page, `${uneCase(titre)}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
    const titres = () => dansPanneau(`[...p.querySelectorAll(".case")].map((c) => c.title).join()`);
    const nommer = (texte) => js(page, `(() => { const n = document.querySelector(".carte-page input"); n.focus(); n.value = ""; document.execCommand("insertText", false, ${JSON.stringify(texte)}); n.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); })()`);
    await ouvrirPanneau("espace");
    await droit("<u>Desserts");
    await capturePanneau("fiche-dossier");
    await nommer("Gâteaux");
    await attendre("le dossier renommé", async () => contenu().dossiers[0].nom === "Gâteaux" && (await titres()) === "Gâteaux");
    await js(page, `${uneCase("Gâteaux")}.click()`);
    await glisserDans(page, uneCase("Ma page"), `document.querySelector(".tete")`);
    await attendre("sorti par le retour", () => lu()[0].dossier === null);
    assert.equal(await js(ui, "!!ouvert"), true, "lâcher n'ouvre pas la page");
    await js(page, `document.querySelector(".tete button").click()`);
    await glisserDans(page, uneCase("Ma page"), uneCase("Gâteaux"), async () => { assert.equal(await js(page, `document.querySelectorAll(".visee, .fantome").length`), 2); await capturePanneau("glisser"); });
    await attendre("rangé en glissant", async () => lu()[0].dossier === 1 && (await titres()) === "Gâteaux");
    await js(page, `${uneCase("Gâteaux")}.click()`);
    await droit("Ma page");
    await nommer("Ma <b>page");
    await attendre("le favori renommé", async () => lu()[0].titre === "Ma <b>page" && (await titres()) === "Ma <b>page");
    await js(ui, "fermerPanneau()");
    await panneauFerme();
    // Un choix du clic droit s'exécute ; un sous-menu s'ouvre à la place.
    await js(ui, `ouvrirMenu({ preventDefault() {}, clientX: 200, clientY: 200 }, choixFavori(favoris[0]))`);
    await attendre("la liste", () => js(ui, "!!ouvert"));
    await appuyer(T.deplacerVers);
    await capturePanneau("liste");
    await appuyer(T.sansDossier);
    await attendre("sorti du dossier", () => lu()[0].dossier === null);
    await panneauFerme();
    await ouvrirPanneau("etoile");
    await appuyer(T.retirer);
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
  async "les pubs des vidéos YouTube sont retirées de ce que reçoit le lecteur"() {
    const script = fs.readFileSync(new URL("../src/youtube.js", import.meta.url), "utf8"), pubs = { adPlacements: [1], adSlots: [2], playerAds: [3] };
    const sur = async (hostname, libres = []) => {
      const w = {}, J = { parse: JSON.parse }, R = class { async json() { return { ...pubs, streamingData: 1 }; } };
      new Function("location", "window", "JSON", "Response", script.replace("[/*LIBRES*/]", JSON.stringify(libres)))({ hostname }, w, J, R);
      w.ytInitialPlayerResponse = { ...pubs, videoDetails: 1 };
      return [w.ytInitialPlayerResponse, J.parse(JSON.stringify([{ playerResponse: { ...pubs, a: 1 } }]))[0].playerResponse, await new R().json(), J.parse("null"), J.parse("3")].map((o) => Object.keys(o ?? {}).join());
    };
    const sans = ["videoDetails", "a", "streamingData", "", ""];
    assert.deepEqual(await sur("www.youtube.com"), sans);
    assert.deepEqual(await sur("www.youtube-nocookie.com"), sans);
    for (const autre of [["www.youtube.com", ["youtube.com"]], ["fauxyoutube.com"], ["youtube.com.example"]]) assert.match((await sur(...autre))[0], /^adPlacements/, autre[0]);
  },
  async "un clic molette ou Ctrl+clic ouvre derrière, dans l'ordre, sans quitter la page"() {
    await taper(`${site}/a`);
    await quand("/a", (e) => e.actif === "Page /a" && !e.charge);
    const page = await vue("/a"), avant = (await etat()).onglets.length;
    await js(page, `document.body.innerHTML = ["b", "vide", "b?x=1%262+3"].map((n, i) => \`<p><a id="l\${i}" href="/\${n}" \${i ? "" : 'target="_blank"'}><b>\${n}</b></a></p>\`).join("")`);
    const presse = async (id, button, modifiers = 0) => {
      const [x, y] = await js(page, `(() => { const r = document.querySelector("#${id} b").getBoundingClientRect(); return [r.x + 3, r.y + 3]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await cdp(page, "Input.dispatchMouseEvent", { type, x, y, button, clickCount: 1, modifiers });
    };
    await presse("l0", "middle");
    await quand("un onglet de plus", (e) => e.onglets.length === avant + 1 && e.actif === "Page /a");
    await presse("l1", "left", 2);
    await quand("deux", (e) => e.onglets.length === avant + 2 && e.actif === "Page /a");
    await presse("l2", "middle");
    await quand("trois, chargés dans l'ordre", (e) => e.onglets.length === avant + 3 && e.actif === "Page /a" && e.adresse.endsWith("/a"));
    const venus = () => js(ui, `(() => { const i = dernier.onglets.findIndex((o) => o.id === dernier.actif); return dernier.onglets.slice(i + 1, i + 4).map((o) => o.adresse.replace(/^.*?\\/\\/[^/]*/, "")); })()`);
    assert.deepEqual(await venus(), ["/b", "/vide", "/b?x=1%262+3"]);
    await presse("l1", "middle", 8);
    await quand("avec Maj, il passe devant", (e) => e.onglets.length === avant + 4 && e.actif === "Vide");
    await js(ui, `(() => { const i = dernier.onglets.findIndex((o) => o.adresse.endsWith("/a")); for (const o of dernier.onglets) if (o.id !== dernier.onglets[i].id && dernier.onglets.indexOf(o) > i && dernier.onglets.indexOf(o) <= i + 4) envoyer("fermer", { id: o.id }); })()`);
    await quand("rangé", (e) => e.onglets.length === avant);
  },
  async "une vidéo peut passer en plein écran"() {
    await taper(`${site}/b`);
    await quand("/b", (e) => e.actif === "Page /b" && !e.erreur && e.site);
    const page = await vue("/b");
    await attendre("le plein écran accordé", () => js(page, "document.documentElement.requestFullscreen().then(() => true)")); // refusé si une autre fenêtre vient de passer devant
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
    // Des visites d'avant, pour les périodes.
    const f = path.join(perso, "historique.jsonl"), midi = (jours) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - jours); return Math.floor(d / 1000); };
    const vieilles = [[60, "/vieux"], [3, "/trois"], [1, "/b"], [1, "/hier"]].map(([j, p]) => JSON.stringify({ quand: midi(j), adresse: site + p, titre: `Page ${p}` }));
    fs.writeFileSync(f, `${vieilles.join("\n")}\n${fs.readFileSync(f, "utf8")}`);
    const tetes = () => js(ui, `[...document.querySelectorAll("#visites .periode button:first-child")].map((b) => b.innerText.replace(/\\s+/g, " ") + (b.ariaExpanded === "true" ? " +" : ""))`);
    await js(ui, "chercherVisites()");
    await attendre("les périodes", async () => (await tetes()).length === 4);
    const t = await tetes();
    assert.ok(/^Aujourd'hui \d+ \+$/.test(t[0]) && t[1] === "Hier 2 +" && t[2] === "7 derniers jours 1" && / 1$/.test(t[3]), t.join());
    const b = (liste) => liste.filter((n) => n === "Page /b").length;
    assert.equal(b(await noms()), b(tous) + 1, "une fois par période");
    await js(ui, `document.querySelector('[data-cle="semaine"] button').click()`);
    assert.ok((await noms()).includes("Page /trois"));
    await capture("volet-historique-periodes");
    // La corbeille d'une période prépare ses dates ; on voit combien avant de confirmer.
    const compte = (texte) => attendre(texte, async () => (await js(ui, `$("compte").textContent`)).startsWith(texte));
    await js(ui, `document.querySelector('[data-cle="hier"] .oter').click()`);
    await compte("2 pages");
    assert.match(await js(ui, `$("efface-de").value + " " + $("efface-a").value`), /T00:00 .*T23:59$/);
    await capture("volet-historique-effacer");
    await js(ui, `$("efface-a").value = $("efface-de").value.replace("00:00", "11:59"); $("efface-a").oninput()`);
    await compte("Aucune page");
    assert.ok(await js(ui, `$("efface-oui").disabled`));
    await js(ui, `$("efface-a").value = $("efface-de").value.replace("00:00", "12:00"); $("efface-a").oninput()`);
    await compte("2 pages");
    await js(ui, `$("efface-a").value = "2001-01-01T00:00"; $("efface-a").oninput()`);
    await compte("La fin doit");
    await js(ui, `$("efface-a").value = $("efface-de").value.replace("00:00", "12:00"); $("efface-a").oninput()`);
    await compte("2 pages");
    await clic("efface-oui");
    await attendre("hier effacé", async () => (await tetes()).length === 3 && !(await noms()).includes("Page /hier"));
    assert.ok((await noms()).includes("Page /b"), "celle d'aujourd'hui reste");
    assert.deepEqual(["/hier", "/trois", "/vieux"].map((p) => fs.readFileSync(f, "utf8").includes(site + p)), [false, true, true]);
    await clic("effacer");
    await attendre("la dernière heure", () => js(ui, `/^\\d+ pages/.test($("compte").textContent) && $("precise").hidden`));
    await clic("efface-oui");
    await attendre("les vieilles restent", async () => (await tetes()).length === 2);
    await clic("effacer");
    await clic("efface-non");
    assert.equal((await tetes()).length, 2, "annuler n'efface rien");
    await clic("effacer");
    await js(ui, `document.querySelector('#periodes [data-cle="tout"]').click()`);
    await compte("2 pages");
    await clic("efface-oui");
    await attendre("plus rien", async () => (await noms()).length === 0);
    assert.equal(fs.existsSync(path.join(perso, "historique.jsonl")), false);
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
    await js(ui, `document.querySelector("#onglets [aria-current] ~ .fermer").click()`);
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
  async "un onglet qui joue du son se met en pause et se coupe"() {
    await taper(`${site}/musique`);
    await quand("la musique", (e) => e.actif === "Musique" && !e.charge);
    const page = await vue("/musique"), o = () => js(ui, `(({ son, muet, pause }) => ({ son, muet, pause }))(onglet(dernier.actif))`);
    const vu = () => js(ui, `[...document.querySelectorAll("#onglets li:has([aria-current]) .media")].filter((b) => b.checkVisibility()).map((b) => b.title).join()`);
    assert.equal(await vu(), "", "rien tant que rien ne joue");
    await js(page, `onmessage = (e) => { window.cadre = e.data; }; void a.play(); void frames[0].postMessage(1, "*")`);
    await attendre("du son", async () => (await o()).son && await js(page, `frames[0].postMessage(1, "*"), cadre === false`)); // le cadre attend que la page ait été touchée
    assert.equal((await vu()).split(",").length, 2);
    await capture("onglet-son");
    const bouton = (nom) => js(ui, `document.querySelector("#onglets li:has([aria-current]) .${nom}").click()`);
    await bouton("son");
    await attendre("coupé", async () => { const e = await o(); return e.muet && e.son; });
    assert.equal(await js(page, "a.paused"), false, "coupé, il continue de jouer");
    await bouton("pause");
    await attendre("en pause, le cadre aussi", async () => (await o()).pause && await js(page, "a.paused && cadre"));
    await attendre("plus de son", async () => !(await o()).son);
    await capture("onglet-pause");
    await bouton("pause");
    await attendre("reprise", async () => { const e = await o(); return e.son && !e.pause && await js(page, "!a.paused && !cadre && arrete.paused"); });
    await bouton("son");
    await attendre("le son revenu", async () => !(await o()).muet);
    await bouton("pause");
    await attendre("en pause", async () => { const e = await o(); return e.pause && !e.son; });
    await js(page, "void a.play()");
    await attendre("reprise depuis la page", async () => { const e = await o(); return e.son && !e.pause; });
    await taper(`${site}/a`);
    await quand("/a", (e) => e.actif === "Page /a");
    await attendre("plus de boutons", async () => (await vu()) === "");
  },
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
  async "un groupe s'endort et se réveille à la demande"() {
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    for (const p of ["a", "b"]) await js(ui, `envoyer("ouvrirACote", { adresse: "${site}/${p}", derriere: true })`);
    await attendre("deux pages", () => js(ui, `dernier.onglets.filter((o) => /Page .[ab]$/.test(o.titre) && !o.charge).length === 2`));
    const ids = await js(ui, `dernier.onglets.filter((o) => /Page .[ab]$/.test(o.titre)).map((o) => o.id)`);
    await js(ui, `envoyer("grouper", { ids: ${JSON.stringify(ids)}, groupe: null })`);
    await attendre("le groupe", () => js(ui, "dernier.groupes.length === 1"));
    const menu = () => js(ui, "choixGroupe(dernier.groupes[0]).filter((c) => c.commande?.action === 'endormirGroupe').map((c) => c.commande.oui)");
    const ordre = (oui) => js(ui, `envoyer("endormirGroupe", { id: dernier.groupes[0].id, oui: ${oui} })`);
    const veillent = () => js(ui, `dernier.onglets.filter((o) => ${JSON.stringify(ids)}.includes(o.id)).map((o) => o.veille).join()`);
    const ouvertes = async () => (await pages()).filter((p) => /[/][ab]$/.test(p.url)).length;
    await js(ui, `envoyer("activer", { id: ${ids[0]} })`);
    await quand("/a", (e) => e.actif === "Page /a");
    await ordre(true);
    await attendre("endormis, même celui qu'on regardait", async () => (await veillent()) === "true,true" && (await ouvertes()) === 0);
    assert.deepEqual(await menu(), [false]);
    await capture("groupe-endormi");
    await ordre(false);
    await attendre("réveillés sans y aller", async () => (await veillent()) === "false,false" && (await ouvertes()) === 2);
    // Une page seulement figée, à cause d'un texte commencé, repart sans se recharger.
    const texte = await js(ui, `dernier.onglets.find((o) => o.titre === "texte").id`);
    await js(ui, `envoyer("grouper", { ids: [${texte}], groupe: dernier.groupes[0].id })`);
    await attendre("le texte dans le groupe", () => js(ui, `!!onglet(${texte}).groupe`));
    assert.ok(Date.now() - battements.texte > 400, "figée");
    await ordre(false);
    await attendre("elle repart", async () => Date.now() - battements.texte < 300);
    assert.equal(chargements.texte, 1);
    await js(ui, `${JSON.stringify(ids)}.forEach((id) => envoyer("fermer", { id }))`);
    await attendre("fermés", async () => (await ouvertes()) === 0);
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
    assert.equal(fs.readFileSync(path.join(perso, "historique.jsonl"), "utf8").split("veille/simple").length - 1, 1, "une seule visite");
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
  async "les réglages disent où est le dossier de l'espace"() {
    await js(ui, `envoyer("volet", { nom: "reglages" })`);
    await attendre("son chemin", async () => (await js(ui, `$("chemin-profil").textContent`)) === perso);
    assert.ok(fs.statSync(perso).isDirectory());
    await js(ui, `$("ouvrir-profil").closest("details").open = true; $("ouvrir-profil").scrollIntoView()`);
    await capture("reglages-dossier");
    await clic("volet-fermer");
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
    await ouvrirPanneau("etoile");
    await js(ui, "fermerPanneau()");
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
    assert.ok(lignes("Profiles/personnel").includes("alice") && !lignes("Profiles/personnel").includes("bob"));
    assert.ok(lignes("Profiles/travail").includes("bob") && !lignes("Profiles/travail").includes("alice"));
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
    await ouvrirPanneau("espace");
    assert.equal(await dansPanneau(`p.querySelectorAll(".un-espace").length`), 2);
    await appuyer(await js(ui, "T.gererEspaces"));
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
    assert.ok(fs.existsSync(profil) && fs.existsSync(path.join(donnees, "Profiles", id)));
    await ligne(2, ".fermer");
    await capture("espace-supprimer");
    assert.equal(lu().length, 3, "la croix demande confirmation");
    assert.ok((await js(ui, `document.querySelector("#liste-espaces .question").textContent`)).includes("<b>Club"));
    await ligne(2, ".actions button");
    await attendre("deux espaces", async () => lu().length === 2);
    await quand("l'espace d'origine", (e) => e.onglets.length === 2);
    assert.equal(fs.existsSync(path.join(donnees, "Profiles", id)), false);
    await clic("volet-fermer");
    await js(ui, `setTimeout(() => document.getElementById("quitter").click())`);
    await attendre("la sortie", () => sortie !== undefined);
    await attendre("le profil effacé du disque", () => !fs.existsSync(profil) || fs.readdirSync(profil).length === 0);
  },
};

const suggestions = {
  async "la frappe propose, le clavier reste dans le champ, et Entrée fait ce qui est tapé"() {
    for (const [i, p] of ["/a", "/b", "/icone"].entries()) {
      if (i) { await clic("nouveau"); await quand("l'accueil", (e) => e.accueil); }
      await taper(site + p);
      await quand(p, (e) => e.actif === `Page ${p}` && !e.charge && e.site);
    }
    await js(ui, `envoyer("basculerFavori")`);
    await attendre("le favori", () => js(ui, "favoris.length === 1"));
    // La liste ne prend jamais le clavier : sinon, tout ce qui est tapé après la première lettre se perd.
    await js(ui, "viserAdresse()");
    await ecrire("page");
    await attendre("trois pages", async () => (await lignes()).length === 4);
    assert.equal((await lignes())[0], "*Rechercher « page »");
    await pause(300);
    assert.equal(auClavier(), "Page /icone — Hivora Browser");
    await cdp(ui, "Input.insertText", { text: " icone" });
    await attendre("une page", async () => (await lignes()).length === 2);
    assert.match((await lignes())[1], /^Page \/icone/);
    await capturePanneau("suggestions");
    await ecrire("page");
    await attendre("trois pages", async () => (await lignes()).length === 4);
    await touche("Escape");
    await panneauFerme();
    assert.equal(await js(ui, "adresse.value"), "page", "Échap ferme la liste et garde le texte");
    await touche("Escape");
    assert.equal(await js(ui, "adresse.value"), `${site}/icone`);
    // Une adresse tapée : Entrée y va, même si une suggestion lui ressemble.
    await ecrire(`${site}/n`);
    await attendre("aller à", async () => (await lignes())[0] === `*Aller à ${site}/n`);
    await js(ui, "barre.requestSubmit()");
    await quand("/n", (e) => e.actif === "Page /n" && e.site);
    await panneauFerme();
  },
  async "aux flèches ou au clic : la page s'ouvre, ou son onglet s'il est déjà ouvert"() {
    // Aux flèches : /a est ouvert ailleurs, on y va sans rien rouvrir.
    await ecrire("page /a");
    await attendre("/a", async () => (await lignes()).some((l) => l.startsWith("Page /a") && l.endsWith("Déjà ouvert")));
    await touche("ArrowDown");
    assert.equal(await js(ui, "adresse.value"), `${site}/a`);
    assert.match((await lignes())[1], /^\*/);
    await js(ui, "barre.requestSubmit()");
    await quand("l'onglet /a", (e) => e.actif === "Page /a" && e.onglets.length === 3);
    // Au vrai clic, dans la liste : /icone n'est plus ouvert, c'est un favori.
    await ecrire("icone");
    await attendre("/icone", async () => (await lignes()).length === 2);
    const page = (await pages()).find((p) => p.url.endsWith("/panneau"));
    const [x, y] = await js(page, `(() => { const r = document.querySelectorAll(".rang")[1].getBoundingClientRect(); return [r.left + 60, r.top + 15]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await cdp(page, "Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
    await quand("/icone", (e) => e.adresse === `${site}/icone` && e.site && e.onglets.length === 3);
    await panneauFerme();
  },
  async "sur l'accueil aussi, et rien n'est proposé d'un autre espace"() {
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    await ecrire("page", "recherche.elements[0]");
    await attendre("des pages", async () => (await lignes()).length > 2);
    await capture("suggestions-accueil");
    const [l, a] = await js(ui, `[flottante.document.querySelector(".panneau").offsetWidth, recherche.getBoundingClientRect().width]`);
    assert.ok(Math.abs(l - a) <= 1, "aussi large que le champ");
    await js(ui, `(() => { const c = recherche.elements[0]; c.value = ""; c.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await panneauFerme();
    await js(ui, `envoyer("changerEspace", { id: espaces.find((e) => e.id !== espace).id })`);
    await quand("l'autre espace", (e) => e.accueil && e.onglets.length === 1);
    await ecrire("page", "recherche.elements[0]");
    await attendre("la recherche seule", async () => (await lignes()).length === 1);
    await js(ui, "fermerListe()");
  },
};
const ecrire = async (texte, champ = "adresse") => { await js(ui, `(() => { const c = ${champ}; c.focus(); c.select(); })()`); await cdp(ui, "Input.insertText", { text: texte }); };
const auClavier = () => execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(import.meta.dirname, "clavier.ps1"), String(programme.pid)], { encoding: "utf8" }).trim();
const micro = (page) => js(page, `navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); return "oui"; }, (e) => e.name)`);
const position = (page) => js(page, `new Promise((r) => navigator.geolocation.getCurrentPosition(() => r(0), (e) => r(e.code), { timeout: 2500 }))`);
const lignes = async () => (await js(ui, `propose && ouvert?.e === propose.e ? [...ouvert.e.querySelectorAll(".rang")].map((b) => (b.classList.contains("ici") ? "*" : "") + b.innerText.replace(/\s+/g, " ").trim()) : []`));
const touche = (key) => js(ui, `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "${key}", bubbles: true, cancelable: true }))`);
const droits = {
  async "tout est refusé d'office, et le bouton n'apparaît que si le site demande"() {
    await taper(`${site}/a`);
    await quand("/a", (e) => e.actif === "Page /a" && e.site);
    assert.equal(await js(ui, `document.getElementById("droits").hidden`), true);
    const page = await vue("/a");
    assert.equal(await micro(page), "NotAllowedError");
    assert.equal(await js(page, `navigator.mediaDevices.getUserMedia({ video: true }).then(() => "oui", (e) => e.name)`), "NotAllowedError");
    assert.equal(await position(page), 1);
    assert.equal(await js(page, "Notification.requestPermission()"), "denied");
    assert.equal(await js(page, `navigator.clipboard.readText().then(() => "oui", (e) => e.name)`), "NotAllowedError");
    await attendre("les demandes", () => js(ui, `["micro", "camera", "position", "notifications", "pressePapiers"].every((d) => dernier.onglets[0].demandes.includes(d)) && !document.getElementById("droits").hidden`));
    await ouvrirPanneau("droits");
    await pause(350);
    await capturePanneau("droits");
    assert.equal(await dansPanneau(`p.querySelectorAll('[aria-checked="false"]').length`), 5);
  },
  async "un droit donné vaut pour ce site seul, dans cet espace, et se retire"() {
    await dansPanneau(`[...p.querySelectorAll("[role=switch]")].find((b) => b.textContent.startsWith(T.droits.micro)).click()`);
    await attendre("autorisé", () => dansPanneau(`p.querySelectorAll('[aria-checked="true"]').length === 1`));
    const garde = () => JSON.parse(fs.readFileSync(path.join(perso, "droits.json"), "utf8"));
    assert.deepEqual(garde(), { [site]: ["micro"] });
    await js(ui, "fermerPanneau()");
    const page = await vue("/a");
    assert.equal(await micro(page), "oui");
    assert.equal(await position(page), 1, "la position reste refusée");
    // Un cadre d'un autre site n'a le micro que si la page le lui prête.
    for (const [prete, attendu] of [["", "NotAllowedError"], ["microphone", "oui"]]) {
      await js(page, `new Promise((r) => { const f = document.createElement("iframe"); f.allow = "${prete}"; f.src = "http://localhost:${port}/n"; f.onload = r; document.body.append(f); }).then(() => 1)`);
      const cadre = await attendre("le cadre", async () => (await (await fetch(`http://127.0.0.1:${debogage}/json`)).json()).find((p) => p.type === "iframe" && p.url.endsWith("/n")));
      assert.equal(await micro(cadre), attendu);
      await js(page, `document.querySelector("iframe").remove()`);
      await attendre("le cadre parti", async () => !(await (await fetch(`http://127.0.0.1:${debogage}/json`)).json()).some((p) => p.type === "iframe"));
    }
    // Le même serveur sous un autre nom est un autre site.
    await taper(`http://localhost:${port}/b`);
    await quand("/b", (e) => e.actif === "Page /b" && e.site);
    assert.equal(await js(ui, `document.getElementById("droits").hidden`), true);
    assert.equal(await micro(await attendre("la page", async () => (await pages()).find((p) => p.url === `http://localhost:${port}/b`))), "NotAllowedError");
    await js(ui, `document.querySelector('#autres [data-espace="travail"]').click()`);
    await quand("l'autre espace", (e) => e.accueil && e.onglets.length === 1);
    await taper(`${site}/n`);
    await quand("/n", (e) => e.actif === "Page /n" && e.site);
    assert.equal(await micro(await vue("/n")), "NotAllowedError", "un autre espace ne partage rien");
    await js(ui, `document.querySelector('#autres [data-espace="personnel"]').click()`);
    await quand("le retour", (e) => e.actif === "Page /b");
    await clic("menu");
    await clic("m-reglages");
    await attendre("dans les réglages", () => js(ui, `document.querySelectorAll("#sites-autorises li").length === 1`));
    await attendre("le volet", () => js(ui, `document.getElementById("volet-titre").textContent === T.reglagesCourt`));
    await js(ui, `$("sites-autorises").closest("details").open = true; document.querySelector("#sites-autorises li").scrollIntoView({ block: "end" })`);
    await pause(400);
    await capture("droits-reglages");
    await taper(`${site}/a`);
    await quand("/a", (e) => e.actif === "Page /a" && e.site);
    await js(await vue("/a"), "window.avant = true");
    await js(ui, `document.querySelector("#sites-autorises li button").click()`);
    await attendre("retiré", () => js(ui, `!document.querySelector("#sites-autorises li")`));
    assert.deepEqual(garde(), {});
    await attendre("la page rechargée, micro coupé", async () => !(await js(await vue("/a"), "window.avant")) && (await micro(await vue("/a"))) === "NotAllowedError");
  },
  async "une petite fenêtre de connexion ne demande rien et n'obtient rien"() {
    const page = await vue("/a");
    await js(page, `void (window.petite = window.open("/connexion", "c", "width=420,height=320"))`);
    const petite = await vue("/connexion");
    const reponse = await Promise.race([micro(petite), pause(3000).then(() => "une question reste posée")]);
    await js(page, "petite.close()");
    assert.equal(reponse, "NotAllowedError");
  },
};
const garder = (page) => js(page, `(async () => { document.cookie = "a=1; max-age=9999"; localStorage.b = 2; sessionStorage.c = 3; const o = indexedDB.open("d"); await new Promise((r) => { o.onsuccess = r; }); o.result.close(); return 1; })()`);
const restes = (page) => js(page, `(async () => [document.cookie, localStorage.length, sessionStorage.length, (await indexedDB.databases()).length].join())()`);
const donneesSites = {
  async "le cadenas montre une connexion claire et le nombre de cookies"() {
    await taper(`${site}/a`);
    await quand("/a", (e) => e.actif === "Page /a" && e.site);
    await garder(await vue("/a"));
    assert.equal(await restes(await vue("/a")), "a=1,1,1,1");
    await ouvrirPanneau("cadenas");
    await attendre("les cookies", () => dansPanneau(`p.innerText.includes(T.connexionClaire[0]) && p.innerText.includes(T.nombreCookies(1))`));
    await pause(350);
    await capturePanneau("site-clair");
  },
  async "les données du site s'effacent après confirmation, sans toucher à un autre site"() {
    const autre = `http://localhost:${port}`;
    await js(ui, "fermerPanneau()");
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    await taper(`${autre}/b`);
    await quand("/b", (e) => e.actif === "Page /b" && e.site);
    const b = await attendre("b", async () => (await pages()).find((p) => p.url === `${autre}/b`));
    await garder(b);
    await cliquer(0);
    await quand("/a", (e) => e.actif === "Page /a");
    await ouvrirPanneau("cadenas");
    await attendre("la réponse", () => dansPanneau(`p.innerText.includes(T.nombreCookies(1))`));
    await appuyerSur("danger");
    assert.equal(await restes(await vue("/a")), "a=1,1,1,1", "un seul clic n'efface rien");
    await appuyerSur("danger");
    await attendre("tout effacé", async () => (await restes(await vue("/a"))) === ",0,0,0");
    assert.equal(await restes(b), "a=1,1,1,1");
  },
  async "tout s'efface dans cet espace, pas dans l'autre"() {
    const effacer = async () => {
      await clic("menu");
      await clic("m-reglages");
      await attendre("le volet", () => js(ui, `document.getElementById("volet-titre").textContent === T.reglagesCourt`));
      await clic("effacer-donnees");
      await clic("effacer-donnees");
      await attendre("effacé", () => js(ui, `document.getElementById("effacer-donnees").textContent === T.donneesEffacees`));
    };
    await garder(await vue("/a"));
    await js(ui, `document.querySelector('#autres [data-espace="travail"]').click()`);
    await quand("l'autre espace", (e) => e.accueil && e.onglets.length === 1);
    await effacer(); // aucune page ouverte ici
    await clic("volet-fermer");
    assert.equal(await restes(await vue("/a")), "a=1,1,1,1", "l'autre espace n'est pas touché");
    await taper(`${site}/n`);
    await quand("/n", (e) => e.actif === "Page /n" && e.site);
    await garder(await vue("/n"));
    await js(ui, `document.querySelector('#autres [data-espace="personnel"]').click()`);
    await quand("le retour", (e) => e.actif === "Page /a");
    await effacer();
    await js(ui, `document.getElementById("effacer-donnees").scrollIntoView({ block: "center" })`);
    await pause(400);
    await capture("donnees-reglages");
    await clic("volet-fermer");
    await attendre("vide", async () => /^,0,\d,0$/.test(await restes(await vue("/a"))));
    assert.equal(await restes(await vue("/n")), "a=1,1,1,1");
  },
  async "le certificat d'un site chiffré est décrit"() {
    // Fait pour l'essai, jamais gardé. `openssl` vient avec Git.
    const [cle, cert] = ["cle.pem", "cert.pem"].map((n) => path.join(donnees, n));
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", cle, "-out", cert, "-days", "30", "-subj", "/CN=essai.hivora", "-addext", "subjectAltName=DNS:localhost"], { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
    const sur = https.createServer({ key: fs.readFileSync(cle), cert: fs.readFileSync(cert) }, (q, r) => r.writeHead(200, { "Content-Type": "text/html" }).end("<title>Chiffre</title>ok"));
    await taper(`https://localhost:${await ecouter(sur)}/`);
    await quand("la page", (e) => e.actif === "Chiffre" && e.site);
    await ouvrirPanneau("cadenas");
    await attendre("le certificat", () => dansPanneau(`p.innerText.includes("essai.hivora") && p.innerText.includes("TLS") && p.innerText.includes(T.voirCertificat)`));
    await pause(350);
    await capturePanneau("site-chiffre");
    await js(ui, "fermerPanneau()");
    sur.closeAllConnections();
    sur.close();
  },
};
const appuyerSur = (classe) => dansPanneau(`p.querySelector(".rang.${classe}").click()`);
// Chargée : avant, elle n'a pas encore ses droits.
const fenetreExtension = () => attendre("sa fenêtre", async () => {
  const f = (await pages()).find((p) => p.url.endsWith("/fenetre.html"));
  return f && (await js(f, `document.readyState === "complete" && !!chrome.storage`)) && f;
});
// Un faux store, à la place d'Internet : de vrais paquets signés, avec une clé faite ici.
const fausse = (name) => {
  const cles = generateKeyPairSync("rsa", { modulusLength: 2048 }), publique = cles.publicKey.export({ type: "spki", format: "der" }), empreinte = createHash("sha256").update(publique).digest().subarray(0, 16);
  const id = [...empreinte.toString("hex")].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""), ou = path.join(donnees, "store");
  const nombre = (n) => { const o = []; do { o.push((n & 127) | (n > 127 ? 128 : 0)); n >>= 7; } while (n); return Buffer.from(o); };
  const champ = (n, v) => Buffer.concat([nombre(n * 8 + 2), nombre(v.length), v]), sur4 = (n) => { const o = Buffer.alloc(4); o.writeUInt32LE(n); return o; };
  const publier = (version, permissions, abimer) => {
    const d = path.join(ou, id + version), zip = `${id}.zip`;
    fs.mkdirSync(path.join(d, "_metadata"), { recursive: true });
    fs.writeFileSync(path.join(d, "_metadata", "verified_contents.json"), "[]"); // comme dans le store
    fs.writeFileSync(path.join(d, "manifest.json"), JSON.stringify({ manifest_version: 3, name, version, permissions, action: { default_popup: "fenetre.html" }, background: { service_worker: "fond.js" } }));
    fs.writeFileSync(path.join(d, "fenetre.html"), "<h1>Coffre</h1>");
    fs.writeFileSync(path.join(d, "fond.js"), `chrome.runtime.onMessage.addListener((url) => { chrome.tabs.create({ url }).then((o) => chrome.storage.local.set({ rendu: o.id })); });`);
    execFileSync(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-a", "-cf", zip, "-C", id + version, "manifest.json", "fenetre.html", "fond.js", "_metadata"], { cwd: ou });
    const archive = fs.readFileSync(path.join(ou, zip)), signe = champ(1, empreinte);
    const signature = sign("sha256", Buffer.concat([Buffer.from("CRX3 SignedData\0"), sur4(signe.length), signe, archive]), cles.privateKey);
    const entete = Buffer.concat([champ(2, Buffer.concat([champ(1, publique), champ(2, signature)])), champ(10000, signe)]);
    if (abimer) archive[archive.length - 1] ^= 1;
    fs.writeFileSync(path.join(ou, `${id}.crx`), Buffer.concat([Buffer.from("Cr24"), sur4(3), sur4(entete.length), entete, archive]));
    fs.writeFileSync(path.join(ou, `${id}.xml`), `<gupdate><app appid="${id}" status="ok"><updatecheck status="ok" version="${version}"/></app></gupdate>`);
  };
  return { id, publier };
};
const demander = (id) => js(ui, `demanderExtension("${id}")`);
const installer = async (id) => {
  await demander(id);
  await attendre("la proposition", () => js(ui, "!!extensions.proposee"));
  await js(ui, `$("extension-proposee").querySelector(".principal").click()`);
  await attendre("installée", () => js(ui, `extensions.liste.some((e) => e.source === "${id}" && e.id === "${id}")`));
  await js(ui, `envoyer("epinglerExtension", { id: "${id}", oui: true })`);
  await attendre("épinglée", () => js(ui, `!!document.querySelector('[data-extension="${id}"]')`));
};
const connexionSuite = {
  async "une connexion reste, même si on ferme aussitôt"() {
    await taper(`${site}/connecter/moi`);
    await quand("connecté", (e) => e.actif === "connecté" && e.site);
    await js(ui, `setTimeout(() => $("quitter").click())`);
    await attendre("la sortie", () => sortie !== undefined);
    await attendre("le moteur arrêté", () => pages().then(() => false, () => true));
    sortie = undefined;
    lancer();
    await demarrer();
    await pause(1500);
    await taper(`${site}/qui`);
    await quand("toujours là", (e) => e.actif === "moi");
  },
  async "le menu des comptes lit la réponse de Google, même illisible"() {
    const compte = (nom, adresse, valable, parti) => ["gaia.l.a", 1, nom, adresse, "", 1, 1, 0, null, valable, "1", null, null, null, parti];
    const recevoir = async (texte) => { await js(ui, `afficherComptes(${JSON.stringify(texte)})`); return dansPanneau(`[...p.querySelectorAll(".un-compte, .vide-ici")].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`); };
    await clic("comptes");
    await attendre("le menu", () => js(ui, `ouvert?.bouton?.id === "comptes"`));
    await attendre("une réponse", () => js(ui, "!!comptes"));
    assert.deepEqual(await js(ui, "comptes"), { liste: [] });
    assert.deepEqual(await recevoir(JSON.stringify(["gaia.l.a.r", [compte("Zoé", "zoe@exemple.fr", 1, 0), compte("<b>Max", "max@exemple.fr", 0, 1)]])), ["G Google zoe@exemple.fr", "G Google max@exemple.fr · à reconnecter"]);
    for (const texte of ["", "<html>", "[]", '["gaia.l.a.r",{}]']) assert.deepEqual(await recevoir(texte), ["Aucun compte pour le moment."]);
    assert.deepEqual(await recevoir('["gaia.l.a.r",[]]'), ["Aucun compte pour le moment."]);
    await js(ui, "fermerPanneau()");
    await panneauFerme();
  },
};
Object.assign(connexionSuite, {
  async "le + demande quel service ajouter, et crée sa ligne"() {
    const lignes = () => dansPanneau(`[...p.querySelectorAll(".un-compte")].map((e) => e.innerText.replace(/\\s+/g, " ").trim() + " " + e.querySelectorAll("button").length)`);
    const menu = async () => { await pause(400); await clic("comptes"); await attendre("le menu", () => js(ui, "!!ouvert && !!ajoutes && !!comptes")); };
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    const voulus = [["Google", "accounts.google.com", "Drive"], ["Outlook", "outlook.live.com", "OneDrive"], ["Infomaniak", "mail.infomaniak.com", "kDrive"], ["Proton", "mail.proton.me", "Proton Drive"]];
    for (const [n, [nom, hote, fichiers]] of voulus.entries()) {
      await menu();
      assert.equal((await lignes()).length, n);
      await appuyer("Ajouter un compte");
      if (!n) await capturePanneau("ajouter");
      // Google reste proposé : on peut y avoir plusieurs comptes.
      assert.deepEqual(await dansPanneau(`[...p.querySelectorAll(".un-service > span")].map((e) => e.textContent)`), voulus.map((v) => v[0]).filter((v, i) => !i || i >= n));
      await dansPanneau(`[...p.querySelectorAll(".un-service")].find((e) => e.innerText.includes("${nom}")).click()`);
      await quand(nom, (e) => e.adresse.startsWith(`https://${hote}/`) && e.actif === "Sans compte");
    }
    await menu();
    assert.deepEqual(await lignes(), voulus.map(([nom, , f]) => `${nom[0]} ${nom} Mails, ${f} 4`), "tous pareils");
    await capturePanneau("comptes");
    await js(ui, "fermerPanneau()");
  },
  async "retirer un compte déconnecte de Google, et ne garde rien de lui"() {
    const cookies = async () => { const p = (await pages()).find((p) => p.url.startsWith(site)); return (await cdp(p, "Network.getAllCookies")).cookies.map((c) => c.name).sort().join(); };
    const menu = async () => { await pause(400); await clic("comptes"); await attendre("la réponse", () => js(ui, "!!ouvert && !!comptes"), 12000); };
    const retirer = async () => { await outil("Retirer de cet espace : zoe@exemple.fr"); await appuyer("Retirer Google de cet espace"); await attendre("retiré", () => js(ui, "!!comptes && motComptes === T.retraitFait"), 15000); };
    const outil = (nom) => dansPanneau(`p.querySelector('[aria-label="${nom}"]').click()`);
    const entrer = async () => { await taper("https://mail.google.com/entrer"); await quand("entrée", (e) => e.actif === "entrée"); await taper("https://mail.google.com/boite"); await quand("la boîte", (e) => e.actif === "Boîte de Zoé" && e.site); };
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    await entrer();
    const boite = async () => (await pages()).find((p) => p.url.endsWith("/boite"));
    await js(await boite(), `localStorage.setItem("mail", "secret")`);
    await menu();
    assert.deepEqual(await js(ui, "comptes.liste"), [{ nom: "Zoé", adresse: "zoe@exemple.fr", ouvert: true }]);
    for (const [nom, adresse] of [["Mails", "mail.google.com/mail/"], ["Drive", "drive.google.com/"], ["Gérer", "myaccount.google.com/"]]) {
      await outil(`${nom} : zoe@exemple.fr`);
      await quand(nom, (e) => e.adresse === `https://${adresse}?authuser=zoe%40exemple.fr` && e.actif === "Boîte de Zoé");
      await js(ui, `document.querySelector("#onglets [aria-current] ~ .fermer").click()`);
      await quand("la boîte", (e) => e.adresse.endsWith("/boite"));
      await menu();
    }
    await outil("Retirer de cet espace : zoe@exemple.fr");
    await capturePanneau("retrait");
    assert.equal(await cookies(), "SID,compte,ici", "un seul clic ne fait rien");
    await js(ui, "fermerPanneau()");
    await panneauFerme();
    await menu();
    await retirer();
    assert.deepEqual(await js(ui, "comptes"), { liste: [] }, "Google le confirme");
    assert.equal(google.sorties, 1, "Google est prévenu");
    assert.equal(await cookies(), "compte", "les autres sites restent connectés");
    await quand("la boîte rechargée", (e) => e.actif === "Sans compte");
    assert.equal(await js(await boite(), "localStorage.length"), 0);
    await js(ui, "fermerPanneau()");
    // Google injoignable : le compte part quand même de ce PC.
    await entrer();
    await menu();
    google.serveur.close();
    google.serveur.closeAllConnections();
    await retirer();
    assert.equal(await js(ui, "comptes.mot"), true);
    assert.equal(await cookies(), "compte");
    // Un autre service ne touche ni aux sites ni aux comptes voisins.
    const poser = async (nom, domaine) => cdp((await pages()).find((p) => p.url.startsWith(site)), "Network.setCookie", { name: nom, value: "1", domain: domaine, path: "/", secure: true });
    for (const [n, d] of [["p", ".proton.me"], ["v", "account.protonvpn.com"], ["k", ".infomaniak.com"], ["m", ".live.com"]]) await poser(n, d);
    for (const [nom, reste] of [["Proton", "compte,k,m"], ["Infomaniak", "compte,m"], ["Outlook", "compte"]]) {
      await outil(`Retirer de cet espace : ${nom}`);
      await appuyer(`Retirer ${nom} de cet espace`);
      await attendre("retiré", () => dansPanneau(`p.innerText.includes(T.retraitFait)`));
      assert.equal(await cookies(), reste, nom);
    }
    await js(ui, "fermerPanneau()");
  },
  async "sur le disque, rien de lisible, et tout se relit"() {
    const fichiers = [donnees, perso].flatMap((d) => fs.readdirSync(d).filter((n) => /\.jsonl?$/.test(n)).map((n) => path.relative(donnees, path.join(d, n))));
    assert.ok([path.join("Profiles", "personnel", "historique.jsonl"), "session.json", "profil.json"].every((n) => fichiers.includes(n)), fichiers.join());
    for (const n of fichiers) assert.equal(fs.readFileSync(path.join(donnees, n)).subarray(0, 8).toString(), "\0HIVORA1", n);
    assert.equal(await js(ui, "profil.nom"), "Camille", "un fichier en clair d'avant est repris");
    await js(ui, `$("menu").click()`);
    await js(ui, `envoyer("volet", { nom: "historique" })`);
    await attendre("l'historique", () => js(ui, `$("visites").innerText.includes("entrée")`));
  },
});
const extensionsSuite = {
  async "une extension montre ce qu'elle demande avant d'être installée"() {
    const choisi = path.join(donnees, "a-choisir");
    await clic("m-extensions");
    await attendre("le volet", () => js(ui, `volet === "extensions"`));
    await clic("ajouter-extension");
    await attendre("un dossier sans extension", () => js(ui, `$("mot-extension").textContent === T.motsExtension.sansManifeste`));
    fs.mkdirSync(choisi);
    const manifeste = { manifest_version: 3, name: "Essai", version: "1", permissions: ["tabs", "scripting", "storage"], host_permissions: ["http://*/*"], content_scripts: [{ matches: ["http://*/*"], js: ["page.js"] }], background: { service_worker: "fond.js" }, action: { default_popup: "fenetre.html" } };
    fs.writeFileSync(path.join(choisi, "manifest.json"), JSON.stringify(manifeste));
    fs.writeFileSync(path.join(choisi, "page.js"), `document.documentElement.dataset.essai = "1";`);
    fs.writeFileSync(path.join(choisi, "fond.js"), `chrome.runtime.onMessage.addListener((m, _, rendre) => { chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([t]) => rendre(t?.url)); return true; });`);
    fs.writeFileSync(path.join(choisi, "fenetre.html"), `<title>Fenêtre</title><h1>Extension</h1>`);
    await clic("ajouter-extension");
    await attendre("la proposition", () => js(ui, `!$("extension-proposee").hidden`));
    assert.equal(await js(ui, `document.querySelector("#extension-proposee .grave").textContent === T.toutesPages`), true);
    await pause(400);
    await capture("proposee");
    await js(ui, `$("extension-proposee").querySelector(".choix-extension button").click()`);
    await attendre("refusée", () => js(ui, `$("extension-proposee").hidden && !extensions.liste.length`));
    assert.deepEqual(fs.readdirSync(path.join(donnees, "extensions")), [], "ses fichiers sont partis");
    await clic("ajouter-extension");
    await attendre("la proposition", () => js(ui, `!$("extension-proposee").hidden`));
    await js(ui, `$("extension-proposee").querySelector(".principal").click()`);
    await attendre("installée", () => js(ui, `extensions.liste.length === 1 && extensions.liste[0].actif && !extensions.mot`));
    await pause(300);
    await capture("extensions");
    await disposer();
    await pause(300);
    await capture("extensions-cote");
    await disposer();
    await clic("volet-fermer");
  },
  async "le puzzle ouvre une extension, et l'épingle ou non"() {
    const boutons = () => js(ui, `document.querySelectorAll("[data-extension]").length`);
    const epingle = async (n) => { await dansPanneau(`p.querySelector(".une-extension .crayon").click()`); await attendre("l'épingle", async () => (await boutons()) === n); };
    assert.equal(await boutons(), 0, "pas épinglée d'office");
    await clic("b-extensions");
    await attendre("le menu", () => js(ui, `ouvert?.bouton?.id === "b-extensions"`));
    await pause(300);
    await capture("puzzle");
    await dansPanneau(`p.querySelector(".une-extension .rang").click()`);
    await js(await fenetreExtension(), "setTimeout(() => close(), 60)");
    await attendre("fermée", async () => !(await pages()).some((p) => p.url.endsWith("/fenetre.html")));
    await pause(400);
    await clic("b-extensions");
    await attendre("le menu", () => js(ui, `ouvert?.bouton?.id === "b-extensions"`));
    await epingle(1);
    await epingle(0);
    await epingle(1); // les essais suivants passent par son bouton
    assert.equal(JSON.parse(fs.readFileSync(path.join(donnees, "extensions.json"))).extensions[0].epinglee, true);
    await js(ui, "fermerPanneau()");
    await panneauFerme();
  },
  async "elle agit sur les sites, jamais sur l'interface"() {
    await taper(`${site}/a`);
    await quand("/a", (e) => e.actif === "Page /a" && e.site);
    await attendre("son script dans la page", async () => js(await vue("/a"), `document.documentElement.dataset.essai === "1"`));
    assert.equal(await js(ui, `document.documentElement.dataset.essai ?? "" `), "");
  },
  async "sa fenêtre connaît la page affichée et ouvre ses liens dans un onglet"() {
    const ouvrir = async () => {
      await pause(400);
      await js(ui, `document.querySelector("[data-extension]").click()`);
      return fenetreExtension();
    };
    const fermee = () => attendre("sa fenêtre fermée", async () => !(await pages()).some((p) => p.url.endsWith("/fenetre.html")));
    let f = await ouvrir();
    const vus = (demande) => js(f, `chrome.tabs.query(${JSON.stringify(demande)}).then((l) => l.map((t) => t.url).sort().join())`);
    assert.equal(await vus({ active: true, currentWindow: true }), `${site}/a`);
    assert.equal(await js(f, `chrome.tabs.query({ active: true, windowId: chrome.windows.WINDOW_ID_CURRENT }).then((l) => l[0].url)`), `${site}/a`);
    assert.ok(!(await vus({})).includes("hivora.localhost"), "l'interface ne se voit pas");
    await js(f, `chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => { document.title = "rempli"; } })).then(() => true)`);
    await quand("la page remplie", (e) => e.actif === "rempli");
    await js(f, `chrome.storage.local.set({ coffre: "plein" }).then(() => true)`);
    await js(f, `void chrome.tabs.create({ url: "${site}/b" })`);
    await quand("un onglet de plus", (e) => e.onglets.length === 2 && e.actif === "Page /b");
    await fermee();
    f = await ouvrir();
    assert.equal(await vus({ active: true, currentWindow: true }), `${site}/b`);
    // Toute dans la fenêtre d'Hivora, que son bouton soit en haut ou en bas.
    const dedans = async () => {
      const place = (p) => js(p, "[screenX, screenY, screenX + innerWidth, screenY + innerHeight]"), [a, b] = [await place(f), await place(ui)];
      assert.ok(a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3], `${a} dans ${b}`);
    };
    await dedans();
    assert.equal(await js(f, `chrome.runtime.sendMessage("où")`), `${site}/b`, "son service de fond voit la même page");
    // Sa fenêtre suit la taille de la page, dans les deux sens.
    const mesure = (l, h) => attendre(`${l} sur ${h}`, async () => String(await js(f, "[innerWidth, innerHeight]")) === `${l},${h}`);
    await js(f, `Object.assign(document.body.style, { margin: 0, width: "560px", height: "500px" })`);
    await mesure(560, 500);
    await dedans();
    await js(f, `Object.assign(document.body.style, { width: "350px", height: "300px" })`);
    await mesure(350, 300);
    await dedans();
    await js(f, `document.body.style.height = "calc(100vh - 10px)"`);
    await pause(500);
    assert.ok((await js(f, "innerHeight")) >= 280, "pas de rétrécissement sans fin");
    await dedans();
    await js(f, "setTimeout(() => close(), 60)");
    await fermee();
    await disposer();
    f = await ouvrir();
    await dedans();
    await js(f, "setTimeout(() => close(), 60)");
    await fermee();
    await disposer();
  },
  async "une nouvelle version garde ses données, dans chaque espace les siennes"() {
    const choisi = path.join(donnees, "a-choisir", "manifest.json"), m = JSON.parse(fs.readFileSync(choisi, "utf8"));
    fs.writeFileSync(choisi, JSON.stringify({ ...m, version: "2" }));
    await clic("m-extensions");
    await clic("ajouter-extension");
    await attendre("la proposition", () => js(ui, `!$("extension-proposee").hidden && !$("extension-proposee").querySelector(".principal").disabled`));
    await js(ui, `$("extension-proposee").querySelector(".principal").click()`);
    await attendre("à jour", () => js(ui, `extensions.liste.length === 1 && extensions.liste[0].version === "2" && !extensions.mot`));
    await clic("volet-fermer");
    const lire = async () => {
      await pause(400);
      await js(ui, `document.querySelector("[data-extension]").click()`);
      const f = await fenetreExtension();
      const vu = await js(f, `chrome.storage.local.get("coffre").then((r) => (r.coffre ?? "vide") + chrome.runtime.getManifest().version)`);
      await js(f, "setTimeout(() => close(), 60)");
      await attendre("fermée", async () => !(await pages()).some((p) => p.url.endsWith("/fenetre.html")));
      return vu;
    };
    assert.equal(await lire(), "plein2");
    await js(ui, `envoyer("creerEspace", { nom: "Travail" })`);
    await attendre("l'autre espace", () => js(ui, `espace !== "personnel"`));
    assert.equal(await lire(), "vide2");
    await js(ui, `envoyer("changerEspace", { id: "personnel" })`);
    await attendre("le premier espace", () => js(ui, `espace === "personnel"`));
  },
  async "désactivée elle n'agit plus, et supprimée elle disparaît"() {
    const agit = async (attendu) => {
      await clic("recharger");
      await pause(500);
      await attendre(`agit : ${attendu}`, async () => (await js(await vue("/b"), `document.readyState === "complete" && (document.documentElement.dataset.essai === "1")`)) === attendu);
    };
    await quand("/b", (e) => e.actif === "Page /b");
    await agit(true);
    const bascule = async (oui) => { await js(ui, `document.querySelector("#liste-extensions .bascule").click()`); await attendre("la bascule", () => js(ui, `extensions.liste[0].actif === ${oui}`)); };
    await bascule(false);
    assert.equal(await js(ui, `document.querySelectorAll("[data-extension]").length`), 0);
    await agit(false);
    await bascule(true);
    await agit(true);
    const oter = () => js(ui, `document.querySelector("#liste-extensions .actions button:last-child").click()`);
    await oter();
    assert.equal(await js(ui, "extensions.liste.length"), 1, "deux clics");
    await oter();
    await attendre("supprimée", () => js(ui, "!extensions.liste.length"));
    await agit(false);
  },
  async "le store : paquet signé seulement, et sa page montre notre bouton"() {
    const vues = await js(ui, `["detail/privacy-badger/pkehgijcmpdhfbdbbnkijodmdjhbjlgp?hl=fr", "detail/pkehgijcmpdhfbdbbnkijodmdjhbjlgp", "detail/x/pkeh", "search/pkehgijcmpdhfbdbbnkijodmdjhbjlgp", ""].map((a) => { afficherStore("https://chromewebstore.google.com/" + a); return $("ajouter-store").hidden; })`);
    assert.deepEqual(vues, [false, false, true, true, true]);
    assert.equal(await js(ui, `afficherStore("https://mechant.fr/chromewebstore.google.com/detail/pkehgijcmpdhfbdbbnkijodmdjhbjlgp"), $("ajouter-store").hidden`), true);
  },
  async "une extension du store se met à jour seule au démarrage suivant, sauf si elle demande plus de droits"() {
    const { id, publier } = fausse("Faux Bitwarden");
    const fiche = path.join(donnees, "extensions.json");
    const redemarrer = async () => {
      await js(ui, `setTimeout(() => $("quitter").click())`);
      await attendre("la sortie", () => sortie !== undefined);
      await attendre("le moteur arrêté", () => pages().then(() => false, () => true));
      fs.writeFileSync(fiche, JSON.stringify({ ...JSON.parse(fs.readFileSync(fiche, "utf8")), verifie: 0 }));
      lancer();
      await demarrer();
      await attendre("sa liste", () => js(ui, "extensions.liste.length > 0"));
    };
    const enMarche = async (code = "chrome.runtime.getManifest().version") => {
      await pause(400);
      await js(ui, `document.querySelector("[data-extension]").click()`);
      const f = await fenetreExtension(), vu = await js(f, code);
      await js(f, "setTimeout(() => close(), 60)");
      await attendre("fermée", async () => !(await pages()).some((p) => p.url.endsWith("/fenetre.html")));
      return vu;
    };
    publier("1", ["storage"], true);
    await demander(id);
    await attendre("fausse signature refusée", () => js(ui, "extensions.mot === 'empreinteFausse' && !extensions.proposee"));
    publier("1", ["storage"]);
    await installer(id);
    assert.equal(await enMarche(`chrome.storage.local.set({ coffre: "plein" }).then(() => chrome.runtime.getManifest().version)`), "1");

    // Le signal du bouton du store ne fait rien depuis un autre site.
    await js(await vue("/b"), `void open("https://chromewebstore.google.com/hivora-ajouter")`);
    await pause(500);
    assert.deepEqual(await js(ui, `[!!extensionAttend, !!extensions.mot, dernier.onglets.some((o) => o.adresse.includes("chromewebstore"))]`), [false, false, false]);
    // Sans le droit de voir les adresses, elle reçoit quand même la page affichée, pas une de nos vues cachées.
    await pause(400);
    await js(ui, `document.querySelector("[data-extension]").click()`);
    const elle = await fenetreExtension(), large = await js(await vue("/b"), "innerWidth");
    assert.deepEqual(await js(elle, `chrome.tabs.query({ active: true, currentWindow: true }).then((l) => l.map((t) => [t.url ?? null, Math.abs(t.width - ${large}) < 3]))`), [[null, true]]);
    await js(elle, "setTimeout(() => close(), 60)");
    await attendre("fermée", async () => !(await pages()).some((p) => p.url.endsWith("/fenetre.html")));
    // Un site ouvert par son service de fond arrive dans un onglet.
    await pause(400);
    await js(ui, `document.querySelector("[data-extension]").click()`);
    await js(await fenetreExtension(), `void chrome.runtime.sendMessage("${site}/b").catch(() => {})`); // elle se ferme : pas de réponse
    await quand("son onglet", (e) => e.actif === "Page /b");
    // Elle reçoit le vrai onglet : Dashlane, par exemple, attend sa réponse.
    await pause(400);
    await js(ui, `document.querySelector("[data-extension]").click()`);
    const rendu = await fenetreExtension();
    await attendre("le vrai onglet", () => js(rendu, `Promise.all([chrome.storage.local.get("rendu"), chrome.tabs.query({ active: true, currentWindow: true })]).then(([r, [t]]) => r.rendu > 0 && r.rendu === t.id)`));
    await js(rendu, "setTimeout(() => close(), 60)");
    await attendre("fermée", async () => !(await pages()).some((p) => p.url.endsWith("/fenetre.html")));
    await pause(400);
    // Ses propres pages aussi, sans faire tomber le moteur ; un site, lui, ne peut pas les ouvrir.
    await js(await vue("/b"), `void open("chrome-extension://${id}/fenetre.html")`);
    await pause(800);
    assert.ok(!(await pages()).some((p) => p.url.endsWith("/fenetre.html")), "un site n'ouvre pas une page d'extension");
    await js(ui, `document.querySelector("[data-extension]").click()`);
    await js(await fenetreExtension(), `void chrome.tabs.create({ url: "fenetre.html?reglages" })`);
    const reglages = await quand("ses réglages dans un onglet", (e) => e.adresse.endsWith("fenetre.html?reglages"));
    await pause(2500);
    await js(ui, `document.querySelector("#onglets [aria-current] ~ .fermer").click()`);
    await quand("un onglet de moins", (e) => e.onglets.length < reglages.onglets.length);

    publier("2", ["storage"]);
    await redemarrer();
    assert.equal(await enMarche(), "1");
    await attendre("la version 2 en attente", () => js(ui, "extensions.liste[0].version === '2' && extensions.enAttente.length === 1 && !extensions.proposee"));
    assert.equal(await enMarche(), "1", "pas pendant qu'on s'en sert");
    await redemarrer();
    assert.equal(await enMarche(`chrome.storage.local.get("coffre").then((r) => r.coffre + chrome.runtime.getManifest().version)`), "plein2");
    assert.equal(await js(ui, "extensions.enAttente.length"), 0);

    publier("3", ["storage", "history"]);
    await redemarrer();
    await attendre("la question", () => js(ui, `!!extensions.proposee && $("menu").classList.contains("signale")`));
    await clic("menu");
    await attendre("le menu", () => js(ui, `volet === "menu" && $("m-extensions").classList.contains("signale")`));
    await pause(400);
    await capture("extension-signalee");
    await clic("m-extensions");
    await attendre("ses nouveaux droits seulement", () => js(ui, `[...document.querySelectorAll("#extension-proposee li")].map((l) => l.textContent).join() === T.pouvoirs.history && !$("menu").classList.contains("signale")`));
    await capture("extension-droits");
    await js(ui, `$("extension-proposee").querySelector(".choix-extension button").click()`);
    await attendre("refusée", () => js(ui, "!extensions.proposee"));
    assert.equal(await enMarche(), "2");
    assert.ok(JSON.parse(fs.readFileSync(fiche, "utf8")).verifie > 0, "pas de nouvelle question avant demain");

    // Deux extensions qui demandent plus de droits posent leur question l'une après l'autre.
    const autre = fausse("Faux Dark Reader");
    autre.publier("1", ["storage"]);
    await installer(autre.id);
    autre.publier("2", ["storage", "cookies"]);
    await redemarrer();
    await attendre("la première question", () => js(ui, "!!extensions.proposee"));
    await pause(1500); // la seconde a eu le temps d'arriver
    await clic("m-extensions");
    const vues = [];
    for (let n = 0; n < 2; n++) {
      await attendre("une question", () => js(ui, `!!extensions.proposee && !${JSON.stringify(vues)}.includes(extensions.proposee.source)`));
      vues.push(await js(ui, "extensions.proposee.source"));
      await js(ui, `$("extension-proposee").querySelector(".choix-extension button").click()`);
    }
    assert.deepEqual(vues.sort(), [id, autre.id].sort());
    await attendre("plus de question", () => js(ui, "!extensions.proposee"));
  },
};
const privee = {
  async "le menu range ses lignes en trois groupes"() {
    await clic("menu");
    await attendre("le menu", () => js(ui, `document.getElementById("volet-titre").textContent === T.menu`));
    assert.equal(await js(ui, `[...document.querySelectorAll('[data-nom="menu"] > *')].map((e) => e.id.slice(2) || "|").join(" ")`), "nouveau prive | favoris historique telechargements | espaces extensions pdf imprimer reglages quitter");
    await pause(400);
    await capture("menu");
    await clic("volet-fermer");
  },
  async "une fenêtre privée ne partage rien et ne laisse rien sur le disque"() {
    const normale = ui, lu = (nom) => { try { const ici = path.join(perso, nom); return fs.readFileSync(fs.existsSync(ici) ? ici : path.join(donnees, nom), "utf8"); } catch { return ""; } };
    await taper(`${site}/connecter/camille`);
    await quand("connecté", (e) => e.actif === "connecté");
    await js(ui, `envoyer("autoriser", { site: "${site}", droit: "micro", oui: true })`);
    await attendre("le droit", () => lu("droits.json").includes("micro"));
    const ouvrir = async () => {
      await js(normale, `$("m-prive").click()`);
      ui = await attendre("la fenêtre privée", async () => (await pages()).find((p) => p.url === INTERFACE && p.id !== normale.id), 15000);
      await quand("son accueil", (e) => e.accueil && e.onglets.length === 1);
      await attendre("privée", () => js(ui, `document.body.classList.contains("prive") && profil?.fait`));
    };
    const fermer = async () => {
      await js(ui, `setTimeout(() => $("quitter").click())`);
      await attendre("fermée", async () => (await pages()).filter((p) => p.url === INTERFACE).length === 1);
      ui = normale;
    };
    await ouvrir();
    await pause(2600); // la fenêtre normale enregistre ses propres onglets
    await capture("privee");
    assert.equal(await js(ui, "Object.keys(dernier.droits).length"), 0, "aucun droit repris");
    await ouvrirPanneau("espace");
    assert.equal(await dansPanneau(`p.querySelectorAll(".un-espace").length`), 0, "les panneaux s'ouvrent, sans les espaces");
    await js(ui, "fermerPanneau()");
    const avant = ["reglages.json", "droits.json", "espaces.json", "session.json", "historique.jsonl", "telechargements.json", "bilan.json"].map(lu);
    await taper(`${site}/qui`);
    await quand("pas connecté", (e) => e.actif === "personne");
    const marque = "zz-marque-secrete";
    await taper(`${site}/connecter/zzmarquecookie`);
    await quand("connecté en privé", (e) => e.actif === "connecté");
    await taper(`${site}/${marque}`);
    await quand("la page secrète", (e) => e.actif === `Page /${marque}` && e.site);
    const page = await vue(`/${marque}`);
    await js(page, `localStorage.setItem("x", "zz-marque-secrete"); document.cookie = "y=zz-marque-secrete; max-age=9999"`);
    await js(ui, `envoyer("basculerBlocage")`);
    await attendre("le bouclier coupé ici", () => js(ui, "dernier.reglages.sans_blocage.length === 1"));
    await js(ui, `envoyer("autoriser", { site: "${site}", droit: "camera", oui: true })`);
    await js(ui, `envoyer("autoriser", { site: "${site}", droit: "position", oui: true })`);
    await attendre("les deux droits, ici", () => js(ui, `dernier.droits["${site}"]?.length === 2`));
    await js(ui, `envoyer("creerEspace", { nom: "non" })`);
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    await taper(`${site}/icone`);
    await quand("/icone", (e) => e.actif === "Page /icone" && e.site);
    await js(ui, `envoyer("basculerFavori")`);
    await attendre("le favori gardé", () => lu("favoris.json").includes("/icone"));
    await pause(2500); // la session s'écrit après deux secondes
    await fermer();
    await pause(500);
    assert.deepEqual(["reglages.json", "droits.json", "espaces.json", "session.json", "historique.jsonl", "telechargements.json", "bilan.json"].map(lu), avant, "aucun fichier changé");
    const traces = [];
    let vus = 0;
    for (const f of fs.readdirSync(donnees, { recursive: true, withFileTypes: true })) {
      if (!f.isFile()) continue;
      const ou = path.join(f.parentPath, f.name);
      try { const t = fs.readFileSync(ou); vus++; if (["zz-marque-secrete", "zzmarquecookie"].some((m) => t.includes(m) || t.includes(Buffer.from(m, "utf16le")))) traces.push(ou); } catch {}
    }
    assert.ok(vus > 50, `${vus} fichiers fouillés`);
    assert.deepEqual(traces, []);
    // La fenêtre normale n'a pas bougé, et une nouvelle fenêtre privée repart de zéro.
    await taper(`${site}/qui`);
    await quand("toujours connecté", (e) => e.actif === "camille");
    await ouvrir();
    await taper(`${site}/qui`);
    await quand("oublié", (e) => e.actif === "personne");
    await fermer();
  },
};
const favorisSuite = {
  async "l'import montre d'abord ce qu'il a trouvé, puis n'ajoute que ce qui manque"() {
    const lu = () => { try { return JSON.parse(fs.readFileSync(path.join(perso, "favoris.json"), "utf8")); } catch { return { favoris: [], dossiers: [] }; } };
    await clic("menu");
    await clic("m-favoris");
    await attendre("le volet", () => js(ui, `document.getElementById("volet-titre").textContent === T.favorisCourt`));
    await clic("importer");
    await attendre("rien trouvé", () => dansPanneau("p.innerText.trim() === T.rienAImporter"));
    await js(ui, "fermerPanneau()");
    const brave = path.join(donnees, "autres", "BraveSoftware", "Brave-Browser", "User Data", "Default");
    fs.mkdirSync(brave, { recursive: true });
    const url = (n) => ({ type: "url", name: `Site ${n}`, url: `${site}/${n}` });
    fs.writeFileSync(path.join(brave, "Bookmarks"), JSON.stringify({ roots: { bookmark_bar: { children: [url(1), url(2), url(3), { type: "folder", name: "Cuisine", children: [url(4), url(5)] }] }, other: { children: [url(6), { type: "url", name: "x", url: "javascript:alert(1)" }] } } }));
    await pause(400);
    await clic("importer");
    await attendre("Brave", () => dansPanneau("p.innerText.includes(`Brave : ${T.nombreFavoris(6)}`)"));
    assert.equal(lu().favoris.length, 0, "rien n'est ajouté avant le choix");
    await pause(350);
    await capturePanneau("importer");
    await dansPanneau(`p.querySelector("button").click()`);
    await attendre("importés", () => lu().favoris.length === 6 && js(ui, `document.getElementById("importer").textContent === T.importes(6)`));
    assert.deepEqual(lu().dossiers.map((d) => d.nom), ["Cuisine"]);
    await pause(400);
    await clic("importer");
    await attendre("déjà fait", () => dansPanneau(`p.innerText.includes(T.dejaImporte) && !p.querySelector("button")`));
    await js(ui, "fermerPanneau()");
    await capture("importes");
  },
  async "l'ordre des favoris se change à la souris et au clavier, dans le volet et dans le menu de l'espace"() {
    const ordre = () => JSON.parse(fs.readFileSync(path.join(perso, "favoris.json"), "utf8")).favoris.map((f) => f.adresse.at(-1) + (f.dossier ? "d" : "")).join(" ");
    const li = (n) => `[...document.querySelectorAll("#liste-favoris li")].find((l) => l.dataset.cle === "${site}/${n}")`;
    assert.equal(await ordre(), "1 2 3 4d 5d 6");
    await glisserDans(ui, li(3), li(1), async () => { assert.equal(await js(ui, `document.querySelectorAll("#liste-favoris .pose-avant").length`), 1); await capture("ordre"); });
    await attendre("avant le premier", () => ordre() === "3 1 2 4d 5d 6");
    assert.equal(await js(ui, `document.querySelectorAll(".pose-avant, .pose-apres, .fantome").length`), 0);
    await glisserDans(ui, li(2), li(5));
    await attendre("dans le dossier, avant le cinquième", () => ordre() === "3 1 4d 2d 5d 6");
    await glisserDans(ui, li(2), li(6));
    await attendre("sorti du dossier", () => ordre() === "3 1 4d 5d 2 6");
    await js(ui, `(() => { const b = ${li(6)}.querySelector(".page"); b.focus(); b.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true })); })()`);
    await attendre("au clavier", () => ordre() === "3 1 4d 5d 6 2");
    assert.equal(await js(ui, "document.activeElement.closest('li')?.dataset.cle"), `${site}/6`, "le clavier le suit");
    await clic("volet-fermer");
    await ouvrirPanneau("espace");
    const page = (await pages()).find((p) => p.url.endsWith("/panneau")), une = (n) => `document.querySelector('[data-adresse="${site}/${n}"]')`;
    await glisserDans(page, une(1), une(3), async () => { await pause(250); await capturePanneau("ordre-espace"); });
    await attendre("dans le menu de l'espace", () => ordre() === "1 3 4d 5d 6 2");
    await js(ui, "fermerPanneau()");
  },
};
// Ce que lisent les scripts d'empreinte courants, et ce qui doit rester exact.
const RELEVE = `(async () => {
  const c = document.createElement("canvas"); [c.width, c.height] = [220, 60];
  const x = c.getContext("2d"), g = x.createLinearGradient(0, 0, 220, 60);
  g.addColorStop(0, "#f60"); g.addColorStop(1, "#069"); x.fillStyle = g; x.fillRect(0, 0, 220, 60);
  x.font = "18px Arial"; x.fillStyle = "#123"; x.fillText("Empreinte \u{1F600}", 4, 30);
  const court = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", t))].slice(0, 6).join(".");
  const image = async () => court(x.getImageData(0, 0, 220, 60).data), url = async () => court(new TextEncoder().encode(c.toDataURL()));
  const a = new OfflineAudioContext(1, 5000, 44100), o = a.createOscillator(); o.type = "triangle"; o.frequency.value = 10000; o.connect(a.destination); o.start();
  const son = (await a.startRendering()).getChannelData(0);
  const w = document.createElement("canvas").getContext("webgl"), e = w?.getExtension("WEBGL_debug_renderer_info");
  const u = document.createElement("canvas"); [u.width, u.height] = [64, 64];
  const y = u.getContext("2d"); y.fillStyle = "rgb(200, 100, 50)"; y.fillRect(0, 0, 64, 64);
  const f = document.createElement("iframe"); document.body.append(f);
  const vide = f.contentWindow.navigator.hardwareConcurrency; f.remove();
  return { image: await image(), encore: await image(), url: await url(), encoreUrl: await url(), son: await court(son.buffer.slice()), carte: e && w.getParameter(e.UNMASKED_RENDERER_WEBGL),
    coeurs: navigator.hardwareConcurrency, vide, pipette: [...x.getImageData(9, 9, 1, 1).data].join(), uni: y.getImageData(0, 0, 64, 64).data.every((v, i) => v === [200, 100, 50, 255][i % 4]),
    texte: HTMLCanvasElement.prototype.toDataURL.toString(), nom: HTMLCanvasElement.prototype.toDataURL.name, soi: Function.prototype.toString.toString() };
})()`;
const empreinte = {
  async "désactivée d'origine : rien n'est modifié"() {
    await taper(`${site}/a`);
    await quand("/a", (e) => e.actif === "Page /a" && e.site);
    vraie = await js(await vue("/a"), RELEVE);
    assert.equal(vraie.image, vraie.encore);
  },
  async "activée : stable sur un site, différente ailleurs, et le reste reste exact"() {
    const lire = async (hote, page) => {
      await taper(`http://${hote}:${port}${page}`);
      await quand(page, (e) => e.actif === `Page ${page}` && e.site && !e.charge);
      return js(await attendre("la page", async () => (await pages()).find((p) => p.url === `http://${hote}:${port}${page}`)), RELEVE);
    };
    await regler("empreinte", "true");
    await attendre("gardé", () => JSON.parse(fs.readFileSync(path.join(donnees, "reglages.json"), "utf8")).empreinte);
    const ici = await lire("127.0.0.1", "/b"), encore = await lire("127.0.0.1", "/n"), ailleurs = await lire("localhost", "/b");
    for (const quoi of ["image", "url", "son"]) {
      assert.notEqual(ici[quoi], vraie[quoi], `${quoi} : pas la vraie`);
      assert.equal(ici[quoi], encore[quoi], `${quoi} : stable sur le site`);
      assert.notEqual(ici[quoi], ailleurs[quoi], `${quoi} : autre ailleurs`);
    }
    for (const r of [ici, ailleurs]) {
      assert.deepEqual([r.image, r.url], [r.encore, r.encoreUrl], "deux lectures identiques");
      assert.ok(r.coeurs <= vraie.coeurs && r.vide === r.coeurs, "un cadre vide ne trahit rien");
      assert.deepEqual([r.pipette, r.uni, r.texte, r.nom, r.soi], [vraie.pipette, true, vraie.texte, vraie.nom, vraie.soi]);
      if (vraie.carte) assert.equal(r.carte, "ANGLE (Direct3D11)");
    }
    await clic("menu");
    await clic("m-reglages");
    await attendre("le volet", () => js(ui, `document.getElementById("volet-titre").textContent === T.reglagesCourt`));
    await js(ui, `document.querySelector('[data-categorie="viePrivee"]').open = true; document.querySelector('[data-regle="empreinte"]').scrollIntoView({ block: "center" })`);
    await pause(400);
    await capture("empreinte");
    await clic("volet-fermer");
    // Le bouclier la coupe sur ce site, et sur lui seul.
    await js(ui, `envoyer("basculerBlocage")`);
    await attendre("la vraie empreinte", async () => (await js((await pages()).find((p) => p.url === `http://localhost:${port}/b`), RELEVE)).image === vraie.image);
    assert.equal((await lire("127.0.0.1", "/a")).image, ici.image);
  },
  async "désactivée de nouveau : tout redevient vrai"() {
    await regler("empreinte", "false");
    await pause(300);
    await taper(`${site}/b`);
    await quand("/b", (e) => e.actif === "Page /b" && e.site && !e.charge);
    assert.deepEqual(await js(await vue("/b"), RELEVE), vraie);
  },
};
let vraie;
const repos = {
  async "un onglet oublié descend quand on change d'onglet, et la page garde sa place"() {
    for (const [i, p] of ["/a", "/b", "/n"].entries()) {
      if (i) { await clic("nouveau"); await quand("l'accueil", (e) => e.accueil); }
      await taper(site + p);
      await quand(p, (e) => e.actif === `Page ${p}` && !e.charge);
    }
    await pause(4200);
    assert.equal(await enBas(), "", "rien ne bouge pendant qu'on lit");
    await rangeeClic("/b");
    await attendre("/a en bas", async () => (await enBas()) === "Page /a");
    assert.equal(await rangee(), "Page /b,Page /n", "celui qu'on vient de quitter reste");
    await place(await vue("/b"), RAIL, HAUT + 33);
    assert.equal(await js(ui, `document.getElementById("repos").getBoundingClientRect().height`), 33);
    await capture("repos");
    await clic("menu");
    await attendre("le volet sous la barre", () => js(ui, `document.getElementById("volet").getBoundingClientRect().top === ${HAUT + 33}`));
    await clic("menu");
  },
  async "un clic le remonte à sa place, et la ligne disparaît"() {
    await js(ui, `document.querySelector("#au-repos button").click()`);
    await quand("/a", (e) => e.actif === "Page /a" && e.site);
    assert.equal(await rangee(), "Page /a,Page /b,Page /n");
    assert.equal(await js(ui, "repos.hidden"), true);
    await place(await vue("/a"), RAIL, HAUT);
  },
  async "à la souris et au clic droit, dans les deux sens, en haut et dans la colonne"() {
    const li = (p) => `[...document.querySelectorAll("#onglets li[data-id]")].find((l) => l.innerText.includes("Page ${p}"))`;
    for (const cote of [false, true]) {
      if (cote) { await disposer(); await pause(400); }
      await js(ui, `envoyer("reposer", { ids: dernier.onglets.map((o) => o.id), repos: false })`); // le temps repart
      const cible = cote ? "document.querySelector('.z-outils')" : "document.querySelector('.z-adresse')";
      await glisserDans(ui, li("/n"), cible, async () => {
        assert.equal(await js(ui, `getComputedStyle(repos).display + repos.classList.contains("visee")`), "flextrue");
        await capture(cote ? "vers-repos-colonne" : "vers-repos");
      });
      await attendre("/n au repos", async () => (await enBas()) === "Page /n");
      assert.equal(await js(ui, "dernier.onglets.map((o) => o.titre).join()"), "Page /a,Page /b,Page /n", "l'ordre ne change pas");
      if (cote) { await place(await vue("/a"), COLONNE, BANDE); await capture("repos-colonne"); }
      await glisserDans(ui, `document.querySelector("#au-repos li")`, li("/b"));
      await attendre("/n remonté", async () => (await enBas()) === "" && (await rangee()) === "Page /a,Page /b,Page /n");
      assert.equal((await etat()).actif, "Page /a", "sans s'ouvrir");
    }
    await disposer();
    // L'actif aussi : son voisin prend la main.
    const menu = await js(ui, "choixOnglets([dernier.actif])");
    await choisir(menu, menu.findIndex((c) => c.commande?.action === "reposer"));
    await quand("/b", (e) => e.actif === "Page /b");
    assert.equal(await enBas(), "Page /a");
  },
  async "la ligne revient au démarrage"() {
    await js(ui, `setTimeout(() => document.getElementById("quitter").click())`);
    await attendre("la sortie", () => sortie !== undefined);
    await attendre("le moteur arrêté", () => pages().then(() => false, () => true));
    lancer();
    await demarrer();
    await quand("/b", (e) => e.actif === "Page /b" && e.site);
    assert.equal(await enBas(), "Page /a");
    await place(await vue("/b"), RAIL, HAUT + 33);
  },
};
const enBas = () => js(ui, `[...document.querySelectorAll("#au-repos b")].map((b) => b.textContent).join()`);
const rangee = () => js(ui, `[...document.querySelectorAll("#onglets li[data-id] .titre b")].map((b) => b.textContent).join()`);
const rangeeClic = (p) => js(ui, `[...document.querySelectorAll("#onglets .titre")].find((t) => t.innerText.includes("Page ${p}")).click()`);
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
    assert.deepEqual(sortir.map((c) => c.commande.action), ["grouper", "accoler", "figer", "figer", "reposer", "degrouper", "fermerOnglets", "fermerOnglets"]);
    await choisir(sortir, sortir.findIndex((c) => c.commande.action === "degrouper"));
    await attendre("sorti, derrière", async () => String(await rangs()) === "0,1,1,1,0,0");
    const menu = await js(ui, `choixGroupe(dernier.groupes[0])`);
    await choisir(menu, menu.findIndex((c) => c.commande?.couleur === "rouge"));
    await attendre("rouge", () => js(ui, `document.querySelector(".tete-groupe").dataset.c === "rouge"`));
    await choisir(menu, menu.length - 1);
    await quand("trois onglets", (e) => e.onglets.length === 3);
    assert.equal(await js(ui, `document.querySelectorAll(".tete-groupe").length`), 0);
    await attendre("leurs vues fermées", async () => !(await pages()).some((p) => /\/[bcd]$/.test(p.url)));
  },
  async "un nouvel onglet ne fait pas sauter les autres"() {
    const ouvrir = () => js(ui, `new Promise((fin) => {
      const liste = document.getElementById("onglets"), avant = [...liste.children], vus = [], t0 = performance.now();
      const lire = () => {
        vus.push(avant.map((l) => { const r = l.getBoundingClientRect(); return [r.top, r.left, r.width]; }));
        if (performance.now() - t0 < 500) return requestAnimationFrame(lire);
        const r = liste.lastElementChild.getBoundingClientRect(), z = liste.getBoundingClientRect();
        fin({ vus, entier: r.right <= z.right + 1 && r.left >= z.left - 1 && r.width >= 88 });
      };
      document.getElementById("nouveau").click();
      lire();
    })`);
    const n = await js(ui, "dernier.onglets.length");
    for (let i = 0; i < 9; i++) {
      const { vus, entier } = await ouvrir();
      assert.ok(entier, "le nouveau se voit en entier");
      assert.equal(new Set(vus.flat().map(([haut]) => haut)).size, 1, "aucun ne bouge de haut en bas");
      const larges = vus.map((v) => v.at(-1)[2]);
      if (larges[0] - larges.at(-1) > 12) assert.ok(new Set(larges.map(Math.round)).size > 3, `resserrés peu à peu : ${larges.map(Math.round)}`);
    }
    await js(ui, `dernier.onglets.slice(${n}).forEach((o) => envoyer("fermer", { id: o.id }))`);
    await attendre("refermés", () => js(ui, `dernier.onglets.length === ${n}`));
  },
  async "le clic droit ferme les onglets choisis, ou tous les autres, sans charger les voisins"() {
    await js(ui, `envoyer("fermerOnglets", { ids: dernier.onglets.filter((o) => o.id !== dernier.actif).map((o) => o.id) })`);
    await attendre("un seul", () => js(ui, `dernier.onglets.length === 1`));
    for (const p of ["/a", "/b", "/veille/ferme", "/n", "/icone"]) {
      if (p !== "/a") { await clic("nouveau"); await quand("l'accueil", (e) => e.accueil); }
      await taper(site + p);
      await quand(p, (e) => e.adresse === site + p && !e.charge && e.site);
    }
    // Maj+clic du 2e au 3e : ces deux-là, ou les trois autres.
    const lignes = async () => (await menuOnglets()).filter((c) => c.commande?.action === "fermerOnglets");
    await cliquer(1);
    await quand("/b", (e) => e.actif === "Page /b");
    await cliquer(2, { shiftKey: true });
    let menu = await lignes();
    assert.deepEqual(menu.map((c) => c.texte), ["Fermer ces 2 onglets", "Fermer les 3 autres onglets"]);
    await choisir(menu, 0);
    await quand("les deux fermés", (e) => e.onglets.join() === "Page /a,Page /n,Page /icone" && e.actif === "Page /n");
    // Un simple clic droit, sur un onglet qui n'est pas affiché ; un autre est au repos.
    await js(ui, `envoyer("reposer", { ids: [dernier.onglets[2].id], repos: true })`);
    await attendre("au repos", () => js(ui, "!repos.hidden"));
    menu = (await js(ui, `choixOnglets([dernier.onglets[0].id])`)).filter((c) => c.commande?.action === "fermerOnglets");
    assert.deepEqual(menu.map((c) => c.texte), ["Fermer l'onglet", "Fermer les 2 autres onglets"]);
    await choisir(menu, 1);
    await quand("il ne reste que lui", (e) => e.onglets.join() === "Page /a" && e.actif === "Page /a" && e.site);
    assert.equal((await js(ui, `choixOnglets([dernier.actif])`)).filter((c) => c.commande?.action === "fermerOnglets").length, 1, "plus d'autres à fermer");
    assert.equal(chargements.ferme, 1, "jamais rechargé");
    // Tout revient d'un coup, à sa place, sans se charger ni quitter la page ; puis les deux d'avant.
    const rouvrir = async (texte) => { const m = await js(ui, `choixOnglets([dernier.actif])`), n = m.findIndex((c) => c.commande?.action === "rouvrir"); assert.equal(m[n]?.texte, texte); await choisir(m, n); };
    await rouvrir("Rouvrir les 2 onglets fermés");
    await quand("les autres", (e) => e.onglets.join() === "Page /a,Page /n,Page /icone" && e.actif === "Page /a");
    await attendre("leurs icônes", () => js(ui, `!!document.querySelectorAll("#onglets .fav")[2].querySelector("img")`));
    await rouvrir("Rouvrir les 2 onglets fermés");
    await quand("les cinq", (e) => e.onglets.length === 5 && e.actif === "Page /a" && e.onglets[1] === "Page /b");
    assert.equal(chargements.ferme, 1, "pas chargé tant qu'on n'y va pas");
    await cliquer(1);
    await quand("/b", (e) => e.actif === "Page /b" && e.site && !e.charge);
    await js(ui, `document.querySelector("#onglets [aria-current] ~ .fermer").click()`);
    await quand("fermé", (e) => e.onglets.length === 4);
    await rouvrir("Rouvrir l'onglet fermé");
    await quand("un seul s'affiche", (e) => e.onglets.length === 5 && e.actif === "Page /b" && e.site);
    // Effacer l'historique les oublie aussi.
    await js(ui, `document.querySelector("#onglets [aria-current] ~ .fermer").click()`);
    await attendre("à rouvrir", () => js(ui, "dernier.aRouvrir === 1"));
    await js(ui, `envoyer("effacerHistorique", { de: 0, a: null })`);
    await attendre("oublié", () => js(ui, "dernier.aRouvrir === 0"));
    await js(ui, `envoyer("fermerOnglets", { ids: dernier.onglets.slice(1).map((o) => o.id) })`);
    await quand("il ne reste que /a", (e) => e.onglets.join() === "Page /a" && e.site);
    for (const p of ["/b", "/n"]) { await clic("nouveau"); await quand("l'accueil", (e) => e.accueil); await taper(site + p); await quand(p, (e) => e.actif === `Page ${p}` && !e.charge); }
  },
  async "à la souris, pas de contour dans l'onglet ; au clavier, il revient"() {
    const contour = () => js(ui, `[...document.querySelectorAll("#onglets button")].filter((b) => getComputedStyle(b).outlineStyle !== "none").map((b) => b.innerText).join()`);
    const touche = async (key, code, n, modifiers = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await cdp(ui, "Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: n, modifiers: type === "keyUp" ? 0 : modifiers }); };
    const cliquerVrai = async (n, modifiers) => {
      const [x, y] = await js(ui, `(() => { const r = document.querySelectorAll("#onglets .titre")[${n}].getBoundingClientRect(); return [r.left + 60, r.top + 15]; })()`);
      if (modifiers) await cdp(ui, "Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16, modifiers });
      for (const type of ["mousePressed", "mouseReleased"]) await cdp(ui, "Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1, modifiers });
      if (modifiers) await cdp(ui, "Input.dispatchKeyEvent", { type: "keyUp", key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16 });
      await pause(200);
    };
    await cliquerVrai(0, 0);
    assert.equal(await contour(), "", "clic simple");
    await cliquerVrai(1, 8);
    assert.deepEqual(await choisis(), [0, 1]);
    assert.equal(await contour(), "", "Maj+clic");
    const vus = {};
    const maj = async (type, repete) => cdp(ui, "Input.dispatchKeyEvent", { type, key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16, modifiers: type === "keyUp" ? 0 : 8, autoRepeat: !!repete });
    await maj("rawKeyDown"); await maj("rawKeyDown", true); await pause(100);
    vus["Maj enfoncée après le clic"] = await contour();
    await maj("keyUp");
    await cliquerVrai(0, 0);
    vus["puis un clic simple"] = await contour();
    await maj("rawKeyDown"); await pause(100);
    vus["clic simple puis Maj"] = await contour();
    await cliquerVrai(1, 8);
    vus["et Maj+clic"] = await contour();
    await js(ui, `document.querySelectorAll("#onglets li[data-id]")[1].dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 100, clientY: 30 }))`);
    await pause(500);
    vus["menu ouvert"] = await contour();
    await js(ui, "fermerPanneau()"); await pause(400);
    vus["menu refermé"] = await contour();
    assert.deepEqual(Object.entries(vus).filter(([, v]) => v), [], "jamais à la souris");
    await touche("Tab", "Tab", 9);
    assert.notEqual(await contour(), "", "au clavier, on voit où on est");
    await cliquerVrai(0, 0);
  },
  async "la fenêtre se prend par tout le vide du haut, même avec beaucoup d'onglets"() {
    const n = await js(ui, "dernier.onglets.length");
    // Chaque point des barres : soit quelque chose à cliquer, soit de quoi prendre la fenêtre.
    const points = () => js(ui, `(() => {
      const morts = new Set(), pris = new Set(), utiles = "button, input, form, li, #reglette, #bord";
      let vides = 0, rangeeVide = 0;
      const bas = cote ? innerHeight : document.querySelector(".z-adresse").getBoundingClientRect().bottom, droite = cote ? 232 : innerWidth;
      for (let y = 5; y < bas - 1; y += 4) for (let x = 2; x < innerWidth - 1; x += 4) {
        if (x >= droite && y >= 40) continue;
        const e = document.elementFromPoint(x, y);
        if (e.closest(utiles)) { if (prendLaFenetre(e)) pris.add(e.outerHTML.slice(0, 60)); continue; }
        vides++;
        if (y === 25) rangeeVide += 4;
        if (!prendLaFenetre(e)) morts.add(e.id || e.className || e.tagName);
      }
      return { morts: [...morts], pris: [...pris], vides, rangeeVide };
    })()`);
    const verifier = async (quand) => {
      const { morts, pris, vides, rangeeVide } = await points();
      assert.deepEqual([morts, pris], [[], []], quand);
      assert.ok(vides > 200 && rangeeVide >= 40, `${quand} : ${vides} points vides, ${rangeeVide} px à côté des onglets`);
    };
    await verifier("peu d'onglets");
    await js(ui, `envoyer("reposer", { ids: [dernier.onglets.find((o) => o.id !== dernier.actif).id], repos: true })`);
    await attendre("la ligne de repos", () => js(ui, "!repos.hidden"));
    await verifier("avec la ligne de repos");
    await disposer();
    await pause(300);
    await verifier("dans la colonne");
    await disposer();
    await js(ui, `envoyer("reposer", { ids: dernier.onglets.map((o) => o.id), repos: false })`);
    for (let i = n; i < 20; i++) { await clic("nouveau"); await attendre("un de plus", () => js(ui, `dernier.onglets.length === ${i + 1}`)); }
    await pause(400);
    await verifier("vingt onglets");
    await js(ui, `dernier.onglets.slice(${n}).forEach((o) => envoyer("fermer", { id: o.id }))`);
    await attendre("refermés", () => js(ui, `dernier.onglets.length === ${n}`));
    await pause(300);
  },
  async "trop d'onglets : les flèches, la réglette et la molette font défiler la rangée"() {
    const n = await js(ui, "dernier.onglets.length");
    const mesure = () => js(ui, `({ deborde: zoneOnglets.classList.contains("deborde"), x: rangee.scrollLeft, fin: rangee.scrollWidth - rangee.clientWidth, g: $("vers-gauche").disabled, d: $("vers-droite").disabled, plus: $("nouveau").getBoundingClientRect().right <= document.querySelector(".ctl").getBoundingClientRect().left })`);
    assert.equal((await mesure()).deborde, false);
    // Un onglet qui glisse vers sa place dépasse un instant : ce n'est pas un débordement.
    assert.equal(await js(ui, `(() => { const s = rangee.lastElementChild.style; s.transform = "translateX(20px)"; mesurerRangee(); s.transform = ""; return zoneOnglets.classList.contains("deborde"); })()`), false);
    for (let i = n; i < 20; i++) { await clic("nouveau"); await attendre("un de plus", () => js(ui, `dernier.onglets.length === ${i + 1}`)); }
    await attendre("au bout", async () => { const m = await mesure(); return m.deborde && m.fin > 300 && m.x >= m.fin - 1 && m.d && !m.g && m.plus; });
    await capture("deborde");
    await clic("vers-gauche");
    await clic("vers-gauche");
    await attendre("au début", async () => { const m = await mesure(); return m.x < 1 && m.g && !m.d; });
    // La réglette, à la vraie souris : jusqu'au bout, puis la molette revient un peu.
    await glisserDans(ui, `reglette.firstChild`, `$("nouveau")`);
    await attendre("glissé au bout", async () => { const m = await mesure(); return m.x >= m.fin - 1; });
    const [x, y] = await js(ui, `(() => { const r = rangee.getBoundingClientRect(); return [r.left + 200, r.top + 15]; })()`);
    await cdp(ui, "Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: -120 });
    await attendre("la molette", async () => { const m = await mesure(); return m.x < m.fin - 60; });
    await js(ui, `dernier.onglets.slice(${n}).forEach((o) => envoyer("fermer", { id: o.id }))`);
    await attendre("tout tient", async () => (await js(ui, `dernier.onglets.length === ${n}`)) && !(await mesure()).deborde);
    await pause(300);
  },
  async "les onglets se déplacent à la souris, dans un groupe et dehors, en haut et dans la colonne"() {
    const ordre = () => js(ui, `dernier.onglets.map((o) => o.titre.slice(-2) + (o.groupe ? "*" : "")).join(" ")`);
    const li = (p) => `[...document.querySelectorAll("#onglets li[data-id]")].find((l) => l.innerText.includes("Page ${p}"))`;
    await js(ui, `envoyer("degrouper", { ids: dernier.onglets.map((o) => o.id) })`);
    await attendre("sans groupe", () => js(ui, `!dernier.groupes.length`));
    for (const p of ["/x", "/y"]) { await clic("nouveau"); await quand("l'accueil", (e) => e.accueil); await taper(site + p); await quand(p, (e) => e.actif === `Page ${p}` && !e.charge); }
    await pause(400);
    const debut = (await ordre()).split(" "), [a, b, c] = debut;
    assert.ok(debut.length >= 4, debut.join());
    const actif = await js(ui, "dernier.actif");
    // Le dernier devant le premier : un peu à gauche de lui, pour ne pas dépendre de sa largeur.
    await glisserDans(ui, li(debut.at(-1)), li(a), () => capture("deplacer"));
    await attendre("le dernier en premier", async () => (await ordre()) === [debut.at(-1), ...debut.slice(0, -1)].join(" "));
    assert.equal(await js(ui, "dernier.actif"), actif, "déplacer n'active pas");
    assert.equal(await js(ui, `document.querySelectorAll("#onglets .pris, #onglets.range, #onglets li[style*=translate]").length`), 0);
    await glisserDans(ui, li(debut.at(-1)), li(debut.at(-2)));
    await attendre("revenu au bout", async () => (await ordre()) === debut.join(" "));
    // Un groupe de deux : y entrer, en sortir, puis le déplacer entier par son étiquette.
    await js(ui, `envoyer("grouper", { ids: dernier.onglets.slice(0, 2).map((o) => o.id), groupe: null })`);
    await attendre("un groupe", () => js(ui, `dernier.groupes.length === 1`));
    await js(ui, `document.activeElement.blur()`);
    await pause(350);
    await glisserDans(ui, li(c), li(b));
    await attendre("entré dans le groupe", async () => (await ordre()).startsWith(`${a}* ${c}* ${b}*`));
    await pause(300);
    await glisserDans(ui, li(c), li(debut.at(-1)));
    await attendre("sorti du groupe", async () => (await ordre()).endsWith(` ${c}`) && (await ordre()).startsWith(`${a}* ${b}* `));
    await pause(300);
    await glisserDans(ui, `document.querySelector(".etiquette")`, li(c));
    await attendre("le groupe déplacé", async () => (await ordre()).includes(`${a}* ${b}*`) && !(await ordre()).startsWith(a));
    // Échap remet tout en place.
    const avant = await ordre();
    await pause(300);
    await glisserDans(ui, li(a), li(c), () => js(ui, `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`));
    await pause(300);
    assert.equal(await ordre(), avant);
    // La même chose dans la colonne.
    await disposer();
    await pause(400);
    const [x, y] = [avant.split(" ")[0], avant.split(" ").at(-1).replace("*", "")];
    await glisserDans(ui, li(y), li(x), () => capture("deplacer-colonne"));
    await attendre("en tête de la colonne", async () => (await ordre()).startsWith(y));
    await disposer();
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
    const visites = () => fs.readFileSync(path.join(perso, "historique.jsonl"), "utf8").trim().split("\n").length;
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
    // Rangés par catégorie, une seule ouverte à la fois.
    const ouvertes = () => js(ui, `[...document.querySelectorAll('[data-nom="reglages"] details[open]')].map((d) => d.dataset.categorie).join()`);
    assert.equal(await ouvertes(), "");
    assert.ok(await js(ui, `[...document.querySelectorAll('[data-nom="reglages"] details')].every((d) => d.querySelector("summary").innerText.trim().includes("\\n"))`), "un nom et ce qu'elle contient");
    await capture("reglages-categories");
    for (const c of ["apparence", "demarrageRecherche"]) {
      await js(ui, `document.querySelector('[data-categorie="${c}"] summary').click()`);
      await attendre(c, async () => (await ouvertes()) === c);
      await capture(`reglages-${c}`);
    }
    // Les mises à jour : GitHub muet, puis une nouvelle version, puis pas de deuxième demande dans la minute.
    const github = path.join(donnees, "maj-github.json"), etatMaj = () => js(ui, `document.getElementById("maj-etat").textContent`);
    const majVue = () => js(ui, `[menu, document.getElementById("m-reglages"), document.getElementById("maj-resume")].every((e) => e.classList.contains("neuf")) && !document.getElementById("maj-voir").hidden`);
    await js(ui, `document.querySelector('[data-categorie="misesAJour"] summary').click()`);
    await clic("maj-chercher");
    await attendre("l'échec dit", async () => /répondu|answer/.test(await etatMaj()));
    assert.equal(await majVue(), false);
    fs.writeFileSync(github, JSON.stringify({ tag_name: "v99.1.0" }));
    await clic("maj-chercher");
    await attendre("la version", async () => /99\.1\.0/.test(await etatMaj()));
    assert.equal(await majVue(), true);
    await capture("reglages-misesAJour");
    fs.writeFileSync(github, JSON.stringify({ tag_name: "v99.2.0" }));
    await clic("maj-chercher");
    await new Promise((r) => setTimeout(r, 500));
    assert.match(await etatMaj(), /99\.1\.0/, "une demande par minute au plus");
    await regler("manuel", "true");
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
    // Agrandie, rien ne manque ; ni son bouton, qui change d'icône.
    const vus = () => js(ui, `[...document.querySelectorAll("#b-forme > *, #agrandir svg, #agrandir svg *")].filter((e) => e.checkVisibility()).length`);
    const avant = await js(ui, `[...document.querySelectorAll("#b-forme > *")].filter((e) => e.checkVisibility()).length`), boutons = await vus();
    await clic("agrandir");
    await attendre("agrandie", () => js(ui, `document.body.classList.contains("agrandie")`));
    assert.equal(await js(ui, `[...document.querySelectorAll("#b-forme > *")].filter((e) => e.checkVisibility()).length`), avant, "le champ du prénom reste");
    await capture("bienvenue-agrandie");
    await clic("agrandir");
    await attendre("revenue", () => js(ui, `!document.body.classList.contains("agrandie")`));
    assert.equal(await vus(), boutons);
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
// Par le clic droit sur l'onglet affiché : sa deuxième ligne, puis « séparer » dans une paire.
const scinder = async () => {
  const m = await js(ui, "choixOnglets([dernier.actif])");
  await choisir(m, m.findIndex((c) => ["accoler", "separer"].includes(c.commande?.action)));
};
const scindee = {
  async "un onglet figé garde son côté, on circule de l'autre"() {
    for (const p of ["/a", "/b", "/n"]) {
      if (p !== "/a") { await clic("nouveau"); await quand("l'accueil", (e) => e.accueil); }
      await taper(site + p);
      await quand(p, (e) => e.actif === `Page ${p}` && e.site);
    }
    const [a, b, n] = await js(ui, "dernier.onglets.map((o) => o.id)");
    const menu = async (id, texte) => { const m = await js(ui, `choixOnglets([${id}])`), t = await js(ui, `T.${texte}`); await choisir(m, m.findIndex((c) => c.texte === t)); };
    await menu(a, "figerGauche");
    await moities("/a", "/n");
    await capture("fige");
    await cliquer(1);
    await moities("/a", "/b");
    await cliquer(0);
    await quand("le figé a la main", (e) => e.actif === "Page /a");
    await moities("/a", "/b");
    await cliquer(2);
    await moities("/a", "/n");
    await clic("nouveau");
    await attendre("que mettre en face", () => js(ui, `document.activeElement.matches(".pane.ici .choix input")`));
    await js(ui, `document.querySelector(".choix li button").click()`);
    await moities("/a", "/b");
    await quand("le vide est parti", (e) => e.onglets.length === 3);
    await menu(a, "echanger");
    await moities("/b", "/a");
    await js(ui, `document.querySelector("#onglets .cote-fixe:not([hidden])").click()`);
    await attendre("plus figé", () => js(ui, "!dernier.duo && !dernier.fixe"));
    assert.equal((await etat()).actif, "Page /b");
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    await js(ui, `${JSON.stringify([a, b, n])}.forEach((id) => envoyer("fermer", { id }))`);
    await quand("un onglet", (e) => e.onglets.length === 1 && e.accueil);
  },
  async "le clic droit coupe la page en deux et demande quoi mettre à côté"() {
    // Depuis l'accueil : deux côtés à choisir, celui de gauche d'abord.
    await scinder();
    await attendre("deux choix", () => js(ui, `document.querySelectorAll(".choix").length === 2 && document.activeElement === document.querySelector(".pane .choix input") && document.activeElement.closest(".ici") !== null`));
    await capture("deux-choix");
    for (const [n, p] of ["/a", "/b"].entries()) {
      await js(ui, `(() => { const p = document.querySelectorAll(".pane")[${n}]; p.querySelector("input").value = "${site}${p}"; p.querySelector("form").requestSubmit(); })()`);
      await quand(p, (e) => e.actif === `Page ${p}`);
    }
    await moities("/a", "/b");
    await js(ui, `document.querySelector("#onglets [aria-current] ~ .fermer").click()`);
    await quand("/a seule", (e) => e.onglets.length === 1 && e.site);
    await clic("nouveau");
    await quand("l'accueil", (e) => e.accueil);
    await scinder();
    await attendre("deux choix", () => js(ui, `document.querySelectorAll(".choix").length === 2`));
    await scinder();
    await quand("renoncer rend l'accueil", (e) => e.accueil && e.onglets.length === 2);
    await js(ui, `document.querySelector("#onglets [aria-current] ~ .fermer").click()`);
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
    await scinder();
    await attendre("le choix", () => js(ui, `document.activeElement.matches(".pane.ici .choix input")`));
    assert.deepEqual(await js(ui, `[...document.querySelectorAll(".choix li button > span:last-child")].map((e) => e.textContent)`), ["Page /b", "Page /n"]);
    await moities("/a");
    await capture("choix");
    // Renoncer ne laisse pas d'onglet vide.
    await scinder();
    await quand("comme avant", (e) => e.onglets.length === 3 && e.actif === "Page /a");
    await place(await vue("/a"), RAIL, HAUT);
    await scinder();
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
    await js(ui, `document.querySelector("#onglets [aria-current] ~ .fermer").click()`);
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
  async "un onglet de dehors prend la place d'un des deux"() {
    const texte = (a, b) => js(ui, `T.permuter("Page ${a}", "Page ${b}")`);
    // Maj+clic depuis la page de gauche jusqu'à celui de dehors : l'autre de la paire est entre les deux.
    await cliquer(0);
    await quand("/n", (e) => e.actif === "Page /n");
    await cliquer(2, { shiftKey: true });
    // Choisis, les trois se voient pareil, dans la paire comme dehors.
    await pause(250);
    const fonds = () => js(ui, `[...document.querySelectorAll("#onglets li[data-id]")].map((l) => { const s = getComputedStyle(l); return s.backgroundColor + s.boxShadow; })`);
    const surlignes = await fonds();
    assert.equal(new Set(surlignes).size, 1, surlignes.join(" / "));
    await capture("paire-choisie");
    const menu = await menuOnglets(), n = menu.findIndex((c) => c.commande?.action === "permuter");
    assert.equal(menu[n]?.texte, await texte("/n", "/b"));
    await choisir(menu, n);
    await quand("/b à gauche", (e) => e.onglets.join() === "Page /b,Page /icone,Page /n" && e.actif === "Page /b");
    await moities("/b", "/icone");
    // Et retour, avec Ctrl.
    await cliquer(2, { ctrlKey: true });
    const retour = await menuOnglets(), m = retour.findIndex((c) => c.commande?.action === "permuter");
    await choisir(retour, m);
    await quand("comme avant", (e) => e.onglets.join() === "Page /n,Page /icone,Page /b" && e.actif === "Page /n");
    await moities("/n", "/icone");
    await cliquer(1);
    await quand("/icone", (e) => e.actif === "Page /icone");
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
    await attendre("le plein écran accordé", () => js(page, "document.documentElement.requestFullscreen().then(() => true)")); // refusé si une autre fenêtre vient de passer devant
    await attendre("tout l'écran", () => js(page, "innerHeight >= screen.height - 1 && innerWidth >= screen.width - 1"));
    await js(page, "document.exitFullscreen()");
    await moities("/n", "/icone");
    await js(ui, `document.querySelector("#onglets [aria-current] ~ .fermer").click()`);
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
    assert.equal(await js(ui, `$("meteo").offsetHeight`), 0, "rien sur l'accueil");
    await capture("vide");
    await js(ui, `document.querySelector("#coin .avatar").click()`);
    await attendre("le volet du profil", () => js(ui, `volet === "profil" && $("ville").offsetHeight > 0`));
    for (let n = 1; n <= 6; n++) {
      repondre(n);
      await js(ui, `(() => { const c = $("ville"); c.value = "ville"; c.oninput(); })()`);
      await attendre("les villes qui restent", async () => (await js(ui, `document.querySelectorAll("#villes-trouvees li").length`)) === 7 - n);
      if (n === 2) await capture("ajout");
      await js(ui, `$("ville").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
      await attendre("la carte", () => js(ui, `document.querySelectorAll(".ville:not(.muette)").length === ${n}`), 4000);
      if (n === 3) await capture("trois");
      // Une réponse fraîche n'est pas redemandée : la suivante doit l'être pour la ville neuve.
    }
    assert.deepEqual(await js(ui, `[...document.querySelectorAll(".ville strong")].map((e) => e.textContent)`), CIELS.map((c) => `${c[2]}°`));
    assert.equal(await js(ui, `document.querySelector(".ville:nth-child(2) > b").textContent`), "<b>Nice", "un nom reste du texte");
    assert.equal(await js(ui, `$("ajout-ville").hidden`), true, "six au plus");
    await clic("volet-fermer");
    await attendre("le volet rangé", () => js(ui, `$("volet").hidden`));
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
      await js(ui, `document.querySelectorAll("#villes button")[2].click()`);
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
    fs.rmSync(path.join(donnees, "villes.json"));
    await js(ui, `(() => { const c = $("ville"); c.value = "ville"; c.oninput(); })()`);
    await attendre("le service muet", () => js(ui, `$("avis-ville").textContent === T.meteoMuette`));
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
// De vrais mouvements de souris, d'un élément à l'autre.
async function glisserDans(page, de, vers, pendant) {
  const milieu = (e) => js(page, `(() => { const r = (${e}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  const [[x, y], [a, b]] = [await milieu(de), await milieu(vers)];
  const souris = (type, x, y) => cdp(page, "Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  await souris("mousePressed", x, y);
  for (const k of [0.1, 0.5, 1]) await souris("mouseMoved", x + (a - x) * k, y + (b - y) * k);
  await pendant?.();
  await souris("mouseReleased", a, b);
}
// Un panneau est dessiné par l'interface dans sa propre fenêtre.
const ouvrirPanneau = async (id) => { await pause(300); await clic(id); await attendre("le panneau", () => js(ui, `!!ouvert && flottante.document.visibilityState === "visible"`)); };
const dansPanneau = (code) => js(ui, `((p) => ${code})(ouvert?.e)`);
const appuyer = (texte) => dansPanneau(`[...p.querySelectorAll("button")].find((b) => b.innerText.trim() === ${JSON.stringify(texte)}).click()`);
const lignesPanneau = () => dansPanneau(`[...p.querySelectorAll(".rang")].map((b) => (b.getAttribute("aria-current") ? "*" : "") + b.innerText.trim())`);
const panneauFerme = () => attendre("le panneau fermé", async () => (await js(ui, "!ouvert")) && (await js((await pages()).find((p) => p.url.endsWith("/panneau")), "document.visibilityState")) === "hidden");
const choisir = (menu, n) => js(ui, `window.ipc.postMessage(${JSON.stringify(JSON.stringify(menu[n].commande))})`);
const alignes = async () => {
  // Une étiquette qui arrive glisse encore : attendre qu'elle soit posée.
  await js(ui, `Promise.all([...document.querySelectorAll("#onglets li")].flatMap((l) => l.getAnimations()).map((a) => a.finished)).then(() => true)`);
  const milieux = await js(ui, `[...document.querySelectorAll(".etiquette, #onglets li[data-id] .fav")].filter((e) => e.offsetWidth).map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; })`);
  assert.ok(Math.max(...milieux) - Math.min(...milieux) <= 0.6, `milieux : ${milieux}`);
  return milieux[0] && js(ui, `document.querySelector(".etiquette").getBoundingClientRect().top`);
};

const editeur = (nom) => attendre(`l'éditeur sur ${nom}`, async () => {
  const p = (await pages()).find((p) => p.url.startsWith("http://hivora-pdf.localhost/") && decodeURIComponent(decodeURIComponent(p.url)).endsWith(nom));
  return p && (await js(p, `!!globalThis.PDFViewerApplication?.pdfDocument && !!document.querySelector(".textLayer span")`)) && p;
}, 15000);
const photo = async (page, nom) => captures && (fs.mkdirSync(captures, { recursive: true }), fs.writeFileSync(path.join(captures, `${nom}.png`), Buffer.from((await cdp(page, "Page.captureScreenshot")).data, "base64")));
const presser = async (page, x, y) => { for (const type of ["mousePressed", "mouseReleased"]) await cdp(page, "Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
// À la souris : un clic par script laisse le clavier dans la zone de texte, et PDF.js y revient.
const cliquerSur = async (page, id) => presser(page, ...(await js(page, `(() => { const r = document.getElementById("${id}").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`)));
const pdfSuite = {
  async "un PDF d'un site s'ouvre dans l'éditeur, avec la connexion du site"() {
    await taper(`${site}/connecter/moi`);
    await quand("connecté", (e) => e.actif === "connecté" && e.site);
    await taper(`${site}/prive.pdf`);
    const p = await editeur("prive.pdf");
    assert.equal(await js(p, `document.querySelector(".textLayer").textContent`), "Bail de location");
    assert.equal((await etat()).adresse, `${site}/prive.pdf`, "la barre garde l'adresse du PDF");
    await photo(p, "pdf");
    await clic("precedent");
    await quand("la page d'avant", (e) => e.actif === "connecté");
    await clic("suivant");
    await editeur("prive.pdf");
  },
  async "écrire et signer ; la signature reste, chiffrée"() {
    const p = await editeur("prive.pdf");
    await attendre("les outils", () => js(p, `!document.getElementById("editorFreeTextButton").disabled`));
    await cliquerSur(p, "editorFreeTextButton");
    await attendre("le mode texte", () => js(p, `!!document.querySelector(".annotationEditorLayer.freetextEditing")`));
    const [x, y] = await js(p, `(() => { const r = document.querySelector(".page").getBoundingClientRect(); return [r.x + r.width / 3, r.y + 200]; })()`);
    await presser(p, x, y);
    await attendre("la zone de texte", () => js(p, `!!document.querySelector(".freeTextEditor")`));
    await cdp(p, "Input.insertText", { text: "Lu et approuvé" });
    await cliquerSur(p, "editorSignatureButton");
    await attendre("le menu des signatures", () => js(p, `!document.getElementById("editorSignatureParamsToolbar").classList.contains("hidden")`));
    await cliquerSur(p, "editorSignatureAddSignature");
    await attendre("la fenêtre", () => js(p, `document.getElementById("addSignatureDialog").open`));
    await js(p, `document.getElementById("addSignatureTypeButton").click(); document.getElementById("addSignatureTypeInput").focus()`);
    await cdp(p, "Input.insertText", { text: "Camille" });
    await photo(p, "pdf-signature");
    await attendre("le bouton", () => js(p, `!document.getElementById("addSignatureAddButton").disabled`));
    await cliquerSur(p, "addSignatureAddButton");
    await attendre("la signature posée", () => js(p, `!!document.querySelector(".signatureEditor")`));
    const f = path.join(donnees, "signatures.json");
    await attendre("le fichier", () => fs.existsSync(f));
    assert.ok(fs.readFileSync(f).subarray(0, 8).equals(Buffer.from("\0HIVORA1")) && !fs.readFileSync(f).includes("Camille"), "chiffrée");
    assert.equal(await js(p, `Object.keys(localStorage).includes("pdfjs.signature")`), false, "pas de copie en clair");
    await photo(p, "pdf-signe");
  },
  async "fermer prévient, puis « Enregistrer » écrit un vrai PDF"() {
    const p = await editeur("prive.pdf");
    await pause(800);
    await js(ui, `document.querySelector("#onglets li[data-id] .fermer").click()`);
    await attendre("l'avis", () => js(p, `!document.getElementById("hivora-avis").hidden`));
    await photo(p, "pdf-avis");
    await presser(p, 30, 400); // on reprend le travail : l'avis reviendra
    await attendre("l'avis parti", () => js(p, `document.getElementById("hivora-avis").hidden`));
    await pause(300);
    await js(ui, `document.querySelector("#onglets li[data-id] .fermer").click()`);
    await attendre("l'avis, encore", () => js(p, `!document.getElementById("hivora-avis").hidden`));
    await js(p, `document.querySelector("#hivora-avis button").click()`);
    await clic("m-telechargements");
    const ecrit = await attendre("le fichier", () => fs.existsSync(path.join(donnees, "prive.pdf")) && path.join(donnees, "prive.pdf"));
    await pause(500);
    const octets = fs.readFileSync(ecrit);
    assert.ok(octets.length > PDF.length && octets.includes("/FreeText"), "le texte est dedans");
    fs.copyFileSync(ecrit, path.join(donnees, "Mon bail.pdf"));
    await clic("volet-fermer");
  },
  async "un PDF du PC s'ouvre par le menu, avec les ajouts et la signature gardée"() {
    await clic("m-pdf");
    const p = await editeur("Mon bail.pdf");
    await attendre("les ajouts", () => js(p, `!!document.querySelector(".annotationLayer .freeTextAnnotation, .annotationLayer .stampAnnotation")`));
    await cliquerSur(p, "editorSignatureButton");
    await attendre("la signature gardée", () => js(p, `!!document.querySelector("#editorSignatureParamsToolbar .toolbarAddSignatureButtonContainer")`));
    await photo(p, "pdf-gardee");
  },
  async "un PDF servi avec des interdictions s'ouvre aussi"() {
    await clic("nouveau");
    await taper(`${site}/ferme.pdf`);
    await editeur("ferme.pdf");
  },
  async "un site ne lit ni un PDF ouvert ni les signatures"() {
    const secret = (await editeur("Mon bail.pdf")).url.split("/")[3];
    await clic("nouveau");
    await taper(`${site}/a`);
    const p = await vue("/a");
    for (const adresse of ["web/hivora.js", "0123/web/hivora.js", `${secret}/web/hivora.js`, `${secret}/nom/a.pdf`]) {
      assert.equal(await js(p, `fetch("http://hivora-pdf.localhost/${adresse}").then((r) => r.text(), () => "refusé")`), "refusé", adresse);
    }
    assert.equal(await js(p, `new Promise((r) => { const s = document.createElement("script"); s.src = "http://hivora-pdf.localhost/0123/web/hivora.js"; s.onload = () => r("lu"); s.onerror = () => r("refusé"); document.head.append(s); })`), "refusé");
  },
  async "« Ouvrir avec » de Windows, et quitter passe au second clic"() {
    await js(ui, `setTimeout(() => $("quitter").click())`);
    await attendre("la sortie", () => sortie !== undefined);
    await attendre("le moteur arrêté", () => pages().then(() => false, () => true));
    sortie = undefined;
    lancer(path.join(donnees, "Mon bail.pdf"));
    await demarrer();
    const p = await editeur("Mon bail.pdf");
    // Hivora déjà ouvert : une deuxième fenêtre le montre.
    fs.copyFileSync(path.join(donnees, "Mon bail.pdf"), path.join(donnees, "Autre.pdf"));
    const premier = programme;
    lancer(path.join(donnees, "Autre.pdf"));
    await editeur("Autre.pdf");
    programme.kill();
    await pause(500);
    [programme, sortie] = [premier, undefined];
    await js(p, `PDFViewerApplication.pdfDocument.annotationStorage.setValue("essai", { value: 1 })`);
    await pause(900);
    await js(ui, `$("quitter").click()`);
    await attendre("l'avis", () => js(p, `!document.getElementById("hivora-avis").hidden`));
    assert.equal(sortie, undefined);
    await js(ui, `setTimeout(() => $("quitter").click())`);
    await attendre("la sortie", () => sortie !== undefined);
  },
};

let rates = 0;
for (const [nom, essai] of Object.entries({ ...demarrage, ...{ navigation, veille, espaces, groupes, session, reglages, profil, scindee, meteo, repos, suggestions, droits, empreinte, donnees: donneesSites, favoris: favorisSuite, privee, extensions: extensionsSuite, connexion: connexionSuite, pdf: pdfSuite }[suite] })) {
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
