// Sur le Chrome Web Store, le bouton « Ajouter à Google Chrome » n'installe rien ici : il devient le nôtre.
// Il ne fait que prévenir (voir `SIGNAL_STORE`) ; l'interface lit elle-même l'extension dans l'adresse affichée.
(() => {
  if (window !== top || location.origin !== "https://chromewebstore.google.com") return;
  const renommer = () => {
    for (const b of location.pathname.startsWith("/detail/") ? document.querySelectorAll("button") : []) {
      if (!/Chrome/.test(b.textContent)) continue;
      const textes = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      while (textes.nextNode()) textes.currentNode.nodeValue = textes.currentNode.nodeValue.replace(/(Google\s)?Chrome/, "Hivora");
      b.dataset.hivora = "";
    }
  };
  renommer();
  new MutationObserver(renommer).observe(document, { childList: true, subtree: true, characterData: true });
  addEventListener("click", (e) => {
    if (!e.isTrusted || !e.target.closest?.("button[data-hivora]")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    open("SIGNAL");
  }, true);
})();
