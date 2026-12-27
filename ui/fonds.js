"use strict";
// ---- Les fonds de l'accueil : un seul canevas, dessiné par le code (aucune image à charger).
const Fond = (() => {
  const toile = document.getElementById("fond"), c = toile.getContext("2d");
  let l = 0, h = 0, t = 0, avant = 0, scene = "collines", sombre = true, heure = 21, anime = true, pointe = [0.5, 0.5], douce = [0.5, 0.5], images = 0, boucle = 0;
  const TAU = Math.PI * 2, borne = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), fondu = (x) => x * x * (3 - 2 * x);
  // Couleurs : [clarté, chroma, teinte] ; le mélange passe par oklab, sans teinte parasite.
  const ab = ([L, C, H]) => [L, C * Math.cos(H * TAU / 360), C * Math.sin(H * TAU / 360)];
  const melange = (x, y, k) => { const p = ab(x), q = ab(y), [L, a, b] = p.map((v, i) => v + (q[i] - v) * k); return [L, Math.hypot(a, b), (Math.atan2(b, a) * 360 / TAU + 360) % 360]; };
  const css = ([L, C, H], a = 1) => `oklch(${L.toFixed(4)} ${C.toFixed(4)} ${H.toFixed(1)} / ${a})`;
  const hasard = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  // Bruit lisse à deux dimensions.
  const bruit = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), u = fondu(x - i), v = fondu(y - j), n = (a, b) => hasard(a * 1.31 + b * 57.7);
    return (n(i, j) * (1 - u) + n(i + 1, j) * u) * (1 - v) + (n(i, j + 1) * (1 - u) + n(i + 1, j + 1) * u) * v;
  };

  // Le ciel suit l'heure ; en thème sombre il reste assez foncé pour lire, en clair assez pâle.
  const CIELS = {
    clair: [[0, [0.86, 0.035, 280], [0.93, 0.03, 60], [0.66, 0.045, 270]], [6, [0.87, 0.045, 300], [0.93, 0.07, 55], [0.62, 0.06, 330]], [9, [0.89, 0.045, 235], [0.965, 0.03, 85], [0.6, 0.075, 165]],
      [14, [0.87, 0.055, 235], [0.96, 0.025, 100], [0.58, 0.085, 155]], [18, [0.88, 0.05, 260], [0.93, 0.085, 70], [0.58, 0.08, 60]], [20.5, [0.85, 0.055, 295], [0.91, 0.085, 45], [0.56, 0.07, 340]], [24, [0.86, 0.035, 280], [0.93, 0.03, 60], [0.66, 0.045, 270]]],
    sombre: [[0, [0.15, 0.035, 270], [0.3, 0.055, 265], [0.2, 0.04, 262]], [5, [0.18, 0.045, 275], [0.4, 0.075, 330], [0.22, 0.04, 285]], [7.5, [0.25, 0.045, 260], [0.48, 0.09, 50], [0.25, 0.04, 300]],
      [13, [0.27, 0.05, 240], [0.44, 0.055, 215], [0.27, 0.045, 190]], [18, [0.23, 0.05, 275], [0.48, 0.11, 45], [0.25, 0.045, 320]], [21, [0.17, 0.045, 275], [0.35, 0.075, 305], [0.21, 0.04, 280]], [24, [0.15, 0.035, 270], [0.3, 0.055, 265], [0.2, 0.04, 262]]],
  };
  function ciel() {
    const s = CIELS[sombre ? "sombre" : "clair"], i = Math.max(1, s.findIndex((e) => e[0] >= heure)), k = (heure - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
    return [1, 2, 3].map((n) => melange(s[i - 1][n], s[i][n], k));
  }
  function degrade(haut, bas, fin = h) { const g = c.createLinearGradient(0, 0, 0, fin); for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, css(melange(haut, bas, fondu(i / 6)))); c.fillStyle = g; c.fillRect(0, 0, l, h); }
  function halo(x, y, r, coul, a) { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, css(coul, a)); g.addColorStop(0.4, css(coul, a * 0.35)); g.addColorStop(1, css(coul, 0)); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); }

  const estNuit = () => heure < 6 || heure > 19.5;
  /** Les étoiles et, la nuit, une étoile filante de temps en temps. */
  function etoiles(force) {
    for (let i = 0; i < 130; i++) {
      const y = hasard(i + 400) ** 1.4 * h * 0.62, a = (0.35 + 0.45 * Math.sin(t * (0.4 + hasard(i) * 1.1) + i)) * force * (1 - y / (h * 0.68));
      if (a > 0.02) { c.fillStyle = css([0.96, 0.03, 85], a); c.beginPath(); c.arc(hasard(i + 40) * l - (douce[0] - 0.5) * 8, y, 0.5 + hasard(i + 90) * 1.1, 0, TAU); c.fill(); }
    }
    const f = (t + 6) % 17;
    if (force === 1 && f < 0.9) {
      const n = Math.floor((t + 6) / 17), x = (0.25 + hasard(n) * 0.6) * l + f * 330, y = (0.06 + hasard(n + 9) * 0.16) * h + f * 120, g = c.createLinearGradient(x, y, x - 120, y - 44);
      g.addColorStop(0, css([0.97, 0.04, 85], Math.sin(f / 0.9 * Math.PI) * 0.9)); g.addColorStop(1, css([0.97, 0.04, 85], 0));
      c.strokeStyle = g; c.lineWidth = 1.6; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 120, y - 44); c.stroke();
    }
  }
  /** Le soleil de 6 h à 20 h, la lune sinon : un arc de gauche à droite. Rend sa place. */
  function astre() {
    const nuit = estNuit();
    if (sombre) etoiles(nuit ? 1 : 0.35);
    const k = nuit ? ((heure + 4.5) % 24) / 10.5 : (heure - 6) / 13.5, x = (0.5 - 0.45 * Math.cos(borne(k) * Math.PI)) * l - (douce[0] - 0.5) * 14, y = h * (0.6 - 0.54 * Math.sin(borne(k) * Math.PI)), r = Math.min(l, h) * 0.042;
    halo(x, y, r * 9, nuit ? [0.9, 0.03, 260] : [0.88, 0.12, 70], sombre ? 0.3 : 0.6);
    c.fillStyle = css(nuit ? [sombre ? 0.93 : 0.98, 0.025, 90] : [sombre ? 0.82 : 0.9, 0.13, 75]); c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    if (nuit) { c.fillStyle = css([0.7, 0.02, 90], 0.22); for (const [a, b, s] of [[-0.3, -0.2, 0.22], [0.25, 0.3, 0.3], [0.35, -0.35, 0.14]]) { c.beginPath(); c.arc(x + a * r, y + b * r, s * r, 0, TAU); c.fill(); } }
    return x;
  }

  const voiles = { toile: document.createElement("canvas"), cle: "", n: 0 };
  // Un rond dans l'eau, en clair et en sombre : dessiné une fois en trois tailles, étiré ensuite.
  const ronds = [[0.55, 0.07, 220], [0.82, 0.06, 210]].map((coul) => [256, 128, 64].map((r) => {
    const v = document.createElement("canvas"), x = v.getContext("2d"); [v.width, v.height] = [2 * r, 0.72 * r];
    x.strokeStyle = css(coul); x.lineWidth = 2.4; x.beginPath(); x.ellipse(r, 0.36 * r, r - 2, 0.36 * r - 2, 0, 0, TAU); x.stroke();
    return v;
  }));

  const scenes = {
    collines() {
      const [haut, bas, devant] = ciel();
      degrade(haut, bas, h * 0.78);
      const dx = douce[0] - 0.5;
      astre();
      for (let i = 0; i < 6; i++) { // nuages
        const w = (170 + hasard(i + 7) * 240), x = ((hasard(i + 3) * 1.4 * l + t * (3 + i * 1.3)) % (l + 2 * w)) - w - dx * (10 + i * 4), y = h * (0.08 + hasard(i + 21) * 0.36);
        c.save(); c.translate(x, y); c.scale(1, 0.17); halo(0, 0, w, sombre ? melange(bas, [0.7, 0.03, 270], 0.4) : [0.995, 0.008, 85], sombre ? 0.26 : 0.75); c.restore();
      }
      for (let n = 0; n < 5; n++) { // cinq plans, de l'horizon au plus proche
        const p = n / 4, base = h * (0.665 + 0.085 * n), amp = h * (0.05 + 0.016 * n), glisse = -dx * (10 + 46 * p) + n * 431, coul = melange(bas, devant, 0.24 + 0.76 * p), crete = (x) => base - amp * (0.9 * Math.sin((x + glisse) / (290 - 22 * n) + n * 1.9) + 0.5 * Math.sin((x + glisse) / (121 + 9 * n) + n * 4.1));
        const g = c.createLinearGradient(0, base - amp, 0, base + h * 0.17); g.addColorStop(0, css(coul)); g.addColorStop(1, css(melange(coul, n < 4 ? bas : devant, n < 4 ? 0.42 : 0)));
        c.fillStyle = g; c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= l + 8; x += 8) c.lineTo(x, crete(x)); c.lineTo(l + 8, h); c.fill();
        if (n >= 2) { // sapins
          c.fillStyle = css(melange(coul, devant, 0.6).map((v, i) => i ? v : v * (sombre ? 0.82 : 0.9))); const pas = 26 + n * 5;
          for (let i = Math.floor((glisse - 60) / pas); i * pas - glisse < l + 60; i++) {
            if (bruit(i * 0.17 + n * 9, n) < 0.56) continue;
            const x = i * pas - glisse + hasard(i + n * 77) * pas, s = (11 + 10 * hasard(i * 3 + n)) * (0.55 + 0.4 * n), y = crete(x) + 3, vent = Math.sin(t * 0.9 + x * 0.012) * s * 0.035;
            c.beginPath(); for (const [a, b, w] of [[0, 0.55, 0.3], [0.28, 0.8, 0.23], [0.55, 1.05, 0.15]]) { c.moveTo(x - s * w, y - s * a); c.lineTo(x + vent * b, y - s * b); c.lineTo(x + s * w, y - s * a); } c.fill();
          }
        }
      }
    },
    etang() {
      const eau = sombre ? [[0.2, 0.035, 225], [0.13, 0.03, 250]] : [[0.94, 0.025, 200], [0.86, 0.045, 215]]; degrade(...eau);
      halo(l * 0.76, h * 0.2, h * 0.75, sombre ? [0.6, 0.07, 215] : [0.99, 0.02, 90], sombre ? 0.2 : 0.8);
      const rond = (x, y, age, vie, taille) => {
        for (let k = 0; k < 4; k++) {
          const p = (age - k * 0.55) / vie; if (p <= 0 || p >= 1) continue;
          const r = ronds[+sombre][p * taille > 128 ? 0 : p * taille > 64 ? 1 : 2]; // jamais réduit de plus de moitié : le trait deviendrait pointillé
          c.globalAlpha = (1 - p) ** 2 * 0.6; c.drawImage(r, x - p * taille, y - p * taille * 0.36, 2 * p * taille, 0.72 * p * taille);
        }
        c.globalAlpha = 1;
      };
      for (let i = 0; i < 11; i++) { const vie = 7 + hasard(i) * 5, n = Math.floor((t + i * 1.7) / vie), s = i * 31 + n * 7; rond(hasard(s) * l, h * (0.12 + 0.86 * hasard(s + 1)), (t + i * 1.7) % vie, vie, 130 + 190 * hasard(s + 2)); }
      gouttes = gouttes.filter((g) => t - g[2] < 7); for (const [x, y, d] of gouttes) rond(x, y, t - d, 6.5, 260);
      const fleurs = [];
      for (let i = 0; i < 9; i++) { // feuilles de nénuphar
        const cote = i % 2, x = (cote ? 0.8 + 0.2 * hasard(i + 60) : 0.18 * hasard(i + 60)) * l + Math.sin(t * 0.16 + i) * 7, y = h * (0.64 + 0.24 * hasard(i + 61)) + Math.sin(t * 0.22 + i * 2) * 2.5, r = 30 + 36 * hasard(i + 62), a = hasard(i + 63) * TAU + Math.sin(t * 0.1 + i) * 0.1;
        c.save(); c.translate(x, y); c.scale(1, 0.42);
        c.fillStyle = css(eau[1], 0.6); c.beginPath(); c.arc(3, 11, r, 0, TAU); c.fill();
        c.fillStyle = css(sombre ? [0.4, 0.07, 160] : [0.68, 0.1, 155]); c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, r, a + 0.28, a + TAU - 0.28); c.fill(); c.restore();
        if (i % 4 === 1) fleurs.push([x, y]);
      }
      for (const [x, y] of fleurs) for (let k = 0; k < 7; k++) { const b = Math.PI * (1.5 + [-0.46, 0.46, -0.3, 0.3, -0.15, 0.15, 0][k]); c.fillStyle = css([(sombre ? 0.7 : 0.82) + k * 0.018, 0.09, 5 + k * 3]); c.beginPath(); c.ellipse(x + Math.cos(b) * 10, y - 1 + Math.sin(b) * 10, 12, 4.6, b, 0, TAU); c.fill(); }
    },
    mer() {
      const [haut, bas] = ciel(), ligne = h * 0.6;
      degrade(haut, bas, ligne);
      const ax = astre();
      const eau = [melange(bas, sombre ? [0.24, 0.06, 235] : [0.8, 0.07, 215], 0.6), sombre ? [0.13, 0.045, 245] : [0.66, 0.09, 225]];
      let g = c.createLinearGradient(0, ligne, 0, h); g.addColorStop(0, css(eau[0])); g.addColorStop(1, css(eau[1])); c.fillStyle = g; c.fillRect(0, ligne, l, h);
      const bx = ((t * 5 + l * 0.12) % (l + 160)) - 80, by = ligne + 9 + Math.sin(t * 0.7) * 1.5; // un voilier
      c.save(); c.translate(bx, by); c.rotate(Math.sin(t * 0.7 + 1) * 0.035); c.fillStyle = css(sombre ? [0.86, 0.03, 70] : [0.99, 0.01, 85]);
      c.beginPath(); c.moveTo(1, -5); c.lineTo(1, -46); c.quadraticCurveTo(22, -20, 21, -5); c.fill(); c.beginPath(); c.moveTo(-2, -5); c.lineTo(-2, -38); c.quadraticCurveTo(-9, -18, -15, -5); c.fill();
      c.fillStyle = css(sombre ? [0.34, 0.06, 35] : [0.5, 0.09, 35]); c.beginPath(); c.moveTo(-20, -3); c.lineTo(25, -3); c.quadraticCurveTo(19, 7, 11, 7); c.lineTo(-13, 7); c.fill(); c.restore();
      for (let n = 0; n < 5; n++) { // les vagues, de plus en plus proches
        const p = n / 4, y0 = ligne + (h - ligne) * (0.2 + 0.185 * n), a = 3 + 7 * p, v = (x) => y0 + a * Math.sin(x / (70 + 60 * p) + t * (0.5 + 0.12 * n) * (n % 2 ? 1 : -1) + n * 2) + a * 0.5 * Math.sin(x / (31 + 22 * p) - t * 0.6 + n);
        c.fillStyle = css(melange(eau[0], eau[1], 0.25 + 0.75 * p), 0.72); c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= l + 10; x += 10) c.lineTo(x, v(x)); c.lineTo(l + 10, h); c.fill();
        c.strokeStyle = css([sombre ? 0.75 : 0.99, 0.03, 210], sombre ? 0.16 : 0.5); c.lineWidth = 1 + p; c.beginPath(); for (let x = 0; x <= l + 10; x += 10) c.lineTo(x, v(x)); c.stroke();
      }
      for (let i = 0; i < 46; i++) { // le reflet
        const p = i / 46, y = ligne + 3 + p ** 1.5 * (h - ligne), w = (10 + 95 * p) * (0.55 + 0.45 * Math.sin(t * 1.3 + i * 2.1)), x = ax + Math.sin(t * 0.8 + i * 1.7) * (3 + 16 * p);
        c.fillStyle = css(estNuit() ? [0.92, 0.03, 90] : [sombre ? 0.82 : 0.98, 0.09, 78], (sombre ? 0.34 : 0.6) * (1 - p * 0.75)); c.beginPath(); c.ellipse(x, y, Math.max(1, w), 0.9 + 2 * p, 0, 0, TAU); c.fill();
      }
    },
    neige() {
      const [haut, bas] = ciel(), dx = douce[0] - 0.5;
      degrade(haut, bas, h * 0.62);
      astre();
      const ombre = sombre ? [0.3, 0.045, 265] : [0.78, 0.045, 255], blanc = sombre ? [0.62, 0.03, 260] : [0.985, 0.008, 250];
      for (let n = 0; n < 2; n++) { // deux chaînes de sommets
        const base = h * (0.74 + n * 0.08), pas = l / (4 - n), dec = -dx * (10 + 14 * n), brume = n ? 0.1 : 0.45;
        for (let i = -1; i < 6 - n; i++) {
          const x = (i + 0.5 + (hasard(i + 9 * n + 3) - 0.5) * 0.5) * pas + dec, s = h * (0.17 + 0.13 * hasard(i + 5 * n + 20)), w = pas * 0.72, y = base - s;
          c.fillStyle = css(melange(ombre, bas, brume)); c.beginPath(); c.moveTo(x - w, base + h * 0.16); c.lineTo(x, y); c.lineTo(x + w, base + h * 0.16); c.fill();
          c.fillStyle = css(melange(blanc, bas, brume)); c.beginPath(); c.moveTo(x, y); // la face éclairée, dentelée
          for (let k = 1; k <= 5; k++) c.lineTo(x - w * 0.17 * k, y + (s + h * 0.16) * 0.17 * k); for (let k = 5; k >= 1; k--) c.lineTo(x - w * (0.17 * k - 0.1 - 0.12 * hasard(k + i * 7 + n)), y + (s + h * 0.16) * 0.17 * (k - 0.35)); c.fill();
        }
      }
      for (let n = 0; n < 3; n++) { // la neige au sol et ses sapins
        const base = h * (0.8 + 0.07 * n), glisse = -dx * (30 + 25 * n) + n * 300, sol = (x) => base - h * 0.022 * Math.sin((x + glisse) / (240 - 30 * n) + n * 2), coul = melange(sombre ? [0.42, 0.035, 265] : [0.93, 0.02, 250], sombre ? [0.3, 0.035, 268] : [0.985, 0.006, 250], n / 2);
        c.fillStyle = css(coul); c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= l + 10; x += 10) c.lineTo(x, sol(x)); c.lineTo(l + 10, h); c.fill();
        const pas = 44 + 16 * n;
        for (let i = Math.floor((glisse - 60) / pas); i * pas - glisse < l + 60; i++) {
          if (bruit(i * 0.23 + n * 5, n + 3) < 0.55) continue;
          const x = i * pas - glisse + hasard(i + n * 51) * pas, s = (24 + 16 * hasard(i * 3 + n)) * (0.7 + 0.45 * n), y = sol(x) + 4;
          for (const [a, b, w] of [[0, 0.5, 0.31], [0.27, 0.76, 0.24], [0.52, 1.04, 0.16]]) {
            c.fillStyle = css(sombre ? [0.2, 0.04, 200] : [0.5, 0.06, 185]); c.beginPath(); c.moveTo(x - s * w, y - s * a); c.lineTo(x, y - s * b); c.lineTo(x + s * w, y - s * a); c.fill();
            c.fillStyle = css(sombre ? [0.62, 0.025, 260] : [0.99, 0.005, 250]); c.beginPath(); c.moveTo(x - s * w * 0.62, y - s * (a + (b - a) * 0.38)); c.lineTo(x, y - s * b); c.lineTo(x + s * w * 0.62, y - s * (a + (b - a) * 0.38)); c.lineTo(x + s * w * 0.2, y - s * (a + (b - a) * 0.52)); c.lineTo(x - s * w * 0.15, y - s * (a + (b - a) * 0.36)); c.fill();
          }
        }
      }
      for (let i = 0; i < 170; i++) { // les flocons
        const p = hasard(i + 5), v = 14 + 34 * p, y = (hasard(i + 70) * h + t * v) % (h + 20) - 10, x = ((hasard(i + 170) * l + Math.sin(t * (0.3 + p * 0.5) + i) * 22 + t * 5 - dx * 40 * p) % (l + 20) + l + 20) % (l + 20) - 10;
        c.fillStyle = css(sombre ? [0.96, 0.01, 250] : [1, 0, 0], 0.3 + 0.55 * p); c.beginPath(); c.arc(x, y, 0.8 + 2.2 * p * p, 0, TAU); c.fill();
      }
    },
    foret() {
      const [haut, bas, devant] = ciel(), dx = douce[0] - 0.5, nuit = estNuit(), vert = melange(devant, sombre ? [0.2, 0.05, 165] : [0.55, 0.08, 155], 0.6);
      degrade(haut, bas, h * 0.8);
      halo(l * 0.7, h * 0.3, h * 0.7, nuit ? [0.85, 0.04, 250] : [0.93, 0.1, 85], sombre ? 0.2 : 0.6);
      for (let n = 0; n < 4; n++) { // les arbres, la brume entre chaque plan
        const p = n / 3, pas = 52 + 38 * n, glisse = -dx * (12 + 55 * p) + n * 211, base = h * (0.77 + 0.09 * n), coul = melange(bas, vert, 0.3 + 0.7 * p);
        c.fillStyle = css(coul);
        for (let i = Math.floor((glisse - 200) / pas); i * pas - glisse < l + 200; i++) {
          const x = i * pas - glisse + hasard(i + n * 31) * pas * 0.7, bord = Math.abs(x / l - 0.5) * 2, s = h * (0.17 + 0.09 * hasard(i * 5 + n)) * (0.75 + 0.45 * p) * (0.72 + 0.6 * bord), y = base + h * 0.03 * Math.sin(i), vent = Math.sin(t * 0.7 + i * 0.8) * s * 0.012;
          c.beginPath(); c.moveTo(x - s * 0.018, y + 30); c.lineTo(x + vent, y - s); c.lineTo(x + s * 0.018, y + 30);
          for (let k = 0; k < 7; k++) { const a = k / 7, w = s * (0.2 - 0.17 * a), yy = y - s * (0.06 + 0.86 * a); c.moveTo(x - w, yy + s * 0.045); c.lineTo(x + vent * a, yy - s * 0.15); c.lineTo(x + w, yy + s * 0.045); c.quadraticCurveTo(x, yy - s * 0.01, x - w, yy + s * 0.045); }
          c.fill();
        }
        const sol = c.createLinearGradient(0, base - h * 0.05, 0, base + h * 0.07); sol.addColorStop(0, css(coul, 0)); sol.addColorStop(1, css(coul)); c.fillStyle = sol; c.fillRect(0, base - h * 0.05, l, h);
        if (n < 3) for (let i = 0; i < 4; i++) { const w = l * 0.4, x = ((hasard(i + n * 9) * 1.6 * l + t * (5 + 3 * n)) % (l + 2 * w)) - w; c.save(); c.translate(x, base + 6); c.scale(1, 0.13); halo(0, 0, w, melange(bas, [sombre ? 0.5 : 0.99, 0.02, 200], 0.4), sombre ? 0.4 : 0.8); c.restore(); }
      }
      if (sombre) for (let i = 0; i < 26; i++) { // des lucioles
        const x = (hasard(i + 300) + 0.05 * Math.sin(t * 0.23 + i * 2)) * l, y = h * (0.6 + 0.36 * hasard(i + 330)) + Math.sin(t * 0.5 + i) * 16, a = Math.max(0, Math.sin(t * (0.7 + hasard(i) * 0.8) + i * 3)); halo(x, y, 15, [0.88, 0.16, 105], a * 0.75); c.fillStyle = css([0.95, 0.13, 105], a); c.beginPath(); c.arc(x, y, 1.5, 0, TAU); c.fill();
      } else for (let i = 0; i < 9; i++) { // le jour, un vol d'oiseaux
        const x = ((t * 17 + l * 0.2) % (l + 500)) - 60 - Math.abs(i - 4) * 24, y = h * 0.13 + (i - 4) * 9 + Math.sin(t * 0.6) * 9, b = Math.sin(t * 5 + i) * 4; c.strokeStyle = css([0.42, 0.04, 230], 0.75); c.lineWidth = 1.6; c.beginPath(); c.moveTo(x - 8, y - b); c.quadraticCurveTo(x - 3, y - 3, x, y); c.quadraticCurveTo(x + 3, y - 3, x + 8, y - b); c.stroke();
      }
    },
    aurore() {
      const haut = sombre ? [0.13, 0.04, 270] : [0.9, 0.04, 275], bas = sombre ? [0.25, 0.055, 235] : [0.95, 0.04, 190], ligne = h * 0.74, dx = douce[0] - 0.5; degrade(haut, bas, ligne);
      if (sombre) etoiles(1);
      // Les voiles sont flous : dessinés en petit, une image sur deux, ils coûtent dix fois moins.
      const vl = Math.ceil(l / 8), vh = Math.ceil(h / 4), cle = [sombre, vl, vh].join();
      if (voiles.cle !== cle || voiles.n++ % 2) {
        if (voiles.cle !== cle) { [voiles.toile.width, voiles.toile.height] = [vl, vh]; voiles.cle = cle; }
        const v = voiles.toile.getContext("2d"); v.clearRect(0, 0, vl, vh);
        for (let n = 0; n < 3; n++) for (let x = 0; x < vl; x++) {
          const u = x / vl, y = vh * (0.45 + 0.05 * n + 0.075 * Math.sin(u * (3.2 + n) + t * 0.13 + n * 2) + 0.03 * Math.sin(u * 9 - t * 0.2 + n)), H = vh * (0.19 + 0.2 * bruit(u * 4 - t * 0.08, n + 6));
          const coul = melange([0.8, 0.15, 160], [sombre ? 0.65 : 0.78, 0.14, 305], borne(n * 0.35 + 0.3 * Math.sin(u * 4 + t * 0.1))), a = (0.25 + 0.75 * bruit(u * 7 + t * 0.16 + n * 20, t * 0.09)) * (sombre ? 0.36 : 0.4), g = v.createLinearGradient(0, y - H, 0, y + 3);
          g.addColorStop(0, css([coul[0], coul[1], coul[2] + 30], 0)); g.addColorStop(0.7, css(coul, a * 0.6)); g.addColorStop(0.93, css(coul, a)); g.addColorStop(1, css(coul, 0)); v.fillStyle = g; v.fillRect(x, y - H, 1, H + 3);
        }
      }
      c.drawImage(voiles.toile, 0, 0, l, h);
      const mont = (sens) => { c.beginPath(); c.moveTo(0, ligne); for (let x = 0; x <= l + 8; x += 8) { const q = x - dx * 14; c.lineTo(x, ligne - sens * h * (0.035 + 0.13 * bruit(q / 190 + 3, 2) * (0.35 + 1.1 * Math.abs(x / l - 0.5)) + 0.025 * bruit(q / 38, 7))); } c.lineTo(l + 8, ligne); c.fill(); };
      const roche = sombre ? [0.17, 0.035, 250] : [0.7, 0.05, 235]; c.fillStyle = css(roche); mont(1);
      const g = c.createLinearGradient(0, ligne, 0, h); g.addColorStop(0, css(melange(bas, roche, 0.35))); g.addColorStop(1, css(sombre ? [0.12, 0.035, 262] : [0.84, 0.05, 235])); c.fillStyle = g; c.fillRect(0, ligne, l, h); // le lac
      c.save(); c.beginPath(); c.rect(0, ligne, l, h - ligne); c.clip(); c.save(); c.translate(0, ligne * 1.55); c.scale(1, -0.62); c.globalAlpha = 0.55; c.drawImage(voiles.toile, 0, 0, l, h); c.restore(); c.fillStyle = css(roche, 0.6); mont(-0.6); c.restore();
      for (let i = 0; i < 40; i++) { const p = hasard(i + 11), y = ligne + 4 + p * (h - ligne), x = hasard(i + 60) * l + Math.sin(t * 0.3 + i) * 10; c.fillStyle = css([sombre ? 0.8 : 0.99, 0.05, 180], 0.05 + 0.13 * Math.max(0, Math.sin(t * 0.8 + i))); c.fillRect(x, y, 30 + 90 * p, 1.3); }
    },
    recif() {
      const haut = sombre ? [0.28, 0.06, 220] : [0.93, 0.045, 195], bas = sombre ? [0.12, 0.045, 255] : [0.8, 0.075, 220]; degrade(haut, bas); const dx = douce[0] - 0.5;
      for (let i = 0; i < 7; i++) { // la lumière de la surface
        const x = l * (0.08 + 0.14 * i) + Math.sin(t * 0.12 + i * 2) * 50, w = 28 + 50 * hasard(i + 2), a = (sombre ? 0.1 : 0.34) * (0.5 + 0.5 * Math.sin(t * 0.3 + i * 1.9)), g = c.createLinearGradient(0, 0, 0, h * 0.85);
        g.addColorStop(0, css([sombre ? 0.85 : 1, 0.05, 195], a)); g.addColorStop(1, css([0.9, 0.05, 195], 0)); c.fillStyle = g; c.beginPath(); c.moveTo(x - w, 0); c.lineTo(x + w, 0); c.lineTo(x + w * 2.4 - 130, h * 0.85); c.lineTo(x - w * 2.4 - 130, h * 0.85); c.fill();
      }
      for (let n = 0; n < 3; n++) { // le fond, ses algues et ses coraux
        const p = n / 2, base = h * (0.84 + 0.055 * n), sol = (x) => base - h * 0.035 * Math.sin(x / (210 - 30 * n) + n * 2.3 - dx * n * 0.3) - h * 0.012 * Math.sin(x / 67 + n), coul = melange(bas, sombre ? [0.2, 0.045, 245] : [0.63, 0.075, 225], 0.35 + 0.65 * p);
        for (let i = 0; i < 26; i++) {
          const u = hasard(i + n * 40 + 500), x = l * (i % 2 ? 1 - 0.36 * u * u : 0.36 * u * u) - dx * 30 * p, y = sol(x) + 8, s = h * (0.07 + 0.12 * hasard(i + n * 17)) * (0.6 + 0.5 * p), genre = (i + n) % 3, vif = melange(coul, [[sombre ? 0.55 : 0.74, 0.13, 25], [sombre ? 0.5 : 0.7, 0.1, 165], [sombre ? 0.55 : 0.74, 0.12, 320]][genre], 0.3 + 0.5 * p);
          c.strokeStyle = css(vif); c.lineCap = "round";
          if (genre === 1) for (let k = -2; k <= 2; k++) { c.lineWidth = 3 + 2 * p; c.beginPath(); c.moveTo(x + k * 6, y); const q = Math.sin(t * 0.8 + i + k * 0.5) * s * 0.14; c.bezierCurveTo(x + k * 6 + q, y - s * 0.4, x + k * 9 - q, y - s * 0.7, x + k * 9 + q * 1.4, y - s * (1.05 - 0.1 * Math.abs(k))); c.stroke(); }
          else { const branche = (x, y, a, s, k) => { const X = x + Math.cos(a) * s, Y = y + Math.sin(a) * s; c.lineWidth = 1.5 + k * 1.7; c.beginPath(); c.moveTo(x, y); c.lineTo(X, Y); c.stroke(); if (k) for (const d of [-0.45, 0.4]) branche(X, Y, a + d + 0.02 * Math.sin(t * 0.6 + i), s * 0.74, k - 1); }; branche(x, y, -Math.PI / 2, s * 0.32, 3); }
        }
        c.fillStyle = css(coul); c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= l + 10; x += 10) c.lineTo(x, sol(x)); c.lineTo(l + 10, h); c.fill();
      }
      for (let b = 0; b < 3; b++) for (let i = 0; i < 9; i++) { // trois bancs de poissons
        const sens = b % 2 ? -1 : 1, v = 16 + 7 * b, k = (t * v + b * l * 0.45 + (i + 0.5 * hasard(i + b * 20)) * [38, 52, 27][b]) % (l + 420) - 210, x = sens > 0 ? k : l - k, y = h * [0.6, 0.73, 0.5][b] + (hasard(i + b * 33) - 0.5) * h * 0.13 + Math.sin(t * 0.7 + i) * 6, s = [9, 13, 6][b], q = Math.sin(t * 6 + i * 2) * 0.35;
        c.save(); c.translate(x, y); c.scale(sens, 1); c.fillStyle = css([[sombre ? 0.75 : 0.72, 0.14, 60], [sombre ? 0.68 : 0.7, 0.13, 25], [sombre ? 0.72 : 0.6, 0.08, 215]][b]);
        c.beginPath(); c.ellipse(0, 0, s, s * 0.5, 0, 0, TAU); c.fill(); c.beginPath(); c.moveTo(-s * 0.75, 0); c.lineTo(-s * 1.65, -s * (0.5 + q * 0.4)); c.lineTo(-s * 1.4, 0); c.lineTo(-s * 1.65, s * (0.5 - q * 0.4)); c.fill();
        c.fillStyle = css([0.18, 0.03, 250]); c.beginPath(); c.arc(s * 0.55, -s * 0.1, s * 0.1, 0, TAU); c.fill(); c.restore();
      }
      for (let i = 0; i < 26; i++) { const v = 18 + 22 * hasard(i), y = h * 1.02 - (t * v + hasard(i + 8) * h) % (h * 1.05), x = l * (i % 2 ? 0.86 : 0.13) + (hasard(Math.floor(i / 2) + 90) - 0.5) * l * 0.13 + Math.sin(t * 1.1 + i) * 7; c.strokeStyle = css([sombre ? 0.85 : 1, 0.03, 200], 0.55); c.lineWidth = 1.1; c.beginPath(); c.arc(x, y, 1.5 + 4 * hasard(i + 44), 0, TAU); c.stroke(); }
    },
  };
  let gouttes = [];
  function dessiner() { c.setTransform(toile.width / l, 0, 0, toile.width / l, 0, 0); c.clearRect(0, 0, l, h); scenes[scene](); }
  // 30 images par seconde au plus, et aucune quand l'accueil n'est pas affiché.
  function image(maintenant) {
    boucle = 0;
    if (!anime || !toile.offsetWidth) return;
    boucle = requestAnimationFrame(image);
    if (maintenant - avant < 31) return;
    t += Math.min(0.1, (maintenant - avant) / 1000); avant = maintenant; images++;
    douce = douce.map((v, i) => v + (pointe[i] - v) * 0.05); dessiner();
  }
  const relancer = () => { if (!boucle) boucle = requestAnimationFrame(image); };
  new ResizeObserver(() => {
    const r = toile.getBoundingClientRect();
    if (!r.width || !r.height) return;
    [l, h] = [r.width, r.height];
    const d = Math.min(1.5, devicePixelRatio);
    toile.width = l * d; toile.height = h * d;
    dessiner(); relancer(); toile.dispatchEvent(new Event("taille"));
  }).observe(toile);
  addEventListener("pointermove", (e) => { pointe = [e.clientX / innerWidth, e.clientY / innerHeight]; });
  // Sur l'étang, un clic dans l'eau fait des ronds.
  toile.addEventListener("pointerdown", (e) => { const r = toile.getBoundingClientRect(); if (scene === "etang") gouttes.push([e.clientX - r.left, e.clientY - r.top, t]); });
  t = 40;
  return {
    noms: Object.keys(scenes),
    regler(r) {
      ({ scene, sombre, heure, anime } = { scene, sombre, heure, anime, ...r });
      if (l) { dessiner(); relancer(); }
    },
    get images() { return images; },
    get scene() { return scene; },
    /** Dessine cette scène en petit dans `v`. Rend faux si l'accueil n'a pas encore de taille. */
    vignette(nom, v) {
      if (!l) return false;
      const avant = scene, k = Math.min(toile.width / v.width, toile.height / v.height), [w, q] = [v.width * k, v.height * k];
      scene = nom; dessiner();
      v.getContext("2d").drawImage(toile, (toile.width - w) / 2, toile.height - q, w, q, 0, 0, v.width, v.height);
      scene = avant; dessiner();
      return true;
    },
  };
})();
