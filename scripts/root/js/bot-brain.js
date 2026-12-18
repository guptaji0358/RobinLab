/* ------------------------------------------------------------------
   bot-brain.js — the robot's learning, now run by js/bot/bandit.js.

   Same public API as before, so js/bot-companion.js is unchanged:
     choose(options, context?) -> option name
     observe(outcome)          -> outcome in [-1, 1], credits the last choice
     recordVisit()             -> counts a return visit (30 min gap)
     visits()                  -> visit count

   Engine: a contextual Thompson-sampling bandit (js/bot/bandit.js) with
   decay and habituation. Memory lives in this browser only (localStorage).
   Nothing is sent anywhere
   unless the visitor turns on sync (bot/sync-client.js). Clearing site data resets the robot to a newborn.

   Storage: 'rl-bot-bandit' holds { v: 2, bandit, visits, lastVisit }.
   The old 'rl-bot-brain' blob (v1: values and counts) is migrated once,
   on first load, into Beta beliefs, and then left in place as a backup.

   If js/bot/bandit.js did not load, RLBrain is not defined and the
   companion falls back to random choices.
------------------------------------------------------------------- */
(function () {
  'use strict';

  var Bandit = window.RLBotBandit;
  if (!Bandit) return;

  var KEY = 'rl-bot-bandit';
  var OLD_KEY = 'rl-bot-brain';
  var MIGRATE_CAP = 20;   // old counts are capped so old habits do not outweigh new ones
  var GAP_MS = 30 * 60 * 1000;
  var NOVELTY_WINDOW = 4;   // choices looked back over when judging repetition

  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (err) { return null; }
  }

  // Convert v1 (values in [-1,1], counts) into Beta beliefs with the bandit's key format.
  function migrateOld(old) {
    var beliefs = {};
    var values = old.values || {};
    var counts = old.counts || {};
    Object.keys(values).forEach(function (name) {
      var v = typeof values[name] === 'number' ? values[name] : 0;
      var n = Math.min(MIGRATE_CAP, Math.max(1, Number(counts[name]) || 1));
      var p = Math.min(1, Math.max(0, (v + 1) / 2));
      beliefs['#' + name] = { a: 1 + p * n, b: 1 + (1 - p) * n, n: Number(counts[name]) || 0 };
    });
    return { beliefs: beliefs, recent: [] };
  }

  function load() {
    var s = readJSON(KEY);
    if (s && s.v === 2 && s.bandit) return s;
    var old = readJSON(OLD_KEY);
    return {
      v: 2,
      bandit: old && typeof old === 'object' && old.values ? migrateOld(old) : null,
      visits: old && Number(old.visits) || 0,
      lastVisit: old && Number(old.lastVisit) || 0
    };
  }

  var Drives = window.RLBotDrives;
  var Memory = window.RLBotMemory;
  var Personality = window.RLBotPersonality;
  var Evaluate = window.RLBotEvaluate;
  var Experience = window.RLBotExperience;
  var Reflection = window.RLBotReflect;   // M2/M3: labels and lessons (reflect.js). Not the global Reflect.
  var Retrieve = window.RLBotRetrieve;    // M4: lessons as bounded priors (retrieve.js)
  var Validate = window.RLBotValidate;    // M5: holdout arms and confirm/refute (validate.js)
  // M6/M7: flagged OFF by default. ?macros=1 proposes and holds macros (macros.js); ?reflect=1
  // logs the reflection review (reflection.js). Neither changes a choice or a stored lesson.
  var LOC_SEARCH = (window.location && window.location.search) || '';
  var REFLECT_ON = !!window.RLBotReflection && /[?&]reflect=1(&|$)/.test(LOC_SEARCH);
  var Review = window.RLBotReflection;
  // M6 persistence: the macro book is saved to IndexedDB (meta/macroBook) after each change.
  // Saves wait until the stored book has been read, so a fresh page cannot overwrite it.
  var macroBookLoaded = false;
  var MACRO_BOOK = window.RLBotMacros && window.RLBotPrimitives && /[?&]macros=(1|trial)(&|$)/.test(LOC_SEARCH)
    ? window.RLBotMacros.createBook({ primitives: window.RLBotPrimitives, onChange: saveMacroBook }) : null;
  function saveMacroBook() {
    if (!MACRO_BOOK || !memory || !macroBookLoaded) return;
    memory.putMacroBook(MACRO_BOOK.toJSON()).catch(function () {});
  }
  var reflectionLog = [];
  // Read the stored book once memory is ready (see saveMacroBook).
  if (MACRO_BOOK) {
    setTimeout(function () {
      if (!memory) return;
      memory.getMacroBook().then(function (st) {
        if (st) MACRO_BOOK.fromJSON(st);
        macroBookLoaded = true;
      }).catch(function () { macroBookLoaded = true; });
    }, 0);
  }
  // After lessons are updated: M7 review (log only) and M6 macro proposal from confirmed lessons.
  function afterLessons() {
    if (!memory || !(REFLECT_ON || MACRO_BOOK)) return;
    return memory.recentEpisodes(300).then(function (rows) {
      if (REFLECT_ON) {
        var r = Review.review(rows, lessonCache);
        reflectionLog.push({ at: Date.now(), summary: r.summary, wouldStore: r.store.length });
        if (reflectionLog.length > 100) reflectionLog.shift();
      }
      if (MACRO_BOOK) MACRO_BOOK.propose(rows, lessonCache, Date.now());
    }).catch(function () {});
  }
  var MAX_ELAPSED_S = 7 * 24 * 3600;   // a closed tab reconciles at most one week of needs

  // Optional test seam: window.RLBotConfig = { rng, familiarity }. Absent in the browser,
  // so production uses Math.random and the familiarity bias as shipped.
  var config = window.RLBotConfig || {};
  var USE_FAMILIARITY = config.familiarity !== false;

  var state = load();
  var learner = Bandit.create(config.rng ? { rng: config.rng } : undefined);
  if (state.bandit) learner.fromJSON(state.bandit);

  // Traits are learned from responses to tagged choices and bias the draws (see choose).
  if (!state.personality || typeof state.personality !== 'object') {
    state.personality = Personality ? Personality.create() : null;
  }
  // Tags of choices still waiting for an outcome, so the trait update sees the same tags.
  var pendingTags = {};
  // What each waiting choice was, and how urgent the robot's worst need was when it chose.
  // observe() needs both to judge the consequence of the choice (relief, repetition).
  var pendingInfo = {};

  // Needs persist between visits. Missing or old data starts from the drives' own prior.
  if (!state.drives || typeof state.drives !== 'object') state.drives = Drives ? Drives.create() : null;
  if (!state.drivesAt) state.drivesAt = Date.now();

  // Recall: a small synchronous summary of how each activity has gone lately.
  // Derived from the same consequences that are written to long-term memory,
  // kept here because choose() is synchronous and memory (IndexedDB) is not.
  // { option: mean consequence in [-1, 1] }, exponentially weighted.
  if (!state.recall || typeof state.recall !== 'object') state.recall = {};
  var RECALL_RATE = 0.25;      // weight of the newest consequence
  var RECALL_STRENGTH = 0.5;   // how far a remembered mean can tilt a draw (0.5x to 1.5x)

  // Long-term memory (IndexedDB). Optional: without it the robot still learns from the bandit.
  var memory = null;
  if (Memory && window.indexedDB) {
    try {
      memory = Memory.create(Memory.idbAdapter(window.indexedDB));
      memory.migrateBrain(localStorage).catch(function () {});
    } catch (err) { memory = null; }
  }

  // Semantic memory, warmed from IndexedDB so choose() can read it synchronously.
  // { option: { exposures, engagements, lastSeen } }
  var semanticCache = {};
  if (memory) {
    memory.semanticAll().then(function (all) {
      Object.keys(all).forEach(function (k) {
        if (!semanticCache[k]) semanticCache[k] = all[k];
      });
    }).catch(function () {});
  }
  // Lessons (M3), warmed the same way. Read by choose() as priors (M4).
  var lessonCache = [];
  if (memory) {
    memory.lessons().then(function (all) { lessonCache = all || []; }).catch(function () {});
  }
  // The experience context of the next choice, as M1 records it (same bands).
  function experienceContext() {
    var v = state.visits;
    return { scrollBand: 'unknown', idleBand: 'unknown',
      visitBand: v >= 2 ? 'return' : v === 1 ? 'first' : 'unknown' };
  }
  // Familiarity bias: an activity that has tended to engage this visitor across visits
  // is a little more likely; one that has been shown often and never engaged is less so.
  // Smoothed engagement rate, so a new activity (no data) is neutral.
  var FAMILIAR_STRENGTH = 0.4; // 0.8x to 1.2x at the extremes
  function familiarity(option) {
    var s = semanticCache[option];
    if (!s || !s.exposures) return 1;
    var rate = (s.engagements + 1) / (s.exposures + 2);
    return 1 + FAMILIAR_STRENGTH * (rate - 0.5);
  }

  function save() {
    state.bandit = learner.toJSON();
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (err) {}
  }

  // Bring the needs up to date with the time since they were last saved.
  function currentDrives() {
    if (!Drives || !state.drives) return null;
    var now = Date.now();
    var dt = Math.min(MAX_ELAPSED_S, Math.max(0, (now - state.drivesAt) / 1000));
    state.drives = Drives.tick(state.drives, dt);
    state.drivesAt = now;
    return state.drives;
  }

  // Context is discrete on purpose: the dominant need, whether it is urgent,
  // and whether this is a return visit (a visitor who came back behaves differently).
  function contextFrom(drives) {
    var ctx = { returning: state.visits >= 2 ? 'yes' : 'no' };
    if (!drives) return ctx;
    var top = Drives.dominant(drives);
    ctx.need = top;
    ctx.urgent = drives[top] >= 0.6 ? 'yes' : 'no';
    return ctx;
  }

  // opts.tags: { option: [tags] }. Tags tie a choice to traits (playful, calm, ...).
  // The learned traits bias the draw, so experience shapes what gets picked next.
  function choose(options, context, opts) {
    var drives = currentDrives();
    var ctx = Object.assign({}, contextFrom(drives), context || {});
    var tags = (opts && opts.tags) || {};
    var bias = {};
    var useBias = false;
    options.forEach(function (o) {
      var w = 1;
      if (Personality && state.personality) { w *= Personality.biasFor(state.personality, tags[o]); useBias = true; }
      // Experience: an activity that has gone badly lately is less likely to be picked now.
      var r = state.recall[o];
      if (r) { w *= Math.max(0.5, Math.min(1.5, 1 + RECALL_STRENGTH * r.mean)); useBias = true; }
      // Long-term: what has engaged this visitor across visits.
      if (USE_FAMILIARITY && semanticCache[o]) { w *= familiarity(o); useBias = true; }
      bias[o] = w;
    });
    if (!useBias) bias = null;
    // Lessons as priors (M4). With no matching lesson this is empty and the draw is unchanged.
    // M5: a visit where a lesson applies is put in an arm once, here. Control (the holdout)
    // skips the priors for this draw; treatment uses them. Both arms are recorded on the row.
    // M7: one lesson per visit. If several apply, one is picked at random and tested alone, so
    // its outcome is attributable to it (no confounding). The others do not influence this draw.
    var eligible = Retrieve && Reflection ? Retrieve.appliedLessons(lessonCache, experienceContext(), options) : [];
    var tested = null;
    if (eligible.length) {
      var draw = config.rng ? config.rng() : Math.random();
      tested = eligible[Math.min(eligible.length - 1, Math.floor(draw * eligible.length))];
    }
    var applied = tested ? [tested] : [];
    var arm = applied.length && Validate ? Validate.assignArm(config.rng) : null;
    var priors = Retrieve && Reflection && arm !== 'control'
      ? Retrieve.priorsFor(lessonCache.filter(function (l) { return l && l.key === tested; }), experienceContext(), options) : null;
    var pick = learner.choose(options, ctx, bias, priors && Object.keys(priors).length ? priors : undefined);
    if (pick !== null && pick !== undefined) {
      var id = learner.lastChoiceId();
      pendingTags[id] = tags[pick] || [];
      pendingInfo[id] = { option: pick, urgency: drives ? drives[Drives.dominant(drives)] : 0,
        arm: arm, lessons: arm ? applied : null };
    }
    save();
    return pick;
  }

  // The id of the most recent choice, to pass to observe() later.
  function lastId() { return learner.lastChoiceId(); }

  // observe(outcome, id?): credits choice `id` (default: the most recent choice).
  // The bandit is credited with the choice's consequence, not the raw reaction:
  //   engaged        the visitor responded (outcome > 0)
  //   urgencyBefore  worst need when the robot chose
  //   urgencyAfter   worst need after the engagement satisfied its needs
  //   repeats        how often this option was just chosen (habituation)
  // So an activity is worth more when it relieves a need, and less each time it is repeated.
  // Returns { score, parts, evidence }. parts and evidence are null when there was no
  // pending choice to judge (then score is the raw outcome, as before).
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function judge(outcome, info, nextDrives) {
    if (!Evaluate || !info) return { score: outcome, parts: null, evidence: null };
    var after = Drives && nextDrives ? nextDrives[Drives.dominant(nextDrives)] : info.urgency;
    var evidence = {
      engaged: outcome > 0,
      urgencyBefore: clamp01(Number(info.urgency) || 0),
      urgencyAfter: clamp01(Number(after) || 0),
      repeats: learner.recentRepeats(info.option, NOVELTY_WINDOW)
    };
    var res = Evaluate.evaluate({
      engaged: evidence.engaged,
      urgencyBefore: info.urgency,
      urgencyAfter: after,
      repeats: evidence.repeats
    });
    return { score: res.score, parts: res.parts, evidence: evidence };
  }

  // Experience record (M1, experience.js). Counted so the dev snapshot can show failures.
  var expWritten = 0;
  var expRejected = 0;
  var expSeq = 0;
  function buildExperience(target, info, judged, score, now) {
    if (!Experience || !info || !judged.parts) return null;
    var visits = state.visits;
    try {
      var rec = Experience.build({
        id: 'e' + target + '-' + (++expSeq) + '-' + now.toString(36),
        t: now,
        context: {
          scrollBand: 'unknown',   // perception is not wired into the brain yet (M1)
          idleBand: 'unknown',
          visitBand: visits >= 2 ? 'return' : visits === 1 ? 'first' : 'unknown'
        },
        action: { option: info.option, clipKind: info.option === 'stay' ? 'idle' : 'clip' },
        outcome: { score: score, parts: judged.parts },
        evidence: judged.evidence
      });
      expWritten++;
      return rec;
    } catch (err) {
      expRejected++;
      return null;
    }
  }

  // observe(outcome, id?): credits choice `id` (default: the most recent choice).
  function observe(outcome, id) {
    var target = id === undefined || id === null ? learner.lastChoiceId() : id;
    var tags = pendingTags[target] || [];
    var info = pendingInfo[target] || null;
    delete pendingTags[target];
    delete pendingInfo[target];
    if (typeof outcome !== 'number' || !isFinite(outcome)) return false;

    // Engagement satisfies needs; boredom with no engagement leaves them as they are.
    var nextDrives = state.drives;
    if (Drives && nextDrives && outcome > 0) {
      nextDrives = Drives.satisfy(nextDrives, 'stimulation', 0.5 * outcome);
      nextDrives = Drives.satisfy(nextDrives, 'curiosity', 0.3 * outcome);
      nextDrives = Drives.satisfy(nextDrives, 'sociability', 0.4 * outcome);
    }
    var judged = judge(outcome, info, nextDrives);
    var score = judged.score;
    var ok = learner.observe(score, target);
    if (!ok) return false;

    state.drives = nextDrives;
    if (info) {
      var r = state.recall[info.option] || { mean: 0, n: 0 };
      state.recall[info.option] = { mean: r.mean + RECALL_RATE * (score - r.mean), n: r.n + 1 };
    }
    if (Personality && state.personality && tags.length) {
      state.personality = Personality.update(state.personality, [{ tags: tags, outcome: outcome }]);
    }
    if (memory) {
      var now = Date.now();
      var exp = buildExperience(target, info, judged, score, now);
      var row = { kind: 'activity', subject: info ? info.option : '', outcome: score, t: now, visit: state.visits };
      if (exp) row.exp = exp;
      // M5: which arm this visit was in, and which lessons applied to it (only when they did).
      if (info && info.arm) { row.arm = info.arm; row.lessons = info.lessons; }
      memory.record(row).then(function () {
        // Lessons (M3): rule-based, from distinct visits only. M5: then judged by the holdout.
        if (Reflection && exp) {
          return memory.updateLessons(function (eps, stored) {
            return Validate ? Validate.validate(eps, Reflection.extract(eps, stored)) : Reflection.extract(eps, stored);
          }).then(function (next) { lessonCache = next || []; }).then(afterLessons);
        }
      }).catch(function () {});
      // Semantic memory: per-activity exposures and engagements, kept across visits.
      if (info && info.option) {
        memory.bumpSemantic(info.option, outcome).then(function (s) {
          semanticCache[info.option] = s;
        }).catch(function () {});
      }
    }
    state.savedAt = Date.now();   // cloud sync: which copy of the brain is newer
    save();
    return true;
  }

  function recordVisit() {
    var now = Date.now();
    if (!state.lastVisit || now - state.lastVisit > GAP_MS) state.visits++;
    state.lastVisit = now;
    save();
    return state.visits;
  }

  // Persist the migrated state straight away, so the migration runs once.
  save();

  // Dev only: ?botdebug=1. Counts per store, the last 20 experience records, and how many
  // records were written or rejected this page session. Read-only; nothing is sent anywhere.
  var loc = window.location;
  if (memory && loc && /[?&]botdebug=1(&|$)/.test(loc.search || '')) {
    window.RLBotDebug = {
      snapshot: async function () {
        var recent = await memory.recentEpisodes(20);
        return {
          counts: await memory.counts(),
          recent: recent.map(function (row) { return Experience ? Experience.readRow(row) : row; }),
          written: expWritten,
          rejected: expRejected,
          visits: state.visits
        };
      }
    };
  }

  // Cloud sync (bot/sync-client.js): the whole memory as one document, and the way
  // back in. Without the reload, the next save() would undo what was downloaded.
  var sync = null;
  if (memory && window.RLBotSync) {
    sync = {
      read: async function () {
        var brain = JSON.parse(JSON.stringify(state));
        brain.bandit = learner.toJSON();
        return window.RLBotSync.toDocument(brain, await memory.exportAll());
      },
      apply: async function (doc) {
        await memory.importAll(doc);
        if (doc.brain) {
          var next = JSON.parse(JSON.stringify(doc.brain));
          next.epoch = doc.epoch || 0;
          if (!next.recall) next.recall = {};
          if (!next.personality) next.personality = Personality ? Personality.create() : null;
          if (!next.drives) next.drives = Drives ? Drives.create() : null;
          if (!next.drivesAt) next.drivesAt = Date.now();
          next.visits = Number(next.visits) || 0;
          state = next;
          learner = Bandit.create(config.rng ? { rng: config.rng } : undefined);
          if (state.bandit) learner.fromJSON(state.bandit);
          pendingTags = {};
          pendingInfo = {};
          save();
        }
        semanticCache = await memory.semanticAll();
        lessonCache = (await memory.lessons()) || [];
        var book = MACRO_BOOK && await memory.getMacroBook();
        if (book) MACRO_BOOK.fromJSON(book);
      }
    };
  }

  window.RLBrain = {
    sync: sync,
    choose: choose,
    observe: observe,
    lastId: lastId,
    recordVisit: recordVisit,
    visits: function () { return state.visits; },
    reflectionLog: function () { return reflectionLog.slice(); },
    macros: function () { return MACRO_BOOK; },
    traits: function () { return Personality && state.personality ? Personality.traits(state.personality) : null; }
  };
})();
