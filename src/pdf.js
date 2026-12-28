// Servi avec l'éditeur de PDF, avant PDF.js. SIGNATURES : celles gardées par Hivora (chiffrées sur le disque).
(() => {
  "use strict";
  const CLE = "pdfjs.signature", francais = "%LANGUE%" === "fr", dire = (quoi, corps) => fetch(`../${quoi}`, { method: "POST", body: corps });
  let signatures = /*SIGNATURES*/null;
  // PDF.js les mettrait en clair dans les données du site.
  const { getItem, setItem } = Storage.prototype;
  Storage.prototype.getItem = function (cle) { return cle === CLE ? signatures : getItem.call(this, cle); };
  Storage.prototype.setItem = function (cle, valeur) {
    if (cle !== CLE) return setItem.call(this, cle, valeur);
    signatures = valeur;
    dire("signatures", valeur);
  };

  document.addEventListener("webviewerloaded", () => {
    PDFViewerApplicationOptions.setAll({
      disablePreferences: true,
      enableScripting: false, // un PDF n'exécute rien
      enableSignatureEditor: true,
      enableUpdatedAddImage: true,
      enableHighlightFloatingButton: true,
      enableSplitMerge: true,
      enableMerge: true,
      externalLinkTarget: 2,
      localeProperties: { lang: francais ? "fr" : "en-US" },
    });
  });

  addEventListener("DOMContentLoaded", () => {
    // La mise en veille ne ferme pas une page qui a une saisie en cours (`figer`) : ce champ en tient lieu.
    const saisie = document.createElement("input"), avis = document.createElement("div"), texte = document.createElement("span"), garder = document.createElement("button");
    saisie.hidden = true;
    avis.id = "hivora-avis";
    avis.hidden = true;
    avis.setAttribute("role", "alert");
    texte.textContent = francais ? "Vos modifications ne sont pas enregistrées. Fermez encore une fois pour les abandonner." : "Your changes are not saved. Close once more to discard them.";
    garder.textContent = francais ? "Enregistrer" : "Save";
    garder.onclick = () => { avis.hidden = true; PDFViewerApplication.downloadOrSave(); };
    avis.append(texte, garder);
    document.body.append(saisie, avis);
    globalThis.hivoraPrevenir = () => { avis.hidden = false; garder.focus(); };
    // On continue à modifier : la prochaine fermeture prévient de nouveau. Pas pour Ctrl+W, qui ferme.
    const reprendre = (e) => {
      if (avis.hidden || avis.contains(e.target) || e.ctrlKey || e.key === "Control") return;
      avis.hidden = true;
      dire("modifie", "1");
    };
    addEventListener("pointerdown", reprendre, true);
    addEventListener("keydown", reprendre, true);
    // Prendre un outil suffit à PDF.js pour se dire modifié : un ajout déjà dans le fichier ne compte que s'il a changé.
    const ajouts = (rangees) => [...rangees].some(([, v]) => !v.annotationElementId || !v.serialize || v.serialize());
    // ponytail: PDF.js ne prévient pas de tout (pages déplacées) ; on regarde deux fois par seconde.
    let avant = false;
    setInterval(() => {
      const app = globalThis.PDFViewerApplication, change = !!app?.pdfDocument && !!((app._annotationStorageModified && (avant || ajouts(app.pdfDocument.annotationStorage))) || app.pdfThumbnailViewer?.hasStructuralChanges() || app._mergedDocumentNeedsSaving);
      if (change === avant) return;
      avant = change;
      saisie.value = change ? "1" : "";
      if (!change) avis.hidden = true;
      dire("modifie", change ? "1" : "0");
    }, 500);
  });
})();
