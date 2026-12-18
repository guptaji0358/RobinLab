/* ------------------------------------------------------------------
   companion-nav.js — swaps <main> between registered pages (W2).

   Only a plain left-click on a same-origin link to a route in ROUTES
   is intercepted. Anything else, and any failure, is a normal full
   navigation, so the site is never left half-swapped.

   A swap: fetch the target HTML, check it has a <main> and only
   external scripts, load the target's page script plus any shared
   script it needs that is not loaded yet, replace <main> and <title>,
   push history, then RLPage.swap(name) to run the page's init.
------------------------------------------------------------------- */
(function () {
  'use strict';

  if (!window.RLPage || !window.fetch || !window.DOMParser || !window.history) return;

  // pathname -> { page: RLPage name, script: the page's own script }
  var ROUTES = {
    '/': { page: 'home', script: 'js/main.js' },
    '/index.html': { page: 'home', script: 'js/main.js' },
    '/music': { page: 'music', script: 'js/music.js' },
    '/music.html': { page: 'music', script: 'js/music.js' },
    '/skills': { page: 'skills', script: 'js/skills.js' },
    '/skills.html': { page: 'skills', script: 'js/skills.js' }
  };

  var busy = false;

  function normPath(pathname) {
    return pathname.replace(/\/+$/, '') || '/';
  }

  function routeFor(url) {
    return Object.prototype.hasOwnProperty.call(ROUTES, normPath(url.pathname))
      ? ROUTES[normPath(url.pathname)] : null;
  }

  // Exported for tests: is this click one the nav may take over?
  function shouldIntercept(e, a, here) {
    if (e.defaultPrevented || e.button !== 0) return false;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
    if (!a || !a.getAttribute('href')) return false;
    if (a.target && a.target !== '_self') return false;
    if (a.hasAttribute('download')) return false;
    var url = new URL(a.href, here);
    if (url.origin !== here.origin) return false;
    if (url.hash && url.pathname === here.pathname && url.search === here.search) return false;
    return !!routeFor(url);
  }

  // Load each external script of the target that the current page lacks,
  // in order. Resolves false if the target has an inline script (unsupported).
  function loadMissingScripts(doc, base) {
    var have = {};
    Array.prototype.forEach.call(document.scripts, function (s) {
      if (s.src) have[new URL(s.src, location.href).pathname] = true;
    });
    // Inline code already applied on this page (e.g. the boot-curtain snippet
    // every page carries) is skipped. Any other new inline code is unsupported.
    var seenInline = {};
    Array.prototype.forEach.call(document.scripts, function (s) {
      if (!s.src) seenInline[s.textContent.trim()] = true;
    });
    var wanted = Array.prototype.slice.call(doc.scripts);
    for (var i = 0; i < wanted.length; i++) {
      var type = (wanted[i].getAttribute('type') || 'text/javascript').toLowerCase();
      var runnable = type === 'text/javascript' || type === 'module' || type === 'application/javascript';
      var code = wanted[i].textContent.trim();
      // Data blocks (JSON-LD, etc.) do not run, so they do not block the swap.
      if (runnable && !wanted[i].getAttribute('src') && code && !seenInline[code]) {
        return Promise.resolve(false);
      }
    }
    var missing = wanted.filter(function (s) {
      var src = s.getAttribute('src');
      return src && !have[new URL(src, base).pathname];
    }).map(function (s) { return new URL(s.getAttribute('src'), base).href; });
    return missing.reduce(function (chain, src) {
      return chain.then(function (ok) {
        if (!ok) return false;
        return new Promise(function (resolve, reject) {
          var s = document.createElement('script');
          s.src = src;
          s.onload = function () { resolve(true); };
          s.onerror = function () { reject(new Error('script failed: ' + src)); };
          document.body.appendChild(s);
        });
      });
    }, Promise.resolve(true));
  }

  function fullNavigation(href) { location.href = href; }

  // Swap the page to `url`. push: add a history entry (false on popstate).
  function swapTo(url, push) {
    var route = routeFor(url);
    if (!route || busy) return fullNavigation(url.href);
    busy = true;
    RLPage.hold(true);
    fetch(url.href, { headers: { Accept: 'text/html' } })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var incoming = doc.querySelector('main');
        if (!incoming) throw new Error('no <main> in target');
        return loadMissingScripts(doc, url.href).then(function (ok) {
          if (!ok) throw new Error('inline script in target');
          return { main: incoming, title: doc.title };
        });
      })
      .then(function (next) {
        // Continuity (W3): remember where the companion is before the content changes.
        if (window.RLCompanion && RLCompanion.saveState) RLCompanion.saveState();
        var current = document.querySelector('main');
        if (!current) throw new Error('no <main> here');
        current.replaceWith(document.importNode(next.main, true));
        if (next.title) document.title = next.title;
        if (push) history.pushState({ rl: route.page }, '', url.href);
        RLPage.hold(false);
        document.documentElement.setAttribute('data-rl-swap', '1');
        try { RLPage.swap(route.page); } finally {
          document.documentElement.removeAttribute('data-rl-swap');
        }
        // A link with a #hash (e.g. /#about) lands on that section, as a full load would.
        var target = url.hash ? document.getElementById(decodeURIComponent(url.hash.slice(1))) : null;
        // instant: the site-wide smooth scrolling would slide the new page up from the old offset.
        if (target) target.scrollIntoView({ behavior: 'instant' }); else window.scrollTo({ top: 0, behavior: 'instant' });
        busy = false;
      })
      .catch(function (err) {
        // Nothing was replaced before the failure point, so a full load is safe.
        console.warn('companion-nav: falling back to a full load:', err && err.message);
        RLPage.hold(false);
        busy = false;
        fullNavigation(url.href);
      });
  }

  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!shouldIntercept(e, a, location)) return;
    e.preventDefault();
    swapTo(new URL(a.href, location.href), true);
  });

  window.addEventListener('popstate', function () {
    var url = new URL(location.href);
    if (!routeFor(url)) return fullNavigation(url.href);
    swapTo(url, false);
  });

  // Mark the first entry so back/forward can tell it apart.
  var here = routeFor(new URL(location.href));
  if (here) history.replaceState({ rl: here.page }, '', location.href);

  window.RLNav = { shouldIntercept: shouldIntercept, routeFor: routeFor };
})();
