/* ------------------------------------------------------------------
   bot/world.js — registry of things the robot can act on.

   An affordance is data: something on the page (a section, a project
   card) the robot may look at or react to, plus the primitive names it
   supports. Nothing here touches the DOM. Pages register affordances;
   perception.js decides which are visible right now.

   Affordance shape:
     { id: 'card:motiva', kind: 'card', selector: '#motiva',
       primitives: ['ANIM_Look_Left', 'EXPR_Happy'], tags: ['project'] }

   API (module or window.RLBotWorld):
     register(aff)   -> stored copy; throws on an invalid or duplicate id
     unregister(id)  -> true if removed
     get(id)         -> affordance or null
     list(kind?)    -> array of affordances, optionally filtered by kind
     clear()         -> empty the registry
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var KINDS = { section: 1, card: 1, control: 1, landmark: 1 };
  var items = Object.create(null);

  function copy(a) {
    return {
      id: a.id,
      kind: a.kind,
      selector: a.selector || null,
      primitives: a.primitives.slice(),
      tags: (a.tags || []).slice()
    };
  }

  function validate(a) {
    if (!a || typeof a !== 'object') throw new Error('affordance must be an object');
    if (typeof a.id !== 'string' || !a.id) throw new Error('affordance needs a string id');
    if (!KINDS[a.kind]) throw new Error('unknown kind: ' + a.kind);
    if (!Array.isArray(a.primitives) || !a.primitives.length) {
      throw new Error('affordance needs at least one primitive: ' + a.id);
    }
    a.primitives.forEach(function (p) {
      if (typeof p !== 'string' || !p) throw new Error('primitive names must be strings: ' + a.id);
    });
    if (a.tags !== undefined && !Array.isArray(a.tags)) throw new Error('tags must be an array: ' + a.id);
  }

  function register(a) {
    validate(a);
    if (items[a.id]) throw new Error('duplicate affordance id: ' + a.id);
    items[a.id] = copy(a);
    return copy(items[a.id]);
  }

  function unregister(id) {
    if (!items[id]) return false;
    delete items[id];
    return true;
  }

  function get(id) {
    return items[id] ? copy(items[id]) : null;
  }

  function list(kind) {
    return Object.keys(items).sort().filter(function (id) {
      return !kind || items[id].kind === kind;
    }).map(function (id) { return copy(items[id]); });
  }

  function clear() { items = Object.create(null); }

  var api = { KINDS: Object.keys(KINDS), register: register, unregister: unregister,
    get: get, list: list, clear: clear };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotWorld = api;
})(this);
