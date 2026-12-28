// Lancé avant chaque page quand la protection contre l'empreinte est activée. Même idée que Brave : de très
// petits mensonges, toujours les mêmes pour un site jusqu'à la fermeture d'Hivora, différents d'un site à l'autre.
// ponytail: les tâches de fond (« workers ») voient les vraies valeurs ; les couvrir demanderait de modifier le moteur.
(() => {
  "use strict";
  const SECRET = "%SECRET%", LIBRES = [/*LIBRES*/];
  // Un cadre suit la page qui le contient.
  const parents = location.ancestorOrigins;
  let hote = "";
  try { hote = new URL(parents?.length ? parents[parents.length - 1] : location.href).hostname.replace(/^www\./, ""); } catch {}
  if (hote === "hivora-pdf.localhost") return; // notre éditeur : ses images doivent rester exactes
  if (LIBRES.some((l) => hote === l || hote.endsWith(`.${l}`))) return;

  let graine = 2166136261;
  for (const c of SECRET + hote) graine = Math.imul(graine ^ c.charCodeAt(0), 16777619);
  const tirer = (n) => {
    let x = graine ^ Math.imul(n, 0x9e3779b1);
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return (x ^ (x >>> 16)) >>> 0;
  };
  // Un Proxy garde le nom de la fonction d'origine ; son texte est rendu par `toString`, remplacé lui aussi.
  const textes = new WeakMap(), enTexte = Function.prototype.toString;
  const imiter = (vraie, apply) => { const p = new Proxy(vraie, { apply }); textes.set(p, enTexte.call(vraie)); return p; };
  Function.prototype.toString = imiter(enTexte, (f, moi, args) => textes.get(moi) ?? Reflect.apply(f, moi, args));
  Object.defineProperty(Function.prototype, "toString", { enumerable: false });
  const emballer = (type, nom, faire) => {
    const d = type && Object.getOwnPropertyDescriptor(type.prototype, nom), genre = d?.value ? "value" : "get";
    if (!d?.[genre]) return;
    Object.defineProperty(type.prototype, nom, { ...d, [genre]: imiter(d[genre], (f, moi, args) => faire(() => Reflect.apply(f, moi, args), moi, args)) });
  };

  // ---- Images. Les petites lectures (pipette, clic sur un objet) et les grandes (éditeurs) restent exactes,
  // comme les aplats : un site qui relit une couleur unie retrouve la sienne.
  const [PETITE, GRANDE] = [256, 1 << 20];
  const concerne = (l, h) => l * h >= PETITE && l * h <= GRANDE;
  function brouiller(t, l, h, x0 = 0, y0 = 0) {
    for (let y = 0; y < h; y++) {
      const r = tirer(y + y0);
      for (let x = (((r - x0) % 8) + 8) % 8; x < l; x += 8) {
        const i = (y * l + x) * 4;
        if (!x || !t[i + 3] || (t[i] === t[i - 4] && t[i + 1] === t[i - 3] && t[i + 2] === t[i - 2])) continue;
        t[i + (r >>> 8) % 3] ^= (r >>> (12 + ((x + x0) >> 3) % 16)) & 1;
      }
    }
  }
  const lire = CanvasRenderingContext2D.prototype.getImageData, ecrire = CanvasRenderingContext2D.prototype.putImageData;
  const dessiner = CanvasRenderingContext2D.prototype.drawImage, contexte = HTMLCanvasElement.prototype.getContext;
  // La toile de la page n'est jamais touchée : seule la copie qu'on lui rend l'est.
  function copie(toile) {
    const { width: l, height: h } = toile;
    if (!concerne(l, h)) return null;
    try {
      const c = document.createElement("canvas");
      [c.width, c.height] = [l, h];
      const x = contexte.call(c, "2d", { willReadFrequently: true });
      dessiner.call(x, toile, 0, 0);
      const image = lire.call(x, 0, 0, l, h);
      brouiller(image.data, l, h);
      ecrire.call(x, image, 0, 0);
      return c;
    } catch { return null; } // la vraie fonction donnera la vraie erreur
  }
  const { toDataURL, toBlob } = HTMLCanvasElement.prototype;
  emballer(HTMLCanvasElement, "toDataURL", (vraie, moi, args) => { const c = copie(moi); return c ? toDataURL.apply(c, args) : vraie(); });
  emballer(HTMLCanvasElement, "toBlob", (vraie, moi, args) => { const c = copie(moi); return c ? toBlob.apply(c, args) : vraie(); });
  for (const type of [CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) {
    emballer(type, "getImageData", (vraie, moi, [x, y]) => {
      const image = vraie();
      if (image.data instanceof Uint8ClampedArray && concerne(image.width, image.height)) brouiller(image.data, image.width, image.height, x | 0, y | 0);
      return image;
    });
  }
  for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    emballer(type, "readPixels", (vraie, moi, [x, y, l, h, format, genre, vers]) => {
      vraie();
      if (format === 0x1908 && genre === 0x1401 && vers instanceof Uint8Array && concerne(l, h) && vers.length >= l * h * 4) brouiller(vers, l, h, x, y);
    });
    // ---- Carte graphique : la famille, pas le modèle.
    emballer(type, "getParameter", (vraie, moi, [quoi]) => {
      const v = vraie();
      return v && quoi === 0x9245 ? "Google Inc." : v && quoi === 0x9246 ? "ANGLE (Direct3D11)" : v;
    });
  }
  for (const nom of ["vendor", "architecture", "device", "description"]) emballer(window.GPUAdapterInfo, nom, (vraie) => { vraie(); return ""; });

  // ---- Son : seulement celui qu'une page fabrique sans le jouer.
  const faits = new WeakSet(), piste = AudioBuffer.prototype.getChannelData;
  const ajuster = (son) => {
    if (son && !faits.has(son) && son.length <= GRANDE) {
      faits.add(son);
      const k = 1 + (tirer(-1) / 2 ** 32 + 0.1) * 1e-5;
      for (let c = 0; c < son.numberOfChannels; c++) { const t = piste.call(son, c); for (let i = 0; i < t.length; i++) t[i] *= k; }
    }
    return son;
  };
  emballer(window.OfflineAudioContext, "startRendering", (vraie) => vraie().then(ajuster));
  emballer(window.OfflineAudioCompletionEvent, "renderedBuffer", (vraie) => ajuster(vraie()));

  // ---- Processeur et mémoire : une valeur courante, jamais plus que la vraie.
  const parmi = (liste, max, n) => { const l = liste.filter((v) => v <= max); return l.length ? l[tirer(n) % l.length] : max; };
  emballer(Navigator, "hardwareConcurrency", (vraie) => parmi([4, 6, 8, 12, 16], vraie(), -2));
  emballer(Navigator, "deviceMemory", (vraie) => parmi([4, 8], vraie(), -3));
})();
