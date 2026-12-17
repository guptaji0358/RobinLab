/* ------------------------------------------------------------------
   bot-companion.js — gives the corner bot (js/bot.js) its behaviour.

   The model is a <model-viewer>; its own renderer and loop run it. This
   script only chooses which clip the viewer plays and when. It creates
   no render loop, no new scene, and changes no material or mesh.

   Clips come from the GLB itself (checked by parsing its JSON chunk):
     idle:       ANIM_Blink, ANIM_Look_Left, ANIM_Look_Right,
                 ANIM_Head_Tilt, ANIM_Eyes_Dart, ANIM_Look_Around
     expression: EXPR_Happy, EXPR_Excited, EXPR_Wink, EXPR_Confused,
                 EXPR_Surprised, EXPR_Thinking, EXPR_Sleepy, EXPR_Neutral
   The viewer plays one clip at a time, so there is no crossfade and an
   idle clip cannot run on top of an expression. An expression holds for a
   while and then returns to EXPR_Neutral, the baseline.

   Priorities: expression (3) > reaction (2) > idle (1). A higher one
   interrupts a lower one. Idle never interrupts anything.
------------------------------------------------------------------- */
(function () {
  'use strict';

  var reduceQuery = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  var PRI = { idle: 1, reaction: 2, expression: 3 };
  var BASE = 'EXPR_Neutral';
  // tags link a clip to a trait (js/bot/personality.js): a clip the visitor
  // responds to pulls its traits toward playful, calm, curious, ...
  var IDLE = {
    ANIM_Blink:      { cooldown: 2500,  looks: false, tags: ['still'] },
    ANIM_Look_Left:  { cooldown: 12000, looks: true,  tags: ['looking'] },
    ANIM_Look_Right: { cooldown: 12000, looks: true,  tags: ['looking'] },
    ANIM_Head_Tilt:  { cooldown: 18000, looks: true,  tags: ['looking', 'expressive'] },
    ANIM_Eyes_Dart:  { cooldown: 10000, looks: true,  tags: ['looking', 'expressive'] },
    ANIM_Look_Around:{ cooldown: 30000, looks: true,  tags: ['looking'] }
  };
  var IDLE_NAMES = Object.keys(IDLE);
  var IDLE_TAGS = {};
  IDLE_NAMES.forEach(function (n) { IDLE_TAGS[n] = IDLE[n].tags; });
  var INACTIVE_MS = 60000;      // no user activity for this long → sleepy
  var GREET_KEY = 'rl-bot-last-visit';
  var GREET_GAP = 60 * 60 * 1000; // a return visit is one that is an hour or more after the last

  var viewer = null;
  var current = null;          // { name, priority, timer }
  var lastPlayed = null;
  var lastAt = {};
  var idleTimer = null;
  var sleepTimer = null;
  var lastActivity = Date.now();
  var sleeping = false;
  var hoverSide = null;        // 'left' | 'right' | null while the cursor is over the bot
  var listeners = [];

  function listen(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    listeners.push([target, type, fn, opts]);
  }

  function reduced() { return !!(reduceQuery && reduceQuery.matches); }

  function clearTimers() {
    if (current && current.timer) clearTimeout(current.timer);
    current = null;
  }

  function clearIdle() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
  }

  // M6 executor (flagged: ?macros=1). Exists only when the brain has a macro book.
  // Plays an ACTIVE macro step by step through play(); a visitor touch or a reaction that
  // replaces the runner's clip interrupts it. Without the flag, runner is null: no change.
  var macroTouched = false;
  var macroCurrent = null;
  var runner = null;
  var book = window.RLBrain && RLBrain.macros ? RLBrain.macros() : null;
  if (book && window.RLBotMacros) {
    runner = RLBotMacros.createRunner({
      book: book,
      play: function (name, priority, holdMs) {
        var ok = play(name, priority, holdMs);
        if (ok) macroCurrent = current;
        return ok;
      },
      schedule: function (fn, ms) { return setTimeout(fn, ms); },
      cancel: function (h) { clearTimeout(h); },
      // Only a reaction that replaces the runner's clip interrupts. A visitor touch is the
      // engagement signal (same convention as the brain: +1 response, -0.2 none), not a stop.
      interrupted: function () {
        return !!current && current !== macroCurrent && current.priority >= PRI.reaction;
      },
      score: function () { return macroTouched ? 1 : -0.2; },
      onDone: function () { macroTouched = false; macroCurrent = null; }
    });
  }
  // ?macros=trial also runs TRIAL macros (they can then gather runs and promote). Plain
  // ?macros=1 plays ACTIVE macros only, so unvetted macros never reach visitors by default.
  var MACRO_TRIALS = /[?&]macros=trial(&|$)/.test(window.location.search || '');
  function startMacro() {
    if (!runner || runner.running() || !viewer || !viewer.availableAnimations) return false;
    var st = book.toJSON();
    var ids = Object.keys(st.active || {});
    for (var i = 0; i < ids.length; i++) {
      if (runner.start(ids[i], viewer.availableAnimations)) return true;
    }
    if (MACRO_TRIALS) {
      var trials = Object.keys(st.trials || {});
      for (var j = 0; j < trials.length; j++) {
        if (runner.start(trials[j], viewer.availableAnimations, { trial: true })) return true;
      }
    }
    return false;
  }

  // Start a clip. Returns false if a higher-priority clip is running.
  function play(name, priority, holdMs) {
    if (!viewer || !viewer.availableAnimations || viewer.availableAnimations.indexOf(name) < 0) return false;
    if (current && current.priority > priority) return false;
    if (reduced() && priority === PRI.idle && IDLE[name] && IDLE[name].looks) return false;
    clearTimers();
    lastPlayed = name;
    lastAt[name] = Date.now();
    viewer.animationName = name;
    viewer.currentTime = 0;
    viewer.timeScale = 1;
    viewer.play();
    var ms;
    if (holdMs) {
      // An expression holds for holdMs, then returns to the baseline.
      ms = holdMs;
    } else {
      // A one-shot clip runs once, then the viewer goes back to the baseline.
      var dur = Number(viewer.duration) || 1;
      ms = dur * 1000;
    }
    current = { name: name, priority: priority, timer: null };
    current.timer = setTimeout(finish, ms);
    return true;
  }

  // Return to the neutral expression and hold it still at frame 0 (default look).
  function finish() {
    clearTimers();
    if (!viewer) return;
    viewer.pause();
    viewer.animationName = BASE;
    viewer.currentTime = 0;
    scheduleIdle();
  }

  function expressionFor(name, hold) {
    if (sleeping && name !== 'EXPR_Sleepy') return;
    play(name, PRI.expression, hold);
  }

  // --- idle behaviour -------------------------------------------------

  // The learner (js/bot-brain.js) chooses among the clips that are
  // eligible right now. Cooldowns and reduced-motion still apply.
  // Every choice (a clip, a move, or staying put) waits in `pending` under the id
  // the brain gave it, so a visitor's response credits the choice it followed.
  var pending = [];            // { id, at } awaiting an outcome, oldest first
  var WATCH_MS = 4000;         // how long a visitor response counts as a reaction

  function track(id) {
    if (id === null || id === undefined) return;
    pending.push({ id: id, at: Date.now() });
    if (pending.length > 16) pending.shift();
  }

  function pickIdle() {
    var now = Date.now();
    var pool = IDLE_NAMES.filter(function (n) {
      if (n === lastPlayed) return false;
      if (reduced() && IDLE[n].looks) return false;
      return !lastAt[n] || now - lastAt[n] >= IDLE[n].cooldown;
    });
    if (!pool.length) return null;
    return window.RLBrain ? RLBrain.choose(pool, null, { tags: IDLE_TAGS }) : pool[Math.floor(Math.random() * pool.length)];
  }

  // A visitor's response within WATCH_MS credits every waiting choice with +1.
  function creditPending() {
    if (!window.RLBrain || !pending.length) return;
    var now = Date.now();
    var keep = [];
    pending.forEach(function (p) {
      if (now - p.at <= WATCH_MS) RLBrain.observe(1, p.id);
      else keep.push(p);
    });
    pending = keep;
  }

  // Choices that waited WATCH_MS without a response get mild boredom (-0.2).
  function expirePending() {
    if (!window.RLBrain || !pending.length) return;
    var now = Date.now();
    pending = pending.filter(function (p) {
      if (now - p.at <= WATCH_MS) return true;
      RLBrain.observe(-0.2, p.id);
      return false;
    });
  }

  // --- the site is the home: roam the page margins -------------------
  // The bot glides between free gutters beside the page's sections. No
  // room or model is added: only its position on the existing page changes.
  var wanderTimer = null;
  var lastAnchorId = null;   // the anchor the bot last glided to (saved for continuity)
  var visited = {};          // pathname -> { sectionIndex: true } for the W4 tour
  var CONTENT_W = 1080;        // matches .container on wide screens
  var BOT_W = 140, BOT_H = 180, EDGE = 8;

  // --- W5: overlap-light boundaries ----------------------------------
  // A stop is never placed over a control: its box is hit-tested against every
  // control on the page and a stop that would cover one is dropped. Over
  // ordinary content (text, images) the bot is drawn lighter while it stays
  // there, so it does not hide what the visitor is reading.
  var CONTROL_SEL = 'a, button, input, select, textarea, label, [role=button], [role=link], [role=tab], [role=menuitem]';
  var CONTENT_SEL = 'main p, main h1, main h2, main h3, main h4, main li, main img, main figure, main blockquote, main video, main canvas';
  var LIGHT_OPACITY = 0.55;
  var lastSkipped = 0;       // stops dropped by the control test on the last anchors() call

  function boxesOf(sel) {
    var els = document.querySelectorAll(sel);
    var out = [];
    for (var i = 0; i < els.length; i++) out.push(els[i].getBoundingClientRect());
    return out;
  }

  function spotRect(x, y) {
    return { left: x, top: y, right: x + BOT_W, bottom: y + BOT_H };
  }

  function hitsAny(rect, boxes) {
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      if (b.width <= 0 || b.height <= 0) continue;          // hidden element
      if (b.left < rect.right && b.right > rect.left && b.top < rect.bottom && b.bottom > rect.top) return true;
    }
    return false;
  }

  // Draw the bot lighter while it sits over text or media; full strength otherwise.
  function lightIfOver(x, y) {
    if (!viewer) return;
    var over = hitsAny(spotRect(x, y), boxesOf(CONTENT_SEL));
    viewer.style.opacity = over ? String(LIGHT_OPACITY) : '';
    return over;
  }

  function anchors() {
    var W = window.innerWidth;
    if (W < CONTENT_W + 2 * (BOT_W + 2 * EDGE) || !viewer) return [];
    var left = (W - CONTENT_W) / 2;
    var right = left + CONTENT_W;
    var out = [];
    // Every section of the page is a stop (W4), not only the ones with an h2.
    var heads = document.querySelectorAll('main section, main h2');
    // Each element is its own stop, keyed by its index. Only elements that are
    // in the viewport are stops: the bot is position: fixed, so a section below
    // the fold would clamp to the bottom gutter and look like every other one.
    // Sections come into the tour as the visitor scrolls to them.
    var vh = window.innerHeight;
    var controls = boxesOf(CONTROL_SEL);
    lastSkipped = 0;
    for (var i = 0; i < heads.length && out.length < 40; i++) {
      var box = heads[i].getBoundingClientRect();
      if (box.bottom < 0 || box.top > vh) continue;   // not in view
      // Viewport coordinates, kept on screen.
      var y = Math.max(EDGE, Math.min(box.top, vh - BOT_H - EDGE));
      var spots = [
        { id: 'L' + i, x: Math.max(EDGE, left - BOT_W - 16), y: y },
        { id: 'R' + i, x: Math.min(W - BOT_W - EDGE, right + 16), y: y }
      ];
      spots.forEach(function (s) {
        // W5: never a stop over a control.
        if (hitsAny(spotRect(s.x, s.y), controls)) { lastSkipped++; return; }
        out.push(s);
      });
    }
    return out;
  }

  // Debug log (companion-log.js): a no-op when the logger is absent.
  function logEvent(kind, data) { if (window.RLLog) window.RLLog.event(kind, data); }

  function moveTo(a) {
    var light = lightIfOver(a.x, a.y);
    logEvent('glide', { to: a.id, x: Math.round(a.x), y: Math.round(a.y), light: !!light });
    lastAnchorId = a.id;
    viewer.style.transition = 'left .9s ease, top .9s ease, opacity .4s ease';
    viewer.style.position = 'fixed';
    viewer.style.right = 'auto';
    viewer.style.bottom = 'auto';
    viewer.style.left = a.x + 'px';
    viewer.style.top = a.y + 'px';
    scheduleGlideIdle();
  }

  // --- W6: idle while moving -----------------------------------------
  // A glide is not a clip, so it never blocks idle. The idle timer alone rarely
  // fires during the 0.9 s glide, so one idle clip is started a moment after each
  // glide begins. Priorities still apply: play() refuses to replace a clip that
  // is running at a higher priority, and an expression or reaction interrupts it.
  var GLIDE_IDLE_MS = 350;     // start the idle clip this long into the glide
  var glideIdleTimer = null;

  function scheduleGlideIdle() {
    clearTimeout(glideIdleTimer);
    glideIdleTimer = setTimeout(function () {
      glideIdleTimer = null;
      if (!viewer || sleeping || document.hidden || current || reduced()) return;
      expirePending();
      var pick = pickIdle();
      if (!pick || !play(pick, PRI.idle)) return;
      logEvent('idle', { clip: pick, during: 'glide' });
      if (window.RLBrain) track(RLBrain.lastId());
    }, GLIDE_IDLE_MS);
  }

  function wander() {
    if (!viewer || sleeping || document.hidden || reduced()) return;
    if (current && current.priority >= PRI.reaction) return;
    var spots = anchors();
    if (!spots.length || !window.RLBrain) return;
    // W4: visit each section in turn. Sections already visited on this page are
    // skipped until all have been visited, then the tour starts again. Both sides
    // of a section count as one stop (id 'L3' and 'R3' are section 3).
    var pageKey = location.pathname;
    var seen = visited[pageKey] || (visited[pageKey] = {});
    // The tour restarts only when every section of the page has been visited,
    // not when the sections in view have been: the others are still to come.
    var total = document.querySelectorAll('main section, main h2').length;
    if (Object.keys(seen).length >= total) {
      logEvent('tour-reset', { page: pageKey, total: total });
      visited[pageKey] = seen = {};
    }
    var fresh = spots.filter(function (s) { return !seen[s.id.slice(1)]; });
    if (!fresh.length) { logEvent('wander', { page: pageKey, stops: spots.length, unvisited: 0, blocked: lastSkipped, pick: 'stay' }); return; }
    var ids = ['stay'].concat(fresh.map(function (s) { return s.id; }));
    expirePending();
    var pick = RLBrain.choose(ids);
    logEvent('wander', { page: pageKey, stops: spots.length, unvisited: fresh.length, blocked: lastSkipped, pick: pick || null });
    if (!pick) return;
    track(RLBrain.lastId());   // 'stay' is a choice too, so the learner sees its outcome
    if (pick === 'stay') return;
    var target = fresh.filter(function (s) { return s.id === pick; })[0];
    if (!target) return;
    seen[target.id.slice(1)] = true;
    moveTo(target);
  }

  function scheduleWander() {
    clearTimeout(wanderTimer);
    wanderTimer = setTimeout(function () { wander(); scheduleWander(); }, 25000 + Math.random() * 25000);
  }

  function scheduleIdle() {
    clearIdle();
    if (sleeping) return;
    // Irregular gaps: 5–14 s, so the timing never settles into a loop.
    var delay = 5000 + Math.random() * 9000;
    idleTimer = setTimeout(function idleTick() {
      idleTimer = null;
      if (document.hidden || sleeping || current) return scheduleIdle();
      expirePending();
      if (startMacro()) return scheduleIdle();
      var pick = pickIdle();
      if (pick && play(pick, PRI.idle) && window.RLBrain) track(RLBrain.lastId());
      scheduleIdle();
    }, delay);
  }

  // --- activity and sleep ---------------------------------------------

  // M6: engagement for a running macro needs a genuine browser event (isTrusted), not a script
  // dispatch or a call with no event (RLCompanion.react). Mirrors RLBotMacros.isEngagement.
  function markActive(e) {
    if (e && e.isTrusted === true) macroTouched = true;   // M6: visitor touch = engagement signal
    lastActivity = Date.now();
    creditPending();
    if (sleeping) {
      sleeping = false;
      clearTimeout(sleepTimer);
      expressionFor('EXPR_Surprised', 900);
      scheduleSleepCheck();
    }
  }

  function scheduleSleepCheck() {
    clearTimeout(sleepTimer);
    sleepTimer = setTimeout(checkSleep, 15000);
  }

  function checkSleep() {
    if (!sleeping && Date.now() - lastActivity >= INACTIVE_MS) {
      sleeping = true;
      logEvent('sleep', { inactiveMs: Date.now() - lastActivity });
      clearIdle();
      expressionFor('EXPR_Sleepy', 6000);
    }
    scheduleSleepCheck();
  }

  // --- real website events --------------------------------------------

  function inside(rect, x, y) {
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }

  function onPointerMove(e) {
    markActive(e);
    if (!viewer) return;
    var r = viewer.getBoundingClientRect();
    var over = inside(r, e.clientX, e.clientY);
    if (!over) { hoverSide = null; return; }
    var side = e.clientX < r.left + r.width / 2 ? 'left' : 'right';
    if (side === hoverSide) return;
    hoverSide = side;
    // The bot looks toward the cursor, if it is not already busy.
    if (!current || current.priority < PRI.reaction) {
      play(side === 'left' ? 'ANIM_Look_Left' : 'ANIM_Look_Right', PRI.reaction);
    }
  }

  function onClick(e) {
    markActive(e);
    if (!viewer) return;
    var r = viewer.getBoundingClientRect();
    if (inside(r, e.clientX, e.clientY)) {
      // Friendly reaction to a click on the bot. The page still gets the click.
      expressionFor('EXPR_Wink', 1800);
    }
  }

  // Hook for other page scripts to report real website results:
  //   RLCompanion.react('success' | 'error' | 'busy' | 'done')
  function react(kind) {
    if (!viewer) return false;
    markActive();
    if (kind === 'success') return expressionFor('EXPR_Excited', 2800), true;
    if (kind === 'error')   return expressionFor('EXPR_Confused', 3000), true;
    if (kind === 'busy')    return expressionFor('EXPR_Thinking', 4000), true;
    if (kind === 'done')    return expressionFor('EXPR_Happy', 2000), true;
    return false;
  }

  // A returning visitor gets a short greeting, once per session.
  function greetReturningVisitor() {
    var last = 0;
    try { last = Number(localStorage.getItem(GREET_KEY)) || 0; } catch (err) {}
    var now = Date.now();
    try { localStorage.setItem(GREET_KEY, String(now)); } catch (err) {}
    if (last && now - last >= GREET_GAP) {
      expressionFor('EXPR_Happy', 2200);
    }
  }

  // --- continuity (W3) -------------------------------------------------
  // Saved to sessionStorage before a page swap (companion-nav.js) and on
  // pagehide, so a full load of another page brings the bot back where it was.
  // Position is viewport pixels; mode is 'roam' or 'sleep'.
  var STATE_KEY = 'rl-bot-state';

  function saveState() {
    if (!viewer) return;
    var r = viewer.getBoundingClientRect();
    var st = {
      x: Math.round(r.left), y: Math.round(r.top),
      mode: sleeping ? 'sleep' : 'roam',
      lastSection: lastAnchorId
    };
    try { sessionStorage.setItem(STATE_KEY, JSON.stringify(st)); } catch (err) {}
  }

  function restoreState() {
    var st = null;
    try { st = JSON.parse(sessionStorage.getItem(STATE_KEY) || 'null'); } catch (err) {}
    if (!st || typeof st.x !== 'number' || typeof st.y !== 'number') return;
    // Keep it on screen: the new page may be a different size.
    var x = Math.max(EDGE, Math.min(st.x, window.innerWidth - BOT_W - EDGE));
    var y = Math.max(EDGE, Math.min(st.y, window.innerHeight - BOT_H - EDGE));
    viewer.style.transition = 'none';
    viewer.style.position = 'fixed';
    viewer.style.right = 'auto';
    viewer.style.bottom = 'auto';
    viewer.style.left = x + 'px';
    viewer.style.top = y + 'px';
    lightIfOver(x, y);
    lastAnchorId = st.lastSection || null;
    // mode 'sleep' is saved but not restored: arriving on a page is activity,
    // and a restored sleep would stop the tour until the visitor moves.
  }

  // --- start / stop ---------------------------------------------------

  function start(v) {
    if (viewer) return;
    viewer = v;
    viewer.pause();
    viewer.animationName = BASE;
    viewer.currentTime = 0;

    listen(document, 'pointermove', onPointerMove, { passive: true });
    listen(document, 'pointerdown', markActive, { passive: true });
    listen(document, 'keydown', markActive, { passive: true });
    listen(document, 'scroll', markActive, { passive: true });
    listen(document, 'click', onClick);
    listen(window, 'pagehide', saveState);   // registered before destroy, so it runs first
    listen(window, 'pagehide', destroy);
    restoreState();

    greetReturningVisitor();
    if (window.RLBrain) RLBrain.recordVisit();
    scheduleIdle();
    scheduleWander();
    scheduleSleepCheck();
  }

  function destroy() {
    clearIdle();
    clearTimeout(glideIdleTimer);
    clearTimeout(wanderTimer);
    clearTimeout(sleepTimer);
    clearTimers();
    listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
    listeners = [];
    viewer = null;
  }

  window.RLCompanion = { react: react, saveState: saveState };

  document.addEventListener('rl-bot-ready', function (e) {
    start(e.detail);
  });
})();
