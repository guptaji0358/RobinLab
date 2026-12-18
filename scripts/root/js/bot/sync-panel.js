/* ------------------------------------------------------------------
   bot/sync-panel.js — the "Sync robot" button and panel.

   Hidden while the feature is being tried: it appears only with ?sync=1, or once
   this browser already has sync on (so it can be turned off). Lives on <body>,
   so page swaps (companion-nav.js) leave it in place.
------------------------------------------------------------------- */
(function () {
  'use strict';

  var Client = window.RLBotSyncClient;
  var brain = window.RLBrain && window.RLBrain.sync;
  if (!Client || !brain) return;

  var storage;
  try { storage = window.localStorage; storage.getItem(Client.KEY); } catch (err) { return; }

  var client = Client.create({
    fetch: window.fetch.bind(window), storage: storage, brain: brain, sync: window.RLBotSync
  });
  var flagged = /[?&]sync=1(&|$)/.test(location.search);
  if (!flagged && !client.enabled()) return;

  var MESSAGES = {
    'offline': 'No connection. Your robot is still saved here.',
    'unavailable': 'Sync is not available right now.',
    'bad-code': 'That is not a complete sync code.',
    'not-found': 'No saved robot has that code.',
    'too-large': 'This robot’s memory is too large to upload.',
    'newer-version': 'Reload the page to get the latest version.',
    'busy': 'The saved robot keeps changing. Try again shortly.'
  };
  var EVERY_MS = 30 * 1000;

  function el(tag, text, attrs) {
    var node = document.createElement(tag);
    if (text) node.textContent = text;
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }

  var style = el('style', [
    '.rl-sync-open{position:fixed;left:12px;bottom:12px;z-index:60}',
    '.rl-sync{position:fixed;left:12px;bottom:56px;z-index:60;width:min(330px,calc(100vw - 24px));',
    'max-height:calc(100vh - 80px);overflow:auto;padding:14px;border-radius:12px;',
    'background:#14171c;color:#e8eaed;border:1px solid #3a414c;font-size:14px;line-height:1.45}',
    '.rl-sync[hidden]{display:none}',
    '.rl-sync button,.rl-sync-open{font:inherit;font-size:13px;padding:7px 11px;border-radius:8px;',
    'border:1px solid #3a414c;background:#1f242c;color:#e8eaed;cursor:pointer}',
    '.rl-sync input{box-sizing:border-box;width:100%;margin:4px 0 8px;padding:7px;border-radius:8px;',
    'border:1px solid #3a414c;background:#0b0d10;color:#e8eaed;font:13px monospace}',
    '.rl-sync code{display:block;margin:6px 0 10px;word-break:break-all;user-select:all}',
    '.rl-sync .rl-sync-row{display:flex;flex-wrap:wrap;gap:8px}'
  ].join(''));
  var opener = el('button', 'Sync robot', { type: 'button', 'class': 'rl-sync-open', 'aria-expanded': 'false' });
  var panel = el('div', '', { 'class': 'rl-sync', role: 'dialog', 'aria-label': 'Sync your robot' });
  var body = el('div');
  var status = el('p', '', { role: 'status', 'aria-live': 'polite' });
  panel.append(body, status);
  panel.hidden = true;

  function say(text) { status.textContent = text; }

  function button(label, action) {
    var b = el('button', label, { type: 'button' });
    b.addEventListener('click', function () {
      var all = panel.querySelectorAll('button');
      all.forEach(function (x) { x.disabled = true; });
      say('Working…');
      action().then(function (done) { render(); say(done || ''); })
        .catch(function (err) { say(MESSAGES[err && err.reason] || 'Something went wrong.'); })
        .then(function () { all.forEach(function (x) { x.disabled = false; }); });
    });
    return b;
  }

  function row() {
    var r = el('div', '', { 'class': 'rl-sync-row' });
    r.append.apply(r, arguments);
    return r;
  }

  function renderOn() {
    var code = el('code', '••••-••••-… (hidden)');
    var show = el('button', 'Show code', { type: 'button' });
    show.addEventListener('click', function () { code.textContent = client.code(); });
    body.append(
      el('p', 'Sync is on. Enter this code on another device to use the same robot.'),
      code,
      row(show,
        button('Sync now', function () {
          return client.syncNow().then(function (ok) {
            return ok ? 'Up to date.' : 'The cloud copy was deleted, so sync is now off.';
          });
        }),
        button('Turn off here', function () {
          return client.turnOff().then(function () { return 'Off on this device. The cloud copy is kept.'; });
        }),
        button('Delete cloud copy', function () {
          if (!window.confirm('Delete the saved robot for every device?')) return Promise.resolve('');
          return client.remove().then(function () { return 'Cloud copy deleted.'; });
        }))
    );
  }

  function renderOff() {
    var input = el('input', '', { type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Sync code' });
    body.append(
      el('p', 'Keep this robot on more than one device. This saves its learned behaviour and a timed ' +
        'log of your interactions with it to our server. No name or email. Anyone with the code can ' +
        'read and change it, and a lost code cannot be recovered.'),
      row(button('Turn on sync', function () {
        return client.turnOn().then(function () { return 'Saved. Keep your code somewhere safe.'; });
      })),
      el('p', 'Or enter a code from another device:'),
      input,
      row(
        button('Use saved robot', function () {
          return client.link(input.value, 'cloud').then(function () { return 'This device now uses the saved robot.'; });
        }),
        button('Combine both', function () {
          return client.link(input.value, 'combine').then(function () { return 'Both robots are combined.'; });
        }))
    );
  }

  function render() {
    body.textContent = '';
    if (client.enabled()) renderOn(); else renderOff();
  }

  function toggle(open) {
    panel.hidden = !open;
    opener.setAttribute('aria-expanded', String(open));
    if (open) { say(''); render(); }
  }
  opener.addEventListener('click', function () { toggle(panel.hidden); });
  panel.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { toggle(false); opener.focus(); }
  });
  document.head.appendChild(style);
  document.body.append(panel, opener);

  // Download on load; afterwards upload only when something was learned. A failed
  // attempt leaves `synced` unchanged, so it is tried again. Nothing is uploaded
  // on page close: keepalive requests are too small for a full memory.
  var synced = null;
  function signature() {
    try {
      var s = JSON.parse(storage.getItem('rl-bot-bandit') || '{}');
      return s.savedAt + '|' + s.lastVisit;
    } catch (err) { return ''; }
  }
  function background() {
    var now = signature();
    if (!client.enabled() || now === synced || document.hidden) return;
    client.syncNow().then(function () { synced = now; }).catch(function () {});
  }
  background();
  setInterval(background, EVERY_MS);
  document.addEventListener('visibilitychange', background);
})();
