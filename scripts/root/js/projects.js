/**
 * Projects metadata loader for RobinLab.
 *
 * Fetches extensible project types, logo-page icons, and manually assigned
 * contributors from the Projects Metadata API, falling back gracefully to
 * the static HTML cards when the API is unavailable or unpopulated.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.RobinLabProjects = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function resolveApiBase(doc, loc) {
    if (typeof window !== "undefined" && typeof window.ROBINLAB_PROJECTS_API === "string") {
      return window.ROBINLAB_PROJECTS_API.replace(/\/+$/, "");
    }
    var d = doc || (typeof document !== "undefined" ? document : null);
    if (d && d.querySelector) {
      var meta = d.querySelector('meta[name="projects-api"]');
      if (meta && meta.content) {
        return meta.content.trim().replace(/\/+$/, "");
      }
    }
    // Local dev: dev_server.py proxies /api/projects to the projects service on
    // 127.0.0.1:8001, so the browser stays same-origin (no CORS). Production is
    // same-origin too, via the Pages Function.
    return "";
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function buildProjectCard(project) {
    var card = el("article", "project-card");
    card.style.setProperty("--c", project.accent_color || "#6ea8ff");

    var iconUrl = project.effective_icon_url || project.icon_url || "";
    if (iconUrl) {
      var wm = el("img", "project-watermark");
      wm.loading = "lazy";
      wm.decoding = "async";
      wm.src = iconUrl;
      wm.alt = "";
      card.appendChild(wm);
    }

    var top = el("div", "project-card-top");
    if (project.type && project.type.label) {
      var tag = el("span", "project-tag");
      if (project.type.icon_url) {
        var tagIcon = el("img", "icon icon-sm");
        tagIcon.loading = "lazy";
        tagIcon.decoding = "async";
        tagIcon.src = project.type.icon_url;
        tagIcon.alt = project.type.icon_alt || "";
        tag.appendChild(tagIcon);
      } else {
        var ic = el("span", "ic ic-monitor icon icon-sm");
        ic.setAttribute("aria-hidden", "true");
        tag.appendChild(ic);
      }
      tag.appendChild(document.createTextNode(" " + project.type.label));
      top.appendChild(tag);
    }
    card.appendChild(top);

    var title = el("h3", "project-title");
    if (iconUrl) {
      var logoWrap = el("span", "project-logo");
      var logoImg = el("img", "project-logo-img");
      logoImg.loading = "lazy";
      logoImg.decoding = "async";
      logoImg.src = iconUrl;
      logoImg.alt = "";
      logoWrap.appendChild(logoImg);
      title.appendChild(logoWrap);
    }
    title.appendChild(document.createTextNode(" " + (project.title || project.slug || "")));
    card.appendChild(title);

    if (project.description) {
      card.appendChild(el("p", "project-desc", project.description));
    }

    if (project.built_with) {
      var builtBadge = el("span", "claude-badge");
      if (String(project.built_with).toLowerCase().indexOf("claude") !== -1) {
        var claudeIcon = el("img", "icon icon-sm");
        claudeIcon.loading = "lazy";
        claudeIcon.decoding = "async";
        claudeIcon.src = "assets/claude/claude-64.png";
        claudeIcon.alt = "";
        builtBadge.appendChild(claudeIcon);
      }
      builtBadge.appendChild(document.createTextNode(" Built with " + project.built_with));
      card.appendChild(builtBadge);
    }

    var aiContributors = Array.isArray(project.ai_contributors) ? project.ai_contributors : [];
    if (aiContributors.length > 0) {
      var aiWrap = el("div", "project-ai-contributors");
      aiWrap.appendChild(el("span", "ai-contributors-label", "AI Contributors"));
      var aiList = el("div", "ai-contributors-list");
      aiContributors.forEach(function (ai) {
        if (!ai || !ai.name) return;
        var labelText = ai.role ? (ai.name + " — " + ai.role) : ai.name;
        var item = el("span", "ai-contributor-item");
        item.title = labelText;
        var aiLower = String(ai.name).toLowerCase();
        var aiIconSrc = null;
        if (aiLower.indexOf("claude") !== -1) {
          aiIconSrc = "assets/claude/claude-64.png";
        } else if (aiLower.indexOf("chatgpt") !== -1 || aiLower.indexOf("openai") !== -1) {
          aiIconSrc = "assets/chatgpt/chatgpt-logo.png";
        }
        if (aiIconSrc) {
          var aiIcon = el("img", "ai-contributor-icon");
          aiIcon.loading = "lazy";
          aiIcon.decoding = "async";
          aiIcon.src = aiIconSrc;
          aiIcon.alt = "";
          item.appendChild(aiIcon);
        } else {
          var mono = el("span", "ai-contributor-icon ai-contributor-mono", String(ai.name).charAt(0).toUpperCase());
          mono.setAttribute("aria-hidden", "true");
          item.appendChild(mono);
        }
        item.appendChild(el("span", "ai-contributor-name", ai.name));
        aiList.appendChild(item);
      });
      if (!aiList.children.length) aiWrap = null;
      else {
      aiWrap.appendChild(aiList);
      card.appendChild(aiWrap);
      }
    }

    var contributors = Array.isArray(project.contributors) ? project.contributors : [];
    if (contributors.length > 0) {
      var contribWrap = el("div", "project-contributors");
      contributors.forEach(function (c) {
        var badge = el("span", "claude-badge");
        if (c.avatar_url) {
          var av = el("img", "icon icon-sm");
          av.loading = "lazy";
          av.decoding = "async";
          av.src = c.avatar_url;
          av.alt = "";
          badge.appendChild(av);
        }
        var label = c.name || "";
        var role = c.role_override || c.role || "";
        if (role) label += " · " + role;
        badge.appendChild(document.createTextNode(label));
        contribWrap.appendChild(badge);
      });
      card.appendChild(contribWrap);
    }

    if (project.url) {
      var link = el("a", "project-link");
      link.href = project.url;
      link.target = "_blank";
      link.rel = "noopener";
      link.appendChild(document.createTextNode("Open " + (project.title || "Project") + " "));
      var arrow = el("span", "ic ic-arrow-right icon icon-sm");
      arrow.setAttribute("aria-hidden", "true");
      link.appendChild(arrow);
      card.appendChild(link);
    }

    return card;
  }

  function loadProjects(options) {
    var opts = options || {};
    var grid = opts.grid || (typeof document !== "undefined" ? document.querySelector(".project-grid") : null);
    if (!grid) return Promise.resolve(false);

    var apiBase = opts.apiBase !== undefined ? opts.apiBase : resolveApiBase();
    var endpoint = apiBase + "/api/projects";
    var fetcher = opts.fetch || (typeof fetch === "function" ? fetch.bind(window) : null);
    if (!fetcher) return Promise.resolve(false);

    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, opts.timeoutMs || 3000) : null;

    return fetcher(endpoint, controller ? { signal: controller.signal } : {})
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res || !res.ok) return false;
        return res.json();
      })
      .then(function (items) {
        if (!Array.isArray(items) || items.length === 0) {
          return false; // Preserve static fallback cards
        }
        var existingCards = Array.prototype.slice.call(grid.querySelectorAll(".project-card:not(.project-card-placeholder)"));
        var apiUrls = {};
        var apiTitles = {};
        items.forEach(function (item) {
          if (item && item.url) apiUrls[String(item.url).replace(/\/+$/, "").toLowerCase()] = true;
          if (item && item.title) apiTitles[String(item.title).trim().toLowerCase()] = true;
        });
        grid.innerHTML = "";
        items.forEach(function (item) {
          grid.appendChild(buildProjectCard(item));
        });
        existingCards.forEach(function (card) {
          var link = card.querySelector(".project-link");
          var href = link ? (link.getAttribute("href") || "").replace(/\/+$/, "").toLowerCase() : "";
          var titleEl = card.querySelector(".project-title");
          var title = titleEl ? titleEl.textContent.trim().toLowerCase() : "";
          if ((href && apiUrls[href]) || (title && apiTitles[title])) return;
          grid.appendChild(card);
        });
        if (typeof document !== "undefined" && typeof CustomEvent === "function") {
          document.dispatchEvent(new CustomEvent("robinlab:projects-rendered", { detail: { count: items.length } }));
        }
        return true;
      })
      .catch(function () {
        if (timer) clearTimeout(timer);
        return false; // Graceful fallback to static cards
      });
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { loadProjects(); });
    } else {
      loadProjects();
    }
  }

  return {
    resolveApiBase: resolveApiBase,
    buildProjectCard: buildProjectCard,
    loadProjects: loadProjects,
  };
});
