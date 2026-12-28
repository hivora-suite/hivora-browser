// Clic molette ou Ctrl+clic sur un lien : il s'ouvre derrière, on reste sur la page. Avec Maj, il passe devant.
// Le moteur ne dit pas comment un lien a été ouvert : on le lui demande par une adresse à nous (`SIGNAL_DERRIERE`).
(() => {
  const suivre = (e) => {
    if (!e.isTrusted || e.defaultPrevented || e.shiftKey || !(e.button === 1 || (e.button === 0 && e.ctrlKey))) return;
    const lien = e.composedPath().find((n) => n instanceof HTMLAnchorElement && n.href);
    if (!lien || lien.hasAttribute("download") || !/^https?:/.test(lien.href)) return;
    e.preventDefault();
    open("%SIGNAL%" + encodeURIComponent(lien.href));
  };
  addEventListener("click", suivre);
  addEventListener("auxclick", suivre);
})();
