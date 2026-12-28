// Les pubs des vidéos YouTube viennent des mêmes serveurs que les vidéos : on retire leur programme
// de ce que reçoit le lecteur, avant qu'il le lise. La vidéo elle-même n'est pas touchée.
(() => {
  const LIBRES = [/*LIBRES*/];
  const hote = location.hostname.replace(/^www\./, "");
  if (!/(^|\.)youtube(-nocookie)?\.com$/.test(hote) || LIBRES.some((s) => hote === s || hote.endsWith("." + s))) return;
  const PUBS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"];
  // Une réponse du lecteur, seule, dans une liste, ou avec la page qui l'accompagne.
  const nettoyer = (o) => {
    try {
      for (const r of Array.isArray(o) ? o : [o]) {
        for (const p of [r, r?.playerResponse]) if (p && typeof p === "object") for (const c of PUBS) if (c in p) delete p[c];
      }
    } catch {} // un objet figé : tant pis pour lui, la page doit marcher
    return o;
  };
  const lire = JSON.parse, json = Response.prototype.json;
  JSON.parse = new Proxy(lire, { apply: (f, ici, args) => nettoyer(Reflect.apply(f, ici, args)) });
  Response.prototype.json = new Proxy(json, { apply: (f, ici, args) => Reflect.apply(f, ici, args).then(nettoyer) });
  // La première réponse est écrite dans la page.
  let premiere;
  Object.defineProperty(window, "ytInitialPlayerResponse", { configurable: true, enumerable: true, get: () => premiere, set: (v) => { premiere = nettoyer(v); } });
})();
