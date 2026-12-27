(() => {
  const { tabs, windows } = globalThis.chrome ?? {};
  if (!tabs?.query) return;
  const ici = 'ICI', query = tabs.query.bind(tabs);
  tabs.query = (demande, rappel) => {
    const { currentWindow, lastFocusedWindow, windowId, ...reste } = demande;
    const cette = currentWindow || lastFocusedWindow || windowId === windows?.WINDOW_ID_CURRENT;
    const reponse = !cette ? query(demande) : query(reste).then((liste) => {
      const sites = liste.filter((t) => !t.url?.startsWith("chrome-extension:"));
      if (!demande.active) return sites;
      // La même adresse dans deux onglets : le dernier regardé.
      return sites.filter((t) => ici && t.url === ici).sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0)).slice(0, 1);
    });
    return rappel ? void reponse.then(rappel) : reponse;
  };
  tabs.create = ({ url }, rappel) => {
    open(new URL(url, location.origin));
    const onglet = { id: -1, url };
    return rappel ? void rappel(onglet) : Promise.resolve(onglet);
  };
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented) close(); });
})();
