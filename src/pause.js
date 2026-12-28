// Lancé dans la page et dans ses cadres par le bouton de l'onglet. Rend vrai si quelque chose a changé.
(() => {
  const pause = "%PAUSE%" === "true", marque = Symbol.for("hivora.pause");
  let change = false;
  const chercher = (racine) => {
    for (const e of racine.querySelectorAll("*")) {
      if (e.shadowRoot) chercher(e.shadowRoot);
      if (!(e instanceof HTMLMediaElement)) continue;
      if (pause && !e.paused && !e.ended) { e[marque] = change = true; e.pause(); }
      if (!pause && e[marque]) { delete e[marque]; change = true; e.play().catch(() => {}); }
    }
  };
  chercher(document);
  return change || !pause;
})();
