/* ------------------------------------------------------------------
   bot/sync-client.js — opt-in sync of the robot's memory with /api/companion.
   Design: scripts/docs/COMPANION-SYNC.md. No DOM (the panel is sync-panel.js).

   Nothing is sent until the visitor turns sync on or enters a code. The code is
   kept in localStorage 'rl-bot-sync' and sent only in the Authorization header.

   create({ fetch, storage, brain: {read, apply}, sync }) -> client
     turnOn()          new code, upload this memory        -> code
     link(code, mode)  'cloud' (use the saved robot) | 'combine'
     syncNow()         download, merge, upload if different
     turnOff()         this device only
     remove()          delete the cloud copy
------------------------------------------------------------------- */
(function (root) {
  'use strict';

  var KEY = 'rl-bot-sync';
  var ENDPOINT = '/api/companion';
  var SCHEMA = 1;
  var ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  // 128 random bits as 26 base32 characters.
  function newCode(crypto) {
    var bytes = crypto.getRandomValues(new Uint8Array(16));
    var bits = 0, value = 0, out = '';
    for (var i = 0; i < bytes.length; i++) {
      value = ((value << 8) | bytes[i]) & 0xffff;
      bits += 8;
      while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits) out += ALPHABET[(value << (5 - bits)) & 31];
    return out;
  }

  function cleanCode(text) {
    var code = String(text || '').replace(/[\s-]/g, '').toUpperCase();
    return /^[A-Z2-7]{26}$/.test(code) ? code : null;
  }

  function group(code) { return code.match(/.{1,4}/g).join('-'); }

  function problem(reason) { var e = new Error(reason); e.reason = reason; return e; }

  function create(deps) {
    var Sync = deps.sync;
    var queue = Promise.resolve();

    // One operation at a time, so a timer and a click cannot interleave.
    function serial(job) {
      var run = queue.then(job);
      queue = run.catch(function () {});
      return run;
    }

    function load() {
      try {
        var s = JSON.parse(deps.storage.getItem(KEY) || 'null');
        return s && cleanCode(s.code) ? s : null;
      } catch (err) { return null; }
    }
    function store(state) { deps.storage.setItem(KEY, JSON.stringify(state)); }
    function forget() { deps.storage.removeItem(KEY); }

    async function request(method, code, body) {
      var init = { method: method, cache: 'no-store', headers: { Authorization: 'Bearer ' + code } };
      if (body) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
      var res;
      try { res = await deps.fetch(ENDPOINT, init); } catch (err) { throw problem('offline'); }
      if (res.status === 404 || res.status === 409) return { status: res.status };
      if (res.status === 413) throw problem('too-large');
      if (!res.ok) throw problem('unavailable');
      return { status: res.status, json: res.status === 204 ? null : await res.json() };
    }

    function upload(code, version, data) {
      return request('PUT', code, { version: version, schema_version: SCHEMA, data: data });
    }

    // Returns false if the cloud copy was deleted from another device.
    async function reconcile(code) {
      for (var attempt = 0; attempt < 3; attempt++) {
        var got = await request('GET', code);
        if (got.status === 404) { forget(); return false; }
        if (got.json.schema_version > SCHEMA) throw problem('newer-version');
        var cloud = got.json.data;
        // Read after the download, so nothing learned meanwhile is overwritten.
        var local = await deps.brain.read();
        var merged = Sync.merge(local, cloud);
        if (Sync.stable(merged) !== Sync.stable(Sync.merge(local, local))) await deps.brain.apply(merged);
        if (Sync.stable(merged) === Sync.stable(cloud)) return true;
        var put = await upload(code, got.json.version, merged);
        if (put.status === 404) { forget(); return false; }
        if (put.status !== 409) return true;
      }
      throw problem('busy');
    }

    function turnOn() {
      return serial(async function () {
        var code = newCode(deps.crypto || root.crypto);
        var local = await deps.brain.read();
        var put = await upload(code, 0, local);
        if (put.status === 409) throw problem('busy');
        store({ code: code });
        return group(code);
      });
    }

    function link(text, mode) {
      return serial(async function () {
        var code = cleanCode(text);
        if (!code) throw problem('bad-code');
        var got = await request('GET', code);
        if (got.status === 404) throw problem('not-found');
        if (got.json.schema_version > SCHEMA) throw problem('newer-version');
        var cloud = got.json.data;
        if (mode === 'combine') {
          var local = await deps.brain.read();
          local.epoch = cloud.epoch || 0;   // combine both, whatever either one's reset history
          var merged = Sync.merge(local, cloud);
          await deps.brain.apply(merged);
          store({ code: code });
          await reconcile(code);
        } else {
          await deps.brain.apply(cloud);
          store({ code: code });
        }
        return true;
      });
    }

    return {
      turnOn: turnOn,
      link: link,
      syncNow: function () {
        return serial(function () {
          var s = load();
          return s ? reconcile(s.code) : Promise.resolve(false);
        });
      },
      turnOff: function () { return serial(async function () { forget(); }); },
      remove: function () {
        return serial(async function () {
          var s = load();
          if (s) await request('DELETE', s.code);
          forget();
        });
      },
      enabled: function () { return !!load(); },
      code: function () { var s = load(); return s ? group(s.code) : null; }
    };
  }

  var api = { create: create, newCode: newCode, cleanCode: cleanCode, KEY: KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RLBotSyncClient = api;
})(this);
