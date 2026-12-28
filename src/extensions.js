(() => {
  const { tabs, windows } = globalThis.chrome ?? {};
  if (!tabs?.query) return;
  // La page affichée, connue de la petite fenêtre seulement. Le service de fond prend la dernière regardée.
  const ici = 'ICI', fond = !globalThis.document, query = tabs.query.bind(tabs), create = tabs.create.bind(tabs);
  tabs.query = (demande, rappel) => {
    const { currentWindow, lastFocusedWindow, windowId, windowType, ...reste } = demande; // aucune vue n'est « normale »
    const cette = currentWindow || lastFocusedWindow || windowType || windowId === windows?.WINDOW_ID_CURRENT;
    const reponse = !cette ? query(demande) : query(reste).then((liste) => {
      // Un pixel : la vue gardienne (fenetre.rs). Sans droit sur un site, son adresse manque.
      const sites = liste.filter((t) => t.width !== 1 && !t.url?.startsWith("chrome-extension:"));
      if (!demande.active) return sites;
      const memes = sites.filter((t) => t.url === ici), choix = fond ? sites : !ici ? [] : memes.length ? memes : sites.filter((t) => !t.url);
      // La même adresse dans deux onglets : le dernier regardé.
      return choix.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0)).slice(0, 1);
    });
    return rappel ? void reponse.then(rappel) : reponse;
  };
  // Le moteur ne rend pas l'onglet créé, et des extensions s'en servent aussitôt.
  tabs.create = (demande, rappel) => {
    if (fond) create(demande, () => void globalThis.chrome.runtime.lastError);
    else open(new URL(demande.url, location.origin));
    const onglet = { id: -1, url: demande.url };
    return rappel ? void rappel(onglet) : Promise.resolve(onglet);
  };
  if (fond) return;
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented) close(); });
  // Une page plus large que sa fenêtre la fait élargir.
  const mesurer = () => { const l = document.documentElement.scrollWidth; if (l > innerWidth) window.ipc?.postMessage(String(l)); };
  addEventListener("load", () => { new ResizeObserver(mesurer).observe(document.body); mesurer(); });
})();
