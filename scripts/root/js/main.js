/* Home page init. Registered with RLPage (page-hooks.js) so companion-nav.js
   can run it again after it swaps <main> in. */
RLPage.register("home", function () {
  var year = document.getElementById("year");
  if (year) year.textContent = new Date().getFullYear();

  /* Project cards: spotlight follows the pointer. Listeners sit on the
     cards, which live inside <main>, so a swap removes them with the cards. */
  document.querySelectorAll('.project-card').forEach(function (card) {
    card.addEventListener('pointermove', function (e) {
      var r = card.getBoundingClientRect();
      card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      card.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  });

  /* On a swap into home, <main> is fresh markup: load the project cards
     again and re-run the safe fx effects. On first load projects.js and
     fx.js already did this. */
  if (document.documentElement.getAttribute("data-rl-swap") === "1") {
    if (window.RobinLabProjects) RobinLabProjects.loadProjects();
    if (window.RLFx) RLFx.rebind();
  }
  // Leaving home: undo the content effects (timers, observers, globe, window listeners).
  return function () { if (window.RLFx) RLFx.teardown(); };
});
