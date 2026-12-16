/* Loads the motion and companion scripts from public/js/ after React has mounted.
   Scripts are injected with async=false so they run in list order. Loaded once,
   even under StrictMode's double mount. Reduced motion is checked inside each
   script (motion.js and fx.js return early; the bot is shown without animation). */

let started = false;

function inject(list: string[], done?: () => void) {
  list.forEach((src, i) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    if (done && i === list.length - 1) s.onload = done;
    document.body.appendChild(s);
  });
}

export function startLegacy() {
  if (started) return;
  started = true;
  // Boot curtain + spring/ink motion layer: needed on first paint, so load now.
  // links.js first: bot.js reads RL_LINKS.bot.model from it.
  inject(['/js/links.js', '/js/fx.js', '/js/motion.js']);
  // The companion is heavy (about 90 KB of JS plus a 3D viewer and a remote model),
  // so it waits for the page to finish loading.
  const loadBot = () =>
    inject([
      '/js/bot.js',
      '/js/bot/bandit.js', '/js/bot/drives.js', '/js/bot/memory.js', '/js/bot/personality.js',
      '/js/bot/evaluate.js', '/js/bot/experience.js', '/js/bot/reflect.js', '/js/bot/retrieve.js',
      '/js/bot/validate.js', '/js/bot/primitives.js', '/js/bot/sandbox.js', '/js/bot/macros.js',
      '/js/bot/reflection.js', '/js/bot-brain.js', '/js/bot-companion.js',
    ]);
  if (document.readyState === 'complete') setTimeout(loadBot, 0);
  else window.addEventListener('load', () => setTimeout(loadBot, 0), { once: true });
}
