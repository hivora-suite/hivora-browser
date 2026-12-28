// Installe, ouvre et retire Hivora avec la vraie fenêtre, dans un dossier et une clé de registre d'essai.
// node essais/installation.mjs <hivora-browser.exe de débogage> [captures]
import assert from "node:assert/strict"; import { spawn, spawnSync, execFileSync } from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const [exe, captures] = process.argv.slice(2), d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "hivora-setup-"))), donnees = path.join(d, "donnees"), port = 9391, REGISTRE = "HKCU\\Software\\Hivora Essai";
for (const n of ["menu", "bureau", "donnees"]) fs.mkdirSync(path.join(d, n));
const env = { ...process.env, HIVORA_INSTALLATION: d, HIVORA_DONNEES: donnees, HIVORA_METEO: donnees, HIVORA_CLAIR: "1", WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--mute-audio --remote-debugging-port=${port}` };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const attendre = async (quoi, test) => { let e; for (const fin = Date.now() + 15000; Date.now() < fin; await pause(150)) { try { const r = await test(); if (r) return r; } catch (x) { e = x; } } throw new Error(`attendu : ${quoi} ${e ?? ""}`); };
const cle = (suite, nom) => { try { return execFileSync("reg", ["query", `${REGISTRE}\\${suite}`, ...(nom ? ["/v", nom] : ["/ve"])], { encoding: "utf8", stdio: "pipe" }); } catch { return ""; } };
const NOM = "Microsoft\\Windows\\CurrentVersion\\Uninstall\\Hivora Browser", programme = path.join(d, "Programs", "Hivora Browser", "hivora-browser.exe"), lien = (n) => fs.existsSync(path.join(d, n, "Hivora Browser.lnk"));
const pages = async () => (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(2000) })).json();
async function fenetre(quoi, args) {
  await attendre("le port libre", () => pages().then(() => false, () => true));
  const p = spawn(quoi, args, { env, stdio: "inherit" });
  p.fini = new Promise((r) => p.on("exit", r));
  const page = await attendre("la fenêtre", async () => (await pages()).find((x) => x.url.endsWith("/installateur")));
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let n = 0; const attente = new Map(); ws.onmessage = (m) => { const x = JSON.parse(m.data); attente.get(x.id)?.(x.result); };
  p.cdp = (method, params = {}) => new Promise((r) => { attente.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  p.js = async (expression) => (await p.cdp("Runtime.evaluate", { expression, returnByValue: true })).result.value;
  p.photo = async (nom) => {
    if (!captures) return;
    fs.mkdirSync(captures, { recursive: true });
    for (const value of ["light", "dark"]) { await p.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] }); await pause(900); fs.writeFileSync(path.join(captures, `${nom}-${value}.png`), Buffer.from((await p.cdp("Page.captureScreenshot")).data, "base64")); }
  };
  await attendre("le bouton", () => p.js(`document.readyState === "complete" && !!$("agir").textContent`));
  return p;
}
const fait = (p) => attendre("la fin", () => p.js(`etape === "fini"`));
let p, premier, rate = 0;
try {
  p = await fenetre(exe, ["--installer"]);
  await p.photo("installer");
  await p.js(`$("choix").elements.bureau.click(); $("agir").click()`);
  await fait(p);
  await p.photo("installe");
  assert.ok(fs.readFileSync(programme).equals(fs.readFileSync(exe)) && lien("menu") && !lien("bureau"), "copié, sans raccourci sur le bureau");
  assert.match(cle(NOM, "UninstallString"), /--desinstaller/);
  assert.match(cle("Classes\\Hivora.PDF\\shell\\open\\command"), /%1/);
  console.log("ok    installer");
  premier = p.pid; p.kill(); await p.fini;

  p = await fenetre(exe, ["--installer"]);
  assert.match(await p.js(`$("phrase").textContent`), /données restent/);
  await p.js(`$("agir").click()`); // pendant qu'aucun Hivora ne tourne
  await fait(p);
  await p.js(`setTimeout(() => $("agir").click(), 50)`);
  await p.fini;
  const profil = path.join(donnees, "session.verrou");
  // Pas par le port de débogage : l'installateur qui se ferme le tient encore.
  await attendre("Hivora ouvert", () => fs.existsSync(path.join(donnees, "EBWebView", "WV2Profile_interface")));
  console.log("ok    réinstaller, puis ouvrir");

  const nav = Number(spawnSync("powershell", ["-NoProfile", "-Command", `(Get-Process hivora-browser | Where-Object Path -eq '${programme}').Id`], { encoding: "utf8" }).stdout);
  assert.ok(nav > 0, "le programme ouvert est introuvable");
  // Mise à jour pendant qu'il tourne, sans fenêtre.
  assert.equal(spawnSync(exe, ["--installer", "/S"], { env }).status, 0);
  process.kill(nav, 0);
  console.log("ok    mettre à jour pendant qu'Hivora est ouvert");
  process.kill(nav); await pause(1500);

  p = await fenetre(programme, ["--desinstaller"]);
  await p.photo("desinstaller");
  assert.equal(await p.js(`$("choix").elements.donnees.checked`), false, "les données ne partent que si on le demande");
  const verrou = spawn("powershell", ["-NoProfile", "-Command", `$f = [IO.File]::Open('${profil}', 'Open', 'ReadWrite', 'ReadWrite'); $f.Lock(0, 1); Start-Sleep 60`]);
  await pause(1500);
  await p.js(`$("choix").elements.donnees.click(); $("agir").click()`);
  await attendre("le refus", () => p.js(`$("phrase").classList.contains("rate")`));
  assert.ok(fs.existsSync(programme) && fs.existsSync(profil));
  await p.photo("desinstaller-ouvert");
  verrou.kill(); await pause(800);
  await p.js(`$("agir").click()`);
  await fait(p);
  await p.photo("desinstalle");
  await p.js(`setTimeout(() => $("agir").click(), 50)`);
  await p.fini;
  assert.ok(!fs.existsSync(path.dirname(programme)) && !fs.existsSync(donnees) && !lien("menu") && !lien("bureau"));
  assert.equal(cle(NOM, "DisplayName") + cle("Classes\\Hivora.PDF"), "");
  console.log("ok    désinstaller, avec les données, une fois Hivora fermé");
} catch (e) { rate = 1; console.log("RATÉ ", e.message); }
p?.kill(); await pause(800);
spawnSync("reg", ["delete", REGISTRE, "/f"], { stdio: "ignore" });
for (const f of fs.readdirSync(os.tmpdir())) if (/^hivora-browser-[0-9a-f]{16}\.ancien$/.test(f)) fs.rmSync(path.join(os.tmpdir(), f), { force: true });
if (premier) fs.rmSync(path.join(os.tmpdir(), `hivora-installateur-${premier}`), { recursive: true, force: true, maxRetries: 8, retryDelay: 300 }); // arrêté net, il n'a pas rangé
fs.rmSync(d, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
process.exit(rate);
