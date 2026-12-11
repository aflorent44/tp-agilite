// Écrans et navigation : accueil (US-01), fin de partie (US-04 affichage), rejouer (US-05).
(function () {
  window.BR = window.BR || {};
  var BR = window.BR;

  var SCREEN_IDS = ["screen-home", "screen-game", "screen-end"];

  // Affiche l'écran demandé et masque les autres.
  function show(id) {
    if (SCREEN_IDS.indexOf(id) === -1) {
      console.warn("[BR.screens] Écran inconnu : " + id);
      return;
    }
    SCREEN_IDS.forEach(function (screenId) {
      var el = document.getElementById(screenId);
      if (el) {
        el.classList.toggle("is-active", screenId === id);
      }
    });
  }

  // Lance une partie, sans planter si le moteur n'est pas encore là.
  function startGame() {
    show("screen-game");
    if (BR.game && typeof BR.game.start === "function") {
      BR.game.start();
    } else {
      console.warn(
        "[BR.screens] BR.game.start() est introuvable : le moteur (js/game.js) n'est pas encore prêt.",
      );
    }
  }

  // Appelée par le moteur en fin de partie.
  // result = { victory: boolean, remaining: number, answers: [{ notion, correct }] }
  function onGameEnd(result) {
    result = result || {};
    var answers = Array.isArray(result.answers) ? result.answers : [];
    var correctCount = answers.filter(function (a) {
      return a && a.correct;
    }).length;
    var remaining = Number(result.remaining);
    if (!isFinite(remaining)) remaining = 0;

    var title = document.getElementById("end-title");
    title.textContent = result.victory ? "Sprint réussi" : "Sprint raté";
    title.classList.toggle("is-victory", !!result.victory);
    title.classList.toggle("is-defeat", !result.victory);

    document.getElementById("end-remaining").textContent =
      Math.max(0, Math.round(remaining)) + " pts";
    document.getElementById("end-score").textContent =
      correctCount + " / " + answers.length;

    show("screen-end");
  }

  BR.screens = { show: show };
  BR.onGameEnd = onGameEnd;

  document.addEventListener("DOMContentLoaded", function () {
    document.getElementById("btn-start").addEventListener("click", startGame);
    document.getElementById("btn-replay").addEventListener("click", startGame);
  });
})();
