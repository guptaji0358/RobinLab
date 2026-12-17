/* RobinLab "living lab" — animation engine shared by every page.
   No dependencies. Every module is independent and fails soft: if one throws,
   the rest still run and the page stays readable. */
(function () {
  'use strict';

  var d = document, root = d.documentElement;
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = matchMedia('(hover: hover) and (pointer: fine)').matches;

  function $(s, c) { return (c || d).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function safe(fn) { try { fn(); } catch (e) { if (window.console) console.warn('[fx]', e); } }

  /* Content effects (hero, globe, marquee, showcase, scroll, reveal) can run
     again on a swapped-in <main> (companion-nav.js). Everything they add to
     window/document/timers is recorded here so teardown() can undo it first. */
  var undo = [];
  function track(fn) { undo.push(fn); }
  function listen(t, ev, fn, opt) { t.addEventListener(ev, fn, opt); track(function () { t.removeEventListener(ev, fn, opt); }); }
  function teardown() {
    var list = undo.splice(0);
    for (var i = list.length - 1; i >= 0; i--) safe(list[i]);
  }

  var lite = matchMedia('(pointer: coarse), (max-width: 900px)').matches; // phones, tablets, small windows
  var low = (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4;
  var BG_FPS = low ? 20 : lite ? 24 : 30; // a dim backdrop does not need 60 frames a second

  /* Low-effects mode (html.rl-lowfx, styled in css/perf.css): on for weak hardware, or once this
     browser is seen dropping frames. ?fx=low and ?fx=full force it either way for the session. */
  function lowFx() {
    var saved = null, forced = /[?&]fx=(low|full)\b/.exec(location.search);
    try {
      if (forced) sessionStorage.setItem('rl-fx', forced[1]);
      saved = sessionStorage.getItem('rl-fx');
    } catch (e) {}
    if (forced) saved = forced[1];
    if (saved === 'full') return;
    function on() {
      root.classList.add('rl-lowfx');
      try { sessionStorage.setItem('rl-fx', 'low'); } catch (e) {}
    }
    if (saved === 'low' || low) return on();
    if (reduce) return;
    var slow = 0;
    function probe() {
      if (d.hidden) return setTimeout(probe, 3000);
      var n = 0, t0 = performance.now(), hid = false;
      (function f(now) {
        hid = hid || d.hidden;
        n++;
        if (now - t0 < 2000) return requestAnimationFrame(f);
        if (hid) return setTimeout(probe, 3000); // a hidden tab says nothing about the device
        if (n / ((now - t0) / 1000) >= 40) { slow = 0; return; }
        if (++slow >= 2) return on(); // two slow windows in a row, so one busy moment does not count
        setTimeout(probe, 1500);
      })(t0);
    }
    var start = function () { setTimeout(probe, 2500); };
    if (d.readyState === 'complete') start(); else addEventListener('load', start);
  }
  safe(lowFx);

  var scrolledAt = -1e9;
  addEventListener('scroll', function () { scrolledAt = performance.now(); }, { passive: true });
  /* On small devices the backdrop holds its last frame while the page scrolls. */
  function scrolling() { return (lite || root.classList.contains('rl-lowfx')) && performance.now() - scrolledAt < 160; }

  /* Android shows/hides its URL bar while scrolling, firing resize each time. Rebuilding
     full-screen canvases for that causes jank, so only react to real size changes. */
  function onResize(fn) {
    var w = innerWidth, h = innerHeight;
    addEventListener('resize', function () {
      if (!fine && innerWidth === w && Math.abs(innerHeight - h) < 160) return;
      w = innerWidth; h = innerHeight; fn();
    });
  }

  var mouse = { x: innerWidth / 2, y: innerHeight / 2, seen: false };
  var scroll = { y: scrollY, vel: 0 };

  /* ------------------------------------------------------------------ boot */
  function boot(done) {
    var el = $('.fx-loader');
    if (!el || !root.classList.contains('fx-booting')) {
      if (el) el.remove();
      root.classList.remove('fx-booting');
      return done();
    }
    var log = $('.fx-boot-log', el), bar = $('.fx-boot-bar i', el), pct = $('.fx-boot-pct', el);
    var lines = [
      '> <b>RobinLab</b> OS  v' + new Date().getFullYear() + '.1',
      '> mounting projects ........ ok',
      '> loading imagination ...... ok',
      '> compiling personality .... ok',
      '> hello, visitor. welcome.'
    ];
    var i = 0, finished = false;

    function finish() {
      if (finished) return;
      finished = true;
      try { sessionStorage.setItem('fx-boot', '1'); } catch (e) {}
      bar.style.width = '100%'; pct.textContent = '100%';
      el.classList.add('open');
      setTimeout(done, 380);
      setTimeout(function () { el.remove(); root.classList.remove('fx-booting'); }, 1000);
    }
    function step() {
      if (finished) return;
      if (i >= lines.length) return setTimeout(finish, 280);
      log.innerHTML += (i ? '\n' : '') + lines[i];
      i++;
      var p = Math.round((i / lines.length) * 100);
      bar.style.transition = 'width .22s ease';
      bar.style.width = p + '%';
      pct.textContent = p + '%';
      setTimeout(step, 230 + Math.random() * 120);
    }
    el.addEventListener('click', finish);
    addEventListener('keydown', finish, { once: true });
    setTimeout(finish, 5000);
    step();
  }

  /* --------------------------------------------------- background canvas */
  /* Collection page: random scenes, crossfaded. The scene (type, hue, speed, density,
     sprite images) comes from GET /api/collection/backdrop (Python in dev_server.py,
     mirrored in the Pages Function); if the API is unreachable a local random is used. */
  function sceneBackground(c) {
    var ctx = c.getContext('2d'), W, H, dpr, last = 0, cur = 'sakura', sw = 0;
    var cfg = { scene: 'sakura', hue: 330, speed: 1, density: 1, wallpaper: '' }, items = [];
    var wall = null, LOCAL = ['sakura', 'starfield', 'aurora', 'fireflies'];
    function fetchCfg() {
      var ctl = window.AbortController ? new AbortController() : null, tm = setTimeout(function () { ctl && ctl.abort(); }, 4000);
      return fetch('/api/collection/backdrop?prev=' + cur, ctl ? { signal: ctl.signal } : {})
        .then(function (r) { if (!r.ok) throw 0; return r.json(); })
        .catch(function () {
          var o = LOCAL.filter(function (s) { return s !== cur; });
          return { scene: o[Math.random() * o.length | 0], hue: Math.random() * 360 | 0, speed: .7 + Math.random() * .8, density: .6 + Math.random() * .8, wallpaper: '' };
        })
        .then(function (v) { clearTimeout(tm); return v; });
    }
    function size() {
      dpr = fine ? Math.min(devicePixelRatio || 1, 2) : 1;
      W = innerWidth; H = innerHeight;
      c.width = W * dpr; c.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      items = [];
      var n = Math.round((W < 700 ? 40 : 80) * cfg.density), i;
      for (i = 0; i < n; i++) items.push({ x: Math.random() * W, y: Math.random() * H, z: Math.random(), a: Math.random() * 6.28, r: Math.random() });
    }
    var scenes = {
      sakura: function (dt, t) { // sakura petals
        ctx.clearRect(0, 0, W, H);
        for (var i = 0; i < items.length; i++) {
          var p = items[i], sz = 5 + p.z * 9;
          p.y += (.5 + p.z * 1.1) * dt; p.a += .02 * dt;
          p.x += Math.sin(t / 1400 + p.r * 9) * .6 * dt + .25 * dt;
          if (p.y > H + 20) { p.y = -20; p.x = Math.random() * W; }
          if (p.x > W + 20) p.x = -20;
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.scale(1, .6 + Math.abs(Math.sin(p.a * 1.7)) * .4);
          ctx.fillStyle = 'rgba(255,' + (150 + p.r * 50 | 0) + ',' + (190 + p.r * 40 | 0) + ',' + (.35 + p.z * .45) + ')';
          ctx.beginPath(); ctx.ellipse(0, 0, sz, sz * .55, 0, 0, 6.283); ctx.fill(); ctx.restore();
        }
      },
      starfield: function (dt, t) { // starfield warp drift
        ctx.clearRect(0, 0, W, H);
        var cx = W / 2, cy = H / 2;
        for (var i = 0; i < items.length; i++) {
          var p = items[i];
          p.z += .004 * dt * (1 + p.r);
          if (p.z > 1) { p.z = .02; p.a = Math.random() * 6.28; p.r = Math.random(); }
          var rad = p.z * p.z * Math.hypot(W, H) * .6, x = cx + Math.cos(p.a) * rad, y = cy + Math.sin(p.a) * rad;
          var rad2 = Math.max(0, p.z - .04) * Math.max(0, p.z - .04) * Math.hypot(W, H) * .6;
          ctx.strokeStyle = 'hsla(' + (cfg.hue + p.r * 80 | 0) + ',90%,80%,' + Math.min(1, p.z * 1.4) + ')';
          ctx.lineWidth = .6 + p.z * 1.8;
          ctx.beginPath(); ctx.moveTo(cx + Math.cos(p.a) * rad2, cy + Math.sin(p.a) * rad2); ctx.lineTo(x, y); ctx.stroke();
        }
      },
      aurora: function (dt, t) { // aurora ribbons
        ctx.clearRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
        for (var b = 0; b < 4; b++) {
          var g = ctx.createLinearGradient(0, H * .15, 0, H * .75), hue = (cfg.hue + t / 60 + b * 70) % 360 | 0;
          g.addColorStop(0, 'hsla(' + hue + ',90%,60%,0)'); g.addColorStop(.5, 'hsla(' + hue + ',90%,60%,.16)'); g.addColorStop(1, 'hsla(' + hue + ',90%,60%,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, H);
          for (var x = 0; x <= W; x += 24) ctx.lineTo(x, H * (.38 + b * .07) + Math.sin(x / 190 + t / 1700 + b * 1.7) * 70 + Math.sin(x / 90 - t / 2300 + b) * 28);
          ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      },
      fireflies: function (dt, t) { // glowing drifting dots
        ctx.clearRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
        for (var i = 0; i < items.length; i++) {
          var p = items[i];
          p.a += .01 * dt; p.x += Math.cos(p.a + p.r * 6) * .5 * dt; p.y += Math.sin(p.a * 1.3 + p.r * 6) * .4 * dt - .1 * dt;
          if (p.x < -20) p.x = W + 20; else if (p.x > W + 20) p.x = -20;
          if (p.y < -20) p.y = H + 20; else if (p.y > H + 20) p.y = -20;
          var glow = .35 + .65 * Math.abs(Math.sin(t / 700 + p.r * 9)), rad = 4 + p.z * 10;
          var g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 2.2), h = (cfg.hue + p.r * 40) | 0;
          g.addColorStop(0, 'hsla(' + h + ',95%,75%,' + glow * .9 + ')'); g.addColorStop(1, 'hsla(' + h + ',95%,60%,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, rad * 2.2, 0, 6.283); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      },
      wallpaper: function (dt, t) { // one full-screen wallpaper: dimmed, soft, slow zoom + pan
        ctx.clearRect(0, 0, W, H);
        if (!wall) return;
        var z = 1.08 + .05 * Math.sin(t / 9000), ox = Math.sin(t / 13000) * W * .02, oy = Math.cos(t / 11000) * H * .02;
        var w = W * z, h = H * z;
        ctx.globalAlpha = .55; ctx.drawImage(wall, (W - w) / 2 + ox, (H - h) / 2 + oy, w, h); ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(8,10,16,.35)'; ctx.fillRect(0, 0, W, H);
      }
    };
    var NAMES = { sakura: 'Sakura', starfield: 'Starfield', aurora: 'Aurora', fireflies: 'Fireflies', wallpaper: 'Wallpaper' };
    c.style.transition = 'opacity .9s ease'; c.style.opacity = '.85';
    var btn = d.createElement('button');
    btn.type = 'button'; btn.className = 'fx-scene-btn';
    var btnSp = d.createElement('span'); btnSp.className = 'ic ic-sparkles-thin icon icon-sm'; btnSp.setAttribute('aria-hidden', 'true');
    var btnTxt = d.createElement('span');
    var btnAr = d.createElement('span'); btnAr.className = 'ic ic-arrow-right icon icon-sm'; btnAr.setAttribute('aria-hidden', 'true');
    btn.appendChild(btnSp); btn.appendChild(btnTxt); btn.appendChild(btnAr);
    function label() {
      btnTxt.textContent = NAMES[cur];
      btn.title = 'Change background scene';
      btn.setAttribute('aria-label', 'Background scene: ' + NAMES[cur] + '. Click to change');
    }
    function apply(v) {
      // The wallpaper scene downloads a multi-megabyte original and keeps it decoded; on phones
      // and low-memory devices it competes with the grid, so use an animated scene there.
      if (v.wallpaper && (lite || low || (navigator.connection && navigator.connection.saveData))) {
        var pool = LOCAL.filter(function (s) { return s !== cur; });
        v.scene = pool[Math.random() * pool.length | 0]; v.wallpaper = '';
      }
      cfg = v; cur = scenes[v.scene] ? v.scene : 'sakura';
      wall = null;
      if (v.wallpaper) { // pre-render once, cover-fit and softened, so each frame is a cheap drawImage
        var im = new Image(); im.onload = function () {
          var o = d.createElement('canvas'), k = Math.max(W / im.naturalWidth, H / im.naturalHeight);
          o.width = Math.ceil(im.naturalWidth * k); o.height = Math.ceil(im.naturalHeight * k);
          var oc = o.getContext('2d'); if ('filter' in oc) oc.filter = 'blur(3px)';
          oc.drawImage(im, 0, 0, o.width, o.height);
          // crop to viewport aspect so zoom/pan math in the scene stays simple
          var f = d.createElement('canvas'); f.width = W; f.height = H;
          f.getContext('2d').drawImage(o, (o.width - W) / 2, (o.height - H) / 2, W, H, 0, 0, W, H);
          o.width = o.height = 0; // release the intermediate bitmap now, not at the next GC
          if (cfg === v) wall = f;
        };
        im.src = '/api/collection/file?path=' + encodeURIComponent(v.wallpaper);
      }
      label(); size();
    }
    function next() {
      if (sw || d.hidden) return; sw = 1; c.style.opacity = '0';
      Promise.all([fetchCfg(), new Promise(function (r) { setTimeout(r, 900); })]).then(function (res) {
        apply(res[0]); c.style.opacity = '.85'; sw = 0;
      });
    }
    btn.addEventListener('click', function () { next(); clearInterval(timer); timer = setInterval(next, 20000); });
    label(); d.body.appendChild(btn);
    size(); onResize(size);
    var timer = reduce ? 0 : setInterval(next, 20000);
    var gl = guardedLoop(function (dt, t) {
      if (!scrolling() && !d.body.classList.contains('lb-open')) scenes[cur](dt * cfg.speed, t); // skip when scrolling or covered
    }, null, BG_FPS);
    if (reduce) { scenes.sakura(1, 0); return; }
    gl.start();
    fetchCfg().then(apply); // random scene from the very first paint
  }

  /* One rAF chain per animation. start() is a no-op while a chain is alive, so
     visibilitychange can never stack duplicate loops (each one used to advance the scene again). */
  function guardedLoop(step, canRun, fps) {
    // A capped loop sleeps on a timer between frames: asking for every display frame just to
    // skip most of them still makes the browser produce them all.
    var id = 0, timer = 0, last = 0, wait = fps ? Math.max(0, 1000 / fps - 12) : 0;
    function next() {
      if (!wait) { id = requestAnimationFrame(frame); return; }
      timer = setTimeout(function () { timer = 0; id = requestAnimationFrame(frame); }, wait);
    }
    function frame(t) {
      id = 0;
      if (d.hidden || (canRun && !canRun())) return;
      var dt = Math.min(fps ? 50 : 40, t - last) / 16.67; last = t;
      step(dt, t);
      next();
    }
    function start() { if (id || timer || d.hidden) return; id = requestAnimationFrame(function (t) { last = t; frame(t); }); }
    function stop() { if (id) cancelAnimationFrame(id); clearTimeout(timer); id = timer = 0; }
    d.addEventListener('visibilitychange', function () { if (d.hidden) stop(); else start(); });
    return { start: start, stop: stop };
  }

  function background() {
    var c = $('#fx-bg');
    if (!c || !c.getContext) return;
    if (d.body.classList.contains('col-page')) return sceneBackground(c);
    var ctx = c.getContext('2d');
    var W, H, dpr, FS = 16, cols = [], last = 0, acc = 0;
    var CH = '01', CODE = '{}[]()<>/;=+*&|!#$%0123456789abcdef';
    function glyph() { return Math.random() < .72 ? CH.charAt(Math.random() * 2 | 0) : CODE.charAt(Math.random() * CODE.length | 0); }
    function size() {
      dpr = fine ? Math.min(devicePixelRatio || 1, 2) : 1;
      W = innerWidth; H = innerHeight;
      c.width = W * dpr; c.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.ceil(W / FS);
      while (cols.length < n) cols.push({ y: Math.random() * H / FS, s: .5 + Math.random() * .9, h: Math.random() });
      cols.length = n;
      ctx.fillStyle = '#090b10'; ctx.fillRect(0, 0, W, H);
    }
    function draw(dt) {
      // fade previous frame -> trails
      ctx.fillStyle = 'rgba(9,11,16,.12)'; ctx.fillRect(0, 0, W, H);
      ctx.font = FS + 'px "JetBrains Mono", Consolas, monospace';
      for (var i = 0; i < cols.length; i++) {
        var col = cols[i], x = i * FS, y = col.y * FS;
        var dx = x - mouse.x, dy = y - mouse.y, near = mouse.seen && dx * dx + dy * dy < 32000;
        ctx.fillStyle = near ? 'rgba(91,141,239,.65)' : 'rgba(148,163,184,.35)';
        ctx.fillText(glyph(), x, y);
        col.y += col.s * dt * (near ? 2.2 : 1);
        if (y > H && Math.random() > .96) { col.y = Math.random() * -20; col.s = .5 + Math.random() * .9; }
      }
    }
    size();
    onResize(size);
    if (reduce) { for (var k = 0; k < 90; k++) draw(1); return; }
    // dt is capped so a column never skips rows (which would leave gaps in its trail)
    guardedLoop(function (dt) { if (!scrolling()) draw(Math.min(dt, 1.3)); }, null, BG_FPS).start();
  }

  /* --------------------------------------------------------- split words */
  function splitWords(el, startAt) {
    var n = startAt || 0;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (ch) {
        if (ch.nodeType === 3) {
          var parts = ch.nodeValue.split(/(\s+)/), frag = d.createDocumentFragment();
          parts.forEach(function (w) {
            if (!w) return;
            if (/^\s+$/.test(w)) { frag.appendChild(d.createTextNode(' ')); return; }
            var s = d.createElement('span');
            s.className = 'w'; s.style.setProperty('--i', n++); s.textContent = w;
            frag.appendChild(s);
          });
          ch.parentNode.replaceChild(frag, ch);
        } else if (ch.nodeType === 1) walk(ch);
      });
    })(el);
    return n;
  }

  /* ---------------------------------------------------------- name scramble */
  var GLYPHS = '!<>-_\\/[]{}=+*^?#0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  function scramble(el, text, dur, then) {
    // The real text is always the fallback: aria-label carries the accessible name,
    // and a timer + visibilitychange settle the heading even when rAF is paused
    // (background tab), so it can never be left showing random glyphs.
    if (el._scrSettle) el._scrSettle(true);
    var start = performance.now(), len = text.length, done = false, timer;
    el.classList.add('scrambling');
    function settle(silent) {
      if (done) return; done = true;
      clearTimeout(timer); d.removeEventListener('visibilitychange', onVis);
      el._scrSettle = null;
      el.textContent = text; el.classList.remove('scrambling');
      if (!silent && then) then();
    }
    function onVis() { if (d.hidden) settle(); }
    el._scrSettle = settle;
    d.addEventListener('visibilitychange', onVis);
    timer = setTimeout(settle, dur + 400);
    if (d.hidden) return settle();
    (function frame(now) {
      if (done) return;
      var p = (now - start) / dur, out = '';
      for (var i = 0; i < len; i++) {
        var ch = text.charAt(i);
        if (ch === ' ') { out += ' '; continue; }
        // each letter locks in at a staggered moment
        out += p >= (i / len) * .75 + .22 ? ch : GLYPHS.charAt(Math.floor(Math.random() * GLYPHS.length));
      }
      el.textContent = out;
      if (p < 1) requestAnimationFrame(frame);
      else settle();
    })(start);
  }

  function hero() {
    var h = $('.pf-hero, .col-hero, .pr-hero');
    if (!h) return;

    // name (home: .pf-name, inner pages: the page h1)
    var name = $('.pf-name', h) || $('h1', h);
    if (name && !name.classList.contains('pf-name')) name.classList.add('fx-title');
    if (name) {
      var text = name.textContent.trim();
      name.setAttribute('data-text', text);
      name.setAttribute('aria-label', text);
      if (!reduce) {
        scramble(name, text, 1100, function () { name.classList.add('glitch'); setTimeout(function () { name.classList.remove('glitch'); }, 450); });
        var busy = false;
        name.addEventListener('pointerenter', function () {
          if (busy) return; busy = true;
          scramble(name, text, 650, function () { busy = false; });
        });
        // occasional glitch twitch
        var glitchTimer = setInterval(function () {
          if (d.hidden || h.classList.contains('rl-offscreen')) return;
          name.classList.add('glitch');
          setTimeout(function () { name.classList.remove('glitch'); }, 450);
        }, 6500);
        track(function () { clearInterval(glitchTimer); });
      }
    }

    // role line types out and cycles
    var role = $('.pf-role', h);
    if (role) {
      var first = role.textContent.trim();
      role.setAttribute('aria-label', first);
      var phrases = [first, 'I turn frustrations into software', 'Python · C++ · Qt', 'Anime wallpaper curator', 'Always learning, always building'];
      role.innerHTML = '<span class="fx-prefix" aria-hidden="true">&gt; </span><span class="fx-typed" aria-hidden="true"></span><span class="fx-caret" aria-hidden="true"></span>';
      var typed = $('.fx-typed', role);
      if (reduce) typed.textContent = first;
      else {
        var pi = 0, ci = 0, del = false;
        var gen = 0; // bumped by teardown: a stale typing loop stops here
        track(function () { gen++; });
        var mine = gen;
        (function tick() {
          if (mine !== gen) return;
          if (d.hidden || h.classList.contains('rl-offscreen')) return setTimeout(tick, 600); // typing re-lays out the hero
          var cur = phrases[pi];
          if (!del) { ci++; typed.textContent = cur.slice(0, ci); if (ci === cur.length) { del = true; return setTimeout(tick, 2000); } return setTimeout(tick, 45 + Math.random() * 40); }
          ci -= 2; if (ci <= 0) { ci = 0; del = false; pi = (pi + 1) % phrases.length; typed.textContent = ''; return setTimeout(tick, 320); }
          typed.textContent = cur.slice(0, ci); setTimeout(tick, 22);
        })();
      }
    }

    // orbit rings
    var av = $('.pf-avatar', h);
    if (av) {
      ['o1', 'o2', 'o3'].forEach(function (k) {
        var o = d.createElement('span'); o.className = 'fx-orbit ' + k; o.innerHTML = '<i></i>'; av.appendChild(o);
      });
    }

    // avatar follows the pointer a little
    if (fine && !reduce && av) {
      h.addEventListener('pointermove', function (e) {
        var r = h.getBoundingClientRect();
        av.style.setProperty('--ax', ((e.clientX - r.left) / r.width - .35) * 26 + 'px');
        av.style.setProperty('--ay', ((e.clientY - r.top) / r.height - .5) * 26 + 'px');
      });
      h.addEventListener('pointerleave', function () { av.style.setProperty('--ax', '0px'); av.style.setProperty('--ay', '0px'); });
    }
  }

  /* ------------------------------------------------------------------ globe */
  /* Mounted in the page hero, or in any element marked data-fx-globe (pages with no hero).
     One globe per page; globe code + three.js load once, lazily, from this script's own folder. */
  function globe() {
    var h = $('.pf-hero, .col-hero, .pr-hero') || $('[data-fx-globe]');
    if (!h || $('.fx-hud', h)) return;
    var hud = d.createElement('div');
    hud.className = 'fx-hud';
    h.appendChild(hud);
    track(function () { if (hud.__rlGlobe && hud.__rlGlobe.destroy) hud.__rlGlobe.destroy(); });
    var go = function () { (window.requestIdleCallback || setTimeout)(load, { timeout: 2000 }); };
    var load = function () {
      var srcs = ['globe-data.js', 'globe.js', 'globe-scene.js'], i = 0, base = (d.querySelector('script[src*="fx.js"]') || {}).src || '';
      base = base.replace(/fx\.js.*$/, '');
      (function next() {
        if (i >= srcs.length) return window.RLGlobe && window.RLGlobe.start && window.RLGlobe.start(hud);
        var s = d.createElement('script'); s.src = base + srcs[i++]; s.onload = next; d.head.appendChild(s);
      })();
    };
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); go(); } }, { rootMargin: '200px' });
      io.observe(hud);
    } else go();
  }

  /* ------------------------------------------------------------------ marquee */
  var marquees = [];
  function marquee() {
    var host = $('.fx-marquee');
    if (!host) return;
    track(function () { marquees.length = 0; });
    $$('.fx-row', host).forEach(function (row, idx) {
      row.innerHTML += row.innerHTML;         // duplicate for a seamless loop
      marquees.push({ el: row, x: 0, w: 0, dir: idx % 2 ? 1 : -1, speed: 0.55 + idx * 0.15 });
    });
    function measure() {
      marquees.forEach(function (m) { m.w = m.el.scrollWidth / 2; if (m.dir > 0 && m.x === 0) m.x = -m.w; });
    }
    measure(); onResize(measure); listen(window, 'load', measure);
  }

  /* ------------------------------------------------------ cursor + main loop */
  var dot;
  function cursor() {
    if (!fine || reduce) return;
    dot = d.createElement('div'); dot.className = 'fx-cur-dot';
    d.body.appendChild(dot);
    root.classList.add('fx-cursor', 'cur-out');
    var hot = 'a, button, .btn, input, textarea, select, [role="button"], .pf-skills span, .pf-chips li';
    d.addEventListener('pointerover', function (e) {
      root.classList.toggle('cur-link', !!(e.target.closest && e.target.closest(hot)));
    });
    d.documentElement.addEventListener('pointerleave', function () { root.classList.add('cur-out'); });
    d.documentElement.addEventListener('pointerenter', function () { root.classList.remove('cur-out'); });
  }

  function mainLoop() {
    var host = $('.fx-marquee');
    if (reduce || !host || !marquees.length) return; // nothing to animate: no loop at all
    var seen = true;
    var loop = guardedLoop(function () {
      // marquee — speeds up with scroll velocity
      for (var i = 0; i < marquees.length; i++) {
        var m = marquees[i];
        if (!m.w) continue;
        m.x += m.dir * (m.speed + Math.abs(scroll.vel) * .12);
        if (m.dir < 0 && m.x <= -m.w) m.x += m.w;
        if (m.dir > 0 && m.x >= 0) m.x -= m.w;
        m.el.style.transform = 'translate3d(' + m.x + 'px,0,0)';
      }
      scroll.vel *= .9;
    }, function () { return seen && !root.classList.contains('rl-lowfx'); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) { seen = e[0].isIntersecting; if (seen) loop.start(); }).observe(host);
    }
    loop.start();
  }

  /* ------------------------------------------- rest animations out of view */
  /* CSS animations keep recalculating styles when scrolled away; css/perf.css pauses
     anything inside .rl-offscreen. */
  function restOffscreen() {
    if (!('IntersectionObserver' in window)) return;
    // Headings and cards only animate on large screens, so small ones just watch the hero.
    var SEL = lite ? '.pf-hero, .col-hero, .pr-hero' : '.pf-hero, .col-hero, .pr-hero, .project-card, h1, h2';
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { en.target.classList.toggle('rl-offscreen', !en.isIntersecting); });
    }, { rootMargin: '100px' });
    function watch(node) {
      if (node.nodeType !== 1) return;
      if (node.matches(SEL)) io.observe(node);
      $$(SEL, node).forEach(function (el) { io.observe(el); });
    }
    watch(d.body);
    track(function () { io.disconnect(); });
    var host = d.getElementById('col-packs');
    if (host) new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        Array.prototype.forEach.call(m.removedNodes, function (n) { if (n.nodeType === 1) $$(SEL, n).forEach(function (el) { io.unobserve(el); }); });
        Array.prototype.forEach.call(m.addedNodes, watch);
      });
    }).observe(host, { childList: true });
  }

  /* ----------------------------------------------- tilt + magnetic + spotlight */
  function bindTilt(el) {
    if (!fine || reduce || el.classList.contains('fx-tilt')) return;
    el.classList.add('fx-tilt');
    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect();
      var px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      el.style.setProperty('--ry', ((px - .5) * 9).toFixed(2) + 'deg');
      el.style.setProperty('--rx', ((.5 - py) * 7).toFixed(2) + 'deg');
      el.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      el.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
    el.addEventListener('pointerleave', function () {
      el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg');
    });
  }

  function interactions() {
    if (!fine || reduce) return;

    $$('.pf-tile, .project-card:not(.project-card-placeholder), .about-block').forEach(bindTilt);

    $$('.btn, .contact-link, .icon-link, .brand').forEach(function (el) {
      el.classList.add('fx-mag');
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var x = (e.clientX - (r.left + r.width / 2)) * .28, y = (e.clientY - (r.top + r.height / 2)) * .38;
        el.style.translate = x.toFixed(1) + 'px ' + y.toFixed(1) + 'px';
      });
      el.addEventListener('pointerleave', function () { el.style.translate = ''; });
    });
  }

  /* --------------------------------------------------------- reveal on scroll */
  function counters(el) {
    var m = /^(\D*)(\d+)(.*)$/.exec(el.textContent.trim());
    if (!m || reduce) return;
    var to = +m[2], t0 = performance.now();
    (function f(now) {
      var p = clamp((now - t0) / 1400, 0, 1), e = 1 - Math.pow(1 - p, 4);
      el.textContent = m[1] + Math.round(to * e) + m[3];
      if (p < 1) requestAnimationFrame(f);
    })(t0);
  }

  function reveal() {
    function tag(sel, mode, stepMs, ctx) {
      $$(sel, ctx).forEach(function (el, i) {
        el.setAttribute('data-fx', mode || '');
        el.style.setProperty('--d', Math.min(i * (stepMs == null ? 70 : stepMs), 700) + 'ms');
      });
    }
    // hero: staggered entrance
    ['.pf-avatar', '.pf-status', '.pf-name', '.pf-role', '.pf-chips', '.pf-actions'].forEach(function (s, i) {
      var el = $(s, $('.pf-hero')); if (!el) return;
      el.setAttribute('data-fx', s === '.pf-avatar' ? 'pop' : ''); el.style.setProperty('--d', 120 + i * 110 + 'ms');
    });
    var bio = $('.pf-bio');
    if (bio) { splitWords(bio); bio.setAttribute('data-fx', 'words'); }

    tag('.fx-marquee', '', 0);
    tag('.pf-bento > .pf-tile', '', 80);
    tag('.section-heading', '', 0);
    tag('.project-grid > .project-card', '', 90);
    tag('.about-block', '', 0);
    tag('.about-intro', '', 0);
    tag('.about-signoff', '', 0);
    tag('.contact-links', '', 0);
    tag('.contact .about-text', '', 0);

    // inner pages (collection / certificates / presentations)
    ['.col-hero', '.pr-hero'].forEach(function (sel) {
      var hero = $(sel); if (!hero) return;
      Array.prototype.forEach.call(hero.children, function (el, i) {
        if (el.tagName === 'H1') return;       // the title is scrambled in, not faded
        el.setAttribute('data-fx', ''); el.style.setProperty('--d', 120 + i * 110 + 'ms');
      });
    });
    tag('.col-tabs, .col-toolbar, .col-chips, .col-stats, .pr-note, .site-footer', '', 60);

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target;
        el.classList.add('in');
        io.unobserve(el);
        if (el.classList.contains('pf-tile')) { var s = $('.pf-stat', el); if (s) counters(s); }
        // once revealed, drop the stagger delay so hovers stay snappy
        setTimeout(function () { el.style.removeProperty('--d'); }, 1800);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    $$('[data-fx]').forEach(function (el) { io.observe(el); });
    track(function () { io.disconnect(); });

    // Cards rendered later by collection.js / presentations.js. Only the big
    // blocks are animated - hundreds of blurred thumbnails would stutter.
    // Not .col-packgroup: a group taller than ~8 screens can never be 12% visible, so it stayed blank.
    var dyn = '.col-pack, .col-packcard, .pr-card';
    function adopt(node) {
      if (node.nodeType !== 1) return;
      var list = node.matches(dyn) ? [node] : $$(dyn, node);
      list.forEach(function (el, i) {
        if (el.hasAttribute('data-fx')) return;
        el.setAttribute('data-fx', '');
        el.style.setProperty('--d', Math.min(i * 70, 560) + 'ms');
        io.observe(el);
        if (el.matches('.pr-card, .col-packcard')) bindTilt(el);
      });
    }
    ['col-packs', 'col-packlist', 'pr-grid'].forEach(function (id) {
      var host = d.getElementById(id); if (!host) return;
      adopt(host);
      new MutationObserver(function (ms) {
        ms.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, adopt); });
      }).observe(host, { childList: true, subtree: true });
    });
  }

  /* ------------------------------------------ scroll-scrubbed "read me" text */
  var scrubs = [];
  function scrubText() {
    if (reduce) return;
    track(function () { scrubs.length = 0; });
    $$('.about-intro p').forEach(function (p) {
      splitWords(p);
      p.classList.add('fx-scrub');
      scrubs.push({ el: p, words: $$('.w', p), lit: 0 });
    });
  }
  function updateScrub() {
    var vh = innerHeight;
    scrubs.forEach(function (s) {
      var r = s.el.getBoundingClientRect();
      var p = clamp((vh * .82 - r.top) / (r.height + vh * .3), 0, 1);
      var n = Math.round(p * s.words.length);
      if (n === s.lit) return;
      for (var i = Math.min(n, s.lit); i < Math.max(n, s.lit); i++) s.words[i].classList.toggle('on', i < n);
      s.lit = n;
    });
  }

  /* ---------------------------------------------- horizontal project showcase */
  var hs = null;
  function hscroll() {
    var sec = $('#projects'), grid = sec && $('.project-grid', sec);
    // The full Projects page (has the search box) shows a plain grid; only the home page scrolls sideways.
    if (!grid || reduce || $('#projSearch')) return;
    var mq = matchMedia('(min-width: 1000px) and (min-height: 600px)');
    var pin, bar, maxX = 0, headH = 64, on = false;

    function layout() {
      grid.style.transform = 'none';
      maxX = Math.max(0, grid.scrollWidth - innerWidth);
      var pinH = innerHeight - headH;
      pin.style.height = pinH + 'px';
      sec.style.height = (pinH + maxX) + 'px';
      update();
    }
    function update() {
      if (!on) return;
      var r = sec.getBoundingClientRect();
      var p = maxX ? clamp((headH - r.top) / maxX, 0, 1) : 0;
      grid.style.transform = 'translate3d(' + (-p * maxX).toFixed(1) + 'px,0,0)';
      bar.firstElementChild.style.transform = 'scaleX(' + p.toFixed(3) + ')';
      bar.lastElementChild.textContent = String(Math.round(p * 100)).padStart(3, '0') + '%';
    }
    function enable() {
      if (on) return;
      pin = d.createElement('div'); pin.className = 'fx-h-pin';
      while (sec.firstChild) pin.appendChild(sec.firstChild);
      bar = d.createElement('div'); bar.className = 'fx-h-bar'; bar.setAttribute('aria-hidden', 'true');
      bar.innerHTML = '<span>Scroll</span><div class="track"><i></i></div><span>000%</span>';
      pin.appendChild(bar);
      sec.appendChild(pin); sec.classList.add('fx-h');
      on = true; layout();
      // reveal every card at once; they travel in from the side anyway
      $$('.project-card', sec).forEach(function (c) { c.classList.add('in'); });
    }
    function disable() {
      if (!on) return;
      on = false;
      bar.remove();
      while (pin.firstChild) sec.insertBefore(pin.firstChild, pin);
      pin.remove();
      sec.classList.remove('fx-h'); sec.style.height = ''; grid.style.transform = '';
    }
    function check() { mq.matches ? enable() : disable(); if (on) layout(); }
    check();
    listen(mq, 'change', check);
    listen(window, 'resize', function () { if (on) layout(); });
    listen(window, 'load', function () { if (on) layout(); });
    hs = { update: update };
    track(function () { on = false; hs = null; });
  }

  /* ------------------------------------------------------- scroll-linked bits */
  function scrollFx() {
    var prog = d.createElement('div'); prog.className = 'fx-progress'; d.body.appendChild(prog);
    track(function () { prog.remove(); });
    var header = $('.site-header');
    var orbs = $$('.fx-orbs i');
    var links = $$('.site-nav > a[href^="#"]');
    var targets = links.map(function (a) { return $(a.getAttribute('href')); });
    var lastY = scrollY, ticking = false;

    function onScroll() {
      var y = scrollY;
      scroll.vel = clamp(scroll.vel + (y - lastY) * .5, -60, 60);
      // header hides on scroll down, returns on scroll up
      if (header) header.classList.toggle('fx-hide', y > 160 && y > lastY && y - lastY > 2 && !(hs && $('#projects.fx-h') && inPinned()));
      lastY = y;
      if (!ticking) { ticking = true; requestAnimationFrame(apply); }
    }
    function inPinned() {
      var r = $('#projects').getBoundingClientRect();
      return r.top <= 70 && r.bottom > innerHeight * .5;
    }
    function apply() {
      ticking = false;
      var y = scrollY, max = d.documentElement.scrollHeight - innerHeight;
      prog.style.transform = 'scaleX(' + (max > 0 ? y / max : 0).toFixed(4) + ')';
      orbs.forEach(function (o, i) { o.style.transform = 'translate3d(0,' + (-y * (.05 + i * .035)).toFixed(1) + 'px,0)'; });
      var cut = innerHeight * .4, active = -1;
      targets.forEach(function (t, i) { if (t && t.getBoundingClientRect().top <= cut) active = i; });
      links.forEach(function (a, i) { a.classList.toggle('is-active', i === active); });
      if (hs) hs.update();
      updateScrub();
    }
    listen(window, 'scroll', onScroll, { passive: true });
    listen(window, 'resize', apply);
    apply();
  }

  /* ---------------------------------------------------------------- start */
  function injectDom() {
    var b = d.body, frag = d.createDocumentFragment();
    var cv = d.createElement('canvas'); cv.id = 'fx-bg'; cv.setAttribute('aria-hidden', 'true'); frag.appendChild(cv);
    var orbs = d.createElement('div'); orbs.className = 'fx-orbs'; orbs.setAttribute('aria-hidden', 'true'); orbs.innerHTML = '<i></i><i></i><i></i>'; frag.appendChild(orbs);
    if (!reduce) { var g = d.createElement('div'); g.className = 'fx-grain'; g.setAttribute('aria-hidden', 'true'); frag.appendChild(g); }
    b.insertBefore(frag, b.firstChild);
  }

  addEventListener('pointermove', function (e) {
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.seen = true;
    if (dot) dot.style.transform = 'translate3d(' + mouse.x + 'px,' + mouse.y + 'px,0)';
    if (e.pointerType === 'mouse') root.classList.remove('cur-out');
  }, { passive: true });

  safe(injectDom);
  safe(background);
  safe(marquee);
  safe(cursor);
  safe(mainLoop);
  safe(scrubText);
  safe(hscroll);
  safe(scrollFx);
  safe(interactions);
  safe(restOffscreen);
  // Hero + reveals wait for the boot curtain.
  boot(function () { safe(hero); safe(globe); safe(reveal); });

  // For companion-nav.js: run the effects that are safe to repeat on a new
  // <main> (see new-feature/website-companion/evidence/W2-step2-fx-motion-audit.md).
  // hero, globe, hscroll and scrollFx are NOT repeated: they add timers or window listeners.
  window.RLFx = {
    // Undo every content effect, then start them again on the current <main>.
    rebind: function () { teardown(); safe(marquee); safe(scrubText); safe(hscroll); safe(scrollFx); safe(interactions); safe(restOffscreen); safe(hero); safe(globe); safe(reveal); },
    // Undo content effects only (called when leaving the page).
    teardown: teardown
  };
})();
