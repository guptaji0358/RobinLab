/* Companion debug log (local development only).
 *
 * RLLog.event(kind, data) queues one event. On a local host the queue is
 * posted every 2 s, and on page hide, to POST /__companion-log, where it is
 * appended to out/logs/companion.log.jsonl. Page errors and unhandled promise
 * rejections are recorded too, so bugs can be read from the file.
 *
 * On any other host this file does nothing: no network calls, no listeners.
 */
(function () {
  var host = location.hostname;
  var LOCAL = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ||
              host === '::1' || /\.localhost$/.test(host);
  var ENDPOINT = '/__companion-log';
  var MAX_QUEUE = 200;
  var queue = [];
  var session = Math.random().toString(36).slice(2, 10);

  function now() { return Math.round(performance.now()); }

  function push(event) {
    if (queue.length >= MAX_QUEUE) queue.shift();   // keep the newest events
    queue.push(event);
  }

  function event(kind, data) {
    if (!LOCAL) return;
    push({
      kind: kind,
      t: now(),
      session: session,
      page: location.pathname,
      data: data || null
    });
  }

  function flush() {
    if (!LOCAL || !queue.length) return;
    var batch = queue.splice(0, queue.length);
    var body = JSON.stringify(batch);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }))) return;
    } catch (e) { /* fall through to fetch */ }
    fetch(ENDPOINT, { method: 'POST', body: body, keepalive: true,
                      headers: { 'Content-Type': 'application/json' } }).catch(function () {
      // The dev server is not running: drop the batch rather than grow the queue.
    });
  }

  function dump() { return queue.slice(); }

  if (LOCAL) {
    window.addEventListener('error', function (e) {
      event('error', { message: e.message, source: e.filename, line: e.lineno, col: e.colno });
    });
    window.addEventListener('unhandledrejection', function (e) {
      event('rejection', { reason: String(e.reason && (e.reason.stack || e.reason.message || e.reason)) });
    });
    window.addEventListener('pagehide', flush);
    setInterval(flush, 2000);
    event('boot', { url: location.href, width: innerWidth, height: innerHeight });
  }

  window.RLLog = { event: event, flush: flush, dump: dump, session: session, enabled: LOCAL };
})();
