# W0 baseline — notes

Checkout: main repo, branch editorial-studio-theme, served by `python scripts/dev_server.py --port 5510 --dir scripts/root`.
Viewport: 1440x900 (emulated in the Browser pane).

- Page `/` renders; bot (`model-viewer.site-bot`) is a direct child of `body`, outside `main`.
- After the model is in the Cache API (`rl-bot`, 1 entry): loaded, 19 animations, bottom-right at rest.
- First visit to a new origin: no model piece requests seen within ~20 s in the pane; the second load fetched nothing and mounted from cache. Not traced further.
- Console on `/`: one `502 Bad Gateway` (source not traced), `WARNING: Multiple instances of Three.js`, `rAF timed out in updateSource`. Pre-existing; none are companion errors.

Note: the server on port 5500 (launch.json `robinlab-root`) served an index.html containing `js/companion-host.js`, which is not in this checkout. Port 5500 was therefore not used as the baseline.
