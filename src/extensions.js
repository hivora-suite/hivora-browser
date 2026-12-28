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
  // Le moteur ne rend pas l'onglet créé, et des extensions attendent ensuite sa réponse : on le cherche.
  const creer = async (demande) => {
    const avant = new Set((await query({})).map((t) => t.id)), voulue = new URL(demande.url, location.origin).href;
    create(demande, () => void globalThis.chrome.runtime.lastError);
    let neufs = [];
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      neufs = (await query({})).filter((t) => t.width !== 1 && !avant.has(t.id));
      // Sans droit sur les onglets, elle ne voit pas leur adresse.
      const lui = neufs.find((t) => [t.url, t.pendingUrl].includes(voulue) || (!t.url && !t.pendingUrl));
      if (lui) return lui;
    }
    return neufs[0] ?? { id: -1, url: demande.url };
  };
  tabs.create = (demande, rappel) => {
    if (!fond) open(new URL(demande.url, location.origin));
    const onglet = fond ? creer(demande) : Promise.resolve({ id: -1, url: demande.url });
    return rappel ? void onglet.then(rappel) : onglet;
  };
  if (fond) return;
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented) close(); });
  // Sa fenêtre prend la taille de la page. Juste après, elle ne peut que grandir : une page qui se règle sur
  // sa fenêtre la ferait rétrécir sans fin.
  let connue = "";
  const connaitre = () => { connue = `${innerWidth} ${innerHeight}`; };
  addEventListener("resize", () => requestAnimationFrame(() => setTimeout(connaitre))); // une fois la page réglée dessus
  const mesurer = () => {
    const b = document.body, page = document.documentElement, s = getComputedStyle(b), fenetre = `${innerWidth} ${innerHeight}`;
    const dedans = document.compatMode === "CSS1Compat" ? [b.scrollWidth, b.scrollHeight] : [0, 0]; // sinon, c'est la fenêtre
    const marges = (...cotes) => cotes.reduce((n, c) => n + parseFloat(s[`margin${c}`]), 0);
    let l = Math.ceil(Math.max(b.offsetWidth, dedans[0]) + marges("Left", "Right")), h = Math.ceil(Math.max(b.offsetHeight, dedans[1]) + marges("Top", "Bottom"));
    if (connue !== fenetre || l < 50 || h < 50) [l, h] = [page.scrollWidth, page.scrollHeight]; // jamais moins que la fenêtre
    if (`${l} ${h}` !== fenetre) window.ipc?.postMessage(`${l} ${h}`);
  };
  addEventListener("load", () => { connaitre(); new ResizeObserver(mesurer).observe(document.body); });
})();
