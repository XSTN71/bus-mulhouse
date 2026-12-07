"use strict";
// Droit d'opposition à la mesure d'audience (mentions-legales.html#mesure-audience).
// Umami ne compte plus un navigateur tant que la clé « umami.disabled » existe dans son
// stockage local (documentation Umami, « Exclude my own visits »). Même origine pour la
// vitrine et la carte : un seul clic vaut pour tout le site.
(() => {
  const CLE = "umami.disabled";
  const bouton = document.getElementById("opposition");
  const etat = document.getElementById("opposition-etat");
  if (!bouton || !etat) return;

  const exclu = () => {
    try { return localStorage.getItem(CLE) !== null; } catch { return false; }
  };

  const afficher = () => {
    const oui = exclu();
    bouton.textContent = oui ? "Compter de nouveau mes visites" : "Ne plus compter mes visites";
    etat.textContent = oui
      ? "Vos visites ne sont plus comptées sur ce navigateur."
      : "Vos visites sont comptées, sans cookie.";
  };

  bouton.addEventListener("click", () => {
    try {
      if (exclu()) localStorage.removeItem(CLE);
      else localStorage.setItem(CLE, "1");
    } catch {
      etat.textContent = "Ce navigateur refuse le stockage local : bloquez les traceurs pour ne pas être compté.";
      return;
    }
    afficher();
  });

  bouton.hidden = false;
  afficher();
})();
