// Refait `ui/licences.txt`, montré dans « À propos ». À relancer quand une dépendance change (un test Rust le rappelle).
//   node essais/licences.mjs
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const lire = (f) => fs.readFileSync(f, "utf8").replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").replace(/^\n+|\n+$/g, "");
const meta = JSON.parse(execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", "x86_64-pc-windows-msvc"], { encoding: "utf8", maxBuffer: 1e8 }));
const noeuds = new Map(meta.resolve.nodes.map((n) => [n.id, n])), vus = new Set(), pile = [meta.resolve.root];
while (pile.length) {
  const id = pile.pop();
  if (vus.has(id)) continue;
  vus.add(id);
  for (const d of noeuds.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) pile.push(d.pkg);
}

// Les paquets sans texte de licence : celui de leurs auteurs, dans `assets/licences`.
const A_PART = { "webview2-com": "webview2-com", "webview2-com-macros": "webview2-com", "webview2-com-sys": "webview2-com", seahash: "seahash", flatbuffers: "flatbuffers" };
const textes = new Map(); // un même texte ne s'écrit qu'une fois
const ajouter = (qui, texte) => {
  const cle = texte.replace(/\s+/g, " ").trim();
  if (!textes.has(cle)) textes.set(cle, { texte, qui: [] });
  textes.get(cle).qui.push(qui);
};
const paquets = meta.packages.filter((p) => vus.has(p.id) && p.id !== meta.resolve.root).sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"));
for (const p of paquets) {
  const dossier = path.dirname(p.manifest_path), qui = `${p.name} ${p.version}`;
  let fichiers = fs.readdirSync(dossier).filter((f) => /^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(f) && fs.statSync(path.join(dossier, f)).isFile());
  // Au choix entre MIT et autre chose : MIT.
  if (/^[^()]*$/.test(p.license) && /MIT\b/.test(p.license) && / OR |\//.test(p.license)) {
    const mit = fichiers.filter((f) => /mit/i.test(f));
    if (mit.length) fichiers = mit;
  }
  if (!fichiers.length) {
    if (!A_PART[p.name]) throw new Error(`${qui} : aucun texte de licence, à ajouter dans assets/licences`);
    ajouter(qui, lire(`assets/licences/${A_PART[p.name]}.txt`));
  }
  for (const f of fichiers) ajouter(qui, lire(path.join(dossier, f)));
}
ajouter("Microsoft WebView2 SDK", lire("assets/licences/webview2-sdk.txt"));
for (const [nom, f] of [["PDF.js 6.5.438 (Apache-2.0)", "LICENSE"], ["PDF.js : cmaps", "web/cmaps/LICENSE"], ["PDF.js : couleurs", "web/iccs/LICENSE"], ["PDF.js : polices Foxit", "web/standard_fonts/LICENSE_FOXIT"], ["PDF.js : polices Liberation", "web/standard_fonts/LICENSE_LIBERATION"], ...["JBIG2", "OPENJPEG", "QCMS", "PDFJS_JBIG2", "PDFJS_OPENJPEG", "PDFJS_QCMS"].map((n) => [`PDF.js : ${n}`, `web/wasm/LICENSE_${n}`])]) ajouter(nom, lire(`assets/pdfjs/${f}`));
ajouter("Outfit", lire("ui/polices/LICENSE-Outfit.txt"));
ajouter("JetBrains Mono", lire("ui/polices/LICENSE-JetBrainsMono.txt"));

const trait = "=".repeat(60);
const sortie = [
  "Hivora Browser est un logiciel libre, sans garantie, sous licence AGPL-3.0. / Hivora Browser is free software, without warranty, under the AGPL-3.0 license.\nhttps://github.com/hivora-suite/hivora-browser\n\nHivora Browser contient ces logiciels libres. / Hivora Browser includes this open source software.",
  paquets.map((p) => `- ${p.name} ${p.version} (${p.license})${p.repository ? `\n  ${p.repository}` : ""}`).join("\n"),
  "Bibliothèque standard de Rust / Rust standard library (MIT OR Apache-2.0)\n  https://github.com/rust-lang/rust",
  ...[...textes.values()].map(({ texte, qui }) => `${trait}\n${qui.join(", ")}\n${trait}\n\n${texte}`),
].join("\n\n") + "\n";
fs.writeFileSync("ui/licences.txt", sortie);
console.log(`${paquets.length} paquets, ${textes.size} textes, ${Math.round(sortie.length / 1024)} Ko`);
