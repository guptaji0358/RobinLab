/**
 * Presentations page — native .pptx slide previews & real-time playback.
 *
 * Fetches .pptx files from the same-origin `/decks/<name>.pptx` route, parses
 * them client-side via `PPTXRenderer`, plays the complete presentation inside
 * each preview card, and provides a synchronized full viewer with an
 * all-slides filmstrip, original <p:timing> animations, and <p:transition>
 * effects.
 */
(() => {
  "use strict";

  const LIST_ENDPOINT = "/api/collection/files";
  const PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  const DECK_PREFIX = "presentations/";
  const OFFICE_VIEW = "https://view.officeapps.live.com/op/view.aspx";

  const el = {
    grid: document.getElementById("pr-grid"),
    stats: document.getElementById("pr-stats"),
    state: document.getElementById("pr-state"),
    year: document.getElementById("year"),
    viewer: document.getElementById("deck-viewer"),
    panel: document.getElementById("deck-panel"),
    name: document.getElementById("deck-name"),
    sub: document.getElementById("deck-sub"),
    open: document.getElementById("deck-open"),
    download: document.getElementById("deck-download"),
    share: document.getElementById("deck-share"),
    close: document.getElementById("deck-close"),
    filmstrip: document.getElementById("deck-filmstrip"),
    stage: document.getElementById("deck-stage"),
    slideHost: document.getElementById("deck-slide-host"),
    loading: document.getElementById("deck-loading"),
    prev: document.getElementById("deck-prev"),
    first: document.getElementById("deck-first"),
    play: document.getElementById("deck-play"),
    playLabel: document.getElementById("deck-play-label"),
    next: document.getElementById("deck-next"),
    last: document.getElementById("deck-last"),
    counter: document.getElementById("deck-counter"),
    toggleFilmstrip: document.getElementById("deck-toggle-filmstrip"),
    fullscreen: document.getElementById("deck-fullscreen"),
    fsLabel: document.getElementById("deck-fs-label"),
  };

  let decks = [];
  let lastFocused = null;
  let currentDeck = null;
  let currentParsed = null;
  let viewerPlayer = null;
  let shareLabelTimer = null;

  const parsedCache = new Map();
  const pendingParses = new Map();
  const cardPlayers = new Set();

  /* ------------------------------------------------------------------ */
  /* Helpers                                                             */
  /* ------------------------------------------------------------------ */

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / 1024 ** i;
    const rounded = i === 0 || value >= 10 ? Math.round(value) : value.toFixed(1);
    return `${rounded} ${units[i]}`;
  }

  function deckTitle(file) {
    return RGSNames.pretty(file.name);
  }

  function uploadedLabel(file) {
    if (!file.uploadedAt) return "";
    const date = new Date(file.uploadedAt);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }

  function isDeck(file) {
    return (file.contentType || "") === PPTX_TYPE || /\.pptx$/i.test(file.name || "");
  }

  function deckPath(file) {
    const relative = file.path.startsWith(DECK_PREFIX) ? file.path.slice(DECK_PREFIX.length) : file.name;
    return `/decks/${relative.split("/").map(encodeURIComponent).join("/")}`;
  }

  function officeUrl(base, file) {
    const abs = new URL(deckPath(file), window.location.href).href;
    return `${base}?src=${encodeURIComponent(abs)}&action=embedview&wdAllowInteractivity=False`;
  }

  function showState(kind, title, detail) {
    el.state.hidden = false;
    el.state.className = `col-state col-state-${kind}`;
    el.state.textContent = "";

    const heading = document.createElement("p");
    heading.className = "col-state-title";
    heading.textContent = title;
    el.state.appendChild(heading);

    if (detail) {
      const text = document.createElement("p");
      text.className = "col-state-detail";
      text.textContent = detail;
      el.state.appendChild(text);
    }
  }

  function hideState() {
    el.state.hidden = true;
    el.state.textContent = "";
  }

  /* ------------------------------------------------------------------ */
  /* Deck Fetching & Parsing Cache                                       */
  /* ------------------------------------------------------------------ */

  async function loadParsedDeck(file) {
    if (parsedCache.has(file.path)) return parsedCache.get(file.path);
    if (pendingParses.has(file.path)) return pendingParses.get(file.path);

    const promise = (async () => {
      const res = await fetch(deckPath(file));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      const parsed = await window.PPTXRenderer.parseDeck(buf);
      parsedCache.set(file.path, parsed);
      return parsed;
    })();

    pendingParses.set(file.path, promise);
    try {
      return await promise;
    } finally {
      pendingParses.delete(file.path);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Grid & Live Playable Card Previews                                  */
  /* ------------------------------------------------------------------ */

  function syncCardPlayback() {
    const viewerOpen = !el.viewer.hidden;
    for (const entry of cardPlayers) {
      if (viewerOpen || !entry.visible) entry.player.pause();
      else entry.player.play();
    }
  }

  async function hydrateCardPreview(file, card, art, previewHost, badge) {
    try {
      const parsed = await loadParsedDeck(file);
      if (!parsed.slides.length || !card.isConnected) return;

      art.style.aspectRatio = `${parsed.width} / ${parsed.height}`;
      art.classList.add("has-preview");

      const entry = { visible: true, player: null };
      const player = window.PPTXRenderer.createPlayer(parsed, previewHost, {
        loop: true,
        previewMode: true,
        speed: 2.5,
        dwellMs: 1400,
        postAnimDwellMs: 850,
        animDwellMs: 160,
        maxAnimDurMs: 420,
        maxAnimDelayMs: 160,
        onStateChange: ({ slideIdx, totalSlides }) => {
          badge.textContent = `${slideIdx + 1} / ${totalSlides}`;
        },
      });
      entry.player = player;
      cardPlayers.add(entry);

      await player.showSlide(0, { withTransition: false, prepareAnimations: true });
      if (!card.isConnected) {
        player.destroy();
        cardPlayers.delete(entry);
        return;
      }

      if ("IntersectionObserver" in window) {
        const io = new IntersectionObserver(
          (entries) => {
            entry.visible = entries.some((e) => e.isIntersecting);
            syncCardPlayback();
          },
          { threshold: 0.15 },
        );
        io.observe(card);
        entry.io = io;
      } else if (el.viewer.hidden) {
        player.play();
      }
    } catch (err) {
      art.classList.add("preview-fallback");
      console.warn(`Could not render preview for ${file.name}:`, err);
    }
  }

  function buildCard(file) {
    const card = document.createElement("article");
    card.className = "pr-card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.title = `Open ${deckTitle(file)}`;

    const art = document.createElement("div");
    art.className = "pr-card-art";

    const previewHost = document.createElement("div");
    previewHost.className = "pr-card-preview";

    const ext = document.createElement("span");
    ext.className = "pr-card-ext";
    ext.textContent = "PPTX";

    const open = document.createElement("span");
    open.className = "pr-card-open";
    open.textContent = "Open deck";

    art.append(previewHost, ext, open);

    const body = document.createElement("div");
    body.className = "pr-card-body";

    const title = document.createElement("span");
    title.className = "pr-card-title";
    title.textContent = deckTitle(file);

    const meta = document.createElement("span");
    meta.className = "pr-card-meta";
    meta.textContent = [formatBytes(file.size), uploadedLabel(file)].filter(Boolean).join(" · ");

    const actions = document.createElement("div");
    actions.className = "pr-card-actions";

    const downloadBtn = document.createElement("a");
    downloadBtn.className = "pr-card-btn";
    downloadBtn.href = deckPath(file);
    downloadBtn.download = file.name;
    downloadBtn.title = "Download .pptx";
    const downloadIcon = document.createElement("span");
    downloadIcon.className = "ic ic-download-tray icon icon-sm";
    downloadIcon.setAttribute("aria-hidden", "true");
    downloadBtn.append(downloadIcon, document.createTextNode("Download"));

    const shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.className = "pr-card-btn";
    shareBtn.title = "Copy a 90-day share link";
    const shareIcon = document.createElement("span");
    shareIcon.className = "ic ic-share icon icon-sm";
    shareIcon.setAttribute("aria-hidden", "true");
    const shareLabel = document.createElement("span");
    shareLabel.textContent = "Share";
    shareBtn.append(shareIcon, shareLabel);
    shareBtn.addEventListener("click", () => shareFile(file, shareBtn, shareLabel));

    const fullViewBtn = document.createElement("a");
    fullViewBtn.className = "pr-card-btn";
    fullViewBtn.href = officeUrl(OFFICE_VIEW, file);
    fullViewBtn.target = "_blank";
    fullViewBtn.rel = "noopener";
    fullViewBtn.title = "Open full view in new tab";
    const fullViewIcon = document.createElement("span");
    fullViewIcon.className = "ic ic-external-link icon icon-sm";
    fullViewIcon.setAttribute("aria-hidden", "true");
    fullViewBtn.append(fullViewIcon, document.createTextNode("Full view"));

    actions.append(downloadBtn, shareBtn, fullViewBtn);
    body.append(title, meta, actions);
    card.append(art, body);

    card.addEventListener("click", (event) => {
      if (event.target.closest(".pr-card-actions")) return;
      openDeck(file);
    });
    card.addEventListener("keydown", (event) => {
      if (event.target !== card) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openDeck(file);
      }
    });

    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            io.disconnect();
            hydrateCardPreview(file, card, art, previewHost, open);
          }
        },
        { rootMargin: "160px" },
      );
      io.observe(card);
    } else {
      hydrateCardPreview(file, card, art, previewHost, open);
    }

    return card;
  }

  function render() {
    for (const entry of cardPlayers) {
      if (entry.io) entry.io.disconnect();
      entry.player.destroy();
    }
    cardPlayers.clear();
    el.grid.textContent = "";

    if (!decks.length) {
      showState(
        "empty",
        "No presentations yet.",
        "Add .pptx decks to the presentations/ folder in the bucket.",
      );
      el.stats.textContent = "";
      return;
    }

    hideState();
    const frag = document.createDocumentFragment();
    for (const file of decks) frag.appendChild(buildCard(file));
    el.grid.appendChild(frag);

    const bytes = decks.reduce((sum, file) => sum + file.size, 0);
    el.stats.textContent = `${decks.length} ${decks.length === 1 ? "deck" : "decks"} · ${formatBytes(bytes)}`;
  }

  /* ------------------------------------------------------------------ */
  /* Viewer & Real-Time Playback                                         */
  /* ------------------------------------------------------------------ */

  function updateControlsUI(state) {
    const total = state ? state.totalSlides : 0;
    const idx = state ? state.slideIdx : 0;
    const animStep = state ? state.animStep : 0;
    const totalAnims = state ? state.totalAnimSteps : 0;
    const playing = state ? state.isPlaying : false;

    el.counter.textContent = total ? `${idx + 1} / ${total}` : "0 / 0";
    if (el.first) el.first.disabled = !total || idx <= 0;
    el.prev.disabled = !total || idx <= 0;
    el.next.disabled = !total || (idx >= total - 1 && animStep >= totalAnims);
    if (el.last) el.last.disabled = !total || idx >= total - 1;

    const playSvg = el.play.querySelector(".ic-play-svg");
    const pauseSvg = el.play.querySelector(".ic-pause-svg");
    if (playSvg) playSvg.hidden = playing;
    if (pauseSvg) pauseSvg.hidden = !playing;
    el.playLabel.textContent = playing ? "Pause" : "Play";
    el.play.setAttribute("aria-label", playing ? "Pause presentation" : "Play presentation");

    for (const item of el.filmstrip.querySelectorAll(".deck-thumb")) {
      const active = Number(item.dataset.index) === idx;
      item.classList.toggle("is-active", active);
      if (active) item.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  function togglePlay() {
    if (!viewerPlayer) return;
    if (viewerPlayer.isPlaying) viewerPlayer.pause();
    else viewerPlayer.play();
  }

  async function buildFilmstrip(parsed) {
    el.filmstrip.textContent = "";
    const frag = document.createDocumentFragment();
    const hosts = [];

    for (let i = 0; i < parsed.slides.length; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "deck-thumb";
      btn.dataset.index = String(i);
      btn.title = `Slide ${i + 1}`;

      const num = document.createElement("span");
      num.className = "deck-thumb-num";
      num.textContent = String(i + 1);

      const box = document.createElement("span");
      box.className = "deck-thumb-box";
      box.style.aspectRatio = `${parsed.width} / ${parsed.height}`;

      btn.append(num, box);
      btn.addEventListener("click", () => {
        if (!viewerPlayer) return;
        viewerPlayer.pause();
        viewerPlayer.showSlide(i, { withTransition: false, prepareAnimations: true });
      });

      frag.appendChild(btn);
      hosts.push(box);
    }

    el.filmstrip.appendChild(frag);

    for (let i = 0; i < hosts.length; i++) {
      if (currentParsed !== parsed) return;
      await window.PPTXRenderer.renderSlide(parsed, i, hosts[i]);
    }
  }

  async function openDeck(file) {
    if (viewerPlayer) {
      viewerPlayer.destroy();
      viewerPlayer = null;
    }

    currentDeck = file;
    currentParsed = null;
    lastFocused = document.activeElement;

    el.viewer.hidden = false;
    document.body.classList.add("deck-open");
    syncCardPlayback();

    el.name.textContent = deckTitle(file);
    el.name.title = file.path;
    el.sub.textContent = [formatBytes(file.size), uploadedLabel(file)].filter(Boolean).join(" · ");
    el.open.href = officeUrl(OFFICE_VIEW, file);
    el.download.href = deckPath(file);
    el.download.setAttribute("download", file.name);

    el.filmstrip.textContent = "";
    el.slideHost.textContent = "";
    el.loading.hidden = false;
    const detailEl = el.loading.querySelector(".deck-state-detail");
    if (detailEl) detailEl.textContent = "Parsing slides and media from the deck.";
    updateControlsUI(null);

    el.panel.tabIndex = -1;
    el.panel.focus({ preventScroll: true });

    try {
      const parsed = await loadParsedDeck(file);
      if (currentDeck !== file || el.viewer.hidden) return;
      currentParsed = parsed;
      el.loading.hidden = true;

      if (!parsed.slides.length) {
        el.loading.hidden = false;
        if (detailEl) detailEl.textContent = "This presentation has no slides.";
        return;
      }

      el.sub.textContent = [
        `${parsed.slides.length} ${parsed.slides.length === 1 ? "slide" : "slides"}`,
        formatBytes(file.size),
        uploadedLabel(file),
      ]
        .filter(Boolean)
        .join(" · ");

      viewerPlayer = window.PPTXRenderer.createPlayer(parsed, el.slideHost, {
        loop: false,
        dwellMs: 4000,
        animDwellMs: 1200,
        onStateChange: updateControlsUI,
      });

      await viewerPlayer.showSlide(0, { withTransition: false, prepareAnimations: true });
      buildFilmstrip(parsed);
    } catch (err) {
      console.error(err);
      if (currentDeck !== file || el.viewer.hidden) return;
      el.loading.hidden = false;
      if (detailEl) {
        detailEl.textContent =
          "Could not parse this deck locally. You can still use “Open full view” or “Download .pptx” above.";
      }
    }
  }

  function closeDeck() {
    if (el.viewer.hidden) return;
    if (document.fullscreenElement === el.panel) {
      document.exitFullscreen().catch(() => {});
    }
    if (viewerPlayer) {
      viewerPlayer.destroy();
      viewerPlayer = null;
    }
    currentDeck = null;
    currentParsed = null;

    el.viewer.hidden = true;
    document.body.classList.remove("deck-open");
    el.filmstrip.textContent = "";
    el.slideHost.textContent = "";
    el.open.href = "#";
    el.download.href = "#";
    el.download.removeAttribute("download");
    syncCardPlayback();
    if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus({ preventScroll: true });
  }

  function toggleFullscreen() {
    if (document.fullscreenElement === el.panel) {
      document.exitFullscreen().catch(() => {});
    } else if (el.panel.requestFullscreen) {
      el.panel.requestFullscreen().catch(() => {});
    }
  }

  document.addEventListener("fullscreenchange", () => {
    const isFs = document.fullscreenElement === el.panel;
    el.panel.classList.toggle("is-fullscreen", isFs);
    el.fsLabel.textContent = isFs ? "Exit fullscreen" : "Fullscreen";
  });

  /* ------------------------------------------------------------------ */
  /* Share link (valid 90 days, signed on the server)                     */
  /* ------------------------------------------------------------------ */

  function flashButtonLabel(labelEl, text, fallback) {
    labelEl.textContent = text;
    window.clearTimeout(Number(labelEl.dataset.flashTimer || 0));
    labelEl.dataset.flashTimer = String(
      window.setTimeout(() => {
        labelEl.textContent = fallback;
      }, 4000),
    );
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      window.prompt("Copy this link:", text);
      return false;
    }
  }

  async function shareFile(file, button, labelEl) {
    if (!file || !button || !labelEl) return;
    const fallback = labelEl.dataset.defaultLabel || labelEl.textContent;
    labelEl.dataset.defaultLabel = fallback;
    button.disabled = true;
    try {
      const response = await fetch("/api/collection/share", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ path: file.path }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.url) {
        flashButtonLabel(labelEl, "Could not create link", fallback);
        return;
      }
      const days = Math.round((payload.ttlSeconds || 0) / 86400);
      const copied = await copyText(payload.url);
      flashButtonLabel(labelEl, copied ? `Link copied · valid ${days} days` : "Link ready", fallback);
    } catch {
      flashButtonLabel(labelEl, "Could not create link", fallback);
    } finally {
      button.disabled = false;
    }
  }

  async function shareDeck() {
    const label = el.share ? el.share.querySelector("#deck-share-label") || el.share : null;
    await shareFile(currentDeck, el.share, label);
  }

  async function openSharedDeck() {
    const token = new URLSearchParams(window.location.search).get("share");
    if (!token) return;
    try {
      const response = await fetch(`/api/collection/share?token=${encodeURIComponent(token)}`, {
        headers: { Accept: "application/json" },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        showState("error", "This shared link can't be opened.", payload.message || "The link is not valid.");
        return;
      }
      const file = decks.find((deck) => deck.path === payload.path);
      if (file) openDeck(file);
      else showState("error", "That presentation is no longer available.", "");
    } catch (err) {
      console.error(err);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Events                                                              */
  /* ------------------------------------------------------------------ */

  el.share.addEventListener("click", shareDeck);
  el.close.addEventListener("click", closeDeck);
  if (el.first) {
    el.first.addEventListener("click", () => {
      if (!viewerPlayer) return;
      viewerPlayer.pause();
      viewerPlayer.goToSlide(0);
    });
  }
  el.prev.addEventListener("click", () => viewerPlayer && viewerPlayer.stepBackward());
  el.next.addEventListener("click", () => {
    if (!viewerPlayer) return;
    viewerPlayer.pause();
    viewerPlayer.stepForward();
  });
  if (el.last) {
    el.last.addEventListener("click", () => {
      if (!viewerPlayer || !currentParsed) return;
      viewerPlayer.pause();
      viewerPlayer.goToSlide(currentParsed.slides.length - 1);
    });
  }
  el.play.addEventListener("click", togglePlay);
  if (el.toggleFilmstrip) {
    el.toggleFilmstrip.addEventListener("click", () => {
      const nextHidden = !el.filmstrip.hidden;
      el.filmstrip.hidden = nextHidden;
      el.toggleFilmstrip.setAttribute("aria-pressed", String(!nextHidden));
    });
  }
  el.fullscreen.addEventListener("click", toggleFullscreen);
  el.slideHost.addEventListener("click", () => {
    if (!viewerPlayer) return;
    viewerPlayer.pause();
    viewerPlayer.stepForward();
  });
  el.viewer.addEventListener("click", (event) => {
    if (event.target.hasAttribute("data-close")) closeDeck();
  });

  document.addEventListener("keydown", (event) => {
    if (el.viewer.hidden) return;
    if (event.target.closest("input, textarea, select")) return;

    if (event.key === "Escape") {
      if (document.fullscreenElement !== el.panel) closeDeck();
    } else if (event.key === " " || event.code === "Space") {
      if (!event.target.closest("a, button")) {
        event.preventDefault();
        togglePlay();
      }
    } else if (event.key === "ArrowRight" || event.key === "PageDown") {
      event.preventDefault();
      if (viewerPlayer) {
        viewerPlayer.pause();
        viewerPlayer.stepForward();
      }
    } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      if (viewerPlayer) viewerPlayer.stepBackward();
    } else if (event.key === "Home") {
      event.preventDefault();
      if (viewerPlayer) {
        viewerPlayer.pause();
        viewerPlayer.goToSlide(0);
      }
    } else if (event.key === "End") {
      event.preventDefault();
      if (viewerPlayer && currentParsed) {
        viewerPlayer.pause();
        viewerPlayer.goToSlide(currentParsed.slides.length - 1);
      }
    } else if (event.key === "f" || event.key === "F") {
      event.preventDefault();
      toggleFullscreen();
    }
  });

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */

  async function load() {
    showState("loading", "Loading presentations…", "Fetching the vault index.");

    try {
      const response = await fetch(LIST_ENDPOINT, { headers: { Accept: "application/json" } });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        showState(
          "error",
          "Presentations could not be loaded.",
          payload.message || `The server responded with HTTP ${response.status}.`,
        );
        return;
      }

      decks = (Array.isArray(payload.files) ? payload.files : [])
        .filter(isDeck)
        .sort((a, b) =>
          deckTitle(a).localeCompare(deckTitle(b), undefined, { numeric: true, sensitivity: "base" }),
        );

      render();
      await openSharedDeck();
    } catch (err) {
      showState(
        "error",
        "Presentations could not be loaded.",
        "Could not reach the API. If you are previewing locally, serve the site with `python scripts/dev_server.py`.",
      );
      console.error(err);
    }
  }

  if (el.year) el.year.textContent = new Date().getFullYear();
  load();
})();
