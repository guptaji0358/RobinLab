/* ------------------------------------------------------------------
   page-hooks.js — per-page init registry for companion-nav.js (W2).

   A page script calls RLPage.register(name, init). init runs at once
   (the first load). init may return a cleanup function that removes
   every document/window listener and timer it added. companion-nav.js
   calls RLPage.swap(name) after it has replaced <main>: the previous
   page's cleanup runs, then the new page's init runs again.

   A page that never registers is simply not swapped in: the nav falls
   back to a normal full load for it.
------------------------------------------------------------------- */
(function () {
  'use strict';

  var pages = {};
  var active = null;   // { name, cleanup }

  function run(name) {
    var page = pages[name];
    if (!page) return false;
    if (active && typeof active.cleanup === 'function') {
      try { active.cleanup(); } catch (e) { console.warn('page cleanup failed', e); }
    }
    var cleanup = null;
    try { cleanup = page.init(); } catch (e) { console.warn('page init failed', e); }
    active = { name: name, cleanup: cleanup };
    return true;
  }

  var holding = false;  // companion-nav.js sets this while it loads a target's scripts

  window.RLPage = {
    register: function (name, init) {
      pages[name] = { init: init };
      // First load: the registering script runs its own init. While a swap
      // is loading scripts, only store it; the swap runs init after <main>
      // has been replaced.
      if (!holding && (!active || active.name !== name)) run(name);
    },
    hold: function (on) { holding = !!on; },
    swap: run,
    has: function (name) { return !!pages[name]; },
    active: function () { return active && active.name; }
  };
})();
